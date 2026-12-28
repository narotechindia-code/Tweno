// TWENO — DISCORD BOT & INTERACTIONS SERVICE (ZERO EXTRA DEPENDENCIES)
// SUPPORTS REST DISPATCH, NATIVE ED25519 VERIFICATION & OPTIONAL LIVE GATEWAY LISTENER

const crypto = require('crypto');
const db = require('../database/db');
const { genId } = require('../utils/id');

const DISCORD_API_BASE = 'https://discord.com/api/v10';
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

// Active Gateway WebSocket connections keyed by organizationId
const activeGateways = new Map();

class DiscordService {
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
      .prepare("SELECT * FROM channel_settings WHERE organization_id = ? AND channel = 'discord'")
      .get(orgId);
    const cfg = DiscordService.parseConfig(row?.config_json);
    const botToken = cfg.bot_token || process.env.DISCORD_BOT_TOKEN || '';
    const publicKey = cfg.public_key || process.env.DISCORD_PUBLIC_KEY || '';
    const applicationId = cfg.application_id || process.env.DISCORD_APPLICATION_ID || '';
    const supportChannelId = cfg.support_channel_id || process.env.DISCORD_SUPPORT_CHANNEL_ID || '';
    const gatewayEnabled = cfg.gateway_enabled !== undefined
      ? Boolean(cfg.gateway_enabled)
      : process.env.DISCORD_GATEWAY_ENABLED === 'true';

    return {
      configured: Boolean(botToken || publicKey),
      hasBotToken: Boolean(botToken),
      hasPublicKey: Boolean(publicKey),
      enabled: row ? Boolean(row.is_enabled) : Boolean(botToken || publicKey),
      botToken,
      publicKey,
      applicationId,
      supportChannelId,
      gatewayEnabled,
      botName: cfg.bot_name || row?.sender_identity || '',
      raw: cfg
    };
  }

  static isConfigured(orgId = 'org-primary') {
    return DiscordService.getConfig(orgId).configured;
  }

  /**
   * Native Node.js Ed25519 interaction signature verification (zero dependencies).
   * Fails closed on missing/invalid key, timestamp, signature, or raw body.
   */
  static verifyInteractionSignature({ rawBody, signature, timestamp, publicKeyHex }) {
    if (!rawBody || !signature || !timestamp || !publicKeyHex) return false;
    try {
      const pubKeyBytes = Buffer.from(String(publicKeyHex).trim(), 'hex');
      const sigBytes = Buffer.from(String(signature).trim(), 'hex');
      if (pubKeyBytes.length !== 32 || sigBytes.length !== 64) return false;

      const spki = Buffer.concat([ED25519_SPKI_PREFIX, pubKeyBytes]);
      const keyObj = crypto.createPublicKey({ key: spki, format: 'der', type: 'spki' });
      const payload = Buffer.concat([
        Buffer.from(String(timestamp)),
        Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody))
      ]);
      return crypto.verify(null, payload, keyObj, sigBytes);
    } catch (err) {
      return false;
    }
  }

  static async callApi(botToken, path, { method = 'GET', body = null, timeoutMs = 8000 } = {}) {
    if (!botToken) {
      throw new Error('Discord connection key is not configured for this workspace.');
    }
    const headers = {
      Authorization: `Bot ${botToken}`,
      'User-Agent': 'TWENO-Workspace/1.1'
    };
    const options = { method, headers, signal: AbortSignal.timeout(timeoutMs) };
    if (body !== null) {
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }

    const res = await fetch(`${DISCORD_API_BASE}${path}`, options);
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      const err = new Error(data.message || `Discord responded with HTTP ${res.status}`);
      err.status = res.status;
      if (data.retry_after) err.retryAfter = Number(data.retry_after);
      throw err;
    }

    return data;
  }

  static async getCurrentBot(orgId = 'org-primary', overrideToken = null) {
    const token = overrideToken || DiscordService.getConfig(orgId).botToken;
    return DiscordService.callApi(token, '/users/@me', { method: 'GET', timeoutMs: 5000 });
  }

  static mapButtonsToComponents(buttons = []) {
    if (!Array.isArray(buttons) || buttons.length === 0) return undefined;
    const rowItems = [];
    for (const btn of buttons.slice(0, 5)) {
      const label = String(btn.text || btn.label || btn.title || '').trim();
      if (!label) continue;
      if (btn.url && /^https?:\/\//i.test(btn.url)) {
        rowItems.push({ type: 2, style: 5, label: label.slice(0, 80), url: btn.url });
      } else {
        const customId = String(btn.id || btn.key || label).slice(0, 100);
        rowItems.push({ type: 2, style: 1, label: label.slice(0, 80), custom_id: customId });
      }
    }
    return rowItems.length > 0 ? [{ type: 1, components: rowItems }] : undefined;
  }

  static async createDMChannel({ orgId = 'org-primary', userId }) {
    const cfg = DiscordService.getConfig(orgId);
    const cleanUserId = String(userId || '').replace(/^dc:/i, '').trim();
    if (!cleanUserId) throw new Error('Discord recipient ID is required.');
    const ch = await DiscordService.callApi(cfg.botToken, '/users/@me/channels', {
      method: 'POST',
      body: { recipient_id: cleanUserId }
    });
    return ch.id;
  }

  static async sendMessage({ orgId = 'org-primary', channelId, userId, content = '', embeds = null, buttons = [] }) {
    const cfg = DiscordService.getConfig(orgId);
    let targetChannelId = channelId ? String(channelId).trim() : '';

    if (!targetChannelId && userId) {
      targetChannelId = await DiscordService.createDMChannel({ orgId, userId });
    }
    if (!targetChannelId) {
      throw new Error('A Discord recipient or channel ID is required.');
    }

    const body = {};
    if (content && String(content).trim()) body.content = String(content).slice(0, 2000);
    if (Array.isArray(embeds) && embeds.length > 0) body.embeds = embeds;
    const components = DiscordService.mapButtonsToComponents(buttons);
    if (components) body.components = components;

    if (!body.content && !body.embeds) {
      throw new Error('Message content or media embed is required.');
    }

    const result = await DiscordService.callApi(cfg.botToken, `/channels/${encodeURIComponent(targetChannelId)}/messages`, {
      method: 'POST',
      body
    });

    return {
      success: true,
      id: result?.id ? `dc_${result.id}` : undefined,
      channelId: targetChannelId,
      raw: result
    };
  }

  static async sendMedia({ orgId = 'org-primary', channelId, userId, mediaUrl, caption = '', buttons = [] }) {
    if (!mediaUrl || !/^https?:\/\//i.test(mediaUrl)) {
      throw new Error('A valid public https/http media link is required for Discord media.');
    }
    const isImage = /\.(png|jpe?g|webp|gif)(\?|$)/i.test(mediaUrl);
    const embeds = isImage
      ? [{ description: caption ? String(caption).slice(0, 2048) : undefined, image: { url: mediaUrl } }]
      : [{ description: caption ? String(caption).slice(0, 2048) : 'Shared attachment', url: mediaUrl, title: 'Open attachment' }];
    return DiscordService.sendMessage({
      orgId,
      channelId,
      userId,
      content: isImage ? '' : mediaUrl,
      embeds,
      buttons
    });
  }

  /**
   * Records an inbound Discord message into customers, conversations, and messages.
   */
  static persistInboundMessage({ orgId, authorId, authorName, channelId, messageId, content, mediaUrl = null }) {
    const now = new Date().toISOString();
    const cleanUserId = String(authorId);
    const displayName = authorName || `Discord User ${cleanUserId.slice(-4)}`;

    let customer = db
      .prepare('SELECT id FROM customers WHERE discord_user_id = ? AND organization_id = ? LIMIT 1')
      .get(cleanUserId, orgId);

    if (!customer) {
      const custId = genId('cust');
      db.prepare(`
        INSERT INTO customers (id, organization_id, name, phone, discord_user_id, discord_channel_id, status, preferred_channel, source, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 'Customer', 'discord', 'discord', ?, ?)
      `).run(custId, orgId, displayName, `dc:${cleanUserId}`, cleanUserId, String(channelId || ''), now, now);
      customer = { id: custId };
    } else if (channelId) {
      db.prepare('UPDATE customers SET discord_channel_id = ?, updated_at = ? WHERE id = ? AND organization_id = ?')
        .run(String(channelId), now, customer.id, orgId);
    }

    let conv = db
      .prepare("SELECT id FROM conversations WHERE customer_id = ? AND channel = 'discord' AND organization_id = ? LIMIT 1")
      .get(customer.id, orgId);

    if (!conv) {
      const convId = genId('conv');
      db.prepare(`
        INSERT INTO conversations (id, organization_id, customer_id, channel, subject, status, raw_chat_id, last_message_at, unread_count, created_at, updated_at)
        VALUES (?, ?, ?, 'discord', 'Discord Chat', 'open', ?, ?, 1, ?, ?)
      `).run(convId, orgId, customer.id, String(channelId || ''), now, now, now);
      conv = { id: convId };
    } else {
      db.prepare('UPDATE conversations SET raw_chat_id = COALESCE(?, raw_chat_id), unread_count = unread_count + 1, last_message_at = ?, updated_at = ? WHERE id = ? AND organization_id = ?')
        .run(channelId ? String(channelId) : null, now, now, conv.id, orgId);
    }

    const msgId = messageId ? `dc_${messageId}` : genId('msg');
    db.prepare(`
      INSERT OR IGNORE INTO messages (id, organization_id, conversation_id, channel, direction, sender_name, sender_id, recipient_id, content, media_url, status, created_at)
      VALUES (?, ?, ?, 'discord', 'inbound', ?, ?, ?, ?, ?, 'delivered', ?)
    `).run(msgId, orgId, conv.id, displayName, cleanUserId, String(channelId || 'tweno'), content || '[Attachment]', mediaUrl, now);

    return { customerId: customer.id, conversationId: conv.id, messageId: msgId };
  }

  /**
   * Optional zero-dependency Discord Gateway WebSocket listener (Node 22+ built-in WebSocket).
   * Receives live DMs and configured support channel messages without needing discord.js.
   */
  static async startGatewayForOrg(orgId) {
    if (typeof WebSocket === 'undefined') {
      console.warn('[DiscordGateway] Built-in WebSocket unavailable (Node 22+ recommended for live Discord DMs).');
      return false;
    }

    const cfg = DiscordService.getConfig(orgId);
    if (!cfg.enabled || !cfg.gatewayEnabled || !cfg.botToken) return false;

    DiscordService.stopGatewayForOrg(orgId);

    const state = { ws: null, heartbeatTimer: null, seq: null, stopped: false, reconnectTimer: null };
    activeGateways.set(orgId, state);

    const connect = () => {
      if (state.stopped) return;
      try {
        const ws = new WebSocket('wss://gateway.discord.gg/?v=10&encoding=json');
        state.ws = ws;

        ws.addEventListener('message', (event) => {
          let packet;
          try { packet = JSON.parse(String(event.data)); } catch (e) { return; }
          if (packet.s !== null && packet.s !== undefined) state.seq = packet.s;

          if (packet.op === 10 && packet.d?.heartbeat_interval) {
            clearInterval(state.heartbeatTimer);
            state.heartbeatTimer = setInterval(() => {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ op: 1, d: state.seq }));
              }
            }, Number(packet.d.heartbeat_interval));

            // Identify with GUILD_MESSAGES (512) | DIRECT_MESSAGES (4096) | MESSAGE_CONTENT (32768)
            ws.send(JSON.stringify({
              op: 2,
              d: {
                token: cfg.botToken,
                intents: 512 | 4096 | 32768,
                properties: { os: process.platform, browser: 'tweno', device: 'tweno' }
              }
            }));
          } else if (packet.t === 'MESSAGE_CREATE' && packet.d) {
            const msg = packet.d;
            if (msg.author?.bot) return;
            const isDM = !msg.guild_id;
            const isSupportChannel = cfg.supportChannelId && msg.channel_id === cfg.supportChannelId;
            if (!isDM && !isSupportChannel) return;

            const mediaUrl = Array.isArray(msg.attachments) && msg.attachments[0]?.url
              ? msg.attachments[0].url
              : null;

            try {
              const saved = DiscordService.persistInboundMessage({
                orgId,
                authorId: msg.author.id,
                authorName: msg.author.global_name || msg.author.username,
                channelId: msg.channel_id,
                messageId: msg.id,
                content: msg.content || '',
                mediaUrl
              });
              const AutomationEngine = require('./automationEngine');
              AutomationEngine.trigger('message.received', {
                channel: 'discord',
                customer_id: saved.customerId,
                conversation_id: saved.conversationId,
                discord_user_id: msg.author.id,
                discord_channel_id: msg.channel_id,
                text: msg.content || ''
              }, orgId).catch(() => {});
            } catch (err) {
              console.error('[DiscordGateway] Failed saving inbound message:', err.message);
            }
          }
        });

        ws.addEventListener('close', () => {
          clearInterval(state.heartbeatTimer);
          if (!state.stopped) {
            state.reconnectTimer = setTimeout(connect, 10000);
          }
        });

        ws.addEventListener('error', () => {
          try { ws.close(); } catch (e) {}
        });
      } catch (err) {
        console.error(`[DiscordGateway] Connection error for ${orgId}:`, err.message);
        if (!state.stopped) state.reconnectTimer = setTimeout(connect, 15000);
      }
    };

    connect();
    return true;
  }

  static stopGatewayForOrg(orgId) {
    const state = activeGateways.get(orgId);
    if (!state) return;
    state.stopped = true;
    clearInterval(state.heartbeatTimer);
    clearTimeout(state.reconnectTimer);
    try { state.ws?.close(); } catch (e) {}
    activeGateways.delete(orgId);
  }

  static startGatewayForConfiguredOrgs() {
    try {
      const rows = db
        .prepare("SELECT organization_id FROM channel_settings WHERE channel = 'discord' AND is_enabled = 1")
        .all();
      const orgIds = new Set(rows.map(r => r.organization_id));
      if (process.env.DISCORD_BOT_TOKEN && process.env.DISCORD_GATEWAY_ENABLED === 'true') {
        orgIds.add('org-primary');
      }
      for (const orgId of orgIds) {
        const cfg = DiscordService.getConfig(orgId);
        if (cfg.gatewayEnabled && cfg.botToken) {
          DiscordService.startGatewayForOrg(orgId);
        }
      }
    } catch (err) {
      console.error('[DiscordGateway] Startup scan error:', err.message);
    }
  }
}

module.exports = DiscordService;
