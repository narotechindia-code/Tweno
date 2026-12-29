// TWENO — MESSAGE TEMPLATES CONTROLLER
// OMNICHANNEL TEMPLATE REGISTRY (WHATSAPP, EMAIL, SMS) WITH VARIABLE PLACEHOLDERS

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { logAudit } = require('../middleware/auth');
const { genId } = require('../utils/id');
const { sendSafeError } = require('../utils/logger');

// Pre-seeded system templates if empty
const DEFAULT_TEMPLATES = [
  {
    name: 'Order Confirmation & Tracking',
    channel: 'whatsapp',
    category: 'Transactional',
    subject: 'Your order #{{order_number}} is confirmed!',
    content: 'Hi {{name}}, thank you for ordering with {{company}}! Your order #{{order_number}} has been received and is being prepared. Track live: https://tweno.in/track/{{order_number}}',
    variables: JSON.stringify(['name', 'company', 'order_number']),
    status: 'Approved'
  },
  {
    name: 'VIP Festive Discount Offer',
    channel: 'whatsapp',
    category: 'Marketing',
    subject: 'Special Festive 20% OFF for {{name}}',
    content: 'Hello {{name}}, celebrate this festive season with an exclusive 20% discount on all purchases! Use promo code FESTIVE20 at checkout. Valid until end of month.',
    variables: JSON.stringify(['name']),
    status: 'Approved'
  },
  {
    name: 'Payment Due Reminder',
    channel: 'sms',
    category: 'Alerts',
    subject: 'Payment Reminder for Invoice',
    content: 'Dear {{name}}, this is a friendly reminder that payment for {{company}} invoice #{{order_number}} is due. Pay online: https://tweno.in/pay/{{order_number}}',
    variables: JSON.stringify(['name', 'company', 'order_number']),
    status: 'Approved'
  },
  {
    name: 'Customer Support Satisfaction Follow-up',
    channel: 'whatsapp',
    category: 'Support',
    subject: 'How was your experience today?',
    content: 'Hi {{name}}, our team at {{company}} recently assisted you. How did we do? Reply with a number from 1 to 5 to rate our service. We value your feedback!',
    variables: JSON.stringify(['name', 'company']),
    status: 'Approved'
  }
];

function seedTemplatesIfEmpty(orgId) {
  const count = db.prepare('SELECT COUNT(*) as cnt FROM templates WHERE organization_id = ?').get(orgId)?.cnt || 0;
  if (count === 0) {
    const now = new Date().toISOString();
    const insertStmt = db.prepare(`
      INSERT INTO templates (id, organization_id, name, channel, category, subject, content, variables, status, version, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);
    DEFAULT_TEMPLATES.forEach(t => {
      insertStmt.run(genId('tmpl'), orgId, t.name, t.channel, t.category, t.subject, t.content, t.variables, t.status, now, now);
    });
  }
}

// 1. List Templates
router.get('/', (req, res) => {
  const orgId = req.organizationId || req.user?.organization_id || 'org-primary';
  const { channel, category, search } = req.query;

  seedTemplatesIfEmpty(orgId);

  let query = 'SELECT * FROM templates WHERE organization_id = ?';
  const params = [orgId];

  if (channel && channel !== 'all') {
    query += ' AND channel = ?';
    params.push(channel);
  }

  if (category && category !== 'all') {
    query += ' AND category = ?';
    params.push(category);
  }

  if (search && search.trim()) {
    query += ' AND (name LIKE ? OR content LIKE ?)';
    const s = `%${search.trim()}%`;
    params.push(s, s);
  }

  query += ' ORDER BY created_at DESC';

  const rows = db.prepare(query).all(...params);
  const formatted = rows.map(r => ({
    ...r,
    variables: r.variables ? (typeof r.variables === 'string' ? JSON.parse(r.variables) : r.variables) : []
  }));

  res.json({ success: true, data: formatted });
});

// 2. Single Template
router.get('/:id', (req, res) => {
  const orgId = req.organizationId || req.user?.organization_id || 'org-primary';
  const t = db.prepare('SELECT * FROM templates WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!t) return res.status(404).json({ success: false, error: 'Template not found' });

  res.json({
    success: true,
    data: {
      ...t,
      variables: t.variables ? (typeof t.variables === 'string' ? JSON.parse(t.variables) : t.variables) : []
    }
  });
});

function sanitizeEmailHtml(rawHtml) {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  let clean = rawHtml;
  clean = clean.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
  clean = clean.replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '');
  clean = clean.replace(/<object\b[^<]*(?:(?!<\/object>)<[^<]*)*<\/object>/gi, '');
  clean = clean.replace(/<embed\b[^<]*(?:(?!<\/embed>)<[^<]*)*<\/embed>/gi, '');
  clean = clean.replace(/\son[a-zA-Z]+\s*=\s*(?:'[^']*'|"[^"]*"|[^\s>]+)/gi, '');
  clean = clean.replace(/href\s*=\s*(['"])\s*javascript:[^'"]*\1/gi, 'href="#"');
  clean = clean.replace(/src\s*=\s*(['"])\s*javascript:[^'"]*\1/gi, 'src=""');
  clean = clean.replace(/href\s*=\s*(['"])\s*vbscript:[^'"]*\1/gi, 'href="#"');
  return clean;
}

// 3. Create Template
router.post('/', (req, res) => {
  const orgId = req.organizationId || req.user?.organization_id || 'org-primary';
  const {
    name, channel = 'whatsapp', category = 'Marketing', subject, content,
    html_content, visual_design_json, description, thumbnail_url, variables = []
  } = req.body;

  const finalContent = content || html_content || subject || '';
  if (!name || !finalContent) {
    return res.status(400).json({ success: false, error: 'Template Name and Content are required' });
  }

  const id = genId('tmpl');
  const now = new Date().toISOString();
  const varsJson = Array.isArray(variables) ? JSON.stringify(variables) : (typeof variables === 'string' ? variables : '[]');
  const cleanHtml = html_content ? sanitizeEmailHtml(html_content) : null;
  const visualJsonStr = visual_design_json ? (typeof visual_design_json === 'object' ? JSON.stringify(visual_design_json) : visual_design_json) : null;

  try {
    db.prepare(`
      INSERT INTO templates (
        id, organization_id, name, channel, category, subject, content,
        html_content, visual_design_json, description, thumbnail_url,
        variables, status, version, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Approved', 1, ?, ?)
    `).run(
      id, orgId, name.trim(), channel, category,
      subject ? subject.trim() : null,
      finalContent.trim(),
      cleanHtml,
      visualJsonStr,
      description ? description.trim() : null,
      thumbnail_url || null,
      varsJson,
      now, now
    );

    logAudit(req, 'CREATE', 'TEMPLATE', id, `Created template '${name}' (${channel})`);
    res.status(201).json({
      success: true,
      message: 'Template created successfully',
      id,
      data: {
        id,
        name: name.trim(),
        channel,
        subject,
        html_content: cleanHtml,
        visual_design_json: visualJsonStr
      }
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to create template', 500);
  }
});

// 4. Update Template
router.put('/:id', (req, res) => {
  const orgId = req.organizationId || req.user?.organization_id || 'org-primary';
  const {
    name, channel, category, subject, content,
    html_content, visual_design_json, description, thumbnail_url,
    variables, status
  } = req.body;

  const existing = db.prepare('SELECT * FROM templates WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!existing) return res.status(404).json({ success: false, error: 'Template not found' });

  const now = new Date().toISOString();
  const varsJson = variables !== undefined ? (Array.isArray(variables) ? JSON.stringify(variables) : variables) : existing.variables;
  const cleanHtml = html_content !== undefined ? (html_content ? sanitizeEmailHtml(html_content) : null) : existing.html_content;
  const visualJsonStr = visual_design_json !== undefined ? (visual_design_json ? (typeof visual_design_json === 'object' ? JSON.stringify(visual_design_json) : visual_design_json) : null) : existing.visual_design_json;

  try {
    db.prepare(`
      UPDATE templates SET
        name = COALESCE(?, name),
        channel = COALESCE(?, channel),
        category = COALESCE(?, category),
        subject = COALESCE(?, subject),
        content = COALESCE(?, content),
        html_content = ?,
        visual_design_json = ?,
        description = COALESCE(?, description),
        thumbnail_url = COALESCE(?, thumbnail_url),
        variables = COALESCE(?, variables),
        status = COALESCE(?, status),
        version = version + 1,
        updated_at = ?
      WHERE id = ? AND organization_id = ?
    `).run(
      name ? name.trim() : null,
      channel || null,
      category || null,
      subject !== undefined ? (subject ? subject.trim() : null) : null,
      content ? content.trim() : null,
      cleanHtml,
      visualJsonStr,
      description !== undefined ? (description ? description.trim() : null) : null,
      thumbnail_url || null,
      varsJson,
      status || null,
      now,
      existing.id,
      orgId
    );

    logAudit(req, 'UPDATE', 'TEMPLATE', existing.id, `Updated template '${name || existing.name}'`);
    res.json({ success: true, message: 'Template updated successfully' });
  } catch (err) {
    sendSafeError(res, err, 'Failed to update template', 500);
  }
});

// 4b. Duplicate Template
router.post('/:id/duplicate', (req, res) => {
  const orgId = req.organizationId || req.user?.organization_id || 'org-primary';
  const existing = db.prepare('SELECT * FROM templates WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!existing) return res.status(404).json({ success: false, error: 'Template not found' });

  const id = genId('tmpl');
  const now = new Date().toISOString();
  const newName = `${existing.name} (Copy)`;

  try {
    db.prepare(`
      INSERT INTO templates (
        id, organization_id, name, channel, category, subject, content,
        html_content, visual_design_json, description, thumbnail_url,
        variables, status, version, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Approved', 1, ?, ?)
    `).run(
      id, orgId, newName, existing.channel, existing.category,
      existing.subject, existing.content, existing.html_content, existing.visual_design_json,
      existing.description, existing.thumbnail_url, existing.variables,
      now, now
    );

    logAudit(req, 'DUPLICATE', 'TEMPLATE', id, `Duplicated template '${existing.name}'`);
    res.status(201).json({ success: true, message: 'Template duplicated successfully', id, name: newName });
  } catch (err) {
    sendSafeError(res, err, 'Failed to duplicate template', 500);
  }
});

// 5. Delete Template
router.delete('/:id', (req, res) => {
  const orgId = req.organizationId || req.user?.organization_id || 'org-primary';
  const existing = db.prepare('SELECT id, name FROM templates WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!existing) return res.status(404).json({ success: false, error: 'Template not found' });

  db.prepare('DELETE FROM templates WHERE id = ? AND organization_id = ?').run(existing.id, orgId);
  logAudit(req, 'DELETE', 'TEMPLATE', existing.id, `Deleted template '${existing.name}'`);
  res.json({ success: true, message: 'Template deleted successfully' });
});

module.exports = router;
