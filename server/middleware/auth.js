// TWENO — AUTHENTICATION & MULTI-TENANT RBAC MIDDLEWARE
// JWT SESSION VALIDATION, IMPERSONATION GUARDS, TENANT ISOLATION, RBAC ENFORCEMENT & AUDIT LOGGING

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const db = require('../database/db');
const { genId } = require('../utils/id');
const { JWT_SECRET } = require('../utils/jwtSecret');

function hashSecret(secret) {
  if (!secret) return '';
  return crypto.createHash('sha256').update(String(secret)).digest('hex');
}

function authMiddleware(req, res, next) {
  try {
    const authHeader = req.headers['authorization'] || '';
    const rawToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : (req.query?.token ? String(req.query.token).trim() : (req.cookies?.tweno_token || null));
    const xApiKey = req.headers['x-api-key'];

    // --- PATH 1: Explicit x-api-key header ---
    if (xApiKey) {
      return apiKeyAuthMiddleware(req, res, next, xApiKey);
    }

    if (rawToken) {
      // --- PATH 2: JWT Session Token ---
      const isJwt = rawToken.startsWith('eyJ') || rawToken.split('.').length === 3;

      if (isJwt) {
        let decoded;
        try {
          decoded = jwt.verify(rawToken, JWT_SECRET);
        } catch (jwtErr) {
          return res.status(401).json({
            success: false,
            error: jwtErr.name === 'TokenExpiredError'
              ? 'Session expired. Please log in again.'
              : 'Invalid session token. Please log in.',
            code: 'JWT_INVALID'
          });
        }

        // Load organization from DB safely
        const targetOrgId = decoded.orgId || decoded.organizationId || decoded.organization_id || 'org-primary';
        const targetUserId = decoded.userId || decoded.id || decoded.sub;

        if (!targetUserId) {
          return res.status(401).json({ success: false, error: 'Invalid token payload: missing user identifier', code: 'INVALID_TOKEN' });
        }

        const org = db.prepare("SELECT * FROM organizations WHERE id = ? AND status = 'active'").get(String(targetOrgId));
        if (!org) {
          return res.status(403).json({ success: false, error: 'Organization not found or inactive', code: 'ORG_INACTIVE' });
        }

        // Load user from DB
        const user = db.prepare("SELECT * FROM users WHERE id = ? AND organization_id = ? AND status = 'active'").get(String(targetUserId), org.id);
        if (!user) {
          return res.status(401).json({ success: false, error: 'User account not found or deactivated', code: 'USER_NOT_FOUND' });
        }

        // Detect Impersonation
        const isImpersonated = Boolean(decoded.impersonatedBy || decoded.isImpersonation);
        const impersonatedBy = decoded.impersonatedBy || null;
        const impersonatedByUserId = decoded.impersonatedByUserId || null;

        // Attach permissions
        let permissions = new Set();
        let isSuperAdmin = false;

        let userPerms = {};
        try {
          userPerms = typeof user.permissions_json === 'string' ? JSON.parse(user.permissions_json || '{}') : (user.permissions_json || {});
        } catch (e) {
          userPerms = {};
        }

        const hasCustomPerms = Object.keys(userPerms).length > 0;

        if (user.role === 'Super Admin') {
          isSuperAdmin = true;
          permissions.add('*');
        } else if (hasCustomPerms) {
          isSuperAdmin = false;
          Object.entries(userPerms).forEach(([mod, p]) => {
            if (p && p.read) permissions.add(`${mod}:read`);
            if (p && p.write) permissions.add(`${mod}:write`);
            if (p && (p.read || p.write)) permissions.add(mod);
          });
        } else if (user.role === 'Admin') {
          permissions.add('*');
        } else {
          // Fallback to role_permissions table
          const roleRow = db.prepare('SELECT id FROM roles WHERE name = ? AND organization_id = ?').get(user.role, org.id);
          if (roleRow) {
            const perms = db.prepare('SELECT permission_id FROM role_permissions WHERE role_id = ?').all(roleRow.id);
            perms.forEach(p => permissions.add(p.permission_id));
          } else {
            // Built-in role fallback
            if (user.role === 'Support Agent') {
              ['inbox', 'inbox:read', 'inbox:write', 'customers', 'customers:read', 'customers:write', 'flows', 'flows:read', 'orders', 'orders:read', 'orders:write', 'media', 'media:read'].forEach(p => permissions.add(p));
            } else if (user.role === 'Viewer') {
              ['inbox', 'inbox:read', 'customers', 'customers:read', 'analytics', 'analytics:read'].forEach(p => permissions.add(p));
            }
          }
        }

        // Support Multi-Tenant Switching for Super Administrator accounts via 'x-organization-id' header
        let effectiveOrg = org;
        const requestedOrgId = req.headers['x-organization-id'];
        if (isSuperAdmin && requestedOrgId && requestedOrgId !== org.id && requestedOrgId !== 'all') {
          const targetOrg = db.prepare("SELECT * FROM organizations WHERE id = ? AND status = 'active'").get(requestedOrgId);
          if (targetOrg) {
            effectiveOrg = targetOrg;
          }
        }

        req.organization = effectiveOrg;
        req.organizationId = effectiveOrg.id;
        req.primaryOrgId = org.id;
        req.user = user;
        req.isSuperAdmin = isSuperAdmin;
        req.isImpersonated = isImpersonated;
        req.impersonatedBy = impersonatedBy;
        req.impersonatedByUserId = impersonatedByUserId;
        req.permissions = permissions;
        req.hasPermission = (perm) => permissions.has('*') || permissions.has(perm);
        return next();
      } else {
        // --- PATH 3: Developer API Key passed as Bearer Token ---
        return apiKeyAuthMiddleware(req, res, next, rawToken);
      }
    }

    // --- PATH 4: No credentials at all → 401 Unauthorized ---
    return res.status(401).json({
      success: false,
      error: 'Authentication required. Please log in at /login.',
      code: 'NO_AUTH'
    });

  } catch (err) {
    console.error('Authentication error:', err.message);
    res.status(500).json({ success: false, error: 'Internal Authentication Error' });
  }
}

// Enterprise Developer API Key Middleware with SHA-256 Validation, Lifecycle Guard & Request Logging
function apiKeyAuthMiddleware(req, res, next, rawKey) {
  const startTime = Date.now();
  const rawKeyClean = String(rawKey || '').trim();
  if (!rawKeyClean) {
    return res.status(401).json({ success: false, error: 'Invalid API Key' });
  }
  const keyHash = hashSecret(rawKeyClean);
  const now = new Date().toISOString();

  // Prefer SHA-256 secret_hash match; only allow legacy plaintext match if secret_hash is absent
  const key = db.prepare(`
    SELECT * FROM api_keys 
    WHERE secret_hash = ? OR (secret_hash IS NULL AND key_secret = ?)
  `).get(keyHash, rawKeyClean);

  const ip = req.ip || req.connection?.remoteAddress || '127.0.0.1';
  const userAgent = req.headers['user-agent'] || 'Unknown';
  const endpoint = req.originalUrl || req.url;
  const method = req.method;

  const logRequest = (statusCode, errorReason = null) => {
    try {
      if (key) {
        const logId = genId('log');
        const duration = Date.now() - startTime;
        db.prepare(`
          INSERT INTO api_key_logs (id, organization_id, api_key_id, endpoint, method, status_code, response_time_ms, ip_address, user_agent, error_reason, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(logId, key.organization_id, key.id, endpoint, method, statusCode, duration, ip, userAgent, errorReason, now);
      }
    } catch (e) {}
  };

  if (!key) {
    return res.status(401).json({ success: false, error: 'Invalid API Key' });
  }

  // Check key status lifecycle
  if (key.status === 'revoked') {
    logRequest(401, 'API key has been revoked');
    return res.status(401).json({ success: false, error: 'Authentication Failed: API key has been revoked' });
  }

  if (key.status === 'suspended') {
    logRequest(401, 'API key is suspended');
    return res.status(401).json({ success: false, error: 'Authentication Failed: API key is suspended' });
  }

  // Check explicit expiration date
  if (key.expires_at && new Date(key.expires_at) <= new Date()) {
    db.prepare("UPDATE api_keys SET status = 'expired' WHERE id = ?").run(key.id);
    logRequest(401, 'API key has expired');
    return res.status(401).json({ success: false, error: 'Authentication Failed: API key has expired' });
  }

  // Check inactivity timeout
  if (key.inactivity_timeout_days && key.last_used_at) {
    const lastUsedMs = new Date(key.last_used_at).getTime();
    const maxInactiveMs = key.inactivity_timeout_days * 24 * 60 * 60 * 1000;
    if (Date.now() - lastUsedMs > maxInactiveMs) {
      db.prepare("UPDATE api_keys SET status = 'expired' WHERE id = ?").run(key.id);
      logRequest(401, `API key expired due to ${key.inactivity_timeout_days} days of inactivity`);
      return res.status(401).json({ success: false, error: `Authentication Failed: API key expired due to ${key.inactivity_timeout_days} days of inactivity` });
    }
  }

  // Enforce Rate Limit per minute
  const rateLimitVal = key.rate_limit_per_min || 60;
  const oneMinAgo = new Date(Date.now() - 60000).toISOString();
  const recentReqs = db.prepare(`
    SELECT COUNT(*) as count FROM api_key_logs 
    WHERE api_key_id = ? AND created_at >= ?
  `).get(key.id, oneMinAgo);

  if (recentReqs && recentReqs.count >= rateLimitVal) {
    logRequest(429, 'Rate limit exceeded');
    return res.status(429).json({ success: false, error: `Rate limit exceeded: maximum ${rateLimitVal} requests per minute` });
  }

  // Attach organization context
  const org = db.prepare("SELECT * FROM organizations WHERE id = ?").get(key.organization_id);
  if (!org || org.status !== 'active') {
    logRequest(403, 'Organization is inactive');
    return res.status(403).json({ success: false, error: 'Organization is inactive or suspended' });
  }

  // Parse permissions (fail closed on malformed permissions JSON)
  let permissions = new Set();
  try {
    const perms = typeof key.permissions === 'string' ? JSON.parse(key.permissions) : key.permissions;
    if (Array.isArray(perms)) perms.forEach(p => permissions.add(p));
  } catch (e) {
    permissions = new Set();
  }

  req.organization = org;
  req.organizationId = org.id;
  req.apiKey = key;
  req.user = { id: 'api-key-' + key.id, name: `API Key: ${key.name}`, role: 'API Client' };
  req.permissions = permissions;
  req.isSuperAdmin = false;
  req.isImpersonated = false;
  req.hasPermission = (perm) => permissions.has('*') || permissions.has(perm);

  // Update last used timestamp
  db.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').run(now, key.id);

  res.on('finish', () => {
    logRequest(res.statusCode, res.statusCode >= 400 ? `HTTP ${res.statusCode}` : null);
  });

  next();
}

// Granular RBAC Route Guard
function requirePermission(permKey) {
  return (req, res, next) => {
    if (!req.hasPermission || !req.hasPermission(permKey)) {
      return res.status(403).json({
        success: false,
        error: `Access Denied: Missing required permission '${permKey}'`,
        required_permission: permKey
      });
    }
    next();
  };
}

// Role-Based Authorization Guard
function requireRole(allowedRoles = []) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, error: 'Authentication required' });
    }

    const rolesList = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];
    const userRole = req.user.role;

    if (userRole === 'Super Admin' || rolesList.includes(userRole)) {
      return next();
    }

    return res.status(403).json({
      success: false,
      error: `Access Denied: Role '${userRole}' is not authorized to access this resource.`,
      required_roles: rolesList
    });
  };
}

// Super Admin Only Guard
function requireSuperAdmin(req, res, next) {
  if (!req.user || (req.user.role !== 'Super Admin' && !req.isSuperAdmin)) {
    return res.status(403).json({
      success: false,
      error: 'Access Denied: Super Administrator privileges required.',
      code: 'SUPER_ADMIN_REQUIRED'
    });
  }
  next();
}

// Disallow Impersonated Sessions from Performing Sensitive Actions
function requireNotImpersonated(req, res, next) {
  if (req.isImpersonated) {
    return res.status(403).json({
      success: false,
      error: 'Security Notice: This sensitive operation cannot be performed during an active impersonation session.',
      code: 'IMPERSONATION_RESTRICTED'
    });
  }
  next();
}

// Channel Enablement Server-Side Guard
function checkChannelEnabled(channelName) {
  return (req, res, next) => {
    const org = req.organization;
    if (!org) {
      return res.status(401).json({ success: false, error: 'Unauthenticated organization context' });
    }

    const flagName = `${channelName.toLowerCase()}_enabled`;
    const isEnabled = org[flagName] === 1 || org[flagName] === undefined;

    if (!isEnabled) {
      return res.status(403).json({
        success: false,
        error: `The ${channelName.toUpperCase()} channel is disabled for organization '${org.name}'. Please contact platform administration to enable this capability.`,
        channel: channelName,
        code: 'CHANNEL_DISABLED'
      });
    }
    next();
  };
}

// Feature Flag Server-Side Guard
function checkFeatureEnabled(featureName) {
  return (req, res, next) => {
    const org = req.organization;
    if (!org) {
      return res.status(401).json({ success: false, error: 'Unauthenticated organization context' });
    }

    const flagName = `${featureName.toLowerCase()}_enabled`;
    const isEnabled = org[flagName] === 1 || org[flagName] === undefined;

    if (!isEnabled) {
      return res.status(403).json({
        success: false,
        error: `The feature '${featureName}' is disabled for organization '${org.name}'.`,
        feature: featureName,
        code: 'FEATURE_DISABLED'
      });
    }
    next();
  };
}

// Immutable Audit Log Writer
function logAudit(req, action, entityType, entityId, description) {
  try {
    const id = genId('aud');
    const orgId = req.organizationId || req.organization?.id || 'org-primary';
    let userName = req.user ? req.user.name : 'System';

    if (req.isImpersonated && req.impersonatedBy) {
      userName = `${userName} (Impersonated by ${req.impersonatedBy})`;
    }

    const ip = req.ip || req.connection?.remoteAddress || '127.0.0.1';
    const now = new Date().toISOString();

    const insert = db.prepare(`
      INSERT INTO audit_logs (id, organization_id, user_name, action, entity_type, entity_id, description, ip_address, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insert.run(id, orgId, userName, action, entityType, entityId || null, description, ip, now);
  } catch (err) {
    console.error('Failed to write audit log:', err.message);
  }
}

module.exports = {
  authMiddleware,
  apiKeyAuthMiddleware,
  requirePermission,
  requireRole,
  requireSuperAdmin,
  requireNotImpersonated,
  checkChannelEnabled,
  checkFeatureEnabled,
  logAudit,
  hashSecret
};
