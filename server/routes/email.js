// TWENO — EMAIL ROUTE CONTROLLER
// DUAL-TIER SMTP / ZOHO DISPATCH, BRANDED TEMPLATES, AND CLIENT CHANNEL ENFORCEMENT

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { logAudit, checkChannelEnabled } = require('../middleware/auth');
const EmailService = require('../services/emailService');
const SMSService = require('../services/smsService');
const { genId } = require('../utils/id');
const { otpLimiter } = require('../utils/rateLimiters');
const { sendSafeError } = require('../utils/logger');

// Apply Channel Guard to all Email routes
router.use(checkChannelEnabled('email'));

// 1. Get SMTP Gateway Status & Connectivity
router.get('/status', async (req, res) => {
  try {
    const status = await EmailService.verifyConnection();
    const branding = db.prepare('SELECT email_from_name, email_from_address, email_display_name FROM branding_settings WHERE organization_id = ?').get(req.organizationId);

    res.json({
      success: true,
      data: {
        ...status,
        activeSender: branding?.email_from_address || process.env.SMTP_USER || 'support@crm.local',
        displayName: branding?.email_display_name || req.organization.name
      }
    });
  } catch (e) {
    sendSafeError(res, e, 'Failed to verify email gateway status', 500);
  }
});

// 2. List Email Threads & Dispatches
router.get('/inbox', (req, res) => {
  const orgId = req.organizationId;
  const emails = db.prepare(`
    SELECT m.*, c.name as customer_name, c.email as customer_email, conv.subject 
    FROM messages m
    JOIN conversations conv ON m.conversation_id = conv.id
    JOIN customers c ON conv.customer_id = c.id
    WHERE m.organization_id = ? AND m.channel = 'email'
    ORDER BY m.created_at DESC
  `).all(orgId);

  res.json({ success: true, data: emails });
});

// 3. Predefined & Stored Email Templates for Active Organization
router.get('/templates', (req, res) => {
  const orgId = req.organizationId;
  const orgName = req.organization.name;
  const dbTemplates = db.prepare("SELECT * FROM templates WHERE organization_id = ? AND channel = 'email'").all(orgId);

  const standardTemplates = [
    {
      id: 'tpl_order_confirm',
      name: 'Order Confirmation & Invoice',
      category: 'Transactional',
      subject: `Order Confirmation #{{order_id}} — ${orgName}`,
      body: 'Hello {{customer_name}}, your order #{{order_id}} has been placed successfully.'
    },
    {
      id: 'tpl_status_update',
      name: 'Order Status & Tracking Alert',
      category: 'Fulfillment',
      subject: `Order Status Update: #{{order_id}} is now {{status}} — ${orgName}`,
      body: 'Hello {{customer_name}}, your order status has been updated to {{status}}.'
    },
    {
      id: 'tpl_otp_verify',
      name: 'Security OTP Verification',
      category: 'Authentication',
      subject: `Your ${orgName} Verification Code: {{otp_code}}`,
      body: 'Use 6-digit code {{otp_code}} to complete verification. Valid for 10 minutes.'
    },
    {
      id: 'tpl_marketing_newsletter',
      name: 'Promotional Newsletter',
      category: 'Marketing',
      subject: `Special Announcement from ${orgName}`,
      body: 'Hello {{customer_name}},\n\nWe have exciting updates to share with you today.'
    }
  ];

  res.json({ success: true, data: [...standardTemplates, ...dbTemplates] });
});

// 4. Unified Email Dispatch Endpoint
router.post('/send', async (req, res) => {
  const orgId = req.organizationId;
  const orgName = req.organization.name;
  const branding = db.prepare('SELECT * FROM branding_settings WHERE organization_id = ?').get(orgId);

  const {
    to,
    recipient_id,
    subject,
    body,
    html,
    template_type = 'custom',
    variables = {},
    media_url,
    mediaUrl,
    customer_id
  } = req.body;

  const targetEmail = (to || recipient_id || '').trim();
  if (!targetEmail || !targetEmail.includes('@')) {
    return res.status(400).json({ success: false, error: 'Recipient email address is required' });
  }

  const now = new Date().toISOString();
  const rawMedia = media_url || mediaUrl;
  let publicMediaUrl = null;
  if (rawMedia) {
    const { resolvePublicMediaUrl } = require('../services/urlHelper');
    publicMediaUrl = resolvePublicMediaUrl(rawMedia, req);
  }

  const fromName = branding?.email_from_name || orgName;
  const fromAddress = branding?.email_from_address || process.env.SMTP_USER;

  let finalSubject = subject || `Message from ${orgName}`;
  let finalBody = body || html || '';

  try {
    const dispatchResult = await EmailService.sendEmail({
      to: targetEmail,
      subject: finalSubject,
      text: finalBody,
      html: html || undefined
    });

    let cust = null;
    if (customer_id) {
      cust = db.prepare('SELECT id, name FROM customers WHERE id = ? AND organization_id = ?').get(customer_id, orgId);
    }
    if (!cust) {
      cust = db.prepare('SELECT id, name FROM customers WHERE email = ? AND organization_id = ?').get(targetEmail, orgId);
    }
    if (!cust) {
      const custId = genId('cust');
      db.prepare("INSERT INTO customers (id, organization_id, name, email, status, preferred_channel, created_at, updated_at) VALUES (?, ?, ?, ?, 'Customer', 'email', ?, ?)").run(custId, orgId, targetEmail.split('@')[0], targetEmail, now, now);
      cust = { id: custId, name: targetEmail.split('@')[0] };
    }

    let conv = db.prepare("SELECT id FROM conversations WHERE customer_id = ? AND channel = 'email' AND organization_id = ?").get(cust.id, orgId);
    if (!conv) {
      const convId = genId('conv');
      db.prepare("INSERT INTO conversations (id, organization_id, customer_id, channel, subject, status, last_message_at, created_at, updated_at) VALUES (?, ?, ?, 'email', ?, 'open', ?, ?, ?)").run(convId, orgId, cust.id, finalSubject, now, now, now);
      conv = { id: convId };
    }

    const msgId = genId('msg');
    db.prepare(`
      INSERT INTO messages (id, organization_id, conversation_id, channel, direction, sender_name, sender_id, recipient_id, content, media_url, status, metadata, created_at)
      VALUES (?, ?, ?, 'email', 'outbound', ?, ?, ?, ?, ?, 'sent', ?, ?)
    `).run(
      msgId, orgId, conv.id, fromName, fromAddress || 'support@crm.local', targetEmail, finalBody,
      publicMediaUrl || null,
      JSON.stringify({ template_type, provider: dispatchResult?.provider || 'zoho_smtp' }),
      now
    );

    db.prepare('UPDATE conversations SET last_message_at = ?, updated_at = ? WHERE id = ? AND organization_id = ?').run(now, now, conv.id, orgId);

    logAudit(req, 'SEND', 'EMAIL', msgId, `Dispatched email '${finalSubject}' to ${targetEmail}`);

    res.status(201).json({
      success: true,
      message: 'Email dispatched successfully',
      id: msgId,
      status: 'delivered',
      provider: dispatchResult?.provider || 'zoho_smtp'
    });
  } catch (e) {
    sendSafeError(res, e, 'Email dispatch failed', 500);
  }
});

// 5. Diagnostic Test Email Endpoint
router.post('/test', async (req, res) => {
  const { to } = req.body;
  const orgName = req.organization.name;
  const targetEmail = (to || req.organization.business_email || process.env.SMTP_USER || '').trim();

  if (!targetEmail || !targetEmail.includes('@')) {
    return res.status(400).json({ success: false, error: 'Recipient email address is required' });
  }

  try {
    const result = await EmailService.sendEmail({
      to: targetEmail,
      subject: `[DIAGNOSTIC TEST] ${orgName} — Email Service Online`,
      html: `
        <div style="font-family: sans-serif; padding: 24px; background-color: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 6px;">
          <h2 style="color: #2563EB; margin-top: 0;">Email Connectivity Verification</h2>
          <p>This is a live diagnostic test email for <strong>${orgName}</strong> confirming your SMTP/API email gateway is operating successfully.</p>
          <div style="padding: 12px; background-color: #F8FAFC; border-left: 4px solid #2563EB; font-family: monospace; font-size: 12px;">
            Organization: ${orgName}<br>
            Timestamp: ${new Date().toISOString()}<br>
            Status: OPERATIONAL
          </div>
        </div>
      `,
      text: `Diagnostic Test Email from ${orgName} at ${new Date().toISOString()}`
    });

    res.json({
      success: true,
      message: `Diagnostic test email dispatched to ${targetEmail}`,
      details: result
    });
  } catch (e) {
    sendSafeError(res, e, 'Diagnostic test email failed', 500);
  }
});

// 6. 6-Digit Email OTP Dispatch (Rate Limited & Persistent)
router.post('/otp/send', otpLimiter, async (req, res) => {
  const orgId = req.organizationId;
  const { email, purpose = 'Account Verification' } = req.body;
  if (!email || !email.includes('@')) {
    return res.status(400).json({ success: false, error: 'A valid email address is required' });
  }

  const cleanEmail = email.trim().toLowerCase();

  try {
    const otpData = await SMSService.generateOTP({
      identifier: cleanEmail,
      channel: 'email',
      purpose,
      orgId
    });

    await EmailService.sendOTPEmail({
      to: cleanEmail,
      code: otpData.pin,
      purpose
    });

    logAudit(req, 'GENERATE', 'EMAIL_OTP', cleanEmail, `Generated verification OTP for ${cleanEmail}`);

    res.json({
      success: true,
      message: `Verification OTP dispatched to ${cleanEmail}`
    });
  } catch (e) {
    sendSafeError(res, e, 'Failed to dispatch email OTP', 500);
  }
});

module.exports = router;
