// TWENO — SMS ROUTE CONTROLLER
// REAL PROVIDER DISPATCH, TENANT BRANDING & CHANNEL ENFORCEMENT

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { logAudit, checkChannelEnabled } = require('../middleware/auth');
const SMSService = require('../services/smsService');
const { genId } = require('../utils/id');
const { otpLimiter } = require('../utils/rateLimiters');
const { sendSafeError } = require('../utils/logger');

// Apply Channel Guard to all SMS routes
router.use(checkChannelEnabled('sms'));

// 1. SMS overview & real provider configuration
router.get('/overview', (req, res) => {
  const orgId = req.organizationId;
  const count = db.prepare("SELECT COUNT(*) as c FROM messages WHERE organization_id = ? AND channel = 'sms'").get(orgId);
  const templates = db.prepare("SELECT * FROM templates WHERE organization_id = ? AND channel = 'sms'").all(orgId);
  const branding = db.prepare('SELECT sms_sender_id FROM branding_settings WHERE organization_id = ?').get(orgId);

  const isConfigured = SMSService.isConfigured();
  const providerName = SMSService.getProviderName();

  res.json({
    success: true,
    configured: isConfigured,
    provider: providerName,
    senderId: branding?.sms_sender_id || process.env.SMS_SENDER_ID || (isConfigured ? 'TWENO' : null),
    totalSent: count ? count.c : 0,
    templates: templates
  });
});

// 2. Send SMS
router.post('/send', async (req, res) => {
  const orgId = req.organizationId;
  const { phone, message, media_url, mediaUrl } = req.body;

  if (!phone || !message) {
    return res.status(400).json({ success: false, error: 'Phone number and message text are required' });
  }

  const rawMedia = media_url || mediaUrl;
  let publicMediaUrl = null;
  let fullMessage = message;
  if (rawMedia) {
    const { resolvePublicMediaUrl } = require('../services/urlHelper');
    publicMediaUrl = resolvePublicMediaUrl(rawMedia, req);
    if (publicMediaUrl) {
      fullMessage = `${message}\n\nMedia: ${publicMediaUrl}`;
    }
  }

  const branding = db.prepare('SELECT sms_sender_id FROM branding_settings WHERE organization_id = ?').get(orgId);
  const senderId = branding?.sms_sender_id || 'TWENO';
  const now = new Date().toISOString();

  // Find or create customer
  let cust = db.prepare('SELECT id FROM customers WHERE phone = ? AND organization_id = ?').get(phone.trim(), orgId);
  if (!cust) {
    const custId = genId('cust');
    db.prepare("INSERT INTO customers (id, organization_id, name, phone, status, preferred_channel, created_at, updated_at) VALUES (?, ?, ?, ?, 'Customer', 'sms', ?, ?)").run(custId, orgId, phone.trim(), phone.trim(), now, now);
    cust = { id: custId };
  }

  let conv = db.prepare("SELECT id FROM conversations WHERE customer_id = ? AND channel = 'sms' AND organization_id = ?").get(cust.id, orgId);
  if (!conv) {
    const convId = genId('conv');
    db.prepare("INSERT INTO conversations (id, organization_id, customer_id, channel, subject, status, last_message_at, created_at, updated_at) VALUES (?, ?, ?, 'sms', 'SMS Thread', 'open', ?, ?, ?)").run(convId, orgId, cust.id, now, now, now);
    conv = { id: convId };
  }

  try {
    const result = await SMSService.sendSMS({ to: phone, message: fullMessage });
    const msgId = result.messageId || genId('sms');

    db.prepare(`
      INSERT INTO messages (id, organization_id, conversation_id, channel, direction, sender_name, sender_id, recipient_id, content, media_url, status, metadata, created_at)
      VALUES (?, ?, ?, 'sms', 'outbound', ?, ?, ?, ?, ?, 'sent', ?, ?)
    `).run(msgId, orgId, conv.id, req.user?.name || 'Agent', senderId, phone, fullMessage, publicMediaUrl || null, JSON.stringify({ provider: result.provider }), now);

    db.prepare('UPDATE conversations SET last_message_at = ?, updated_at = ? WHERE id = ? AND organization_id = ?').run(now, now, conv.id, orgId);

    logAudit(req, 'SEND', 'SMS', msgId, `Sent SMS message to ${phone} via ${result.provider} (Sender ID: ${senderId})`);

    res.status(201).json({ success: true, message: 'SMS message dispatched successfully', id: msgId, provider: result.provider, media_url: publicMediaUrl });
  } catch (err) {
    sendSafeError(res, err, 'Failed to send SMS', 400);
  }
});

// 3. Persistent 6-Digit OTP Generator
router.post('/otp/generate', otpLimiter, async (req, res) => {
  const orgId = req.organizationId;
  const { phone, purpose = 'Account Verification' } = req.body;

  if (!phone) {
    return res.status(400).json({ success: false, error: 'Phone number is required' });
  }

  const cleanPhone = phone.replace(/[^0-9]/g, '');

  try {
    const otpData = await SMSService.generateOTP({
      identifier: cleanPhone,
      channel: 'sms',
      purpose,
      orgId
    });

    logAudit(req, 'GENERATE', 'OTP', cleanPhone, `Generated verification OTP for ${cleanPhone}`);

    res.json({
      success: true,
      message: 'Persistent OTP generated and logged',
      phone: cleanPhone
    });
  } catch (e) {
    sendSafeError(res, e, 'Failed to generate OTP', 500);
  }
});

// 4. Persistent 6-Digit OTP Validator
router.post('/otp/verify', otpLimiter, (req, res) => {
  const orgId = req.organizationId;
  const { phone, pin } = req.body;

  if (!phone || !pin) {
    return res.status(400).json({ success: false, error: 'Phone number and PIN code are required' });
  }

  const cleanPhone = phone.replace(/[^0-9]/g, '');
  try {
    const result = SMSService.verifyOTP({
      identifier: cleanPhone,
      pin,
      orgId
    });

    if (result.verified) {
      logAudit(req, 'VERIFY', 'OTP', cleanPhone, `Successfully verified OTP for ${cleanPhone}`);
      return res.json({ success: true, verified: true, message: result.message });
    }

    res.status(400).json({ success: false, verified: false, error: result.error });
  } catch (err) {
    sendSafeError(res, err, 'Failed to verify OTP', 500);
  }
});

module.exports = router;
