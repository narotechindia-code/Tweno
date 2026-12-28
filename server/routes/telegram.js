// TWENO — TELEGRAM CHANNEL CONTROLLER
// MULTI-TENANT CONNECTION, OUTBOUND DISPATCH & TIMING-SAFE LIVE INCOMING UPDATES

const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const db = require('../database/db');
const { authMiddleware, logAudit, checkChannelEnabled, requireRole } = require('../middleware/auth');
const TelegramService = require('../services/telegramService');
const AutomationEngine = require('../services/automationEngine');
const urlHelper = require('../services/urlHelper');
const { genId } = require('../utils/id');
const { sendSafeError } = require('../utils/logger');

// 1. Live Telegram Connection Status (token masked)
router.get('/status', authMiddleware, async (req, res) => {
  const orgId = req.organizationId;
  const cfg = TelegramService.getConfig(orgId);
  const branding = db.prepare('SELECT telegram_display_name FROM branding_settings WHERE organization_id = ?').get(orgId);

  let online = false;
  let bot = null;
  let error = null;

  if (cfg.configured) {
    try {
      const me = await TelegramService.getMe(orgId);
      online = true;
      bot = {
        id: me.id,
        username: me.username,
        first_name: me.first_name
      };
    } catch (err) {
      error = err.message;
    }
  }

  res.json({
    success: true,
    configured: cfg.configured,
    enabled: cfg.enabled,
    online,
    bot,
    displayName: branding?.telegram_display_name || bot?.first_name || 'Support Bot',
    error
  });
});

// 2. Connect & Configure Telegram for Active Organization
router.post('/connect', authMiddleware, requireRole(['Super Admin', 'Admin']), async (req, res) => {
  const orgId = req.organizationId;
  const { bot_token, display_name, enable_live_sync = true } = req.body || {};

  const existingCfg = TelegramService.getConfig(orgId);
  const effectiveToken = (bot_token && !String(bot_token).includes('••••'))
    ? String(bot_token).trim()
    : existingCfg.botToken;

  if (!effectiveToken) {
    return res.status(400).json({ success: false, error: 'Please enter a valid Telegram connection key.' });
  }

  try {
    const me = await TelegramService.getMe(orgId, effectiveToken);
    const webhookSecret = existingCfg.webhookSecret || crypto.randomBytes(24).toString('hex');
    const now = new Date().toISOString();

    const storedConfig = {
      bot_token: effectiveToken,
      webhook_secret: webhookSecret,
      bot_username: me.username || '',
      bot_id: me.id || ''
    };

    db.prepare(`
      INSERT INTO channel_settings (organization_id, channel, provider, is_enabled, sender_identity, config_json, status, created_at, updated_at)
      VALUES (?, 'telegram', 'Telegram', 1, ?, ?, 'active', ?, ?)
      ON CONFLICT(organization_id, channel) DO UPDATE SET
        is_enabled = 1,
        sender_identity = excluded.sender_identity,
        config_json = excluded.config_json,
        status = 'active',
        updated_at = excluded.updated_at
    `).run(orgId, me.username || me.first_name || 'Telegram Bot', JSON.stringify(storedConfig), now, now);

    db.prepare('UPDATE organizations SET telegram_enabled = 1, updated_at = ? WHERE id = ?').run(now, orgId);

    if (display_name) {
      db.prepare('UPDATE branding_settings SET telegram_display_name = ?, updated_at = ? WHERE organization_id = ?')
        .run(String(display_name).trim(), now, orgId);
    }

    let liveSyncRegistered = false;
    let liveSyncNote = null;
    if (enable_live_sync) {
      const publicAppUrl = urlHelper.getPublicAppUrl(req).replace(/\/+$/, '');
      if (publicAppUrl.startsWith('https://')) {
        try {
          await TelegramService.setWebhook({
            orgId,
            url: `${publicAppUrl}/api/v1/telegram/webhook/${encodeURIComponent(orgId)}`,
            secretToken: webhookSecret,
            overrideToken: effectiveToken
          });
          liveSyncRegistered = true;
        } catch (whErr) {
          liveSyncNote = whErr.message;
        }
      } else {
        liveSyncNote = 'Set a public HTTPS address to turn on live incoming Telegram messages.';
      }
    }

    logAudit(req, 'CONNECT', 'TELEGRAM', orgId, `Connected Telegram account @${me.username || me.first_name}`);

    res.json({
      success: true,
      message: `Telegram connected as @${me.username || me.first_name}.`,
      bot: { id: me.id, username: me.username, first_name: me.first_name },
      liveSyncRegistered,
      note: liveSyncNote
    });
  } catch (err) {
    sendSafeError(res, err, 'Unable to verify Telegram connection key.', 400);
  }
});

// 3. Send Outbound Telegram Message / Media / Buttons
router.post('/send', authMiddleware, checkChannelEnabled('telegram'), async (req, res) => {
  const orgId = req.organizationId;
  const { chat_id, to, text, message, media_url, mediaUrl, media_type, buttons = [] } = req.body || {};
  const targetChatId = String(chat_id || to || '').replace(/^tg:/i, '').trim();
  const messageText = text || message || '';
  const targetMedia = media_url || mediaUrl || null;

  if (!targetChatId) {
    return res.status(400).json({ success: false, error: 'Recipient Telegram chat ID is required.' });
  }
  if (!messageText && !targetMedia) {
    return res.status(400).json({ success: false, error: 'Message text or media attachment is required.' });
  }

  try {
    let result;
    if (targetMedia) {
      const publicUrl = urlHelper.resolvePublicMediaUrl(targetMedia, req);
      result = await TelegramService.sendMedia({
        orgId,
        chatId: targetChatId,
        mediaUrl: publicUrl,
        mediaType: media_type,
        caption: messageText,
        buttons
      });
    } else {
      result = await TelegramService.sendMessage({
        orgId,
        chatId: targetChatId,
        text: messageText,
        buttons
      });
    }

    const now = new Date().toISOString();
    let customer = db
      .prepare('SELECT id FROM customers WHERE telegram_chat_id = ? AND organization_id = ? LIMIT 1')
      .get(targetChatId, orgId);
    if (!customer) {
      const custId = genId('cust');
      db.prepare(`
        INSERT INTO customers (id, organization_id, name, phone, telegram_chat_id, status, preferred_channel, source, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'Customer', 'telegram', 'telegram', ?, ?)
      `).run(custId, orgId, `Telegram User ${targetChatId.slice(-4)}`, `tg:${targetChatId}`, targetChatId, now, now);
      customer = { id: custId };
    }

    let conv = db
      .prepare("SELECT id FROM conversations WHERE customer_id = ? AND channel = 'telegram' AND organization_id = ? LIMIT 1")
      .get(customer.id, orgId);
    if (!conv) {
      const convId = genId('conv');
      db.prepare(`
        INSERT INTO conversations (id, organization_id, customer_id, channel, subject, status, raw_chat_id, last_message_at, created_at, updated_at)
        VALUES (?, ?, ?, 'telegram', 'Telegram Chat', 'open', ?, ?, ?, ?)
      `).run(convId, orgId, customer.id, targetChatId, now, now, now);
      conv = { id: convId };
    }

    const msgId = result.id || genId('msg');
    db.prepare(`
      INSERT INTO messages (id, organization_id, conversation_id, channel, direction, sender_name, sender_id, recipient_id, content, media_url, status, created_at)
      VALUES (?, ?, ?, 'telegram', 'outbound', ?, 'telegram', ?, ?, ?, 'sent', ?)
    `).run(msgId, orgId, conv.id, req.user?.name || 'Agent', targetChatId, messageText || '[Attachment]', targetMedia, now);

    db.prepare('UPDATE conversations SET last_message_at = ?, updated_at = ? WHERE id = ? AND organization_id = ?')
      .run(now, now, conv.id, orgId);

    logAudit(req, 'SEND', 'TELEGRAM', msgId, `Sent Telegram message to chat ${targetChatId}`);

    res.json({ success: true, id: msgId, message: 'Telegram message sent.' });
  } catch (err) {
    sendSafeError(res, err, 'Failed to send Telegram message.', 400);
  }
});

// 4. Inbound Telegram Live Update Receiver (fail-closed secret token check)
router.post('/webhook/:orgId', async (req, res) => {
  const orgId = String(req.params.orgId || '').trim();
  const cfg = TelegramService.getConfig(orgId);

  if (!cfg.configured || !cfg.webhookSecret) {
    return res.status(503).json({ success: false, error: 'Telegram live updates are not configured.' });
  }

  const provided = req.headers['x-telegram-bot-api-secret-token'] || '';
  if (!TelegramService.verifySecretToken(provided, cfg.webhookSecret)) {
    return res.status(401).json({ success: false, error: 'Unauthorized update.' });
  }

  const update = req.body || {};
  const now = new Date().toISOString();

  try {
    const isCallback = Boolean(update.callback_query);
    const msg = isCallback ? update.callback_query.message : (update.message || update.edited_message);
    const fromUser = isCallback ? update.callback_query.from : msg?.from;

    if (msg && msg.chat && fromUser) {
      const chatId = String(msg.chat.id);
      const displayName = [fromUser.first_name, fromUser.last_name].filter(Boolean).join(' ').trim() || fromUser.username || `Telegram User ${chatId.slice(-4)}`;
      const textContent = isCallback
        ? String(update.callback_query.data || '')
        : String(msg.text || msg.caption || '[Attachment]');

      if (isCallback) {
        TelegramService.answerCallbackQuery({
          orgId,
          callbackQueryId: update.callback_query.id
        }).catch(() => {});
      }

      let customer = db
        .prepare('SELECT id FROM customers WHERE telegram_chat_id = ? AND organization_id = ? LIMIT 1')
        .get(chatId, orgId);
      if (!customer) {
        const custId = genId('cust');
        db.prepare(`
          INSERT INTO customers (id, organization_id, name, phone, telegram_chat_id, status, preferred_channel, source, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, 'Customer', 'telegram', 'telegram', ?, ?)
        `).run(custId, orgId, displayName, `tg:${chatId}`, chatId, now, now);
        customer = { id: custId };
      }

      let conv = db
        .prepare("SELECT id FROM conversations WHERE customer_id = ? AND channel = 'telegram' AND organization_id = ? LIMIT 1")
        .get(customer.id, orgId);
      if (!conv) {
        const convId = genId('conv');
        db.prepare(`
          INSERT INTO conversations (id, organization_id, customer_id, channel, subject, status, raw_chat_id, last_message_at, unread_count, created_at, updated_at)
          VALUES (?, ?, ?, 'telegram', 'Telegram Chat', 'open', ?, ?, 1, ?, ?)
        `).run(convId, orgId, customer.id, chatId, now, now, now);
        conv = { id: convId };
      } else {
        db.prepare('UPDATE conversations SET unread_count = unread_count + 1, last_message_at = ?, updated_at = ? WHERE id = ? AND organization_id = ?')
          .run(now, now, conv.id, orgId);
      }

      const msgId = isCallback ? `tg_cb_${update.callback_query.id}` : `tg_${msg.message_id || genId('in')}`;
      db.prepare(`
        INSERT OR IGNORE INTO messages (id, organization_id, conversation_id, channel, direction, sender_name, sender_id, recipient_id, content, status, created_at)
        VALUES (?, ?, ?, 'telegram', 'inbound', ?, ?, ?, ?, 'delivered', ?)
      `).run(msgId, orgId, conv.id, displayName, chatId, cfg.botUsername || 'tweno', textContent, now);

      AutomationEngine.trigger('message.received', {
        channel: 'telegram',
        customer_id: customer.id,
        conversation_id: conv.id,
        telegram_chat_id: chatId,
        text: textContent
      }, orgId).catch(() => {});
    }

    res.json({ ok: true });
  } catch (err) {
    sendSafeError(res, err, 'Failed processing Telegram update.', 500);
  }
});

module.exports = router;
