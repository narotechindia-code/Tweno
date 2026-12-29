// TWENO — OFFICIAL META WHATSAPP CLOUD API SERVICE
// DIRECT GRAPH API MESSAGING FOR TEXT, INTERACTIVE BUTTONS, LISTS, IN-CHAT FLOWS 3.0 & COMMERCE CATALOG

const db = require('../database/db');

class MetaWhatsAppService {
  static getCredentials(orgId = 'org-primary') {
    const metaRow = db.prepare("SELECT * FROM channel_settings WHERE organization_id = ? AND channel = 'whatsapp_meta'").get(orgId);
    let metaConfig = {};
    try {
      metaConfig = JSON.parse(metaRow?.config_json || '{}');
    } catch(e) {}

    const phoneId = metaConfig.phone_number_id || process.env.META_WA_PHONE_NUMBER_ID || process.env.META_PHONE_NUMBER_ID || '';
    const token = metaConfig.access_token || process.env.META_WA_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN || '';
    const wabaId = metaConfig.waba_id || process.env.META_WA_WABA_ID || '';

    return { phoneId, token, wabaId, isConfigured: Boolean(phoneId && token) };
  }

  static async sendTextMessage({ phone, text, orgId = 'org-primary' }) {
    const { phoneId, token, isConfigured } = this.getCredentials(orgId);
    if (!isConfigured) throw new Error('Meta WhatsApp Cloud API is not configured.');

    const cleanPhone = String(phone).replace(/[^0-9]/g, '');
    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanPhone,
      type: 'text',
      text: {
        preview_url: true,
        body: text
      }
    };

    return this.postGraphApi(phoneId, token, payload);
  }

  static async sendActionButtonsMessage({ phone, text, footer = '', buttons = [], headerMedia = null, orgId = 'org-primary' }) {
    const { phoneId, token, isConfigured } = this.getCredentials(orgId);
    if (!isConfigured) throw new Error('Meta WhatsApp Cloud API is not configured.');

    const cleanPhone = String(phone).replace(/[^0-9]/g, '');
    const { resolvePublicMediaUrl, getPublicAppUrl } = require('./urlHelper');

    // 1. Detect if any button is a Call-To-Action (Call Phone, SMS, Link, Email, WhatsApp, Form, Coupon)
    const ctaButton = (buttons || []).find(b => 
      b.type === 'phone' || b.type === 'call' || b.type === 'call_phone' ||
      b.type === 'sms' || b.type === 'sms_to' ||
      b.type === 'url' || b.type === 'link' || 
      b.type === 'form' || b.type === 'email' || 
      b.type === 'whatsapp' || b.type === 'coupon'
    );

    if (ctaButton) {
      let targetUrl = process.env.PUBLIC_APP_URL || 'https://example.com';
      const rawVal = String(ctaButton.value || '').trim();

      if (ctaButton.type === 'phone' || ctaButton.type === 'call' || ctaButton.type === 'call_phone') {
        const cleanTargetPhone = rawVal.replace(/[^0-9+]/g, '') || cleanPhone;
        const formattedPhone = cleanTargetPhone.startsWith('+') ? cleanTargetPhone : `+${cleanTargetPhone}`;
        targetUrl = `tel:${formattedPhone}`;
      } else if (ctaButton.type === 'sms' || ctaButton.type === 'sms_to') {
        const cleanTargetPhone = rawVal.replace(/[^0-9+]/g, '') || cleanPhone;
        const formattedPhone = cleanTargetPhone.startsWith('+') ? cleanTargetPhone : `+${cleanTargetPhone}`;
        targetUrl = `sms:${formattedPhone}`;
      } else if (ctaButton.type === 'url' || ctaButton.type === 'link') {
        targetUrl = rawVal.startsWith('http') ? rawVal : `https://${rawVal}`;
      } else if (ctaButton.type === 'form') {
        const appUrl = getPublicAppUrl();
        targetUrl = rawVal.startsWith('http') ? rawVal : `${appUrl}/forms/${encodeURIComponent(rawVal)}`;
      } else if (ctaButton.type === 'email') {
        targetUrl = `mailto:${rawVal}`;
      } else if (ctaButton.type === 'whatsapp') {
        const cleanTargetPhone = rawVal.replace(/[^0-9]/g, '');
        targetUrl = `https://wa.me/${cleanTargetPhone}`;
      } else if (ctaButton.type === 'coupon') {
        const appUrl = getPublicAppUrl();
        targetUrl = `${appUrl}/offers/${encodeURIComponent(rawVal)}`;
      }

      let richBody = text || '';
      const additionalButtons = (buttons || []).filter(b => b !== ctaButton);
      if (additionalButtons.length > 0) {
        const extraLinks = additionalButtons.map(b => {
          const val = String(b.value || '').trim();
          if (b.type === 'phone' || b.type === 'call') return `📞 ${b.text}: tel:${val}`;
          if (b.type === 'sms') return `💬 ${b.text}: sms:${val}`;
          if (b.type === 'whatsapp') return `💬 ${b.text}: https://wa.me/${val.replace(/[^0-9]/g, '')}`;
          if (b.type === 'url' || b.type === 'link') return `🔗 ${b.text}: ${val.startsWith('http') ? val : 'https://' + val}`;
          if (b.type === 'email') return `✉️ ${b.text}: mailto:${val}`;
          return `👉 ${b.text}`;
        }).join('\n');
        richBody = `${richBody}\n\n${extraLinks}`;
      }

      const payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: cleanPhone,
        type: 'interactive',
        interactive: {
          type: 'cta_url',
          body: { text: richBody },
          footer: footer ? { text: String(footer).slice(0, 60) } : undefined,
          action: {
            name: 'cta_url',
            parameters: {
              display_text: String(ctaButton.text || ctaButton.label || 'View Details').slice(0, 20),
              url: targetUrl
            }
          }
        }
      };

      if (headerMedia) {
        const fullMediaUrl = resolvePublicMediaUrl(headerMedia);
        payload.interactive.header = {
          type: 'image',
          image: { link: fullMediaUrl }
        };
      }

      return this.postGraphApi(phoneId, token, payload);
    }

    // 2. Standard Interactive Reply Buttons (Up to 3)
    const replyButtons = (buttons || []).slice(0, 3).map((b, idx) => ({
      type: 'reply',
      reply: {
        id: String(b.id || b.key || `btn_${idx + 1}`),
        title: String(b.text || b.label || b.title || `Option ${idx + 1}`).slice(0, 20)
      }
    }));

    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanPhone,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: text || 'Please choose an option:' },
        footer: footer ? { text: String(footer).slice(0, 60) } : undefined,
        action: { buttons: replyButtons }
      }
    };

    if (headerMedia) {
      const fullMediaUrl = resolvePublicMediaUrl(headerMedia);
      payload.interactive.header = {
        type: 'image',
        image: { link: fullMediaUrl }
      };
    }

    return this.postGraphApi(phoneId, token, payload);
  }

  static async sendListMessage({ phone, text, title = 'Options Menu', buttonText = 'View Options', sections = [], options = [], orgId = 'org-primary' }) {
    const { phoneId, token, isConfigured } = this.getCredentials(orgId);
    if (!isConfigured) throw new Error('Meta WhatsApp Cloud API is not configured.');

    const cleanPhone = String(phone).replace(/[^0-9]/g, '');
    
    let listSections = sections;
    if (!listSections || listSections.length === 0) {
      const rows = (options || []).slice(0, 10).map((opt, idx) => ({
        id: String(opt.id || opt.key || `row_${idx + 1}`),
        title: String(opt.title || opt.text || opt.label || `Option ${idx + 1}`).slice(0, 24),
        description: opt.description ? String(opt.description).slice(0, 72) : undefined
      }));
      listSections = [{ title: String(title).slice(0, 24), rows }];
    }

    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanPhone,
      type: 'interactive',
      interactive: {
        type: 'list',
        header: { type: 'text', text: String(title).slice(0, 60) },
        body: { text: text || 'Please select an item:' },
        action: {
          button: String(buttonText).slice(0, 20),
          sections: listSections
        }
      }
    };

    return this.postGraphApi(phoneId, token, payload);
  }

  static async sendMediaMessage({ phone, mediaUrl, mediaType = 'image', caption = '', filename = 'document.pdf', orgId = 'org-primary' }) {
    const { phoneId, token, isConfigured } = this.getCredentials(orgId);
    if (!isConfigured) throw new Error('Meta WhatsApp Cloud API is not configured.');

    const cleanPhone = String(phone).replace(/[^0-9]/g, '');
    const { resolvePublicMediaUrl } = require('./urlHelper');
    const fullUrl = resolvePublicMediaUrl(mediaUrl);

    let type = 'image';
    const lowerType = String(mediaType).toLowerCase();
    if (lowerType.includes('audio') || lowerType.includes('voice') || lowerType.includes('ogg') || lowerType.includes('mp3') || lowerType.includes('wav')) type = 'audio';
    else if (lowerType.includes('video') || lowerType.includes('mp4')) type = 'video';
    else if (lowerType.includes('pdf') || lowerType.includes('doc') || lowerType.includes('document') || lowerType.includes('sheet') || lowerType.includes('zip') || lowerType.includes('text')) type = 'document';

    const mediaObj = { link: fullUrl };
    if (type === 'document') {
      mediaObj.filename = filename || 'document.pdf';
    }
    if (caption && (type === 'image' || type === 'video' || type === 'document')) {
      mediaObj.caption = caption;
    }

    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanPhone,
      type: type,
      [type]: mediaObj
    };

    return this.postGraphApi(phoneId, token, payload);
  }

  /**
   * Send WhatsApp In-Chat Flow 3.0 Message (Native In-App Forms)
   */
  static async sendFlowMessage({ phone, text, flowId, flowToken, flowCta = 'Fill Form', flowData = {}, orgId = 'org-primary' }) {
    const { phoneId, token, isConfigured } = this.getCredentials(orgId);
    if (!isConfigured) throw new Error('Meta WhatsApp Cloud API is not configured.');

    const cleanPhone = String(phone).replace(/[^0-9]/g, '');
    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanPhone,
      type: 'interactive',
      interactive: {
        type: 'flow',
        body: { text: text || 'Please fill in the form below:' },
        action: {
          name: 'flow',
          parameters: {
            flow_message_version: '3',
            flow_token: flowToken || `token_${Date.now()}`,
            flow_id: flowId,
            flow_cta: String(flowCta).slice(0, 20),
            flow_action: 'navigate',
            flow_action_payload: {
              screen: 'MAIN',
              data: flowData
            }
          }
        }
      }
    };

    return this.postGraphApi(phoneId, token, payload);
  }

  /**
   * Send WhatsApp Commerce Single Product Message (SPM)
   */
  static async sendProductMessage({ phone, bodyText, footer = '', catalogId, productRetailerId, orgId = 'org-primary' }) {
    const { phoneId, token, isConfigured } = this.getCredentials(orgId);
    if (!isConfigured) throw new Error('Meta WhatsApp Cloud API is not configured.');

    const cleanPhone = String(phone).replace(/[^0-9]/g, '');
    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanPhone,
      type: 'interactive',
      interactive: {
        type: 'product',
        body: { text: bodyText || 'Check out this product from our catalog:' },
        footer: footer ? { text: String(footer).slice(0, 60) } : undefined,
        action: {
          catalog_id: catalogId,
          product_retailer_id: productRetailerId
        }
      }
    };

    return this.postGraphApi(phoneId, token, payload);
  }

  /**
   * Fetch Live Approved Message Templates from Facebook / Meta Graph API
   */
  static async getTemplates(orgId = 'org-primary') {
    const { token, wabaId, phoneId, isConfigured } = this.getCredentials(orgId);
    if (!isConfigured) {
      return { success: false, error: 'Meta WhatsApp Cloud API is not configured (Phone ID or Access Token missing).', data: [] };
    }

    let targetWabaId = wabaId;
    // Auto-discover WABA ID from Phone ID if not explicitly set
    if (!targetWabaId && phoneId) {
      try {
        const pRes = await fetch(`https://graph.facebook.com/v19.0/${phoneId}?fields=whatsapp_business_account`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        const pData = await pRes.json();
        if (pData.whatsapp_business_account?.id) {
          targetWabaId = pData.whatsapp_business_account.id;
        }
      } catch (e) {}
    }

    if (!targetWabaId) {
      return { success: false, error: 'WhatsApp Business Account (WABA) ID is missing. Please save it in Connectors settings.', data: [] };
    }

    try {
      const res = await fetch(`https://graph.facebook.com/v19.0/${targetWabaId}/message_templates?fields=name,status,category,language,components,id,last_updated_time&limit=250`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error?.message || `Meta Graph API HTTP ${res.status}`);
      }
      return { 
        success: true, 
        data: data.data || [], 
        waba_id: targetWabaId,
        count: (data.data || []).length
      };
    } catch (err) {
      return { success: false, error: err.message, data: [] };
    }
  }

  /**
   * Send WhatsApp Approved Template Message (Delivers to Any Number Globally)
   */
  static async sendTemplateMessage({ phone, templateName, languageCode = 'en_US', components = [], orgId = 'org-primary' }) {
    const { phoneId, token, isConfigured } = this.getCredentials(orgId);
    if (!isConfigured) throw new Error('Meta WhatsApp Cloud API is not configured.');

    const cleanPhone = String(phone).replace(/[^0-9]/g, '');
    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanPhone,
      type: 'template',
      template: {
        name: templateName,
        language: { code: languageCode || 'en_US' }
      }
    };

    if (components && components.length > 0) {
      payload.template.components = components;
    }

    return this.postGraphApi(phoneId, token, payload);
  }

  static async postGraphApi(phoneId, token, payload) {
    const res = await fetch(`https://graph.facebook.com/v19.0/${phoneId}/messages`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg = data.error?.message || `Meta Graph API HTTP ${res.status}`;
      throw new Error(errMsg);
    }

    return {
      success: true,
      id: data.messages?.[0]?.id || `wamid_${Date.now()}`,
      data
    };
  }
}

module.exports = MetaWhatsAppService;
