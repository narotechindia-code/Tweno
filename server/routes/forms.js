// TWENO — FORMS & CONVERSATIONAL SURVEYS CONTROLLER
// SUPPORTS META WHATSAPP FLOWS, WAHA BOT CONVERSATIONAL SURVEYS & WEB LEADS

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { authMiddleware, logAudit } = require('../middleware/auth');
const { genId } = require('../utils/id');
const { leadLimiter } = require('../utils/rateLimiters');
const { sendSafeError } = require('../utils/logger');
const AutomationEngine = require('../services/automationEngine');
const WhatsAppAdapter = require('../services/whatsappAdapter');

// 1. List all active forms
router.get('/', authMiddleware, (req, res) => {
  const orgId = req.organizationId;

  const forms = db.prepare(`
    SELECT f.*, 
      (SELECT COUNT(*) FROM form_submissions WHERE form_id = f.id AND organization_id = f.organization_id) as real_submission_count
    FROM forms f
    WHERE f.organization_id = ?
    ORDER BY f.created_at DESC
  `).all(orgId);

  const sanitized = forms.map(f => ({
    ...f,
    fields: JSON.parse(f.fields_json || '[]')
  }));

  res.json({ success: true, data: sanitized });
});

// 2. Single form details with submissions
router.get('/:id', authMiddleware, (req, res) => {
  const orgId = req.organizationId;
  const form = db.prepare('SELECT * FROM forms WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!form) return res.status(404).json({ success: false, error: 'Form not found' });

  const submissions = db.prepare('SELECT * FROM form_submissions WHERE form_id = ? AND organization_id = ? ORDER BY created_at DESC LIMIT 50').all(form.id, orgId);

  res.json({
    success: true,
    data: {
      ...form,
      fields: JSON.parse(form.fields_json || '[]'),
      submissions: submissions.map(s => ({
        ...s,
        answers: JSON.parse(s.answers_json || '{}')
      }))
    }
  });
});

// 3. Create a new form
router.post('/', authMiddleware, (req, res) => {
  const orgId = req.organizationId;
  const { title, description, fields = [], success_message, redirect_url } = req.body;

  if (!title || !title.trim()) {
    return res.status(400).json({ success: false, error: 'Form title is required' });
  }

  let finalFields = fields;
  if ((!Array.isArray(finalFields) || finalFields.length === 0) && req.body.schema_json) {
    try {
      const sj = typeof req.body.schema_json === 'string' ? JSON.parse(req.body.schema_json) : req.body.schema_json;
      finalFields = sj.fields || [];
    } catch(e) {}
  }

  if (!Array.isArray(finalFields) || finalFields.length === 0) {
    return res.status(400).json({ success: false, error: 'At least one form field is required' });
  }

  const formId = genId('form');
  const now = new Date().toISOString();

  try {
    db.prepare(`
      INSERT INTO forms (id, organization_id, title, description, fields_json, success_message, redirect_url, is_active, submissions_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)
    `).run(
      formId, orgId, title.trim(), description || '',
      JSON.stringify(finalFields), success_message || 'Thank you for submitting your response!',
      redirect_url || null, now, now
    );

    logAudit(req, 'CREATE', 'FORM', formId, `Created form "${title}"`);

    res.status(201).json({ success: true, message: 'Form created successfully', id: formId, data: { id: formId, title } });
  } catch (err) {
    sendSafeError(res, err, 'Failed to create form', 500);
  }
});

// 4. Update form
router.put('/:id', authMiddleware, (req, res) => {
  const orgId = req.organizationId;
  const { title, description, fields, success_message, redirect_url, is_active } = req.body;

  const existing = db.prepare('SELECT * FROM forms WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!existing) return res.status(404).json({ success: false, error: 'Form not found' });

  const now = new Date().toISOString();

  try {
    db.prepare(`
      UPDATE forms 
      SET title = COALESCE(?, title),
          description = COALESCE(?, description),
          fields_json = COALESCE(?, fields_json),
          success_message = COALESCE(?, success_message),
          redirect_url = COALESCE(?, redirect_url),
          is_active = COALESCE(?, is_active),
          updated_at = ?
      WHERE id = ? AND organization_id = ?
    `).run(
      title ? title.trim() : null,
      description !== undefined ? description : null,
      fields ? JSON.stringify(fields) : null,
      success_message || null,
      redirect_url !== undefined ? redirect_url : null,
      is_active !== undefined ? (is_active ? 1 : 0) : null,
      now,
      existing.id,
      orgId
    );

    logAudit(req, 'UPDATE', 'FORM', existing.id, `Updated form '${title || existing.title}'`);

    res.json({ success: true, message: 'Form updated successfully' });
  } catch (err) {
    sendSafeError(res, err, 'Failed to update form', 500);
  }
});

// 5. Delete form
router.delete('/:id', authMiddleware, (req, res) => {
  const orgId = req.organizationId;
  const existing = db.prepare('SELECT id, title FROM forms WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!existing) return res.status(404).json({ success: false, error: 'Form not found' });

  try {
    db.prepare('DELETE FROM form_submissions WHERE form_id = ? AND organization_id = ?').run(existing.id, orgId);
    db.prepare('DELETE FROM forms WHERE id = ? AND organization_id = ?').run(existing.id, orgId);

    logAudit(req, 'DELETE', 'FORM', existing.id, `Deleted form '${existing.title}'`);

    res.json({ success: true, message: 'Form deleted successfully' });
  } catch (err) {
    sendSafeError(res, err, 'Failed to delete form', 500);
  }
});

// 6. Submit Form (from WhatsApp Flow, WAHA Chat, or Web)
// P0 Fix: Resolve Organization directly from database form record, not client spoofable header
router.post('/:id/submit', leadLimiter, async (req, res) => {
  const form = db.prepare('SELECT * FROM forms WHERE id = ?').get(req.params.id);
  if (!form || !form.is_active) {
    return res.status(404).json({ success: false, error: 'Form not found or is currently inactive' });
  }

  const orgId = form.organization_id;
  const { answers = {}, phone, email, name, source = 'whatsapp' } = req.body;

  const submissionId = genId('fsub');
  const now = new Date().toISOString();

  // Find or link Customer in CRM
  let customerId = null;
  const cleanPhone = String(phone || answers.f_phone || answers.phone || '').replace(/[^0-9+]/g, '');
  const cleanEmail = String(email || answers.f_email || answers.email || '').trim();
  const cleanName = String(name || answers.f_name || answers.name || 'Form Respondent').trim();

  try {
    if (cleanPhone) {
      let cust = db.prepare('SELECT id, total_orders FROM customers WHERE (phone = ? OR whatsapp_phone = ?) AND organization_id = ?').get(cleanPhone, cleanPhone, orgId);
      if (!cust) {
        customerId = genId('cust');
        db.prepare(`
          INSERT INTO customers (id, organization_id, name, phone, whatsapp_phone, email, status, source, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, 'Contacted', 'Form: ' || ?, ?, ?)
        `).run(customerId, orgId, cleanName, cleanPhone, cleanPhone, cleanEmail || null, form.title, now, now);
      } else {
        customerId = cust.id;
      }
    }

    // Insert submission
    db.prepare(`
      INSERT INTO form_submissions (id, organization_id, form_id, customer_id, phone, email, answers_json, source, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(submissionId, orgId, form.id, customerId, cleanPhone || null, cleanEmail || null, JSON.stringify(answers), source, now);

    db.prepare('UPDATE forms SET submissions_count = submissions_count + 1, updated_at = ? WHERE id = ? AND organization_id = ?').run(now, form.id, orgId);

    // Trigger automation engine
    AutomationEngine.trigger('form.submitted', {
      submission_id: submissionId,
      form_id: form.id,
      form_title: form.title,
      customer_id: customerId,
      customer_name: cleanName,
      phone: cleanPhone,
      email: cleanEmail,
      answers
    }, orgId).catch(() => {});

    // Optional: Send automated WhatsApp receipt if phone number is present
    if (cleanPhone) {
      WhatsAppAdapter.sendTextMessage({
        chatId: cleanPhone,
        text: `*${form.title}*\n\n${form.success_message || 'Thank you for your submission!'}`
      }).catch(() => {});
    }

    res.json({
      success: true,
      message: form.success_message || 'Form submitted successfully',
      submissionId
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to submit form response', 500);
  }
});

module.exports = router;
