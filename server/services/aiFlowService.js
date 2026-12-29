// TWENO — AI CONVERSATION FLOW GENERATION ENGINE
// ROBUST MULTI-BRANCH WORKFLOW ARCHITECT WITH STRICT CONNECTION VALIDATION & ZERO EMOJIS

const NVIDIA_API_KEY = process.env.NVIDIA_API_KEY || '';
const NVIDIA_MODEL = process.env.NVIDIA_MODEL || 'meta/llama-3.1-8b-instruct';

class AIFlowService {
  static async generateFlow({ prompt, category = 'General', complexity = 'standard' }) {
    if (!prompt || !prompt.trim()) {
      throw new Error('A descriptive prompt is required for AI flow generation.');
    }

    const cleanPrompt = prompt.trim();
    let generatedData = null;

    // 1. Try LLM Inference via NVIDIA API
    if (NVIDIA_API_KEY) {
      try {
        const stepTarget = complexity === 'advanced' ? '6 to 9' : '4 to 6';
        const systemPrompt = `You are an enterprise conversation flow designer for TWENO CRM.
Design a comprehensive, multi-step, fully interconnected WhatsApp conversational workflow based on user specifications.

CRITICAL GRAPH INTEGRITY RULES:
1. Return a complete flow with ${stepTarget} interconnected blocks.
2. The initial entry block MUST have "block_id": "start".
3. Every block MUST have a unique descriptive "block_id" (e.g., "start", "blk_onboard_name", "blk_service_menu", "blk_order_lookup", "blk_agent_handoff", "blk_confirm").
4. In the "connections" array:
   - "source_block_id" MUST strictly match a "block_id" defined in the "blocks" list.
   - "target_block_id" MUST strictly match a "block_id" defined in the "blocks" list.
   - NEVER use placeholder names like "target_block_id", "target_block_id_1", "example_target". Every connection MUST point to a REAL block.
5. For "reply_buttons" blocks:
   - Maximum 3 buttons per block.
   - Each button must have a unique "id" (e.g., "btn_opt1", "btn_opt2").
   - Connections from this block must set "source_output" equal to that button's "id".
6. For other blocks ("message", "input", "add_tag", "order_data"):
   - Outgoing connection "source_output" MUST be "default".
7. For "condition" blocks:
   - "source_output" MUST be "true" or "false".
8. STRICT USER RULE: Do NOT include ANY emojis in any text, title, button, or message.
9. Output ONLY a pure, raw JSON object with NO markdown formatting, NO backticks, and NO commentary.

JSON Structure:
{
  "name": "Flow Name",
  "description": "Flow Purpose",
  "blocks": [
    {
      "block_id": "start",
      "type": "reply_buttons",
      "name": "Welcome and Service Selection",
      "description": "Greeting and entry choices",
      "config": {
        "text": "Hello, welcome to our service. How may we assist you today?",
        "footer": "Customer Desk",
        "buttons": [
          { "id": "btn_get_started", "text": "Get Started", "action": "flow_step" },
          { "id": "btn_support", "text": "Support", "action": "flow_step" }
        ]
      }
    },
    {
      "block_id": "blk_ask_info",
      "type": "input",
      "name": "Collect User Info",
      "description": "Capture details",
      "config": {
        "text": "Please reply with your name or account number to proceed.",
        "save_to_variable": "user_identity"
      }
    },
    {
      "block_id": "blk_confirm",
      "type": "message",
      "name": "Confirmation",
      "description": "Final response",
      "config": {
        "text": "Thank you for the information. Your request is registered."
      }
    }
  ],
  "connections": [
    { "source_block_id": "start", "source_output": "btn_get_started", "target_block_id": "blk_ask_info" },
    { "source_block_id": "start", "source_output": "btn_support", "target_block_id": "blk_confirm" },
    { "source_block_id": "blk_ask_info", "source_output": "default", "target_block_id": "blk_confirm" }
  ]
}`;

        const response = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${NVIDIA_API_KEY}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model: NVIDIA_MODEL,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: `Design a comprehensive ${complexity} ${category} workflow for: ${cleanPrompt}` }
            ],
            temperature: 0.2,
            max_tokens: 3000
          }),
          signal: AbortSignal.timeout(30000)
        });

        if (response.ok) {
          const jsonRes = await response.json();
          const rawContent = jsonRes.choices?.[0]?.message?.content || '';
          const cleanedJson = rawContent.replace(/```json\s*|```/g, '').trim();
          const parsed = JSON.parse(cleanedJson);
          if (parsed.name && Array.isArray(parsed.blocks) && parsed.blocks.length >= 2) {
            generatedData = parsed;
          }
        }
      } catch (err) {
        console.warn('[AIFlowService] LLM generation fallback triggered:', err.message);
      }
    }

    // 2. Intelligent High-Quality Fallback Templates if LLM offline or malformed
    if (!generatedData) {
      generatedData = this.buildComprehensiveTemplate(cleanPrompt, category, complexity);
    }

    // 3. Post-Process, Validate, Clean Emojis & Auto-Repair Graph Connections
    return this.sanitizeAndRepairGraph(generatedData, cleanPrompt);
  }

  // Deterministic multi-step templates for diverse business prompts
  static buildComprehensiveTemplate(cleanPrompt, category, complexity) {
    const isOrder = /order|track|shipment|delivery|status|item|package/i.test(cleanPrompt);
    const isLeadOrOnboard = /onboard|greet|welcome|lead|sales|register|signup|consult/i.test(cleanPrompt);
    const isRealEstate = /property|estate|rent|buy|plot|flat|villa/i.test(cleanPrompt);

    if (isRealEstate) {
      return {
        name: 'Real Estate Inquiries & Property Matcher',
        description: 'Comprehensive property qualification, budget triage, and agent transfer workflow',
        blocks: [
          {
            block_id: 'start',
            type: 'reply_buttons',
            name: 'Welcome and Property Intent',
            description: 'Greet client and ask for primary interest',
            config: {
              text: 'Welcome to Premier Real Estate. How can we assist with your property search today?',
              footer: 'Property Portal',
              buttons: [
                { id: 'btn_buy', text: 'Buy Property', action: 'flow_step' },
                { id: 'btn_rent', text: 'Rent Property', action: 'flow_step' },
                { id: 'btn_consult', text: 'Talk to Broker', action: 'human_handoff' }
              ]
            }
          },
          {
            block_id: 'blk_ask_location',
            type: 'input',
            name: 'Preferred Location',
            description: 'Capture target neighborhood or city',
            config: {
              text: 'Which locality or city are you looking to explore?',
              save_to_variable: 'target_location'
            }
          },
          {
            block_id: 'blk_ask_budget',
            type: 'reply_buttons',
            name: 'Budget Range Filter',
            description: 'Filter by budget tier',
            config: {
              text: 'Please select your estimated budget range for this property:',
              footer: 'Budget Selection',
              buttons: [
                { id: 'btn_b1', text: 'Under 50 Lakhs', action: 'flow_step' },
                { id: 'btn_b2', text: '50L - 1.5 Cr', action: 'flow_step' },
                { id: 'btn_b3', text: 'Above 1.5 Cr', action: 'flow_step' }
              ]
            }
          },
          {
            block_id: 'blk_tag_buyer',
            type: 'add_tag',
            name: 'Tag Qualified Buyer',
            description: 'Attach CRM tag for sales pipeline',
            config: { tag: 'Qualified-Real-Estate-Lead' }
          },
          {
            block_id: 'blk_confirmation',
            type: 'message',
            name: 'Match Confirmation',
            description: 'Send brochure and confirmation details',
            config: {
              text: 'Thank you for your preferences. Our senior real estate advisor has received your criteria and will send curated property portfolios shortly.'
            }
          },
          {
            block_id: 'blk_agent_handoff',
            type: 'human_handoff',
            name: 'Broker Escalation',
            description: 'Direct live broker connection',
            config: {
              text: 'Transferring you to our dedicated property consultant. Please stay online.'
            }
          }
        ],
        connections: [
          { source_block_id: 'start', source_output: 'btn_buy', target_block_id: 'blk_ask_location' },
          { source_block_id: 'start', source_output: 'btn_rent', target_block_id: 'blk_ask_location' },
          { source_block_id: 'start', source_output: 'btn_consult', target_block_id: 'blk_agent_handoff' },
          { source_block_id: 'blk_ask_location', source_output: 'default', target_block_id: 'blk_ask_budget' },
          { source_block_id: 'blk_ask_budget', source_output: 'btn_b1', target_block_id: 'blk_tag_buyer' },
          { source_block_id: 'blk_ask_budget', source_output: 'btn_b2', target_block_id: 'blk_tag_buyer' },
          { source_block_id: 'blk_ask_budget', source_output: 'btn_b3', target_block_id: 'blk_tag_buyer' },
          { source_block_id: 'blk_tag_buyer', source_output: 'default', target_block_id: 'blk_confirmation' }
        ]
      };
    }

    if (isOrder) {
      return {
        name: 'Order Tracking & Delivery Support Flow',
        description: 'End-to-end customer order lookup, shipment status, and dispute resolution',
        blocks: [
          {
            block_id: 'start',
            type: 'reply_buttons',
            name: 'Welcome and Order Intent',
            description: 'Greet customer and prompt for order assistance',
            config: {
              text: 'Welcome to Order Support. Please select an option below:',
              footer: 'Order Desk',
              buttons: [
                { id: 'btn_track', text: 'Track Order', action: 'flow_step' },
                { id: 'btn_returns', text: 'Return / Replace', action: 'flow_step' },
                { id: 'btn_agent', text: 'Talk to Agent', action: 'human_handoff' }
              ]
            }
          },
          {
            block_id: 'blk_ask_order_id',
            type: 'input',
            name: 'Capture Order ID',
            description: 'Prompt user for reference number',
            config: {
              text: 'Please type your Order Number (e.g. ORD-1001) to look up tracking details.',
              save_to_variable: 'order_number'
            }
          },
          {
            block_id: 'blk_order_lookup',
            type: 'lookup_order',
            name: 'Query Order Database',
            description: 'Fetch order record from CRM database',
            config: {}
          },
          {
            block_id: 'blk_order_found',
            type: 'message',
            name: 'Show Order Tracking',
            description: 'Display tracking details and delivery window',
            config: {
              text: 'Order Status: {{order_status}}\nTracking Code: {{tracking_number}}\nEstimated Delivery: 2-3 Business Days'
            }
          },
          {
            block_id: 'blk_agent_handoff',
            type: 'human_handoff',
            name: 'Support Representative Transfer',
            description: 'Escalate to live human agent',
            config: {
              text: 'Routing you to our fulfillment support team. A representative will join shortly.'
            }
          }
        ],
        connections: [
          { source_block_id: 'start', source_output: 'btn_track', target_block_id: 'blk_ask_order_id' },
          { source_block_id: 'start', source_output: 'btn_returns', target_block_id: 'blk_agent_handoff' },
          { source_block_id: 'start', source_output: 'btn_agent', target_block_id: 'blk_agent_handoff' },
          { source_block_id: 'blk_ask_order_id', source_output: 'default', target_block_id: 'blk_order_lookup' },
          { source_block_id: 'blk_order_lookup', source_output: 'found', target_block_id: 'blk_order_found' },
          { source_block_id: 'blk_order_lookup', source_output: 'not_found', target_block_id: 'blk_agent_handoff' }
        ]
      };
    }

    if (isLeadOrOnboard) {
      return {
        name: 'Customer Onboarding & Profile Setup Flow',
        description: 'Multi-step greeting, user verification, service onboarding, and agent transfer',
        blocks: [
          {
            block_id: 'start',
            type: 'reply_buttons',
            name: 'Welcome and Onboarding Menu',
            description: 'Initial customer greeting point',
            config: {
              text: 'Welcome to our platform. We are delighted to assist you. What would you like to do today?',
              footer: 'Onboarding Portal',
              buttons: [
                { id: 'btn_onboard', text: 'Complete Onboarding', action: 'flow_step' },
                { id: 'btn_services', text: 'Explore Services', action: 'flow_step' },
                { id: 'btn_agent', text: 'Talk to Agent', action: 'human_handoff' }
              ]
            }
          },
          {
            block_id: 'blk_ask_name',
            type: 'input',
            name: 'Capture Customer Name',
            description: 'Collect customer full name',
            config: {
              text: 'To get started, please reply with your full name.',
              save_to_variable: 'customer_full_name'
            }
          },
          {
            block_id: 'blk_ask_requirement',
            type: 'reply_buttons',
            name: 'Select Service Plan',
            description: 'Select requirement tier',
            config: {
              text: 'Thank you {{customer_full_name}}. Which service plan fits your requirements?',
              footer: 'Plan Options',
              buttons: [
                { id: 'btn_starter', text: 'Starter Plan', action: 'flow_step' },
                { id: 'btn_business', text: 'Business Suite', action: 'flow_step' },
                { id: 'btn_custom', text: 'Custom Enterprise', action: 'flow_step' }
              ]
            }
          },
          {
            block_id: 'blk_tag_onboard',
            type: 'add_tag',
            name: 'Tag Onboarded Account',
            description: 'Apply Onboarded tag in CRM',
            config: { tag: 'Onboarded-Client' }
          },
          {
            block_id: 'blk_onboard_complete',
            type: 'message',
            name: 'Onboarding Confirmation',
            description: 'Send onboarding success summary',
            config: {
              text: 'Congratulations {{customer_full_name}}! Your profile has been created. A specialist will reach out to activate your account.'
            }
          },
          {
            block_id: 'blk_services_info',
            type: 'message',
            name: 'Services Directory',
            description: 'Display available catalog and solutions',
            config: {
              text: 'We provide 24/7 automated messaging, CRM customer integration, and omnichannel campaign broadcast tools.'
            }
          },
          {
            block_id: 'blk_agent_handoff',
            type: 'human_handoff',
            name: 'Customer Support Escalation',
            description: 'Route to human representative',
            config: {
              text: 'Connecting you with an onboarding advisor. Please hold while we transfer your session.'
            }
          }
        ],
        connections: [
          { source_block_id: 'start', source_output: 'btn_onboard', target_block_id: 'blk_ask_name' },
          { source_block_id: 'start', source_output: 'btn_services', target_block_id: 'blk_services_info' },
          { source_block_id: 'start', source_output: 'btn_agent', target_block_id: 'blk_agent_handoff' },
          { source_block_id: 'blk_ask_name', source_output: 'default', target_block_id: 'blk_ask_requirement' },
          { source_block_id: 'blk_ask_requirement', source_output: 'btn_starter', target_block_id: 'blk_tag_onboard' },
          { source_block_id: 'blk_ask_requirement', source_output: 'btn_business', target_block_id: 'blk_tag_onboard' },
          { source_block_id: 'blk_ask_requirement', source_output: 'btn_custom', target_block_id: 'blk_tag_onboard' },
          { source_block_id: 'blk_tag_onboard', source_output: 'default', target_block_id: 'blk_onboard_complete' },
          { source_block_id: 'blk_services_info', source_output: 'default', target_block_id: 'blk_ask_name' }
        ]
      };
    }

    // Default Support & Service Triage Template
    return {
      name: cleanPrompt.slice(0, 45) + ' Workflow',
      description: `Automated conversational workflow for: ${cleanPrompt}`,
      blocks: [
        {
          block_id: 'start',
          type: 'reply_buttons',
          name: 'Welcome and Service Portal',
          description: 'Primary customer choice point',
          config: {
            text: 'Welcome! How can our automated customer desk serve you today?',
            footer: 'Help Desk',
            buttons: [
              { id: 'btn_faq', text: 'Help & Knowledge', action: 'flow_step' },
              { id: 'btn_inquiry', text: 'Submit Request', action: 'flow_step' },
              { id: 'btn_agent', text: 'Talk to Agent', action: 'human_handoff' }
            ]
          }
        },
        {
          block_id: 'blk_ask_query',
          type: 'input',
          name: 'Capture Customer Inquiry',
          description: 'Save user request text',
          config: {
            text: 'Please describe your inquiry or requirement in a message.',
            save_to_variable: 'customer_inquiry_text'
          }
        },
        {
          block_id: 'blk_faq_details',
          type: 'message',
          name: 'Knowledge Base Portal',
          description: 'Deliver self-service information',
          config: {
            text: 'You can explore our complete guides and knowledge resources anytime. Reply with your question for immediate answers.'
          }
        },
        {
          block_id: 'blk_confirm_query',
          type: 'message',
          name: 'Ticket Confirmation',
          description: 'Confirm ticket creation',
          config: {
            text: 'Thank you. Your inquiry has been registered. Our team will review and reply shortly.'
          }
        },
        {
          block_id: 'blk_agent_handoff',
          type: 'human_handoff',
          name: 'Support Representative Transfer',
          description: 'Transfer ticket to human agent',
          config: {
            text: 'Connecting you with a support representative. Please hold while we transfer your session.'
          }
        }
      ],
      connections: [
        { source_block_id: 'start', source_output: 'btn_faq', target_block_id: 'blk_faq_details' },
        { source_block_id: 'start', source_output: 'btn_inquiry', target_block_id: 'blk_ask_query' },
        { source_block_id: 'start', source_output: 'btn_agent', target_block_id: 'blk_agent_handoff' },
        { source_block_id: 'blk_ask_query', source_output: 'default', target_block_id: 'blk_confirm_query' },
        { source_block_id: 'blk_faq_details', source_output: 'default', target_block_id: 'blk_ask_query' }
      ]
    };
  }

  // Auto-Repair, Validate, Sanitize, and Layout 2D Node Grid
  static sanitizeAndRepairGraph(data, fallbackPrompt) {
    if (!data || !Array.isArray(data.blocks) || data.blocks.length === 0) {
      data = this.buildComprehensiveTemplate(fallbackPrompt, 'General', 'standard');
    }

    const blocks = data.blocks;
    let connections = Array.isArray(data.connections) ? data.connections : [];

    // 1. Ensure first block has block_id = 'start'
    if (blocks.length > 0 && blocks[0].block_id !== 'start') {
      const oldId = blocks[0].block_id;
      blocks[0].block_id = 'start';
      connections.forEach(c => {
        if (c.source_block_id === oldId) c.source_block_id = 'start';
        if (c.target_block_id === oldId) c.target_block_id = 'start';
      });
    }

    // 2. Build Set of valid Block IDs & map of blocks
    const validBlockIds = new Set();
    blocks.forEach((b, idx) => {
      if (!b.block_id) {
        b.block_id = idx === 0 ? 'start' : `blk_${idx + 1}`;
      }
      validBlockIds.add(b.block_id);
    });

    // 3. Clean emojis and validate internal configs
    const emojiRegex = /[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu;
    blocks.forEach((b, bIdx) => {
      b.name = (b.name || `Step ${bIdx + 1}`).replace(emojiRegex, '').trim();
      b.description = (b.description || '').replace(emojiRegex, '').trim();
      if (!b.config || typeof b.config !== 'object') {
        b.config = {};
      }
      
      if (b.type === 'message' || b.type === 'text') {
        if (!b.config.text && !b.config.body && !b.config.message) {
          b.config.text = `Thank you. How can our automated team assist you further?`;
        } else if (b.config.text) {
          b.config.text = b.config.text.replace(emojiRegex, '').trim();
        }
      } else if (b.type === 'reply_buttons' || b.type === 'choice') {
        if (!b.config.text) b.config.text = 'Please select an option below to continue:';
        else b.config.text = b.config.text.replace(emojiRegex, '').trim();
        
        let buttons = b.config.buttons || b.config.options || [];
        if (!Array.isArray(buttons) || buttons.length === 0) {
          buttons = [
            { id: `btn_${b.block_id}_1`, text: 'Continue', action: 'flow_step' },
            { id: `btn_${b.block_id}_2`, text: 'Talk to Agent', action: 'human_handoff' }
          ];
        }
        b.config.buttons = buttons.slice(0, 3).map((btn, btnIdx) => ({
          id: btn.id || btn.key || `btn_${b.block_id}_${btnIdx + 1}`,
          text: (btn.text || btn.label || `Option ${btnIdx + 1}`).replace(emojiRegex, '').trim(),
          action: btn.action || 'flow_step'
        }));
      } else if (b.type === 'input') {
        if (!b.config.text) b.config.text = 'Please enter your response to proceed:';
        else b.config.text = b.config.text.replace(emojiRegex, '').trim();
        if (!b.config.save_to_variable) b.config.save_to_variable = `var_${b.block_id}`;
      } else if (b.type === 'human_handoff') {
        if (!b.config.text) b.config.text = 'Connecting you with a support representative. Please hold.';
        else b.config.text = b.config.text.replace(emojiRegex, '').trim();
      }

      if (b.config.footer) b.config.footer = b.config.footer.replace(emojiRegex, '').trim();
      b.config_json = JSON.stringify(b.config);
    });

    // 4. Strict connection validation & repair
    const cleanedConnections = [];
    const connectionKeySet = new Set();

    connections.forEach((c) => {
      // Must have valid existing source and target block IDs
      if (!validBlockIds.has(c.source_block_id)) return;
      if (!validBlockIds.has(c.target_block_id)) return;
      if (c.source_block_id === c.target_block_id) return; // Prevent direct self-loops

      // Standardize output name
      const sourceBlock = blocks.find(b => b.block_id === c.source_block_id);
      let outputKey = c.source_output || 'default';

      if (sourceBlock?.type === 'reply_buttons') {
        const matchingBtn = sourceBlock.config?.buttons?.find(btn => btn.id === outputKey);
        if (!matchingBtn && sourceBlock.config?.buttons?.length > 0) {
          // If connection output doesn't match any button ID, assign to first unassigned button
          const usedOutputs = cleanedConnections.filter(cc => cc.source_block_id === c.source_block_id).map(cc => cc.source_output);
          const freeBtn = sourceBlock.config.buttons.find(btn => !usedOutputs.includes(btn.id));
          outputKey = freeBtn ? freeBtn.id : sourceBlock.config.buttons[0].id;
        }
      }

      const key = `${c.source_block_id}:${outputKey}:${c.target_block_id}`;
      if (!connectionKeySet.has(key)) {
        connectionKeySet.add(key);
        cleanedConnections.push({
          source_block_id: c.source_block_id,
          source_output: outputKey,
          target_block_id: c.target_block_id
        });
      }
    });

    // 5. Ensure every button in reply_buttons has at least one valid outgoing connection
    blocks.forEach((b, bIdx) => {
      if (b.type === 'reply_buttons' && Array.isArray(b.config?.buttons)) {
        const nextBlock = blocks[bIdx + 1] || blocks[blocks.length - 1];
        b.config.buttons.forEach(btn => {
          const hasConn = cleanedConnections.some(c => c.source_block_id === b.block_id && c.source_output === btn.id);
          if (!hasConn && nextBlock && nextBlock.block_id !== b.block_id) {
            cleanedConnections.push({
              source_block_id: b.block_id,
              source_output: btn.id,
              target_block_id: nextBlock.block_id
            });
          }
        });
      }
    });

    // 6. Compute 2D visual layout coordinates (Tree & Column Layout)
    const startX = 100;
    const startY = 120;
    const colSpacing = 360;
    const rowSpacing = 240;

    blocks.forEach((block, idx) => {
      if (block.block_id === 'start' || idx === 0) {
        block.position_x = startX;
        block.position_y = startY;
      } else {
        const col = Math.floor((idx + 1) / 2);
        const row = (idx % 2 === 0) ? 0 : 1;
        block.position_x = startX + (col * colSpacing);
        block.position_y = startY + (row * rowSpacing);
      }
    });

    return {
      name: (data.name || 'AI Generated Flow').replace(emojiRegex, '').trim(),
      description: (data.description || 'Conversational Flow').replace(emojiRegex, '').trim(),
      blocks,
      connections: cleanedConnections
    };
  }
}

module.exports = AIFlowService;
