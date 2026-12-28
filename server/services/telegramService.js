// TWENO — TELEGRAM BOT SERVICE (ZERO EXTRA DEPENDENCIES)
// MULTI-TENANT BOT API ADAPTER WITH INLINE BUTTONS, MEDIA & TIMING-SAFE SYNC VERIFICATION

const crypto = require('crypto');
const db = require('../database/db');

const TELEGRAM_API_BASE = 'https://api.telegram.org';

class TelegramService {
  static parseConfig(raw) {
    if (!raw) return {};
    if (typeof raw === 'object') return raw;
    try {
      return JSON.parse(raw);
    } catch (e) {
      return {};
    }
  }

  static getConfig(orgId = 'org-primary') {
    const row = db
      .prepare("SELECT * FROM channel_settings WHERE organization_id = ? AND channel = 'telegram'")
      .get(orgId);
    const cfg = TelegramService.parseConfig(row?.config_json);
    const botToken = cfg.bot_token || process.env.TELEGRAM_BOT_TOKEN || '';
    const webhookSecret = cfg.webhook_secret || process.env.TELEGRAM_WEBHOOK_SECRET || '';
    const botUsername = cfg.bot_username || row?.sender_identity || '';
    return {
      configured: Boolean(botToken),
      enabled: row ? Boolean(row.is_enabled) : Boolean(botToken),
      botToken,
      webhookSecret,
      botUsername,
      raw: cfg
    };
  }

  static isConfigured(orgId = 'org-primary') {
    return TelegramService.getConfig(orgId).configured;
  }

  static verifySecretToken(provided, expected) {
    if (!provided || !expected) return false;
    const a = Buffer.from(String(provided));
    const b = Buffer.from(String(expected));
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  static async callApi(botToken, method, body = null, timeoutMs = 8000) {
    if (!botToken) {
      throw new Error('Telegram connection key is not configured for this workspace.');
    }
    const url = `${TELEGRAM_API_BASE}/bot${botToken}/${method}`;
    const options = {
      method: body ? 'POST' : 'GET',
      signal: AbortSignal.timeout(timeoutMs)
    };
    if (body) {
      options.headers = { 'Content-Type': 'application/json' };
      options.body = JSON.stringify(body);
    }

    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({}));

    if (!res.ok || data.ok === false) {
      const desc = data.description || `Telegram responded with HTTP ${res.status}`;
      const err = new Error(desc);
      err.status = res.status;
      if (data.parameters?.retry_after) {
        err.retryAfter = Number(data.parameters.retry_after);
      }
      throw err;
    }

    return data.result;
  }

  static async getMe(orgId = 'org-primary', overrideToken = null) {
    const token = overrideToken || TelegramService.getConfig(orgId).botToken;
    return TelegramService.callApi(token, 'getMe', null, 5000);
  }

  static mapButtonsToInlineKeyboard(buttons = []) {
    if (!Array.isArray(buttons) || buttons.length === 0) return undefined;
    const rows = [];
    for (const btn of buttons) {
      const label = String(btn.text || btn.label || btn.title || '').trim();
      if (!label) continue;
      if (btn.url && /^https?:\/\//i.test(btn.url)) {
        rows.push([{ text: label.slice(0, 64), url: btn.url }]);
      } else {
        const id = String(btn.id || btn.key || label).slice(0, 64);
        rows.push([{ text: label.slice(0, 64), callback_data: id }]);
      }
    }
    return rows.length > 0 ? { inline_keyboard: rows } : undefined;
  }

  static async sendMessage({ orgId = 'org-primary', chatId, text, parseMode = null, buttons = [] }) {
    const cfg = TelegramService.getConfig(orgId);
    const cleanChatId = String(chatId || '').replace(/^tg:/i, '').trim();
    if (!cleanChatId) throw new Error('Telegram recipient chat ID is required.');
    if (!text || !String(text).trim()) throw new Error('Message text is required.');

    const payload = {
      chat_id: cleanChatId,
      text: String(text).slice(0, 4096)
    };
    if (parseMode) payload.parse_mode = parseMode;
    const replyMarkup = TelegramService.mapButtonsToInlineKeyboard(buttons);
    if (replyMarkup) payload.reply_markup = replyMarkup;

    const result = await TelegramService.callApi(cfg.botToken, 'sendMessage', payload);
    return {
      success: true,
      id: result?.message_id ? `tg_${result.message_id}` : undefined,
      raw: result
    };
  }

  static async sendMedia({ orgId = 'org-primary', chatId, mediaUrl, mediaType = 'document', caption = '', buttons = [] }) {
    const cfg = TelegramService.getConfig(orgId);
    const cleanChatId = String(chatId || '').replace(/^tg:/i, '').trim();
    if (!cleanChatId) throw new Error('Telegram recipient chat ID is required.');
    if (!mediaUrl || !/^https?:\/\//i.test(mediaUrl)) {
      throw new Error('A valid public https/http media link is required for Telegram media.');
    }

    const lowerType = String(mediaType || '').toLowerCase();
    const lowerUrl = mediaUrl.toLowerCase();
    let method = 'sendDocument';
    let field = 'document';

    if (lowerType.startsWith('image') || /\.(png|jpe?g|webp|gif)(\?|$)/.test(lowerUrl)) {
      method = 'sendPhoto';
      field = 'photo';
    } else if (lowerType.startsWith('video') || /\.(mp4|mov|webm)(\?|$)/.test(lowerUrl)) {
      method = 'sendVideo';
      field = 'video';
    } else if (lowerType.startsWith('audio') || /\.(mp3|ogg|wav|m4a)(\?|$)/.test(lowerUrl)) {
      method = 'sendAudio';
      field = 'audio';
    }

    const payload = {
      chat_id: cleanChatId,
      [field]: mediaUrl
    };
    if (caption) payload.caption = String(caption).slice(0, 1024);
    const replyMarkup = TelegramService.mapButtonsToInlineKeyboard(buttons);
    if (replyMarkup) payload.reply_markup = replyMarkup;

    const result = await TelegramService.callApi(cfg.botToken, method, payload);
    return {
      success: true,
      id: result?.message_id ? `tg_${result.message_id}` : undefined,
      raw: result
    };
  }

  static async answerCallbackQuery({ orgId = 'org-primary', callbackQueryId, text = '' }) {
    const cfg = TelegramService.getConfig(orgId);
    if (!callbackQueryId || !cfg.configured) return null;
    return TelegramService.callApi(cfg.botToken, 'answerCallbackQuery', {
      callback_query_id: callbackQueryId,
      text: text ? String(text).slice(0, 200) : undefined
    });
  }

  static async setWebhook({ orgId = 'org-primary', url, secretToken, overrideToken = null }) {
    const token = overrideToken || TelegramService.getConfig(orgId).botToken;
    if (!url || !/^https:\/\//i.test(url)) {
      throw new Error('Telegram requires a public HTTPS address for live incoming messages.');
    }
    const body = {
      url,
      allowed_updates: ['message', 'edited_message', 'callback_query'],
      drop_pending_updates: false
    };
    if (secretToken) body.secret_token = secretToken;
    return TelegramService.callApi(token, 'setWebhook', body);
  }

  static async getWebhookInfo(orgId = 'org-primary') {
    const cfg = TelegramService.getConfig(orgId);
    if (!cfg.configured) return null;
    return TelegramService.callApi(cfg.botToken, 'getWebhookInfo', null, 5000);
  }

  static async deleteWebhook(orgId = 'org-primary') {
    const cfg = TelegramService.getConfig(orgId);
    if (!cfg.configured) return null;
    return TelegramService.callApi(cfg.botToken, 'deleteWebhook', {});
  }
}

module.exports = TelegramService;
