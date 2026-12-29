// TWENO — SECURE AI AGENT & STUDIO QUERY CONTROLLER
// OLLAMA / LOCAL LLM & NVIDIA NIM CLOUD FALLBACK, KNOWLEDGE BASE RAG, SAFE REPORTING ENGINE

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { genId } = require('../utils/id');
const KnowbotService = require('../services/knowbotService');
const { logAudit, checkFeatureEnabled } = require('../middleware/auth');
const { aiLimiter } = require('../utils/rateLimiters');
const { sendSafeError } = require('../utils/logger');

// Apply AI Feature Flag Guard and Rate Limiter
router.use(checkFeatureEnabled('ai'));
router.use(aiLimiter);

// System prompt & conversation memory
const aiMemories = new Map();

// Helper: Call AI (Ollama Local -> Nvidia NIM Cloud Fallback)
async function callLLM(prompt, systemInstruction = '', orgId = 'org-primary') {
  const settings = db.prepare('SELECT ai_model FROM system_settings WHERE organization_id = ?').get(orgId) || {};
  const preferredModel = settings.ai_model || process.env.AI_MODEL || '';

  // 1. Try Local Ollama Instance if running with quick 1s probe
  const ollamaHost = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';
  if (preferredModel && preferredModel.startsWith('ollama/')) {
    try {
      const res = await fetch(`${ollamaHost}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: preferredModel.replace('ollama/', ''),
          prompt: `${systemInstruction ? `[SYSTEM]: ${systemInstruction}\n\n` : ''}${prompt}`,
          stream: false,
          options: { temperature: 0.7, top_p: 0.9 }
        }),
        signal: AbortSignal.timeout(1200)
      });

      if (res.ok) {
        const data = await res.json();
        if (data.response) return { text: data.response.trim(), model: 'Ollama (Local LLM)' };
      }
    } catch (e) {
      // Fallthrough to Nvidia NIM
    }
  }

  // 2. Try Nvidia NIM Cloud API
  const nvidiaKey = process.env.NVIDIA_API_KEY;
  const nvidiaModel = process.env.NVIDIA_MODEL || (preferredModel && !preferredModel.startsWith('ollama/') ? preferredModel : 'meta/llama-3.1-8b-instruct');
  if (nvidiaKey && nvidiaKey !== 'nvapi-placeholder-key' && nvidiaModel) {
    try {
      const res = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${nvidiaKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: nvidiaModel,
          messages: [
            ...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []),
            { role: 'user', content: prompt }
          ],
          temperature: 0.6,
          max_tokens: 1024
        }),
        signal: AbortSignal.timeout(25000)
      });

      if (res.ok) {
        const data = await res.json();
        const text = data.choices?.[0]?.message?.content;
        if (text) return { text: text.trim(), model: 'Nvidia NIM (Cloud Llama-3.1)' };
      } else {
        const errJson = await res.json().catch(() => ({}));
        console.error('[callLLM] NVIDIA NIM API Non-OK:', res.status, errJson);
      }
    } catch (e) {
      console.error('[callLLM] NVIDIA NIM fetch error:', e.message);
    }
  }

  const error = new Error('No configured AI provider is currently available.');
  error.code = nvidiaKey ? 'AI_PROVIDER_UNAVAILABLE' : 'AI_NOT_CONFIGURED';
  error.statusCode = 503;
  throw error;
}

function sendAiUnavailable(res, err) {
  return res.status(err.statusCode || 503).json({
    success: false,
    code: err.code || 'AI_PROVIDER_UNAVAILABLE',
    error: err.message || 'AI is currently unavailable. Configure or restore an AI provider and try again.'
  });
}

function parseSuggestions(text) {
  if (!text || typeof text !== 'string') return [];
  const clean = text.trim();

  // 1. Try JSON Array match: ["...", "..."]
  try {
    const match = clean.match(/\[[\s\S]*\]/);
    if (match) {
      const parsed = JSON.parse(match[0]);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const filtered = parsed.map(item => typeof item === 'string' ? item.trim() : JSON.stringify(item)).filter(Boolean);
        if (filtered.length > 0) return filtered.slice(0, 3);
      }
    }
  } catch (e) {}

  // 2. Try JSON Object with suggestions or reply: {"suggestions": [...]} or {"reply": "..."}
  try {
    const objMatch = clean.match(/\{[\s\S]*\}/);
    if (objMatch) {
      const parsedObj = JSON.parse(objMatch[0]);
      if (Array.isArray(parsedObj.suggestions) && parsedObj.suggestions.length > 0) {
        return parsedObj.suggestions.map(s => String(s).trim()).filter(Boolean).slice(0, 3);
      }
      if (parsedObj.reply || parsedObj.message || parsedObj.suggestedReply || parsedObj.suggested_reply) {
        const single = String(parsedObj.reply || parsedObj.message || parsedObj.suggestedReply || parsedObj.suggested_reply).trim();
        if (single) return [single];
      }
    }
  } catch (e) {}

  // 3. Try numbered list lines (e.g., "1. Option", "2. Option")
  const numberedLines = clean.split('\n')
    .map(line => line.trim())
    .filter(line => /^(?:\d+[\.\)]|\*|\-)\s+/.test(line))
    .map(line => line.replace(/^(?:\d+[\.\)]|\*|\-)\s+/, '').replace(/^["']|["']$/g, '').trim())
    .filter(line => line.length > 0);

  if (numberedLines.length > 0) {
    return numberedLines.slice(0, 3);
  }

  // 4. Clean text fallback (ideal for AI copy polish & single completions)
  const fallbackClean = clean.replace(/^```json\s*|^```\s*|```$/gi, '').replace(/^["']|["']$/g, '').trim();
  return fallbackClean ? [fallbackClean] : [];
}

// 1. AI Suggest Reply / Marketing Copywriter
router.post('/suggest-reply', async (req, res) => {
  const orgId = req.organizationId;
  const { conversation_id, context = '', last_customer_message = '', customer_query = '', mode = 'promotional', channel = 'whatsapp' } = req.body;
  const customerMessage = last_customer_message || customer_query;
  if (!customerMessage || !customerMessage.trim()) {
    return res.status(400).json({ success: false, error: 'A message or prompt is required' });
  }

  const isCopyOptimization = customerMessage.toLowerCase().includes('optimize') ||
    customerMessage.toLowerCase().includes('campaign copy') ||
    customerMessage.toLowerCase().includes('promotional broadcast') ||
    customerMessage.toLowerCase().includes('polish') ||
    customerMessage.toLowerCase().includes('broadcast copy');

  if (isCopyOptimization) {
    const system = `You are a world-class direct-response copywriter for high-converting WhatsApp & SMS business broadcasts.
Transform the user's idea or draft into an engaging, persuasive broadcast message.

STRICT RULES:
1. Output ONLY the ready-to-send marketing message.
2. NEVER include conversational intros/outros (do NOT say "Here is your copy", "Sure!", or "Hope this helps").
3. NEVER write explanations of what you did (do NOT say "Added a headline...").
4. Use WhatsApp formatting naturally (*bold* for offers/discounts, bullet points, relevant emojis).
5. Always include an irresistible hook and a clear Call to Action (CTA).
6. Preserve variable placeholders like {{name}}, {{company}}, {{phone}}, {{city}}, {{order_number}}.`;

    const prompt = `Write a high-converting ${channel.toUpperCase()} broadcast message for the following offer/draft:\n"${customerMessage}"`;

    try {
      const aiRes = await callLLM(prompt, system, orgId);
      let cleanReply = (aiRes.text || '')
        .replace(/^```[a-z]*\s*|```$/gi, '')
        .replace(/^["']|["']$/g, '')
        .replace(/^(?:Here is|Here's).*?:\s*\n*/i, '')
        .trim();

      if (!cleanReply) {
        cleanReply = `🔥 *Special Exclusive Offer for {{name}}!*\n\nWe're excited to bring you the best deals from {{company}} this season!\n\n✨ Top Benefits:\n• Premium Quality Guaranteed\n• Instant Fast Delivery to {{city}}\n• Special VIP Pricing\n\n👉 *Claim Your Offer Now:* Reply to this message or visit our store today!`;
      }

      return res.json({
        success: true,
        suggestions: [cleanReply],
        suggestedReply: cleanReply,
        model: aiRes.model
      });
    } catch (err) {
      if (err.code === 'AI_NOT_CONFIGURED' || err.code === 'AI_PROVIDER_UNAVAILABLE') {
        const fallbackCopy = `🎉 *Special Update for {{name}}!*\n\nGet exclusive festive deals and updates from {{company}}.\n\n✨ *Limited Time Only!* Reply to this message to claim your offer now.`;
        return res.json({
          success: true,
          suggestions: [fallbackCopy],
          suggestedReply: fallbackCopy,
          model: 'Heuristic Copy Engine (Offline Fallback)'
        });
      }
      return sendSafeError(res, err, 'Failed to optimize copy', 500);
    }
  }

  // Standard Support Agent Auto-Replies
  let knowledgeContext = '';
  try {
    const kb = db.prepare('SELECT title, content FROM knowledge_base WHERE organization_id = ? AND is_active = 1 LIMIT 5').all(orgId);
    knowledgeContext = kb.map(k => `[Topic: ${k.title}]\n${k.content}`).join('\n\n');
  } catch (e) {}

  const system = `You are a professional, helpful customer support representative for an enterprise brand.
Use the following Knowledge Base when relevant:
${knowledgeContext}

Generate 3 distinct, concise suggested replies for the agent to send. Return as a JSON array of strings: ["Option 1", "Option 2", "Option 3"]`;

  const prompt = `Customer's latest message:\n"${customerMessage}"\n\nRecent context:\n${context}\n\nPlease generate 3 suitable replies.`;

  try {
    const aiRes = await callLLM(prompt, system, orgId);
    const suggestions = parseSuggestions(aiRes.text);
    const topReply = (suggestions.length > 0 ? suggestions[0] : aiRes.text.trim()) || 'Thank you for reaching out! How can we assist you today?';

    res.json({
      success: true,
      suggestions: suggestions.length > 0 ? suggestions : [topReply],
      suggestedReply: topReply,
      model: aiRes.model
    });
  } catch (err) {
    if (err.code === 'AI_NOT_CONFIGURED' || err.code === 'AI_PROVIDER_UNAVAILABLE') return sendAiUnavailable(res, err);
    sendSafeError(res, err, 'Failed to generate suggested replies', 500);
  }
});

// Dedicated copy polish & contextual copywriting endpoint
router.post('/polish-copy', async (req, res) => {
  const { 
    copy = '', 
    campaign_name = '', 
    audience = '', 
    mode = 'promotional', 
    channel = 'whatsapp',
    instructions = ''
  } = req.body;
  const orgId = req.organizationId || 'org-primary';
  const rawCopy = String(copy || '').trim();
  const rawCampaignName = String(campaign_name || '').trim();

  // Retrieve Business & Product Context
  let orgName = 'Our Brand';
  let orgIndustry = 'Retail & Services';
  try {
    const org = db.prepare('SELECT name, industry, business_email, website FROM organizations WHERE id = ?').get(orgId);
    if (org) {
      if (org.name) orgName = org.name;
      if (org.industry) orgIndustry = org.industry;
    }
  } catch (e) {}

  // Look for relevant products or knowledge base context
  let relevantCatalog = '';
  try {
    const searchTerms = `${rawCampaignName} ${rawCopy}`.toLowerCase();
    const prods = db.prepare('SELECT name, price, description FROM products WHERE organization_id = ? AND is_active = 1 LIMIT 5').all(orgId);
    if (prods && prods.length > 0) {
      const matched = prods.filter(p => searchTerms.includes((p.name || '').toLowerCase()));
      const listToUse = matched.length > 0 ? matched : prods.slice(0, 3);
      relevantCatalog = listToUse.map(p => `• ${p.name} (₹${p.price}): ${p.description || ''}`).join('\n');
    }
  } catch (e) {}

  let modeInstruction = 'high-converting, persuasive promotional style';
  if (mode === 'urgent') modeInstruction = 'high-urgency, flash-sale FOMO style with limited-time call to action and countdown feel';
  else if (mode === 'professional') modeInstruction = 'formal, corporate, trustworthy announcement style';
  else if (mode === 'short') modeInstruction = 'ultra-concise and impactful message strictly under 150 characters for SMS';

  const system = `You are a world-class direct-response copywriter for ${orgName} creating WhatsApp and SMS business broadcast campaigns.
Your goal is to transform the campaign topic, draft notes, or user input into an irresistible, highly-specific, and persuasive ${modeInstruction}.

CRITICAL CONTEXT ADHERENCE:
- You MUST write specifically about the campaign topic, products, and notes provided by the user.
- NEVER generate a random or unrelated topic (e.g. if the campaign is about "AMD GPU offer", write specifically about AMD graphics cards, gaming performance, stock availability, and special pricing).
- If the user provided draft notes or bullet points, refine and expand them into polished direct-response broadcast copy while keeping all original details.

STRICT FORMATTING RULES:
1. Output ONLY the ready-to-send broadcast message.
2. NEVER include conversational intros/outros (do NOT say "Here is your copy", "Sure!", or "Hope this helps").
3. NEVER write explanations of what you did (do NOT say "Added a headline...").
4. Use WhatsApp formatting naturally (*bold* for key offers, prices, discounts, bullet points, relevant emojis).
5. Always include an irresistible hook and a clear Call to Action (CTA) like "Reply to this message", "Click the link", or "Order today".
6. Preserve or naturally include variable placeholders: {{name}}, {{company}}, {{phone}}, {{city}}, {{order_number}}.`;

  const campaignTopic = rawCampaignName || (rawCopy ? rawCopy.slice(0, 50) : 'Exclusive Limited Offer');
  const userContent = rawCopy || rawCampaignName || 'Special exclusive deal for our valued customers';

  const prompt = `CAMPAIGN DETAILS:
• Business / Organization: ${orgName} (${orgIndustry})
• Campaign Title / Goal: ${campaignTopic}
• Target Audience: ${audience || 'All Customers'}
• Delivery Channel: ${channel.toUpperCase()}
• Copy Style: ${modeInstruction}
${relevantCatalog ? `• Relevant Products:\n${relevantCatalog}\n` : ''}
${instructions ? `• Special Instructions: ${instructions}\n` : ''}
USER'S DRAFT / NOTES / TOPIC TO TRANSFORM:
"${userContent}"

Please write the complete, high-converting ${channel.toUpperCase()} broadcast message now:`;

  try {
    const aiRes = await callLLM(prompt, system, orgId);
    let cleanReply = (aiRes.text || '')
      .replace(/^```[a-z]*\s*|```$/gi, '')
      .replace(/^["']|["']$/g, '')
      .replace(/^(?:Here is|Here's).*?:\s*\n*/i, '')
      .trim();

    if (!cleanReply) {
      cleanReply = `🔥 *Exclusive ${campaignTopic} for {{name}}!*\n\nGet the best deals on *${campaignTopic}* from {{company}} today!\n\n✨ Key Highlights:\n• Premium Quality & 100% Genuine\n• Fast Express Delivery to {{city}}\n• Special Limited-Period Discount\n\n👉 *Claim Your Offer Now:* Reply to this message or contact us today!`;
    }

    res.json({
      success: true,
      copy: cleanReply,
      model: aiRes.model
    });
  } catch (err) {
    const fallbackCopy = mode === 'short'
      ? `Special ${campaignTopic} for {{name}}! Get exclusive pricing from {{company}} today. Reply to claim now.`
      : `🔥 *Special ${campaignTopic} for {{name}}!*\n\nEnjoy exclusive deals on *${campaignTopic}* from {{company}} today!\n\n✨ *Limited Time Only!* Reply to this message to claim your offer now.`;
    res.json({
      success: true,
      copy: fallbackCopy,
      model: 'Heuristic Contextual Copy Engine (Offline Fallback)'
    });
  }
});

// Dedicated campaign contract.
router.post('/generate-campaign', async (req, res) => {
  const { prompt, channel = 'whatsapp_meta' } = req.body;
  if (!prompt || !String(prompt).trim()) return res.status(400).json({ success: false, error: 'Campaign prompt is required' });
  const instruction = 'Return JSON only: {"name":"Campaign Name","message":"Compelling high-converting broadcast message","buttons":[{"type":"reply|url|phone","text":"Button Text","value":"value_if_url_or_phone"}]}. Do not include commentary outside the JSON.';
  try {
    const aiRes = await callLLM(String(prompt).trim(), instruction, req.organizationId);
    let campaign = null;
    try {
      const match = aiRes.text.match(/\{[\s\S]*\}/);
      campaign = match && JSON.parse(match[0]);
    } catch (e) {}

    if (!campaign || typeof campaign.name !== 'string' || typeof campaign.message !== 'string') {
      // Fallback: construct clean campaign object from AI response text
      const cleanMessage = aiRes.text.replace(/```json\s*|```/g, '').replace(/^[^{]*\{/, '{').replace(/\}[^}]*$/, '}').trim();
      try {
        campaign = JSON.parse(cleanMessage);
      } catch (e) {
        campaign = {
          name: 'AI Campaign: ' + String(prompt).slice(0, 35).trim(),
          message: aiRes.text.replace(/```json\s*|```/g, '').trim(),
          buttons: []
        };
      }
    }

    res.json({
      success: true,
      data: {
        name: (campaign.name || 'AI Campaign').trim(),
        message: (campaign.message || String(prompt)).trim(),
        buttons: Array.isArray(campaign.buttons) ? campaign.buttons.slice(0, 3) : [],
        channel
      },
      model: aiRes.model
    });
  } catch (err) {
    if (err.code === 'AI_NOT_CONFIGURED' || err.code === 'AI_PROVIDER_UNAVAILABLE') return sendAiUnavailable(res, err);
    sendSafeError(res, err, 'Failed to generate campaign', 500);
  }
});

// Backwards-compatible endpoint for the AI Studio while KnowBot remains the
// single knowledge-query implementation.
router.post('/knowledge/query', async (req, res) => {
  const question = req.body.question || req.body.query;
  if (!question || !String(question).trim()) return res.status(400).json({ success: false, error: 'Query is required' });
  try {
    const result = await KnowbotService.generateAnswer({ query: String(question).trim(), orgId: req.organizationId });
    res.json({ success: true, ...result });
  } catch (err) {
    sendSafeError(res, err, 'Failed to query knowledge base', 500);
  }
});

function getChat(id, orgId) {
  return db.prepare('SELECT * FROM ai_chats WHERE id = ? AND organization_id = ?').get(id, orgId);
}

router.get('/chats', (req, res) => {
  const chats = db.prepare('SELECT * FROM ai_chats WHERE organization_id = ? AND is_archived = 0 ORDER BY is_pinned DESC, updated_at DESC').all(req.organizationId);
  res.json({ success: true, data: chats });
});

router.post('/chats', (req, res) => {
  const now = new Date().toISOString();
  const chat = {
    id: genId('aichat'), organization_id: req.organizationId,
    title: String(req.body.title || 'New Conversation').trim().slice(0, 160) || 'New Conversation',
    model: null, is_pinned: 0, is_archived: 0, created_at: now, updated_at: now
  };
  db.prepare('INSERT INTO ai_chats (id, organization_id, title, model, is_pinned, is_archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(chat.id, chat.organization_id, chat.title, chat.model, chat.is_pinned, chat.is_archived, now, now);
  res.status(201).json({ success: true, data: chat });
});

router.get('/chats/:id', (req, res) => {
  const chat = getChat(req.params.id, req.organizationId);
  if (!chat) return res.status(404).json({ success: false, error: 'Chat not found' });
  const messages = db.prepare('SELECT * FROM ai_chat_messages WHERE chat_id = ? AND organization_id = ? ORDER BY created_at ASC').all(chat.id, req.organizationId);
  res.json({ success: true, data: { ...chat, messages } });
});

router.put('/chats/:id', (req, res) => {
  const chat = getChat(req.params.id, req.organizationId);
  if (!chat) return res.status(404).json({ success: false, error: 'Chat not found' });
  const title = req.body.title === undefined ? chat.title : (String(req.body.title).trim().slice(0, 160) || chat.title);
  const isPinned = req.body.is_pinned === undefined ? chat.is_pinned : (req.body.is_pinned ? 1 : 0);
  const now = new Date().toISOString();
  db.prepare('UPDATE ai_chats SET title = ?, is_pinned = ?, updated_at = ? WHERE id = ? AND organization_id = ?').run(title, isPinned, now, chat.id, req.organizationId);
  res.json({ success: true, data: { ...chat, title, is_pinned: isPinned, updated_at: now } });
});

router.delete('/chats/:id', (req, res) => {
  const chat = getChat(req.params.id, req.organizationId);
  if (!chat) return res.status(404).json({ success: false, error: 'Chat not found' });
  const remove = db.transaction(() => {
    db.prepare('DELETE FROM ai_chat_messages WHERE chat_id = ? AND organization_id = ?').run(chat.id, req.organizationId);
    db.prepare('DELETE FROM ai_chats WHERE id = ? AND organization_id = ?').run(chat.id, req.organizationId);
  });
  remove();
  res.json({ success: true });
});

router.post('/chats/:id/messages', async (req, res) => {
  const orgId = req.organizationId;
  const chat = getChat(req.params.id, orgId);
  const content = String(req.body.content || '').trim();
  if (!chat) return res.status(404).json({ success: false, error: 'Chat not found' });
  if (!content) return res.status(400).json({ success: false, error: 'Message content is required' });

  const now = new Date().toISOString();
  const attachments = Array.isArray(req.body.attachments) ? JSON.stringify(req.body.attachments) : null;
  if (req.body.edit_message_id) {
    const result = db.prepare("UPDATE ai_chat_messages SET content = ?, attachments_json = ?, updated_at = ? WHERE id = ? AND chat_id = ? AND organization_id = ? AND role = 'user'").run(content, attachments, now, req.body.edit_message_id, chat.id, orgId);
    if (!result.changes) return res.status(404).json({ success: false, error: 'User message not found' });
  } else {
    db.prepare('INSERT INTO ai_chat_messages (id, chat_id, organization_id, role, content, attachments_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(genId('aimsg'), chat.id, orgId, 'user', content, attachments, now, now);
  }

  const recent = db.prepare('SELECT role, content FROM ai_chat_messages WHERE chat_id = ? AND organization_id = ? ORDER BY created_at DESC LIMIT 12').all(chat.id, orgId).reverse();
  try {
    const aiRes = await callLLM(recent.map(message => `${message.role}: ${message.content}`).join('\n'), 'You are a helpful CRM copilot. Do not invent customer data, configuration, metrics, URLs, phone numbers, or successful operational states.', orgId);
    const assistantId = genId('aimsg');
    const persistedAt = new Date().toISOString();
    const persist = db.transaction(() => {
      db.prepare('INSERT INTO ai_chat_messages (id, chat_id, organization_id, role, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(assistantId, chat.id, orgId, 'assistant', aiRes.text, persistedAt, persistedAt);
      db.prepare('UPDATE ai_chats SET updated_at = ? WHERE id = ? AND organization_id = ?').run(persistedAt, chat.id, orgId);
    });
    persist();
    res.status(201).json({ success: true, data: { id: assistantId, role: 'assistant', content: aiRes.text, created_at: persistedAt, model: aiRes.model } });
  } catch (err) {
    if (err.code === 'AI_NOT_CONFIGURED' || err.code === 'AI_PROVIDER_UNAVAILABLE') return sendAiUnavailable(res, err);
    sendSafeError(res, err, 'Failed to generate AI response', 500);
  }
});

router.delete('/messages/:id', (req, res) => {
  const result = db.prepare('DELETE FROM ai_chat_messages WHERE id = ? AND organization_id = ?').run(req.params.id, req.organizationId);
  if (!result.changes) return res.status(404).json({ success: false, error: 'Message not found' });
  res.json({ success: true });
});

// 2. AI Summarize Conversation
router.post('/summarize', async (req, res) => {
  const orgId = req.organizationId;
  const { conversation_id, messages = [] } = req.body;

  let transcript = '';
  if (messages.length > 0) {
    transcript = messages.map(m => `${m.sender || m.sender_name || 'User'}: ${m.content || m.text || ''}`).join('\n');
  } else if (conversation_id) {
    const dbMsgs = db.prepare('SELECT sender_name, content FROM messages WHERE conversation_id = ? AND organization_id = ? ORDER BY created_at ASC LIMIT 30').all(conversation_id, orgId);
    transcript = dbMsgs.map(m => `${m.sender_name}: ${m.content}`).join('\n');
  }

  if (!transcript.trim()) {
    return res.status(400).json({ success: false, error: 'No message history provided to summarize' });
  }

  const system = 'You are an executive CRM AI summarizer. Provide a crisp 2-3 sentence summary of the customer conversation, key issue, sentiment, and required next action.';
  const prompt = `Please summarize the following support thread:\n\n${transcript}`;

  try {
    const aiRes = await callLLM(prompt, system, orgId);
    res.json({
      success: true,
      summary: aiRes.text,
      model: aiRes.model
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to generate summary', 500);
  }
});

// 3. Knowledge Base RAG Ingestion & Query
router.get('/knowledge', (req, res) => {
  const orgId = req.organizationId;
  const kb = db.prepare('SELECT * FROM knowledge_base WHERE organization_id = ? ORDER BY created_at DESC').all(orgId);
  res.json({ success: true, data: kb });
});

router.post('/knowledge', (req, res) => {
  const orgId = req.organizationId;
  const { title, content, category = 'General', tags = [] } = req.body;

  if (!title || !content) {
    return res.status(400).json({ success: false, error: 'Title and content are required' });
  }

  const id = 'kb-' + Date.now();
  const now = new Date().toISOString();
  const tagsStr = Array.isArray(tags) ? tags.join(',') : String(tags || '');

  db.prepare(`
    INSERT INTO knowledge_base (id, organization_id, title, category, content, tags, status, version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'Published', 1, ?, ?)
  `).run(id, orgId, title.trim(), category, content.trim(), tagsStr, now, now);

  logAudit(req, 'CREATE', 'KNOWLEDGE_BASE', id, `Added KB document "${title}"`);

  res.status(201).json({ success: true, message: 'Document added to AI Knowledge Base', id });
});

router.delete('/knowledge/:id', (req, res) => {
  const orgId = req.organizationId;
  db.prepare('DELETE FROM knowledge_base WHERE id = ? AND organization_id = ?').run(req.params.id, orgId);
  logAudit(req, 'DELETE', 'KNOWLEDGE_BASE', req.params.id, 'Deleted KB document');
  res.json({ success: true, message: 'Knowledge document removed' });
});

// 4. Safe AI Reporting & Analytics Query Engine (P0 Issue #3: Closes raw SQL vulnerability)
// Replaces unrestricted arbitrary SQL execution with safe, parameterized tenant-scoped reporting
const ALLOWED_REPORT_TABLES = new Set(['customers', 'orders', 'campaigns', 'messages', 'conversations']);
const BLOCKED_TABLES = new Set(['users', 'api_keys', 'api_key_logs', 'system_settings', 'auth_sessions', 'auth_login_otps', 'roles', 'role_permissions', 'permissions', 'audit_logs']);

router.post(['/report-query', '/execute-sql'], (req, res) => {
  const orgId = req.organizationId;
  const { query, table, filter_field, filter_value, limit = 50 } = req.body;

  // 1. Structured Reporting Interface (Preferred)
  if (table && ALLOWED_REPORT_TABLES.has(table.toLowerCase())) {
    const targetTable = table.toLowerCase();
    const safeLimit = Math.min(Math.max(1, parseInt(limit, 10) || 50), 50);

    let sql = `SELECT * FROM ${targetTable} WHERE organization_id = ?`;
    const params = [orgId];

    if (filter_field && filter_value !== undefined) {
      const cleanField = String(filter_field).trim();
      const validCols = new Set(db.prepare(`PRAGMA table_info(${targetTable})`).all().map(c => c.name));
      if (!validCols.has(cleanField)) {
        return res.status(400).json({ success: false, error: `Invalid filter_field '${cleanField}' for table '${targetTable}'.` });
      }
      sql += ` AND ${cleanField} = ?`;
      params.push(filter_value);
    }

    sql += ` ORDER BY created_at DESC LIMIT ?`;
    params.push(safeLimit);

    try {
      const rows = db.prepare(sql).all(...params);
      return res.json({ success: true, data: rows, count: rows.length });
    } catch (err) {
      return sendSafeError(res, err, 'Report query failed', 500);
    }
  }

  // 2. Sanitized Custom Query Engine with Mandatory Parameterized Tenant Isolation
  if (query && typeof query === 'string') {
    const clean = query.trim().replace(/;+\s*$/, '');
    const lower = clean.toLowerCase();

    // Must be single read-only SELECT with no SQL comments or stacked statements
    if (!lower.startsWith('select ')) {
      return res.status(403).json({
        success: false,
        error: 'Security Notice: Only read-only SELECT reporting queries are permitted in the AI query studio.',
        code: 'ONLY_SELECT_ALLOWED'
      });
    }
    if (clean.includes(';') || clean.includes('--') || clean.includes('/*') || clean.includes('*/')) {
      return res.status(403).json({
        success: false,
        error: 'Security Notice: Multi-statement queries and SQL comments are blocked.',
        code: 'UNSAFE_SQL_SYNTAX'
      });
    }

    // Disallow dangerous keywords, joins, subqueries & SQLite pragmas
    const blockedKeywords = ['pragma', 'attach', 'detach', 'sqlite_master', 'sqlite_schema', 'sqlite_temp_master', 'union', 'join', 'exec', 'insert', 'update', 'delete', 'drop', 'alter', 'create', 'grant', 'revoke', 'with'];
    for (const kw of blockedKeywords) {
      const regex = new RegExp(`\\b${kw}\\b`, 'i');
      if (regex.test(lower)) {
        return res.status(403).json({
          success: false,
          error: `Security Notice: Keyword or system command '${kw}' is blocked for security.`,
          code: 'KEYWORD_BLOCKED'
        });
      }
    }

    // Disallow nested SELECT subqueries
    if ((lower.match(/\bselect\b/g) || []).length > 1) {
      return res.status(403).json({
        success: false,
        error: 'Security Notice: Nested subqueries are not permitted.',
        code: 'SUBQUERY_BLOCKED'
      });
    }

    // Disallow sensitive tables
    for (const bt of BLOCKED_TABLES) {
      const regex = new RegExp(`\\b${bt}\\b`, 'i');
      if (regex.test(lower)) {
        return res.status(403).json({
          success: false,
          error: `Security Notice: Table '${bt}' contains internal platform security data and cannot be queried.`,
          code: 'TABLE_BLOCKED'
        });
      }
    }

    // Unconditionally wrap target table in a parameterized tenant-scoped subquery
    try {
      const fromMatch = clean.match(/\bfrom\s+([a-zA-Z0-9_]+)\b/i);
      if (!fromMatch || !fromMatch[1] || !ALLOWED_REPORT_TABLES.has(fromMatch[1].toLowerCase())) {
        return res.status(403).json({
          success: false,
          error: 'Security Notice: Query must target allowed business tables (customers, orders, campaigns, messages, conversations).',
          code: 'INVALID_QUERY_TARGET'
        });
      }

      const mainTable = fromMatch[1].toLowerCase();
      let sandboxedQuery = clean.replace(
        /\bfrom\s+[a-zA-Z0-9_]+\b/i,
        `FROM (SELECT * FROM ${mainTable} WHERE organization_id = ?) AS ${mainTable}`
      );
      const params = [orgId];

      // Enforce LIMIT <= 50
      const limitMatch = sandboxedQuery.match(/\blimit\s+(\d+)\b/i);
      if (limitMatch) {
        const clamped = Math.min(Math.max(1, parseInt(limitMatch[1], 10) || 50), 50);
        sandboxedQuery = sandboxedQuery.replace(/\blimit\s+\d+\b/i, `LIMIT ${clamped}`);
      } else {
        sandboxedQuery += ' LIMIT 50';
      }

      const rows = db.prepare(sandboxedQuery).all(...params);
      return res.json({
        success: true,
        data: rows,
        count: rows.length,
        sandboxed: true
      });
    } catch (err) {
      return sendSafeError(res, err, 'SQL execution failed', 500);
    }
  }

  res.status(400).json({ success: false, error: 'Query or table specification is required' });
});

module.exports = router;
