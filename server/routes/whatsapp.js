// TWENO — WHATSAPP ROUTE CONTROLLER
// ISOLATED MESSAGE TYPES, TRUE REPLY BUTTONS, FLOW STATE MACHINE & INBOUND WEBHOOK

const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const db = require('../database/db');
const { authMiddleware, logAudit, checkChannelEnabled } = require('../middleware/auth');
const WhatsAppAdapter = require('../services/whatsappAdapter');
const FlowEngine = require('../services/flowEngine');
const AutomationEngine = require('../services/automationEngine');
const { genId } = require('../utils/id');
const { safeFetch } = require('../utils/safeFetch');
const { sendSafeError } = require('../utils/logger');
const InboundWhatsAppHandler = require('../services/inboundWhatsAppHandler');

// 1. Get Live Gateway Status & Active Sessions for both WAHA and Meta Cloud API
router.get('/status', authMiddleware, async (req, res) => {
  const orgId = req.organizationId || req.organization?.id || 'org-primary';
  try {
    const wahaStatus = await WhatsAppAdapter.getSessionStatus();
    const branding = db.prepare('SELECT whatsapp_display_name FROM branding_settings WHERE organization_id = ?').get(orgId);

    // Meta WhatsApp Cloud API observability from channel_settings
    const metaRow = db.prepare("SELECT * FROM channel_settings WHERE organization_id = ? AND channel = 'whatsapp_meta'").get(orgId);
    let metaConfig = {};
    try {
      metaConfig = JSON.parse(metaRow?.config_json || '{}');
    } catch(e) {}

    const metaPhoneId = metaConfig.phone_number_id || process.env.META_WA_PHONE_NUMBER_ID || process.env.META_PHONE_NUMBER_ID || '';
    const metaToken = metaConfig.access_token || process.env.META_WA_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN || '';
    const metaWabaId = metaConfig.waba_id || process.env.META_WA_WABA_ID || '';

    const isMetaConfigured = Boolean(metaPhoneId && metaToken);
    let metaOnline = isMetaConfigured;
    let metaVerifiedName = metaConfig.verified_name || metaConfig.display_phone || 'Meta Business Account';
    let metaDisplayPhone = metaConfig.display_phone || '';
    let metaError = null;

    if (isMetaConfigured) {
      try {
        const fbRes = await safeFetch(`https://graph.facebook.com/v19.0/${metaPhoneId}?fields=id,verified_name,code_verification_status,display_phone_number`, {
          headers: { 'Authorization': `Bearer ${metaToken}` },
          timeoutMs: 3500
        });
        const fbData = await fbRes.json().catch(() => ({}));
        if (fbRes.ok) {
          metaOnline = true;
          metaVerifiedName = fbData.verified_name || fbData.display_phone_number || metaVerifiedName;
          if (fbData.display_phone_number) metaDisplayPhone = fbData.display_phone_number;
        } else {
          metaError = fbData.error?.message || `Meta Graph API responded with HTTP ${fbRes.status}`;
        }
      } catch(err) {
        metaError = err.message;
      }
    }

    // Active Flow Assignments
    const assignments = db.prepare(`
      SELECT a.*, f.name as flow_name, f.status as flow_status, v.version_number
      FROM flow_assignments a
      JOIN flows f ON f.id = a.flow_id
      JOIN flow_versions v ON v.id = a.version_id
      WHERE a.organization_id = ? AND a.is_active = 1
      ORDER BY a.created_at DESC
    `).all(orgId);

    // Default Inbound Flow
    const defaultFlow = db.prepare(`
      SELECT f.*, v.version_number 
      FROM flows f 
      LEFT JOIN flow_versions v ON v.id = f.current_version_id 
      WHERE f.organization_id = ? AND f.is_default_inbound = 1 AND f.is_active = 1
    `).get(orgId);

    res.json({
      success: true,
      configured: wahaStatus.configured || isMetaConfigured,
      online: wahaStatus.online || metaOnline,
      state: wahaStatus.online ? 'WORKING' : (metaOnline ? 'CONNECTED_META' : 'DISCONNECTED'),
      sessions: wahaStatus.sessions || [],
      waha: {
        configured: wahaStatus.configured,
        online: wahaStatus.online,
        sessions: wahaStatus.sessions || [],
        error: wahaStatus.error || null
      },
      meta: {
        configured: isMetaConfigured,
        online: metaOnline,
        phoneNumberId: metaPhoneId,
        wabaId: metaWabaId,
        verifiedName: metaVerifiedName,
        displayPhone: metaDisplayPhone,
        error: metaError
      },
      assignments,
      defaultFlow: defaultFlow || null,
      displayName: branding?.whatsapp_display_name || req.organization?.name || 'TWENO'
    });
  } catch (e) {
    res.json({
      success: false,
      configured: false,
      online: false,
      state: 'DISCONNECTED',
      sessions: [],
      error: e.message
    });
  }
});

// 1b. Real-Time Facebook / Meta Approved Message Templates Live Sync
router.get('/meta-templates', authMiddleware, async (req, res) => {
  const orgId = req.organizationId || req.organization?.id || 'org-primary';
  const MetaWhatsAppService = require('../services/metaWhatsAppService');
  const result = await MetaWhatsAppService.getTemplates(orgId);
  res.json(result);
});

// 2. Direct WhatsApp Dispatcher (Supports WAHA and Meta WhatsApp Cloud API)
router.post('/send', authMiddleware, checkChannelEnabled('whatsapp'), async (req, res) => {
  const orgId = req.organizationId;
  const branding = db.prepare('SELECT whatsapp_display_name FROM branding_settings WHERE organization_id = ?').get(orgId);
  const channelSetting = db.prepare("SELECT sender_identity FROM channel_settings WHERE organization_id = ? AND channel = 'whatsapp'").get(orgId);

  const {
    phone,
    to,
    provider = 'waha',
    session = channelSetting?.sender_identity || process.env.WAHA_SESSION || 'default',
    message_type = 'text',
    message,
    text,
    body,
    media_url,
    mediaUrl,
    fileUrl,
    media_type,
    buttons = [],
    list = null,
    poll = null,
    flow_id = null,
    flow_block_id = null,
    is_test = false
  } = req.body;

  const targetPhone = phone || to;
  if (!targetPhone || !String(targetPhone).trim()) {
    return res.status(400).json({ success: false, error: 'Recipient phone number is required' });
  }

  const now = new Date().toISOString();
  const cleanPhone = String(targetPhone).replace(/[^0-9]/g, '');
  const chatId = `${cleanPhone}@c.us`;
  const messageBody = message || text || body || '';
  const senderDisplayName = branding?.whatsapp_display_name || req.organization?.name || 'TWENO';

  try {
    let dispatchResult = null;
    let targetMediaUrl = null;

    // Meta WhatsApp Cloud API Provider Dispatch
    if (provider === 'meta' || provider === 'whatsapp_meta' || session === 'meta_cloud_api') {
      const metaRow = db.prepare("SELECT config_json FROM channel_settings WHERE organization_id = ? AND channel = 'whatsapp_meta'").get(orgId);
      let metaCfg = {};
      try { metaCfg = JSON.parse(metaRow?.config_json || '{}'); } catch(e) {}

      const phoneId = metaCfg.phone_number_id || process.env.META_WA_PHONE_NUMBER_ID || process.env.META_PHONE_NUMBER_ID;
      const token = metaCfg.access_token || process.env.META_WA_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN;

      if (!phoneId || !token) {
        return res.status(400).json({ success: false, error: 'Meta WhatsApp Cloud API credentials are not configured in Server Services.' });
      }

      const MetaWhatsAppService = require('../services/metaWhatsAppService');
      const rawMedia = media_url || mediaUrl || fileUrl;

      if (message_type === 'reply_buttons' || message_type === 'buttons' || (buttons && buttons.length > 0)) {
        if (!buttons || buttons.length === 0) {
          return res.status(400).json({ success: false, error: 'Buttons message requires at least 1 button.' });
        }
        const metaRes = await MetaWhatsAppService.sendActionButtonsMessage({
          phone: cleanPhone,
          text: messageBody,
          footer: senderDisplayName,
          buttons,
          headerMedia: rawMedia,
          orgId
        });
        dispatchResult = { id: metaRes.id || genId('msg_meta'), status: 'SENT_META', meta: true };
      } else if (message_type === 'media' && rawMedia) {
        const { resolvePublicMediaUrl } = require('../services/urlHelper');
        targetMediaUrl = resolvePublicMediaUrl(rawMedia, req);
        const isPdf = targetMediaUrl.toLowerCase().includes('.pdf') || targetMediaUrl.toLowerCase().includes('pdf');
        const fbPayload = {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: cleanPhone,
          type: isPdf ? 'document' : 'image',
          [isPdf ? 'document' : 'image']: { link: targetMediaUrl, caption: messageBody }
        };
        const metaRes = await MetaWhatsAppService.postGraphApi(phoneId, token, fbPayload);
        dispatchResult = { id: metaRes.id || genId('msg_meta'), status: 'SENT_META', meta: true };
      } else {
        const metaRes = await MetaWhatsAppService.sendTextMessage({
          phone: cleanPhone,
          text: messageBody,
          orgId
        });
        dispatchResult = { id: metaRes.id || genId('msg_meta'), status: 'SENT_META', meta: true };
      }
    } else {
      // WAHA Provider Dispatch
      if (message_type === 'reply_buttons' || message_type === 'buttons') {
        if (!buttons || buttons.length === 0) {
          return res.status(400).json({ success: false, error: 'Reply Buttons require at least 1 button.' });
        }
        if (buttons.length > 3) {
          return res.status(400).json({
            success: false,
            error: `WhatsApp Quick Reply Buttons only support up to 3 buttons. Provided ${buttons.length}. Please use a List Message instead.`
          });
        }

        dispatchResult = await WhatsAppAdapter.sendReplyButtons({
          session,
          chatId,
          body: messageBody || 'Please choose an option:',
          footer: senderDisplayName,
          buttons: buttons.map((b, idx) => ({
            id: b.id || b.key || `btn_${idx + 1}`,
            text: b.text || b.label || b.title || `Option ${idx + 1}`
          }))
        });
      } else if (message_type === 'poll') {
        const pollTitle = poll?.name || poll?.question || messageBody || 'Poll Question';
        const options = poll?.options || buttons.map(b => b.text || b.label);
        if (!options || options.length < 2) {
          return res.status(400).json({ success: false, error: 'A Poll message requires at least 2 options.' });
        }

        dispatchResult = await WhatsAppAdapter.sendPoll({
          session,
          chatId,
          name: pollTitle,
          options,
          multipleAnswers: poll?.multipleAnswers || false
        });
      } else if (message_type === 'list') {
        if (!list || (!list.sections && !list.options)) {
          return res.status(400).json({ success: false, error: 'List message requires defined sections or rows.' });
        }

        dispatchResult = await WhatsAppAdapter.sendListMessage({
          session,
          chatId,
          title: list.title || senderDisplayName,
          description: messageBody || 'Please select an item from the list:',
          buttonText: list.buttonText || 'View Options',
          sections: list.sections,
          options: list.options
        });
      } else if (message_type === 'media' || media_url || mediaUrl || fileUrl) {
        const rawMedia = media_url || mediaUrl || fileUrl;
        if (!rawMedia) {
          return res.status(400).json({ success: false, error: 'Media URL is required for media dispatch' });
        }
        const { resolvePublicMediaUrl } = require('../services/urlHelper');
        targetMediaUrl = resolvePublicMediaUrl(rawMedia, req);
        dispatchResult = await WhatsAppAdapter.sendMediaMessage({
          session,
          chatId,
          fileUrl: targetMediaUrl,
          caption: messageBody,
          is_test
        });
      } else {
        if (!messageBody.trim()) {
          return res.status(400).json({ success: false, error: 'Message text is required' });
        }

        dispatchResult = await WhatsAppAdapter.sendTextMessage({
          session,
          chatId,
          text: messageBody.trim()
        });
      }
    }

    const msgId = dispatchResult?.id || genId('msg');
    const initialStatus = dispatchResult?.status || 'submitted';

    // Auto-link customer
    let cust = db.prepare('SELECT id, name FROM customers WHERE phone LIKE ? AND organization_id = ? LIMIT 1').get(`%${cleanPhone.slice(-10)}`, orgId);
    if (!cust) {
      const custId = genId('cust');
      db.prepare("INSERT INTO customers (id, organization_id, name, phone, status, preferred_channel, created_at, updated_at) VALUES (?, ?, ?, ?, 'Customer', 'whatsapp', ?, ?)").run(custId, orgId, cleanPhone, cleanPhone, now, now);
      cust = { id: custId, name: cleanPhone };
    }

    // Auto-link conversation
    let conv = db.prepare("SELECT id FROM conversations WHERE customer_id = ? AND channel = 'whatsapp' AND organization_id = ?").get(cust.id, orgId);
    if (!conv) {
      const convId = genId('conv');
      db.prepare("INSERT INTO conversations (id, organization_id, customer_id, channel, subject, status, last_message_at, created_at, updated_at) VALUES (?, ?, ?, 'whatsapp', 'WhatsApp Chat', 'open', ?, ?, ?)").run(convId, orgId, cust.id, now, now, now);
      conv = { id: convId };
    }

    const metadata = JSON.stringify({
      message_type,
      buttons,
      list,
      poll,
      flow_id,
      flow_block_id,
      is_test
    });

    db.prepare(`
      INSERT INTO messages (id, organization_id, conversation_id, channel, direction, sender_name, sender_id, recipient_id, content, media_url, media_type, status, metadata, created_at)
      VALUES (?, ?, ?, 'whatsapp', 'outbound', ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      msgId, orgId, conv.id, req.user?.name || senderDisplayName, session, cleanPhone,
      messageBody || (poll?.name || 'Interactive Message'), (targetMediaUrl || media_url || mediaUrl || fileUrl || null), media_type || null,
      initialStatus, metadata, now
    );

    db.prepare('UPDATE conversations SET last_message_at = ?, updated_at = ? WHERE id = ? AND organization_id = ?').run(now, now, conv.id, orgId);

    logAudit(req, is_test ? 'TEST_SEND' : 'SEND', 'WHATSAPP', msgId, `Dispatched ${message_type} WhatsApp message to ${cleanPhone}`);

    res.json({
      success: true,
      message: is_test ? 'Test message dispatched successfully' : 'WhatsApp message dispatched successfully',
      id: msgId,
      status: initialStatus,
      message_type: message_type,
      raw: dispatchResult
    });
  } catch (e) {
    sendSafeError(res, e, 'WhatsApp message dispatch failed', 400);
  }
});

// 3. Inbound Webhook Handler (Timing Safe Verification, fails closed when unset)
router.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  const expectedToken = process.env.META_VERIFY_TOKEN;
  if (!expectedToken) {
    return res.status(503).send('META_VERIFY_TOKEN is not configured on this server');
  }

  if (mode === 'subscribe' && token && challenge) {
    const tokenBuf = Buffer.from(String(token));
    const expectedBuf = Buffer.from(String(expectedToken));
    if (tokenBuf.length === expectedBuf.length && crypto.timingSafeEqual(tokenBuf, expectedBuf)) {
      return res.status(200).send(String(challenge));
    }
  }
  return res.status(403).send('Forbidden: Token mismatch');
});

router.post('/webhook', async (req, res) => {
  const expectedSecret = process.env.WAHA_WEBHOOK_SECRET || process.env.WEBHOOK_INGEST_SECRET;
  if (expectedSecret) {
    const provided = req.headers['x-webhook-secret'] || req.headers['x-api-key'] || '';
    const a = Buffer.from(String(provided));
    const b = Buffer.from(String(expectedSecret));
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ success: false, error: 'Unauthorized webhook request' });
    }
  } else if (process.env.NODE_ENV === 'production') {
    return res.status(503).json({ success: false, error: 'Webhook secret is not configured on server' });
  }

  try {
    const defaultSession = process.env.WAHA_SESSION || 'default';
    const result = await InboundWhatsAppHandler.handleWebhook(req, req.body?.session || defaultSession);
    res.json(result);
  } catch (err) {
    sendSafeError(res, err, 'WhatsApp webhook processing error', 500);
  }
});

module.exports = router;
