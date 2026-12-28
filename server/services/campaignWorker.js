// TWENO — CAMPAIGN BACKGROUND SCHEDULER & QUEUE WORKER
// REAL-TIME MULTI-TENANT DISPATCH, CONSENT ENFORCEMENT & VARIABLE INTERPOLATION

const db = require('../database/db');
const WhatsAppAdapter = require('./whatsappAdapter');
const EmailService = require('./emailService');
const SMSService = require('./smsService');
const { genId } = require('../utils/id');

let workerInterval = null;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
}

function nextRecurringRun(frequency, from = new Date()) {
  const next = new Date(from.getTime());
  if (frequency === 'daily') next.setUTCDate(next.getUTCDate() + 1);
  else if (frequency === 'weekly') next.setUTCDate(next.getUTCDate() + 7);
  else if (frequency === 'monthly') next.setUTCMonth(next.getUTCMonth() + 1);
  else return null;
  return next.toISOString();
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

class CampaignWorker {
  static start(intervalMs = 10000) {
    if (workerInterval) return;
    console.log('[CampaignWorker] Starting background multi-tenant campaign scheduler (10s interval)...');
    workerInterval = setInterval(() => {
      CampaignWorker.processScheduledCampaigns().catch(err => {
        console.error('[CampaignWorker] Execution error:', err.message);
      });
    }, intervalMs);
    CampaignWorker.processScheduledCampaigns().catch(() => {});
  }

  static stop() {
    if (workerInterval) {
      clearInterval(workerInterval);
      workerInterval = null;
      console.log('[CampaignWorker] Background scheduler stopped.');
    }
  }

  static async processScheduledCampaigns() {
    const now = new Date().toISOString();
    const dueCampaigns = db.prepare(`
      SELECT * FROM campaigns
      WHERE status = 'Scheduled' AND (scheduled_at IS NULL OR scheduled_at <= ?)
    `).all(now);

    // Each execution obtains its own conditional database claim, allowing
    // unrelated tenants/campaigns to progress without a process-wide mutex.
    await Promise.all(dueCampaigns.map(campaign => CampaignWorker.executeCampaign(campaign)));
  }

  static async executeCampaign(campaign) {
    const orgId = campaign.organization_id;
    const now = new Date().toISOString();

    const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId);
    if (!org) {
      db.prepare("UPDATE campaigns SET status = 'Failed', updated_at = ? WHERE id = ?").run(now, campaign.id);
      return;
    }

    // Verify channel capability
    const baseChannel = campaign.channel.toLowerCase().startsWith('whatsapp') ? 'whatsapp' : campaign.channel.toLowerCase();
    const channelFlag = `${baseChannel}_enabled`;
    if (org[channelFlag] === 0) {
      console.warn(`[CampaignWorker] Channel '${campaign.channel}' is disabled for client '${org.name}'. Failing campaign '${campaign.name}'.`);
      db.prepare("UPDATE campaigns SET status = 'Failed', updated_at = ? WHERE id = ?").run(now, campaign.id);
      return;
    }

    console.log(`[CampaignWorker] Executing campaign '${campaign.name}' for client '${org.name}' (ID: ${campaign.id}, Channel: ${campaign.channel})...`);

    // 1. Atomically claim this campaign. This protects against overlapping
    // scheduler ticks and double-clicked immediate launches in one or more
    // worker processes.
    const claim = db.prepare(`
      UPDATE campaigns
      SET status = 'Running', sent_at = ?, updated_at = ?
      WHERE id = ? AND status IN ('Draft', 'Scheduled')
    `).run(now, now, campaign.id);
    if (!claim.changes) return;

    // 2. Resolve audience (explicit selection or segment filter) with channel consent suppression
    let explicitIds = [];
    if (campaign.selected_customer_ids_json) {
      try {
        explicitIds = typeof campaign.selected_customer_ids_json === 'string' ? JSON.parse(campaign.selected_customer_ids_json) : campaign.selected_customer_ids_json;
      } catch(e) {}
    }

    const targetAudienceOrgId = campaign.target_client_id || campaign.organization_id;

    let allCandidates = [];
    if (Array.isArray(explicitIds) && explicitIds.length > 0) {
      const placeholders = explicitIds.map(() => '?').join(',');
      allCandidates = db.prepare(`
        SELECT id, name, phone, whatsapp_phone, email, company, city, total_spend, total_orders,
               consent_whatsapp, consent_email, consent_sms, consent_marketing, custom_fields_json
        FROM customers 
        WHERE (organization_id = ? OR organization_id = ?) AND id IN (${placeholders}) AND is_archived = 0
      `).all(campaign.organization_id, targetAudienceOrgId, ...explicitIds);
    } else {
      let query = `
        SELECT id, name, phone, whatsapp_phone, email, company, city, total_spend, total_orders,
               consent_whatsapp, consent_email, consent_sms, consent_marketing, custom_fields_json
        FROM customers 
        WHERE (organization_id = ? OR organization_id = ?) AND is_archived = 0
      `;
      const params = [campaign.organization_id, targetAudienceOrgId];

      if (campaign.audience_filter && campaign.audience_filter.includes('Purchased')) {
        query += ' AND total_orders > 0';
      } else if (campaign.audience_filter && campaign.audience_filter.includes('High-Value')) {
        query += ' AND total_spend >= 5000';
      }

      allCandidates = db.prepare(query).all(...params);
    }

    const consentField = baseChannel === 'email' ? 'consent_email' : (baseChannel === 'sms' ? 'consent_sms' : 'consent_whatsapp');

    const eligibleRecipients = allCandidates.filter(c => {
      const targetAddress = baseChannel === 'email' ? c.email : (c.whatsapp_phone || c.phone);
      const hasOptIn = c[consentField] === 1 || c[consentField] === undefined;
      const hasMarketing = c.consent_marketing === 1 || c.consent_marketing === undefined;
      return !!targetAddress && hasOptIn && hasMarketing;
    });

    const suppressedCount = allCandidates.length - eligibleRecipients.length;

    if (eligibleRecipients.length === 0) {
      console.log(`[CampaignWorker] Campaign '${campaign.name}' has 0 eligible recipients. Marking completed.`);
      db.prepare(`
        UPDATE campaigns 
        SET status = 'Completed', completed_at = ?, audience_count = 0, suppressed_count = ?, sent_count = 0, delivered_count = 0, failed_count = 0, updated_at = ? 
        WHERE id = ?
      `).run(now, suppressedCount, now, campaign.id);
      return;
    }

    const branding = db.prepare('SELECT * FROM branding_settings WHERE organization_id = ?').get(orgId);
    let channelSetting = db.prepare("SELECT * FROM channel_settings WHERE organization_id = ? AND channel = ?").get(orgId, campaign.channel);
    if (!channelSetting) {
      channelSetting = db.prepare("SELECT * FROM channel_settings WHERE channel = ? AND is_enabled = 1 LIMIT 1").get(campaign.channel);
    }

    let sentCount = 0;
    let failedCount = 0;
    // The rate is persisted per campaign and must affect real dispatch, not
    // just the slider in the campaign form. Clamp it to prevent accidental
    // zero/negative values and a pathological multi-day event loop.
    const throttleRate = Math.max(1, Math.min(600, Number(campaign.throttle_rate) || 20));
    const throttleDelayMs = Math.ceil(60000 / throttleRate);

    for (let recipientIndex = 0; recipientIndex < eligibleRecipients.length; recipientIndex++) {
      const r = eligibleRecipients[recipientIndex];
      const targetAddress = baseChannel === 'email' ? r.email : (r.whatsapp_phone || r.phone);
      const jobId = genId('job');
      const msgId = genId('msg');

      // Parse custom fields for interpolation
      let customVars = {};
      try {
        customVars = r.custom_fields_json ? JSON.parse(r.custom_fields_json) : {};
      } catch(e) {}

      let interpolatedBody = campaign.message_body
        .replace(/\{\{name\}\}/g, r.name || 'Valued Customer')
        .replace(/\{\{customer_name\}\}/g, r.name || 'Valued Customer')
        .replace(/\{\{phone\}\}/g, r.phone || '')
        .replace(/\{\{customer_phone\}\}/g, r.phone || '')
        .replace(/\{\{email\}\}/g, r.email || '')
        .replace(/\{\{customer_email\}\}/g, r.email || '')
        .replace(/\{\{company\}\}/g, r.company || '')
        .replace(/\{\{city\}\}/g, r.city || '')
        .replace(/\{\{order_number\}\}/g, 'ORD-BROADCAST')
        .replace(/\{\{order_id\}\}/g, 'ORD-BROADCAST');

      for (const [k, v] of Object.entries(customVars)) {
        interpolatedBody = interpolatedBody.replace(new RegExp(`\\{\\{${k}\\}\\}`, 'g'), String(v));
      }

      db.prepare(`
        INSERT INTO campaign_jobs (id, organization_id, campaign_id, customer_id, recipient_address, channel, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 'processing', ?)
      `).run(jobId, orgId, campaign.id, r.id, targetAddress, campaign.channel, now);

      let dispatchSuccess = false;
      let errorMessage = null;

      try {
        if (campaign.channel === 'whatsapp_meta') {
          // Official Meta WhatsApp Cloud API Dispatch
          let buttons = [];
          if (campaign.interactive_buttons) {
            try {
              buttons = typeof campaign.interactive_buttons === 'string' ? JSON.parse(campaign.interactive_buttons) : campaign.interactive_buttons;
            } catch(e) {}
          }

          const MetaWhatsAppService = require('./metaWhatsAppService');

          if (campaign.template_id && campaign.template_id.trim() && campaign.template_id !== 'custom_freeform') {
            // Official Meta Approved Template Message Dispatch (Global Delivery to Any Number)
            const templateName = campaign.template_id.trim();

            // Fetch live template definition from Meta or cached lookup
            let liveTpl = null;
            try {
              const tplRes = await MetaWhatsAppService.getTemplates(orgId);
              if (tplRes && tplRes.data) {
                liveTpl = tplRes.data.find(t => t.name.toLowerCase() === templateName.toLowerCase());
              }
            } catch (e) {}

            // 1. Resolve Exact Language Code (e.g. 'en' vs 'en_US' vs 'hi')
            const langCode = campaign.template_language || liveTpl?.language || campaign.language || 'en';

            const components = [];

            // 2. Header Component Resolution
            const headerComp = (liveTpl?.components || []).find(c => c.type === 'HEADER');
            if (headerComp) {
              const headerFormat = (headerComp.format || 'IMAGE').toUpperCase();
              let targetMediaUrl = null;

              if (campaign.media_url) {
                const { resolvePublicMediaUrl } = require('./urlHelper');
                targetMediaUrl = resolvePublicMediaUrl(campaign.media_url);
              } else if (headerComp.example?.header_handle?.[0]) {
                targetMediaUrl = headerComp.example.header_handle[0];
              }

              if (headerFormat === 'IMAGE' && targetMediaUrl) {
                components.push({
                  type: 'header',
                  parameters: [{ type: 'image', image: { link: targetMediaUrl } }]
                });
              } else if (headerFormat === 'DOCUMENT' && targetMediaUrl) {
                components.push({
                  type: 'header',
                  parameters: [{ type: 'document', document: { link: targetMediaUrl } }]
                });
              } else if (headerFormat === 'VIDEO' && targetMediaUrl) {
                components.push({
                  type: 'header',
                  parameters: [{ type: 'video', video: { link: targetMediaUrl } }]
                });
              } else if (headerFormat === 'TEXT' && headerComp.text && headerComp.text.includes('{{1}}')) {
                components.push({
                  type: 'header',
                  parameters: [{ type: 'text', text: r.name || org.name || 'Customer' }]
                });
              }
            } else if (campaign.media_url) {
              const { resolvePublicMediaUrl } = require('./urlHelper');
              const fullMediaUrl = resolvePublicMediaUrl(campaign.media_url);
              components.push({
                type: 'header',
                parameters: [{ type: 'image', image: { link: fullMediaUrl } }]
              });
            }

            // 3. Body Parameters: ONLY sent if template body actually contains {{1}}, {{2}}, etc.
            const bodyComp = (liveTpl?.components || []).find(c => c.type === 'BODY');
            const bodyText = bodyComp?.text || campaign.message_body || '';
            const varMatches = bodyText.match(/\{\{(\d+)\}\}/g);

            if (varMatches && varMatches.length > 0) {
              const bodyParams = [];
              varMatches.forEach((m, idx) => {
                let val = r.name || 'Customer';
                if (idx === 0) val = r.name || 'Customer';
                else if (idx === 1) val = r.company || org.name || 'TWENO';
                else if (idx === 2) val = r.city || 'your area';
                else val = String(idx + 1);
                bodyParams.push({ type: 'text', text: String(val) });
              });

              components.push({
                type: 'body',
                parameters: bodyParams
              });
            }

            // 4. Button Parameters (for dynamic URLs)
            const buttonsComp = (liveTpl?.components || []).find(c => c.type === 'BUTTONS');
            if (buttonsComp && buttonsComp.buttons) {
              buttonsComp.buttons.forEach((btn, btnIdx) => {
                if (btn.type === 'URL' && btn.url && btn.url.includes('{{1}}')) {
                  components.push({
                    type: 'button',
                    sub_type: 'url',
                    index: String(btnIdx),
                    parameters: [{ type: 'text', text: r.id || 'cust' }]
                  });
                }
              });
            }

            await MetaWhatsAppService.sendTemplateMessage({
              phone: targetAddress,
              templateName,
              languageCode: langCode,
              components: components.length > 0 ? components : undefined,
              orgId
            });
          } else if (buttons && buttons.length > 0) {
            await MetaWhatsAppService.sendActionButtonsMessage({
              phone: targetAddress,
              text: interpolatedBody,
              footer: branding?.whatsapp_display_name || org.name,
              buttons,
              headerMedia: campaign.media_url,
              orgId
            });
          } else if (campaign.media_url) {
            const { resolvePublicMediaUrl } = require('./urlHelper');
            const fullMediaUrl = resolvePublicMediaUrl(campaign.media_url);
            const isPdf = fullMediaUrl.includes('.pdf') || fullMediaUrl.toLowerCase().includes('pdf');
            const { phoneId, token } = MetaWhatsAppService.getCredentials(orgId);
            
            const fbPayload = {
              messaging_product: 'whatsapp',
              recipient_type: 'individual',
              to: String(targetAddress).replace(/[^0-9]/g, ''),
              type: isPdf ? 'document' : 'image',
              [isPdf ? 'document' : 'image']: {
                link: fullMediaUrl,
                caption: interpolatedBody
              }
            };

            await MetaWhatsAppService.postGraphApi(phoneId, token, fbPayload);
          } else {
            await MetaWhatsAppService.sendTextMessage({
              phone: targetAddress,
              text: interpolatedBody,
              orgId
            });
          }

          dispatchSuccess = true;
        } else if (campaign.channel === 'whatsapp' || campaign.channel === 'whatsapp_waha') {
          // Self-Hosted WAHA Gateway Dispatch (Auto-resolves configured / active session)
          const sessionName = channelSetting?.sender_identity || process.env.WAHA_SESSION || 'default';
          let buttons = [];
          if (campaign.interactive_buttons) {
            try {
              buttons = typeof campaign.interactive_buttons === 'string' ? JSON.parse(campaign.interactive_buttons) : campaign.interactive_buttons;
            } catch(e) {}
          }

          // If buttons exist with Call/URL/WhatsApp/Email, format rich action links in message
          let wahaBody = interpolatedBody;
          if (buttons && buttons.length > 0) {
            const actionLines = buttons.map(b => {
              const val = String(b.value || '').trim();
              if (b.type === 'phone' || b.type === 'call') return `[Call] *${b.text}*: tel:${val.startsWith('+') ? val : '+' + val}`;
              if (b.type === 'sms') return `[SMS] *${b.text}*: sms:${val.startsWith('+') ? val : '+' + val}`;
              if (b.type === 'whatsapp') return `[WhatsApp] *${b.text}*: https://wa.me/${val.replace(/[^0-9]/g, '')}`;
              if (b.type === 'url' || b.type === 'link') return `[Link] *${b.text}*: ${val.startsWith('http') ? val : 'https://' + val}`;
              if (b.type === 'email') return `[Email] *${b.text}*: mailto:${val}`;
              if (b.type === 'coupon') return `[Code] *${b.text}*: ${val}`;
              return `*${b.text}*`;
            }).join('\n');
            wahaBody = `${wahaBody}\n\n${actionLines}`;
          }

          if (campaign.media_url) {
            const { resolvePublicMediaUrl } = require('./urlHelper');
            const fullMediaUrl = resolvePublicMediaUrl(campaign.media_url);
            await WhatsAppAdapter.sendMediaMessage({
              session: sessionName,
              chatId: targetAddress,
              fileUrl: fullMediaUrl,
              caption: wahaBody
            });
          } else {
            await WhatsAppAdapter.sendTextMessage({
              session: sessionName,
              chatId: targetAddress,
              text: wahaBody
            });
          }
          dispatchSuccess = true;
        } else if (campaign.channel === 'email') {
          const fromName = campaign.from_name || branding?.email_from_name || org.name;
          const fromAddress = campaign.from_email || branding?.email_from_address || process.env.SMTP_USER;
          const replyToAddress = campaign.reply_to || branding?.email_reply_to || undefined;
          const { resolvePublicMediaUrl } = require('./urlHelper');
          let emailHtmlMedia = '';

          if (campaign.media_url) {
            const fullMediaUrl = resolvePublicMediaUrl(campaign.media_url);
            const isImg = fullMediaUrl.match(/\.(png|jpe?g|gif|webp|svg)(\?|$)/i);
            if (isImg) {
              emailHtmlMedia = `<div style="margin-top: 16px; text-align: center;"><img src="${escapeHtml(fullMediaUrl)}" alt="Attachment" style="max-width: 100%; border-radius: 8px; box-shadow: 0 2px 8px rgba(0,0,0,0.1);" /></div>`;
            } else {
              emailHtmlMedia = `<div style="margin-top: 16px; padding: 12px; background: #F1F5F9; border-radius: 6px;"><a href="${escapeHtml(fullMediaUrl)}" target="_blank" style="color: #2563EB; font-weight: bold; text-decoration: underline;">View / Download Attached Document</a></div>`;
            }
          }

          // Interpolate subject
          let interpolatedSubject = (campaign.subject || campaign.name || 'Campaign Update')
            .replace(/\{\{name\}\}/g, r.name || 'Valued Customer')
            .replace(/\{\{customer_name\}\}/g, r.name || 'Valued Customer')
            .replace(/\{\{phone\}\}/g, r.phone || '')
            .replace(/\{\{email\}\}/g, r.email || '')
            .replace(/\{\{company\}\}/g, r.company || org.name || '')
            .replace(/\{\{city\}\}/g, r.city || '')
            .replace(/\{\{order_number\}\}/g, 'ORD-BROADCAST')
            .replace(/\{\{order_id\}\}/g, 'ORD-BROADCAST');

          for (const [k, v] of Object.entries(customVars)) {
            interpolatedSubject = interpolatedSubject.replace(new RegExp(`\\{\\{${k}\\}\\}`, 'g'), String(v));
          }

          // Interpolate HTML body if visual email builder HTML was provided
          let renderedHtml = '';
          if (campaign.html_content && campaign.html_content.trim().length > 0) {
            renderedHtml = campaign.html_content
              .replace(/\{\{name\}\}/g, escapeHtml(r.name || 'Valued Customer'))
              .replace(/\{\{customer_name\}\}/g, escapeHtml(r.name || 'Valued Customer'))
              .replace(/\{\{phone\}\}/g, escapeHtml(r.phone || ''))
              .replace(/\{\{email\}\}/g, escapeHtml(r.email || ''))
              .replace(/\{\{company\}\}/g, escapeHtml(r.company || org.name || ''))
              .replace(/\{\{city\}\}/g, escapeHtml(r.city || ''))
              .replace(/\{\{order_number\}\}/g, 'ORD-BROADCAST')
              .replace(/\{\{order_id\}\}/g, 'ORD-BROADCAST');

            for (const [k, v] of Object.entries(customVars)) {
              renderedHtml = renderedHtml.replace(new RegExp(`\\{\\{${k}\\}\\}`, 'g'), escapeHtml(String(v)));
            }

            if (emailHtmlMedia) {
              renderedHtml += emailHtmlMedia;
            }
          } else {
            // Standard fallback HTML
            renderedHtml = `
              <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #1E293B; line-height: 1.6;">
                <div style="padding-bottom: 16px; border-bottom: 2px solid #E2E8F0; margin-bottom: 20px;">
                  <h2 style="margin: 0; color: #0F172A;">${escapeHtml(fromName)}</h2>
                </div>
                <div style="font-size: 14px;">
                  ${escapeHtml(interpolatedBody).replace(/\n/g, '<br/>')}
                </div>
                ${emailHtmlMedia}
                ${branding?.email_footer ? `<div style="margin-top: 32px; padding-top: 16px; border-top: 1px solid #E2E8F0; font-size: 11px; color: #64748B;">${escapeHtml(branding.email_footer).replace(/\n/g, '<br/>')}</div>` : ''}
              </div>
            `;
          }

          await EmailService.sendEmail({
            to: targetAddress,
            from: fromAddress ? `${fromName} <${fromAddress}>` : undefined,
            replyTo: replyToAddress,
            subject: interpolatedSubject,
            html: renderedHtml,
            text: campaign.media_url ? `${interpolatedBody}\n\nAttachment: ${resolvePublicMediaUrl(campaign.media_url)}` : interpolatedBody
          });
          dispatchSuccess = true;
        } else if (campaign.channel === 'sms') {
          let smsText = interpolatedBody;
          if (campaign.media_url) {
            const { resolvePublicMediaUrl } = require('./urlHelper');
            const fullMediaUrl = resolvePublicMediaUrl(campaign.media_url);
            smsText = `${interpolatedBody}\n\nMedia: ${fullMediaUrl}`;
          }
          await SMSService.sendSMS({
            to: targetAddress,
            message: smsText
          });
          dispatchSuccess = true;
        } else if (campaign.channel === 'telegram') {
          const TelegramService = require('./telegramService');
          const tgTarget = r.telegram_chat_id || targetAddress;
          if (!tgTarget) throw new Error('Recipient has no linked Telegram chat.');
          if (campaign.media_url) {
            const { resolvePublicMediaUrl } = require('./urlHelper');
            await TelegramService.sendMedia({
              orgId,
              chatId: tgTarget,
              mediaUrl: resolvePublicMediaUrl(campaign.media_url),
              caption: interpolatedBody
            });
          } else {
            await TelegramService.sendMessage({
              orgId,
              chatId: tgTarget,
              text: interpolatedBody
            });
          }
          dispatchSuccess = true;
        } else if (campaign.channel === 'discord') {
          const DiscordService = require('./discordService');
          const dcChannel = r.discord_channel_id || '';
          const dcUser = r.discord_user_id || targetAddress;
          if (!dcChannel && !dcUser) throw new Error('Recipient has no linked Discord contact.');
          if (campaign.media_url) {
            const { resolvePublicMediaUrl } = require('./urlHelper');
            await DiscordService.sendMedia({
              orgId,
              channelId: dcChannel || undefined,
              userId: dcUser || undefined,
              mediaUrl: resolvePublicMediaUrl(campaign.media_url),
              caption: interpolatedBody
            });
          } else {
            await DiscordService.sendMessage({
              orgId,
              channelId: dcChannel || undefined,
              userId: dcUser || undefined,
              content: interpolatedBody
            });
          }
          dispatchSuccess = true;
        }
      } catch (err) {
        dispatchSuccess = false;
        errorMessage = err.message;
      }

      if (dispatchSuccess) {
        sentCount++;
        const sentTime = new Date().toISOString();
        db.prepare(`
          UPDATE campaign_jobs 
          SET status = 'sent', message_id = ?, dispatched_at = ? 
          WHERE id = ?
        `).run(msgId, sentTime, jobId);

        try {
          const custExists = db.prepare('SELECT id FROM customers WHERE id = ?').get(r.id);
          if (custExists) {
            let conv = db.prepare('SELECT id FROM conversations WHERE customer_id = ? AND channel = ? AND organization_id = ?').get(r.id, campaign.channel, orgId);
            if (!conv) {
              const convId = genId('conv');
              db.prepare("INSERT INTO conversations (id, organization_id, customer_id, channel, subject, status, last_message_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?)").run(convId, orgId, r.id, campaign.channel, campaign.name, sentTime, sentTime, sentTime);
              conv = { id: convId };
            }

            db.prepare(`
              INSERT INTO messages (id, organization_id, conversation_id, channel, direction, sender_name, sender_id, recipient_id, content, status, metadata, created_at)
              VALUES (?, ?, ?, ?, 'outbound', ?, ?, ?, ?, 'sent', ?, ?)
            `).run(msgId, orgId, conv.id, campaign.channel, branding?.whatsapp_display_name || org.name, campaign.id, targetAddress, interpolatedBody, JSON.stringify({ campaign_id: campaign.id }), sentTime);

            db.prepare('UPDATE conversations SET last_message_at = ?, updated_at = ? WHERE id = ?').run(sentTime, sentTime, conv.id);
          }
        } catch (e) {
          console.error('[CampaignWorker] Message history record insertion error:', e.message);
        }
      } else {
        failedCount++;
        console.error(`[CampaignWorker] Dispatch failed for recipient '${targetAddress}' (Channel: ${campaign.channel}): ${errorMessage || 'Dispatch failed'}`);
        db.prepare(`
          UPDATE campaign_jobs 
          SET status = 'failed', error_message = ? 
          WHERE id = ?
        `).run(errorMessage || 'Dispatch failed', jobId);
      }

      if (recipientIndex < eligibleRecipients.length - 1) {
        await delay(throttleDelayMs);
      }
    }

    const completedAt = new Date().toISOString();
    const deliveredCount = db.prepare(
      "SELECT COUNT(*) as c FROM campaign_jobs WHERE campaign_id = ? AND status = 'delivered'"
    ).get(campaign.id)?.c || 0;

    const nextRun = nextRecurringRun(campaign.frequency, new Date(completedAt));
    db.prepare(`
      UPDATE campaigns
      SET status = ?, scheduled_at = ?, completed_at = ?, audience_count = ?, suppressed_count = ?, sent_count = ?, delivered_count = ?, failed_count = ?, updated_at = ?
      WHERE id = ?
    `).run(nextRun ? 'Scheduled' : 'Completed', nextRun, completedAt, eligibleRecipients.length, suppressedCount, sentCount, deliveredCount, failedCount, completedAt, campaign.id);

    console.log(`[CampaignWorker] Campaign '${campaign.name}' completed: ${sentCount} sent, ${deliveredCount} delivered, ${suppressedCount} suppressed, ${failedCount} failed.${nextRun ? ` Next run: ${nextRun}` : ''}`);
  }
}

module.exports = CampaignWorker;
