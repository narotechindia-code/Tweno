// TWENO — CENTRALIZED RATE LIMITERS & ABUSE CONTROLS
// IP, TENANT, AND SENSITIVE OPERATION MULTI-TIER RATE LIMITING

const rateLimit = require('express-rate-limit');

// Strict Auth / Login Limiter (10 attempts per 15 min per IP)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Too many authentication attempts. Please try again in 15 minutes.',
    code: 'AUTH_RATE_LIMITED'
  }
});

// Password Change & Reset Limiter (5 requests per 15 min)
const passwordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Too many password update requests. Please wait before trying again.',
    code: 'PASSWORD_RATE_LIMITED'
  }
});

// OTP Generation Limiter (5 requests per 10 min)
const otpLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Too many OTP requests. Please wait before requesting another code.',
    code: 'OTP_RATE_LIMITED'
  }
});

// File Upload Limiter (30 uploads per 5 min)
const uploadLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Upload rate limit reached. Please slow down file uploads.',
    code: 'UPLOAD_RATE_LIMITED'
  }
});

// API Key Creation & Rotation Limiter (10 per hour)
const apiKeyLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'API key management rate limit reached. Please try again later.',
    code: 'KEY_RATE_LIMITED'
  }
});

// AI Query & Studio Limiter (60 requests per minute)
const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'AI query rate limit exceeded. Please wait a moment.',
    code: 'AI_RATE_LIMITED'
  }
});

// Public Leads & Demo Inquiries Limiter (5 requests per 10 min)
const leadLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Too many demo requests submitted. Please wait before submitting another.',
    code: 'LEAD_RATE_LIMITED'
  }
});

module.exports = {
  authLimiter,
  passwordLimiter,
  otpLimiter,
  uploadLimiter,
  apiKeyLimiter,
  aiLimiter,
  leadLimiter
};
