// TWENO — DRIP SEQUENCES & LIFECYCLE AUTOMATION ENGINE
// MULTI-STEP TIMED DRIP CAMPAIGNS WITH AUTOMATIC STOP-ON-REPLY & STOP-ON-GOAL

const db = require('../database/db');
const { genId } = require('../utils/id');

class SequenceEngine {
  /**
   * Enrolls a customer into an active sequence
   */
  static enrollCustomer({ sequenceId, customerId, orgId }) {
    if (!sequenceId || !customerId || !orgId) {
      throw new Error('sequenceId, customerId, and orgId are required');
    }

    const sequence = db.prepare('SELECT * FROM sequences WHERE id = ? AND organization_id = ?').get(sequenceId, orgId);
    if (!sequence || sequence.status !== 'active') {
      throw new Error('Sequence is not found or is inactive');
    }

    const customer = db.prepare('SELECT * FROM customers WHERE id = ? AND organization_id = ?').get(customerId, orgId);
    if (!customer) {
      throw new Error('Customer not found in organization');
    }

    // Check if customer already actively enrolled in this sequence
    const existing = db.prepare('SELECT * FROM sequence_enrollments WHERE sequence_id = ? AND customer_id = ? AND status = ?').get(sequenceId, customerId, 'active');
    if (existing) {
      return { success: false, message: 'Customer is already actively enrolled in this sequence', enrollmentId: existing.id };
    }

    const steps = db.prepare('SELECT * FROM sequence_steps WHERE sequence_id = ? ORDER BY step_number ASC').all(sequenceId);
    if (steps.length === 0) {
      throw new Error('Sequence has no steps configured');
    }

    const firstStep = steps[0];
    const delayMinutes = Number(firstStep.delay_minutes || 0);
    const nextRunAt = new Date(Date.now() + (delayMinutes * 60 * 1000)).toISOString();
    const enrollmentId = genId('seq_enr');
    const nowIso = new Date().toISOString();

    db.prepare(`
      INSERT INTO sequence_enrollments (
        id, organization_id, sequence_id, customer_id, phone, current_step, next_run_at, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?, 'active', ?, ?)
    `).run(
      enrollmentId, orgId, sequenceId, customerId,
      customer.phone || customer.whatsapp_phone || null,
      nextRunAt, nowIso, nowIso
    );

    return {
      success: true,
      enrollmentId,
      sequenceName: sequence.name,
      firstStepDueAt: nextRunAt
    };
  }

  /**
   * Handles inbound customer messages to auto-stop active sequences (Stop-on-Reply)
   */
  static handleInboundCustomerMessage({ phone, orgId }) {
    if (!phone || !orgId) return 0;
    const cleanPhone = String(phone).replace(/[^0-9]/g, '');

    const enrollments = db.prepare(`
      SELECT e.id, e.sequence_id, s.name, s.stop_on_reply 
      FROM sequence_enrollments e
      JOIN sequences s ON e.sequence_id = s.id
      JOIN customers c ON e.customer_id = c.id
      WHERE (c.phone LIKE ? OR c.whatsapp_phone LIKE ? OR e.phone LIKE ?)
        AND e.organization_id = ?
        AND e.status = 'active'
        AND s.stop_on_reply = 1
    `).all(`%${cleanPhone.slice(-10)}`, `%${cleanPhone.slice(-10)}`, `%${cleanPhone.slice(-10)}`, orgId);

    if (enrollments.length === 0) return 0;

    const nowIso = new Date().toISOString();
    const cancelStmt = db.prepare(`UPDATE sequence_enrollments SET status = 'stopped_reply', updated_at = ? WHERE id = ?`);

    enrollments.forEach(enr => {
      cancelStmt.run(nowIso, enr.id);
      console.log(`[SequenceEngine] Enrollment ${enr.id} for sequence '${enr.name}' stopped on customer reply.`);
    });

    return enrollments.length;
  }

  /**
   * Trigger sequences configured for 'tag_added' event
   */
  static handleCustomerTagAdded({ customerId, tagName, orgId }) {
    if (!customerId || !tagName || !orgId) return 0;

    const sequences = db.prepare(`
      SELECT * FROM sequences 
      WHERE organization_id = ? AND status = 'active' AND trigger_type = 'tag_added'
    `).all(orgId);

    let enrolledCount = 0;
    for (const seq of sequences) {
      let config = {};
      try { config = JSON.parse(seq.trigger_config_json || '{}'); } catch(e) {}
      if (config.tag_name && config.tag_name.toLowerCase() === tagName.toLowerCase()) {
        try {
          SequenceEngine.enrollCustomer({ sequenceId: seq.id, customerId, orgId });
          enrolledCount++;
        } catch(e) {
          console.error(`[SequenceEngine] Failed to auto-enroll customer into sequence ${seq.id}:`, e.message);
        }
      }
    }
    return enrolledCount;
  }
}

module.exports = SequenceEngine;
