// TWENO — KNOWBOT RAG KNOWLEDGE BASE CONTROLLER
// UPLOAD DOCUMENTS, SEMANTIC CHUNKING, QUERY TESTING & AGENT COPILOT

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { logAudit, requirePermission } = require('../middleware/auth');
const { sendSafeError } = require('../utils/logger');
const KnowbotService = require('../services/knowbotService');

// 1. List Uploaded Documents
router.get('/documents', (req, res) => {
  const orgId = req.organizationId;
  const docs = db.prepare(`
    SELECT d.*, COUNT(c.id) as actual_chunks 
    FROM knowbot_documents d
    LEFT JOIN knowbot_chunks c ON d.id = c.document_id
    WHERE d.organization_id = ?
    GROUP BY d.id
    ORDER BY d.created_at DESC
  `).all(orgId);

  res.json({ success: true, data: docs });
});

// 2. Ingest Document Content (Text / Markdown / FAQ)
router.post('/documents', (req, res) => {
  const orgId = req.organizationId;
  const { filename, content, file_type = 'text/plain' } = req.body;

  if (!content || !content.trim()) {
    return res.status(400).json({ success: false, error: 'Document content is required' });
  }

  try {
    const result = KnowbotService.indexDocument({
      filename: filename || 'Knowledge_Document.txt',
      fileType: file_type,
      textContent: content.trim(),
      orgId
    });

    logAudit(req, 'INDEX', 'KNOWBOT_DOC', result.documentId, `Indexed document '${result.filename}' (${result.chunksCount} chunks)`);
    res.status(201).json({ success: true, message: 'Document indexed successfully into KnowBot', ...result });
  } catch (err) {
    sendSafeError(res, err, 'Failed to index document', 500);
  }
});

// 3. Delete Document & Chunks
router.delete('/documents/:id', (req, res) => {
  const orgId = req.organizationId;
  const doc = db.prepare('SELECT id, filename FROM knowbot_documents WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!doc) return res.status(404).json({ success: false, error: 'Document not found' });

  db.prepare('DELETE FROM knowbot_documents WHERE id = ? AND organization_id = ?').run(doc.id, orgId);
  logAudit(req, 'DELETE', 'KNOWBOT_DOC', doc.id, `Deleted KnowBot document '${doc.filename}'`);

  res.json({ success: true, message: 'Document and its semantic chunks deleted' });
});

// 4. Test Semantic Query against Knowledge Base
router.post('/query', async (req, res) => {
  const orgId = req.organizationId;
  const { query } = req.body;

  if (!query || !query.trim()) {
    return res.status(400).json({ success: false, error: 'Query is required' });
  }

  try {
    const result = await KnowbotService.generateAnswer({
      query: query.trim(),
      orgId
    });

    res.json(result);
  } catch (err) {
    sendSafeError(res, err, 'Failed to query KnowBot', 500);
  }
});

// 5. Agent Co-Pilot Suggested Reply
router.post('/suggest-reply', async (req, res) => {
  const orgId = req.organizationId;
  const { last_message, customer_name } = req.body;

  if (!last_message) {
    return res.status(400).json({ success: false, error: 'last_message is required' });
  }

  try {
    const result = await KnowbotService.generateAnswer({
      query: last_message,
      orgId,
      customer: { name: customer_name }
    });

    res.json({
      success: true,
      suggested_reply: result.answer || 'Thank you for reaching out! Let me check this for you.',
      confidence: result.confidence,
      sources: result.sources || []
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to generate suggestion', 500);
  }
});

module.exports = router;
