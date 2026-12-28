// TWENO — AUTH & CONTEXT CONTROLLER
// ORGANIZATIONS LISTING, ACTIVE USER HYDRATION, SECURE IMPERSONATION, AND PASSWORD MANAGEMENT

const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('node:crypto');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const db = require('../database/db');
const { JWT_SECRET } = require('../utils/jwtSecret');
const { logAudit, requireNotImpersonated, requireSuperAdmin } = require('../middleware/auth');
const { validateUploadContent, verifySafePath, generateSafeFilename } = require('../utils/fileValidator');
const { passwordLimiter, uploadLimiter } = require('../utils/rateLimiters');
const { sendSafeError } = require('../utils/logger');

// Strong Password Validator
function validateStrongPassword(password) {
  if (!password || typeof password !== 'string') {
    return { valid: false, error: 'Password must be provided as a string' };
  }
  if (password.length < 8) {
    return { valid: false, error: 'Password must be at least 8 characters long' };
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, error: 'Password must contain at least one uppercase letter' };
  }
  if (!/[a-z]/.test(password)) {
    return { valid: false, error: 'Password must contain at least one lowercase letter' };
  }
  if (!/[0-9]/.test(password)) {
    return { valid: false, error: 'Password must contain at least one number' };
  }
  return { valid: true };
}

// ── GET /api/v1/auth/me ──────────────────────────────────────────────────
router.get('/me', (req, res) => {
  const orgs = db.prepare("SELECT id, name, slug, plan, status, whatsapp_enabled, email_enabled, sms_enabled, telegram_enabled, discord_enabled, ai_enabled, developer_api_enabled, media_library_enabled, flow_builder_enabled FROM organizations WHERE status = 'active'").all();
  
  const branding = db.prepare('SELECT * FROM branding_settings WHERE organization_id = ?').get(req.organizationId);
  const appearance = db.prepare('SELECT * FROM appearance_settings WHERE organization_id = ?').get(req.organizationId);

  let userPerms = {};
  try {
    userPerms = typeof req.user.permissions_json === 'string' ? JSON.parse(req.user.permissions_json || '{}') : (req.user.permissions_json || {});
  } catch(e) {
    userPerms = {};
  }

  // Sanitize user object (exclude sensitive password_hash)
  const { password_hash, ...safeUser } = req.user;

  res.json({
    success: true,
    user: {
      ...safeUser,
      permissions: userPerms,
      permissionList: Array.from(req.permissions || []),
      isSuperAdmin: req.isSuperAdmin,
      isImpersonated: req.isImpersonated,
      impersonatedBy: req.impersonatedBy
    },
    currentOrganization: {
      ...req.organization,
      branding: branding || {},
      appearance: appearance || {}
    },
    organizations: orgs
  });
});

router.get('/organizations', (req, res) => {
  const orgs = db.prepare("SELECT id, name, slug, plan, status, whatsapp_enabled, email_enabled, sms_enabled, telegram_enabled, discord_enabled, ai_enabled, developer_api_enabled, media_library_enabled, flow_builder_enabled FROM organizations WHERE status = 'active'").all();
  res.json({ success: true, organizations: orgs, data: orgs });
});

router.get('/notifications', (req, res) => {
  const notifs = db.prepare(`
    SELECT * FROM notifications 
    WHERE organization_id = ? 
    ORDER BY created_at DESC 
    LIMIT 50
  `).all(req.organizationId);

  const unreadCount = db.prepare(`
    SELECT COUNT(*) as c FROM notifications 
    WHERE organization_id = ? AND is_read = 0
  `).get(req.organizationId);

  res.json({
    success: true,
    notifications: notifs,
    unreadCount: unreadCount ? unreadCount.c : 0
  });
});

router.post('/notifications/:id/read', (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND organization_id = ?').run(req.params.id, req.organizationId);
  res.json({ success: true, message: 'Notification marked as read' });
});

router.post('/notifications/:id/unread', (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 0 WHERE id = ? AND organization_id = ?').run(req.params.id, req.organizationId);
  res.json({ success: true, message: 'Notification marked as unread' });
});

router.delete('/notifications/:id', (req, res) => {
  db.prepare('DELETE FROM notifications WHERE id = ? AND organization_id = ?').run(req.params.id, req.organizationId);
  res.json({ success: true, message: 'Notification deleted' });
});

router.post('/notifications/mark-all-read', (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE organization_id = ?').run(req.organizationId);
  res.json({ success: true, message: 'All notifications marked as read' });
});

// ── Profile & Password Management ──────────────────────────────────────────
router.put('/profile', (req, res) => {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }

  const userId = req.user.id;
  const orgId = req.organizationId;
  const { 
    first_name, last_name, name, email, phone, dob, 
    country, city, postal_code, street_address, state_region, timezone, tax_id,
    avatar_url 
  } = req.body;

  const computedName = name || (first_name ? `${first_name} ${last_name || ''}`.trim() : null);
  const normalizedEmail = email ? email.trim().toLowerCase() : null;

  if (normalizedEmail) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ success: false, error: 'Please provide a valid email address.' });
    }
    const existing = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(normalizedEmail, userId);
    if (existing) {
      return res.status(409).json({ success: false, error: 'Email address is already in use by another account.' });
    }
  }

  try {
    db.prepare(`
      UPDATE users 
      SET name = COALESCE(?, name),
          first_name = COALESCE(?, first_name),
          last_name = COALESCE(?, last_name),
          email = COALESCE(?, email),
          phone = COALESCE(?, phone),
          dob = COALESCE(?, dob),
          country = COALESCE(?, country),
          city = COALESCE(?, city),
          postal_code = COALESCE(?, postal_code),
          street_address = COALESCE(?, street_address),
          state_region = COALESCE(?, state_region),
          timezone = COALESCE(?, timezone),
          tax_id = COALESCE(?, tax_id),
          avatar_url = COALESCE(?, avatar_url)
      WHERE id = ? AND organization_id = ?
    `).run(
      computedName ? computedName.trim() : null,
      first_name !== undefined ? (first_name ? first_name.trim() : null) : null,
      last_name !== undefined ? (last_name ? last_name.trim() : null) : null,
      normalizedEmail,
      phone !== undefined ? (phone ? phone.trim() : null) : null,
      dob !== undefined ? (dob ? dob.trim() : null) : null,
      country !== undefined ? (country ? country.trim() : null) : null,
      city !== undefined ? (city ? city.trim() : null) : null,
      postal_code !== undefined ? (postal_code ? postal_code.trim() : null) : null,
      street_address !== undefined ? (street_address ? street_address.trim() : null) : null,
      state_region !== undefined ? (state_region ? state_region.trim() : null) : null,
      timezone !== undefined ? (timezone ? timezone.trim() : null) : null,
      tax_id !== undefined ? (tax_id ? tax_id.trim() : null) : null,
      avatar_url !== undefined ? avatar_url : null,
      userId, orgId
    );

    const updatedUser = db.prepare('SELECT id, organization_id, name, email, role, phone, avatar_url, first_name, last_name, dob, country, city, postal_code, street_address, state_region, timezone, tax_id, two_factor_enabled, status, last_login_at FROM users WHERE id = ?').get(userId);

    logAudit(req, 'UPDATE_PROFILE', 'USER', userId, `Updated user profile details for '${computedName || req.user.name}'`);

    res.json({ success: true, message: 'Profile details updated successfully', user: updatedUser });
  } catch (err) {
    sendSafeError(res, err, 'Failed to update profile details', 500);
  }
});

// ── Two-Factor Authentication (2FA) Management ─────────────────────────────
router.get('/2fa/status', (req, res) => {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }

  let user = db.prepare('SELECT id, email, two_factor_enabled, two_factor_secret FROM users WHERE id = ?').get(req.user.id);
  if (!user) return res.status(404).json({ success: false, error: 'User not found' });

  // Enrol each user with an independently generated secret.  The former
  // universal Base32 value allowed anyone who knew the source to derive OTPs.
  if (!user.two_factor_secret) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const secret = Array.from(crypto.randomBytes(32), byte => alphabet[byte % alphabet.length]).join('');
    db.prepare('UPDATE users SET two_factor_secret = ? WHERE id = ?').run(secret, user.id);
    user = { ...user, two_factor_secret: secret };
  }
  const isEnabled = user?.two_factor_enabled === '1' || user?.two_factor_enabled === 1 || user?.two_factor_enabled === 'true';

  res.json({
    success: true,
    enabled: !!isEnabled,
    // Never expose the TOTP seed once 2FA is already enabled
    secret: isEnabled ? undefined : user.two_factor_secret,
    recovery_codes: []
  });
});

router.post('/2fa/toggle', (req, res) => {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }

  const { enable } = req.body;
  const newVal = enable ? '1' : '0';
  db.prepare('UPDATE users SET two_factor_enabled = ? WHERE id = ?').run(newVal, req.user.id);

  logAudit(req, '2FA_TOGGLE', 'USER', req.user.id, `2FA state changed to: ${enable ? 'ENABLED' : 'DISABLED'}`);

  res.json({
    success: true,
    enabled: !!enable,
    message: enable ? 'Two-Factor Authentication is now enabled on your account.' : 'Two-Factor Authentication has been disabled.'
  });
});

// ── Notification Preferences Management ──────────────────────────────────
router.get('/notifications/preferences', (req, res) => {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }

  const user = db.prepare('SELECT notification_prefs FROM users WHERE id = ?').get(req.user.id);
  let prefs = {
    email_inbox_messages: true,
    whatsapp_campaign_alerts: true,
    security_login_alerts: true,
    webhook_failures: true,
    weekly_digest: false
  };

  if (user?.notification_prefs) {
    try { prefs = { ...prefs, ...JSON.parse(user.notification_prefs) }; } catch (e) {}
  }

  res.json({ success: true, preferences: prefs });
});

router.put('/notifications/preferences', (req, res) => {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }

  const prefs = req.body.preferences || {};
  db.prepare('UPDATE users SET notification_prefs = ? WHERE id = ?').run(JSON.stringify(prefs), req.user.id);

  res.json({ success: true, message: 'Notification preferences saved successfully', preferences: prefs });
});

// Helper: Mask email for privacy (e.g. al***e@example.com)
function maskEmail(email) {
  if (!email || !email.includes('@')) return 'your email';
  const [name, domain] = email.split('@');
  if (name.length <= 2) return `${name[0]}***@${domain}`;
  return `${name.slice(0, 2)}***${name.slice(-1)}@${domain}`;
}

// ── 6-Digit Lock Screen PIN & OTP Management ────────────────────────────
router.get('/lock-pin/status', (req, res) => {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }
  const user = db.prepare('SELECT lock_pin_hash, email FROM users WHERE id = ?').get(req.user.id);
  res.json({
    success: true,
    has_pin: !!(user && user.lock_pin_hash),
    maskedEmail: maskEmail(user?.email || req.user.email)
  });
});

// Send 6-Digit OTP for Screen Unlock / PIN Recovery
router.post('/lock-pin/send-otp', async (req, res) => {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }

  const user = db.prepare('SELECT id, name, email, phone, organization_id FROM users WHERE id = ?').get(req.user.id);
  if (!user || !user.email) {
    return res.status(404).json({ success: false, error: 'User email not found.' });
  }

  const OTP_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes
  const otpCode = String(crypto.randomInt(100000, 1000000));
  const expiresAt = Date.now() + OTP_EXPIRY_MS;
  const now = new Date().toISOString();

  // Create temporary OTP session token
  const otpSessionToken = jwt.sign(
    { userId: user.id, orgId: user.organization_id, email: user.email, type: 'lock_pin_otp' },
    JWT_SECRET,
    { expiresIn: '10m' }
  );

  db.prepare(`
    INSERT INTO auth_login_otps (email, otp_code, otp_session_token, expires_at, attempts, created_at)
    VALUES (?, ?, ?, ?, 0, ?)
    ON CONFLICT(email) DO UPDATE SET
      otp_code = excluded.otp_code,
      otp_session_token = excluded.otp_session_token,
      expires_at = excluded.expires_at,
      attempts = 0,
      created_at = excluded.created_at
  `).run(user.email, otpCode, otpSessionToken, expiresAt, now);

  const EmailService = require('../services/emailService');
  try {
    await EmailService.sendOTPEmail({
      to: user.email,
      code: otpCode,
      purpose: 'Workstation Unlock & Lock PIN Setup'
    });
  } catch (emailErr) {
    console.warn(`[LockPin:OTP] Email dispatch error: ${emailErr.message}`);
  }

  logAudit(req, 'LOCK_PIN_OTP_SENT', 'USER', user.id, `Dispatched 6-digit unlock OTP to ${maskEmail(user.email)}`);

  res.json({
    success: true,
    message: `Verification code sent to ${maskEmail(user.email)}. Valid for 10 minutes.`,
    maskedEmail: maskEmail(user.email)
  });
});

// Verify OTP & Configure New 6-Digit PIN
router.post('/lock-pin/verify-otp-and-set-pin', (req, res) => {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }

  const { otp, new_pin } = req.body;
  if (!otp || String(otp).trim().length !== 6) {
    return res.status(400).json({ success: false, error: 'A valid 6-digit OTP code is required.' });
  }

  const user = db.prepare('SELECT id, email, organization_id FROM users WHERE id = ?').get(req.user.id);
  if (!user) return res.status(404).json({ success: false, error: 'User not found' });

  const record = db.prepare('SELECT * FROM auth_login_otps WHERE email = ?').get(user.email);
  if (!record) {
    return res.status(400).json({ success: false, error: 'No active OTP request found. Please request a new OTP code.' });
  }

  if (Date.now() > record.expires_at) {
    db.prepare('DELETE FROM auth_login_otps WHERE email = ?').run(user.email);
    return res.status(400).json({ success: false, error: 'OTP code expired. Please request a new code.' });
  }

  if (record.otp_code !== String(otp).trim()) {
    db.prepare('UPDATE auth_login_otps SET attempts = attempts + 1 WHERE email = ?').run(user.email);
    return res.status(400).json({ success: false, error: 'Invalid OTP code. Please check your email and try again.' });
  }

  // Clear consumed OTP
  db.prepare('DELETE FROM auth_login_otps WHERE email = ?').run(user.email);

  // If a new PIN is provided, set it
  if (new_pin && /^\d{6}$/.test(String(new_pin))) {
    const hashedPin = bcrypt.hashSync(String(new_pin), 10);
    db.prepare('UPDATE users SET lock_pin_hash = ? WHERE id = ?').run(hashedPin, user.id);
    logAudit(req, 'LOCK_PIN_OTP_RECOVERY', 'USER', user.id, 'Unlocked workstation and set new 6-digit PIN via OTP verification');
  } else {
    logAudit(req, 'LOCK_SCREEN_OTP_UNLOCK', 'USER', user.id, 'Unlocked workstation via OTP verification');
  }

  res.json({
    success: true,
    verified: true,
    message: 'Workstation unlocked successfully.'
  });
});

// First-time setup or Password-based unlock
router.post('/lock-pin/first-time-setup', (req, res) => {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }

  const { pin, password } = req.body;
  const user = db.prepare('SELECT id, password_hash, lock_pin_hash FROM users WHERE id = ?').get(req.user.id);
  if (!user) return res.status(404).json({ success: false, error: 'User not found' });

  // If password unlock was requested
  if (password && !pin) {
    if (user.password_hash && bcrypt.compareSync(String(password), user.password_hash)) {
      logAudit(req, 'LOCK_SCREEN_PW_UNLOCK', 'USER', user.id, 'Unlocked workstation via account password');
      return res.json({ success: true, verified: true, message: 'Workstation unlocked successfully.' });
    }
    return res.status(401).json({ success: false, error: 'Incorrect account password. Please try again.' });
  }

  if (!pin || !/^\d{6}$/.test(String(pin))) {
    return res.status(400).json({ success: false, error: 'PIN must be exactly 6 numeric digits (0-9).' });
  }

  // If no PIN was set yet, allow direct initial setup
  if (!user.lock_pin_hash) {
    const hashedPin = bcrypt.hashSync(String(pin), 10);
    db.prepare('UPDATE users SET lock_pin_hash = ? WHERE id = ?').run(hashedPin, user.id);
    logAudit(req, 'LOCK_PIN_INITIALIZED', 'USER', user.id, 'Initialized first-time 6-digit lock screen PIN');
    return res.json({ success: true, verified: true, message: '6-Digit Lock PIN created and workstation unlocked.' });
  }

  // If PIN already existed, password is required to override
  if (!password || !user.password_hash || !bcrypt.compareSync(String(password), user.password_hash)) {
    return res.status(401).json({ success: false, error: 'Account password required to update existing PIN.' });
  }

  const hashedPin = bcrypt.hashSync(String(pin), 10);
  db.prepare('UPDATE users SET lock_pin_hash = ? WHERE id = ?').run(hashedPin, user.id);
  logAudit(req, 'LOCK_PIN_RESET', 'USER', user.id, 'Reset 6-digit lock screen PIN with password');

  res.json({
    success: true,
    verified: true,
    message: 'Lock PIN updated and workstation unlocked.'
  });
});

router.post('/lock-pin/set', (req, res) => {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }

  const { pin, current_pin, password } = req.body;
  if (!pin || !/^\d{6}$/.test(String(pin))) {
    return res.status(400).json({ success: false, error: 'PIN must be exactly 6 numeric digits (0-9).' });
  }

  const user = db.prepare('SELECT password_hash, lock_pin_hash FROM users WHERE id = ?').get(req.user.id);
  if (!user) return res.status(404).json({ success: false, error: 'User not found' });

  // If user already had a PIN, verify current_pin or password
  if (user.lock_pin_hash) {
    let authorized = false;
    if (current_pin && bcrypt.compareSync(String(current_pin), user.lock_pin_hash)) {
      authorized = true;
    } else if (password && user.password_hash && bcrypt.compareSync(String(password), user.password_hash)) {
      authorized = true;
    }
    if (!authorized) {
      return res.status(401).json({ success: false, error: 'Current PIN or Password is required to update your lock screen PIN.' });
    }
  }

  const hashedPin = bcrypt.hashSync(String(pin), 10);
  db.prepare('UPDATE users SET lock_pin_hash = ? WHERE id = ?').run(hashedPin, req.user.id);
  logAudit(req, 'LOCK_PIN_SET', 'USER', req.user.id, 'Configured 6-digit screen lock PIN');

  res.json({
    success: true,
    message: '6-Digit Lock Screen PIN saved successfully.'
  });
});

router.post('/lock-pin/verify', (req, res) => {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }

  const { pin } = req.body;
  if (!pin || !/^\d{6}$/.test(String(pin))) {
    return res.status(400).json({ success: false, error: 'PIN must be 6 digits.' });
  }

  const user = db.prepare('SELECT password_hash, lock_pin_hash FROM users WHERE id = ?').get(req.user.id);
  if (!user) return res.status(404).json({ success: false, error: 'User not found' });

  if (!user.lock_pin_hash) {
    return res.status(409).json({
      success: false,
      code: 'LOCK_PIN_NOT_SET',
      has_pin: false,
      error: 'No Lock PIN configured yet. Enter a new 6-digit PIN or use OTP to unlock.'
    });
  }
  const isMatch = bcrypt.compareSync(String(pin), user.lock_pin_hash);

  if (!isMatch) {
    return res.status(401).json({ success: false, error: 'Incorrect 6-digit Lock PIN. Please try again.' });
  }

  res.json({
    success: true,
    verified: true,
    message: 'Screen unlocked successfully.'
  });
});

// ── GDPR & Personal Data Export ──────────────────────────────────────────
router.get('/export-data', (req, res) => {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }

  const userId = req.user.id;
  const user = db.prepare('SELECT id, organization_id, name, first_name, last_name, email, phone, dob, country, city, postal_code, street_address, state_region, timezone, tax_id, role, status, created_at, last_login_at FROM users WHERE id = ?').get(userId);
  const audit = db.prepare('SELECT action, entity, entity_id, details, ip_address, created_at FROM audit_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 100').all(userId);
  const sessions = db.prepare('SELECT id, ip_address, user_agent, last_active_at, created_at FROM auth_sessions WHERE user_id = ?').all(userId);

  const exportPayload = {
    export_timestamp: new Date().toISOString(),
    compliance: 'GDPR / CCPA Subject Access Request',
    organization_id: req.organizationId,
    profile: user,
    recent_activity_logs: audit,
    active_sessions: sessions
  };

  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="tweno_user_data_${userId}.json"`);
  res.json(exportPayload);
});

// Secure Password Change (P0 Issue #6: ALWAYS requires current password & bcrypt check)
router.post('/change-password', passwordLimiter, requireNotImpersonated, (req, res) => {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }

  const userId = req.user.id;
  const orgId = req.organizationId;
  const { current_password, new_password, confirm_password } = req.body;

  // 1. Current Password is strictly required
  if (!current_password) {
    return res.status(400).json({
      success: false,
      error: 'Current password is required to change your credentials.',
      code: 'CURRENT_PASSWORD_REQUIRED'
    });
  }

  // 2. Validate New Password Confirmation
  if (new_password !== confirm_password) {
    return res.status(400).json({ success: false, error: 'New password and confirmation do not match' });
  }

  // 3. Strong Password Policy Enforcement
  const pwValidation = validateStrongPassword(new_password);
  if (!pwValidation.valid) {
    return res.status(400).json({ success: false, error: pwValidation.error });
  }

  try {
    const user = db.prepare('SELECT id, password_hash FROM users WHERE id = ? AND organization_id = ?').get(userId, orgId);
    if (!user || !user.password_hash) {
      return res.status(404).json({ success: false, error: 'User account not found' });
    }

    // 4. Verify Current Password using bcrypt
    const isMatch = bcrypt.compareSync(current_password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        error: 'Current password verification failed. Please check your existing password.',
        code: 'INVALID_CURRENT_PASSWORD'
      });
    }

    // 5. Hash New Password with high salt work factor
    const newHash = bcrypt.hashSync(new_password, 12);
    db.prepare(`
      UPDATE users 
      SET password_hash = ?
      WHERE id = ? AND organization_id = ?
    `).run(newHash, userId, orgId);

    // 6. Invalidate other active sessions for this user
    try {
      db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(userId);
    } catch (e) {}

    logAudit(req, 'CHANGE_PASSWORD', 'USER', userId, 'User updated account password and revoked prior sessions');

    res.json({
      success: true,
      message: 'Password updated successfully! All previous sessions have been invalidated.'
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to update password', 500);
  }
});

// ── Active IP Logins & Session Security ──────────────────────────────────
router.get('/sessions', (req, res) => {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }

  const userId = req.user.id;
  const rawIp = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.ip || req.socket.remoteAddress || '127.0.0.1';
  const currentIp = rawIp.replace(/^::ffff:/, '').replace(/^::1$/, '127.0.0.1');

  const sessions = db.prepare(`
    SELECT * FROM auth_sessions 
    WHERE user_id = ? 
    ORDER BY last_active_at DESC
  `).all(userId);

  const formatted = sessions.map(s => ({
    id: s.id,
    ip_address: s.ip_address,
    browser: s.browser,
    os: s.os,
    device_type: s.device_type,
    location: s.location,
    is_whitelisted: Boolean(s.is_whitelisted),
    is_current: s.ip_address === currentIp,
    last_active_at: s.last_active_at,
    created_at: s.created_at
  }));

  res.json({
    success: true,
    current_ip: currentIp,
    total_active_sessions: sessions.length,
    sessions: formatted
  });
});

router.post('/sessions/:id/terminate', (req, res) => {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }
  db.prepare('DELETE FROM auth_sessions WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  res.json({ success: true, message: 'Session terminated and revoked successfully' });
});

router.post('/sessions/terminate-all', (req, res) => {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }
  const rawIp = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.ip || req.socket.remoteAddress || '127.0.0.1';
  const currentIp = rawIp.replace(/^::ffff:/, '').replace(/^::1$/, '127.0.0.1');

  const result = db.prepare('DELETE FROM auth_sessions WHERE user_id = ? AND ip_address != ?').run(req.user.id, currentIp);
  res.json({ success: true, message: `Terminated ${result.changes} remote session(s). Your current session remains active.` });
});

function normalizeIp(value) {
  const ip = String(value || '').trim().replace(/^::ffff:/i, '').replace(/^::1$/, '127.0.0.1');
  return net.isIP(ip) ? ip : null;
}

// A whitelist is scoped to the authenticated user's own active sessions. It
// cannot be used to alter another account's trusted-device state.
router.post('/sessions/whitelist-ip', (req, res) => {
  if (!req.user?.id) return res.status(401).json({ success: false, error: 'Authentication required' });
  const ip = normalizeIp(req.body.ip_address);
  if (!ip) return res.status(400).json({ success: false, error: 'A valid IPv4 or IPv6 address is required.' });
  const result = db.prepare('UPDATE auth_sessions SET is_whitelisted = 1 WHERE user_id = ? AND ip_address = ?').run(req.user.id, ip);
  if (!result.changes) return res.status(404).json({ success: false, error: 'No active session exists for that IP address.' });
  logAudit(req, 'WHITELIST_IP', 'AUTH_SESSION', ip, `Whitelisted active-session IP ${ip}`);
  res.json({ success: true, message: `Whitelisted ${ip}` });
});

router.post('/sessions/remove-whitelist', (req, res) => {
  if (!req.user?.id) return res.status(401).json({ success: false, error: 'Authentication required' });
  const ip = normalizeIp(req.body.ip_address);
  if (!ip) return res.status(400).json({ success: false, error: 'A valid IPv4 or IPv6 address is required.' });
  const rawCurrentIp = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.ip || req.socket.remoteAddress;
  if (ip === normalizeIp(rawCurrentIp)) return res.status(409).json({ success: false, code: 'CURRENT_IP_PROTECTED', error: 'Keep the current IP whitelisted until another trusted session is available.' });
  const result = db.prepare('UPDATE auth_sessions SET is_whitelisted = 0 WHERE user_id = ? AND ip_address = ?').run(req.user.id, ip);
  if (!result.changes) return res.status(404).json({ success: false, error: 'No active session exists for that IP address.' });
  logAudit(req, 'REMOVE_WHITELIST_IP', 'AUTH_SESSION', ip, `Removed IP ${ip} from whitelist`);
  res.json({ success: true, message: `Removed ${ip} from whitelist` });
});

// ── Profile Picture (DP) Upload & Storage with Magic Bytes Inspection ────
router.post('/avatar', uploadLimiter, (req, res) => {
  const userId = req.user?.id;
  const { data_base64, avatar_url } = req.body;

  if (!userId) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }

  let finalAvatarUrl = avatar_url;

  if (data_base64) {
    try {
      const avatarsDir = path.join(__dirname, '../../data/media/avatars');
      if (!fs.existsSync(avatarsDir)) {
        fs.mkdirSync(avatarsDir, { recursive: true });
      }

      const matches = data_base64.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
      let buffer;
      let declaredMime = 'image/png';

      if (matches && matches.length === 3) {
        declaredMime = matches[1];
        buffer = Buffer.from(matches[2], 'base64');
      } else {
        buffer = Buffer.from(data_base64, 'base64');
      }

      // Validate magic bytes & restrict to safe images only (reject SVGs, HTML, executables)
      const validation = validateUploadContent({
        buffer,
        originalName: 'avatar.png',
        declaredMimeType: declaredMime,
        allowedCategories: ['image']
      });

      if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(validation.detectedMime)) {
        return res.status(400).json({ success: false, error: 'Avatar must be a valid JPEG, PNG, or WEBP image.' });
      }

      const ext = validation.detectedMime === 'image/jpeg' ? '.jpg' : (validation.detectedMime === 'image/webp' ? '.webp' : '.png');
      const safeFilename = generateSafeFilename(`avatar_${userId.replace(/[^a-zA-Z0-9_-]/g, '')}`, ext);
      const safeFilePath = verifySafePath(avatarsDir, safeFilename);

      fs.writeFileSync(safeFilePath, buffer);
      finalAvatarUrl = `/media/avatars/${safeFilename}`;
    } catch (err) {
      return res.status(400).json({ success: false, error: 'Failed to process avatar: ' + err.message });
    }
  }

  if (!finalAvatarUrl) {
    return res.status(400).json({ success: false, error: 'Avatar data or URL is required' });
  }

  db.prepare('UPDATE users SET avatar_url = ? WHERE id = ?').run(finalAvatarUrl, userId);
  logAudit(req, 'UPDATE', 'USER_AVATAR', userId, 'Updated profile picture');

  res.json({
    success: true,
    avatar_url: finalAvatarUrl,
    message: 'Profile picture saved successfully'
  });
});

// ── Switch Active User Account (P0 Issue #1: Privilege Escalation Guarded) ──
router.post('/switch-user', (req, res) => {
  const callerUser = req.user;
  const callerOrgId = req.organizationId;
  const { user_id, target_user_id } = req.body;
  const targetId = user_id || target_user_id;

  if (!callerUser) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }

  // 1. Disallow chained impersonation: an impersonated session cannot impersonate another
  if (req.isImpersonated) {
    return res.status(403).json({
      success: false,
      error: 'Access Denied: Chained user switching is not permitted during an active impersonation session.',
      code: 'CHAINED_IMPERSONATION_FORBIDDEN'
    });
  }

  // 2. Authorization check: Caller must be Super Admin or hold explicit 'users.impersonate' permission
  const isSuperAdmin = callerUser.role === 'Super Admin' || req.isSuperAdmin;
  const hasImpersonatePerm = req.hasPermission && req.hasPermission('users.impersonate');

  if (!isSuperAdmin && !hasImpersonatePerm) {
    return res.status(403).json({
      success: false,
      error: 'Access Denied: You do not possess the required administrative permission to switch accounts.',
      code: 'UNAUTHORIZED_IMPERSONATION'
    });
  }

  if (!targetId) {
    return res.status(400).json({ success: false, error: 'Target user ID is required' });
  }

  // 3. Find target user strictly in the same organization unless Super Admin
  const targetUser = isSuperAdmin
    ? db.prepare('SELECT id, organization_id, name, email, role, phone, avatar_url, status, permissions_json FROM users WHERE id = ?').get(targetId)
    : db.prepare('SELECT id, organization_id, name, email, role, phone, avatar_url, status, permissions_json FROM users WHERE id = ? AND organization_id = ?').get(targetId, callerOrgId);

  if (!targetUser) {
    return res.status(404).json({ success: false, error: 'Target user account not found in this organization' });
  }

  if (targetUser.status !== 'active') {
    return res.status(403).json({ success: false, error: `User account '${targetUser.name}' is currently ${targetUser.status}.` });
  }

  // 4. Parse target permissions
  let permissions = {};
  try {
    permissions = typeof targetUser.permissions_json === 'string' ? JSON.parse(targetUser.permissions_json || '{}') : (targetUser.permissions_json || {});
  } catch(e) {}

  // 5. Issue Shorter-Lived Impersonation JWT (max 1 hour) with explicit tracking claims
  const tokenPayload = {
    userId: targetUser.id,
    orgId: targetUser.organization_id,
    organizationId: targetUser.organization_id,
    email: targetUser.email,
    name: targetUser.name,
    role: targetUser.role,
    permissions,
    isImpersonation: true,
    impersonatedBy: callerUser.name,
    impersonatedByUserId: callerUser.id
  };

  const impersonationToken = jwt.sign(tokenPayload, JWT_SECRET, { expiresIn: '1h' });

  logAudit(req, 'IMPERSONATE_START', 'AUTH', targetUser.id, `SuperAdmin ${callerUser.name} initiated impersonation session as user ${targetUser.name} (${targetUser.role})`);

  res.json({
    success: true,
    token: impersonationToken,
    expiresIn: '1h',
    isImpersonated: true,
    impersonatedBy: callerUser.name,
    user: {
      id: targetUser.id,
      name: targetUser.name,
      email: targetUser.email,
      role: targetUser.role,
      phone: targetUser.phone,
      avatar_url: targetUser.avatar_url,
      permissions
    },
    message: `Active session switched to ${targetUser.name} (Valid for 1 hour)`
  });
});

module.exports = router;
