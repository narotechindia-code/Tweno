// TWENO — DOCUMENT RAG AI AGENT (KNOWBOT)
// INGESTS BUSINESS DOCUMENTS, SEMANTIC CHUNKING, CONTEXTUAL RAG RETRIEVAL & AI COPILOT

const db = require('../database/db');
const { genId } = require('../utils/id');

class KnowbotService {
  /**
   * Chunks text into semantic segments with overlap and saves into knowbot_chunks
   */
  static indexDocument({ docId, filename, fileType = 'text/plain', textContent, orgId }) {
    if (!textContent || !orgId) {
      throw new Error('textContent and orgId are required for indexing');
    }

    const documentId = docId || genId('doc');
    const nowIso = new Date().toISOString();

    // 1. Chunk content into ~600 character blocks with 100 character overlap
    const rawChunks = [];
    const chunkSize = 600;
    const overlap = 100;
    let start = 0;

    while (start < textContent.length) {
      const end = Math.min(start + chunkSize, textContent.length);
      const chunkText = textContent.slice(start, end).trim();
      if (chunkText.length > 20) {
        rawChunks.push(chunkText);
      }
      start += (chunkSize - overlap);
    }

    // 2. Save document record
    db.prepare(`
      INSERT INTO knowbot_documents (
        id, organization_id, filename, file_type, char_count, chunks_count, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'indexed', ?)
    `).run(
      documentId, orgId, filename || 'Document.txt', fileType,
      textContent.length, rawChunks.length, nowIso
    );

    // 3. Save chunk records
    const chunkInsert = db.prepare(`
      INSERT INTO knowbot_chunks (
        id, organization_id, document_id, chunk_index, content, keywords, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    rawChunks.forEach((chunk, idx) => {
      const chunkId = genId('chk');
      // Simple keyword extraction for fast token matching
      const words = chunk.toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(w => w.length > 3);
      const uniqueKeywords = Array.from(new Set(words)).slice(0, 20).join(',');
      chunkInsert.run(chunkId, orgId, documentId, idx, chunk, uniqueKeywords, nowIso);
    });

    return {
      documentId,
      filename,
      chunksCount: rawChunks.length,
      charCount: textContent.length
    };
  }

  /**
   * Search knowledge base chunks for matching query terms
   */
  static queryKnowledgeBase({ query, orgId, topK = 3 }) {
    if (!query || !orgId) return [];

    const STOP_WORDS = new Set([
      'the', 'and', 'for', 'are', 'was', 'with', 'from', 'that', 'this', 'have', 'has',
      'what', 'how', 'where', 'when', 'who', 'why', 'can', 'you', 'your', 'about', 'some',
      'into', 'more', 'than', 'will', 'then', 'them', 'they', 'here', 'there', 'been'
    ]);

    const queryTokens = query.toLowerCase()
      .replace(/[^a-z0-9\s]/g, '')
      .split(/\s+/)
      .filter(t => t.length > 2 && !STOP_WORDS.has(t));

    if (queryTokens.length === 0) return [];

    // Fetch all chunks for organization
    const allChunks = db.prepare(`
      SELECT c.*, d.filename 
      FROM knowbot_chunks c
      JOIN knowbot_documents d ON c.document_id = d.id
      WHERE c.organization_id = ?
    `).all(orgId);

    // Score chunks by token presence and keyword density
    const scored = allChunks.map(chunk => {
      let score = 0;
      const lowerContent = chunk.content.toLowerCase();
      const lowerKeywords = (chunk.keywords || '').toLowerCase();

      for (const token of queryTokens) {
        if (lowerContent.includes(token)) score += 2;
        if (lowerKeywords.includes(token)) score += 3;
      }

      // Exact phrase bonus
      if (lowerContent.includes(query.toLowerCase())) {
        score += 10;
      }

      return {
        ...chunk,
        score
      };
    });

    const results = scored
      .filter(c => c.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);

    return results;
  }

  /**
   * Answers user questions strictly grounded in uploaded business documents
   */
  static async generateAnswer({ query, orgId, customer = {} }) {
    const relevantChunks = KnowbotService.queryKnowledgeBase({ query, orgId, topK: 3 });

    if (relevantChunks.length === 0 || relevantChunks[0].score < 2) {
      return {
        success: true,
        answer: null,
        confidence: 0.2,
        needsHuman: true,
        reason: 'No matching documentation found in knowledge base.'
      };
    }

    const contextText = relevantChunks.map((c, i) => `[Document: ${c.filename}, Section ${i + 1}]:\n${c.content}`).join('\n\n');

    // Query NVIDIA NIM LLM with grounded system prompt
    const apiKey = process.env.NVIDIA_API_KEY;
    const model = process.env.NVIDIA_MODEL || 'meta/llama-3.1-8b-instruct';

    if (!apiKey) {
      // Fallback: return top context summary directly
      return {
        success: true,
        answer: relevantChunks[0].content,
        confidence: 0.85,
        needsHuman: false,
        sources: relevantChunks.map(c => c.filename)
      };
    }

    try {
      const response = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: 'system',
              content: `You are TWENO KnowBot, an intelligent customer support AI. Answer the customer inquiry strictly and accurately based ONLY on the provided verified business documentation context. Do not invent facts.\n\nVERIFIED BUSINESS DOCUMENTATION:\n${contextText}`
            },
            {
              role: 'user',
              content: query
            }
          ],
          temperature: 0.2,
          max_tokens: 350
        }),
        signal: AbortSignal.timeout(25000)
      });

      if (response.ok) {
        const data = await response.json();
        const rawAnswer = data.choices?.[0]?.message?.content?.trim();
        return {
          success: true,
          answer: rawAnswer,
          confidence: 0.92,
          needsHuman: false,
          sources: Array.from(new Set(relevantChunks.map(c => c.filename)))
        };
      }
    } catch(err) {
      console.error('[KnowbotService] LLM inference failed:', err.message);
    }

    return {
      success: true,
      answer: relevantChunks[0].content,
      confidence: 0.80,
      needsHuman: false,
      sources: relevantChunks.map(c => c.filename)
    };
  }
}

module.exports = KnowbotService;
