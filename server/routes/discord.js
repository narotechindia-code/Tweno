// TWENO — DISCORD CHANNEL CONTROLLER
// MULTI-TENANT CONNECTION, OUTBOUND DISPATCH, NATIVE ED25519 VERIFICATION & LIVE DM GATEWAY

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { authMiddleware, logAudit, checkChannelEnabled, requireRole } = require('../middleware/auth');
const DiscordService = require('../services/discordService');
const AutomationEngine = require('../services/automationEngine');
const urlHelper = require('../services/urlHelper');
const { genId } = require('../utils/id');
const { sendSafeError } = require('../utils/logger');

// 1. Live Discord Connection Status (keys always masked)
router.get('/status', authMiddleware, async (req, res) => {
  const orgId = req.organizationId;
  const cfg = DiscordService.getConfig(orgId);
  const branding = db.prepare('SELECT discord_display_name FROM branding_settings WHERE organization_id = ?').get(orgId);

  let online = false;
  let bot = null;
  let error = null;

  if (cfg.hasBotToken) {
    try {
      const me = await DiscordService.getCurrentBot(orgId);
      online = true;
      bot = {
        id: me.id,
        username: me.username,
        global_name: me.global_name || me.username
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
    gatewayEnabled: cfg.gatewayEnabled,
    bot,
    displayName: branding?.discord_display_name || bot?.global_name || 'Support Bot',
    error
  });
});

// 2. Connect & Configure Discord for Active Organization
router.post('/connect', authMiddleware, requireRole(['Super Admin', 'Admin']), async (req, res) => {
  const orgId = req.organizationId;
  const {
    bot_token,
    public_key,
    application_id,
    support_channel_id,
    gateway_enabled = true,
    display_name
  } = req.body || {};

  const existingCfg = DiscordService.getConfig(orgId);
  const effectiveToken = (bot_token && !String(bot_token).includes('••••'))
    ? String(bot_token).trim()
    : existingCfg.botToken;
  const effectivePublicKey = public_key !== undefined
    ? String(public_key).trim()
    : existingCfg.publicKey;

  if (!effectiveToken && !effectivePublicKey) {
    return res.status(400).json({ success: false, error: 'Please provide your Discord connection key.' });
  }

  try {
    let botIdentity = { username: 'Discord Bot', id: application_id || '' };
    if (effectiveToken) {
      const me = await DiscordService.getCurrentBot(orgId, effectiveToken);
      botIdentity = { id: me.id, username: me.username };
    }

    const now = new Date().toISOString();
    const storedConfig = {
      bot_token: effectiveToken,
      public_key: effectivePublicKey,
      application_id: application_id !== undefined ? String(application_id).trim() : existingCfg.applicationId,
      support_channel_id: support_channel_id !== undefined ? String(support_channel_id).trim() : existingCfg.supportChannelId,
      gateway_enabled: Boolean(gateway_enabled),
      bot_name: botIdentity.username
    };

    db.prepare(`
      INSERT INTO channel_settings (organization_id, channel, provider, is_enabled, sender_identity, config_json, status, created_at, updated_at)
      VALUES (?, 'discord', 'Discord', 1, ?, ?, 'active', ?, ?)
      ON CONFLICT(organization_id, channel) DO UPDATE SET
        is_enabled = 1,
        sender_identity = excluded.sender_identity,
        config_json = excluded.config_json,
        status = 'active',
        updated_at = excluded.updated_at
    `).run(orgId, botIdentity.username, JSON.stringify(storedConfig), now, now);

    db.prepare('UPDATE organizations SET discord_enabled = 1, updated_at = ? WHERE id = ?').run(now, orgId);

    if (display_name) {
      db.prepare('UPDATE branding_settings SET discord_display_name = ?, updated_at = ? WHERE organization_id = ?')
        .run(String(display_name).trim(), now, orgId);
    }

    let gatewayStarted = false;
    if (storedConfig.gateway_enabled && effectiveToken) {
      gatewayStarted = await DiscordService.startGatewayForOrg(orgId);
    } else {
      DiscordService.stopGatewayForOrg(orgId);
    }

    logAudit(req, 'CONNECT', 'DISCORD', orgId, `Connected Discord bot ${botIdentity.username}`);

    res.json({
      success: true,
      message: `Discord connected as ${botIdentity.username}.`,
      bot: botIdentity,
      gatewayStarted
    });
  } catch (err) {
    sendSafeError(res, err, 'Unable to verify Discord connection key.', 400);
  }
});

// 3. Send Outbound Discord DM or Channel Message
router.post('/send', authMiddleware, checkChannelEnabled('discord'), async (req, res) => {
  const orgId = req.organizationId;
  const { user_id, channel_id, to, text, message, content, media_url, mediaUrl, buttons = [] } = req.body || {};
  const targetUserId = user_id ? String(user_id).replace(/^dc:/i, '').trim() : (to && !channel_id ? String(to).replace(/^dc:/i, '').trim() : '');
  const targetChannelId = channel_id ? String(channel_id).trim() : '';
  const bodyText = text || message || content || '';
  const targetMedia = media_url || mediaUrl || null;

  if (!targetUserId && !targetChannelId) {
    return res.status(400).json({ success: false, error: 'Recipient Discord user or channel ID is required.' });
  }
  if (!bodyText && !targetMedia) {
    return res.status(400).json({ success: false, error: 'Message text or media attachment is required.' });
  }

  try {
    let result;
    if (targetMedia) {
      const publicUrl = urlHelper.resolvePublicMediaUrl(targetMedia, req);
      result = await DiscordService.sendMedia({
        orgId,
        channelId: targetChannelId || undefined,
        userId: targetUserId || undefined,
        mediaUrl: publicUrl,
        caption: bodyText,
        buttons
      });
    } else {
      result = await DiscordService.sendMessage({
        orgId,
        channelId: targetChannelId || undefined,
        userId: targetUserId || undefined,
        content: bodyText,
        buttons
      });
    }

    const now = new Date().toISOString();
    const resolvedChannel = result.channelId || targetChannelId;
    const contactKey = targetUserId || resolvedChannel;

    let customer = db
      .prepare('SELECT id FROM customers WHERE discord_user_id = ? AND organization_id = ? LIMIT 1')
      .get(contactKey, orgId);
    if (!customer) {
      const custId = genId('cust');
      db.prepare(`
        INSERT INTO customers (id, organization_id, name, phone, discord_user_id, discord_channel_id, status, preferred_channel, source, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 'Customer', 'discord', 'discord', ?, ?)
      `).run(custId, orgId, `Discord User ${contactKey.slice(-4)}`, `dc:${contactKey}`, contactKey, resolvedChannel, now, now);
      customer = { id: custId };
    }

    let conv = db
      .prepare("SELECT id FROM conversations WHERE customer_id = ? AND channel = 'discord' AND organization_id = ? LIMIT 1")
      .get(customer.id, orgId);
    if (!conv) {
      const convId = genId('conv');
      db.prepare(`
        INSERT INTO conversations (id, organization_id, customer_id, channel, subject, status, raw_chat_id, last_message_at, created_at, updated_at)
        VALUES (?, ?, ?, 'discord', 'Discord Chat', 'open', ?, ?, ?, ?)
      `).run(convId, orgId, customer.id, resolvedChannel, now, now, now);
      conv = { id: convId };
    }

    const msgId = result.id || genId('msg');
    db.prepare(`
      INSERT INTO messages (id, organization_id, conversation_id, channel, direction, sender_name, sender_id, recipient_id, content, media_url, status, created_at)
      VALUES (?, ?, ?, 'discord', 'outbound', ?, 'discord', ?, ?, ?, 'sent', ?)
    `).run(msgId, orgId, conv.id, req.user?.name || 'Agent', resolvedChannel, bodyText || '[Attachment]', targetMedia, now);

    db.prepare('UPDATE conversations SET last_message_at = ?, updated_at = ? WHERE id = ? AND organization_id = ?')
      .run(now, now, conv.id, orgId);

    logAudit(req, 'SEND', 'DISCORD', msgId, `Sent Discord message to ${resolvedChannel}`);

    res.json({ success: true, id: msgId, channelId: resolvedChannel, message: 'Discord message sent.' });
  } catch (err) {
    sendSafeError(res, err, 'Failed to send Discord message.', 400);
  }
});

// 4. Inbound Discord Interactions Handler (Native Ed25519 Signature Verification — Fail Closed)
function handleDiscordInteraction(req, res) {
  const orgId = String(req.params.orgId || 'org-primary').trim();
  const cfg = DiscordService.getConfig(orgId);

  if (!cfg.publicKey) {
    return res.status(503).json({ success: false, error: 'Discord public key is not configured.' });
  }

  const signature = req.headers['x-signature-ed25519'] || '';
  const timestamp = req.headers['x-signature-timestamp'] || '';
  const rawBody = req.rawBody;

  const isValid = DiscordService.verifyInteractionSignature({
    rawBody,
    signature,
    timestamp,
    publicKeyHex: cfg.publicKey
  });

  if (!isValid) {
    return res.status(401).send('Invalid request signature');
  }

  const interaction = req.body || {};

  // Discord PING verification handshake
  if (interaction.type === 1) {
    return res.json({ type: 1 });
  }

  const user = interaction.member?.user || interaction.user;
  const authorId = user?.id || 'unknown';
  const authorName = user?.global_name || user?.username || `Discord User`;
  const channelId = interaction.channel_id || '';
  let incomingText = '';

  if (interaction.type === 2) {
    // Slash command
    const cmdName = interaction.data?.name || 'command';
    const firstOpt = interaction.data?.options?.[0]?.value;
    incomingText = firstOpt ? `/${cmdName} ${firstOpt}` : `/${cmdName}`;
  } else if (interaction.type === 3) {
    // Button / component tap
    incomingText = interaction.data?.custom_id || 'button_tap';
  }

  if (incomingText) {
    try {
      const saved = DiscordService.persistInboundMessage({
        orgId,
        authorId,
        authorName,
        channelId,
        messageId: interaction.id,
        content: incomingText
      });

      AutomationEngine.trigger('message.received', {
        channel: 'discord',
        customer_id: saved.customerId,
        conversation_id: saved.conversationId,
        discord_user_id: authorId,
        discord_channel_id: channelId,
        text: incomingText
      }, orgId).catch(() => {});
    } catch (err) {
      console.error('[DiscordInteractions] Save error:', err.message);
    }
  }

  // Acknowledge cleanly with instant ephemeral reply
  return res.json({
    type: 4,
    data: {
      content: 'Got it! Your message has been received by our team.',
      flags: 64
    }
  });
}

router.post('/interactions', handleDiscordInteraction);
router.post('/interactions/:orgId', handleDiscordInteraction);

module.exports = router;
