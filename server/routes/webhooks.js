// TWENO — PUBLIC & INBOUND WEBHOOKS CONTROLLER
// DEDICATED HOSTNAME ROUTING (hooks.<your-domain>) & CLIENT WEBHOOK TEST DISPATCHER

const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const db = require('../database/db');
const { authMiddleware, logAudit } = require('../middleware/auth');
const { genId } = require('../utils/id');
const { safeFetch } = require('../utils/safeFetch');
const { sendSafeError } = require('../utils/logger');
const InboundWhatsAppHandler = require('../services/inboundWhatsAppHandler');

// 1. Client Webhook Test Dispatch: POST /api/v1/webhooks/test (SSRF Protected)
router.post('/test', authMiddleware, async (req, res) => {
  const orgId = req.organizationId || 'org-primary';
  const org = req.organization || db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId) || { name: 'TWENO Organization' };
  const { url, webhook_id, event = 'ping.test', secret = 'whsec_test_secret' } = req.body;

  let targetUrl = url;
  let signingSecret = secret;

  if (webhook_id) {
    const wh = db.prepare('SELECT * FROM webhooks WHERE id = ? AND organization_id = ?').get(webhook_id, orgId);
    if (wh) {
      targetUrl = wh.url;
      signingSecret = wh.secret;
    }
  }

  if (!targetUrl || !targetUrl.startsWith('http')) {
    return res.status(400).json({ success: false, error: 'A valid destination URL (url) or webhook_id is required' });
  }

  const deliveryId = genId('del');
  const timestamp = new Date().toISOString();
  const payload = {
    event,
    timestamp,
    delivery_id: deliveryId,
    organization_id: orgId,
    organization_name: org.name,
    data: {
      message: 'Test webhook event delivery from TWENO',
      test: true,
      status: 'operational'
    }
  };

  const payloadStr = JSON.stringify(payload);
  const signature = crypto.createHmac('sha256', signingSecret).update(payloadStr).digest('hex');

  const startTime = Date.now();
  let status = 'failed';
  let responseStatus = null;
  let responseBody = null;
  let errorMsg = null;

  try {
    const fetchRes = await safeFetch(targetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-TWENO-Signature': signature,
        'X-TWENO-Event': event,
        'User-Agent': 'TWENO-Enterprise-Webhook-Dispatcher/1.0'
      },
      body: payloadStr,
      timeoutMs: 5000
    });

    responseStatus = fetchRes.status;
    responseBody = (await fetchRes.text()).slice(0, 500);
    status = fetchRes.ok ? 'success' : 'failed';
    if (!fetchRes.ok) errorMsg = `Server responded with HTTP ${fetchRes.status}`;
  } catch (err) {
    errorMsg = err.message;
    status = 'failed';
  }

  const latency = Date.now() - startTime;
  const now = new Date().toISOString();

  if (webhook_id) {
    try {
      db.prepare(`
        INSERT INTO webhook_deliveries (id, organization_id, webhook_id, event, payload, response_status, response_body, latency_ms, status, error_message, attempts, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
      `).run(deliveryId, orgId, webhook_id, event, payloadStr, responseStatus, responseBody, latency, status, errorMsg, now);
    } catch(e) {}
  }

  logAudit(req, 'TEST_DISPATCH', 'WEBHOOK', deliveryId, `Test webhook dispatched to ${targetUrl}: ${status}`);

  res.json({
    success: status === 'success',
    deliveryId,
    status,
    responseStatus,
    latency_ms: latency,
    error: errorMsg,
    targetUrl
  });
});

// 2. Inbound WhatsApp Provider Webhook: GET & POST /webhooks/whatsapp
// Strict Meta Webhook Challenge Verification (fails closed if META_VERIFY_TOKEN is unset)
router.get('/whatsapp', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  const expectedToken = process.env.META_VERIFY_TOKEN;
  if (!expectedToken) {
    return res.status(503).send('Webhook verification token is not configured on this server');
  }

  if (mode === 'subscribe' && token && challenge) {
    // Constant time comparison to prevent timing attacks
    const tokenBuffer = Buffer.from(String(token));
    const expectedBuffer = Buffer.from(String(expectedToken));

    if (tokenBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(tokenBuffer, expectedBuffer)) {
      return res.status(200).send(String(challenge));
    }
  }

  return res.status(403).send('Forbidden: Webhook verification token mismatch');
});

function verifyInboundWebhookSecret(req, res, next) {
  const expectedSecret = process.env.WEBHOOK_INGEST_SECRET;
  const isProduction = process.env.NODE_ENV === 'production';

  if (!expectedSecret) {
    if (isProduction) {
      return res.status(503).json({ success: false, error: 'WEBHOOK_INGEST_SECRET is not configured on server' });
    }
    return next();
  }

  const provided = req.headers['x-webhook-secret'] || req.headers['x-api-key'] || req.query?.secret || '';
  const a = Buffer.from(String(provided));
  const b = Buffer.from(String(expectedSecret));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ success: false, error: 'Invalid webhook secret' });
  }
  return next();
}

router.post('/whatsapp', verifyInboundWebhookSecret, async (req, res) => {
  try {
    const result = await InboundWhatsAppHandler.handleWebhook(req, 'meta_cloud_api');
    res.json(result);
  } catch (err) {
    sendSafeError(res, err, 'Inbound webhook processing error', 500);
  }
});

const ALLOWED_DELIVERY_STATUSES = new Set(['queued', 'sent', 'delivered', 'read', 'failed', 'bounced']);

// 3. Inbound Email Delivery/Bounce Webhook: POST /api/v1/webhooks/email
router.post('/email', verifyInboundWebhookSecret, (req, res) => {
  const { message_id, status } = req.body || {};
  const cleanStatus = String(status || '').toLowerCase();
  if (message_id && ALLOWED_DELIVERY_STATUSES.has(cleanStatus)) {
    db.prepare("UPDATE messages SET status = ? WHERE id = ? AND channel = 'email'").run(cleanStatus, String(message_id));
  }
  res.json({ success: true, received: true });
});

// 4. Inbound SMS Delivery Receipt Webhook: POST /api/v1/webhooks/sms
router.post('/sms', verifyInboundWebhookSecret, (req, res) => {
  const { messageId, status } = req.body || {};
  const cleanStatus = String(status || '').toLowerCase();
  if (messageId && ALLOWED_DELIVERY_STATUSES.has(cleanStatus)) {
    db.prepare("UPDATE messages SET status = ? WHERE id = ? AND channel = 'sms'").run(cleanStatus, String(messageId));
  }
  res.json({ success: true, received: true });
});

module.exports = router;
