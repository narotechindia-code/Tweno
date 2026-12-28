// TWENO — PUBLIC MARKETING & INQUIRIES ROUTER
// HANDLES PUBLIC DEMO REQUESTS, CONTACT SUBMISSIONS, AND PLATFORM CAPABILITY STATUS

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { genId } = require('../utils/id');

// In-memory rate limiting for public form submissions (5 requests per 10 minutes per IP)
const submissionRateMap = new Map();
const MAX_RATE_ENTRIES = 10000;

function checkRateLimit(ip) {
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const maxSubmissions = 5;

  if (submissionRateMap.size >= MAX_RATE_ENTRIES) {
    for (const [k, v] of submissionRateMap.entries()) {
      if (now > v.resetAt) submissionRateMap.delete(k);
    }
  }

  const userRecord = submissionRateMap.get(ip) || { count: 0, resetAt: now + windowMs };

  if (now > userRecord.resetAt) {
    userRecord.count = 1;
    userRecord.resetAt = now + windowMs;
  } else {
    userRecord.count += 1;
  }

  submissionRateMap.set(ip, userRecord);
  return userRecord.count <= maxSubmissions;
}

// 1. Public Demo Request & Lead Capture handler
async function handleDemoRequest(req, res) {
  const ip = req.ip || req.connection?.remoteAddress || '127.0.0.1';

  if (!checkRateLimit(ip)) {
    return res.status(429).json({
      success: false,
      error: 'Too many requests. Please wait a few minutes before submitting another inquiry.',
      code: 'RATE_LIMITED'
    });
  }

  const {
    name,
    email,
    phone,
    company,
    team_size = '1-10',
    channel_interest = 'Omnichannel',
    message = '',
    honeypot = ''
  } = req.body;

  // Anti-spam honeypot check
  if (honeypot && String(honeypot).trim().length > 0) {
    return res.status(400).json({ success: false, error: 'Invalid submission rejected.' });
  }

  // Required fields validation
  if (!name || !name.trim()) {
    return res.status(400).json({ success: false, error: 'Full name is required' });
  }

  if (!email || !email.trim() || !email.includes('@') || !email.includes('.')) {
    return res.status(400).json({ success: false, error: 'A valid work email address is required' });
  }

  const cleanName = name.trim();
  const cleanEmail = email.trim().toLowerCase();
  const cleanPhone = (phone || '').trim();
  const cleanCompany = (company || 'Inquiring Enterprise').trim();
  const cleanMessage = (message || '').trim();
  const now = new Date().toISOString();

  try {
    // Resolve primary system organization to attach lead
    const org = db.prepare("SELECT id, name FROM organizations WHERE status = 'active' ORDER BY created_at ASC LIMIT 1").get();
    const orgId = org ? org.id : 'org-primary';

    // 1. Create or link customer record
    let cust = db.prepare("SELECT id FROM customers WHERE (email = ? OR (phone = ? AND phone != '')) AND organization_id = ?").get(cleanEmail, cleanPhone, orgId);
    let custId = cust ? cust.id : genId('cust');

    if (!cust) {
      db.prepare(`
        INSERT INTO customers (
          id, organization_id, name, email, phone, company, status, preferred_channel, source, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'Lead', ?, 'website', ?, ?)
      `).run(custId, orgId, cleanName, cleanEmail, cleanPhone || '+000000000000', cleanCompany, channel_interest.toLowerCase().includes('whatsapp') ? 'whatsapp' : 'email', now, now);
    }

    // 2. Insert CRM Task for sales follow-up
    const taskId = genId('task-demo');
    const taskTitle = `Schedule Product Demo with ${cleanName} (${cleanCompany})`;
    const taskDesc = `Inquiry via TWENO Public Website.\nWork Email: ${cleanEmail}\nPhone: ${cleanPhone || 'Not provided'}\nTeam Size: ${team_size}\nChannel Interest: ${channel_interest}\nNotes: ${cleanMessage || 'Interested in enterprise omnichannel platform'}`;
    const dueDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(); // 24 hours

    db.prepare(`
      INSERT INTO tasks (id, organization_id, title, description, customer_id, priority, status, due_date, created_at)
      VALUES (?, ?, ?, ?, ?, 'High', 'Pending', ?, ?)
    `).run(taskId, orgId, taskTitle, taskDesc, custId, dueDate, now);

    // 3. Create Admin Notification
    const notifId = genId('notif');
    db.prepare(`
      INSERT INTO notifications (id, organization_id, title, message, type, is_read, created_at)
      VALUES (?, ?, ?, ?, 'lead_captured', 0, ?)
    `).run(notifId, orgId, 'New Demo Request', `${cleanName} from ${cleanCompany} requested a live demo (${channel_interest}).`, now);

    // 4. Log Audit Event
    const auditId = genId('aud');
    db.prepare(`
      INSERT INTO audit_logs (id, organization_id, user_name, action, entity_type, entity_id, description, ip_address, created_at)
      VALUES (?, ?, 'Public Website', 'LEAD_CAPTURED', 'DEMO_REQUEST', ?, ?, ?, ?)
    `).run(auditId, orgId, taskId, `Captured public demo request from ${cleanEmail} (${cleanCompany})`, ip, now);

    res.status(201).json({
      success: true,
      message: 'Thank you! Your demo request has been received. Our enterprise team will contact you shortly.',
      inquiryId: taskId,
      timestamp: now
    });
  } catch (err) {
    console.error('[PublicMarketing] Demo request submission error:', err);
    res.status(500).json({ success: false, error: 'Internal server error processing inquiry. Please try again.' });
  }
}

router.post(['/', '/demo-request', '/leads', '/contact'], handleDemoRequest);

// 3. Public Platform Health & Capability: GET /api/v1/public/health & /ping
router.get(['/health', '/ping'], (req, res) => {
  res.json({
    status: 'operational',
    platform: 'TWENO',
    year: 2026,
    channels: ['whatsapp', 'email', 'sms', 'telegram', 'discord'],
    api_version: 'v1'
  });
});

module.exports = router;
