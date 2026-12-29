// TWENO — INBOUND WHATSAPP & FLOW ROUTER ENGINE
// UNIFIED HANDLER FOR OFFICIAL META CLOUD API & WAHA GATEWAY INBOUND MESSAGES

const db = require('../database/db');
const { genId } = require('../utils/id');
const WhatsAppAdapter = require('./whatsappAdapter');
const MetaWhatsAppService = require('./metaWhatsAppService');
const FlowEngine = require('./flowEngine');
const AutomationEngine = require('./automationEngine');
const AIIntentRouter = require('./aiIntentRouter');

class InboundWhatsAppHandler {
  static async handleWebhook(req, defaultSession = 'default') {
    const now = new Date().toISOString();
    const body = req.body || {};

    // ── 1. NORMALIZE INBOUND PAYLOAD (META GRAPH API vs WAHA) ──
    let provider = 'waha';
    let session = defaultSession;
    let fromPhone = '';
    let senderName = '';
    let textBody = '';
    let buttonId = null;
    let listRowId = null;
    let rawChatId = '';
    let isStatusUpdate = false;
    let statusMessageId = '';
    let ackStatus = '';
    let mediaUrl = null;
    let mediaType = null;
    let mediaMetadata = {};

    // Check if Meta Graph API Webhook structure
    if (body.object === 'whatsapp_business_account' || body.entry) {
      provider = 'meta';
      session = 'meta_cloud_api';
      const entry = body.entry?.[0];
      const change = entry?.changes?.[0];
      const val = change?.value || {};

      // A. Meta Status Update (sent / delivered / read)
      if (val.statuses && val.statuses.length > 0) {
        isStatusUpdate = true;
        statusMessageId = val.statuses[0].id;
        ackStatus = val.statuses[0].status; // 'delivered', 'read', 'sent', 'failed'
      }

      // B. Meta Inbound Customer Message
      if (val.messages && val.messages.length > 0) {
        const msg = val.messages[0];
        fromPhone = String(msg.from || '').replace(/[^0-9]/g, '');
        senderName = val.contacts?.[0]?.profile?.name || fromPhone;
        rawChatId = fromPhone;

        if (msg.type === 'text') {
          textBody = msg.text?.body || '';
        } else if (msg.type === 'image') {
          mediaType = 'image';
          mediaUrl = msg.image?.link || (msg.image?.id ? `/api/v1/media/meta-proxy/${msg.image.id}` : null);
          textBody = msg.image?.caption || '📷 Photo';
          mediaMetadata = { id: msg.image?.id, mime_type: msg.image?.mime_type, sha256: msg.image?.sha256 };
        } else if (msg.type === 'video') {
          mediaType = 'video';
          mediaUrl = msg.video?.link || (msg.video?.id ? `/api/v1/media/meta-proxy/${msg.video.id}` : null);
          textBody = msg.video?.caption || '🎥 Video';
          mediaMetadata = { id: msg.video?.id, mime_type: msg.video?.mime_type };
        } else if (msg.type === 'audio' || msg.type === 'voice') {
          mediaType = 'audio';
          mediaUrl = msg.audio?.link || (msg.audio?.id ? `/api/v1/media/meta-proxy/${msg.audio.id}` : null);
          textBody = '🎵 Voice Note';
          mediaMetadata = { id: msg.audio?.id, mime_type: msg.audio?.mime_type, voice: msg.audio?.voice };
        } else if (msg.type === 'document') {
          mediaType = 'document';
          mediaUrl = msg.document?.link || (msg.document?.id ? `/api/v1/media/meta-proxy/${msg.document.id}` : null);
          textBody = msg.document?.caption || msg.document?.filename || '📄 Document';
          mediaMetadata = { id: msg.document?.id, filename: msg.document?.filename, mime_type: msg.document?.mime_type };
        } else if (msg.type === 'location') {
          mediaType = 'location';
          const loc = msg.location || {};
          mediaUrl = `https://www.google.com/maps?q=${loc.latitude},${loc.longitude}`;
          textBody = `📍 Location: ${loc.name || loc.address || `${loc.latitude}, ${loc.longitude}`}`;
          mediaMetadata = { latitude: loc.latitude, longitude: loc.longitude, name: loc.name, address: loc.address };
        } else if (msg.type === 'interactive') {
          if (msg.interactive?.type === 'button_reply') {
            buttonId = msg.interactive.button_reply.id;
            textBody = msg.interactive.button_reply.title || buttonId;
          } else if (msg.interactive?.type === 'list_reply') {
            listRowId = msg.interactive.list_reply.id;
            textBody = msg.interactive.list_reply.title || listRowId;
          }
        } else if (msg.type === 'button') {
          buttonId = msg.button?.payload || msg.button?.text;
          textBody = msg.button?.text || buttonId;
        }
      }
    } else {
      // WAHA Webhook structure
      const { event, payload } = body;
      session = body.session || defaultSession || process.env.WAHA_SESSION || 'default';

      // A. WAHA Status Update
      if (event === 'message.ack' || event === 'message.status' || event === 'ack') {
        isStatusUpdate = true;
        statusMessageId = payload?.id || payload?.messageId || payload?.key?.id;
        ackStatus = payload?.ack || payload?.status;
      }

      // B. WAHA Inbound Message
      if ((event === 'message' || event === 'message.any' || !event) && payload) {
        rawChatId = payload.from || payload.chatId || payload._data?.key?.remoteJid || '';
        fromPhone = rawChatId.replace(/[^0-9]/g, '');
        buttonId = payload.selectedButtonId || payload.buttonResponse?.selectedButtonId || payload.interactive?.button_reply?.id || null;
        listRowId = payload.selectedRowId || payload.interactive?.list_reply?.id || null;
        textBody = payload.body || payload.caption || '';
        senderName = payload._data?.notifyName || payload.pushname || fromPhone;

        const payloadType = String(payload.type || payload._data?.type || '').toLowerCase();
        if (payload.hasMedia || ['image', 'video', 'audio', 'ptt', 'document', 'sticker'].includes(payloadType)) {
          const rawMediaUrl = payload.mediaUrl || payload.url || payload._data?.url || (payload.body && payload.body.startsWith('data:') ? payload.body : null);
          if (payloadType === 'image' || payloadType === 'sticker') {
            mediaType = 'image';
            mediaUrl = rawMediaUrl;
            if (!textBody || textBody.startsWith('data:')) textBody = payload.caption || '📷 Photo';
          } else if (payloadType === 'video') {
            mediaType = 'video';
            mediaUrl = rawMediaUrl;
            if (!textBody || textBody.startsWith('data:')) textBody = payload.caption || '🎥 Video';
          } else if (payloadType === 'audio' || payloadType === 'ptt') {
            mediaType = 'audio';
            mediaUrl = rawMediaUrl;
            if (!textBody || textBody.startsWith('data:')) textBody = '🎵 Voice Note';
          } else if (payloadType === 'document') {
            mediaType = 'document';
            mediaUrl = rawMediaUrl;
            if (!textBody || textBody.startsWith('data:')) textBody = payload.filename || payload.caption || '📄 Document';
          }
          mediaMetadata = {
            mimetype: payload.mimetype || payload._data?.mimetype,
            filename: payload.filename || payload._data?.filename,
            duration: payload.duration || payload._data?.duration
          };
        }
      }
    }

    // ── 2. HANDLE STATUS ACKS (DELIVERED / READ / FAILED) ──
    if (isStatusUpdate && statusMessageId) {
      let mappedStatus = 'submitted';
      const ackStr = String(ackStatus).toLowerCase();
      if (ackStr === 'delivered' || ackStr === '2' || ackStr === 'delivery_ack') mappedStatus = 'delivered';
      else if (ackStr === 'read' || ackStr === '3' || ackStr === 'read_ack') mappedStatus = 'read';
      else if (ackStr === 'failed' || ackStr === '-1' || ackStr === 'error') mappedStatus = 'failed';
      else if (ackStr === 'sent' || ackStr === '1' || ackStr === 'server_ack') mappedStatus = 'sent';

      const rank = { submitted: 0, sent: 1, delivered: 2, read: 3, failed: 4 };
      const updateDeliveryState = db.transaction(() => {
        const message = db.prepare('SELECT id, status FROM messages WHERE id = ?').get(statusMessageId);
        const job = db.prepare('SELECT id, campaign_id, status FROM campaign_jobs WHERE message_id = ?').get(statusMessageId);
        const currentStatus = String(message?.status || job?.status || 'submitted').toLowerCase();

        // Delivery and read acknowledgements can only move forwards. A late
        // failure callback must not turn a delivered/read message into failed.
        const isAllowed = mappedStatus === 'failed'
          ? !['delivered', 'read', 'failed'].includes(currentStatus)
          : !['failed', 'read'].includes(currentStatus) && rank[mappedStatus] >= (rank[currentStatus] ?? 0);
        if (!isAllowed) return false;

        if (message) db.prepare('UPDATE messages SET status = ? WHERE id = ?').run(mappedStatus, statusMessageId);
        if (job) {
          const deliveredAt = mappedStatus === 'delivered' || mappedStatus === 'read' ? now : null;
          db.prepare(`UPDATE campaign_jobs SET status = ?, delivered_at = COALESCE(?, delivered_at), error_message = CASE WHEN ? = 'failed' THEN 'Provider delivery failed' ELSE error_message END WHERE id = ?`).run(mappedStatus, deliveredAt, mappedStatus, job.id);
          db.prepare(`
            UPDATE campaigns SET
              delivered_count = (SELECT COUNT(*) FROM campaign_jobs WHERE campaign_id = ? AND lower(status) IN ('delivered', 'read')),
              read_count = (SELECT COUNT(*) FROM campaign_jobs WHERE campaign_id = ? AND lower(status) = 'read'),
              failed_count = (SELECT COUNT(*) FROM campaign_jobs WHERE campaign_id = ? AND lower(status) = 'failed'),
              updated_at = ?
            WHERE id = ?
          `).run(job.campaign_id, job.campaign_id, job.campaign_id, now, job.campaign_id);
        }
        return true;
      });

      return { success: true, acknowledged: true, changed: updateDeliveryState() };
    }

    if (!fromPhone) {
      return { success: true, ignored: true, reason: 'No phone number detected in payload' };
    }

    const interactionKey = buttonId || listRowId || textBody;

    // ── 3. RESOLVE CUSTOMER RECORD (UPSERT WITH WHATSAPP PROFILE NAME) ──
    const targetChannel = provider === 'meta' ? 'whatsapp_meta' : 'whatsapp';
    const channelRow = db.prepare('SELECT organization_id FROM channel_settings WHERE channel = ? AND is_enabled = 1 LIMIT 1').get(targetChannel);
    const orgId = channelRow?.organization_id || 'org-primary';

    let cust = db.prepare('SELECT * FROM customers WHERE organization_id = ? AND (phone = ? OR whatsapp_phone = ?)').get(orgId, fromPhone, fromPhone);

    if (!cust) {
      const custId = genId('cust');
      const formattedPhone = fromPhone.startsWith('+') ? fromPhone : `+${fromPhone}`;
      db.prepare(`
        INSERT INTO customers (id, organization_id, name, phone, whatsapp_phone, status, source, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'Lead', 'WhatsApp Inbound', ?, ?)
      `).run(custId, orgId, senderName || formattedPhone, formattedPhone, formattedPhone, now, now);

      cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(custId);
    } else if (senderName && (cust.name === cust.phone || !cust.name || cust.name === 'Unknown')) {
      db.prepare('UPDATE customers SET name = ?, updated_at = ? WHERE id = ?').run(senderName, now, cust.id);
      cust.name = senderName;
    }

    // ── 4. RESOLVE CONVERSATION & SESSION (WITH AUTO-EXPIRATION REFRESH) ──
    const sysSetting = db.prepare('SELECT session_timeout_minutes FROM system_settings WHERE organization_id = ?').get(orgId);
    const timeoutMinutes = sysSetting?.session_timeout_minutes || 5;
    const timeoutAt = new Date(Date.now() + (timeoutMinutes * 60 * 1000)).toISOString();

    let conv = db.prepare(`
      SELECT * FROM conversations 
      WHERE organization_id = ? AND customer_id = ? AND (channel = 'whatsapp' OR channel = 'whatsapp_meta' OR channel = 'whatsapp_waha')
      ORDER BY last_message_at DESC LIMIT 1
    `).get(orgId, cust.id);

    if (!conv) {
      const convId = genId('conv');
      const ticketId = 'TICK-' + Math.floor(1000 + Math.random() * 9000);
      db.prepare(`
        INSERT INTO conversations (id, organization_id, customer_id, channel, subject, status, ticket_id, raw_chat_id, session_status, session_started_at, session_timeout_at, is_ai_enabled, last_message_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'WhatsApp Inbound Inquiry', 'open', ?, ?, 'open', ?, ?, 1, ?, ?, ?)
      `).run(convId, orgId, cust.id, targetChannel, ticketId, rawChatId || null, now, timeoutAt, now, now, now);

      conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId);
    } else {
      const ticketId = conv.ticket_id || ('TICK-' + Math.floor(1000 + Math.random() * 9000));
      db.prepare(`
        UPDATE conversations SET
          ticket_id = ?,
          raw_chat_id = COALESCE(?, raw_chat_id),
          channel = ?,
          session_status = 'open',
          status = CASE WHEN status = 'resolved' THEN 'open' ELSE status END,
          session_timeout_at = ?,
          warned_at = NULL,
          last_message_at = ?,
          updated_at = ?
        WHERE id = ? AND organization_id = ?
      `).run(ticketId, rawChatId || null, targetChannel, timeoutAt, now, now, conv.id, orgId);
      conv.channel = targetChannel;
    }

    // ── 5. PERSIST INBOUND MESSAGE ──
    const msgId = genId('msg');
    db.prepare(`
      INSERT INTO messages (id, organization_id, conversation_id, channel, direction, sender_name, sender_id, recipient_id, content, media_url, media_type, status, metadata, created_at)
      VALUES (?, ?, ?, 'whatsapp', 'inbound', ?, ?, 'crm_session', ?, ?, ?, 'received', ?, ?)
    `).run(msgId, orgId, conv.id, cust.name, fromPhone, textBody || interactionKey || 'Media attachment', mediaUrl || null, mediaType || null, JSON.stringify({ buttonId, listRowId, provider, session, ...mediaMetadata }), now);

    // Stop active drip sequence on customer reply (WATI Parity)
    try {
      const SequenceEngine = require('./sequenceEngine');
      SequenceEngine.handleInboundCustomerMessage({ phone: fromPhone, orgId });
    } catch (e) {}

    // Auto-assign conversation via Smart Keyword Rules, Sticky Agent, or Round-Robin (WATI Parity)
    try {
      const RoutingService = require('./routingService');
      RoutingService.autoAssignConversation({
        convId: conv.id,
        customerId: cust.id,
        orgId,
        messageText: textBody || interactionKey || '',
        channel: 'whatsapp'
      });
    } catch (e) {}

    // Handle 1-Click COD Verification Callbacks (WATI / Shopify Parity)
    if (buttonId && (buttonId.startsWith('cod_confirm_') || buttonId.startsWith('cod_cancel_'))) {
      const isConfirm = buttonId.startsWith('cod_confirm_');
      const targetOrderId = buttonId.replace(isConfirm ? 'cod_confirm_' : 'cod_cancel_', '');
      const orderRecord = db.prepare('SELECT * FROM orders WHERE id = ? AND organization_id = ?').get(targetOrderId, orgId);

      if (orderRecord) {
        const newStatus = isConfirm ? 'Confirmed (COD Verified)' : 'Cancelled by Customer';
        db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?').run(newStatus, now, orderRecord.id);
        const replyText = isConfirm
          ? `✅ Thank you ${cust.name || 'valued customer'}! Your Cash on Delivery order (${orderRecord.order_number}) has been verified and sent to our packing dispatch queue.`
          : `❌ Your order (${orderRecord.order_number}) has been cancelled as requested. If you change your mind, visit ${process.env.PUBLIC_APP_URL || 'https://example.com'} anytime!`;

        await this.dispatchOutbound({ provider, session, phone: fromPhone, rawChatId, text: replyText, orgId, convId: conv.id });
        return { success: true, cod_action: isConfirm ? 'confirmed' : 'cancelled', order_id: orderRecord.id };
      }
    }

    AutomationEngine.trigger('message.received', {
      id: msgId, customer_id: cust.id, phone: fromPhone, name: cust.name,
      content: textBody || interactionKey, channel: 'whatsapp'
    }, orgId).catch(() => {});

    // ── 6. CHECK SLASH COMMANDS & HUMAN ESCALATION (GLOBAL INTERRUPTS) ──
    const cleanLowerText = (textBody || interactionKey || '').trim().toLowerCase();
    
    // Slash commands support in WhatsApp inbound
    if (cleanLowerText.startsWith('/')) {
      const cmdKey = cleanLowerText.split(' ')[0];
      if (cmdKey === '/end' || cmdKey === '/close' || cmdKey === '/resolve') {
        db.prepare("UPDATE conversations SET session_status = 'closed', status = 'resolved', session_timeout_at = NULL, updated_at = ? WHERE id = ?").run(now, conv.id);
        db.prepare("UPDATE flow_runs SET status = 'completed', completed_at = ? WHERE conversation_id = ? AND status = 'active'").run(now, conv.id);
        const endText = 'Your support session has concluded. Thank you for contacting us! If you need anything else, feel free to reply anytime.';
        await this.dispatchOutbound({ provider, session, phone: fromPhone, rawChatId, text: endText, orgId, convId: conv.id });
        return { success: true, command_executed: cmdKey };
      } else if (cmdKey === '/reset' || cmdKey === '/restart' || cmdKey === '/menu') {
        db.prepare("UPDATE flow_runs SET status = 'completed', completed_at = ? WHERE conversation_id = ? AND status = 'active'").run(now, conv.id);
        db.prepare("UPDATE conversations SET session_status = 'open', status = 'open', warned_at = NULL, updated_at = ? WHERE id = ?").run(now, conv.id);
        // Will start welcome flow below
      } else if (cmdKey === '/pause' || cmdKey === '/hold') {
        db.prepare("UPDATE conversations SET is_ai_enabled = 0, needs_human = 1, human_requested_at = ?, updated_at = ? WHERE id = ?").run(now, now, conv.id);
        const pauseText = 'Our AI assistant is paused. A human specialist is reviewing your conversation.';
        await this.dispatchOutbound({ provider, session, phone: fromPhone, rawChatId, text: pauseText, orgId, convId: conv.id });
        return { success: true, command_executed: cmdKey };
      } else if (cmdKey === '/resume' || cmdKey === '/unpause') {
        db.prepare("UPDATE conversations SET is_ai_enabled = 1, needs_human = 0, updated_at = ? WHERE id = ?").run(now, conv.id);
        const resumeText = 'AI Assistant is back online and ready to assist you!';
        await this.dispatchOutbound({ provider, session, phone: fromPhone, rawChatId, text: resumeText, orgId, convId: conv.id });
        return { success: true, command_executed: cmdKey };
      } else if (cmdKey === '/offers' || cmdKey === '/deals') {
        const aiAnswer = await AIIntentRouter.generateAIAnswer({ query: 'offers', customer: cust, orgId });
        await this.dispatchOutbound({
          provider, session, phone: fromPhone, rawChatId, orgId, convId: conv.id,
          text: aiAnswer.text,
          message_type: 'reply_buttons',
          buttons: aiAnswer.buttons
        });
        return { success: true, command_executed: cmdKey };
      }
    }

    const isHumanRequest = buttonId === 'btn_human_agent' ||
      cleanLowerText.includes('transfer to human') ||
      cleanLowerText.includes('talk to agent') ||
      cleanLowerText.includes('human agent') ||
      cleanLowerText === 'human' ||
      cleanLowerText === 'agent' ||
      cleanLowerText === 'representative' ||
      cleanLowerText === 'support agent';

    if (isHumanRequest) {
      db.prepare("UPDATE flow_runs SET human_takeover = 1, status = 'handoff', last_activity_at = ? WHERE customer_id = ? AND status = 'active'").run(now, cust.id);
      db.prepare("UPDATE conversations SET needs_human = 1, human_requested_at = ?, is_ai_enabled = 0, updated_at = ? WHERE id = ?").run(now, now, conv.id);

      await FlowEngine.triggerHumanHandoff({
        customer: cust, conv, orgId,
        reason: `Customer requested human support: "${textBody || interactionKey}"`
      });
      const handoffText = 'Your request has been escalated to our human support team. A representative will join this conversation shortly.';
      await this.dispatchOutbound({ provider, session, phone: fromPhone, rawChatId, text: handoffText, orgId, convId: conv.id });
      return { success: true, handoff: true };
    }

    // ── 7. UNIFIED INTELLIGENCE CONTROLLER (AI AS SINGLE SENDER) ──
    const targetSessionKey = provider === 'meta' ? 'meta_cloud_api' : session;
    let activeRun = db.prepare("SELECT * FROM flow_runs WHERE customer_id = ? AND status = 'active' ORDER BY started_at DESC LIMIT 1").get(cust.id);

    // If customer asks a question, informative query, or wants offers/support:
    // AI is the authoritative single sender — never race or print raw flow blocks!
    const isExplicitButtonChoice = Boolean(buttonId || listRowId);
    const isFreeTextQuery = !isExplicitButtonChoice && AIIntentRouter.isQueryOrOutOfFlowIntent(textBody || interactionKey);

    if (isFreeTextQuery || (!activeRun && !isExplicitButtonChoice)) {
      const aiEvaluation = await AIIntentRouter.evaluateIntent({
        text: textBody || interactionKey,
        customer: cust,
        orgId
      });

      if (aiEvaluation.action === 'human_handoff') {
        await FlowEngine.triggerHumanHandoff({ customer: cust, conv, orgId, reason: aiEvaluation.reason || 'AI detected human request' });
        const handoffText = 'Your request has been escalated to our human support team. A representative will join this conversation shortly.';
        await this.dispatchOutbound({ provider, session, phone: fromPhone, rawChatId, text: handoffText, orgId, convId: conv.id });
        return { success: true, handoff: true };
      }

      if (aiEvaluation.action === 'ai_response' && aiEvaluation.text) {
        await this.dispatchOutbound({
          provider, session, phone: fromPhone, rawChatId, orgId, convId: conv.id,
          text: aiEvaluation.text,
          message_type: aiEvaluation.buttons?.length > 0 ? 'reply_buttons' : 'text',
          buttons: aiEvaluation.buttons || []
        });
        return { success: true, ai_response: true };
      }

      // If AI determined to match a specific flow
      if (aiEvaluation.flow_id && aiEvaluation.version_id) {
        activeRun = null; // start matched flow below
      }
    }

    // ── 8. FLOW EXECUTION (ONLY FOR EXPLICIT CHOICES OR DIRECT INPUT STEPS) ──
    // SCENARIO A: ADVANCE EXISTING ACTIVE FLOW RUN
    if (activeRun && !activeRun.human_takeover) {
      const blocks = db.prepare('SELECT * FROM flow_blocks WHERE version_id = ?').all(activeRun.version_id);
      const connections = db.prepare('SELECT * FROM flow_connections WHERE version_id = ?').all(activeRun.version_id);
      const currentBlock = blocks.find(b => b.block_id === activeRun.current_block_id);

      if (currentBlock) {
        const stepResult = await FlowEngine.processStep({
          block: currentBlock,
          inputKey: interactionKey,
          inputText: textBody,
          variables: JSON.parse(activeRun.variables_json || '{}'),
          customer: cust,
          connections,
          allBlocks: blocks,
          orgId
        });

        if (stepResult.next_block_id) {
          db.prepare(`
            UPDATE flow_runs 
            SET current_block_id = ?, previous_block_id = ?, variables_json = ?, last_activity_at = ?
            WHERE id = ?
          `).run(stepResult.next_block_id, activeRun.current_block_id, JSON.stringify(stepResult.variables), now, activeRun.id);

          db.prepare(`
            INSERT INTO flow_block_events (id, organization_id, flow_id, version_id, block_id, event_type, choice_key, customer_id, created_at)
            VALUES (?, ?, ?, ?, ?, 'choice_selected', ?, ?, ?)
          `).run(genId('evt'), orgId, activeRun.flow_id, activeRun.version_id, activeRun.current_block_id, interactionKey, cust.id, now);

          if (stepResult.is_completed) {
            db.prepare("UPDATE flow_runs SET status = 'completed', completed_at = ? WHERE id = ?").run(now, activeRun.id);
          }
        } else if (!stepResult.is_ai_fallback) {
          db.prepare("UPDATE flow_runs SET status = 'completed', completed_at = ?, last_activity_at = ? WHERE id = ?").run(now, now, activeRun.id);
        }

        if (stepResult.formatted_response) {
          const r = stepResult.formatted_response;
          await this.dispatchOutbound({
            provider, session, phone: fromPhone, rawChatId, orgId, convId: conv.id,
            text: r.text, footer: r.footer || 'Support',
            message_type: r.message_type || (r.buttons?.length > 0 ? 'reply_buttons' : 'text'),
            buttons: r.buttons || [],
            options: r.options || []
          });
        }

        if (stepResult.is_handoff) {
          db.prepare("UPDATE flow_runs SET human_takeover = 1, last_activity_at = ? WHERE id = ?").run(now, activeRun.id);
        }

        return { success: true, flow_advanced: true, next_block_id: stepResult.next_block_id };
      }
    }

    // SCENARIO B: START DEFAULT FLOW IF NO ACTIVE RUN
    if (!activeRun || buttonId === 'btn_main_menu' || cleanLowerText === 'restart' || cleanLowerText === 'menu') {
      let assignment = db.prepare(`
        SELECT * FROM flow_assignments 
        WHERE organization_id = ? AND (session_name = ? OR session_name = 'default') AND is_active = 1 
        ORDER BY CASE WHEN session_name = ? THEN 0 ELSE 1 END LIMIT 1
      `).get(orgId, targetSessionKey, targetSessionKey);

      let targetFlowId = assignment?.flow_id;
      let targetVersionId = assignment?.version_id;

      if (!targetFlowId) {
        const defaultFlow = db.prepare("SELECT * FROM flows WHERE organization_id = ? AND is_default_inbound = 1 AND is_active = 1 LIMIT 1").get(orgId);
        if (defaultFlow && defaultFlow.current_version_id) {
          targetFlowId = defaultFlow.id;
          targetVersionId = defaultFlow.current_version_id;
        }
      }

      if (targetFlowId && targetVersionId) {
        const blocks = db.prepare('SELECT * FROM flow_blocks WHERE version_id = ?').all(targetVersionId);
        if (blocks.length > 0) {
          const startBlock = blocks.find(b => b.block_id === 'start' || b.name?.toLowerCase().includes('welcome')) || blocks[0];
          const runId = genId('run');
          db.prepare(`
            INSERT INTO flow_runs (id, organization_id, customer_id, conversation_id, flow_id, version_id, current_block_id, variables_json, status, started_at, last_activity_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, '{}', 'active', ?, ?)
          `).run(runId, orgId, cust.id, conv.id, targetFlowId, targetVersionId, startBlock.block_id, now, now);

          const startConfig = typeof startBlock.config_json === 'string' ? JSON.parse(startBlock.config_json || '{}') : (startBlock.config_json || {});
          const startText = FlowEngine.interpolateVariables(startConfig.text || startConfig.body || startConfig.message || 'Welcome to our platform! How can we assist you today?', {}, cust);
          const rawBtns = startConfig.buttons || startConfig.options || [];
          const startButtons = rawBtns.slice(0, 3).map((b, idx) => ({
            id: b.id || b.key || `btn_${idx + 1}`,
            text: FlowEngine.interpolateVariables(b.text || b.label || `Option ${idx + 1}`, {}, cust)
          }));

          await this.dispatchOutbound({
            provider, session, phone: fromPhone, rawChatId, orgId, convId: conv.id,
            text: startText, footer: startConfig.footer || 'Support',
            message_type: (startBlock.type === 'reply_buttons' || startBlock.type === 'choice' || startButtons.length > 0) ? 'reply_buttons' : 'text',
            buttons: startButtons
          });

          return { success: true, flow_started: true, block_id: startBlock.block_id };
        }
      }
    }

    return { success: true, processed: true };
  }

  static async dispatchOutbound({ provider = 'waha', session = 'default', phone, rawChatId = '', text, footer = '', message_type = 'text', buttons = [], options = [], orgId = 'org-primary', convId = null }) {
    const cleanPhone = String(phone).replace(/[^0-9]/g, '');
    const targetChatId = rawChatId || (cleanPhone ? `${cleanPhone}@c.us` : '');
    const now = new Date().toISOString();
    const outMsgId = genId('msg');

    try {
      if (provider === 'meta') {
        if (message_type === 'reply_buttons' && buttons.length > 0) {
          await MetaWhatsAppService.sendReplyButtons({ phone: cleanPhone, text, footer, buttons, orgId });
        } else if (message_type === 'list' && options.length > 0) {
          await MetaWhatsAppService.sendListMessage({ phone: cleanPhone, text, options, orgId });
        } else {
          await MetaWhatsAppService.sendTextMessage({ phone: cleanPhone, text, orgId });
        }
      } else {
        // WAHA Provider
        if (message_type === 'reply_buttons' && buttons.length > 0) {
          await WhatsAppAdapter.sendReplyButtons({ session, chatId: targetChatId, body: text, footer, buttons });
        } else if (message_type === 'list' && options.length > 0) {
          await WhatsAppAdapter.sendListMessage({ session, chatId: targetChatId, description: text, options });
        } else {
          await WhatsAppAdapter.sendTextMessage({ session, chatId: targetChatId, text });
        }
      }

      // Record outbound message in DB
      if (convId) {
        db.prepare(`
          INSERT INTO messages (id, organization_id, conversation_id, channel, direction, sender_name, sender_id, recipient_id, content, status, metadata, created_at)
          VALUES (?, ?, ?, 'whatsapp', 'outbound', 'TWENO Assistant', 'crm_system', ?, ?, 'sent', ?, ?)
        `).run(outMsgId, orgId, convId, cleanPhone, text, JSON.stringify({ message_type, buttons, provider }), now);
      }
    } catch(err) {
      console.error(`[InboundHandler] Outbound dispatch failed (${provider}):`, err.message);
    }
  }
}

module.exports = InboundWhatsAppHandler;
