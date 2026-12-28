// TWENO — WORKFLOW AUTOMATION ENGINE
// EVENT-DRIVEN TRIGGER PIPELINE, CONDITION EVALUATION, AND MULTI-CHANNEL ACTIONS

const db = require('../database/db');
const WhatsAppAdapter = require('./whatsappAdapter');
const EmailService = require('./emailService');
const TelegramService = require('./telegramService');
const DiscordService = require('./discordService');
const { genId } = require('../utils/id');

class AutomationEngine {
  static async trigger(eventName, payload = {}, orgId = 'org-primary') {
    const now = new Date().toISOString();
    console.log(`[AutomationEngine] Trigger event received: '${eventName}' for org '${orgId}'`);

    const automations = db.prepare(`
      SELECT * FROM automations 
      WHERE organization_id = ? AND trigger_event = ? AND status = 'active'
    `).all(orgId, eventName);

    if (automations.length === 0) return;

    for (const auto of automations) {
      const runId = genId('autorun');
      const executionLogs = [];

      try {
        let conditions = {};
        try {
          conditions = typeof auto.conditions === 'string' ? JSON.parse(auto.conditions || '{}') : (auto.conditions || {});
        } catch(e) {}

        let actions = [];
        try {
          actions = typeof auto.actions === 'string' ? JSON.parse(auto.actions || '[]') : (auto.actions || []);
        } catch(e) {}

        // Evaluate conditions (BUG-14: Multi-condition array & rule-set evaluation)
        const { isMatch, failureReason } = AutomationEngine.evaluateConditions(conditions, payload);
        if (!isMatch && failureReason) {
          executionLogs.push(failureReason);
        }

        if (!isMatch) {
          db.prepare(`
            INSERT INTO automation_runs (id, organization_id, automation_id, trigger_event, entity_id, status, execution_log, started_at, completed_at)
            VALUES (?, ?, ?, ?, ?, 'skipped', ?, ?, ?)
          `).run(runId, orgId, auto.id, eventName, payload.id || null, JSON.stringify(executionLogs), now, new Date().toISOString());
          continue;
        }

        executionLogs.push(`Condition check passed. Executing ${actions.length} action(s).`);

        // Execute Actions
        for (const act of actions) {
          if (act.type === 'send_whatsapp' && (payload.phone || payload.customer_phone)) {
            const targetPhone = payload.phone || payload.customer_phone;
            const text = (act.message || 'Notification from TWENO CRM')
              .replace(/\{\{customer_name\}\}/g, payload.customer_name || payload.name || 'Customer')
              .replace(/\{\{order_id\}\}/g, payload.order_number || payload.id || '')
              .replace(/\{\{form_title\}\}/g, payload.form_title || 'Form');
            
            // BUG-01: Use org channel_settings session & handle errors safely
            const channelSetting = db.prepare(
              "SELECT * FROM channel_settings WHERE organization_id = ? AND channel = 'whatsapp' LIMIT 1"
            ).get(orgId);
            const session = channelSetting?.sender_identity || process.env.WAHA_SESSION || 'default';

            try {
              await WhatsAppAdapter.sendTextMessage({ session, chatId: targetPhone, text });
              executionLogs.push(`Dispatched WhatsApp message to ${targetPhone}`);
            } catch (sendErr) {
              executionLogs.push(`WhatsApp dispatch failed: ${sendErr.message}`);
            }
          } else if (act.type === 'send_email' && payload.email) {
            const subject = (act.subject || 'Automated Update — TWENO')
              .replace(/\{\{form_title\}\}/g, payload.form_title || 'Form');
            const body = (act.body || 'Your update from TWENO CRM')
              .replace(/\{\{customer_name\}\}/g, payload.customer_name || payload.name || 'Customer')
              .replace(/\{\{order_id\}\}/g, payload.order_number || payload.id || '')
              .replace(/\{\{form_title\}\}/g, payload.form_title || 'Form');

            // BUG-02: Apply org branding from branding_settings and send styled HTML email
            const branding = db.prepare('SELECT * FROM branding_settings WHERE organization_id = ?').get(orgId);
            const fromName = branding?.email_from_name || 'TWENO CRM';
            const fromAddress = branding?.email_from_address || process.env.SMTP_USER;

            try {
              await EmailService.sendEmail({
                to: payload.email,
                from: fromAddress ? `${fromName} <${fromAddress}>` : undefined,
                replyTo: branding?.email_reply_to || undefined,
                subject,
                html: `<p>${body.replace(/\n/g, '<br/>')}</p><p style="font-size:11px;color:#888">${branding?.email_footer || ''}</p>`,
                text: body
              });
              executionLogs.push(`Dispatched Email to ${payload.email}`);
            } catch (sendErr) {
              executionLogs.push(`Email dispatch failed: ${sendErr.message}`);
            }
          } else if (act.type === 'send_telegram' && (payload.telegram_chat_id || payload.chat_id)) {
            const chatId = payload.telegram_chat_id || payload.chat_id;
            const text = (act.message || 'Update from TWENO')
              .replace(/\{\{customer_name\}\}/g, payload.customer_name || payload.name || 'Customer')
              .replace(/\{\{order_id\}\}/g, payload.order_number || payload.id || '')
              .replace(/\{\{form_title\}\}/g, payload.form_title || 'Form');
            try {
              await TelegramService.sendMessage({ orgId, chatId, text });
              executionLogs.push(`Dispatched Telegram message to ${chatId}`);
            } catch (sendErr) {
              executionLogs.push(`Telegram dispatch failed: ${sendErr.message}`);
            }
          } else if (act.type === 'send_discord' && (payload.discord_channel_id || payload.discord_user_id)) {
            const content = (act.message || 'Update from TWENO')
              .replace(/\{\{customer_name\}\}/g, payload.customer_name || payload.name || 'Customer')
              .replace(/\{\{order_id\}\}/g, payload.order_number || payload.id || '')
              .replace(/\{\{form_title\}\}/g, payload.form_title || 'Form');
            try {
              await DiscordService.sendMessage({
                orgId,
                channelId: payload.discord_channel_id || undefined,
                userId: payload.discord_user_id || undefined,
                content
              });
              executionLogs.push('Dispatched Discord message');
            } catch (sendErr) {
              executionLogs.push(`Discord dispatch failed: ${sendErr.message}`);
            }
          } else if (act.type === 'create_task') {
            const taskId = genId('tsk');
            db.prepare(`
              INSERT INTO tasks (id, organization_id, title, description, customer_id, priority, status, created_at)
              VALUES (?, ?, ?, ?, ?, ?, 'Pending', ?)
            `).run(taskId, orgId, act.title || 'Follow up with customer', act.description || `Auto-created from ${auto.name}`, payload.customer_id || payload.id || null, act.priority || 'Medium', now);
            executionLogs.push(`Created CRM Task '${act.title}'`);
          } else if (act.type === 'add_tag' && act.tag_name) {
            const targetCustId = payload.customer_id || (db.prepare('SELECT id FROM customers WHERE id = ?').get(payload.id)?.id);
            if (targetCustId) {
              // Find or create tag
              let tag = db.prepare('SELECT id FROM tags WHERE name = ? AND organization_id = ?').get(act.tag_name, orgId);
              if (!tag) {
                const tagId = genId('tag');
                db.prepare('INSERT INTO tags (id, organization_id, name, created_at) VALUES (?, ?, ?, ?)').run(tagId, orgId, act.tag_name, now);
                tag = { id: tagId };
              }
              db.prepare('INSERT OR IGNORE INTO customer_tags (customer_id, tag_id) VALUES (?, ?)').run(targetCustId, tag.id);
              executionLogs.push(`Added tag '${act.tag_name}' to customer ${targetCustId}`);
            }
          }
        }

        const completionTime = new Date().toISOString();

        // Record successful run
        db.prepare(`
          INSERT INTO automation_runs (id, organization_id, automation_id, trigger_event, entity_id, status, execution_log, started_at, completed_at)
          VALUES (?, ?, ?, ?, ?, 'completed', ?, ?, ?)
        `).run(runId, orgId, auto.id, eventName, payload.id || null, JSON.stringify(executionLogs), now, completionTime);

        db.prepare(`
          UPDATE automations 
          SET runs_count = runs_count + 1, last_run_at = ?, updated_at = ? 
          WHERE id = ?
        `).run(completionTime, completionTime, auto.id);

      } catch (err) {
        console.error(`[AutomationEngine] Error executing automation '${auto.name}':`, err.message);
        executionLogs.push(`Execution error: ${err.message}`);
        db.prepare(`
          INSERT INTO automation_runs (id, organization_id, automation_id, trigger_event, entity_id, status, execution_log, started_at, completed_at)
          VALUES (?, ?, ?, ?, ?, 'failed', ?, ?, ?)
        `).run(runId, orgId, auto.id, eventName, payload.id || null, JSON.stringify(executionLogs), now, new Date().toISOString());
      }
    }
  }

  // BUG-14: Multi-condition evaluator helper
  static evaluateConditions(conditions, payload = {}) {
    const condList = Array.isArray(conditions) ? conditions : (conditions.rules || (conditions.conditions || (conditions.field ? [conditions] : [])));
    for (const cond of condList) {
      if (!cond.field || !cond.operator) continue;
      const val = payload[cond.field] || (payload.customer && payload.customer[cond.field]) || (payload.order && payload.order[cond.field]);
      let match = true;
      if (cond.operator === 'equals') match = String(val ?? '').toLowerCase() === String(cond.value ?? '').toLowerCase();
      else if (cond.operator === 'not_equals') match = String(val ?? '').toLowerCase() !== String(cond.value ?? '').toLowerCase();
      else if (cond.operator === 'gt') match = parseFloat(val || 0) > parseFloat(cond.value || 0);
      else if (cond.operator === 'lt') match = parseFloat(val || 0) < parseFloat(cond.value || 0);
      else if (cond.operator === 'contains') match = String(val || '').toLowerCase().includes(String(cond.value || '').toLowerCase());
      if (!match) {
        return {
          isMatch: false,
          failureReason: `Condition check failed: ${cond.field} ${cond.operator} ${cond.value}. Skipping workflow.`
        };
      }
    }
    return { isMatch: true, failureReason: null };
  }
}

module.exports = AutomationEngine;
