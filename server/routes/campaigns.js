// TWENO — CAMPAIGN ROUTE CONTROLLER
// MULTI-TENANT ISOLATION, CONSENT SUPPRESSION, CHANNEL GUARDS, AND WORKER DISPATCH

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { logAudit } = require('../middleware/auth');
const CampaignWorker = require('../services/campaignWorker');
const { sendSafeError } = require('../utils/logger');

function getChannelCapability(channel) {
  // Providers are not capabilities: Meta and WAHA are both WhatsApp.
  const normalized = String(channel || '').toLowerCase();
  return normalized.startsWith('whatsapp') ? 'whatsapp' : normalized;
}

/**
 * Clean & Sanitize Email HTML to prevent Stored XSS
 */
function sanitizeEmailHtml(rawHtml) {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  let clean = rawHtml;
  // 1. Remove dangerous executable script tags & frames
  clean = clean.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
  clean = clean.replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '');
  clean = clean.replace(/<object\b[^<]*(?:(?!<\/object>)<[^<]*)*<\/object>/gi, '');
  clean = clean.replace(/<embed\b[^<]*(?:(?!<\/embed>)<[^<]*)*<\/embed>/gi, '');
  // 2. Strip inline event handlers (onerror=, onload=, onclick=, etc.)
  clean = clean.replace(/\son[a-zA-Z]+\s*=\s*(?:'[^']*'|"[^"]*"|[^\s>]+)/gi, '');
  // 3. Strip javascript: and vbscript: URLs
  clean = clean.replace(/href\s*=\s*(['"])\s*javascript:[^'"]*\1/gi, 'href="#"');
  clean = clean.replace(/src\s*=\s*(['"])\s*javascript:[^'"]*\1/gi, 'src=""');
  clean = clean.replace(/href\s*=\s*(['"])\s*vbscript:[^'"]*\1/gi, 'href="#"');
  return clean;
}

// Helper: Find campaign by ID with SuperAdmin support
function findCampaign(id, orgId, isSuper) {
  if (isSuper) {
    return db.prepare('SELECT c.*, o.name as client_name, tgt.name as target_client_name FROM campaigns c LEFT JOIN organizations o ON c.organization_id = o.id LEFT JOIN organizations tgt ON c.target_client_id = tgt.id WHERE c.id = ?').get(id);
  }
  return db.prepare('SELECT c.*, o.name as client_name, tgt.name as target_client_name FROM campaigns c LEFT JOIN organizations o ON c.organization_id = o.id LEFT JOIN organizations tgt ON c.target_client_id = tgt.id WHERE c.id = ? AND c.organization_id = ?').get(id, orgId);
}

// 1. List campaigns
router.get('/', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const { channel, status, search, client_id, organization_id } = req.query;

  let query = `
    SELECT c.*, o.name as client_name, tgt.name as target_client_name 
    FROM campaigns c 
    LEFT JOIN organizations o ON c.organization_id = o.id 
    LEFT JOIN organizations tgt ON c.target_client_id = tgt.id
    WHERE 1=1
  `;
  const params = [];

  let filterOrgId = orgId;
  if (isSuper) {
    if (client_id && client_id !== 'all') filterOrgId = client_id;
    else if (organization_id && organization_id !== 'all') filterOrgId = organization_id;
    else if (client_id === 'all' || organization_id === 'all') filterOrgId = null;
  }

  if (filterOrgId) {
    query += ` AND c.organization_id = ?`;
    params.push(filterOrgId);
  }

  if (channel && channel !== 'all') {
    query += ` AND c.channel = ?`;
    params.push(channel);
  }

  if (status && status !== 'all') {
    query += ` AND c.status = ?`;
    params.push(status);
  }

  if (search && search.trim()) {
    query += ` AND c.name LIKE ?`;
    params.push(`%${search.trim()}%`);
  }

  query += ` ORDER BY c.created_at DESC`;

  const campaigns = db.prepare(query).all(...params);
  res.json({ success: true, data: campaigns, organizationName: req.organization?.name });
});

// 1b. Real-Time Channel & Messaging Health Stats (Daily Limit, Streak, Quality, Live Counts)
router.get('/health-stats', (req, res) => {
  try {
    const orgId = req.organizationId;
    const org = req.organization || {};

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayIso = todayStart.toISOString();

    // Real messages sent today from messages table
    const msgSentToday = db.prepare(`
      SELECT COUNT(*) as cnt FROM messages 
      WHERE organization_id = ? AND direction = 'outbound' AND created_at >= ?
    `).get(orgId, todayIso)?.cnt || 0;

    // Real campaign jobs dispatched today
    const jobSentToday = db.prepare(`
      SELECT COUNT(*) as cnt FROM campaign_jobs j
      LEFT JOIN messages m ON m.id = j.message_id
      WHERE j.organization_id = ? AND lower(j.status) IN ('sent', 'delivered', 'read')
        AND (j.dispatched_at >= ? OR j.created_at >= ?) AND m.id IS NULL
    `).get(orgId, todayIso, todayIso)?.cnt || 0;

    const totalSentToday = msgSentToday + jobSentToday;

    // Real daily limit based on organization quota or default
    const maxMonthly = org.max_monthly_messages || 60000;
    const dailyLimit = Math.max(1000, Math.round(maxMonthly / 30));
    const usagePercent = Math.min(100, Math.round((totalSentToday / dailyLimit) * 100));

    let tierLabel = 'Tier 1 Active';
    if (dailyLimit >= 100000) tierLabel = 'Unlimited Enterprise';
    else if (dailyLimit >= 10000) tierLabel = 'Tier 3 Active';
    else if (dailyLimit >= 2000) tierLabel = 'Tier 2 Active';

    // Real Streak Calculation: Group outbound activity by date in past 30 days
    const pastMsgDates = db.prepare(`
      SELECT DISTINCT substr(created_at, 1, 10) as msg_date 
      FROM messages 
      WHERE organization_id = ? AND direction = 'outbound' 
      ORDER BY msg_date DESC 
      LIMIT 30
    `).all(orgId).map(r => r.msg_date);

    const pastJobDates = db.prepare(`
      SELECT DISTINCT substr(created_at, 1, 10) as job_date 
      FROM campaign_jobs 
      WHERE organization_id = ? AND status IN ('Sent', 'Delivered', 'Read') 
      ORDER BY job_date DESC 
      LIMIT 30
    `).all(orgId).map(r => r.job_date);

    const allActiveDates = new Set([...pastMsgDates, ...pastJobDates]);

    let streakDays = 0;
    const checkDate = new Date();
    const todayStr = checkDate.toISOString().slice(0, 10);
    if (allActiveDates.has(todayStr)) {
      streakDays++;
    }

    for (let i = 1; i < 30; i++) {
      const prev = new Date();
      prev.setDate(prev.getDate() - i);
      const dStr = prev.toISOString().slice(0, 10);
      if (allActiveDates.has(dStr)) {
        streakDays++;
      } else {
        break;
      }
    }

    // Real Quality Rating & Channel Connection status
    const waChannel = db.prepare(`
      SELECT * FROM channel_settings 
      WHERE organization_id = ? AND (channel = 'whatsapp' OR channel = 'whatsapp_meta' OR channel = 'whatsapp_waha')
    `).get(orgId);

    const recent24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const recentStats = db.prepare(`
      SELECT 
        SUM(CASE WHEN status IN ('Sent', 'Delivered', 'Read') THEN 1 ELSE 0 END) as delivered,
        SUM(CASE WHEN status = 'Failed' THEN 1 ELSE 0 END) as failed,
        COUNT(*) as total
      FROM campaign_jobs 
      WHERE organization_id = ? AND created_at >= ?
    `).get(orgId, recent24h);

    const totalRecent = (recentStats?.total || 0);
    const failedRecent = (recentStats?.failed || 0);
    const failureRate = totalRecent > 0 ? (failedRecent / totalRecent) * 100 : 0;

    let qualityRating = 'High Quality';
    let qualityBadgeClass = 'success';
    let phoneStatus = waChannel?.status === 'active' || waChannel?.is_enabled === 1 ? 'Connected' : (waChannel ? 'Disconnected' : 'Not Configured');

    if (failureRate > 15) {
      qualityRating = 'Low Quality';
      qualityBadgeClass = 'danger';
    } else if (failureRate > 5) {
      qualityRating = 'Medium Quality';
      qualityBadgeClass = 'warning';
    } else if (!waChannel && org.whatsapp_enabled !== 1) {
      qualityRating = 'Channel Inactive';
      qualityBadgeClass = 'neutral';
      phoneStatus = 'Inactive';
    }

    res.json({
      success: true,
      data: {
        sent_today: totalSentToday,
        daily_limit: dailyLimit,
        usage_percent: usagePercent,
        tier_label: tierLabel,
        streak_days: streakDays,
        quality_rating: qualityRating,
        quality_badge_class: qualityBadgeClass,
        phone_status: phoneStatus
      }
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to fetch campaign health stats', 500);
  }
});

// 2. Single campaign detail
router.get('/:id', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const camp = findCampaign(req.params.id, orgId, isSuper);

  if (!camp) return res.status(404).json({ success: false, error: 'Campaign not found' });

  const jobs = db.prepare('SELECT * FROM campaign_jobs WHERE campaign_id = ? ORDER BY created_at DESC LIMIT 100').all(camp.id);

  res.json({ success: true, data: { ...camp, jobs }, organizationName: req.organization?.name });
});

// 3. Dynamic Audience Preview with Strict Tenant Scoping & Channel-Level Consent Suppression
router.post('/audience-preview', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const { channel = 'whatsapp', filter_type = 'all', min_spend = 0, days = 30, city, tag_id, selected_customer_ids, client_id, organization_id } = req.body;

  const targetOrgId = (isSuper && (client_id || organization_id)) ? (client_id || organization_id) : orgId;

  // Verify channel capability
  const org = req.organization || db.prepare('SELECT * FROM organizations WHERE id = ?').get(targetOrgId) || {};
  const baseChannel = getChannelCapability(channel);
  const flagName = `${baseChannel}_enabled`;
  const isChannelEnabled = org[flagName] === 1 || org[flagName] === undefined || org[flagName] === null;
  if (!isChannelEnabled) {
    return res.status(403).json({
      success: false,
      error: `Channel '${channel.toUpperCase()}' is disabled for organization '${org.name || targetOrgId}'.`,
      code: 'CHANNEL_DISABLED'
    });
  }

  let baseQuery = `
    SELECT c.id, c.name, c.phone, c.whatsapp_phone, c.email, c.city, c.company, c.total_spend, c.total_orders, c.last_purchase_at,
           c.consent_whatsapp, c.consent_email, c.consent_sms, c.consent_marketing
    FROM customers c
    LEFT JOIN customer_tags ct ON c.id = ct.customer_id
    WHERE c.organization_id = ? AND c.is_archived = 0
  `;
  const params = [targetOrgId];

  if (Array.isArray(selected_customer_ids) && selected_customer_ids.length > 0) {
    baseQuery += ` AND c.id IN (${selected_customer_ids.map(() => '?').join(',')})`;
    params.push(...selected_customer_ids);
  } else if (filter_type === 'purchased') {
    baseQuery += ` AND c.total_orders > 0`;
  } else if (filter_type === 'high_value') {
    baseQuery += ` AND c.total_spend >= ?`;
    params.push(parseFloat(min_spend || 5000));
  } else if (filter_type === 'recent_buyers') {
    const cutoff = new Date(Date.now() - (parseInt(days, 10) * 86400000)).toISOString();
    baseQuery += ` AND c.last_purchase_at >= ?`;
    params.push(cutoff);
  } else if (filter_type === 'inactive_90_days') {
    const cutoff = new Date(Date.now() - (90 * 86400000)).toISOString();
    baseQuery += ` AND (c.last_purchase_at IS NULL OR c.last_purchase_at < ?)`;
    params.push(cutoff);
  } else if (filter_type === 'city' && city) {
    baseQuery += ` AND c.city LIKE ?`;
    params.push(`%${city.trim()}%`);
  } else if (filter_type === 'tag' && tag_id) {
    baseQuery += ` AND ct.tag_id = ?`;
    params.push(tag_id);
  }

  baseQuery += ` GROUP BY c.id ORDER BY c.total_spend DESC LIMIT 500`;

  const customers = db.prepare(baseQuery).all(...params);

  // Apply Channel-level Consent Suppression
  const eligible = [];
  const suppressed = [];

  customers.forEach(c => {
    let hasConsent = true;
    let suppressReason = null;

    if (c.consent_marketing === 0) {
      hasConsent = false;
      suppressReason = 'Opted out of all marketing broadcasts';
    } else if (baseChannel === 'whatsapp' && c.consent_whatsapp === 0) {
      hasConsent = false;
      suppressReason = 'Opted out of WhatsApp messages';
    } else if (baseChannel === 'email' && c.consent_email === 0) {
      hasConsent = false;
      suppressReason = 'Opted out of Email broadcasts';
    } else if (baseChannel === 'sms' && c.consent_sms === 0) {
      hasConsent = false;
      suppressReason = 'Opted out of SMS alerts';
    }

    if (baseChannel === 'whatsapp' && !c.phone && !c.whatsapp_phone) {
      hasConsent = false;
      suppressReason = 'Missing phone number';
    } else if (baseChannel === 'email' && !c.email) {
      hasConsent = false;
      suppressReason = 'Missing email address';
    } else if (baseChannel === 'sms' && !c.phone) {
      hasConsent = false;
      suppressReason = 'Missing phone number for SMS';
    }

    if (hasConsent) {
      eligible.push(c);
    } else {
      suppressed.push({ ...c, suppress_reason: suppressReason });
    }
  });

  res.json({
    success: true,
    total_matched: customers.length,
    audience_count: eligible.length,
    eligible_count: eligible.length,
    suppressed_count: suppressed.length,
    // Existing recipient manager consumes complete lists. The dedicated
    // pagination endpoint below is the scalable integration for new clients.
    eligible_recipients: eligible,
    suppressed_recipients: suppressed,
    eligible_sample: eligible.slice(0, 10),
    suppressed_sample: suppressed.slice(0, 10),
    channel: baseChannel
  });
});

// 4. Create Campaign
router.post('/', (req, res) => {
  const orgId = req.organizationId || req.user?.organization_id || 'org-primary';
  const isSuper = req.isSuperAdmin;
  const {
    name, channel = 'whatsapp', audience_filter, audience_count = 0, suppressed_count = 0,
    message_body, media_url, interactive_buttons, scheduled_at,
    frequency = 'once', target_client_id, throttle_rate = 20,
    selected_customer_ids = [], status: explicitStatus,
    subject, html_content, visual_design_json, from_name, from_email, reply_to, preview_text, provider, template_id, template_language
  } = req.body;

  const targetOrgId = (isSuper && target_client_id) ? target_client_id : orgId;

  const finalMessageBody = message_body || subject || (channel === 'email' ? 'Email Campaign' : '');
  if (!name || !finalMessageBody) {
    return res.status(400).json({ success: false, error: 'Campaign name and message/content are required' });
  }

  // Verify channel capability
  const org = req.organization || db.prepare('SELECT * FROM organizations WHERE id = ?').get(targetOrgId) || {};
  const flagName = `${getChannelCapability(channel)}_enabled`;
  const isChannelEnabled = org[flagName] === 1 || org[flagName] === undefined || org[flagName] === null;
  if (!isChannelEnabled) {
    return res.status(403).json({
      success: false,
      error: `Channel '${channel.toUpperCase()}' is disabled for organization '${org.name || targetOrgId}'.`,
      code: 'CHANNEL_DISABLED'
    });
  }

  const id = 'camp-' + Date.now();
  const now = new Date().toISOString();
  const status = explicitStatus || (scheduled_at ? 'Scheduled' : 'Draft');
  const selectedJson = Array.isArray(selected_customer_ids) && selected_customer_ids.length > 0 ? JSON.stringify(selected_customer_ids) : null;
  const cleanHtml = html_content ? sanitizeEmailHtml(html_content) : null;
  const visualJsonStr = visual_design_json ? (typeof visual_design_json === 'object' ? JSON.stringify(visual_design_json) : visual_design_json) : null;

  try {
    db.prepare(`
      INSERT INTO campaigns (
        id, organization_id, name, channel, status, audience_filter, audience_count, suppressed_count,
        message_body, media_url, interactive_buttons, scheduled_at, frequency, target_client_id, throttle_rate,
        selected_customer_ids_json, subject, html_content, visual_design_json, from_name, from_email, reply_to, preview_text, provider, template_id, template_language,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, targetOrgId, name.trim(), channel, status,
      audience_filter || 'All Eligible Customers',
      parseInt(audience_count, 10) || 0,
      parseInt(suppressed_count, 10) || 0,
      finalMessageBody.trim(),
      media_url || null,
      interactive_buttons ? (typeof interactive_buttons === 'object' ? JSON.stringify(interactive_buttons) : interactive_buttons) : null,
      scheduled_at || null,
      frequency || 'once',
      target_client_id || null,
      parseInt(throttle_rate, 10) || 20,
      selectedJson,
      subject ? subject.trim() : null,
      cleanHtml,
      visualJsonStr,
      from_name ? from_name.trim() : null,
      from_email ? from_email.trim() : null,
      reply_to ? reply_to.trim() : null,
      preview_text ? preview_text.trim() : null,
      provider || null,
      template_id || null,
      template_language || null,
      now, now
    );

    logAudit(req, 'CREATE', 'CAMPAIGN', id, `Created campaign '${name}' (${channel})`);

    res.status(201).json({
      success: true,
      message: 'Campaign created successfully',
      id,
      data: {
        id,
        name: name.trim(),
        channel,
        subject: subject ? subject.trim() : null,
        from_name: from_name ? from_name.trim() : null,
        from_email: from_email ? from_email.trim() : null,
        reply_to: reply_to ? reply_to.trim() : null,
        html_content: cleanHtml
      }
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to create campaign', 500);
  }
});

// 5. Edit Campaign
router.put('/:id', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const {
    name, channel, audience_filter, audience_count, suppressed_count,
    message_body, media_url, interactive_buttons, scheduled_at,
    frequency, target_client_id, throttle_rate, selected_customer_ids,
    subject, html_content, visual_design_json, from_name, from_email, reply_to, preview_text, provider, template_id, template_language
  } = req.body;

  const camp = findCampaign(req.params.id, orgId, isSuper);
  if (!camp) return res.status(404).json({ success: false, error: 'Campaign not found' });

  if (camp.status === 'Running') {
    return res.status(400).json({ success: false, error: 'Cannot edit a currently running campaign' });
  }

  const now = new Date().toISOString();
  const selectedJson = Array.isArray(selected_customer_ids) ? (selected_customer_ids.length > 0 ? JSON.stringify(selected_customer_ids) : null) : camp.selected_customer_ids_json;
  const cleanHtml = html_content !== undefined ? (html_content ? sanitizeEmailHtml(html_content) : null) : camp.html_content;
  const visualJsonStr = visual_design_json !== undefined ? (visual_design_json ? (typeof visual_design_json === 'object' ? JSON.stringify(visual_design_json) : visual_design_json) : null) : camp.visual_design_json;

  try {
    db.prepare(`
      UPDATE campaigns SET 
        name = COALESCE(?, name),
        channel = COALESCE(?, channel),
        audience_filter = COALESCE(?, audience_filter),
        audience_count = COALESCE(?, audience_count),
        suppressed_count = COALESCE(?, suppressed_count),
        message_body = COALESCE(?, message_body),
        media_url = COALESCE(?, media_url),
        interactive_buttons = COALESCE(?, interactive_buttons),
        scheduled_at = ?,
        frequency = COALESCE(?, frequency),
        target_client_id = COALESCE(?, target_client_id),
        throttle_rate = COALESCE(?, throttle_rate),
        selected_customer_ids_json = ?,
        subject = COALESCE(?, subject),
        html_content = ?,
        visual_design_json = ?,
        from_name = COALESCE(?, from_name),
        from_email = COALESCE(?, from_email),
        reply_to = COALESCE(?, reply_to),
        preview_text = COALESCE(?, preview_text),
        provider = COALESCE(?, provider),
        template_id = COALESCE(?, template_id),
        template_language = COALESCE(?, template_language),
        updated_at = ?
      WHERE id = ? AND organization_id = ?
    `).run(
      name ? name.trim() : null,
      channel || null,
      audience_filter || null,
      audience_count !== undefined ? parseInt(audience_count, 10) : null,
      suppressed_count !== undefined ? parseInt(suppressed_count, 10) : null,
      message_body ? message_body.trim() : null,
      media_url !== undefined ? media_url : camp.media_url,
      interactive_buttons ? (typeof interactive_buttons === 'object' ? JSON.stringify(interactive_buttons) : interactive_buttons) : null,
      scheduled_at !== undefined ? (scheduled_at || null) : camp.scheduled_at,
      frequency || null,
      target_client_id || null,
      throttle_rate ? parseInt(throttle_rate, 10) : null,
      selectedJson,
      subject !== undefined ? (subject ? subject.trim() : null) : null,
      cleanHtml,
      visualJsonStr,
      from_name !== undefined ? (from_name ? from_name.trim() : null) : null,
      from_email !== undefined ? (from_email ? from_email.trim() : null) : null,
      reply_to !== undefined ? (reply_to ? reply_to.trim() : null) : null,
      preview_text !== undefined ? (preview_text ? preview_text.trim() : null) : null,
      provider || null,
      template_id || null,
      template_language || null,
      now,
      camp.id,
      camp.organization_id
    );

    logAudit(req, 'UPDATE', 'CAMPAIGN', camp.id, `Updated campaign '${name || camp.name}'`);

    res.json({ success: true, message: 'Campaign updated successfully' });
  } catch (err) {
    sendSafeError(res, err, 'Failed to update campaign', 500);
  }
});

// 6. Launch or Schedule campaign
router.post('/:id/schedule', async (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const { scheduled_at } = req.body;

  const camp = findCampaign(req.params.id, orgId, isSuper);
  if (!camp) return res.status(404).json({ success: false, error: 'Campaign not found' });

  const flagName = `${getChannelCapability(camp.channel)}_enabled`;
  if (req.organization[flagName] === 0) {
    return res.status(403).json({
      success: false,
      error: `Cannot launch campaign: Channel '${camp.channel.toUpperCase()}' is disabled for organization '${req.organization.name}'.`,
      code: 'CHANNEL_DISABLED'
    });
  }

  const now = new Date().toISOString();
  const isImmediate = !scheduled_at || new Date(scheduled_at) <= new Date();

  if (isImmediate) {
    CampaignWorker.executeCampaign(camp).catch(err => {
      console.error('[Campaigns] Immediate execution error:', err.message);
    });

    logAudit(req, 'LAUNCH', 'CAMPAIGN', camp.id, `Launched immediate campaign '${camp.name}'`);
    res.json({ success: true, message: `Campaign '${camp.name}' launched into execution queue` });
  } else {
    db.prepare(`
      UPDATE campaigns 
      SET status = 'Scheduled', scheduled_at = ?, updated_at = ? 
      WHERE id = ? AND organization_id = ?
    `).run(scheduled_at, now, camp.id, camp.organization_id);

    logAudit(req, 'SCHEDULE', 'CAMPAIGN', camp.id, `Scheduled campaign '${camp.name}' for ${scheduled_at}`);
    res.json({ success: true, message: `Campaign scheduled for ${scheduled_at}` });
  }
});

// 7. Duplicate campaign
router.post('/:id/duplicate', (req, res) => {
  const orgId = req.organizationId || req.user?.organization_id || 'org-primary';
  const isSuper = req.isSuperAdmin;
  const camp = findCampaign(req.params.id, orgId, isSuper);
  if (!camp) return res.status(404).json({ success: false, error: 'Campaign not found' });

  const id = 'camp-' + Date.now();
  const now = new Date().toISOString();
  const newName = `${camp.name} (Copy)`;

  db.prepare(`
    INSERT INTO campaigns (
      id, organization_id, name, channel, status, audience_filter, audience_count, suppressed_count,
      message_body, media_url, interactive_buttons, frequency, target_client_id, throttle_rate, selected_customer_ids_json,
      subject, html_content, visual_design_json, from_name, from_email, reply_to, preview_text, provider, template_id,
      scheduled_at, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, 'Draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
  `).run(
    id, camp.organization_id, newName, camp.channel, camp.audience_filter, camp.audience_count, camp.suppressed_count,
    camp.message_body, camp.media_url, camp.interactive_buttons, camp.frequency || 'once', camp.target_client_id || null,
    camp.throttle_rate || 20, camp.selected_customer_ids_json || null,
    camp.subject || null, camp.html_content || null, camp.visual_design_json || null,
    camp.from_name || null, camp.from_email || null, camp.reply_to || null, camp.preview_text || null, camp.provider || null, camp.template_id || null,
    now, now
  );

  logAudit(req, 'DUPLICATE', 'CAMPAIGN', id, `Duplicated campaign from ${camp.name}`);

  res.status(201).json({
    success: true,
    message: 'Campaign duplicated successfully',
    id,
    data: {
      id,
      name: newName,
      channel: camp.channel,
      subject: camp.subject,
      from_name: camp.from_name,
      from_email: camp.from_email
    }
  });
});

// 8. Toggle Pause
router.post('/:id/toggle-pause', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const camp = findCampaign(req.params.id, orgId, isSuper);
  if (!camp) return res.status(404).json({ success: false, error: 'Campaign not found' });

  const newStatus = camp.status === 'Paused' ? 'Scheduled' : 'Paused';
  db.prepare('UPDATE campaigns SET status = ?, updated_at = ? WHERE id = ? AND organization_id = ?').run(newStatus, new Date().toISOString(), camp.id, camp.organization_id);

  logAudit(req, 'UPDATE', 'CAMPAIGN', camp.id, `Changed campaign status to ${newStatus}`);

  res.json({ success: true, message: `Campaign ${newStatus.toLowerCase()} successfully`, status: newStatus });
});

// 9. Cancel Campaign
router.post('/:id/cancel', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const camp = findCampaign(req.params.id, orgId, isSuper);
  if (!camp) return res.status(404).json({ success: false, error: 'Campaign not found' });

  db.prepare("UPDATE campaigns SET status = 'Cancelled', updated_at = ? WHERE id = ? AND organization_id = ?").run(new Date().toISOString(), camp.id, camp.organization_id);
  db.prepare("UPDATE campaign_jobs SET status = 'Cancelled' WHERE campaign_id = ? AND organization_id = ? AND status = 'Pending'").run(camp.id, camp.organization_id);
  logAudit(req, 'CANCEL', 'CAMPAIGN', camp.id, `Cancelled campaign ${camp.name}`);

  res.json({ success: true, message: 'Campaign cancelled successfully' });
});

// 10. Delete Campaign
router.delete('/:id', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const camp = findCampaign(req.params.id, orgId, isSuper);
  if (!camp) return res.status(404).json({ success: false, error: 'Campaign not found' });

  db.prepare('DELETE FROM campaign_jobs WHERE campaign_id = ? AND organization_id = ?').run(camp.id, camp.organization_id);
  db.prepare('DELETE FROM campaigns WHERE id = ? AND organization_id = ?').run(camp.id, camp.organization_id);
  logAudit(req, 'DELETE', 'CAMPAIGN', camp.id, `Deleted campaign ${camp.name}`);

  res.json({ success: true, message: 'Campaign deleted successfully' });
});

// 10a. Batch Delete Campaigns
router.post('/batch-delete', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500 || ids.some(id => typeof id !== 'string' || !id.trim())) {
    return res.status(400).json({ success: false, error: 'Provide between 1 and 500 valid campaign IDs for batch deletion' });
  }

  const placeholders = ids.map(() => '?').join(',');
  if (isSuper) {
    db.prepare(`DELETE FROM campaign_jobs WHERE campaign_id IN (${placeholders})`).run(...ids);
    const result = db.prepare(`DELETE FROM campaigns WHERE id IN (${placeholders})`).run(...ids);
    logAudit(req, 'BATCH_DELETE', 'CAMPAIGN', null, `Batch deleted ${result.changes} campaign(s)`);
    return res.json({ success: true, message: `Successfully deleted ${result.changes} campaign(s)` });
  } else {
    db.prepare(`DELETE FROM campaign_jobs WHERE organization_id = ? AND campaign_id IN (${placeholders})`).run(orgId, ...ids);
    const result = db.prepare(`DELETE FROM campaigns WHERE organization_id = ? AND id IN (${placeholders})`).run(orgId, ...ids);
    logAudit(req, 'BATCH_DELETE', 'CAMPAIGN', null, `Batch deleted ${result.changes} campaign(s)`);
    return res.json({ success: true, message: `Successfully deleted ${result.changes} campaign(s)` });
  }
});

// 11. Export Campaign Report to CSV
router.get('/:id/export', (req, res) => {
  const orgId = req.organizationId;
  const camp = db.prepare('SELECT * FROM campaigns WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!camp) return res.status(404).json({ success: false, error: 'Campaign not found' });

  const jobs = db.prepare('SELECT * FROM campaign_jobs WHERE campaign_id = ? AND organization_id = ?').all(camp.id, orgId);

  let csv = 'Job ID,Customer ID,Recipient Address,Channel,Status,Message ID,Dispatched At,Delivered At,Error Message\n';
  jobs.forEach(j => {
    csv += `"${j.id}","${j.customer_id}","${j.recipient_address}","${j.channel}","${j.status}","${j.message_id || ''}","${j.dispatched_at || ''}","${j.delivered_at || ''}","${j.error_message || ''}"\n`;
  });

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="campaign-${camp.id}-report.csv"`);
  res.send(csv);
});

module.exports = router;
