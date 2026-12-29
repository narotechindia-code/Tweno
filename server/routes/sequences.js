// TWENO — DRIP SEQUENCES CONTROLLER
// MANAGE MULTI-DAY DRIP NURTURE CAMPAIGNS, ENROLLMENTS & ENGAGEMENT METRICS

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { logAudit, requirePermission } = require('../middleware/auth');
const { genId } = require('../utils/id');
const { sendSafeError } = require('../utils/logger');
const SequenceEngine = require('../services/sequenceEngine');

// 1. List Sequences
router.get('/', (req, res) => {
  const orgId = req.organizationId;
  const sequences = db.prepare('SELECT * FROM sequences WHERE organization_id = ? ORDER BY created_at DESC').all(orgId);

  const enhanced = sequences.map(seq => {
    const steps = db.prepare('SELECT * FROM sequence_steps WHERE sequence_id = ? ORDER BY step_number ASC').all(seq.id);
    const activeCount = db.prepare('SELECT COUNT(*) as c FROM sequence_enrollments WHERE sequence_id = ? AND status = ?').get(seq.id, 'active')?.c || 0;
    const completedCount = db.prepare('SELECT COUNT(*) as c FROM sequence_enrollments WHERE sequence_id = ? AND status = ?').get(seq.id, 'completed')?.c || 0;
    const stoppedReplyCount = db.prepare('SELECT COUNT(*) as c FROM sequence_enrollments WHERE sequence_id = ? AND status = ?').get(seq.id, 'stopped_reply')?.c || 0;

    return {
      ...seq,
      steps_count: steps.length,
      steps,
      metrics: {
        active_enrollments: activeCount,
        completed: completedCount,
        stopped_on_reply: stoppedReplyCount,
        total_enrolled: activeCount + completedCount + stoppedReplyCount
      }
    };
  });

  res.json({ success: true, data: enhanced });
});

// 2. Get Single Sequence
router.get('/:id', (req, res) => {
  const orgId = req.organizationId;
  const seq = db.prepare('SELECT * FROM sequences WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!seq) return res.status(404).json({ success: false, error: 'Sequence not found' });

  const steps = db.prepare('SELECT * FROM sequence_steps WHERE sequence_id = ? ORDER BY step_number ASC').all(seq.id);
  const enrollments = db.prepare(`
    SELECT e.*, c.name as customer_name, c.phone as customer_phone 
    FROM sequence_enrollments e
    LEFT JOIN customers c ON e.customer_id = c.id
    WHERE e.sequence_id = ?
    ORDER BY e.created_at DESC
    LIMIT 50
  `).all(seq.id);

  res.json({
    success: true,
    data: {
      ...seq,
      steps,
      enrollments
    }
  });
});

// 3. Create Sequence with Steps
router.post('/', (req, res) => {
  const orgId = req.organizationId;
  const {
    name,
    description,
    trigger_type = 'tag_added',
    trigger_config = {},
    stop_on_reply = 1,
    stop_on_goal_tag = null,
    steps = []
  } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ success: false, error: 'Sequence name is required' });
  }

  const sequenceId = genId('seq');
  const nowIso = new Date().toISOString();

  try {
    db.prepare(`
      INSERT INTO sequences (
        id, organization_id, name, description, trigger_type, trigger_config_json, stop_on_reply, stop_on_goal_tag, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `).run(
      sequenceId, orgId, name.trim(), description || null,
      trigger_type, JSON.stringify(trigger_config), stop_on_reply ? 1 : 0,
      stop_on_goal_tag || null, nowIso, nowIso
    );

    if (Array.isArray(steps) && steps.length > 0) {
      const stepInsert = db.prepare(`
        INSERT INTO sequence_steps (
          id, organization_id, sequence_id, step_number, delay_minutes, channel, message_type, content, template_id, media_url, interactive_buttons_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      steps.forEach((step, idx) => {
        const stepId = genId('stp');
        stepInsert.run(
          stepId, orgId, sequenceId, idx + 1,
          Number(step.delay_minutes || 0), step.channel || 'whatsapp',
          step.message_type || 'text', step.content || '',
          step.template_id || null, step.media_url || null,
          step.interactive_buttons ? JSON.stringify(step.interactive_buttons) : null,
          nowIso
        );
      });
    }

    logAudit(req, 'CREATE', 'SEQUENCE', sequenceId, `Created sequence '${name}' with ${steps.length} steps`);

    res.status(201).json({
      success: true,
      message: 'Sequence created successfully',
      id: sequenceId
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to create sequence', 500);
  }
});

// 4. Enroll Customer in Sequence
router.post('/:id/enroll', (req, res) => {
  const orgId = req.organizationId;
  const { customer_id } = req.body;

  if (!customer_id) {
    return res.status(400).json({ success: false, error: 'customer_id is required' });
  }

  try {
    const result = SequenceEngine.enrollCustomer({
      sequenceId: req.params.id,
      customerId: customer_id,
      orgId
    });

    logAudit(req, 'ENROLL', 'SEQUENCE', req.params.id, `Enrolled customer ${customer_id} in sequence`);

    res.json({
      success: true,
      message: 'Customer enrolled successfully in sequence',
      ...result
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// 5. Delete Sequence
router.delete('/:id', (req, res) => {
  const orgId = req.organizationId;
  const existing = db.prepare('SELECT id, name FROM sequences WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!existing) return res.status(404).json({ success: false, error: 'Sequence not found' });

  db.prepare('DELETE FROM sequences WHERE id = ? AND organization_id = ?').run(existing.id, orgId);
  logAudit(req, 'DELETE', 'SEQUENCE', existing.id, `Deleted sequence '${existing.name}'`);

  res.json({ success: true, message: 'Sequence deleted successfully' });
});

module.exports = router;
