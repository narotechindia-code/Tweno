// TWENO — CONVERSATIONAL INACTIVITY TIMEOUT WORKER
// MONITORS ACTIVE SESSIONS, DISPATCHES TIMEOUT WARNINGS, AND AUTO-RESOLVES INACTIVE TICKETS

const db = require('../database/db');
const { genId } = require('../utils/id');
const WhatsAppAdapter = require('./whatsappAdapter');

class SessionTimeoutWorker {
  static timer = null;
  static isRunning = false;

  static start(intervalMs = 15000) {
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => this.checkTimeouts(), intervalMs);
    console.log('[SessionTimeoutWorker] Inactivity timeout worker started (interval: 15s)');
  }

  static stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  static async checkTimeouts() {
    if (this.isRunning) return;
    this.isRunning = true;

    try {
      const now = new Date();
      const nowIso = now.toISOString();

      // 1. Fetch all open conversations with an active timeout timestamp
      const openConversations = db.prepare(`
        SELECT c.*, 
          cust.name as customer_name,
          cust.phone as customer_phone,
          cust.whatsapp_phone as customer_wa_phone
        FROM conversations c
        LEFT JOIN customers cust ON c.customer_id = cust.id
        WHERE c.session_status = 'open' 
          AND c.session_timeout_at IS NOT NULL
      `).all();

      for (const conv of openConversations) {
        const timeoutDate = new Date(conv.session_timeout_at);
        const orgId = conv.organization_id;

        // Fetch organization warning config (default 1 minute)
        const sysSetting = db.prepare('SELECT session_warning_minutes, session_timeout_minutes FROM system_settings WHERE organization_id = ?').get(orgId);
        const warningMinutes = sysSetting?.session_warning_minutes || 1;
        const warningThreshold = new Date(timeoutDate.getTime() - (warningMinutes * 60 * 1000));

        const targetPhone = conv.customer_wa_phone || conv.customer_phone;
        if (!targetPhone) continue;

        // Step A: 1-Minute Inactivity Warning
        if (now >= warningThreshold && now < timeoutDate && !conv.warned_at) {
          const warningText = 'Notice: Your session will close in 1 minute due to inactivity. Send a message to keep this conversation active.';

          try {
            await this.dispatchOutboundNotice(conv, targetPhone, warningText, orgId);
            db.prepare('UPDATE conversations SET warned_at = ?, updated_at = ? WHERE id = ?').run(nowIso, nowIso, conv.id);
            console.log(`[SessionTimeoutWorker] Dispatched 1-min timeout warning for Ticket ${conv.ticket_id || conv.id} (${targetPhone})`);
          } catch (err) {
            console.error(`[SessionTimeoutWorker] Warning dispatch error for ${conv.id}:`, err.message);
          }
        }

        // Step B: Inactivity Timeout Expiration & Closure
        if (now >= timeoutDate) {
          const closureText = 'Your session has closed due to inactivity. Reply with "Hi" or send your query anytime to start a new inquiry.';

          try {
            await this.dispatchOutboundNotice(conv, targetPhone, closureText, orgId);
            db.prepare(`
              UPDATE conversations 
              SET session_status = 'closed', status = 'resolved', session_timeout_at = NULL, updated_at = ? 
              WHERE id = ?
            `).run(nowIso, conv.id);

            // Complete or archive any active flow runs for this conversation
            db.prepare("UPDATE flow_runs SET status = 'completed', completed_at = ? WHERE conversation_id = ? AND status = 'active'").run(nowIso, conv.id);

            console.log(`[SessionTimeoutWorker] Auto-closed inactive Ticket ${conv.ticket_id || conv.id} for ${targetPhone}`);
          } catch (err) {
            console.error(`[SessionTimeoutWorker] Closure dispatch error for ${conv.id}:`, err.message);
          }
        }
      }
    } catch (e) {
      console.error('[SessionTimeoutWorker] Check cycle error:', e.message);
    } finally {
      this.isRunning = false;
    }
  }

  static async dispatchOutboundNotice(conv, targetPhone, text, orgId) {
    const nowIso = new Date().toISOString();
    const msgId = genId('msg');
    const cleanPhone = String(targetPhone).replace(/[^0-9]/g, '');

    // 1. Record message in CRM with 'pending' (never fake 'delivered')
    db.prepare(`
      INSERT INTO messages (id, organization_id, conversation_id, channel, direction, sender_name, sender_id, recipient_id, content, status, metadata, created_at)
      VALUES (?, ?, ?, ?, 'outbound', 'System Bot', 'system', ?, ?, 'pending', ?, ?)
    `).run(msgId, orgId, conv.id, conv.channel || 'whatsapp', targetPhone, text, JSON.stringify({ is_system_notice: true }), nowIso);

    db.prepare('UPDATE conversations SET last_message_at = ?, updated_at = ? WHERE id = ?').run(nowIso, nowIso, conv.id);

    // 2. Determine provider and dispatch
    const isMeta = conv.channel === 'whatsapp_meta';

    if (isMeta) {
      try {
        const MetaWhatsAppService = require('./metaWhatsAppService');
        await MetaWhatsAppService.sendTextMessage({ phone: cleanPhone, text, orgId });
        db.prepare("UPDATE messages SET status = 'sent' WHERE id = ?").run(msgId);
      } catch(err) {
        db.prepare("UPDATE messages SET status = 'failed', error_message = ? WHERE id = ?").run(err.message, msgId);
        console.error(`[SessionTimeoutWorker] Meta WhatsApp dispatch failed for ${conv.id}:`, err.message);
      }
    } else {
      // WAHA / standard WhatsApp Gateway (handles @lid and @c.us via raw_chat_id)
      const targetChatId = conv.raw_chat_id || (cleanPhone.includes('@') ? cleanPhone : `${cleanPhone}@c.us`);
      try {
        const activeSession = await WhatsAppAdapter.getActiveWorkingSession(process.env.WAHA_SESSION || 'default');
        await WhatsAppAdapter.sendTextMessage({
          session: activeSession,
          chatId: targetChatId,
          to: cleanPhone,
          text
        });
        db.prepare("UPDATE messages SET status = 'sent' WHERE id = ?").run(msgId);
      } catch(err) {
        db.prepare("UPDATE messages SET status = 'failed', error_message = ? WHERE id = ?").run(err.message, msgId);
        console.warn(`[SessionTimeoutWorker] WAHA dispatch failed for ${conv.id}: ${err.message}`);
      }
    }
  }
}

module.exports = SessionTimeoutWorker;
