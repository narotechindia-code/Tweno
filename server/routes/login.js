// TWENO — TWO-FACTOR AUTHENTICATION & CAPTCHA CONTROLLER
// BCRYPT CREDENTIAL CHECK + SERVER-VERIFIED CAPTCHA CHALLENGE + 2FA OTP + JWT

const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../database/db');
const { JWT_SECRET } = require('../utils/jwtSecret');
const EmailService = require('../services/emailService');
const { authLimiter, otpLimiter } = require('../utils/rateLimiters');
const { sendSafeError } = require('../utils/logger');

const JWT_EXPIRY = '8h';
const OTP_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes

// Brute-force protection: in-memory map { ip: { count, lockedUntil } }
const loginAttempts = new Map();
const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes lockout after 5 failures
const MAX_LOGIN_MAP_ENTRIES = 10000;

function hashOtp(otp) {
  return crypto.createHash('sha256').update(String(otp)).digest('hex');
}

function timingSafeMatch(a, b) {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function pruneLoginAttempts() {
  if (loginAttempts.size < MAX_LOGIN_MAP_ENTRIES) return;
  const now = Date.now();
  for (const [k, v] of loginAttempts.entries()) {
    if (!v.lockedUntil || now >= v.lockedUntil) {
      loginAttempts.delete(k);
    }
  }
}

function checkBruteForce(ip) {
  const entry = loginAttempts.get(ip);
  if (!entry) return { locked: false };
  if (entry.lockedUntil) {
    if (Date.now() < entry.lockedUntil) {
      const remaining = Math.ceil((entry.lockedUntil - Date.now()) / 60000);
      return { locked: true, remaining };
    }
    loginAttempts.delete(ip);
  }
  return { locked: false };
}

function recordFailedAttempt(ip) {
  pruneLoginAttempts();
  const entry = loginAttempts.get(ip) || { count: 0, lockedUntil: null };
  entry.count += 1;
  if (entry.count >= MAX_ATTEMPTS) {
    entry.lockedUntil = Date.now() + LOCKOUT_MS;
    entry.count = 0;
  }
  loginAttempts.set(ip, entry);
}

function clearAttempts(ip) {
  loginAttempts.delete(ip);
}

// ── Helper: Mask email for privacy ──────────────────────────────────────────
function maskEmail(email) {
  if (!email || !email.includes('@')) return email;
  const [user, domain] = email.split('@');
  if (user.length <= 2) return `${user[0]}*@${domain}`;
  return `${user[0]}${'*'.repeat(Math.min(user.length - 2, 4))}${user[user.length - 1]}@${domain}`;
}

// ── GET /api/v1/login/captcha — Server-Generated Cryptographic Challenge ───
router.get('/captcha', (req, res) => {
  const num1 = crypto.randomInt(1, 10);
  const num2 = crypto.randomInt(1, 10);
  const answer = num1 + num2;
  const captchaId = crypto.randomBytes(8).toString('hex');
  const payload = { id: captchaId, a: answer, type: 'captcha', exp: Math.floor(Date.now() / 1000) + 300 }; // 5 minutes
  const token = jwt.sign(payload, JWT_SECRET);

  res.json({
    success: true,
    question: `${num1} + ${num2}`,
    captcha_token: token
  });
});

// ── POST /api/v1/login — Step 1: Verify Credentials + Server-Verified Captcha & Dispatch OTP ──
const handleStep1Login = async (req, res) => {
  const ip = req.ip || req.connection?.remoteAddress || 'unknown';
  const { email, password, captcha_token, captcha_answer } = req.body;

  // 1. Brute-force rate limiting check
  const bf = checkBruteForce(ip);
  if (bf.locked) {
    return res.status(429).json({
      success: false,
      error: `Too many failed attempts. Access temporarily locked for ${bf.remaining} more minute(s).`,
      locked: true
    });
  }

  if (!email || !password) {
    return res.status(400).json({ success: false, error: 'Email and password are required' });
  }

  // 2. Strict Server-Verified Captcha Enforcement (no header or client-boolean bypass)
  if (!captcha_token || captcha_answer === undefined || captcha_answer === '') {
    return res.status(400).json({
      success: false,
      error: 'Please solve the security challenge (captcha) to continue.',
      require_captcha: true
    });
  }

  try {
    const decoded = jwt.verify(captcha_token, JWT_SECRET);
    if (decoded.type !== 'captcha' || parseInt(captcha_answer, 10) !== decoded.a) {
      return res.status(400).json({
        success: false,
        error: 'Security challenge answer incorrect. Please try again.',
        require_captcha: true
      });
    }
  } catch (e) {
    return res.status(400).json({
      success: false,
      error: 'Security challenge expired or invalid. Please refresh the captcha.',
      require_captcha: true
    });
  }

  // 3. Find active user by email
  const user = db.prepare("SELECT * FROM users WHERE email = ? AND status = 'active'").get(email.toLowerCase().trim());

  if (!user || !user.password_hash) {
    recordFailedAttempt(ip);
    const entry = loginAttempts.get(ip) || {};
    const remaining = Math.max(0, MAX_ATTEMPTS - (entry.count || 0));
    return res.status(401).json({
      success: false,
      error: `Invalid email or password. ${remaining} attempt(s) remaining.`
    });
  }

  // 4. Verify password with bcrypt
  const isValid = bcrypt.compareSync(password, user.password_hash);
  if (!isValid) {
    recordFailedAttempt(ip);
    const entry = loginAttempts.get(ip) || {};
    const remaining = Math.max(0, MAX_ATTEMPTS - (entry.count || 0));
    return res.status(401).json({
      success: false,
      error: `Invalid email or password. ${remaining} attempt(s) remaining.`
    });
  }

  // 5. Generate Cryptographically Secure 6-Digit OTP and store SHA-256 hash
  const otpCode = String(crypto.randomInt(100000, 1000000));
  const otpHash = hashOtp(otpCode);
  const expiresAt = Date.now() + OTP_EXPIRY_MS;
  const now = new Date().toISOString();

  // Create temporary OTP session token (valid 10m)
  const otpSessionToken = jwt.sign(
    { userId: user.id, orgId: user.organization_id, email: user.email, type: '2fa_otp' },
    JWT_SECRET,
    { expiresIn: '10m' }
  );

  // Store hashed OTP in database
  db.prepare(`
    INSERT INTO auth_login_otps (email, otp_code, otp_session_token, expires_at, attempts, created_at)
    VALUES (?, ?, ?, ?, 0, ?)
    ON CONFLICT(email) DO UPDATE SET
      otp_code = excluded.otp_code,
      otp_session_token = excluded.otp_session_token,
      expires_at = excluded.expires_at,
      attempts = 0,
      created_at = excluded.created_at
  `).run(user.email, otpHash, otpSessionToken, expiresAt, now);

  // Dispatch Email via TWENO Email Service
  try {
    await EmailService.sendOTPEmail({
      to: user.email,
      code: otpCode,
      purpose: 'Administrator 2FA Authentication'
    });
  } catch (emailErr) {
    console.warn(`[EmailService:OTP] Email dispatch note: ${emailErr.message}`);
  }

  res.json({
    success: true,
    require_otp: true,
    message: `Verification code sent to ${maskEmail(user.email)}. Please enter the 6-digit OTP.`,
    email: user.email,
    email_masked: maskEmail(user.email),
    otp_session_token: otpSessionToken
  });
};

router.post('/', authLimiter, handleStep1Login);
router.post('/login', authLimiter, handleStep1Login);

// ── POST /api/v1/login/verify-otp — Step 2: Verify 6-Digit OTP & Issue JWT ──
router.post('/verify-otp', authLimiter, (req, res) => {
  const ip = req.ip || req.connection?.remoteAddress || 'unknown';
  const { email, otp_code, pin, otp, otp_session_token } = req.body;
  const rawOtp = otp_code || pin || otp;

  if (!rawOtp || !otp_session_token) {
    return res.status(400).json({ success: false, error: 'OTP code and session token are required' });
  }

  // 1. Verify OTP Session Token
  let tokenDecoded;
  try {
    tokenDecoded = jwt.verify(otp_session_token, JWT_SECRET);
    if (tokenDecoded.type !== '2fa_otp') {
      return res.status(401).json({ success: false, error: 'Invalid OTP session context. Please sign in again.' });
    }
  } catch (e) {
    return res.status(401).json({ success: false, error: 'OTP session expired. Please sign in again.' });
  }

  const effectiveEmail = (email || tokenDecoded.email || '').toLowerCase().trim();
  if (!effectiveEmail || (tokenDecoded.email && tokenDecoded.email !== effectiveEmail)) {
    return res.status(401).json({ success: false, error: 'Email does not match OTP session context.' });
  }

  // 2. Lookup OTP in database
  const cleanEmail = effectiveEmail;
  const cleanOtp = String(rawOtp).trim();
  const record = db.prepare('SELECT * FROM auth_login_otps WHERE email = ?').get(cleanEmail);

  if (!record) {
    return res.status(400).json({ success: false, error: 'No active OTP found. Please request a new code.' });
  }

  if (Date.now() > record.expires_at) {
    db.prepare('DELETE FROM auth_login_otps WHERE email = ?').run(cleanEmail);
    return res.status(400).json({ success: false, error: 'OTP code has expired. Please request a new one.' });
  }

  // 3. Verify OTP Code using constant-time SHA-256 comparison
  const submittedHash = hashOtp(cleanOtp);
  if (!timingSafeMatch(record.otp_code, submittedHash)) {
    const attempts = (record.attempts || 0) + 1;
    if (attempts >= 5) {
      db.prepare('DELETE FROM auth_login_otps WHERE email = ?').run(cleanEmail);
      recordFailedAttempt(ip);
      return res.status(401).json({ success: false, error: 'Too many incorrect OTP attempts. Session invalidated.' });
    }
    db.prepare('UPDATE auth_login_otps SET attempts = ? WHERE email = ?').run(attempts, cleanEmail);
    return res.status(401).json({ success: false, error: `Incorrect OTP code. ${5 - attempts} attempt(s) remaining.` });
  }

  // 4. OTP is VALID! Clear OTP record & Reset Brute-force
  db.prepare('DELETE FROM auth_login_otps WHERE email = ?').run(cleanEmail);
  clearAttempts(ip);

  // 5. Load User & Organization
  const user = db.prepare("SELECT * FROM users WHERE email = ? AND status = 'active'").get(cleanEmail);
  if (!user) {
    return res.status(404).json({ success: false, error: 'User account not found' });
  }

  const org = db.prepare("SELECT * FROM organizations WHERE id = ? AND status = 'active'").get(user.organization_id);
  if (!org) {
    return res.status(403).json({ success: false, error: 'Organization inactive or not found' });
  }

  // 6. Issue authenticated JWT Token
  const tokenPayload = {
    userId: user.id,
    orgId: org.id,
    organizationId: org.id,
    email: user.email,
    role: user.role
  };
  const token = jwt.sign(tokenPayload, JWT_SECRET, { expiresIn: JWT_EXPIRY });

  // Update last login
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(new Date().toISOString(), user.id);

  // Record active session
  try {
    const rawIp = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.ip || req.socket.remoteAddress || '127.0.0.1';
    const currentIp = rawIp.replace(/^::ffff:/, '').replace(/^::1$/, '127.0.0.1');
    const sessId = 'sess_' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
    db.prepare(`
      INSERT INTO auth_sessions (id, user_id, organization_id, ip_address, user_agent, is_whitelisted, last_active_at, created_at)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?)
    `).run(sessId, user.id, org.id, currentIp, req.headers['user-agent'] || '', new Date().toISOString(), new Date().toISOString());
  } catch (sessErr) {}

  res.json({
    success: true,
    message: '2FA Verification successful. Welcome back!',
    token,
    expiresIn: JWT_EXPIRY,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      organization_id: user.organization_id
    },
    organization: {
      id: org.id,
      name: org.name,
      plan: org.plan
    }
  });
});

// ── POST /api/v1/login/resend-otp ─────────────────────────────────────────
router.post('/resend-otp', otpLimiter, async (req, res) => {
  const { email, otp_session_token } = req.body;

  if (!otp_session_token) {
    return res.status(400).json({ success: false, error: 'OTP session token is required' });
  }

  let decoded;
  try {
    decoded = jwt.verify(otp_session_token, JWT_SECRET);
    if (decoded.type !== '2fa_otp') {
      return res.status(401).json({ success: false, error: 'Invalid OTP session context.' });
    }
  } catch (e) {
    return res.status(401).json({ success: false, error: 'Session expired. Please sign in again.' });
  }

  const cleanEmail = (email || decoded.email || '').toLowerCase().trim();
  if (!cleanEmail || (decoded.email && decoded.email !== cleanEmail)) {
    return res.status(401).json({ success: false, error: 'Invalid session context' });
  }
  const user = db.prepare("SELECT * FROM users WHERE email = ? AND status = 'active'").get(cleanEmail);
  if (!user) {
    return res.status(404).json({ success: false, error: 'User not found' });
  }

  const existingOtp = db.prepare('SELECT * FROM auth_login_otps WHERE email = ?').get(cleanEmail);
  const nowMs = Date.now();
  if (existingOtp) {
    const elapsedMs = nowMs - (new Date(existingOtp.created_at).getTime() || 0);
    if (elapsedMs < 45 * 1000) {
      return res.status(429).json({
        success: false,
        error: `Please wait ${Math.ceil((45000 - elapsedMs) / 1000)} more seconds before requesting another code.`
      });
    }
  }

  const otpCode = String(crypto.randomInt(100000, 1000000));
  const otpHash = hashOtp(otpCode);
  const expiresAt = Date.now() + OTP_EXPIRY_MS;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO auth_login_otps (email, otp_code, otp_session_token, expires_at, attempts, created_at)
    VALUES (?, ?, ?, ?, 0, ?)
    ON CONFLICT(email) DO UPDATE SET
      otp_code = excluded.otp_code,
      expires_at = excluded.expires_at,
      attempts = 0,
      created_at = excluded.created_at
  `).run(cleanEmail, otpHash, otp_session_token, expiresAt, now);

  try {
    await EmailService.sendOTPEmail({
      to: cleanEmail,
      code: otpCode,
      purpose: 'Administrator 2FA Authentication'
    });
  } catch (err) {}

  res.json({
    success: true,
    message: `A fresh 6-digit OTP code has been sent to ${maskEmail(cleanEmail)}.`
  });
});

// ── GET /api/v1/login/verify ──────────────────────────────────────────────
router.get('/verify', (req, res) => {
  const authHeader = req.headers['authorization'] || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

  if (!token) return res.status(401).json({ success: false, error: 'No token provided' });

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    res.json({ success: true, valid: true, payload: decoded });
  } catch (e) {
    res.status(401).json({ success: false, valid: false, error: 'Token expired or invalid' });
  }
});

module.exports = { router, JWT_SECRET };
