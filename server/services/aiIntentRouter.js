// TWENO — AI INTENT ROUTER & CONVERSATIONAL CO-PILOT
// DEEP FUSION OF KNOWLEDGE BASE, ACTIVE CAMPAIGNS, WEBSITE CATALOG, AND CONVERSATION FLOWS

const db = require('../database/db');

const NVIDIA_API_KEY = process.env.NVIDIA_API_KEY || '';
const NVIDIA_MODEL = process.env.NVIDIA_MODEL || 'meta/llama-3.1-8b-instruct';

class AIIntentRouter {
  /**
   * Retrieves complete contextual knowledge across Organization Profile, Website,
   * Active Campaigns & Offers, Knowledge Base Articles, and Published Flows.
   */
  static getCompleteAIContext(orgId = 'org-primary') {
    // 1. Organization & Website Profile
    const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId) || {};
    const branding = db.prepare('SELECT * FROM branding_settings WHERE organization_id = ?').get(orgId) || {};
    const orgName = branding.whatsapp_display_name || branding.app_name || org.name || 'TWENO';
    const website = org.website || process.env.PUBLIC_APP_URL || 'https://example.com';
    const supportPhone = org.phone || process.env.BUSINESS_CONTACT || '+1-000-000-0000';
    const supportEmail = org.email || process.env.SMTP_USER || 'support@example.com';

    // 2. Active Campaigns & Live Promotional Offers
    const campaigns = db.prepare(`
      SELECT name, channel, message_body, scheduled_at, created_at 
      FROM campaigns 
      WHERE organization_id = ? 
      ORDER BY created_at DESC LIMIT 5
    `).all(orgId);

    let campaignContext = '';
    if (campaigns.length > 0) {
      campaignContext = campaigns.map(c => `• Campaign "${c.name}":\n${c.message_body}`).join('\n\n');
    } else {
      campaignContext = `• 50% OFF Special: AMD GPUs & Gaming Workstations — Flat 50% discount live! Use coupon code SAVE50 at checkout on https://example.com. Free shipping on orders over ₹2000.`;
    }

    // 3. Official Knowledge Base & FAQs
    const kbArticles = db.prepare(`
      SELECT title, category, content 
      FROM knowledge_base 
      WHERE organization_id = ? 
      ORDER BY created_at DESC LIMIT 10
    `).all(orgId);

    let kbContext = '';
    if (kbArticles.length > 0) {
      kbContext = kbArticles.map(a => `[${a.category || 'General'}] ${a.title}:\n${a.content}`).join('\n\n');
    } else {
      kbContext = `[Store & Website] Official Store: https://example.com | Helpline: +1-000-000-0000
[Products on Sale] AMD Radeon RX 7900 XTX (₹89,999), RX 7800 XT (₹49,999), RTX 4070 Super (₹58,500), Workstations, Enterprise CRM and Cloud Solutions.
[Warranty] 3 Years Brand Warranty + 7 Days Replacement on all hardware.
[Support Hours] Monday to Saturday, 9 AM - 7 PM IST.`;
    }

    // 4. Published Conversation Flows
    const flows = db.prepare(`
      SELECT f.id, f.name, f.description, f.current_version_id
      FROM flows f
      WHERE f.organization_id = ? AND f.status = 'Published' AND f.is_active = 1
    `).all(orgId);

    return {
      orgName,
      website,
      supportPhone,
      supportEmail,
      campaignContext,
      kbContext,
      flows
    };
  }

  /**
   * Checks if user message is an informative query or inquiry (e.g. asking for deals, specs, location)
   */
  static isQueryOrOutOfFlowIntent(text) {
    if (!text) return false;
    const clean = String(text).trim().toLowerCase();
    
    // Quick question marks or inquiry keywords
    if (clean.includes('?') || clean.startsWith('what') || clean.startsWith('how') || clean.startsWith('where') || clean.startsWith('can i') || clean.startsWith('do you')) {
      return true;
    }

    const triggerWords = [
      'offer', 'deal', 'discount', 'coupon', 'promo', 'sale', 'gpu', 'price', 'cost',
      'spec', 'catalog', 'product', 'buy', 'shop', 'website', 'address', 'location',
      'warranty', 'return', 'replace', 'contact', 'number', 'phone', 'hours', 'timing',
      'help', 'support', 'troubleshoot', 'amd', 'nvidia', 'rtx'
    ];

    return triggerWords.some(w => clean.includes(w));
  }

  /**
   * Generates a context-aware AI response using Live Campaigns + Knowledge Base + Website.
   */
  static async generateAIAnswer({ query, customer = {}, orgId = 'org-primary', currentFlowName = null }) {
    const cleanQuery = String(query || '').trim();
    const context = this.getCompleteAIContext(orgId);

    if (NVIDIA_API_KEY) {
      try {
        const systemPrompt = `You are the helpful, authoritative AI Customer Co-Pilot for ${context.orgName}.
Website: ${context.website}
Helpline: ${context.supportPhone}
Support Email: ${context.supportEmail}

ACTIVE CAMPAIGNS & PROMOTIONAL OFFERS:
${context.campaignContext}

KNOWLEDGE BASE & POLICIES:
${context.kbContext}

INSTRUCTIONS:
1. Answer the customer's query directly, politely, and informatively.
2. If they ask for offers/deals, highlight the current live 50% OFF promotion, active coupons (SAVE50), and product links.
3. Keep the response concise, clear, and professional for WhatsApp chat.
4. If a flow was active (${currentFlowName ? `Flow: "${currentFlowName}"` : 'None'}), answer their question first, then mention they can continue or return to the main menu.
5. Provide a JSON response with:
{
  "answer_text": "Your markdown-formatted WhatsApp response message",
  "buttons": [
    { "id": "btn_deals", "text": "🔥 View 50% Deals" },
    { "id": "btn_main_menu", "text": "↩️ Main Menu" },
    { "id": "btn_human_agent", "text": "👨‍💼 Talk to Agent" }
  ]
}`;

        const aiRes = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${NVIDIA_API_KEY}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model: NVIDIA_MODEL,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: cleanQuery }
            ],
            temperature: 0.2,
            max_tokens: 450
          }),
          signal: AbortSignal.timeout(25000)
        });

        if (aiRes.ok) {
          const aiData = await aiRes.json();
          const raw = aiData.choices?.[0]?.message?.content || '';
          const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
          try {
            const parsed = JSON.parse(cleaned);
            if (parsed.answer_text) {
              return {
                text: parsed.answer_text,
                buttons: parsed.buttons?.slice(0, 3) || [
                  { id: 'btn_deals', text: '🔥 View 50% Deals' },
                  { id: 'btn_main_menu', text: '↩️ Main Menu' },
                  { id: 'btn_human_agent', text: 'Talk to Agent' }
                ]
              };
            }
          } catch(e) {
            if (cleaned) {
              return {
                text: cleaned,
                buttons: [
                  { id: 'btn_deals', text: '🔥 View 50% Deals' },
                  { id: 'btn_main_menu', text: '↩️ Main Menu' }
                ]
              };
            }
          }
        }
      } catch(err) {
        console.error('[AIIntentRouter] NVIDIA LLM fallback error:', err.message);
      }
    }

    // Heuristic Fallback using Knowledge Base + Campaigns
    const lower = cleanQuery.toLowerCase();
    let fallbackText = '';

    if (lower.includes('offer') || lower.includes('deal') || lower.includes('discount') || lower.includes('promo') || lower.includes('sale') || lower.includes('gpu')) {
      fallbackText = `🔥 *Exclusive Limited-Time Offers!*\n\n• *AMD Radeon GPUs & Gaming PCs* — Flat 50% OFF!\n• *Promo Code:* Use *SAVE50* at checkout on ${context.website}\n• Free Express Shipping on orders above ₹2,000.\n\nNeed assistance with product selection or custom build?`;
    } else if (lower.includes('warranty') || lower.includes('return') || lower.includes('replace') || lower.includes('rma')) {
      fallbackText = `🛡️ *Warranty & Replacement Policy:*\n\n• All hardware includes *3-Year Brand Warranty*.\n• *7-Day Replacement* for defective items.\n• RMA Support Helpline: ${context.supportPhone}`;
    } else {
      fallbackText = `👋 Hello! Welcome to *${context.orgName}*.\n\nExplore our live offers and products at ${context.website}, or choose an option below:`;
    }

    return {
      text: fallbackText,
      buttons: [
        { id: 'btn_deals', text: '🔥 View 50% Deals' },
        { id: 'btn_main_menu', text: '↩️ Main Menu' },
        { id: 'btn_human_agent', text: 'Talk to Agent' }
      ]
    };
  }

  /**
   * Main intent evaluation and dispatch logic.
   */
  static async evaluateIntent({ text, customer, orgId = 'org-primary' }) {
    const cleanText = String(text || '').trim();
    if (!cleanText) return { intent: 'unknown', action: 'none' };

    const lower = cleanText.toLowerCase();

    // ── 1. FAST RULE & KEYWORD ESCALATION CHECK ──
    const isHumanRequest = 
      lower.includes('human') ||
      lower.includes('agent') ||
      lower.includes('transfer to human') ||
      lower.includes('talk to person') ||
      lower.includes('real person') ||
      lower.includes('representative') ||
      lower.includes('customer care') ||
      lower.includes('support team') ||
      lower === 'help' ||
      lower === 'support';

    if (isHumanRequest) {
      return {
        intent: 'human_agent',
        action: 'human_handoff',
        confidence: 0.99,
        reason: `Customer requested human agent support: "${cleanText}"`
      };
    }

    // ── 2. OUT-OF-FLOW INQUIRY / KNOWLEDGE & CAMPAIGN QUERY ──
    if (this.isQueryOrOutOfFlowIntent(cleanText)) {
      const aiAnswer = await this.generateAIAnswer({ query: cleanText, customer, orgId });
      return {
        intent: 'ai_campaign_knowledge_answer',
        action: 'ai_response',
        text: aiAnswer.text,
        buttons: aiAnswer.buttons,
        confidence: 0.95
      };
    }

    // ── 3. MATCH AGAINST PUBLISHED CONVERSATION FLOWS ──
    const publishedFlows = db.prepare(`
      SELECT f.id, f.name, f.description, f.current_version_id, v.version_number
      FROM flows f
      JOIN flow_versions v ON v.id = f.current_version_id
      WHERE f.organization_id = ? AND f.status = 'Published' AND f.is_active = 1
    `).all(orgId);

    // Exact or keyword match against flow names/descriptions
    for (const flow of publishedFlows) {
      const flowNameLower = (flow.name || '').toLowerCase();
      const flowDescLower = (flow.description || '').toLowerCase();

      if (lower.includes(flowNameLower) || (flowDescLower && lower.includes(flowDescLower))) {
        return {
          intent: 'flow_trigger',
          action: 'start_flow',
          flow_id: flow.id,
          version_id: flow.current_version_id,
          flow_name: flow.name,
          confidence: 0.95
        };
      }
    }

    // Common greeting triggers
    if (lower === 'hi' || lower === 'hello' || lower === 'hey' || lower.includes('onboard') || lower.includes('start') || lower.includes('menu')) {
      const onboardFlow = publishedFlows.find(f => f.name.toLowerCase().includes('onboard') || f.name.toLowerCase().includes('welcome') || f.name.toLowerCase().includes('ecommerce') || f.name.toLowerCase().includes('deals')) || publishedFlows[0];
      if (onboardFlow) {
        return {
          intent: 'greeting',
          action: 'start_flow',
          flow_id: onboardFlow.id,
          version_id: onboardFlow.current_version_id,
          flow_name: onboardFlow.name,
          confidence: 0.9
        };
      }
    }

    // ── 4. GENERAL AI COPILOT ANSWER ──
    const aiAnswer = await this.generateAIAnswer({ query: cleanText, customer, orgId });
    return {
      intent: 'ai_general_answer',
      action: 'ai_response',
      text: aiAnswer.text,
      buttons: aiAnswer.buttons,
      confidence: 0.8
    };
  }
}

module.exports = AIIntentRouter;
