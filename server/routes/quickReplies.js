// TWENO — QUICK REPLIES (CANNED RESPONSES) CONTROLLER
// SNIPPET LIBRARY WITH /SHORTCUT TRIGGERS, RICH MEDIA & VARIABLE PLACEHOLDERS

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { logAudit } = require('../middleware/auth');
const { genId } = require('../utils/id');
const { sendSafeError } = require('../utils/logger');

// 1. List Quick Replies
router.get('/', (req, res) => {
  const orgId = req.organizationId;
  const snippets = db.prepare('SELECT * FROM quick_replies WHERE organization_id = ? ORDER BY shortcut ASC').all(orgId);
  res.json({ success: true, data: snippets });
});

// 2. Create Quick Reply
router.post('/', (req, res) => {
  const orgId = req.organizationId;
  const { shortcut, title, content, media_url, category = 'General' } = req.body;

  if (!shortcut || !content) {
    return res.status(400).json({ success: false, error: 'Shortcut (e.g. /hours) and Content are required' });
  }

  const cleanShortcut = shortcut.startsWith('/') ? shortcut.trim() : `/${shortcut.trim()}`;
  const id = genId('qr');
  const nowIso = new Date().toISOString();

  try {
    db.prepare(`
      INSERT INTO quick_replies (id, organization_id, shortcut, title, content, media_url, category, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, orgId, cleanShortcut, title || cleanShortcut, content.trim(),
      media_url || null, category, nowIso, nowIso
    );

    logAudit(req, 'CREATE', 'QUICK_REPLY', id, `Created quick reply shortcut '${cleanShortcut}'`);
    res.status(201).json({ success: true, message: 'Quick reply saved', id, shortcut: cleanShortcut });
  } catch (err) {
    sendSafeError(res, err, 'Failed to save quick reply', 500);
  }
});

// 3. Update Quick Reply
router.put('/:id', (req, res) => {
  const orgId = req.organizationId;
  const { shortcut, title, content, media_url, category } = req.body;

  const existing = db.prepare('SELECT id FROM quick_replies WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!existing) return res.status(404).json({ success: false, error: 'Quick reply not found' });

  const cleanShortcut = shortcut ? (shortcut.startsWith('/') ? shortcut.trim() : `/${shortcut.trim()}`) : null;
  const nowIso = new Date().toISOString();

  try {
    db.prepare(`
      UPDATE quick_replies
      SET shortcut = COALESCE(?, shortcut),
          title = COALESCE(?, title),
          content = COALESCE(?, content),
          media_url = COALESCE(?, media_url),
          category = COALESCE(?, category),
          updated_at = ?
      WHERE id = ? AND organization_id = ?
    `).run(cleanShortcut, title ? title.trim() : null, content ? content.trim() : null, media_url || null, category || null, nowIso, req.params.id, orgId);

    logAudit(req, 'UPDATE', 'QUICK_REPLY', req.params.id, `Updated quick reply '${req.params.id}'`);
    res.json({ success: true, message: 'Quick reply updated successfully' });
  } catch (err) {
    sendSafeError(res, err, 'Failed to update quick reply', 500);
  }
});

// 4. Delete Quick Reply
router.delete('/:id', (req, res) => {
  const orgId = req.organizationId;
  const existing = db.prepare('SELECT id, shortcut FROM quick_replies WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!existing) return res.status(404).json({ success: false, error: 'Quick reply not found' });

  db.prepare('DELETE FROM quick_replies WHERE id = ? AND organization_id = ?').run(existing.id, orgId);
  logAudit(req, 'DELETE', 'QUICK_REPLY', existing.id, `Deleted quick reply '${existing.shortcut}'`);

  res.json({ success: true, message: 'Quick reply deleted successfully' });
});

module.exports = router;
