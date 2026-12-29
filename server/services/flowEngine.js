// TWENO — ADVANCED CHATBOT FLOW ENGINE
// FULL WATI-PARITY GRAPH VALIDATOR, STATE MACHINE, DELAY SCHEDULER & ADVANCED NODES

const db = require('../database/db');
const { genId } = require('../utils/id');
const WhatsAppAdapter = require('./whatsappAdapter');
const { safeFetch } = require('../utils/safeFetch');

class FlowEngine {
  /**
   * Helper: Extracts nested properties using dot-path and array indexing (e.g. "data.orders[0].id")
   */
  static extractJsonPath(obj, pathStr) {
    if (!obj || !pathStr || typeof pathStr !== 'string') return undefined;
    const cleanPath = pathStr.replace(/^\$\.?/, ''); // remove leading $ or $.
    const parts = cleanPath.split(/\.|\b(?=\[)/g);
    let current = obj;

    for (const part of parts) {
      if (!current) return undefined;
      if (part.startsWith('[') && part.endsWith(']')) {
        const idx = parseInt(part.slice(1, -1), 10);
        current = Array.isArray(current) ? current[idx] : undefined;
      } else {
        const cleanPart = part.replace(/^\[(\d+)\]/, '$1');
        current = current[cleanPart];
      }
    }
    return current;
  }

  /**
   * Validate flow graph for publishing with full WATI node specifications
   */
  static validateGraph(blocks = [], connections = []) {
    const errors = [];
    const warnings = [];

    if (!blocks || blocks.length === 0) {
      errors.push({ code: 'EMPTY_FLOW', message: 'Flow contains no blocks. Add at least a Start / Message block.' });
      return { isValid: false, errors, warnings };
    }

    const hasStart = blocks.some(b => b.block_id === 'start');
    if (!hasStart && blocks.length > 0) {
      warnings.push({ code: 'NO_START_LABEL', message: 'No block has block_id="start". The Welcome block must have block_id set to "start".' });
    }

    const blockMap = new Map();
    blocks.forEach(b => blockMap.set(b.block_id, b));

    // Validate connections
    connections.forEach((c, idx) => {
      if (!blockMap.has(c.source_block_id)) {
        errors.push({ code: 'INVALID_SOURCE', message: `Connection #${idx + 1} has nonexistent source block (${c.source_block_id}).` });
      }
      if (!blockMap.has(c.target_block_id)) {
        errors.push({ code: 'INVALID_TARGET', message: `Connection #${idx + 1} points to nonexistent target block (${c.target_block_id}).` });
      }
    });

    // Check duplicate branch IDs
    const seenOutputs = new Set();
    connections.forEach(c => {
      const key = `${c.source_block_id}_${c.source_output}`;
      if (seenOutputs.has(key) && c.source_output !== 'default') {
        warnings.push({ code: 'DUPLICATE_BRANCH', message: `Duplicate outgoing connection detected for block '${c.source_block_id}' output '${c.source_output}'.` });
      }
      seenOutputs.add(key);
    });

    // Validate block configurations
    blocks.forEach(b => {
      const config = b.config || (typeof b.config_json === 'string' ? JSON.parse(b.config_json || '{}') : (b.config_json || {}));
      
      if (b.type === 'message' || b.type === 'text') {
        if (!config.text && !config.body && !config.message && !config.media_url) {
          errors.push({ block_id: b.block_id, code: 'MISSING_MESSAGE_TEXT', message: `Message block "${b.name}" has no message text.` });
        }
      } else if (b.type === 'reply_buttons' || b.type === 'choice' || b.type === 'button') {
        const buttons = config.buttons || config.options || [];
        if (buttons.length === 0) {
          errors.push({ block_id: b.block_id, code: 'EMPTY_BUTTONS', message: `Reply Buttons block "${b.name}" has no buttons defined.` });
        } else if (buttons.length > 3) {
          errors.push({ block_id: b.block_id, code: 'TOO_MANY_BUTTONS', message: `Reply Buttons block "${b.name}" has ${buttons.length} buttons. WhatsApp Reply Buttons support up to 3 buttons. Please use a List block instead.` });
        } else {
          buttons.forEach((btn, btnIdx) => {
            const btnId = btn.id || btn.key || `btn_${btnIdx + 1}`;
            const hasConn = connections.some(c => c.source_block_id === b.block_id && (c.source_output === btnId || c.source_output === btn.key || c.source_output === btn.id));
            if (!hasConn && btn.action !== 'end' && btn.action !== 'url' && btn.action !== 'phone') {
              warnings.push({ block_id: b.block_id, code: 'UNCONNECTED_BUTTON', message: `Button "${btn.text || btn.label || btnId}" (ID: ${btnId}) in block "${b.name}" has no destination connection.` });
            }
          });
        }
      } else if (b.type === 'list') {
        const sections = config.sections || [];
        if (sections.length === 0 && (!config.options || config.options.length === 0)) {
          errors.push({ block_id: b.block_id, code: 'EMPTY_LIST', message: `List block "${b.name}" has no sections or rows defined.` });
        }
      } else if (b.type === 'poll') {
        const options = config.options || [];
        if (options.length < 2) {
          errors.push({ block_id: b.block_id, code: 'INSUFFICIENT_POLL_OPTIONS', message: `Poll block "${b.name}" requires at least 2 options.` });
        }
      } else if (b.type === 'api_webhook' || b.type === 'api') {
        if (!config.url) {
          errors.push({ block_id: b.block_id, code: 'MISSING_API_URL', message: `API Webhook block "${b.name}" requires a destination URL.` });
        }
      } else if (b.type === 'condition') {
        const hasTrue = connections.some(c => c.source_block_id === b.block_id && c.source_output === 'true');
        const hasFalse = connections.some(c => c.source_block_id === b.block_id && c.source_output === 'false');
        if (!hasTrue || !hasFalse) {
          warnings.push({ block_id: b.block_id, code: 'INCOMPLETE_CONDITION', message: `Condition block "${b.name}" should have both True and False branches connected.` });
        }
      } else if (b.type === 'delay' || b.type === 'timer') {
        if (!config.delay_duration || config.delay_duration <= 0) {
          errors.push({ block_id: b.block_id, code: 'INVALID_DELAY', message: `Delay block "${b.name}" must specify a positive delay duration.` });
        }
      } else if (b.type === 'working_hours' || b.type === 'business_hours') {
        const hasOpen = connections.some(c => c.source_block_id === b.block_id && (c.source_output === 'open' || c.source_output === 'true'));
        const hasClosed = connections.some(c => c.source_block_id === b.block_id && (c.source_output === 'closed' || c.source_output === 'false'));
        if (!hasOpen || !hasClosed) {
          warnings.push({ block_id: b.block_id, code: 'INCOMPLETE_HOURS_BRANCH', message: `Working Hours block "${b.name}" should connect both Open and Closed branches.` });
        }
      }
    });

    return {
      isValid: errors.length === 0,
      errors,
      warnings
    };
  }

  /**
   * Replace dynamic template variables
   */
  static interpolateVariables(template, variables = {}, customer = {}, order = {}) {
    if (!template) return '';
    return String(template).replace(/\{\{([a-zA-Z0-9_.]+)\}\}/g, (match, key) => {
      if (variables[key] !== undefined) return variables[key];
      if (customer[key] !== undefined) return customer[key];
      if (key === 'customer_name' || key === 'name') return customer.name || customer.first_name || 'Valued Customer';
      if (key === 'customer_phone' || key === 'phone') return customer.phone || customer.whatsapp_phone || '';
      if (key === 'customer_email' || key === 'email') return customer.email || '';
      if (key === 'order_id' || key === 'order_number') return order.order_number || order.id || '';
      if (key === 'order_status') return order.status || '';
      if (key === 'total_amount') return order.total_amount ? String(order.total_amount) : '';
      if (key === 'tracking_number') return order.tracking_number || '';
      if (key === 'tracking_url' && order.tracking_number) return `https://track.courier.in/${order.tracking_number}`;

      // Check nested dot-path in variables
      const nested = FlowEngine.extractJsonPath(variables, key);
      if (nested !== undefined) return String(nested);

      return match;
    });
  }

  /**
   * Evaluates if current time falls within configured business schedule
   */
  static isWithinWorkingHours(config = {}) {
    const tz = config.timezone || 'Asia/Kolkata';
    let now;
    try {
      const dateStr = new Date().toLocaleString('en-US', { timeZone: tz });
      now = new Date(dateStr);
    } catch(e) {
      now = new Date();
    }

    // Check holiday dates (YYYY-MM-DD)
    const todayYmd = now.toISOString().slice(0, 10);
    if (Array.isArray(config.holiday_dates) && config.holiday_dates.includes(todayYmd)) {
      return false;
    }

    const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    const currentDay = days[now.getDay()];
    const schedule = config.schedule || {
      mon: ['09:00', '18:00'],
      tue: ['09:00', '18:00'],
      wed: ['09:00', '18:00'],
      thu: ['09:00', '18:00'],
      fri: ['09:00', '18:00'],
      sat: ['09:00', '13:00'],
      sun: null
    };

    const dayHours = schedule[currentDay];
    if (!dayHours || !Array.isArray(dayHours) || dayHours.length < 2) {
      return false; // Closed today
    }

    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const [startH, startM] = (dayHours[0] || '09:00').split(':').map(Number);
    const [endH, endM] = (dayHours[1] || '18:00').split(':').map(Number);

    const startMinutes = startH * 60 + (startM || 0);
    const endMinutes = endH * 60 + (endM || 0);

    return currentMinutes >= startMinutes && currentMinutes <= endMinutes;
  }

  /**
   * Execute all backend action blocks, validation loops, delay schedulers, and step transitions
   */
  static async processStep({ block, inputKey, inputText, variables = {}, customer = {}, order = {}, connections = [], allBlocks = [], orgId = 'org-primary', flowRunId = null, flowId = null, versionId = null, conversationId = null }) {
    const config = typeof block.config_json === 'string' ? JSON.parse(block.config_json || '{}') : (block.config_json || block.config || {});
    const updatedVars = { ...variables };
    let nextBlockId = null;
    let nextOutputKey = 'default';
    let isHandoff = false;
    let isCompleted = false;
    let isDelayed = false;
    let delayResumeAt = null;
    let retryPromptOverride = null;

    let isAiFallback = false;
    let fallbackResponse = null;

    // 1. Execute Specific Block Types & Logic
    if (block.type === 'reply_buttons' || block.type === 'choice' || block.type === 'button') {
      const buttons = config.buttons || config.options || [];
      const cleanInput = String(inputText || inputKey || '').trim().toLowerCase();
      const numIdx = parseInt(cleanInput, 10);
      const matched = buttons.find((b, idx) =>
        b.id === inputKey ||
        b.key === inputKey ||
        (idx + 1 === numIdx) ||
        (cleanInput && (b.key || b.id || '').toLowerCase() === cleanInput) ||
        (cleanInput && (b.text || b.label || '').toLowerCase() === cleanInput) ||
        (cleanInput && (b.text || b.label || '').toLowerCase().includes(cleanInput))
      );

      if (matched) {
        nextOutputKey = matched.id || matched.key || matched.text || matched.label || 'default';
        if (matched.variable_to_set && matched.variable_value) {
          updatedVars[matched.variable_to_set] = matched.variable_value;
        }

        // Subflow link support
        if (matched.action === 'link_flow' && matched.target_flow_id) {
          const targetFlow = db.prepare("SELECT * FROM flows WHERE id = ? AND is_active = 1").get(matched.target_flow_id);
          if (targetFlow && targetFlow.current_version_id) {
            const targetBlocks = db.prepare('SELECT * FROM flow_blocks WHERE version_id = ?').all(targetFlow.current_version_id);
            const targetStart = targetBlocks.find(b => b.block_id === 'start' || b.type === 'message') || targetBlocks[0];
            if (targetStart) {
              return {
                success: true,
                current_block_id: block.block_id,
                linked_flow_id: targetFlow.id,
                linked_version_id: targetFlow.current_version_id,
                next_block_id: targetStart.block_id,
                variables: updatedVars,
                is_handoff: false,
                is_completed: false
              };
            }
          }
        }
      } else if (cleanInput && !inputKey && !matched) {
        isAiFallback = true;
        fallbackResponse = await FlowEngine.handleAIFreeTextFallback({
          inputText: cleanInput,
          orgId,
          customer,
          currentBlock: block
        });
      }
    } else if (block.type === 'list') {
      const rows = config.sections ? config.sections.flatMap(s => s.rows || []) : (config.options || []);
      const matched = rows.find(r =>
        r.id === inputKey ||
        ((r.title || r.text || r.label || '').toLowerCase() === (inputText || '').toLowerCase())
      );
      if (matched) {
        nextOutputKey = matched.id || matched.title || matched.text || matched.label || 'default';
      }
    } else if (block.type === 'input') {
      const cleanInput = (inputText || '').trim();
      const validationType = config.validation_type || 'text';
      const AIIntentRouter = require('./aiIntentRouter');
      const isExplicitQuestion = cleanInput.includes('?') || cleanInput.startsWith('what') || cleanInput.startsWith('how') || cleanInput.startsWith('where');

      if (isExplicitQuestion && AIIntentRouter.isQueryOrOutOfFlowIntent(cleanInput)) {
        isAiFallback = true;
        fallbackResponse = await FlowEngine.handleAIFreeTextFallback({
          inputText,
          orgId,
          customer,
          currentBlock: block
        });
      } else {
        const cleanInput = (inputText || '').trim();
        const validationType = config.validation_type || 'text';
        let isValid = true;

        if (validationType === 'email') {
          isValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanInput);
        } else if (validationType === 'phone') {
          isValid = /^\+?[0-9]{8,15}$/.test(cleanInput.replace(/[\s-]/g, ''));
        } else if (validationType === 'number') {
          isValid = !isNaN(Number(cleanInput)) && cleanInput.length > 0;
        } else if (validationType === 'date') {
          isValid = !isNaN(Date.parse(cleanInput));
        } else if (validationType === 'regex' && config.regex_pattern) {
          try {
            const re = new RegExp(config.regex_pattern);
            isValid = re.test(cleanInput);
          } catch(e) {
            isValid = true;
          }
        }

        const retryKey = `_retry_${block.block_id}`;
        if (!isValid) {
          const currentRetries = (updatedVars[retryKey] || 0) + 1;
          updatedVars[retryKey] = currentRetries;
          const maxRetries = config.max_retries || 3;

          if (currentRetries >= maxRetries) {
            delete updatedVars[retryKey];
            nextOutputKey = 'fallback';
          } else {
            nextOutputKey = 'retry';
            const template = config.retry_message || '⚠️ Invalid format. Please enter a valid {{validation_type}} (Attempt {{attempt}}/{{max}}):';
            retryPromptOverride = template
              .replace(/\{\{validation_type\}\}/g, validationType)
              .replace(/\{\{attempt\}\}/g, currentRetries)
              .replace(/\{\{max\}\}/g, maxRetries);
          }
        } else {
          delete updatedVars[retryKey];
          if (config.save_to_variable && cleanInput) {
            updatedVars[config.save_to_variable] = cleanInput;
          }
          nextOutputKey = 'default';
        }
      }
    } else if (block.type === 'delay' || block.type === 'timer') {
      // 1. Calculate duration
      const duration = Number(config.delay_duration || 1);
      const unit = config.delay_unit || 'minutes';
      let ms = duration * 60 * 1000;
      if (unit === 'seconds') ms = duration * 1000;
      else if (unit === 'hours') ms = duration * 60 * 60 * 1000;
      else if (unit === 'days') ms = duration * 24 * 60 * 60 * 1000;

      const executeAt = new Date(Date.now() + ms).toISOString();
      isDelayed = true;
      delayResumeAt = executeAt;

      // Find the next block after delay
      const nextConn = connections.find(c => c.source_block_id === block.block_id);
      const targetBlockId = nextConn ? nextConn.target_block_id : null;

      if (targetBlockId && flowRunId) {
        const jobId = genId('job');
        db.prepare(`
          INSERT INTO flow_scheduled_jobs (
            id, organization_id, flow_run_id, flow_id, version_id, customer_id, conversation_id, target_block_id, variables_json, execute_at, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
        `).run(
          jobId, orgId, flowRunId, flowId || 'flow-main', versionId || 'v1',
          customer.id || 'cust-anonymous', conversationId || 'conv-main',
          targetBlockId, JSON.stringify(updatedVars), executeAt, new Date().toISOString()
        );
      }
    } else if (block.type === 'working_hours' || block.type === 'business_hours') {
      const isOpen = FlowEngine.isWithinWorkingHours(config);
      nextOutputKey = isOpen ? 'open' : 'closed';
    } else if (block.type === 'set_attribute' || block.type === 'update_customer') {
      const field = config.field || config.attribute_name;
      const val = config.value ? FlowEngine.interpolateVariables(config.value, updatedVars, customer, order) : (inputText || '');
      if (field && val) {
        updatedVars[field] = val;
        if (customer.id) {
          try {
            // Check if column exists in customers table or save into custom_fields_json
            const cols = db.prepare("PRAGMA table_info(customers)").all().map(c => c.name);
            if (cols.includes(field)) {
              db.prepare(`UPDATE customers SET ${field} = ?, updated_at = ? WHERE id = ?`).run(val, new Date().toISOString(), customer.id);
            } else {
              let customFields = {};
              try { customFields = JSON.parse(customer.custom_fields_json || '{}'); } catch(e) {}
              customFields[field] = val;
              db.prepare('UPDATE customers SET custom_fields_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(customFields), new Date().toISOString(), customer.id);
            }
            customer[field] = val;
          } catch(e) {}
        }
      }
    } else if (block.type === 'manage_tags' || block.type === 'add_tag' || block.type === 'remove_tag') {
      const action = block.type === 'remove_tag' ? 'remove' : (config.action || 'add');
      const tagName = config.tag_name || config.tag;
      if (customer.id && tagName) {
        try {
          let tag = db.prepare('SELECT id FROM tags WHERE name = ? AND organization_id = ?').get(tagName, orgId);
          if (action === 'add') {
            if (!tag) {
              const tagId = genId('tag');
              db.prepare('INSERT INTO tags (id, organization_id, name, created_at) VALUES (?, ?, ?, ?)').run(tagId, orgId, tagName, new Date().toISOString());
              tag = { id: tagId };
            }
            db.prepare('INSERT OR IGNORE INTO customer_tags (customer_id, tag_id) VALUES (?, ?)').run(customer.id, tag.id);
          } else if (action === 'remove' && tag) {
            db.prepare('DELETE FROM customer_tags WHERE customer_id = ? AND tag_id = ?').run(customer.id, tag.id);
          }
        } catch(e) {}
      }
    } else if (block.type === 'lookup_order') {
      const orderSearch = inputText || updatedVars.order_number || customer.id;
      let foundOrder = null;
      if (orderSearch) {
        foundOrder = db.prepare('SELECT * FROM orders WHERE (order_number = ? OR customer_id = ?) AND organization_id = ? ORDER BY created_at DESC LIMIT 1').get(orderSearch, customer.id, orgId);
      }
      if (foundOrder) {
        order = foundOrder;
        updatedVars.order_number = foundOrder.order_number;
        updatedVars.order_status = foundOrder.status;
        updatedVars.tracking_number = foundOrder.tracking_number || 'In Transit';
        updatedVars.total_amount = String(foundOrder.total_amount);
        nextOutputKey = 'found';
      } else {
        nextOutputKey = 'not_found';
      }
    } else if (block.type === 'human_handoff') {
      isHandoff = true;
      await FlowEngine.triggerHumanHandoff({
        customer,
        conv: { id: block.conversation_id || conversationId },
        orgId,
        reason: `Customer reached human handoff block: ${block.name}`
      });
    } else if (block.type === 'api_webhook' || block.type === 'api') {
      if (config.url) {
        try {
          const targetUrl = FlowEngine.interpolateVariables(config.url, updatedVars, customer, order);
          const method = (config.method || 'GET').toUpperCase();
          const customHeaders = config.headers || {};
          let bodyPayload = undefined;

          if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
            bodyPayload = config.body ? FlowEngine.interpolateVariables(typeof config.body === 'string' ? config.body : JSON.stringify(config.body), updatedVars, customer, order) : JSON.stringify(updatedVars);
          }

          const response = await safeFetch(targetUrl, {
            method,
            headers: { 'Content-Type': 'application/json', ...customHeaders },
            body: bodyPayload,
            timeoutMs: 6000
          });

          if (response.ok) {
            const data = await response.json();
            if (Array.isArray(config.response_mapping) && config.response_mapping.length > 0) {
              for (const mapping of config.response_mapping) {
                if (mapping.jsonpath && mapping.variable) {
                  const extracted = FlowEngine.extractJsonPath(data, mapping.jsonpath);
                  if (extracted !== undefined) {
                    updatedVars[mapping.variable] = extracted;
                  }
                }
              }
            } else if (typeof data === 'object') {
              Object.assign(updatedVars, data);
            }
            nextOutputKey = 'success';
          } else {
            nextOutputKey = 'error';
          }
        } catch(e) {
          nextOutputKey = 'error';
        }
      }
    } else if (block.type === 'condition') {
      const fieldVal = updatedVars[config.field] || customer[config.field];
      let isMatch = false;
      if (config.operator === 'equals') isMatch = String(fieldVal).toLowerCase() === String(config.value).toLowerCase();
      else if (config.operator === 'contains') isMatch = String(fieldVal || '').toLowerCase().includes(String(config.value || '').toLowerCase());
      else if (config.operator === 'gt') isMatch = parseFloat(fieldVal) > parseFloat(config.value);
      else if (config.operator === 'has_order') isMatch = (customer.total_orders > 0 || !!order.id);
      nextOutputKey = isMatch ? 'true' : 'false';
    } else if (block.type === 'end') {
      isCompleted = true;
    }

    if (isAiFallback && fallbackResponse) {
      return {
        success: true,
        current_block_id: block.block_id,
        is_ai_fallback: true,
        formatted_response: fallbackResponse,
        variables: updatedVars,
        is_handoff: false,
        is_completed: false
      };
    }

    // 2. Find Outgoing Connection
    if (nextOutputKey === 'retry' && retryPromptOverride) {
      return {
        success: true,
        current_block_id: block.block_id,
        selected_output: 'retry',
        formatted_response: {
          block_id: block.block_id,
          block_type: 'input',
          message_type: 'text',
          block_name: block.name,
          text: retryPromptOverride,
          footer: 'Support',
          is_terminal: false
        },
        variables: updatedVars,
        is_handoff: false,
        is_completed: false
      };
    }

    let conn = connections.find(c => c.source_block_id === block.block_id && (c.source_output === nextOutputKey || c.source_output === inputKey));
    if (!conn) {
      conn = connections.find(c => c.source_block_id === block.block_id && (c.source_output === 'default' || !c.source_output));
    }
    if (!conn) {
      conn = connections.find(c => c.source_block_id === block.block_id);
    }
    if (conn) {
      nextBlockId = conn.target_block_id;
    }

    // 3. Format Response Message for Target Block
    let targetBlock = null;
    let formattedResponse = null;

    if (nextBlockId && !isDelayed) {
      targetBlock = allBlocks.find(b => b.block_id === nextBlockId);
      if (targetBlock) {
        const targetConfig = typeof targetBlock.config_json === 'string' ? JSON.parse(targetBlock.config_json || '{}') : (targetBlock.config_json || targetBlock.config || {});
        
        let rawText = targetConfig.text || targetConfig.body || targetConfig.message || targetConfig.prompt || targetConfig.placeholder;
        if (!rawText || !rawText.trim()) {
          if (targetBlock.type === 'input') {
            rawText = 'Please reply with your details below:';
          } else if (targetBlock.type === 'end') {
            rawText = 'Thank you! Your request has been processed successfully.';
          } else {
            rawText = targetBlock.name || 'Next Step';
          }
        }

        let text = FlowEngine.interpolateVariables(rawText, updatedVars, customer, order);
        
        let rawButtons = targetConfig.buttons || targetConfig.options || [];
        let buttons = rawButtons.slice(0, 3).map((btn, idx) => ({
          id: btn.id || btn.key || `btn_${idx + 1}`,
          text: FlowEngine.interpolateVariables(btn.text || btn.label || `Option ${idx + 1}`, updatedVars, customer, order),
          action: btn.action || 'flow_step',
          url: btn.url ? FlowEngine.interpolateVariables(btn.url, updatedVars, customer, order) : null,
          phone: btn.phone || null,
          target_flow_id: btn.target_flow_id || null
        }));

        formattedResponse = {
          block_id: targetBlock.block_id,
          block_type: targetBlock.type,
          message_type: (targetBlock.type === 'reply_buttons' || targetBlock.type === 'choice' || targetBlock.type === 'button') ? 'reply_buttons' : (targetBlock.type === 'list' ? 'list' : (targetBlock.type === 'poll' ? 'poll' : 'text')),
          block_name: targetBlock.name,
          text: text,
          footer: targetConfig.footer || 'Support',
          media_url: targetConfig.media_url || null,
          buttons: buttons,
          options: buttons,
          is_terminal: targetBlock.type === 'end' || (buttons.length === 0 && !connections.some(c => c.source_block_id === targetBlock.block_id))
        };
      }
    }

    return {
      success: true,
      current_block_id: block.block_id,
      selected_output: nextOutputKey,
      nextOutputKey: nextOutputKey,
      next_block_id: nextBlockId,
      next_block: targetBlock,
      formatted_response: formattedResponse,
      variables: updatedVars,
      is_handoff: isHandoff,
      is_delayed: isDelayed,
      delay_resume_at: delayResumeAt,
      is_completed: isCompleted
    };
  }

  /**
   * AI Free-Text Fallback when user types questions during flow
   */
  static async handleAIFreeTextFallback({ inputText, orgId, customer = {}, currentBlock = null }) {
    const AIIntentRouter = require('./aiIntentRouter');
    const aiAnswer = await AIIntentRouter.generateAIAnswer({
      query: inputText,
      customer,
      orgId,
      currentFlowName: currentBlock?.name
    });

    return {
      block_id: currentBlock?.block_id || 'ai_fallback',
      block_type: 'reply_buttons',
      message_type: 'reply_buttons',
      block_name: 'AI Co-Pilot Answer',
      text: aiAnswer.text,
      footer: 'TWENO AI Co-Pilot',
      buttons: aiAnswer.buttons || [
        { id: 'btn_deals', text: '🔥 View 50% Deals' },
        { id: 'btn_main_menu', text: '↩️ Main Menu' }
      ]
    };
  }

  /**
   * Trigger Human Handoff and notify up to 5 assigned team numbers via WAHA Gateway
   */
  static async triggerHumanHandoff({ customer, conv, orgId = 'org-primary', reason = 'Customer requested human agent' }) {
    const nowIso = new Date().toISOString();
    const WhatsAppAdapter = require('./whatsappAdapter');

    try {
      if (conv?.id) {
        db.prepare(`
          UPDATE conversations 
          SET needs_human = 1, human_requested_at = ?, status = 'open', updated_at = ?
          WHERE id = ?
        `).run(nowIso, nowIso, conv.id);
      } else if (customer?.id) {
        db.prepare(`
          UPDATE conversations 
          SET needs_human = 1, human_requested_at = ?, status = 'open', updated_at = ?
          WHERE customer_id = ? AND organization_id = ?
        `).run(nowIso, nowIso, customer.id, orgId);
      }

      const taskId = genId('tsk');
      db.prepare(`
        INSERT INTO tasks (id, organization_id, title, description, customer_id, priority, status, created_at)
        VALUES (?, ?, ?, ?, ?, 'High', 'Pending', ?)
      `).run(
        taskId, orgId,
        `Human Agent Required: ${customer.name || customer.phone || 'Customer'}`,
        reason,
        customer.id || null,
        nowIso
      );

      const sysSetting = db.prepare('SELECT notification_phones_json, business_name FROM system_settings WHERE organization_id = ?').get(orgId);
      let phoneList = [];
      try {
        phoneList = JSON.parse(sysSetting?.notification_phones_json || '[]');
      } catch(e) {}

      if (!Array.isArray(phoneList) || phoneList.length === 0) {
        const fallbackContact = process.env.BUSINESS_CONTACT || '+1-000-000-0000';
        phoneList = [fallbackContact];
      }

      const targetNumbers = phoneList.slice(0, 5);
      const ticketId = conv?.ticket_id || `#TICK-${Date.now().toString().slice(-4)}`;
      const alertText = `[TWENO ALERT] Human Agent Attention Needed\n\n` +
        `Ticket ID: ${ticketId}\n` +
        `Customer: ${customer.name || 'Valued Client'} (${customer.phone || customer.whatsapp_phone || 'N/A'})\n` +
        `Channel: WhatsApp\n` +
        `Reason: ${reason}\n` +
        `Unified Inbox: ${process.env.PUBLIC_APP_URL || 'http://localhost:4000'}/conversations`;

      console.log(`[FlowEngine:HumanHandoff] Dispatching alerts to ${targetNumbers.length} team numbers...`);

      for (const rawPhone of targetNumbers) {
        const cleanPhone = String(rawPhone).replace(/[^0-9]/g, '');
        if (cleanPhone.length >= 10) {
          try {
            await WhatsAppAdapter.sendTextMessage({
              session: process.env.WAHA_SESSION || 'default',
              chatId: `${cleanPhone}@c.us`,
              to: cleanPhone,
              text: alertText
            });
          } catch(err) {
            console.error(`[FlowEngine:HumanHandoff] Failed to send alert to +${cleanPhone}:`, err.message);
          }
        }
      }
    } catch (e) {
      console.error('[FlowEngine:HumanHandoff] Error:', e.message);
    }
  }
}

module.exports = FlowEngine;
