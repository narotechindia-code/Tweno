// TWENO — DEVELOPER PLATFORM & API KEYS CONTROLLER
// CHANNEL-SCOPED CREDENTIALS, RATE LIMITING, AUDIT LOGS, WEBHOOKS & INTERACTIVE DOCS

const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const db = require('../database/db');
const { logAudit, hashSecret } = require('../middleware/auth');
const urlHelper = require('../services/urlHelper');
const { safeFetch } = require('../utils/safeFetch');
const { apiKeyLimiter } = require('../utils/rateLimiters');
const { sendSafeError } = require('../utils/logger');

// ==========================================
// 1. DEVELOPER API KEYS LIFECYCLE
// ==========================================

// List API Keys with usage metrics
router.get('/keys', (req, res) => {
  const orgId = req.organizationId;
  const keys = db.prepare(`
    SELECT k.id, k.name, k.key_prefix, k.permissions, k.environment, k.rate_limit_per_min, 
           k.inactivity_timeout_days, k.last_used_at, k.expires_at, k.status, k.created_at,
           (SELECT COUNT(*) FROM api_key_logs WHERE api_key_id = k.id AND organization_id = k.organization_id) as total_requests,
           (SELECT COUNT(*) FROM api_key_logs WHERE api_key_id = k.id AND organization_id = k.organization_id AND status_code >= 400) as error_count
    FROM api_keys k
    WHERE k.organization_id = ?
    ORDER BY k.created_at DESC
  `).all(orgId);

  const now = new Date();
  const enhancedKeys = keys.map(k => {
    let status = k.status;
    if (status === 'active' && k.expires_at) {
      const expDate = new Date(k.expires_at);
      if (expDate <= now) {
        status = 'expired';
      } else if (expDate.getTime() - now.getTime() < 7 * 24 * 60 * 60 * 1000) {
        status = 'expiring_soon';
      }
    }
    return {
      ...k,
      display_status: status
    };
  });

  res.json({ success: true, data: enhancedKeys });
});

// Create API Key (Channel-aware Scopes & SHA-256 Storage)
router.post('/keys', apiKeyLimiter, (req, res) => {
  const orgId = req.organizationId;
  const org = req.organization;
  const {
    name,
    permissions = ['customers.read', 'customers.write', 'orders.read'],
    environment = 'production',
    rate_limit_per_min = 60,
    expires_at = null,
    inactivity_timeout_days = 90
  } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ success: false, error: 'Key name is required' });
  }

  // Filter requested permissions against organization channel capabilities
  const finalPermissions = [];
  const requestedPerms = Array.isArray(permissions) ? permissions : [permissions];

  for (const perm of requestedPerms) {
    if (perm.startsWith('whatsapp.') && org.whatsapp_enabled === 0) continue;
    if (perm.startsWith('email.') && org.email_enabled === 0) continue;
    if (perm.startsWith('sms.') && org.sms_enabled === 0) continue;
    if (perm.startsWith('telegram.') && org.telegram_enabled === 0) continue;
    if (perm.startsWith('discord.') && org.discord_enabled === 0) continue;
    finalPermissions.push(perm);
  }

  if (finalPermissions.length === 0) {
    finalPermissions.push('customers.read');
  }

  const id = 'key-' + Date.now();
  const rawToken = crypto.randomBytes(24).toString('hex');
  const prefixPrefix = environment === 'production' ? 'tb_live_' : 'tb_test_';
  const fullSecret = `${prefixPrefix}${rawToken}`;
  const prefix = fullSecret.slice(0, 14);
  const secretHash = hashSecret(fullSecret);
  const now = new Date().toISOString();

  try {
    db.prepare(`
      INSERT INTO api_keys (id, organization_id, name, key_prefix, key_secret, secret_hash, permissions, environment, rate_limit_per_min, inactivity_timeout_days, expires_at, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
    `).run(
      id, orgId, name.trim(), prefix, secretHash, secretHash,
      JSON.stringify(finalPermissions),
      environment,
      parseInt(rate_limit_per_min, 10) || 60,
      parseInt(inactivity_timeout_days, 10) || 90,
      expires_at || null,
      now
    );

    logAudit(req, 'CREATE', 'API_KEY', id, `Created API key '${name}' (${environment}, ${finalPermissions.length} scopes)`);

    res.status(201).json({
      success: true,
      message: 'API key created successfully. Save your secret key now; it will never be displayed again.',
      id,
      name: name.trim(),
      prefix,
      secret: fullSecret,
      permissions: finalPermissions,
      environment,
      rate_limit_per_min: parseInt(rate_limit_per_min, 10) || 60,
      expires_at: expires_at || null
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to create API key', 500);
  }
});

// Update API Key Scopes / Status / Rate Limit
router.put('/keys/:id', (req, res) => {
  const orgId = req.organizationId;
  const { name, permissions, rate_limit_per_min, inactivity_timeout_days, expires_at, status } = req.body;

  const key = db.prepare('SELECT id, name FROM api_keys WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!key) return res.status(404).json({ success: false, error: 'API Key not found' });

  const now = new Date().toISOString();

  try {
    db.prepare(`
      UPDATE api_keys SET 
        name = COALESCE(?, name),
        permissions = COALESCE(?, permissions),
        rate_limit_per_min = COALESCE(?, rate_limit_per_min),
        inactivity_timeout_days = COALESCE(?, inactivity_timeout_days),
        expires_at = ?,
        status = COALESCE(?, status)
      WHERE id = ? AND organization_id = ?
    `).run(
      name ? name.trim() : null,
      permissions ? JSON.stringify(permissions) : null,
      rate_limit_per_min ? parseInt(rate_limit_per_min, 10) : null,
      inactivity_timeout_days ? parseInt(inactivity_timeout_days, 10) : null,
      expires_at !== undefined ? (expires_at || null) : undefined,
      status || null,
      key.id,
      orgId
    );

    logAudit(req, 'UPDATE', 'API_KEY', key.id, `Updated API key configuration for '${name || key.name}'`);

    res.json({ success: true, message: 'API key configuration updated successfully' });
  } catch (err) {
    sendSafeError(res, err, 'Failed to update API key', 500);
  }
});

// Rotate API Key Secret
router.post('/keys/:id/rotate', apiKeyLimiter, (req, res) => {
  const orgId = req.organizationId;
  const key = db.prepare('SELECT * FROM api_keys WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!key) return res.status(404).json({ success: false, error: 'API Key not found' });

  const rawToken = crypto.randomBytes(24).toString('hex');
  const prefixPrefix = key.environment === 'production' ? 'tb_live_' : 'tb_test_';
  const fullSecret = `${prefixPrefix}${rawToken}`;
  const prefix = fullSecret.slice(0, 14);
  const secretHash = hashSecret(fullSecret);
  const now = new Date().toISOString();

  try {
    db.prepare(`
      UPDATE api_keys SET 
        key_prefix = ?,
        key_secret = ?,
        secret_hash = ?,
        status = 'active',
        last_used_at = NULL
      WHERE id = ? AND organization_id = ?
    `).run(prefix, secretHash, secretHash, key.id, orgId);

    logAudit(req, 'ROTATE', 'API_KEY', key.id, `Rotated secret credentials for API key '${key.name}'`);

    res.json({
      success: true,
      message: 'API Key secret rotated successfully. Old secret is immediately revoked.',
      id: key.id,
      prefix,
      newSecret: fullSecret
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to rotate API key', 500);
  }
});

// Revoke API Key
router.post('/keys/:id/revoke', (req, res) => {
  const orgId = req.organizationId;
  const key = db.prepare('SELECT id, name FROM api_keys WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!key) return res.status(404).json({ success: false, error: 'API Key not found' });

  db.prepare("UPDATE api_keys SET status = 'revoked' WHERE id = ? AND organization_id = ?").run(key.id, orgId);
  logAudit(req, 'REVOKE', 'API_KEY', key.id, `Revoked API key '${key.name}'`);

  res.json({ success: true, message: 'API key revoked successfully' });
});

// Delete API Key
router.delete('/keys/:id', (req, res) => {
  const orgId = req.organizationId;
  const key = db.prepare('SELECT id, name FROM api_keys WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!key) return res.status(404).json({ success: false, error: 'API Key not found' });

  db.prepare('DELETE FROM api_key_logs WHERE api_key_id = ? AND organization_id = ?').run(key.id, orgId);
  db.prepare('DELETE FROM api_keys WHERE id = ? AND organization_id = ?').run(key.id, orgId);

  logAudit(req, 'DELETE', 'API_KEY', key.id, `Deleted API key '${key.name}'`);

  res.json({ success: true, message: 'API key deleted successfully' });
});

// Usage Metrics
router.get('/keys/:id/metrics', (req, res) => {
  const orgId = req.organizationId;
  const key = db.prepare('SELECT * FROM api_keys WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!key) return res.status(404).json({ success: false, error: 'API Key not found' });

  const totalReqs = db.prepare('SELECT COUNT(*) as c, AVG(response_time_ms) as avg_latency FROM api_key_logs WHERE api_key_id = ? AND organization_id = ?').get(key.id, orgId);
  const successReqs = db.prepare('SELECT COUNT(*) as c FROM api_key_logs WHERE api_key_id = ? AND organization_id = ? AND status_code < 400').get(key.id, orgId);
  const failedReqs = db.prepare('SELECT COUNT(*) as c FROM api_key_logs WHERE api_key_id = ? AND organization_id = ? AND status_code >= 400').get(key.id, orgId);
  const rateLimitedReqs = db.prepare('SELECT COUNT(*) as c FROM api_key_logs WHERE api_key_id = ? AND organization_id = ? AND status_code = 429').get(key.id, orgId);

  const endpointBreakdown = db.prepare(`
    SELECT endpoint, method, COUNT(*) as count, AVG(response_time_ms) as avg_latency 
    FROM api_key_logs 
    WHERE api_key_id = ? AND organization_id = ?
    GROUP BY endpoint, method 
    ORDER BY count DESC LIMIT 10
  `).all(key.id, orgId);

  res.json({
    success: true,
    data: {
      key_id: key.id,
      name: key.name,
      prefix: key.key_prefix,
      status: key.status,
      last_used_at: key.last_used_at,
      metrics: {
        total_requests: totalReqs ? totalReqs.c : 0,
        successful_requests: successReqs ? successReqs.c : 0,
        failed_requests: failedReqs ? failedReqs.c : 0,
        rate_limited_requests: rateLimitedReqs ? rateLimitedReqs.c : 0,
        average_latency_ms: totalReqs && totalReqs.avg_latency ? Math.round(totalReqs.avg_latency) : 0,
        endpoint_breakdown: endpointBreakdown
      }
    }
  });
});

// Request Activity Logs
router.get('/keys/:id/logs', (req, res) => {
  const orgId = req.organizationId;
  const key = db.prepare('SELECT id, name FROM api_keys WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!key) return res.status(404).json({ success: false, error: 'API Key not found' });

  const { page = 1, limit = 50 } = req.query;
  const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);

  const logs = db.prepare(`
    SELECT id, endpoint, method, status_code, response_time_ms, ip_address, user_agent, error_reason, created_at
    FROM api_key_logs
    WHERE api_key_id = ? AND organization_id = ?
    ORDER BY created_at DESC
    LIMIT ? OFFSET ?
  `).all(key.id, orgId, parseInt(limit, 10), offset);

  const total = db.prepare('SELECT COUNT(*) as c FROM api_key_logs WHERE api_key_id = ? AND organization_id = ?').get(key.id, orgId);

  res.json({
    success: true,
    data: logs,
    pagination: {
      total: total ? total.c : 0,
      page: parseInt(page, 10),
      limit: parseInt(limit, 10)
    }
  });
});

// ==========================================
// 2. WEBHOOK MANAGEMENT
// ==========================================
router.get('/webhooks', (req, res) => {
  const orgId = req.organizationId;
  const webhooks = db.prepare(`
    SELECT w.*,
      (SELECT COUNT(*) FROM webhook_deliveries WHERE webhook_id = w.id AND organization_id = w.organization_id) as total_deliveries,
      (SELECT COUNT(*) FROM webhook_deliveries WHERE webhook_id = w.id AND organization_id = w.organization_id AND status = 'failed') as failed_deliveries
    FROM webhooks w 
    WHERE w.organization_id = ? 
    ORDER BY w.created_at DESC
  `).all(orgId);

  res.json({ success: true, data: webhooks });
});

router.post('/webhooks', (req, res) => {
  const orgId = req.organizationId;
  const { url, events = ['order.created', 'message.received'] } = req.body;

  if (!url || !url.trim().startsWith('http')) {
    return res.status(400).json({ success: false, error: 'A valid HTTPS/HTTP webhook destination URL is required' });
  }

  const id = 'wh-' + Date.now();
  const secret = 'whsec_' + crypto.randomBytes(24).toString('hex');
  const now = new Date().toISOString();

  try {
    db.prepare(`
      INSERT INTO webhooks (id, organization_id, url, secret, events, status, failure_count, created_at)
      VALUES (?, ?, ?, ?, ?, 'active', 0, ?)
    `).run(id, orgId, url.trim(), secret, JSON.stringify(events), now);

    logAudit(req, 'CREATE', 'WEBHOOK', id, `Registered webhook subscription for '${url}'`);

    res.status(201).json({
      success: true,
      message: 'Webhook subscription created successfully. Copy the signing secret now; it will not be displayed again.',
      id,
      secret
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to register webhook', 500);
  }
});

router.put('/webhooks/:id', (req, res) => {
  const orgId = req.organizationId;
  const { url, events, status } = req.body;

  const wh = db.prepare('SELECT id, url FROM webhooks WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!wh) return res.status(404).json({ success: false, error: 'Webhook not found' });

  try {
    db.prepare(`
      UPDATE webhooks SET 
        url = COALESCE(?, url),
        events = COALESCE(?, events),
        status = COALESCE(?, status)
      WHERE id = ? AND organization_id = ?
    `).run(url ? url.trim() : null, events ? JSON.stringify(events) : null, status || null, wh.id, orgId);

    logAudit(req, 'UPDATE', 'WEBHOOK', wh.id, `Updated webhook configuration for '${url || wh.url}'`);

    res.json({ success: true, message: 'Webhook updated successfully' });
  } catch (err) {
    sendSafeError(res, err, 'Failed to update webhook', 500);
  }
});

router.delete('/webhooks/:id', (req, res) => {
  const orgId = req.organizationId;
  const wh = db.prepare('SELECT id, url FROM webhooks WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!wh) return res.status(404).json({ success: false, error: 'Webhook not found' });

  db.prepare('DELETE FROM webhook_deliveries WHERE webhook_id = ? AND organization_id = ?').run(wh.id, orgId);
  db.prepare('DELETE FROM webhooks WHERE id = ? AND organization_id = ?').run(wh.id, orgId);
  logAudit(req, 'DELETE', 'WEBHOOK', wh.id, `Deleted webhook endpoint '${wh.url}'`);

  res.json({ success: true, message: 'Webhook deleted successfully' });
});

// Test Webhook Dispatch (SSRF Protected via safeFetch)
router.post('/webhooks/:id/test', async (req, res) => {
  const orgId = req.organizationId;
  const wh = db.prepare('SELECT * FROM webhooks WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!wh) return res.status(404).json({ success: false, error: 'Webhook not found' });

  const deliveryId = 'del-' + Date.now();
  const event = 'ping.test';
  const payload = {
    event,
    timestamp: new Date().toISOString(),
    webhook_id: wh.id,
    organization_id: orgId,
    client_name: req.organization?.name || 'TWENO',
    data: { message: 'Test delivery from TWENO CRM', test: true }
  };

  const payloadStr = JSON.stringify(payload);
  const signature = crypto.createHmac('sha256', wh.secret).update(payloadStr).digest('hex');

  const startTime = Date.now();
  let status = 'failed';
  let responseStatus = null;
  let responseBody = null;
  let errorMsg = null;

  try {
    const fetchRes = await safeFetch(wh.url, {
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

  db.prepare(`
    INSERT INTO webhook_deliveries (id, organization_id, webhook_id, event, payload, response_status, response_body, latency_ms, status, error_message, attempts, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `).run(deliveryId, orgId, wh.id, event, payloadStr, responseStatus, responseBody, latency, status, errorMsg, now);

  logAudit(req, 'TEST', 'WEBHOOK', wh.id, `Test delivery to '${wh.url}': ${status}`);

  res.json({
    success: status === 'success',
    deliveryId,
    status,
    responseStatus,
    latency_ms: latency,
    error: errorMsg
  });
});

// Rotate Webhook Secret
router.post('/webhooks/:id/rotate-secret', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const wh = isSuper
    ? db.prepare('SELECT * FROM webhooks WHERE id = ?').get(req.params.id)
    : db.prepare('SELECT * FROM webhooks WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!wh) return res.status(404).json({ success: false, error: 'Webhook not found' });

  const newSecret = 'wh_sec_' + crypto.randomBytes(24).toString('hex');
  const now = new Date().toISOString();

  db.prepare('UPDATE webhooks SET secret = ?, updated_at = ? WHERE id = ? AND organization_id = ?').run(newSecret, now, wh.id, wh.organization_id);
  logAudit(req, 'ROTATE_SECRET', 'WEBHOOK', wh.id, `Rotated signing secret for webhook '${wh.url}'`);

  res.json({ success: true, secret: newSecret, message: 'Webhook signing secret rotated successfully' });
});

// Webhook Delivery History Logs
router.get('/webhooks/:id/deliveries', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const wh = isSuper
    ? db.prepare('SELECT * FROM webhooks WHERE id = ?').get(req.params.id)
    : db.prepare('SELECT * FROM webhooks WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!wh) return res.status(404).json({ success: false, error: 'Webhook not found' });

  const deliveries = db.prepare(`
    SELECT * FROM webhook_deliveries WHERE webhook_id = ? AND organization_id = ? ORDER BY created_at DESC LIMIT 50
  `).all(wh.id, wh.organization_id);

  res.json({ success: true, data: deliveries });
});

// Retry Webhook Delivery (SSRF Protected)
router.post('/webhooks/:id/retry/:deliveryId', async (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const wh = isSuper
    ? db.prepare('SELECT * FROM webhooks WHERE id = ?').get(req.params.id)
    : db.prepare('SELECT * FROM webhooks WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!wh) return res.status(404).json({ success: false, error: 'Webhook not found' });

  const delivery = db.prepare('SELECT * FROM webhook_deliveries WHERE id = ? AND webhook_id = ? AND organization_id = ?').get(req.params.deliveryId, wh.id, wh.organization_id);
  if (!delivery) return res.status(404).json({ success: false, error: 'Delivery record not found' });

  const signature = crypto.createHmac('sha256', wh.secret).update(delivery.payload).digest('hex');
  const startTime = Date.now();
  let status = 'failed';
  let responseStatus = null;
  let responseBody = null;
  let errorMsg = null;

  try {
    const fetchRes = await safeFetch(wh.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-TWENO-Signature': signature,
        'X-TWENO-Event': delivery.event,
        'User-Agent': 'TWENO-Enterprise-Webhook-Dispatcher/1.0'
      },
      body: delivery.payload,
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

  db.prepare(`
    UPDATE webhook_deliveries SET
      response_status = ?, response_body = ?, latency_ms = ?, status = ?, error_message = ?, attempts = attempts + 1
    WHERE id = ? AND organization_id = ?
  `).run(responseStatus, responseBody, latency, status, errorMsg, delivery.id, wh.organization_id);

  logAudit(req, 'RETRY', 'WEBHOOK', wh.id, `Retried delivery ${delivery.id} to '${wh.url}': ${status}`);

  res.json({
    success: status === 'success',
    deliveryId: delivery.id,
    status,
    responseStatus,
    latency_ms: latency,
    error: errorMsg
  });
});

// ==========================================
// 3. INTERACTIVE DEVELOPER DOCUMENTATION API
// ==========================================
router.get('/docs', (req, res) => {
  const apiBaseUrl = urlHelper.getApiBaseUrl(req);
  const publicWebhookUrl = urlHelper.getPublicWebhookUrl(req);
  const org = req.organization;

  const availableScopes = [
    { scope: 'customers.read', category: 'Customers', description: 'Read customer profiles, tags, and timeline' },
    { scope: 'customers.write', category: 'Customers', description: 'Create and update customer records' },
    { scope: 'orders.read', category: 'Orders', description: 'Read customer orders and revenue data' },
    { scope: 'orders.write', category: 'Orders', description: 'Create and update order records' },
    { scope: 'otp.generate', category: 'Authentication', description: 'Generate persistent 6-digit verification OTP' },
    { scope: 'otp.verify', category: 'Authentication', description: 'Validate OTP codes against attempt limits' },
    { scope: 'campaigns.read', category: 'Broadcasts', description: 'Read campaign records and metrics' },
    { scope: 'campaigns.send', category: 'Broadcasts', description: 'Launch and schedule multi-channel broadcasts' },
    { scope: 'flows.read', category: 'Flows', description: 'Read conversation flow graphs and analytics' },
    { scope: 'flows.execute', category: 'Flows', description: 'Execute flow state steps and transitions' },
    { scope: 'webhooks.read', category: 'Webhooks', description: 'Read webhook configurations and delivery logs' },
    { scope: 'webhooks.write', category: 'Webhooks', description: 'Create and manage webhook subscriptions' }
  ];

  if (org.whatsapp_enabled) {
    availableScopes.push(
      { scope: 'whatsapp.send', category: 'WhatsApp', description: 'Send outbound WhatsApp text, quick replies, list, and media messages' },
      { scope: 'whatsapp.read', category: 'WhatsApp', description: 'Read WhatsApp messages and conversation histories' }
    );
  }

  if (org.email_enabled) {
    availableScopes.push(
      { scope: 'email.send', category: 'Email', description: 'Send transactional and marketing emails' },
      { scope: 'email.read', category: 'Email', description: 'Read email delivery statuses and logs' }
    );
  }

  if (org.sms_enabled) {
    availableScopes.push(
      { scope: 'sms.send', category: 'SMS', description: 'Dispatch single and batch SMS messages' }
    );
  }

  if (org.telegram_enabled) {
    availableScopes.push(
      { scope: 'telegram.send', category: 'Telegram', description: 'Send outbound Telegram messages, media, and buttons' },
      { scope: 'telegram.read', category: 'Telegram', description: 'Read Telegram messages and conversation histories' }
    );
  }

  if (org.discord_enabled) {
    availableScopes.push(
      { scope: 'discord.send', category: 'Discord', description: 'Send outbound Discord DMs and channel messages' },
      { scope: 'discord.read', category: 'Discord', description: 'Read Discord conversations and ticket messages' }
    );
  }

  const endpoints = [
    {
      method: 'GET',
      path: '/customers',
      scope: 'customers.read',
      summary: 'List customers with pagination and search',
      params: { page: 1, limit: 20, search: 'Rahul', status: 'Customer' }
    },
    {
      method: 'POST',
      path: '/customers',
      scope: 'customers.write',
      summary: 'Create a new customer profile with custom fields',
      body: { name: 'Priya Sharma', phone: '+1-000-000-0000', email: 'priya@example.com', company: 'Priya Retail', source: 'api' }
    },
    {
      method: 'GET',
      path: '/customers/:id',
      scope: 'customers.read',
      summary: 'Retrieve Customer 360 profile with orders, notes, and timeline',
      params: { id: 'cust-1001' }
    },
    {
      method: 'PUT',
      path: '/customers/:id',
      scope: 'customers.write',
      summary: 'Update existing customer fields or contact details',
      body: { company: 'Priya Group', city: 'Mumbai' }
    },
    {
      method: 'GET',
      path: '/orders',
      scope: 'orders.read',
      summary: 'List customer orders with status filtering',
      params: { page: 1, limit: 20, status: 'Processing' }
    },
    {
      method: 'POST',
      path: '/orders',
      scope: 'orders.write',
      summary: 'Create order, update customer total spend/AOV, and trigger automations',
      body: { customer_id: 'cust-1001', total_amount: 2499, payment_status: 'Paid', shipping_status: 'Processing' }
    },
    {
      method: 'GET',
      path: '/orders/:id',
      scope: 'orders.read',
      summary: 'Get single order detail with order items',
      params: { id: 'ord-1001' }
    },
    {
      method: 'PUT',
      path: '/orders/:id',
      scope: 'orders.write',
      summary: 'Update order status, shipping status, and tracking code',
      body: { status: 'Delivered', shipping_status: 'Delivered', tracking_number: 'TRK-98765' }
    },
    ...(org.whatsapp_enabled ? [{
      method: 'POST',
      path: '/messages/whatsapp',
      scope: 'whatsapp.send',
      summary: 'Send outbound WhatsApp message (Text, Quick Reply Buttons, List, Poll, Media)',
      body: { phone: '+1-000-000-0000', message: 'Hello! Your order has been dispatched.', message_type: 'text' }
    }] : []),
    ...(org.email_enabled ? [{
      method: 'POST',
      path: '/messages/email',
      scope: 'email.send',
      summary: 'Send transactional or formatted HTML email',
      body: { to: 'customer@example.com', subject: 'Your Invoice', body: 'Thank you for your order!' }
    }] : []),
    ...(org.sms_enabled ? [{
      method: 'POST',
      path: '/messages/sms',
      scope: 'sms.send',
      summary: 'Send single or transactional SMS',
      body: { to: '9876543210', message: 'Your order is confirmed.' }
    }] : []),
    ...(org.telegram_enabled ? [{
      method: 'POST',
      path: '/telegram/send',
      scope: 'telegram.send',
      summary: 'Send outbound Telegram message, media, or buttons',
      body: { chat_id: '123456789', text: 'Hello from TWENO!' }
    }] : []),
    ...(org.discord_enabled ? [{
      method: 'POST',
      path: '/discord/send',
      scope: 'discord.send',
      summary: 'Send outbound Discord DM or channel message',
      body: { user_id: '123456789012345678', text: 'Hello from TWENO!' }
    }] : []),
    {
      method: 'POST',
      path: '/otp/generate',
      scope: 'otp.generate',
      summary: 'Generate 6-digit persistent OTP with attempt limit & cooldown',
      body: { identifier: '+1-000-000-0000', channel: 'sms', purpose: 'Login' }
    },
    {
      method: 'POST',
      path: '/otp/verify',
      scope: 'otp.verify',
      summary: 'Verify 6-digit OTP code',
      body: { identifier: '+1-000-000-0000', pin: '482910' }
    },
    {
      method: 'POST',
      path: '/broadcasts',
      scope: 'campaigns.send',
      summary: 'Create and launch multi-channel broadcast campaign',
      body: { name: 'Spring Promo', channel: 'whatsapp', message_body: 'Hello {{customer_name}}, enjoy 20% off today!' }
    },
    {
      method: 'POST',
      path: '/automations/trigger',
      scope: 'campaigns.send',
      summary: 'Trigger event-driven automation workflow',
      body: { event: 'order.created', payload: { order_number: 'ORD-9821', total_amount: 1500 } }
    },
    {
      method: 'POST',
      path: '/webhooks/test',
      scope: 'webhooks.write',
      summary: 'Test webhook delivery with HMAC-SHA256 signature',
      body: { url: 'https://client-domain.com/webhook', event: 'ping.test' }
    }
  ];

  res.json({
    success: true,
    data: {
      organizationName: org.name,
      apiBaseUrl,
      publicWebhookUrl,
      authentication: {
        type: 'Bearer Token Header',
        header: 'Authorization: Bearer tb_live_YOUR_SECRET_KEY',
        alternativeHeader: 'x-api-key: tb_live_YOUR_SECRET_KEY'
      },
      availableScopes,
      endpoints,
      codeSamples: {
        curl: `curl -X GET "${apiBaseUrl}/customers" \\\n  -H "Authorization: Bearer tb_live_YOUR_SECRET_KEY"`,
        javascript: `const res = await fetch('${apiBaseUrl}/customers', {\n  headers: {\n    'Authorization': 'Bearer tb_live_YOUR_SECRET_KEY'\n  }\n});\nconst data = await res.json();\nconsole.log(data);`,
        python: `import requests\n\nheaders = {'Authorization': 'Bearer tb_live_YOUR_SECRET_KEY'}\nresponse = requests.get('${apiBaseUrl}/customers', headers=headers)\nprint(response.json())`,
        php: `$ch = curl_init('${apiBaseUrl}/customers');\ncurl_setopt($ch, CURLOPT_HTTPHEADER, ['Authorization: Bearer tb_live_YOUR_SECRET_KEY']);\ncurl_setopt($ch, CURLOPT_RETURNTRANSFER, true);\n$response = curl_exec($ch);\ncurl_close($ch);\n$data = json_decode($response, true);`
      }
    }
  });
});

module.exports = router;
