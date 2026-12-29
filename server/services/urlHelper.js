// TWENO — PUBLIC URL CONFIGURATION & RESOLUTION UTILITY
// DERIVES HOSTNAMES FROM ENVIRONMENT (CLOUDFLARE TUNNEL) WITH GRACEFUL LOCALHOST FALLBACKS

const jwt = require('jsonwebtoken');
const db = require('../database/db');
const { getJwtSecret } = require('../utils/jwtSecret');

function getHostFallback(req) {
  const localPort = Number(process.env.CRM_PORT || process.env.PORT) || 4000;
  const fallback = process.env.PUBLIC_APP_URL || `http://localhost:${localPort}`;
  if (!req) return fallback;
  const protocol = req.headers ? (String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim()) : 'http';
  const host = req.headers ? (req.headers['x-forwarded-host'] || (req.get ? req.get('host') : `localhost:${localPort}`)) : `localhost:${localPort}`;
  if (host.includes('localhost') || host.includes('127.0.0.1')) {
    return process.env.PUBLIC_APP_URL || `http://${host}`;
  }
  return `${protocol}://${host}`;
}

function getPublicAppUrl(req) {
  return process.env.PUBLIC_APP_URL || getHostFallback(req);
}

function getPublicApiUrl(req) {
  return process.env.PUBLIC_API_URL || `${getPublicAppUrl(req)}/api/v1`;
}

function getApiBaseUrl(req) {
  if (process.env.API_BASE_URL) return process.env.API_BASE_URL;
  if (process.env.PUBLIC_API_URL) return `${process.env.PUBLIC_API_URL}/api/v1`;
  return `${getHostFallback(req)}/api/v1`;
}

function getPublicWebhookUrl(req) {
  return process.env.PUBLIC_WEBHOOK_URL || getHostFallback(req);
}

/**
 * Generate a signed temporary token for outbound private media links
 */
function generateSignedMediaToken(mediaId, orgId, expiresIn = '48h') {
  const secret = getJwtSecret();
  return jwt.sign(
    { mediaId, orgId, type: 'media_access' },
    secret,
    { expiresIn: typeof expiresIn === 'number' ? `${expiresIn}s` : expiresIn }
  );
}

/**
 * Verify a signed temporary media token
 */
function verifySignedMediaToken(mediaId, orgId, token) {
  if (!token) return false;
  const secret = getJwtSecret();
  try {
    const decoded = jwt.verify(token, secret);
    if (decoded.type !== 'media_access') return false;
    if (decoded.mediaId !== mediaId) return false;
    if (orgId && decoded.orgId !== orgId) return false;
    return true;
  } catch (err) {
    return false;
  }
}

/**
 * Resolves any media asset (relative URL, media ID, local path, or external link)
 * to an absolute, publicly accessible URL for WhatsApp (Meta/WAHA), Email, SMS, & Customer Browsers.
 */
function resolvePublicMediaUrl(mediaUrl, req) {
  if (!mediaUrl) return '';
  const trimmed = String(mediaUrl).trim();

  // 1. If already an absolute external HTTPS URL (Supabase, S3, R2, CDN), return directly
  if ((trimmed.startsWith('http://') || trimmed.startsWith('https://')) && !trimmed.includes('localhost') && !trimmed.includes('127.0.0.1')) {
    return trimmed;
  }

  // 2. Extract ID or filename
  let targetId = trimmed;
  if (trimmed.includes('/media/')) {
    const parts = trimmed.split('/media/');
    const idWithAction = parts[1] || '';
    targetId = idWithAction.split('/')[0] || trimmed;
  }
  targetId = targetId.replace(/\.[^/.]+$/, ''); // Clean extension

  // 3. Query DB for direct Cloud Storage URL (e.g. Supabase S3) or public flag
  let signedToken = '';
  try {
    const mediaRec = db.prepare('SELECT id, organization_id, is_public, metadata_json FROM media WHERE id = ?').get(targetId);
    if (mediaRec) {
      if (mediaRec.metadata_json) {
        const meta = typeof mediaRec.metadata_json === 'string' ? JSON.parse(mediaRec.metadata_json) : mediaRec.metadata_json;
        if (meta.public_url && meta.public_url.startsWith('http') && !meta.public_url.includes('localhost')) {
          return meta.public_url;
        }
      }
      if (!mediaRec.is_public) {
        signedToken = generateSignedMediaToken(mediaRec.id, mediaRec.organization_id, '48h');
      }
    }
  } catch (e) {}

  // 4. Fallback to public App URL with signed token if private
  const appUrl = getPublicAppUrl(req).replace(/\/+$/, '');
  const tokenQuery = signedToken ? `?token=${encodeURIComponent(signedToken)}` : '';
  return `${appUrl}/api/v1/media/${encodeURIComponent(targetId)}/file${tokenQuery}`;
}

module.exports = {
  getPublicAppUrl,
  getPublicApiUrl,
  getApiBaseUrl,
  getPublicWebhookUrl,
  generateSignedMediaToken,
  verifySignedMediaToken,
  resolvePublicMediaUrl
};
