// TWENO — EMAIL TEMPLATES STUDIO CONTROLLER
// TRANSACTIONAL & MARKETING TEMPLATES WITH LIVE HTML RENDERING & TEST DISPATCH

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { logAudit } = require('../middleware/auth');
const { genId } = require('../utils/id');
const EmailService = require('../services/emailService');

// 1. List all templates
router.get('/', (req, res) => {
  const orgId = req.organizationId;

  const templates = db.prepare('SELECT * FROM email_templates WHERE organization_id = ? ORDER BY is_default DESC, created_at ASC').all(orgId);

  const sanitized = templates.map(t => ({
    ...t,
    variables: JSON.parse(t.variables_json || '[]')
  }));

  res.json({ success: true, data: sanitized });
});

// 2. Single template
router.get('/:id', (req, res) => {
  const orgId = req.organizationId;
  const t = db.prepare('SELECT * FROM email_templates WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!t) return res.status(404).json({ success: false, error: 'Template not found' });

  res.json({
    success: true,
    data: {
      ...t,
      variables: JSON.parse(t.variables_json || '[]')
    }
  });
});

// 3. Create or save template
router.post('/', (req, res) => {
  const orgId = req.organizationId;
  const { name, subject, category = 'transactional', html_content, variables = [] } = req.body;

  if (!name || !subject || !html_content) {
    return res.status(400).json({ success: false, error: 'Template name, Subject, and HTML Content are required' });
  }

  const id = 'tmpl-' + genId('');
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO email_templates (id, organization_id, name, subject, category, html_content, plain_content, variables_json, is_default, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
  `).run(
    id, orgId, name.trim(), subject.trim(), category, html_content,
    html_content.replace(/<[^>]*>?/gm, ''), JSON.stringify(variables), now, now
  );

  logAudit(req, 'CREATE', 'EMAIL_TEMPLATE', id, `Created email template '${name}'`);

  res.status(201).json({ success: true, message: 'Email template created successfully', id });
});

// 4. Update template
router.put('/:id', (req, res) => {
  const orgId = req.organizationId;
  const { name, subject, category, html_content, variables } = req.body;

  const existing = db.prepare('SELECT * FROM email_templates WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!existing) return res.status(404).json({ success: false, error: 'Template not found' });

  const now = new Date().toISOString();

  db.prepare(`
    UPDATE email_templates
    SET name = COALESCE(?, name),
        subject = COALESCE(?, subject),
        category = COALESCE(?, category),
        html_content = COALESCE(?, html_content),
        plain_content = COALESCE(?, plain_content),
        variables_json = COALESCE(?, variables_json),
        updated_at = ?
    WHERE id = ? AND organization_id = ?
  `).run(
    name ? name.trim() : null,
    subject ? subject.trim() : null,
    category || null,
    html_content || null,
    html_content ? html_content.replace(/<[^>]*>?/gm, '') : null,
    variables ? JSON.stringify(variables) : null,
    now,
    existing.id,
    orgId
  );

  logAudit(req, 'UPDATE', 'EMAIL_TEMPLATE', existing.id, `Updated email template '${name || existing.name}'`);

  res.json({ success: true, message: 'Email template updated successfully' });
});

// 5. Delete template
router.delete('/:id', (req, res) => {
  const orgId = req.organizationId;
  const existing = db.prepare('SELECT id, name, is_default FROM email_templates WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!existing) return res.status(404).json({ success: false, error: 'Template not found' });

  if (existing.is_default) {
    return res.status(400).json({ success: false, error: 'Cannot delete default system templates. You can customize their content instead.' });
  }

  db.prepare('DELETE FROM email_templates WHERE id = ? AND organization_id = ?').run(existing.id, orgId);
  logAudit(req, 'DELETE', 'EMAIL_TEMPLATE', existing.id, `Deleted email template '${existing.name}'`);

  res.json({ success: true, message: 'Email template deleted successfully' });
});

// 6. Send live test email using template
router.post('/:id/send-test', async (req, res) => {
  const orgId = req.organizationId;
  const { recipient_email } = req.body;

  if (!recipient_email) {
    return res.status(400).json({ success: false, error: 'Recipient email address is required' });
  }

  const template = db.prepare('SELECT * FROM email_templates WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!template) return res.status(404).json({ success: false, error: 'Template not found' });

  const branding = db.prepare('SELECT * FROM branding_settings WHERE organization_id = ?').get(orgId) || {};
  const org = db.prepare('SELECT name FROM organizations WHERE id = ?').get(orgId) || { name: 'TWENO' };

  // Sample data interpolation
  let subject = template.subject
    .replace(/{{name}}/g, 'Valued Customer')
    .replace(/{{order_number}}/g, 'ORD-2026-9042')
    .replace(/{{total_amount}}/g, '4,999.00')
    .replace(/{{company}}/g, branding.app_name || org.name)
    .replace(/{{discount_code}}/g, 'FESTIVE20')
    .replace(/{{otp}}/g, '849201')
    .replace(/{{expiry_minutes}}/g, '10')
    .replace(/{{shop_url}}/g, process.env.PUBLIC_APP_URL || 'https://example.com')
    .replace(/{{tracking_link}}/g, `${process.env.PUBLIC_APP_URL || 'https://example.com'}/track/ORD-2026-9042`);

  let html = template.html_content
    .replace(/{{name}}/g, 'Valued Customer')
    .replace(/{{order_number}}/g, 'ORD-2026-9042')
    .replace(/{{total_amount}}/g, '4,999.00')
    .replace(/{{company}}/g, branding.app_name || org.name)
    .replace(/{{discount_code}}/g, 'FESTIVE20')
    .replace(/{{otp}}/g, '849201')
    .replace(/{{expiry_minutes}}/g, '10')
    .replace(/{{shop_url}}/g, process.env.PUBLIC_APP_URL || 'https://example.com')
    .replace(/{{tracking_link}}/g, `${process.env.PUBLIC_APP_URL || 'https://example.com'}/track/ORD-2026-9042`);

  try {
    const result = await EmailService.sendEmail({
      to: recipient_email,
      from: branding.email_from_address ? `${branding.email_from_name || org.name} <${branding.email_from_address}>` : undefined,
      subject,
      html,
      text: html.replace(/<[^>]*>?/gm, '')
    });

    res.json({
      success: true,
      message: `Test email dispatched to ${recipient_email} (${result.provider || 'Zoho SMTP Relay'})`,
      messageId: result.messageId
    });
  } catch (err) {
    res.status(500).json({ success: false, error: `Email dispatch failed: ${err.message}` });
  }
});

module.exports = router;
