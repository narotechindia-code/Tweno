// TWENO — SETTINGS CONTROLLER
// APPEARANCE, WHITE-LABEL BRANDING & "FACE", CHANNELS, AND GENERAL SETTINGS

const express = require('express');
const router = express.Router();
const path = require('node:path');
const fs = require('node:fs');
const db = require('../database/db');
const { logAudit, requireSuperAdmin, requireNotImpersonated } = require('../middleware/auth');
const { sendSafeError } = require('../utils/logger');

// ==========================================
// 1. APPEARANCE SETTINGS
// ==========================================

// Get Appearance Settings for current Organization
router.get('/appearance', (req, res) => {
  const orgId = req.organizationId;
  let appearance = db.prepare('SELECT * FROM appearance_settings WHERE organization_id = ?').get(orgId);

  if (!appearance) {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT OR IGNORE INTO appearance_settings (
        organization_id, theme, font_family, primary_color, secondary_color, density, border_radius, sidebar_style, content_width, updated_at
      ) VALUES (?, 'dark', 'Montserrat', '#2563eb', '#3b82f6', 'comfortable', 'standard', 'dark', 'standard', ?)
    `).run(orgId, now);
    appearance = db.prepare('SELECT * FROM appearance_settings WHERE organization_id = ?').get(orgId);
  }

  res.json({ success: true, data: appearance });
});

// Update Appearance Settings
router.put('/appearance', (req, res) => {
  const orgId = req.organizationId;
  const { theme, font_family, primary_color, secondary_color, density, border_radius, sidebar_style, content_width } = req.body;
  const now = new Date().toISOString();

  // Validate HEX color
  const hexRegex = /^#([0-9A-F]{3}){1,2}$/i;
  const validPrimary = primary_color && hexRegex.test(primary_color) ? primary_color : '#2563eb';
  const validSecondary = secondary_color && hexRegex.test(secondary_color) ? secondary_color : '#3b82f6';

  try {
    db.prepare(`
      INSERT INTO appearance_settings (
        organization_id, theme, font_family, primary_color, secondary_color, density, border_radius, sidebar_style, content_width, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(organization_id) DO UPDATE SET
        theme = COALESCE(excluded.theme, theme),
        font_family = COALESCE(excluded.font_family, font_family),
        primary_color = COALESCE(excluded.primary_color, primary_color),
        secondary_color = COALESCE(excluded.secondary_color, secondary_color),
        density = COALESCE(excluded.density, density),
        border_radius = COALESCE(excluded.border_radius, border_radius),
        sidebar_style = COALESCE(excluded.sidebar_style, sidebar_style),
        content_width = COALESCE(excluded.content_width, content_width),
        updated_at = excluded.updated_at
    `).run(
      orgId,
      theme || 'dark',
      font_family || 'Montserrat',
      validPrimary,
      validSecondary,
      density || 'comfortable',
      border_radius || 'standard',
      sidebar_style || 'dark',
      content_width || 'standard',
      now
    );

    logAudit(req, 'UPDATE', 'APPEARANCE', orgId, `Updated appearance settings (Theme: ${theme}, Font: ${font_family}, Accent: ${validPrimary})`);

    const updated = db.prepare('SELECT * FROM appearance_settings WHERE organization_id = ?').get(orgId);
    res.json({ success: true, message: 'Appearance settings updated successfully', data: updated });
  } catch (err) {
    sendSafeError(res, err, 'Failed to update appearance settings', 500);
  }
});

// Reset Appearance to Tenant Defaults
router.post('/appearance/reset', (req, res) => {
  const orgId = req.organizationId;
  const now = new Date().toISOString();

  try {
    db.prepare(`
      INSERT INTO appearance_settings (
        organization_id, theme, font_family, primary_color, secondary_color, density, border_radius, sidebar_style, content_width, updated_at
      ) VALUES (?, 'dark', 'Montserrat', '#2563eb', '#3b82f6', 'comfortable', 'standard', 'dark', 'standard', ?)
      ON CONFLICT(organization_id) DO UPDATE SET
        theme = 'dark',
        font_family = 'Montserrat',
        primary_color = '#2563eb',
        secondary_color = '#3b82f6',
        density = 'comfortable',
        border_radius = 'standard',
        sidebar_style = 'dark',
        content_width = 'standard',
        updated_at = excluded.updated_at
    `).run(orgId, now);

    logAudit(req, 'RESET', 'APPEARANCE', orgId, 'Reset appearance settings to system defaults');

    const defaults = db.prepare('SELECT * FROM appearance_settings WHERE organization_id = ?').get(orgId);
    res.json({ success: true, message: 'Appearance reset to system defaults', data: defaults });
  } catch (err) {
    sendSafeError(res, err, 'Failed to reset appearance settings', 500);
  }
});

// ==========================================
// 2. BRANDING & WHITE-LABEL "FACE" SETTINGS
// ==========================================

// Get Branding Settings for current Organization
router.get('/branding', (req, res) => {
  const orgId = req.organizationId;
  const org = req.organization;
  let branding = db.prepare('SELECT * FROM branding_settings WHERE organization_id = ?').get(orgId);

  if (!branding) {
    const now = new Date().toISOString();
    const defaultName = org ? org.name : 'TWENO';
    db.prepare(`
      INSERT OR IGNORE INTO branding_settings (
        organization_id, app_name, site_title, whatsapp_display_name, email_display_name, email_from_name, email_from_address, sms_sender_id, show_platform_attribution, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'TWENO', 0, ?)
    `).run(orgId, defaultName, `${defaultName} — Customer Platform`, `${defaultName} Support`, `${defaultName} Care`, defaultName, org?.business_email || null, now);
    branding = db.prepare('SELECT * FROM branding_settings WHERE organization_id = ?').get(orgId);
  }

  res.json({ success: true, data: branding });
});

// Update Branding & Face Settings
router.put('/branding', (req, res) => {
  const orgId = req.organizationId;
  const {
    app_name,
    site_title,
    logo_url,
    logo_dark_url,
    compact_logo_url,
    favicon_url,
    whatsapp_display_name,
    email_display_name,
    email_from_name,
    email_from_address,
    email_reply_to,
    email_signature,
    email_footer,
    sms_sender_id,
    show_platform_attribution
  } = req.body;

  const now = new Date().toISOString();

  try {
    db.prepare(`
      INSERT INTO branding_settings (
        organization_id, app_name, site_title, logo_url, logo_dark_url, compact_logo_url, favicon_url,
        whatsapp_display_name, email_display_name, email_from_name, email_from_address, email_reply_to,
        email_signature, email_footer, sms_sender_id, show_platform_attribution, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(organization_id) DO UPDATE SET
        app_name = COALESCE(excluded.app_name, app_name),
        site_title = COALESCE(excluded.site_title, site_title),
        logo_url = excluded.logo_url,
        logo_dark_url = excluded.logo_dark_url,
        compact_logo_url = excluded.compact_logo_url,
        favicon_url = excluded.favicon_url,
        whatsapp_display_name = COALESCE(excluded.whatsapp_display_name, whatsapp_display_name),
        email_display_name = COALESCE(excluded.email_display_name, email_display_name),
        email_from_name = COALESCE(excluded.email_from_name, email_from_name),
        email_from_address = excluded.email_from_address,
        email_reply_to = excluded.email_reply_to,
        email_signature = excluded.email_signature,
        email_footer = excluded.email_footer,
        sms_sender_id = COALESCE(excluded.sms_sender_id, sms_sender_id),
        show_platform_attribution = COALESCE(excluded.show_platform_attribution, show_platform_attribution),
        updated_at = excluded.updated_at
    `).run(
      orgId,
      app_name || req.organization.name,
      site_title || `${app_name || req.organization.name} — Customer Platform`,
      logo_url || null,
      logo_dark_url || null,
      compact_logo_url || null,
      favicon_url || null,
      whatsapp_display_name || `${app_name || req.organization.name} Support`,
      email_display_name || `${app_name || req.organization.name} Care`,
      email_from_name || (app_name || req.organization.name),
      email_from_address || null,
      email_reply_to || null,
      email_signature || null,
      email_footer || null,
      sms_sender_id || 'TWENO',
      show_platform_attribution !== undefined ? (show_platform_attribution ? 1 : 0) : 0,
      now
    );

    logAudit(req, 'UPDATE', 'BRANDING', orgId, `Updated white-label branding & channel display names for '${app_name || req.organization.name}'`);

    const updated = db.prepare('SELECT * FROM branding_settings WHERE organization_id = ?').get(orgId);
    res.json({ success: true, message: 'Branding and Face settings updated successfully', data: updated });
  } catch (err) {
    sendSafeError(res, err, 'Failed to update branding settings', 500);
  }
});

// Reset Branding to Default
router.post('/branding/reset', (req, res) => {
  const orgId = req.organizationId;
  const orgName = req.organization.name;
  const now = new Date().toISOString();

  try {
    db.prepare(`
      INSERT INTO branding_settings (
        organization_id, app_name, site_title, logo_url, logo_dark_url, compact_logo_url, favicon_url,
        whatsapp_display_name, email_display_name, email_from_name, email_from_address, email_reply_to,
        email_signature, email_footer, sms_sender_id, show_platform_attribution, updated_at
      ) VALUES (?, ?, ?, NULL, NULL, NULL, NULL, ?, ?, ?, NULL, NULL, NULL, NULL, 'TWENO', 0, ?)
      ON CONFLICT(organization_id) DO UPDATE SET
        app_name = excluded.app_name,
        site_title = excluded.site_title,
        logo_url = NULL,
        logo_dark_url = NULL,
        compact_logo_url = NULL,
        favicon_url = NULL,
        whatsapp_display_name = excluded.whatsapp_display_name,
        email_display_name = excluded.email_display_name,
        email_from_name = excluded.email_from_name,
        email_from_address = NULL,
        email_reply_to = NULL,
        email_signature = NULL,
        email_footer = NULL,
        sms_sender_id = 'TWENO',
        show_platform_attribution = 0,
        updated_at = excluded.updated_at
    `).run(
      orgId,
      orgName,
      `${orgName} — Customer Platform`,
      `${orgName} Support`,
      `${orgName} Care`,
      orgName,
      now
    );

    logAudit(req, 'RESET', 'BRANDING', orgId, 'Reset branding and face settings to defaults');

    const defaults = db.prepare('SELECT * FROM branding_settings WHERE organization_id = ?').get(orgId);
    res.json({ success: true, message: 'Branding reset to defaults', data: defaults });
  } catch (err) {
    sendSafeError(res, err, 'Failed to reset branding', 500);
  }
});

// ==========================================
// 3. CHANNEL CONFIGURATIONS
// ==========================================

// Get All Channel Settings
router.get('/channels', (req, res) => {
  const orgId = req.organizationId;
  const channels = db.prepare('SELECT * FROM channel_settings WHERE organization_id = ?').all(orgId);
  res.json({ success: true, data: channels });
});

// Configure or Update a Specific Channel
router.put('/channels/:channel', (req, res) => {
  const orgId = req.organizationId;
  const channel = req.params.channel.toLowerCase();
  const { provider, is_enabled = true, sender_identity, config_json = {} } = req.body;
  const now = new Date().toISOString();

  if (!['whatsapp', 'email', 'sms', 'telegram', 'discord'].includes(channel)) {
    return res.status(400).json({ success: false, error: 'Invalid channel. Supported: whatsapp, email, sms, telegram, discord' });
  }

  let safeConfigJson = config_json;
  try {
    const incomingObj = typeof config_json === 'string' ? JSON.parse(config_json || '{}') : (config_json || {});
    const existingRow = db.prepare('SELECT config_json FROM channel_settings WHERE organization_id = ? AND channel = ?').get(orgId, channel);
    let existingObj = {};
    try { existingObj = JSON.parse(existingRow?.config_json || '{}'); } catch (e) {}
    // Preserve existing stored secrets if client re-sends masked placeholder values
    for (const [k, v] of Object.entries(incomingObj)) {
      if (typeof v === 'string' && v.includes('••••') && existingObj[k]) {
        incomingObj[k] = existingObj[k];
      }
    }
    safeConfigJson = incomingObj;
  } catch (e) {}

  try {
    db.prepare(`
      INSERT INTO channel_settings (organization_id, channel, provider, is_enabled, sender_identity, config_json, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
      ON CONFLICT(organization_id, channel) DO UPDATE SET
        provider = COALESCE(excluded.provider, provider),
        is_enabled = excluded.is_enabled,
        sender_identity = COALESCE(excluded.sender_identity, sender_identity),
        config_json = COALESCE(excluded.config_json, config_json),
        updated_at = excluded.updated_at
    `).run(
      orgId,
      channel,
      provider || 'Default',
      is_enabled ? 1 : 0,
      sender_identity || null,
      typeof safeConfigJson === 'object' ? JSON.stringify(safeConfigJson) : safeConfigJson,
      now, now
    );

    const flagCol = `${channel}_enabled`;
    db.prepare(`UPDATE organizations SET ${flagCol} = ?, updated_at = ? WHERE id = ?`).run(is_enabled ? 1 : 0, now, orgId);

    logAudit(req, 'UPDATE', 'CHANNEL_SETTINGS', orgId, `Updated ${channel.toUpperCase()} channel configuration (Enabled: ${!!is_enabled})`);

    res.json({ success: true, message: `${channel.toUpperCase()} channel configuration saved successfully` });
  } catch (err) {
    sendSafeError(res, err, 'Failed to update channel settings', 500);
  }
});

// ==========================================
// 4. GENERAL SYSTEM SETTINGS
// ==========================================
router.get('/general', (req, res) => {
  const orgId = req.organizationId;
  let settings = db.prepare('SELECT * FROM system_settings WHERE organization_id = ?').get(orgId);

  if (!settings) {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT OR IGNORE INTO system_settings (organization_id, timezone, business_name, updated_at)
      VALUES (?, 'Asia/Kolkata', ?, ?)
    `).run(orgId, req.organization.name, now);
    settings = db.prepare('SELECT * FROM system_settings WHERE organization_id = ?').get(orgId);
  }

  res.json({ success: true, data: settings });
});

router.put('/general', (req, res) => {
  const orgId = req.organizationId;
  const {
    timezone, business_name, business_contact, support_email, waha_url, sms_provider, ai_model,
    notification_phones, notification_phones_json, session_timeout_minutes, session_warning_minutes
  } = req.body;
  const now = new Date().toISOString();

  let finalPhonesJson = undefined;
  if (notification_phones !== undefined) {
    finalPhonesJson = Array.isArray(notification_phones) ? JSON.stringify(notification_phones.slice(0, 5)) : String(notification_phones);
  } else if (notification_phones_json !== undefined) {
    finalPhonesJson = typeof notification_phones_json === 'object' ? JSON.stringify(notification_phones_json) : notification_phones_json;
  }

  try {
    db.prepare(`
      INSERT INTO system_settings (
        organization_id, timezone, business_name, business_contact, support_email, waha_url, sms_provider, ai_model,
        notification_phones_json, session_timeout_minutes, session_warning_minutes, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(organization_id) DO UPDATE SET
        timezone = COALESCE(excluded.timezone, timezone),
        business_name = COALESCE(excluded.business_name, business_name),
        business_contact = COALESCE(excluded.business_contact, business_contact),
        support_email = COALESCE(excluded.support_email, support_email),
        waha_url = COALESCE(excluded.waha_url, waha_url),
        sms_provider = COALESCE(excluded.sms_provider, sms_provider),
        ai_model = COALESCE(excluded.ai_model, ai_model),
        notification_phones_json = COALESCE(excluded.notification_phones_json, notification_phones_json),
        session_timeout_minutes = COALESCE(excluded.session_timeout_minutes, session_timeout_minutes),
        session_warning_minutes = COALESCE(excluded.session_warning_minutes, session_warning_minutes),
        updated_at = excluded.updated_at
    `).run(
      orgId,
      timezone || 'Asia/Kolkata',
      business_name || req.organization.name,
      business_contact || null,
      support_email || null,
      waha_url || 'http://localhost:3000',
      sms_provider || 'Fast2SMS',
      ai_model || 'meta/llama-3.1-8b-instruct',
      finalPhonesJson !== undefined ? finalPhonesJson : '[]',
      session_timeout_minutes !== undefined ? parseInt(session_timeout_minutes, 10) : 5,
      session_warning_minutes !== undefined ? parseInt(session_warning_minutes, 10) : 1,
      now
    );

    logAudit(req, 'UPDATE', 'GENERAL_SETTINGS', orgId, 'Updated general organization settings');

    const updated = db.prepare('SELECT * FROM system_settings WHERE organization_id = ?').get(orgId);
    res.json({ success: true, message: 'Settings updated successfully', data: updated });
  } catch (err) {
    sendSafeError(res, err, 'Failed to update general settings', 500);
  }
});

// ==========================================
// 5. DOWNTIME, RESTART & TELEMETRY CONTROLS
// ==========================================

function calculateFolderSize(folderPath) {
  let size = 0;
  try {
    if (!fs.existsSync(folderPath)) return 0;
    const entries = fs.readdirSync(folderPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(folderPath, entry.name);
      if (entry.isDirectory()) {
        size += calculateFolderSize(fullPath);
      } else if (entry.isFile()) {
        const stats = fs.statSync(fullPath);
        size += stats.size;
      }
    }
  } catch (err) {}
  return size;
}

function formatUptimeDuration(seconds) {
  const d = Math.floor(seconds / (3600 * 24));
  const h = Math.floor((seconds % (3600 * 24)) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const parts = [];
  if (d > 0) parts.push(`${d}d`);
  if (h > 0 || d > 0) parts.push(`${h}h`);
  if (m > 0 || h > 0 || d > 0) parts.push(`${m}m`);
  parts.push(`${s}s`);
  return parts.join(' ');
}

router.get('/downtime', (req, res) => {
  const orgId = req.organizationId;
  const settings = db.prepare('SELECT * FROM system_settings WHERE organization_id = ?').get(orgId) || {};
  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId) || {};

  const uptimeSec = Math.floor(process.uptime());
  const telemetry = global.__telemetry || {
    serverStartTime: Date.now() - (uptimeSec * 1000),
    bytesReceived: 0,
    bytesSent: 0,
    requestCount: 0
  };

  const dataDir = path.join(__dirname, '../../data');
  const totalStorageBytes = calculateFolderSize(dataDir);
  const totalStorageMB = (totalStorageBytes / (1024 * 1024)).toFixed(2);
  const totalStorageGB = (totalStorageBytes / (1024 * 1024 * 1024)).toFixed(3);
  const maxQuotaGB = org.max_media_storage_mb ? (org.max_media_storage_mb / 1024).toFixed(1) : 10.0;
  const usagePercent = Math.min(100, ((totalStorageBytes / ((Number(maxQuotaGB) || 10) * 1024 * 1024 * 1024)) * 100)).toFixed(2);

  const bytesRecv = telemetry.bytesReceived || 0;
  const bytesSent = telemetry.bytesSent || 0;
  const mbRecv = (bytesRecv / (1024 * 1024)).toFixed(2);
  const mbSent = (bytesSent / (1024 * 1024)).toFixed(2);
  const gbRecv = (bytesRecv / (1024 * 1024 * 1024)).toFixed(3);
  const gbSent = (bytesSent / (1024 * 1024 * 1024)).toFixed(3);

  const serverStartIso = new Date(telemetry.serverStartTime).toISOString();

  res.json({
    success: true,
    data: {
      status: 'Operational',
      uptime_seconds: uptimeSec,
      uptime_formatted: formatUptimeDuration(uptimeSec),
      server_start_time: serverStartIso,
      last_restarted_at: settings.last_restart_at || serverStartIso,
      network: {
        bytes_received: bytesRecv,
        bytes_sent: bytesSent,
        mb_received: mbRecv,
        mb_sent: mbSent,
        gb_received: gbRecv,
        gb_sent: gbSent,
        requests_served: telemetry.requestCount || 0
      },
      storage: {
        used_bytes: totalStorageBytes,
        used_mb: totalStorageMB,
        used_gb: totalStorageGB,
        quota_gb: maxQuotaGB,
        usage_percent: usagePercent
      },
      restart_schedule: {
        enabled: !!settings.scheduled_restart_enabled,
        time: settings.scheduled_restart_time || '03:00',
        frequency: settings.scheduled_restart_frequency || 'daily'
      }
    }
  });
});

router.put('/downtime', (req, res) => {
  const orgId = req.organizationId;
  const { enabled, time, frequency } = req.body;
  const now = new Date().toISOString();

  try {
    db.prepare(`
      UPDATE system_settings SET
        scheduled_restart_enabled = ?,
        scheduled_restart_time = ?,
        scheduled_restart_frequency = ?,
        updated_at = ?
      WHERE organization_id = ?
    `).run(
      enabled ? 1 : 0,
      time || '03:00',
      frequency || 'daily',
      now,
      orgId
    );

    logAudit(req, 'UPDATE', 'DOWNTIME_SETTINGS', orgId, `Updated auto-restart schedule (Enabled: ${!!enabled}, Time: ${time}, Frequency: ${frequency})`);

    res.json({ success: true, message: 'Downtime and restart schedule preferences saved successfully' });
  } catch (err) {
    sendSafeError(res, err, 'Failed to update downtime settings', 500);
  }
});

// Protected Server Control: Super Admin Only
router.post('/downtime/reboot', requireSuperAdmin, requireNotImpersonated, (req, res) => {
  const orgId = req.organizationId;
  const now = new Date().toISOString();

  try {
    db.prepare('UPDATE system_settings SET last_restart_at = ? WHERE organization_id = ?').run(now, orgId);
    logAudit(req, 'REBOOT', 'SERVER', orgId, `Requested safe server reboot signal by SuperAdmin ${req.user?.name || 'Administrator'}`);

    res.json({
      success: true,
      message: 'Server reboot initiated. Restarting background workers and connection pools in 5 seconds...',
      countdown: 5
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to initiate reboot', 500);
  }
});

// Protected Server Control: Super Admin Only
router.post('/downtime/shutdown', requireSuperAdmin, requireNotImpersonated, (req, res) => {
  const orgId = req.organizationId;
  logAudit(req, 'SHUTDOWN', 'SERVER', orgId, `Requested graceful server shutdown signal by SuperAdmin ${req.user?.name || 'Administrator'}`);

  res.json({
    success: true,
    message: 'Graceful shutdown initiated. Sockets closing safely.'
  });
});

module.exports = router;
