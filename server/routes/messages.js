// TWENO — PUBLIC DEVELOPER MESSAGING API
// UNIFIED DEVELOPER ROUTE FOR OMNICHANNEL OUTBOUND DISPATCH (WHATSAPP, EMAIL, SMS)

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { logAudit, requirePermission, checkChannelEnabled } = require('../middleware/auth');
const WhatsAppAdapter = require('../services/whatsappAdapter');
const EmailService = require('../services/emailService');
const SMSService = require('../services/smsService');

// 1. WhatsApp Outbound Message Dispatch
router.post('/whatsapp', checkChannelEnabled('whatsapp'), requirePermission('whatsapp.send'), async (req, res) => {
  const orgId = req.organizationId;
  const org = req.organization;
  const branding = db.prepare('SELECT whatsapp_display_name FROM branding_settings WHERE organization_id = ?').get(orgId);
  const channelSetting = db.prepare("SELECT sender_identity FROM channel_settings WHERE organization_id = ? AND channel = 'whatsapp'").get(orgId);

  const {
    phone,
    to,
    chatId,
    message,
    text,
    body,
    message_type = 'text',
    media_url,
    mediaUrl,
    fileUrl,
    filename,
    buttons = [],
    list = null,
    poll = null,
    session = channelSetting?.sender_identity || process.env.WAHA_SESSION || 'default'
  } = req.body;

  const targetPhone = phone || to || chatId;
  if (!targetPhone || !String(targetPhone).trim()) {
    return res.status(400).json({ success: false, error: 'Recipient phone number (phone/to/chatId) is required' });
  }

  const cleanPhone = String(targetPhone).replace(/[^0-9]/g, '');
  const targetChatId = `${cleanPhone}@c.us`;
  const messageBody = message || text || body || '';
  const senderDisplayName = branding?.whatsapp_display_name || org.name;
  const now = new Date().toISOString();

  try {
    let dispatchResult = null;

    if (message_type === 'reply_buttons' || message_type === 'buttons') {
      if (!buttons || buttons.length === 0) {
        return res.status(400).json({ success: false, error: 'Reply Buttons message requires at least 1 button.' });
      }
      if (buttons.length > 3) {
        return res.status(400).json({
          success: false,
          error: `WhatsApp Quick Reply Buttons only support up to 3 buttons. Provided ${buttons.length}. Use list message for 4+ choices.`
        });
      }

      dispatchResult = await WhatsAppAdapter.sendReplyButtons({
        session,
        chatId: targetChatId,
        body: messageBody || 'Please choose an option:',
        footer: senderDisplayName,
        buttons: buttons.map((b, idx) => ({
          id: b.id || b.key || `btn_${idx + 1}`,
          text: b.text || b.label || b.title || `Option ${idx + 1}`
        }))
      });
    } else if (message_type === 'poll') {
      const pollTitle = poll?.name || poll?.question || messageBody || 'Poll';
      const options = poll?.options || buttons.map(b => b.text || b.label);
      if (!options || options.length < 2) {
        return res.status(400).json({ success: false, error: 'Poll message requires at least 2 options.' });
      }

      dispatchResult = await WhatsAppAdapter.sendPoll({
        session,
        chatId: targetChatId,
        name: pollTitle,
        options,
        multipleAnswers: poll?.multipleAnswers || false
      });
    } else if (message_type === 'list') {
      if (!list || (!list.sections && !list.options)) {
        return res.status(400).json({ success: false, error: 'List message requires defined sections or options.' });
      }

      dispatchResult = await WhatsAppAdapter.sendListMessage({
        session,
        chatId: targetChatId,
        title: list.title || senderDisplayName,
        description: messageBody || 'Select an option:',
        buttonText: list.buttonText || 'View Options',
        sections: list.sections,
        options: list.options
      });
    } else if (message_type === 'media' || media_url || mediaUrl || fileUrl) {
      const targetMediaUrl = media_url || mediaUrl || fileUrl;
      dispatchResult = await WhatsAppAdapter.sendMediaMessage({
        session,
        chatId: targetChatId,
        fileUrl: targetMediaUrl,
        filename: filename || 'document',
        caption: messageBody
      });
    } else {
      if (!messageBody.trim()) {
        return res.status(400).json({ success: false, error: 'Message text is required' });
      }

      dispatchResult = await WhatsAppAdapter.sendTextMessage({
        session,
        chatId: targetChatId,
        text: messageBody.trim()
      });
    }

    const msgId = dispatchResult?.id || ('msg-' + Date.now());
    const initialStatus = dispatchResult?.status || 'submitted';

    // Auto-link customer within organization
    let cust = db.prepare('SELECT id, name FROM customers WHERE phone LIKE ? AND organization_id = ? LIMIT 1').get(`%${cleanPhone.slice(-10)}`, orgId);
    if (!cust) {
      const custId = 'cust-' + Date.now();
      db.prepare("INSERT INTO customers (id, organization_id, name, phone, status, preferred_channel, source, created_at, updated_at) VALUES (?, ?, ?, ?, 'Customer', 'whatsapp', 'api', ?, ?)").run(custId, orgId, cleanPhone, cleanPhone, now, now);
      cust = { id: custId, name: cleanPhone };
    }

    // Auto-link conversation
    let conv = db.prepare("SELECT id FROM conversations WHERE customer_id = ? AND channel = 'whatsapp' AND organization_id = ?").get(cust.id, orgId);
    if (!conv) {
      const convId = 'conv-' + Date.now();
      db.prepare("INSERT INTO conversations (id, organization_id, customer_id, channel, subject, status, last_message_at, created_at, updated_at) VALUES (?, ?, ?, 'whatsapp', 'WhatsApp API Message', 'open', ?, ?, ?)").run(convId, orgId, cust.id, now, now, now);
      conv = { id: convId };
    }

    db.prepare(`
      INSERT INTO messages (id, organization_id, conversation_id, channel, direction, sender_name, sender_id, recipient_id, content, media_url, status, metadata, created_at)
      VALUES (?, ?, ?, 'whatsapp', 'outbound', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      msgId, orgId, conv.id, req.user?.name || senderDisplayName, session, cleanPhone,
      messageBody || (poll?.name || 'Interactive WhatsApp Message'), media_url || mediaUrl || fileUrl || null,
      initialStatus, JSON.stringify({ message_type, api_request: true }), now
    );

    db.prepare('UPDATE conversations SET last_message_at = ?, updated_at = ? WHERE id = ?').run(now, now, conv.id);
    logAudit(req, 'SEND_API', 'WHATSAPP', msgId, `API dispatched WhatsApp message to ${cleanPhone}`);

    res.status(201).json({
      success: true,
      message: 'WhatsApp message submitted successfully',
      id: msgId,
      status: initialStatus,
      message_type,
      recipient: cleanPhone
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// 2. Email Outbound Message Dispatch
router.post('/email', checkChannelEnabled('email'), requirePermission('email.send'), async (req, res) => {
  const orgId = req.organizationId;
  const org = req.organization;
  const branding = db.prepare('SELECT email_from_name, email_from_address, email_reply_to, email_footer FROM branding_settings WHERE organization_id = ?').get(orgId);

  const {
    to,
    recipient_id,
    subject,
    body,
    content,
    html,
    text
  } = req.body;

  const targetEmail = (to || recipient_id || '').trim();
  if (!targetEmail || !targetEmail.includes('@')) {
    return res.status(400).json({ success: false, error: 'A valid recipient email address is required' });
  }

  const finalSubject = subject || `${org.name} Notification`;
  const finalBody = body || content || text || '';
  const finalHtml = html || `
    <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #1E293B; line-height: 1.6;">
      <div style="padding-bottom: 16px; border-bottom: 2px solid #E2E8F0; margin-bottom: 20px;">
        <h2 style="margin: 0; color: #0F172A;">${branding?.email_from_name || org.name}</h2>
      </div>
      <div style="font-size: 14px;">
        ${finalBody.replace(/\n/g, '<br/>')}
      </div>
      ${branding?.email_footer ? `
        <div style="margin-top: 32px; padding-top: 16px; border-top: 1px solid #E2E8F0; font-size: 11px; color: #64748B;">
          ${branding.email_footer.replace(/\n/g, '<br/>')}
        </div>
      ` : ''}
    </div>
  `;

  const fromName = branding?.email_from_name || org.name;
  const fromAddress = branding?.email_from_address || process.env.SMTP_USER;
  const now = new Date().toISOString();

  try {
    const dispatchResult = await EmailService.sendEmail({
      to: targetEmail,
      from: fromAddress ? `${fromName} <${fromAddress}>` : undefined,
      replyTo: branding?.email_reply_to || undefined,
      subject: finalSubject,
      html: finalHtml,
      text: finalBody
    });

    const msgId = dispatchResult?.messageId || ('msg-' + Date.now());

    // Auto-link customer & conversation
    let cust = db.prepare('SELECT id FROM customers WHERE email = ? AND organization_id = ?').get(targetEmail, orgId);
    if (!cust) {
      const custId = 'cust-' + Date.now();
      db.prepare("INSERT INTO customers (id, organization_id, name, phone, email, status, preferred_channel, source, created_at, updated_at) VALUES (?, ?, ?, '+1-000-000-0000', ?, 'Customer', 'email', 'api', ?, ?)").run(custId, orgId, targetEmail.split('@')[0], targetEmail, now, now);
      cust = { id: custId };
    }

    let conv = db.prepare("SELECT id FROM conversations WHERE customer_id = ? AND channel = 'email' AND organization_id = ?").get(cust.id, orgId);
    if (!conv) {
      const convId = 'conv-' + Date.now();
      db.prepare("INSERT INTO conversations (id, organization_id, customer_id, channel, subject, status, last_message_at, created_at, updated_at) VALUES (?, ?, ?, 'email', ?, 'open', ?, ?, ?)").run(convId, orgId, cust.id, finalSubject, now, now, now);
      conv = { id: convId };
    }

    db.prepare(`
      INSERT INTO messages (id, organization_id, conversation_id, channel, direction, sender_name, sender_id, recipient_id, content, status, metadata, created_at)
      VALUES (?, ?, ?, 'email', 'outbound', ?, ?, ?, ?, 'sent', ?, ?)
    `).run(msgId, orgId, conv.id, fromName, fromAddress || 'support@crm.local', targetEmail, finalBody, JSON.stringify({ provider: dispatchResult?.provider }), now);

    db.prepare('UPDATE conversations SET last_message_at = ?, updated_at = ? WHERE id = ?').run(now, now, conv.id);
    logAudit(req, 'SEND_API', 'EMAIL', msgId, `API dispatched email '${finalSubject}' to ${targetEmail}`);

    res.status(201).json({
      success: true,
      message: 'Email dispatched successfully',
      id: msgId,
      provider: dispatchResult?.provider,
      recipient: targetEmail
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// 3. SMS Outbound Message Dispatch
router.post('/sms', checkChannelEnabled('sms'), requirePermission('sms.send'), async (req, res) => {
  const orgId = req.organizationId;
  const { phone, to, message, text, body } = req.body;

  const targetPhone = phone || to;
  const messageText = message || text || body;

  if (!targetPhone || !messageText) {
    return res.status(400).json({ success: false, error: 'Recipient phone number and message content are required' });
  }

  const branding = db.prepare('SELECT sms_sender_id FROM branding_settings WHERE organization_id = ?').get(orgId);
  const senderId = branding?.sms_sender_id || 'TWENO';
  const now = new Date().toISOString();

  try {
    const dispatchResult = await SMSService.sendSMS({ to: targetPhone, message: messageText });
    const msgId = dispatchResult.messageId || ('sms-' + Date.now());

    // Auto-link customer
    let cust = db.prepare('SELECT id FROM customers WHERE phone = ? AND organization_id = ?').get(targetPhone.trim(), orgId);
    if (!cust) {
      const custId = 'cust-' + Date.now();
      db.prepare("INSERT INTO customers (id, organization_id, name, phone, status, preferred_channel, source, created_at, updated_at) VALUES (?, ?, ?, ?, 'Customer', 'sms', 'api', ?, ?)").run(custId, orgId, targetPhone.trim(), targetPhone.trim(), now, now);
      cust = { id: custId };
    }

    let conv = db.prepare("SELECT id FROM conversations WHERE customer_id = ? AND channel = 'sms' AND organization_id = ?").get(cust.id, orgId);
    if (!conv) {
      const convId = 'conv-' + Date.now();
      db.prepare("INSERT INTO conversations (id, organization_id, customer_id, channel, subject, status, last_message_at, created_at, updated_at) VALUES (?, ?, ?, 'sms', 'SMS API Thread', 'open', ?, ?, ?)").run(convId, orgId, cust.id, now, now, now);
      conv = { id: convId };
    }

    db.prepare(`
      INSERT INTO messages (id, organization_id, conversation_id, channel, direction, sender_name, sender_id, recipient_id, content, status, metadata, created_at)
      VALUES (?, ?, ?, 'sms', 'outbound', ?, ?, ?, ?, 'sent', ?, ?)
    `).run(msgId, orgId, conv.id, 'API Client', senderId, targetPhone, messageText, JSON.stringify({ provider: dispatchResult.provider }), now);

    db.prepare('UPDATE conversations SET last_message_at = ?, updated_at = ? WHERE id = ?').run(now, now, conv.id);
    logAudit(req, 'SEND_API', 'SMS', msgId, `API dispatched SMS to ${targetPhone} via ${dispatchResult.provider}`);

    res.status(201).json({
      success: true,
      message: 'SMS dispatched successfully',
      id: msgId,
      provider: dispatchResult.provider,
      recipient: targetPhone
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

module.exports = router;
