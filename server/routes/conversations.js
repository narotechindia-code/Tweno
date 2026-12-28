const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { logAudit } = require('../middleware/auth');
const { sendSafeError } = require('../utils/logger');
const WhatsAppAdapter = require('../services/whatsappAdapter');
const MetaWhatsAppService = require('../services/metaWhatsAppService');

// List conversations across channels (all, whatsapp, email, sms)
router.get('/', (req, res) => {
  const orgId = req.organizationId;
  const { channel, status, search, assigned_to, team } = req.query;

  let query = `
    SELECT conv.*, 
      c.name as customer_name, c.phone as customer_phone, c.email as customer_email, c.health_score as customer_health,
      (SELECT content FROM messages WHERE conversation_id = conv.id AND organization_id = conv.organization_id ORDER BY created_at DESC LIMIT 1) as last_message_content,
      (SELECT direction FROM messages WHERE conversation_id = conv.id AND organization_id = conv.organization_id ORDER BY created_at DESC LIMIT 1) as last_message_direction
    FROM conversations conv
    JOIN customers c ON conv.customer_id = c.id
    WHERE conv.organization_id = ?
  `;
  const params = [orgId];

  if (channel && channel !== 'all') {
    query += ` AND conv.channel = ?`;
    params.push(channel);
  }

  if (status && status !== 'all') {
    query += ` AND conv.status = ?`;
    params.push(status);
  }

  if (search && search.trim()) {
    query += ` AND (c.name LIKE ? OR c.phone LIKE ? OR conv.subject LIKE ?)`;
    const s = `%${search.trim()}%`;
    params.push(s, s, s);
  }

  // Agent filter: 'me' → filter by current user id; 'unassigned' → no assigned agent
  if (assigned_to) {
    if (assigned_to === 'unassigned') {
      query += ` AND (conv.assigned_to_user_id IS NULL OR conv.assigned_to_user_id = '')`;
    } else if (assigned_to === 'me') {
      const currentUserId = req.userId || req.user?.id;
      if (currentUserId) {
        query += ` AND conv.assigned_to_user_id = ?`;
        params.push(currentUserId);
      } else {
        // Fallback: return open conversations
        query += ` AND conv.status = 'open'`;
      }
    } else {
      query += ` AND conv.assigned_to_user_id = ?`;
      params.push(assigned_to);
    }
  }

  // Team/department filter. Conversations store a team ID, not a legacy
  // `team` column; resolve the UI's team name through the teams table.
  if (team && team.trim()) {
    query += ` AND (conv.assigned_team_id IN (SELECT id FROM teams WHERE organization_id = conv.organization_id AND name = ?) OR conv.subject LIKE ?)`;
    params.push(team.trim(), `%[${team.trim()}]%`);
  }

  query += ` ORDER BY COALESCE(conv.is_pinned, 0) DESC, conv.last_message_at DESC`;

  const conversations = db.prepare(query).all(...params);

  res.json({
    success: true,
    data: conversations
  });
});

// Create new conversation with enhanced Gateway, Department & Outbound Dispatch
router.post('/', async (req, res) => {
  const orgId = req.organizationId;
  let { 
    customer_id, 
    channel = 'whatsapp', 
    gateway_type,
    team,
    department,
    assigned_team_id,
    subject = 'New Customer Interaction', 
    initial_message, 
    phone, 
    name, 
    email,
    save_to_contacts = true 
  } = req.body;
  const now = new Date().toISOString();

  // Normalize channel and gateway
  let normalizedChannel = channel;
  let normalizedGateway = gateway_type;

  if (channel === 'whatsapp_waha' || channel === 'waha') {
    normalizedChannel = 'whatsapp';
    normalizedGateway = 'waha';
  } else if (channel === 'whatsapp_meta' || channel === 'meta') {
    normalizedChannel = 'whatsapp_meta';
    normalizedGateway = 'meta';
  }

  // Resolve Team ID if department / team name passed
  const targetTeamName = team || department;
  let effectiveTeamId = assigned_team_id || null;
  if (!effectiveTeamId && targetTeamName) {
    const teamRow = db.prepare('SELECT id FROM teams WHERE organization_id = ? AND LOWER(name) LIKE LOWER(?) LIMIT 1').get(orgId, `%${targetTeamName.trim()}%`);
    if (teamRow) {
      effectiveTeamId = teamRow.id;
    }
  }

  if (!customer_id) {
    if (!phone && !email) {
      return res.status(400).json({ success: false, error: 'Customer ID, Phone, or Email is required' });
    }
    let cust = db.prepare("SELECT * FROM customers WHERE organization_id = ? AND (phone = ? OR (email IS NOT NULL AND email = ?))").get(orgId, phone || '', email || '');
    if (!cust) {
      customer_id = 'cust-' + Date.now();
      db.prepare(`
        INSERT INTO customers (id, organization_id, name, phone, whatsapp_phone, email, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 'Lead', ?, ?)
      `).run(customer_id, orgId, name || (phone || email), phone || '', phone || '', email || null, now, now);
    } else {
      customer_id = cust.id;
      // Update customer info if newly provided
      if (name && cust.name !== name) {
        db.prepare('UPDATE customers SET name = ?, updated_at = ? WHERE id = ? AND organization_id = ?').run(name, now, customer_id, orgId);
      }
      if (email && !cust.email) {
        db.prepare('UPDATE customers SET email = ?, updated_at = ? WHERE id = ? AND organization_id = ?').run(email, now, customer_id, orgId);
      }
    }
  }

  const convId = 'conv-' + Date.now();
  const ticketId = 'TCK-' + Math.floor(100000 + Math.random() * 900000);
  const rawChatId = phone ? (phone.includes('@') ? phone : `${phone.replace(/\D/g, '')}@c.us`) : null;

  try {
    db.prepare(`
      INSERT INTO conversations (
        id, organization_id, customer_id, channel, subject, status, priority, 
        last_message_at, is_ai_enabled, is_pinned, ticket_id, raw_chat_id, assigned_team_id, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, 'open', 'normal', ?, 1, 0, ?, ?, ?, ?, ?)
    `).run(convId, orgId, customer_id, normalizedChannel, subject.trim(), now, ticketId, rawChatId, effectiveTeamId, now, now);

    // Initial Outbound Message Dispatch
    if (initial_message && initial_message.trim()) {
      const msgId = 'msg-' + Date.now();
      const cust = db.prepare('SELECT name, phone, email, whatsapp_phone FROM customers WHERE id = ? AND organization_id = ?').get(customer_id, orgId);
      const recipientId = cust?.phone || cust?.whatsapp_phone || cust?.email || phone || email || 'Customer';
      const cleanPhone = (cust?.whatsapp_phone || cust?.phone || phone || '').replace(/\D/g, '');

      db.prepare(`
        INSERT INTO messages (id, organization_id, conversation_id, channel, direction, sender_name, sender_id, recipient_id, content, status, created_at)
        VALUES (?, ?, ?, ?, 'outbound', ?, 'Agent', ?, ?, 'pending', ?)
      `).run(msgId, orgId, convId, normalizedChannel, req.user?.name || 'Agent', recipientId, initial_message.trim(), now);

      // Async gateway dispatch
      if ((normalizedChannel === 'whatsapp' || normalizedChannel === 'whatsapp_meta') && cleanPhone) {
        if (normalizedGateway === 'meta' || normalizedChannel === 'whatsapp_meta') {
          MetaWhatsAppService.sendTextMessage({ phone: cleanPhone, text: initial_message.trim(), orgId })
            .then(() => db.prepare("UPDATE messages SET status = 'sent' WHERE id = ? AND organization_id = ?").run(msgId, orgId))
            .catch(err => {
              console.error('Meta outbound dispatch error:', err.message);
              db.prepare("UPDATE messages SET status = 'failed', error_message = ? WHERE id = ? AND organization_id = ?").run(err.message, msgId, orgId);
            });
        } else {
          WhatsAppAdapter.getActiveWorkingSession(process.env.WAHA_SESSION || 'default')
            .then(session => WhatsAppAdapter.sendTextMessage({ session, chatId: rawChatId || `${cleanPhone}@c.us`, to: cleanPhone, text: initial_message.trim() }))
            .then(() => db.prepare("UPDATE messages SET status = 'sent' WHERE id = ? AND organization_id = ?").run(msgId, orgId))
            .catch(err => {
              console.error('WAHA outbound dispatch error:', err.message);
              db.prepare("UPDATE messages SET status = 'failed', error_message = ? WHERE id = ? AND organization_id = ?").run(err.message, msgId, orgId);
            });
        }
      }
    }

    const conv = db.prepare(`
      SELECT conv.*, c.name as customer_name, c.phone as customer_phone, c.email as customer_email
      FROM conversations conv
      JOIN customers c ON conv.customer_id = c.id
      WHERE conv.id = ? AND conv.organization_id = ?
    `).get(convId, orgId);

    logAudit(req, 'CREATE', 'CONVERSATION', convId, `Created new ${normalizedChannel} (${normalizedGateway || 'default'}) chat for customer ${conv?.customer_name}`);

    res.status(201).json({ success: true, data: conv, message: 'Conversation created' });
  } catch (err) {
    sendSafeError(res, err, 'Failed to create conversation', 500);
  }
});

// Single conversation thread with customer 360 context
router.get('/:id', (req, res) => {
  const orgId = req.organizationId;
  const conv = db.prepare(`
    SELECT conv.*, 
      c.id as customer_id, c.name as customer_name, c.phone as customer_phone, c.whatsapp_phone as customer_whatsapp,
      c.email as customer_email, c.company as customer_company, c.city as customer_city,
      c.total_spend, c.total_orders, c.health_score, c.status as customer_status,
      (SELECT name FROM teams WHERE id = conv.assigned_team_id) as assigned_team_name
    FROM conversations conv
    JOIN customers c ON conv.customer_id = c.id
    WHERE conv.id = ? AND conv.organization_id = ?
  `).get(req.params.id, orgId);

  if (!conv) return res.status(404).json({ success: false, error: 'Conversation not found' });

  // Mark as read
  db.prepare('UPDATE conversations SET unread_count = 0 WHERE id = ? AND organization_id = ?').run(conv.id, orgId);

  const messages = db.prepare(`
    SELECT * FROM messages 
    WHERE conversation_id = ? AND organization_id = ? 
    ORDER BY created_at ASC
  `).all(conv.id, orgId);

  const customerOrders = db.prepare(`
    SELECT * FROM orders 
    WHERE customer_id = ? AND organization_id = ? 
    ORDER BY created_at DESC LIMIT 3
  `).all(conv.customer_id, orgId);

  const customerNotes = db.prepare(`
    SELECT * FROM notes 
    WHERE customer_id = ? AND organization_id = ? 
    ORDER BY created_at DESC LIMIT 3
  `).all(conv.customer_id, orgId);

  res.json({
    success: true,
    data: {
      ...conv,
      messages,
      customerOrders,
      customerNotes
    }
  });
});

// Send reply in conversation
router.post('/:id/messages', async (req, res) => {
  const orgId = req.organizationId;
  const { content, media_url, media_type, filename } = req.body;

  const rawContent = (content || '').trim();
  if (!rawContent && !media_url) {
    return res.status(400).json({ success: false, error: 'Message content or media attachment is required' });
  }

  const conv = db.prepare(`
    SELECT conv.*, c.phone, c.whatsapp_phone, c.telegram_chat_id, c.discord_user_id, c.discord_channel_id, c.email 
    FROM conversations conv 
    JOIN customers c ON conv.customer_id = c.id 
    WHERE conv.id = ? AND conv.organization_id = ?
  `).get(req.params.id, orgId);

  if (!conv) return res.status(404).json({ success: false, error: 'Conversation not found' });

  const msgId = 'msg-' + Date.now();
  const now = new Date().toISOString();
  const senderName = req.user ? req.user.name : 'Agent';
  const targetPhone = conv.whatsapp_phone || conv.phone || '';
  const cleanPhone = String(targetPhone).replace(/[^0-9]/g, '');
  const recipientId = targetPhone || conv.email || 'Unknown';
  const finalContent = rawContent || (media_type ? `${media_type.toUpperCase()} Attachment` : 'Media attachment');

  try {
    const insertMsg = db.prepare(`
      INSERT INTO messages (id, organization_id, conversation_id, channel, direction, sender_name, sender_id, recipient_id, content, media_url, media_type, status, created_at)
      VALUES (?, ?, ?, ?, 'outbound', ?, 'Agent', ?, ?, ?, ?, 'pending', ?)
    `);

    insertMsg.run(msgId, orgId, conv.id, conv.channel, senderName, recipientId, finalContent, media_url || null, media_type || null, now);

    const sysSetting = db.prepare('SELECT session_timeout_minutes FROM system_settings WHERE organization_id = ?').get(orgId);
    const timeoutMinutes = sysSetting?.session_timeout_minutes || 5;
    const timeoutAt = new Date(Date.now() + (timeoutMinutes * 60 * 1000)).toISOString();

    db.prepare(`
      UPDATE conversations SET 
        session_status = 'open', status = 'open',
        session_timeout_at = ?, warned_at = NULL,
        last_message_at = ?, updated_at = ? 
      WHERE id = ? AND organization_id = ?
    `).run(timeoutAt, now, now, conv.id, orgId);

    let dispatchSuccess = true;
    let dispatchError = null;

    if (conv.channel === 'whatsapp' || conv.channel === 'whatsapp_meta') {
      const isMeta = conv.channel === 'whatsapp_meta';

      if (isMeta) {
        try {
          if (media_url) {
            await MetaWhatsAppService.sendMediaMessage({
              phone: cleanPhone,
              mediaUrl: media_url,
              mediaType: media_type || 'image',
              caption: rawContent,
              filename: filename || 'attachment',
              orgId
            });
          } else {
            await MetaWhatsAppService.sendTextMessage({ phone: cleanPhone, text: rawContent, orgId });
          }
          db.prepare("UPDATE messages SET status = 'sent' WHERE id = ? AND organization_id = ?").run(msgId, orgId);
        } catch (err) {
          dispatchSuccess = false;
          dispatchError = err.message;
          db.prepare("UPDATE messages SET status = 'failed', error_message = ? WHERE id = ? AND organization_id = ?").run(err.message, msgId, orgId);
        }
      } else {
        try {
          const activeSession = await WhatsAppAdapter.getActiveWorkingSession(process.env.WAHA_SESSION || 'default');
          const targetChatId = conv.raw_chat_id || (cleanPhone.includes('@') ? cleanPhone : `${cleanPhone}@c.us`);
          
          if (media_url) {
            await WhatsAppAdapter.sendMediaMessage({
              session: activeSession,
              chatId: targetChatId,
              to: cleanPhone,
              fileUrl: media_url,
              mediaUrl: media_url,
              caption: rawContent,
              filename: filename || 'attachment'
            });
          } else {
            await WhatsAppAdapter.sendTextMessage({
              session: activeSession,
              chatId: targetChatId,
              to: cleanPhone,
              text: rawContent
            });
          }
          db.prepare("UPDATE messages SET status = 'sent' WHERE id = ? AND organization_id = ?").run(msgId, orgId);
        } catch (err) {
          dispatchSuccess = false;
          dispatchError = err.message;
          db.prepare("UPDATE messages SET status = 'failed', error_message = ? WHERE id = ? AND organization_id = ?").run(err.message, msgId, orgId);
        }
      }
    } else if (conv.channel === 'email') {
      try {
        const EmailService = require('../services/emailService');
        await EmailService.sendEmail({
          to: conv.email,
          subject: `Re: ${conv.subject || 'Support Conversation'}`,
          text: rawContent
        });
        db.prepare("UPDATE messages SET status = 'sent' WHERE id = ? AND organization_id = ?").run(msgId, orgId);
      } catch (err) {
        dispatchSuccess = false;
        dispatchError = err.message;
        db.prepare("UPDATE messages SET status = 'failed', error_message = ? WHERE id = ? AND organization_id = ?").run(err.message, msgId, orgId);
      }
    } else if (conv.channel === 'telegram') {
      try {
        const TelegramService = require('../services/telegramService');
        const urlHelper = require('../services/urlHelper');
        const chatId = conv.raw_chat_id || conv.telegram_chat_id || targetPhone;
        if (media_url) {
          await TelegramService.sendMedia({
            orgId,
            chatId,
            mediaUrl: urlHelper.resolvePublicMediaUrl(media_url, req),
            mediaType: media_type,
            caption: rawContent
          });
        } else {
          await TelegramService.sendMessage({ orgId, chatId, text: rawContent });
        }
        db.prepare("UPDATE messages SET status = 'sent' WHERE id = ? AND organization_id = ?").run(msgId, orgId);
      } catch (err) {
        dispatchSuccess = false;
        dispatchError = err.message;
        db.prepare("UPDATE messages SET status = 'failed', error_message = ? WHERE id = ? AND organization_id = ?").run(err.message, msgId, orgId);
      }
    } else if (conv.channel === 'discord') {
      try {
        const DiscordService = require('../services/discordService');
        const urlHelper = require('../services/urlHelper');
        const dcChannelId = conv.raw_chat_id || conv.discord_channel_id || '';
        const dcUserId = conv.discord_user_id || '';
        if (media_url) {
          await DiscordService.sendMedia({
            orgId,
            channelId: dcChannelId || undefined,
            userId: dcUserId || undefined,
            mediaUrl: urlHelper.resolvePublicMediaUrl(media_url, req),
            caption: rawContent
          });
        } else {
          await DiscordService.sendMessage({
            orgId,
            channelId: dcChannelId || undefined,
            userId: dcUserId || undefined,
            content: rawContent
          });
        }
        db.prepare("UPDATE messages SET status = 'sent' WHERE id = ? AND organization_id = ?").run(msgId, orgId);
      } catch (err) {
        dispatchSuccess = false;
        dispatchError = err.message;
        db.prepare("UPDATE messages SET status = 'failed', error_message = ? WHERE id = ? AND organization_id = ?").run(err.message, msgId, orgId);
      }
    }

    logAudit(req, 'SEND', 'MESSAGE', msgId, `Sent ${conv.channel} message to ${recipientId}: ${dispatchSuccess ? 'sent' : 'failed'}`);

    if (!dispatchSuccess) {
      return res.status(400).json({ 
        success: false, 
        error: `Dispatch failed: ${dispatchError}`, 
        id: msgId, 
        status: 'failed' 
      });
    }

    res.status(201).json({ success: true, message: 'Message sent successfully', id: msgId, status: 'sent' });
  } catch (err) {
    sendSafeError(res, err, 'Failed to process reply', 500);
  }
});

// Update conversation status (open, pending, resolved, snoozed)
router.put('/:id/status', (req, res) => {
  const orgId = req.organizationId;
  const { status } = req.body;

  const conv = db.prepare('SELECT id, subject FROM conversations WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!conv) return res.status(404).json({ success: false, error: 'Conversation not found' });

  db.prepare('UPDATE conversations SET status = ?, updated_at = ? WHERE id = ? AND organization_id = ?').run(status, new Date().toISOString(), conv.id, orgId);

  logAudit(req, 'UPDATE', 'CONVERSATION', conv.id, `Changed conversation status to ${status}`);

  res.json({ success: true, message: `Conversation status updated to ${status}` });
});

// Toggle Pin / Unpin
router.put('/:id/pin', (req, res) => {
  const orgId = req.organizationId;
  const { is_pinned } = req.body;

  const conv = db.prepare('SELECT id, is_pinned FROM conversations WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!conv) return res.status(404).json({ success: false, error: 'Conversation not found' });

  const newPin = is_pinned !== undefined ? (is_pinned ? 1 : 0) : (conv.is_pinned ? 0 : 1);
  db.prepare('UPDATE conversations SET is_pinned = ?, updated_at = ? WHERE id = ? AND organization_id = ?').run(newPin, new Date().toISOString(), conv.id, orgId);

  logAudit(req, 'UPDATE', 'CONVERSATION', conv.id, `${newPin ? 'Pinned' : 'Unpinned'} conversation`);

  res.json({ success: true, is_pinned: newPin, message: `Conversation ${newPin ? 'pinned' : 'unpinned'}` });
});

// Toggle AI assistant on/off for conversation
router.put('/:id/ai', (req, res) => {
  const orgId = req.organizationId;
  const { is_ai_enabled } = req.body;

  const conv = db.prepare('SELECT id FROM conversations WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!conv) return res.status(404).json({ success: false, error: 'Conversation not found' });

  db.prepare('UPDATE conversations SET is_ai_enabled = ?, updated_at = ? WHERE id = ? AND organization_id = ?').run(is_ai_enabled ? 1 : 0, new Date().toISOString(), conv.id, orgId);

  logAudit(req, 'UPDATE', 'CONVERSATION', conv.id, `${is_ai_enabled ? 'Enabled' : 'Disabled'} AI auto-responder`);

  res.json({ success: true, message: `AI Assistant ${is_ai_enabled ? 'enabled' : 'disabled'}` });
});

// Delete conversation
router.delete('/:id', (req, res) => {
  const orgId = req.organizationId;
  const conv = db.prepare('SELECT id FROM conversations WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!conv) return res.status(404).json({ success: false, error: 'Conversation not found' });

  db.prepare('DELETE FROM messages WHERE conversation_id = ? AND organization_id = ?').run(conv.id, orgId);
  db.prepare('DELETE FROM conversations WHERE id = ? AND organization_id = ?').run(conv.id, orgId);

  logAudit(req, 'DELETE', 'CONVERSATION', conv.id, `Deleted conversation thread`);

  res.json({ success: true, message: 'Conversation deleted successfully' });
});

// 12 ENTERPRISE REAL-TIME SLASH COMMANDS
const SLASH_COMMANDS = [
  {
    cmd: '/end',
    aliases: ['/close', '/resolve'],
    title: 'End & Resolve Session',
    desc: 'Closes conversation, archives active flow, and sends farewell message',
    default_text: 'Your support session has concluded. Thank you for contacting us! If you need anything else, feel free to reply anytime.',
    action: 'end_session'
  },
  {
    cmd: '/reset',
    aliases: ['/restart', '/menu'],
    title: 'Reset Active Flow',
    desc: 'Resets flow state and returns customer to the main welcome menu',
    default_text: 'Session has been reset. How can we help you today?',
    action: 'reset_flow'
  },
  {
    cmd: '/pause',
    aliases: ['/hold'],
    title: 'Pause AI Assistant',
    desc: 'Pauses bot auto-responses and flags conversation for human review',
    default_text: 'Our AI assistant is paused. A human specialist is reviewing your conversation.',
    action: 'pause_ai'
  },
  {
    cmd: '/resume',
    aliases: ['/unpause'],
    title: 'Resume AI Assistant',
    desc: 'Re-activates AI auto-responder for this conversation',
    default_text: 'AI Assistant is back online and ready to assist you!',
    action: 'resume_ai'
  },
  {
    cmd: '/offers',
    aliases: ['/deals', '/discount'],
    title: '50% Deals & Coupons',
    desc: 'Dispatches active marketing campaigns and SAVE50 promo code',
    default_text: `🔥 *Special Limited-Time Offer:*\n\nFlat 50% OFF on all AMD GPUs & Gaming Workstations!\nUse coupon code *SAVE50* at checkout on ${process.env.PUBLIC_APP_URL || 'https://example.com'}\nFree express shipping on orders over ₹2,000.`,
    action: 'send_text'
  },
  {
    cmd: '/transfer',
    aliases: ['/handoff', '/escalate'],
    title: 'Transfer to Human Agent',
    desc: 'Escalates conversation to human support queue and notifies customer',
    default_text: 'You are being connected to our senior support team. Please hold on while an agent joins the chat.',
    action: 'transfer_human'
  },
  {
    cmd: '/helpdesk',
    aliases: ['/support', '/warranty', '/rma'],
    title: 'Warranty & RMA Helpdesk',
    desc: 'Dispatches 3-year warranty info and RMA support portal link',
    default_text: `🛠️ *TWENO Support Center:*\n\n• All hardware includes a *3-Year Onsite Brand Warranty*.\n• Need repair or replacement? Submit an RMA ticket at ${process.env.PUBLIC_APP_URL || 'https://example.com'}/support\n• Helpline: +1-000-000-0000 (Mon-Sat, 9AM-7PM IST)`,
    action: 'send_text'
  },
  {
    cmd: '/catalog',
    aliases: ['/products', '/shop'],
    title: 'Hardware & Product Catalog',
    desc: 'Dispatches e-commerce product catalog link and category highlights',
    default_text: `🛍️ *TWENO Hardware Catalog:*\n\n• Explore AMD Radeon GPUs, RTX 40-Series, and Custom Workstations at ${process.env.PUBLIC_APP_URL || 'https://example.com'}/products\n• Reply with your budget or required specifications for tailored recommendations!`,
    action: 'send_text'
  },
  {
    cmd: '/feedback',
    aliases: ['/survey', '/csat'],
    title: 'CSAT 5-Star Feedback Survey',
    desc: 'Dispatches 1-5 star customer satisfaction survey prompt',
    default_text: '🌟 *Customer Satisfaction Survey*\n\nHow was your support experience with us today?\nPlease reply with a rating from *1* (Poor) to *5* (Excellent)! Your feedback helps us serve you better.',
    action: 'send_text'
  },
  {
    cmd: '/location',
    aliases: ['/store', '/address'],
    title: 'Store & Office Location',
    desc: 'Dispatches store address, business hours, and helpline contact',
    default_text: '📍 *TWENO Headquarters & Experience Center:*\n\nYour Business Address, City, Country.\n🕒 Operating Hours: Monday to Saturday, 9:00 AM – 7:00 PM IST.\n📞 Direct Helpline: +1-000-000-0000',
    action: 'send_text'
  },
  {
    cmd: '/payment',
    aliases: ['/invoice', '/billing'],
    title: 'Payment & Billing Assistance',
    desc: 'Dispatches accepted payment methods and secure checkout link',
    default_text: `💳 *Payment & Billing Assistance:*\n\n• We accept UPI, Net Banking, all major Credit/Debit cards, and 0% EMI options.\n• Complete your purchase securely at ${process.env.PUBLIC_APP_URL || 'https://example.com'}/checkout`,
    action: 'send_text'
  },
  {
    cmd: '/summary',
    aliases: ['/ai-summary', '/notes'],
    title: 'AI Thread Summary',
    desc: 'Generates instant AI summary of conversation and saves internal note',
    default_text: '🤖 Generating executive AI summary...',
    action: 'ai_summary'
  }
];

router.get('/slash/commands', (req, res) => {
  res.json({ success: true, data: SLASH_COMMANDS });
});

router.post('/:id/slash', async (req, res) => {
  const orgId = req.organizationId;
  const { command, custom_text } = req.body;
  const cleanCmd = String(command || '').trim().toLowerCase().split(' ')[0];

  const matched = SLASH_COMMANDS.find(c => c.cmd === cleanCmd || c.aliases.includes(cleanCmd));
  if (!matched) {
    return res.status(400).json({ success: false, error: `Unknown slash command: ${command}` });
  }

  const conv = db.prepare(`
    SELECT conv.*, c.id as customer_id, c.name as customer_name, c.phone, c.whatsapp_phone, c.email 
    FROM conversations conv 
    JOIN customers c ON conv.customer_id = c.id 
    WHERE conv.id = ? AND conv.organization_id = ?
  `).get(req.params.id, orgId);

  if (!conv) return res.status(404).json({ success: false, error: 'Conversation not found' });

  const now = new Date().toISOString();
  const targetPhone = conv.whatsapp_phone || conv.phone || '';
  const cleanPhone = String(targetPhone).replace(/[^0-9]/g, '');
  const outText = (custom_text && custom_text.trim()) ? custom_text.trim() : matched.default_text;

  try {
    if (matched.action === 'end_session') {
      db.prepare(`
        UPDATE conversations 
        SET session_status = 'closed', status = 'resolved', session_timeout_at = NULL, updated_at = ? 
        WHERE id = ? AND organization_id = ?
      `).run(now, conv.id, orgId);
      db.prepare("UPDATE flow_runs SET status = 'completed', completed_at = ? WHERE conversation_id = ? AND organization_id = ? AND status = 'active'").run(now, conv.id, orgId);
    } else if (matched.action === 'reset_flow') {
      db.prepare("UPDATE flow_runs SET status = 'completed', completed_at = ? WHERE conversation_id = ? AND organization_id = ? AND status = 'active'").run(now, conv.id, orgId);
      db.prepare("UPDATE conversations SET session_status = 'open', status = 'open', warned_at = NULL, updated_at = ? WHERE id = ? AND organization_id = ?").run(now, conv.id, orgId);
    } else if (matched.action === 'pause_ai') {
      db.prepare("UPDATE conversations SET is_ai_enabled = 0, needs_human = 1, human_requested_at = ?, updated_at = ? WHERE id = ? AND organization_id = ?").run(now, now, conv.id, orgId);
    } else if (matched.action === 'resume_ai') {
      db.prepare("UPDATE conversations SET is_ai_enabled = 1, needs_human = 0, updated_at = ? WHERE id = ? AND organization_id = ?").run(now, conv.id, orgId);
    } else if (matched.action === 'transfer_human') {
      db.prepare("UPDATE conversations SET needs_human = 1, human_requested_at = ?, is_ai_enabled = 0, updated_at = ? WHERE id = ? AND organization_id = ?").run(now, now, conv.id, orgId);
      db.prepare("UPDATE flow_runs SET human_takeover = 1, status = 'handoff', last_activity_at = ? WHERE conversation_id = ? AND organization_id = ? AND status = 'active'").run(now, conv.id, orgId);
    } else if (matched.action === 'ai_summary') {
      const msgs = db.prepare('SELECT sender_name, direction, content FROM messages WHERE conversation_id = ? AND organization_id = ? ORDER BY created_at ASC LIMIT 20').all(conv.id, orgId);
      const msgSummary = msgs.map(m => `${m.sender_name || m.direction}: ${m.content}`).join('\n');
      
      const aiSummaryText = `Customer ${conv.customer_name} (${conv.phone || conv.email}) discussed:\n` + (msgSummary.slice(0, 300) || 'Recent customer inquiry.');
      
      const noteId = 'note-' + Date.now();
      db.prepare(`
        INSERT INTO notes (id, organization_id, customer_id, author_name, content, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(noteId, orgId, conv.customer_id, 'AI Summary Bot', `[Summary via ${cleanCmd}] ${aiSummaryText}`, now);
      db.prepare('UPDATE customers SET notes_count = notes_count + 1, updated_at = ? WHERE id = ? AND organization_id = ?').run(now, conv.customer_id, orgId);

      return res.json({ 
        success: true, 
        message: 'AI Summary generated and saved to Customer 360 Notes',
        summary: aiSummaryText
      });
    }

    // Dispatch message to WhatsApp / gateway
    if (outText && (conv.channel === 'whatsapp' || conv.channel === 'whatsapp_meta')) {
      const msgId = 'msg-' + Date.now();
      db.prepare(`
        INSERT INTO messages (id, organization_id, conversation_id, channel, direction, sender_name, sender_id, recipient_id, content, status, metadata, created_at)
        VALUES (?, ?, ?, ?, 'outbound', ?, 'Agent', ?, ?, 'pending', ?, ?)
      `).run(msgId, orgId, conv.id, conv.channel, req.user?.name || 'Agent', targetPhone, outText, JSON.stringify({ slash_command: cleanCmd }), now);

      const isMeta = conv.channel === 'whatsapp_meta';

      if (isMeta) {
        await MetaWhatsAppService.sendTextMessage({ phone: cleanPhone, text: outText, orgId });
        db.prepare("UPDATE messages SET status = 'sent' WHERE id = ? AND organization_id = ?").run(msgId, orgId);
      } else {
        const activeSession = await WhatsAppAdapter.getActiveWorkingSession(process.env.WAHA_SESSION || 'default');
        const targetChatId = conv.raw_chat_id || (cleanPhone.includes('@') ? cleanPhone : `${cleanPhone}@c.us`);
        await WhatsAppAdapter.sendTextMessage({
          session: activeSession,
          chatId: targetChatId,
          to: cleanPhone,
          text: outText
        });
        db.prepare("UPDATE messages SET status = 'sent' WHERE id = ? AND organization_id = ?").run(msgId, orgId);
      }
    }

    logAudit(req, 'EXECUTE', 'SLASH_COMMAND', conv.id, `Executed ${cleanCmd} on conversation ${conv.id}`);
    res.json({ success: true, message: `Slash command ${cleanCmd} executed successfully`, action: matched.action });
  } catch(err) {
    sendSafeError(res, err, `Error executing ${cleanCmd}`, 500);
  }
});

module.exports = router;
