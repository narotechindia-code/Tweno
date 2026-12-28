// TWENO — SECURITY CONFIGURATION & FAIL-CLOSED VALIDATOR
// VALIDATES SECRETS, ENCRYPTION KEYS, AND PRODUCTION HARDENING AT STARTUP

const crypto = require('crypto');

function validateSecurityConfig() {
  const isProduction = process.env.NODE_ENV === 'production';
  const errors = [];
  const warnings = [];

  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    if (isProduction) {
      errors.push('CRITICAL: JWT_SECRET environment variable is missing in production environment.');
    } else {
      warnings.push('NOTICE: JWT_SECRET not set in environment. Falling back to persistent database setting.');
    }
  } else if (jwtSecret.length < 32) {
    if (isProduction) {
      errors.push('CRITICAL: JWT_SECRET in production must be at least 32 characters long.');
    } else {
      warnings.push('WARNING: JWT_SECRET is shorter than 32 characters.');
    }
  }

  // Check for insecure default JWT secrets
  const insecureDefaults = [
    'secret', 'jwtsecret', '123456', 'password',
    'tweno-enterprise-jwt-master-secret-2025',
    'default_secret', 'changeme'
  ];
  if (jwtSecret && insecureDefaults.includes(jwtSecret.toLowerCase())) {
    if (isProduction) {
      errors.push(`CRITICAL: Insecure default JWT_SECRET '${jwtSecret}' cannot be used in production.`);
    } else {
      warnings.push(`WARNING: Insecure default JWT_SECRET '${jwtSecret}' in use for development.`);
    }
  }

  if (isProduction) {
    if (!process.env.ALLOWED_ORIGINS) {
      warnings.push('WARNING: ALLOWED_ORIGINS not explicitly defined. Using restricted platform domain defaults.');
    }
  }

  if (errors.length > 0) {
    console.error('================================================================');
    console.error(' [FATAL SECURITY ERROR] SYSTEM STARTUP HALTED');
    console.error('================================================================');
    errors.forEach(err => console.error(` - ${err}`));
    console.error('================================================================');
    console.error(' Production deployment requires secure credentials to start.');
    console.error('================================================================');
    throw new Error(`Security configuration failed: ${errors.join('; ')}`);
  }

  if (warnings.length > 0 && process.env.NODE_ENV !== 'test') {
    warnings.forEach(w => console.warn(`[SecurityConfig] ${w}`));
  }

  return { ok: true, isProduction };
}

function redactSecrets(obj, depth = 0) {
  if (!obj || depth > 5) return obj;
  if (typeof obj !== 'object') return obj;

  const sensitiveKeys = [
    'password', 'password_hash', 'passwordHash', 'secret', 'key_secret', 'secret_hash',
    'api_key', 'apiKey', 'access_token', 'accessToken', 'waha_api_key', 'nvidia_api_key',
    'bot_token', 'telegram_bot_token', 'discord_bot_token', 'telegram_webhook_secret',
    'smtp_pass', 'smtp_password', 'token', 'authorization', 'secret_key', 'cookie',
    'pin', 'otp_code', 'captcha_token', 'refresh_token'
  ];

  if (Array.isArray(obj)) {
    return obj.map(item => redactSecrets(item, depth + 1));
  }

  const sanitized = {};
  for (const [key, value] of Object.entries(obj)) {
    const isSensitive = sensitiveKeys.some(s => key.toLowerCase().includes(s));
    if (isSensitive && typeof value === 'string') {
      if (value.length > 8) {
        sanitized[key] = value.slice(0, 3) + '••••••••' + value.slice(-3);
      } else {
        sanitized[key] = '••••••••';
      }
    } else if (typeof value === 'object' && value !== null) {
      sanitized[key] = redactSecrets(value, depth + 1);
    } else {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

module.exports = {
  validateSecurityConfig,
  redactSecrets
};
