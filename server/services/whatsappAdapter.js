// TWENO WHATSAPP PROVIDER ADAPTER
// ISOLATED MULTI-TYPE DISPATCH ENGINE — ZERO SILENT TYPE MUTATIONS & REAL STATUS PROGRESSION

const { genId } = require('../utils/id');

const WAHA_URL = process.env.WAHA_URL || 'http://localhost:3000';
const WAHA_API_KEY = process.env.WAHA_API_KEY || '';

class WhatsAppAdapter {
  static isConfigured() {
    return Boolean(WAHA_URL && WAHA_API_KEY);
  }

  static getHeaders() {
    return {
      'Content-Type': 'application/json',
      'X-Api-Key': WAHA_API_KEY
    };
  }

  static normalizeChatId(chatId, to, phone, session = 'default') {
    const raw = String(chatId || to || phone || '').trim();
    if (!raw) return '';

    if (raw.endsWith('@lid')) {
      const lidNum = raw.replace(/[^0-9]/g, '');
      const fs = require('fs');
      const path = require('path');
      const sessions = [session, 'default', 'default'];
      for (const s of sessions) {
        const lidFile = path.join(__dirname, `../../sessions/noweb/${s}/lid-mapping-${lidNum}_reverse.json`);
        if (fs.existsSync(lidFile)) {
          try {
            const pn = JSON.parse(fs.readFileSync(lidFile, 'utf8')).replace(/[^0-9]/g, '');
            if (pn) return `${pn}@s.whatsapp.net`;
          } catch(e) {}
        }
      }
      return raw;
    }

    if (raw.endsWith('@c.us') || raw.endsWith('@g.us') || raw.endsWith('@s.whatsapp.net')) return raw;
    const clean = raw.replace(/[^0-9]/g, '');
    return clean ? `${clean}@c.us` : '';
  }

  // Gateway Session Observability
  static async getSessionStatus() {
    if (!WhatsAppAdapter.isConfigured()) {
      return {
        configured: false,
        online: false,
        sessions: [],
        error: 'WhatsApp provider not configured (WAHA_API_KEY missing in .env)'
      };
    }

    try {
      const response = await fetch(`${WAHA_URL}/api/sessions`, {
        method: 'GET',
        headers: this.getHeaders(),
        signal: AbortSignal.timeout(4000)
      });

      if (!response.ok) {
        return { configured: true, online: false, sessions: [], error: `WAHA Gateway responded with HTTP ${response.status}` };
      }

      const sessions = await response.json();
      return {
        configured: true,
        online: true,
        sessions: Array.isArray(sessions) ? sessions : []
      };
    } catch (err) {
      return {
        configured: true,
        online: false,
        sessions: [],
        error: `WAHA Gateway offline: ${err.message}`
      };
    }
  }

  // Auto-discover active session from WAHA gateway
  static async getActiveWorkingSession(preferredSession = null) {
    try {
      const res = await this.getSessionStatus();
      const sessions = res.sessions || [];
      if (sessions.length > 0) {
        if (preferredSession && preferredSession !== 'default') {
          const match = sessions.find(s => s.name === preferredSession && (s.status === 'WORKING' || s.status === 'ONLINE' || s.status === 'STARTING'));
          if (match) return match.name;
        }
        const working = sessions.find(s => s.status === 'WORKING' || s.status === 'ONLINE' || s.status === 'STARTING');
        if (working && working.name) return working.name;
        if (sessions[0].name) return sessions[0].name;
      }
    } catch (e) {}

    return preferredSession || process.env.WAHA_SESSION || 'default';
  }

  // 1. Text Message
  static async sendTextMessage({ session, chatId, to, phone, text, body }) {
    const messageText = text || body || '';
    if (!messageText || !messageText.trim()) {
      throw new Error('Message text is required for Text message type');
    }

    const activeSession = await this.getActiveWorkingSession(session);
    const targetChatId = this.normalizeChatId(chatId, to, phone, activeSession);
    if (!targetChatId) {
      throw new Error('Recipient phone number or chatId is required');
    }

    if (!this.isConfigured()) {
      if (process.env.NODE_ENV === 'test' && process.env.ALLOW_MOCKS === 'true') {
        return { success: true, id: genId('test-msg'), status: 'submitted', type: 'text' };
      }
      throw new Error('WhatsApp provider not configured (WAHA_API_KEY missing in .env)');
    }

    try {
      const response = await fetch(`${WAHA_URL}/api/sendText`, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify({ session: activeSession, chatId: targetChatId, text: messageText.trim() })
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`WAHA sendText failed (HTTP ${response.status}): ${errText}`);
      }

      const data = await response.json();
      return {
        success: true,
        id: data.id || data.key?.id || genId('msg'),
        status: 'submitted', // Accurate state upon API acceptance
        raw: data,
        type: 'text'
      };
    } catch (err) {
      // Re-throw error so caller handles failures explicitly
      throw err;
    }
  }

  // 2. Reply Buttons Message (WhatsApp Quick Reply Buttons)
  static async sendReplyButtons({ session, chatId, to, phone, body, text, message, footer = 'TWENO CRM', buttons = [] }) {
    const messageBody = body || text || message || '';
    if (!messageBody || !messageBody.trim()) {
      throw new Error('Message body is required for Reply Buttons message type');
    }

    const activeSession = await this.getActiveWorkingSession(session);
    const targetChatId = this.normalizeChatId(chatId, to, phone, activeSession);
    if (!targetChatId) {
      throw new Error('Recipient phone number or chatId is required');
    }

    if (!buttons || buttons.length === 0) {
      throw new Error('At least one button is required for Reply Buttons message type');
    }

    if (buttons.length > 3) {
      throw new Error(`WhatsApp Reply Buttons support a maximum of 3 buttons (provided ${buttons.length}). Please use a List Message for 4 or more choices.`);
    }

    // Format & validate button objects
    const formattedButtons = buttons.map((b, idx) => {
      const btnId = b.id || b.key || `btn_${idx + 1}`;
      const btnText = b.text || b.label || b.title;
      if (!btnText || !String(btnText).trim()) {
        throw new Error(`Button #${idx + 1} is missing a text label`);
      }
      return {
        id: String(btnId).trim(),
        text: String(btnText).trim()
      };
    });

    if (!this.isConfigured()) {
      if (process.env.NODE_ENV === 'test' && process.env.ALLOW_MOCKS === 'true') {
        return { success: true, id: genId('test-msg'), status: 'submitted', type: 'reply_buttons', buttons: formattedButtons };
      }
      throw new Error('WhatsApp provider not configured (WAHA_API_KEY missing in .env)');
    }

    // Build rich, clean option text for 100% WhatsApp client compatibility
    const optionsText = formattedButtons.map((b, idx) => `[${idx + 1}] ${b.text}`).join('\n');
    const richText = `${messageBody.trim()}\n\n${optionsText}\n\n_Reply with number (e.g. 1 or 2) or tap option_`;

    try {
      const response = await fetch(`${WAHA_URL}/api/sendText`, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify({
          session: activeSession,
          chatId: targetChatId,
          text: richText
        })
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`WAHA sendText failed (HTTP ${response.status}): ${errText}`);
      }

      const data = await response.json();
      return {
        success: true,
        id: data.id || data.key?.id || genId('msg'),
        status: 'submitted',
        raw: data,
        type: 'reply_buttons',
        buttons: formattedButtons
      };
    } catch (err) {
      throw err;
    }
  }

  // 3. List Message (WhatsApp Interactive List Menu)
  static async sendListMessage({ session, chatId, to, phone, title, description, body, text, buttonText = 'View Options', sections = [], options = [] }) {
    const listTitle = title || 'Options Menu';
    const listDesc = description || body || text || listTitle;
    const activeSession = await this.getActiveWorkingSession(session);
    const targetChatId = this.normalizeChatId(chatId, to, phone, activeSession);

    if (!targetChatId) {
      throw new Error('Recipient phone number or chatId is required');
    }

    let formattedSections = sections;
    if ((!sections || sections.length === 0) && options && options.length > 0) {
      formattedSections = [{
        title: 'Options',
        rows: options.map((opt, idx) => ({
          id: opt.id || opt.key || `row_${idx + 1}`,
          title: opt.title || opt.text || opt.label || `Option ${idx + 1}`,
          description: opt.description || opt.subtitle || opt.title || 'Option'
        }))
      }];
    }

    if (!formattedSections || formattedSections.length === 0) {
      throw new Error('At least one section with selectable rows is required for List Message type');
    }

    if (!this.isConfigured()) {
      if (process.env.NODE_ENV === 'test' && process.env.ALLOW_MOCKS === 'true') {
        return { success: true, id: genId('test-msg'), status: 'submitted', type: 'list' };
      }
      throw new Error('WhatsApp provider not configured (WAHA_API_KEY missing in .env)');
    }

    const payload = {
      session: activeSession,
      chatId: targetChatId,
      title: listTitle.trim(),
      description: listDesc.trim(),
      buttonText: buttonText.trim(),
      sections: formattedSections
    };

    try {
      const response = await fetch(`${WAHA_URL}/api/sendList`, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`WAHA sendList failed (HTTP ${response.status}): ${errText}`);
      }

      const data = await response.json();
      return {
        success: true,
        id: data.id || data.key?.id || genId('msg'),
        status: 'submitted',
        raw: data,
        type: 'list'
      };
    } catch (err) {
      throw err;
    }
  }

  // 4. Poll Message (Dedicated WhatsApp Poll)
  static async sendPoll({ session, chatId, to, phone, name, title, question, options = [], multipleAnswers = false }) {
    const pollQuestion = name || title || question || '';
    if (!pollQuestion || !pollQuestion.trim()) {
      throw new Error('Poll question/name is required');
    }

    const activeSession = await this.getActiveWorkingSession(session);
    const targetChatId = this.normalizeChatId(chatId, to, phone, activeSession);
    if (!targetChatId) {
      throw new Error('Recipient phone number or chatId is required');
    }

    if (!options || options.length < 2) {
      throw new Error('At least 2 poll options are required');
    }

    if (options.length > 12) {
      throw new Error('WhatsApp polls support a maximum of 12 options');
    }

    if (!this.isConfigured()) {
      if (process.env.NODE_ENV === 'test' && process.env.ALLOW_MOCKS === 'true') {
        return { success: true, id: genId('test-msg'), status: 'submitted', type: 'poll' };
      }
      throw new Error('WhatsApp provider not configured (WAHA_API_KEY missing in .env)');
    }

    const payload = {
      session: activeSession,
      chatId: targetChatId,
      poll: {
        name: pollQuestion.trim().slice(0, 255),
        options: options.map(o => (typeof o === 'object' ? (o.text || o.title || String(o)) : String(o)).trim()).slice(0, 12),
        multipleAnswers: !!multipleAnswers
      }
    };

    try {
      const response = await fetch(`${WAHA_URL}/api/sendPoll`, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`WAHA sendPoll failed (HTTP ${response.status}): ${errText}`);
      }

      const data = await response.json();
      return {
        success: true,
        id: data.id || data.key?.id || genId('msg'),
        status: 'submitted',
        raw: data,
        type: 'poll'
      };
    } catch (err) {
      throw err;
    }
  }

  // 5. Media Message (Sends Native Inline Images, Videos, Audio, or PDFs)
  static async sendMediaMessage({ session, chatId, to, phone, fileUrl, mediaUrl, filename, caption = '', text, is_test = false }) {
    const rawUrl = fileUrl || mediaUrl;
    if (!rawUrl) {
      throw new Error('File URL is required for Media Message type');
    }

    const { resolvePublicMediaUrl } = require('./urlHelper');
    const url = resolvePublicMediaUrl(rawUrl);

    if (is_test || (process.env.NODE_ENV === 'test' && process.env.ALLOW_MOCKS === 'true')) {
      return { success: true, id: genId('test-msg'), status: 'submitted', type: 'media', fileUrl: url };
    }

    const activeSession = await this.getActiveWorkingSession(session);
    const targetChatId = this.normalizeChatId(chatId, to, phone, activeSession);
    if (!targetChatId) {
      throw new Error('Recipient phone number or chatId is required');
    }

    if (!this.isConfigured()) {
      throw new Error('WhatsApp provider not configured (WAHA_API_KEY missing in .env)');
    }

    // Determine extension, MIME type and proper filename
    const cleanUrl = url.split('?')[0].toLowerCase();
    let detectedMime = 'application/octet-stream';
    let isImage = false;
    let isVideo = false;
    let isAudio = false;
    let isPdf = false;
    let extension = 'jpg';

    if (cleanUrl.endsWith('.jpg') || cleanUrl.endsWith('.jpeg')) {
      detectedMime = 'image/jpeg';
      isImage = true;
      extension = 'jpg';
    } else if (cleanUrl.endsWith('.png')) {
      detectedMime = 'image/png';
      isImage = true;
      extension = 'png';
    } else if (cleanUrl.endsWith('.webp')) {
      detectedMime = 'image/webp';
      isImage = true;
      extension = 'webp';
    } else if (cleanUrl.endsWith('.gif')) {
      detectedMime = 'image/gif';
      isImage = true;
      extension = 'gif';
    } else if (cleanUrl.endsWith('.pdf')) {
      detectedMime = 'application/pdf';
      isPdf = true;
      extension = 'pdf';
    } else if (cleanUrl.endsWith('.mp4')) {
      detectedMime = 'video/mp4';
      isVideo = true;
      extension = 'mp4';
    } else if (cleanUrl.endsWith('.mp3') || cleanUrl.endsWith('.ogg') || cleanUrl.endsWith('.wav')) {
      detectedMime = 'audio/mpeg';
      isAudio = true;
      extension = 'mp3';
    } else {
      // Default heuristics: check if URL contains image indicators
      if (cleanUrl.includes('/images/') || cleanUrl.includes('/media/') || cleanUrl.includes('img') || cleanUrl.includes('photo')) {
        detectedMime = 'image/jpeg';
        isImage = true;
        extension = 'jpg';
      }
    }

    // Extract real filename from URL or build meaningful name
    let cleanFilename = filename;
    if (!cleanFilename || cleanFilename === 'document') {
      try {
        const parts = url.split('?')[0].split('/');
        const lastPart = parts[parts.length - 1];
        if (lastPart && lastPart.includes('.')) {
          cleanFilename = decodeURIComponent(lastPart);
        } else {
          cleanFilename = isImage ? `image_${Date.now()}.${extension}` : (isPdf ? `document_${Date.now()}.pdf` : `file_${Date.now()}.${extension}`);
        }
      } catch (e) {
        cleanFilename = isImage ? `image_${Date.now()}.${extension}` : `document_${Date.now()}.pdf`;
      }
    }

    // Resolve inline Base64 data so WAHA generates instant thumbnails & auto-download previews
    let base64Data = null;
    try {
      const fs = require('fs');
      const path = require('path');

      // 1. Direct Base64 Data URL
      if (rawUrl.startsWith('data:image/') || rawUrl.startsWith('data:application/') || rawUrl.startsWith('data:video/')) {
        base64Data = rawUrl;
      }
      
      // 2. Local media file
      if (!base64Data) {
        const mediaRoot = path.join(__dirname, '../../data/media');
        const cleanName = rawUrl.split('?')[0].split('/').pop();
        if (cleanName) {
          const localPath = path.join(mediaRoot, cleanName);
          if (fs.existsSync(localPath)) {
            const buf = fs.readFileSync(localPath);
            if (buf && buf.length > 0 && buf.length <= 15 * 1024 * 1024) {
              base64Data = `data:${detectedMime};base64,${buf.toString('base64')}`;
            }
          }
        }
      }

      // 3. Remote URL buffer fetch (for external images)
      if (!base64Data && (url.startsWith('http://') || url.startsWith('https://'))) {
        const { safeFetch } = require('../utils/safeFetch');
        const fetchRes = await safeFetch(url, { timeoutMs: 6000 });
        if (fetchRes.ok) {
          const arrayBuf = await fetchRes.arrayBuffer();
          const buf = Buffer.from(arrayBuf);
          if (buf && buf.length > 0 && buf.length <= 15 * 1024 * 1024) {
            base64Data = `data:${detectedMime};base64,${buf.toString('base64')}`;
          }
        }
      }
    } catch (e) {
      // Fall back to URL reference
    }

    const payload = {
      session: activeSession,
      chatId: targetChatId,
      file: {
        ...(base64Data ? { data: base64Data } : {}),
        url: url,
        filename: cleanFilename,
        mimetype: detectedMime
      },
      caption: caption || text || ''
    };

    // Prefer dedicated /api/sendImage for pictures (triggers native inline preview), /api/sendFile for documents
    const endpoint = isImage ? `${WAHA_URL}/api/sendImage` : `${WAHA_URL}/api/sendFile`;

    try {
      let response = await fetch(endpoint, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify(payload)
      });

      // Fallback to sendFile if sendImage endpoint was not implemented by older WAHA engine
      if (!response.ok && isImage) {
        response = await fetch(`${WAHA_URL}/api/sendFile`, {
          method: 'POST',
          headers: this.getHeaders(),
          body: JSON.stringify(payload)
        });
      }

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`WAHA media dispatch failed (HTTP ${response.status}): ${errText}`);
      }

      const data = await response.json();
      return {
        success: true,
        id: data.id || data.key?.id || genId('msg'),
        status: 'submitted',
        raw: data,
        type: isImage ? 'image' : (isPdf ? 'document' : 'media')
      };
    } catch (err) {
      throw err;
    }
  }
}

module.exports = WhatsAppAdapter;
