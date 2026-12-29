// TWENO — BACKGROUND SEQUENCE & FLOW DELAY WORKER
// PERIODIC SCHEDULER POLLING ACTIVE ENROLLMENTS & DELAYED FLOW STEPS

const db = require('../database/db');
const WhatsAppAdapter = require('./whatsappAdapter');
const FlowEngine = require('./flowEngine');

class SequenceWorker {
  static isRunning = false;
  static intervalId = null;

  static start(pollIntervalMs = 30000) {
    if (SequenceWorker.intervalId) return;
    console.log(`[SequenceWorker] Background drip & delay scheduler started (poll: ${pollIntervalMs / 1000}s).`);
    
    // Initial run after 5 seconds
    setTimeout(() => {
      SequenceWorker.tick();
    }, 5000);

    SequenceWorker.intervalId = setInterval(() => {
      SequenceWorker.tick();
    }, pollIntervalMs);
  }

  static stop() {
    if (SequenceWorker.intervalId) {
      clearInterval(SequenceWorker.intervalId);
      SequenceWorker.intervalId = null;
      console.log('[SequenceWorker] Background worker stopped.');
    }
  }

  static async tick() {
    if (SequenceWorker.isRunning) return;
    SequenceWorker.isRunning = true;
    try {
      await SequenceWorker.processScheduledSequences();
      await SequenceWorker.processDelayedFlowJobs();
    } catch (err) {
      console.error('[SequenceWorker] Tick execution error:', err.message);
    } finally {
      SequenceWorker.isRunning = false;
    }
  }

  /**
   * Process due sequence steps
   */
  static async processScheduledSequences() {
    const nowIso = new Date().toISOString();

    const dueEnrollments = db.prepare(`
      SELECT e.*, c.name as customer_name, c.email as customer_email, c.phone as customer_phone, c.whatsapp_phone,
             s.name as sequence_name
      FROM sequence_enrollments e
      JOIN sequences s ON e.sequence_id = s.id
      JOIN customers c ON e.customer_id = c.id
      WHERE e.status = 'active' AND e.next_run_at <= ?
      ORDER BY e.next_run_at ASC
      LIMIT 25
    `).all(nowIso);

    if (dueEnrollments.length === 0) return;

    console.log(`[SequenceWorker] Found ${dueEnrollments.length} due sequence steps to execute.`);

    for (const enr of dueEnrollments) {
      try {
        const step = db.prepare(`
          SELECT * FROM sequence_steps 
          WHERE sequence_id = ? AND step_number = ?
        `).get(enr.sequence_id, enr.current_step);

        if (!step) {
          // No more steps -> sequence completed
          db.prepare(`UPDATE sequence_enrollments SET status = 'completed', updated_at = ? WHERE id = ?`).run(nowIso, enr.id);
          continue;
        }

        // Interpolate message text
        const customerObj = {
          name: enr.customer_name,
          email: enr.customer_email,
          phone: enr.customer_phone || enr.whatsapp_phone || enr.phone
        };
        const messageBody = FlowEngine.interpolateVariables(step.content, {}, customerObj);
        const targetPhone = customerObj.phone;

        // Dispatch step message via WhatsApp
        if (targetPhone && (step.channel === 'whatsapp' || !step.channel)) {
          const cleanPhone = String(targetPhone).replace(/[^0-9]/g, '');
          if (cleanPhone.length >= 10) {
            try {
              let buttons = [];
              if (step.interactive_buttons_json) {
                try { buttons = JSON.parse(step.interactive_buttons_json); } catch(e) {}
              }

              if (buttons && buttons.length > 0) {
                await WhatsAppAdapter.sendInteractiveButtons({
                  to: cleanPhone,
                  text: messageBody,
                  footer: 'TWENO Nurture',
                  buttons: buttons.slice(0, 3).map((b, i) => ({
                    id: b.id || `btn_${i+1}`,
                    title: FlowEngine.interpolateVariables(b.text || b.label || `Option ${i+1}`, {}, customerObj)
                  }))
                });
              } else if (step.media_url) {
                await WhatsAppAdapter.sendMediaMessage({
                  to: cleanPhone,
                  mediaUrl: step.media_url,
                  caption: messageBody
                });
              } else {
                await WhatsAppAdapter.sendTextMessage({
                  to: cleanPhone,
                  text: messageBody
                });
              }
            } catch(sendErr) {
              console.error(`[SequenceWorker] Send failed for enrollment ${enr.id}:`, sendErr.message);
            }
          }
        }

        // Check if there is a next step
        const nextStep = db.prepare(`
          SELECT * FROM sequence_steps 
          WHERE sequence_id = ? AND step_number = ?
        `).get(enr.sequence_id, enr.current_step + 1);

        if (nextStep) {
          const delayMin = Number(nextStep.delay_minutes || 60);
          const nextRunAt = new Date(Date.now() + (delayMin * 60 * 1000)).toISOString();
          db.prepare(`
            UPDATE sequence_enrollments 
            SET current_step = current_step + 1, next_run_at = ?, last_executed_at = ?, updated_at = ?
            WHERE id = ?
          `).run(nextRunAt, nowIso, nowIso, enr.id);
        } else {
          db.prepare(`
            UPDATE sequence_enrollments 
            SET status = 'completed', last_executed_at = ?, updated_at = ?
            WHERE id = ?
          `).run(nowIso, nowIso, enr.id);
        }
      } catch (stepErr) {
        console.error(`[SequenceWorker] Error executing step for enrollment ${enr.id}:`, stepErr.message);
      }
    }
  }

  /**
   * Process delayed flow steps that are due to resume
   */
  static async processDelayedFlowJobs() {
    const nowIso = new Date().toISOString();

    const dueJobs = db.prepare(`
      SELECT j.*, c.name as customer_name, c.phone as customer_phone, c.whatsapp_phone
      FROM flow_scheduled_jobs j
      LEFT JOIN customers c ON j.customer_id = c.id
      WHERE j.status = 'pending' AND j.execute_at <= ?
      ORDER BY j.execute_at ASC
      LIMIT 25
    `).all(nowIso);

    if (dueJobs.length === 0) return;

    console.log(`[SequenceWorker] Found ${dueJobs.length} delayed flow jobs to resume.`);

    for (const job of dueJobs) {
      try {
        const targetBlock = db.prepare('SELECT * FROM flow_blocks WHERE version_id = ? AND block_id = ?').get(job.version_id, job.target_block_id);
        if (!targetBlock) {
          db.prepare(`UPDATE flow_scheduled_jobs SET status = 'cancelled' WHERE id = ?`).run(job.id);
          continue;
        }

        let vars = {};
        try { vars = JSON.parse(job.variables_json || '{}'); } catch(e) {}

        const customer = {
          id: job.customer_id,
          name: job.customer_name,
          phone: job.customer_phone || job.whatsapp_phone
        };

        const targetConfig = typeof targetBlock.config_json === 'string' ? JSON.parse(targetBlock.config_json || '{}') : (targetBlock.config_json || targetBlock.config || {});
        let rawText = targetConfig.text || targetConfig.body || targetConfig.message || targetBlock.name;
        let text = FlowEngine.interpolateVariables(rawText, vars, customer);

        if (customer.phone) {
          const cleanPhone = String(customer.phone).replace(/[^0-9]/g, '');
          if (cleanPhone.length >= 10) {
            await WhatsAppAdapter.sendTextMessage({
              to: cleanPhone,
              text
            });
          }
        }

        db.prepare(`UPDATE flow_scheduled_jobs SET status = 'executed' WHERE id = ?`).run(job.id);
        db.prepare(`UPDATE flow_runs SET current_block_id = ?, last_activity_at = ? WHERE id = ?`).run(job.target_block_id, nowIso, job.flow_run_id);
      } catch (jobErr) {
        console.error(`[SequenceWorker] Failed to execute delayed job ${job.id}:`, jobErr.message);
        db.prepare(`UPDATE flow_scheduled_jobs SET status = 'error' WHERE id = ?`).run(job.id);
      }
    }
  }
}

module.exports = SequenceWorker;
