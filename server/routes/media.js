// TWENO — SECURE MEDIA LIBRARY & DOCUMENT INGESTION CONTROLLER
// MULTI-TENANT ACCESS CONTROLS, MAGIC BYTES INSPECTION, PATH TRAVERSAL GUARDS, SAFE REDIRECTS

const express = require('express');
const router = express.Router();
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const db = require('../database/db');
const { authMiddleware, logAudit, checkFeatureEnabled } = require('../middleware/auth');
const { genId } = require('../utils/id');
const { JWT_SECRET } = require('../utils/jwtSecret');
const { validateUploadContent, verifySafePath, generateSafeFilename, detectMagicMimeType } = require('../utils/fileValidator');
const { uploadLimiter } = require('../utils/rateLimiters');
const { sendSafeError } = require('../utils/logger');
const CloudStorage = require('../services/cloudStorage');
const urlHelper = require('../services/urlHelper');

const MEDIA_ROOT = path.join(__dirname, '../../data/media');
if (!fs.existsSync(MEDIA_ROOT)) {
  fs.mkdirSync(MEDIA_ROOT, { recursive: true });
}

// Trusted Cloud Storage Domains Allowlist for Safe Redirects
const TRUSTED_STORAGE_DOMAINS = [
  'supabase.co',
  'supabase.in',
  'r2.cloudflarestorage.com',
  'amazonaws.com',
  'backblazeb2.com',
  'cloudinary.com'
];

if (process.env.PUBLIC_APP_URL) {
  try {
    TRUSTED_STORAGE_DOMAINS.push(new URL(process.env.PUBLIC_APP_URL).hostname.toLowerCase());
  } catch (e) {}
}

function isSafeStorageRedirectUrl(urlString) {
  if (!urlString || typeof urlString !== 'string') return false;
  try {
    const parsed = new URL(urlString);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const hostname = parsed.hostname.toLowerCase();
    return TRUSTED_STORAGE_DOMAINS.some(domain => hostname === domain || hostname.endsWith('.' + domain));
  } catch (e) {
    return false;
  }
}

// Helper: Find exact media record (Eliminates insecure LIKE %path% searching)
function findMediaRecord(idOrPath, orgId = null) {
  if (!idOrPath) return null;
  const clean = String(idOrPath).trim();

  if (orgId) {
    return db.prepare('SELECT * FROM media WHERE id = ? AND organization_id = ?').get(clean, orgId);
  }
  return db.prepare('SELECT * FROM media WHERE id = ?').get(clean);
}

// Helper: Verify signed media token
function verifySignedMediaToken(token, mediaId) {
  if (!token) return false;
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    return decoded.mediaId === mediaId && decoded.type === 'media_access';
  } catch (e) {
    return false;
  }
}

// ==========================================
// 1. PUBLIC / SIGNED / AUTHENTICATED MEDIA RETRIEVAL
// ==========================================

// GET /api/v1/media/:id/file (Supports public flag, signed tokens, or Bearer auth)
router.get(['/:id/file', '/:id/download', '/:id/preview'], (req, res) => {
  const mediaId = req.params.id;
  const signedToken = req.query.token;
  const targetOrgHeader = req.headers['x-organization-id'];

  // 1. Find record in DB (scoped to organization if x-organization-id is explicitly passed)
  const media = findMediaRecord(mediaId, targetOrgHeader);
  if (!media) {
    return res.status(404).json({ success: false, error: 'Media file not found' });
  }

  // 2. Authorization Check:
  // Allowed if:
  // - Media is explicitly marked is_public = 1
  // - A valid signed token is presented
  // - The request contains a valid Bearer JWT / API Key belonging to the media's organization
  let isAuthorized = Boolean(media.is_public === 1);

  if (!isAuthorized && signedToken) {
    isAuthorized = verifySignedMediaToken(signedToken, media.id);
  }

  if (!isAuthorized) {
    const authHeader = req.headers['authorization'] || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const xApiKey = req.headers['x-api-key'];

    if (token) {
      try {
        const decoded = jwt.verify(token, JWT_SECRET);
        const callerOrgId = decoded.orgId || decoded.organizationId;
        if (callerOrgId === media.organization_id || decoded.role === 'Super Admin') {
          isAuthorized = true;
        }
      } catch (e) {}
    } else if (xApiKey) {
      const cleanKey = String(xApiKey).trim();
      const keyHash = crypto.createHash('sha256').update(cleanKey).digest('hex');
      const key = db.prepare(`
        SELECT organization_id, status, expires_at FROM api_keys
        WHERE (secret_hash = ? OR (secret_hash IS NULL AND key_secret = ?))
      `).get(keyHash, cleanKey);
      const isNotExpired = key && (!key.expires_at || new Date(key.expires_at) > new Date());
      if (key && key.status === 'active' && isNotExpired && key.organization_id === media.organization_id) {
        isAuthorized = true;
      }
    }
  }

  if (!isAuthorized) {
    return res.status(403).json({
      success: false,
      error: 'Access Denied: You do not have authorization to access this private media asset.',
      code: 'MEDIA_AUTH_REQUIRED'
    });
  }

  // 3. Check for Cloud Storage Redirect
  if (media.metadata_json) {
    try {
      const meta = typeof media.metadata_json === 'string' ? JSON.parse(media.metadata_json) : media.metadata_json;
      if (meta.public_url && meta.public_url.startsWith('http')) {
        if (isSafeStorageRedirectUrl(meta.public_url)) {
          return res.redirect(302, meta.public_url);
        } else {
          console.warn(`[MediaSecurity] Blocked unsafe redirect to: ${meta.public_url}`);
        }
      }
    } catch (e) {}
  }

  // 4. Resolve & Guard Local File Path against Traversal
  try {
    let filePath;
    if (media.storage_path && path.isAbsolute(media.storage_path)) {
      filePath = verifySafePath(MEDIA_ROOT, path.relative(MEDIA_ROOT, media.storage_path));
    } else {
      filePath = verifySafePath(MEDIA_ROOT, media.organization_id, media.filename || media.id);
    }

    if (!fs.existsSync(filePath)) {
      // Check direct organization root fallback
      filePath = verifySafePath(MEDIA_ROOT, media.organization_id, `${media.id}.${media.extension || 'bin'}`);
      if (!fs.existsSync(filePath)) {
        return res.status(404).json({ success: false, error: 'Media file content not found on server' });
      }
    }

    // Set Security Headers
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.setHeader('Cache-Control', media.is_public ? 'public, max-age=86400' : 'private, no-cache');

    const mimeType = media.mime_type || 'application/octet-stream';
    res.setHeader('Content-Type', mimeType);

    if (req.path.includes('/download')) {
      const safeDownloadName = (media.filename || 'download').replace(/[^a-zA-Z0-9._-]/g, '');
      res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
    }

    return res.sendFile(filePath);
  } catch (pathErr) {
    console.error('[MediaSecurity] File resolution error:', pathErr.message);
    return res.status(400).json({ success: false, error: 'Invalid file request' });
  }
});

// ==========================================
// 2. AUTHENTICATED MEDIA MANAGEMENT ROUTES
// ==========================================

router.use(authMiddleware);
router.use(checkFeatureEnabled('media_library'));

// GET /api/v1/media — List Media Assets for Current Organization
router.get('/', (req, res) => {
  const orgId = req.organizationId;
  const { folder, type, search, sort = 'created_at_desc', is_public } = req.query;

  let query = 'SELECT * FROM media WHERE organization_id = ?';
  const params = [orgId];

  if (type === 'archived') {
    query += ' AND is_archived = 1';
  } else {
    query += ' AND COALESCE(is_archived, 0) = 0';
  }

  if (folder && folder !== 'all') {
    query += ' AND folder = ?';
    params.push(folder);
  }

  if (type && type !== 'all') {
    if (type === 'image' || type === 'video' || type === 'audio' || type === 'document') {
      query += ' AND file_type = ?';
      params.push(type);
    }
  }

  if (is_public !== undefined) {
    query += ' AND is_public = ?';
    params.push(is_public === 'true' || is_public === '1' ? 1 : 0);
  }

  if (search && search.trim()) {
    query += ' AND (filename LIKE ? OR tags_json LIKE ?)';
    const s = `%${search.trim()}%`;
    params.push(s, s);
  }

  query += ' ORDER BY created_at DESC';

  const items = db.prepare(query).all(...params);
  const totalCount = items.length;
  const totalBytes = items.reduce((acc, cur) => acc + (cur.file_size_bytes || 0), 0);

  res.json({
    success: true,
    data: items,
    meta: {
      total: totalCount,
      total_bytes: totalBytes,
      total_mb: (totalBytes / (1024 * 1024)).toFixed(2)
    }
  });
});

// POST /api/v1/media/upload — Secure Upload with Magic Bytes Inspection
router.post('/upload', uploadLimiter, async (req, res) => {
  const orgId = req.organizationId;
  let { data_base64, filename, name, raw_text, folder = 'General', is_public = 0, tags = [] } = req.body;
  filename = filename || name || 'upload.bin';

  if (!data_base64 && raw_text) {
    data_base64 = Buffer.from(raw_text, 'utf8').toString('base64');
  }

  if (!data_base64) {
    return res.status(400).json({ success: false, error: 'Base64 file data or raw_text is required' });
  }

  try {
    const orgDir = verifySafePath(MEDIA_ROOT, orgId);
    if (!fs.existsSync(orgDir)) {
      fs.mkdirSync(orgDir, { recursive: true });
    }

    let buffer;
    let declaredMime = null;
    const matches = data_base64.match(/^data:([A-Za-z-+\/0-9.]+);base64,(.+)$/);
    if (matches && matches.length === 3) {
      declaredMime = matches[1];
      buffer = Buffer.from(matches[2], 'base64');
    } else {
      buffer = Buffer.from(data_base64, 'base64');
    }

    // 1. Inspect Magic Bytes & Validate Upload Content
    const validation = validateUploadContent({
      buffer,
      originalName: filename,
      declaredMimeType: declaredMime
    });

    const fileSizeBytes = buffer.length;
    const detectedMime = validation.detectedMime;
    const safeExt = validation.safeExtension;
    const id = genId('med');
    const safeFilename = generateSafeFilename('asset', safeExt);
    const targetFilePath = verifySafePath(orgDir, safeFilename);

    // Write file securely
    fs.writeFileSync(targetFilePath, buffer);

    let category = 'document';
    if (detectedMime.startsWith('image/')) category = 'image';
    else if (detectedMime.startsWith('video/')) category = 'video';
    else if (detectedMime.startsWith('audio/')) category = 'audio';

    const now = new Date().toISOString();
    const publicUrl = `/api/v1/media/${id}/file`;

    db.prepare(`
      INSERT INTO media (
        id, organization_id, original_name, filename, file_type, category,
        mime_type, extension, file_size, file_size_bytes, storage_provider,
        storage_path, folder, is_public, tags, tags_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'local', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, orgId, filename.replace(/[^a-zA-Z0-9._-]/g, '_'), filename.replace(/[^a-zA-Z0-9._-]/g, '_'),
      category, category, detectedMime, safeExt.replace('.', ''),
      fileSizeBytes, fileSizeBytes, targetFilePath, folder, is_public ? 1 : 0,
      JSON.stringify(tags), JSON.stringify(tags), now, now
    );

    logAudit(req, 'UPLOAD', 'MEDIA', id, `Uploaded media asset '${filename}' (${category}, ${(fileSizeBytes / 1024).toFixed(1)} KB)`);

    res.status(201).json({
      success: true,
      message: 'Media uploaded and verified successfully',
      data: {
        id,
        filename,
        original_name: filename,
        file_type: category,
        category,
        mime_type: detectedMime,
        file_size_bytes: fileSizeBytes,
        file_size: fileSizeBytes,
        url: publicUrl,
        is_public: !!is_public
      }
    });
  } catch (err) {
    sendSafeError(res, err, 'Media upload failed: ' + err.message, 400);
  }
});

// POST /api/v1/media/:id/ingest-ai — Ingest document media into KnowBot RAG Knowledge Base
router.post('/:id/ingest-ai', async (req, res) => {
  const orgId = req.organizationId;
  const media = db.prepare('SELECT * FROM media WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!media) return res.status(404).json({ success: false, error: 'Media asset not found' });

  try {
    let textContent = '';
    if (media.storage_path && fs.existsSync(media.storage_path)) {
      textContent = fs.readFileSync(media.storage_path, 'utf8');
    }

    const kbId = genId('kb');
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO knowledge_base (id, organization_id, title, category, content, tags, status, version, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'Published', 1, ?, ?)
    `).run(kbId, orgId, media.original_name || media.filename || 'Document Ingestion', 'Documentation', textContent || 'Uploaded document content', 'media,ai,ingestion', now, now);

    db.prepare('UPDATE media SET is_ai_knowledge_source = 1, knowledge_base_id = ?, updated_at = ? WHERE id = ?').run(kbId, now, media.id);

    logAudit(req, 'INGEST', 'MEDIA_AI', media.id, `Ingested document '${media.original_name || media.filename}' into AI Knowledge Base`);

    res.json({
      success: true,
      message: 'Media successfully ingested into AI Knowledge Base',
      knowledgeBaseId: kbId
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to ingest media into AI: ' + err.message, 500);
  }
});

// POST /api/v1/media/:id/generate-flow — Generate WhatsApp interactive flow draft from document
router.post('/:id/generate-flow', async (req, res) => {
  const orgId = req.organizationId;
  const media = db.prepare('SELECT * FROM media WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!media) return res.status(404).json({ success: false, error: 'Media asset not found' });

  try {
    const flowId = genId('flow');
    const now = new Date().toISOString();
    const flowName = `Flow — ${media.original_name || media.filename || 'Media Knowledge'}`;

    db.prepare(`
      INSERT INTO flows (id, organization_id, name, description, status, is_active, created_at, updated_at)
      VALUES (?, ?, ?, 'Auto-generated conversational flow from uploaded document', 'draft', 0, ?, ?)
    `).run(flowId, orgId, flowName, now, now);

    res.status(201).json({
      success: true,
      message: 'Conversation flow draft generated successfully',
      flowId
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to generate flow: ' + err.message, 500);
  }
});

// POST /api/v1/media/:id/signed-url — Generate short-lived signed access token for messaging recipients
router.post('/:id/signed-url', (req, res) => {
  const orgId = req.organizationId;
  const media = db.prepare('SELECT id, organization_id, is_public FROM media WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!media) return res.status(404).json({ success: false, error: 'Media not found' });

  const token = jwt.sign(
    { mediaId: media.id, orgId: media.organization_id, type: 'media_access' },
    JWT_SECRET,
    { expiresIn: '24h' }
  );

  const appUrl = urlHelper.getPublicAppUrl(req).replace(/\/+$/, '');
  const signedUrl = `${appUrl}/api/v1/media/${encodeURIComponent(media.id)}/file?token=${encodeURIComponent(token)}`;

  res.json({
    success: true,
    signed_url: signedUrl,
    token,
    expires_in: '24h'
  });
});

// DELETE /api/v1/media/:id
router.delete('/:id', (req, res) => {
  const orgId = req.organizationId;
  const media = db.prepare('SELECT * FROM media WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!media) return res.status(404).json({ success: false, error: 'Media not found' });

  try {
    if (media.storage_path && fs.existsSync(media.storage_path)) {
      try { fs.unlinkSync(media.storage_path); } catch (e) {}
    }

    db.prepare('DELETE FROM media WHERE id = ? AND organization_id = ?').run(media.id, orgId);
    logAudit(req, 'DELETE', 'MEDIA', media.id, `Deleted media asset '${media.filename || media.original_name}'`);

    res.json({ success: true, message: 'Media asset deleted successfully' });
  } catch (err) {
    sendSafeError(res, err, 'Failed to delete media asset', 500);
  }
});

function requireIds(ids, res) {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500 || ids.some(id => typeof id !== 'string' || !id.trim())) {
    res.status(400).json({ success: false, error: 'Provide between 1 and 500 media IDs.' });
    return false;
  }
  return true;
}

// Batch operations are tenant-scoped and use an explicit ID list; no filename
// or path input reaches the file system from the client.
router.post('/batch-archive', (req, res) => {
  const { ids, archive = true } = req.body;
  if (!requireIds(ids, res)) return;
  const placeholders = ids.map(() => '?').join(',');
  const result = db.prepare(`UPDATE media SET is_archived = ?, updated_at = ? WHERE organization_id = ? AND id IN (${placeholders})`).run(archive ? 1 : 0, new Date().toISOString(), req.organizationId, ...ids);
  logAudit(req, archive ? 'ARCHIVE' : 'RESTORE', 'MEDIA', ids.join(','), `${archive ? 'Archived' : 'Restored'} ${result.changes} media asset(s)`);
  res.json({ success: true, changed: result.changes, message: `${archive ? 'Archived' : 'Restored'} ${result.changes} media asset(s)` });
});

router.post('/move-folder', (req, res) => {
  const { ids, folder } = req.body;
  if (!requireIds(ids, res)) return;
  const safeFolder = String(folder || '').trim();
  if (!/^[\p{L}\p{N} _-]{1,80}$/u.test(safeFolder)) return res.status(400).json({ success: false, error: 'Folder name contains unsupported characters.' });
  const placeholders = ids.map(() => '?').join(',');
  const result = db.prepare(`UPDATE media SET folder = ?, updated_at = ? WHERE organization_id = ? AND id IN (${placeholders})`).run(safeFolder, new Date().toISOString(), req.organizationId, ...ids);
  logAudit(req, 'MOVE', 'MEDIA', ids.join(','), `Moved ${result.changes} media asset(s) to '${safeFolder}'`);
  res.json({ success: true, changed: result.changes, message: `Moved ${result.changes} media asset(s)` });
});

router.post('/batch-delete', (req, res) => {
  const { ids } = req.body;
  if (!requireIds(ids, res)) return;
  const placeholders = ids.map(() => '?').join(',');
  const assets = db.prepare(`SELECT * FROM media WHERE organization_id = ? AND id IN (${placeholders})`).all(req.organizationId, ...ids);
  for (const asset of assets) {
    if (!asset.storage_path || !fs.existsSync(asset.storage_path)) continue;
    const safePath = verifySafePath(MEDIA_ROOT, path.relative(MEDIA_ROOT, asset.storage_path));
    fs.unlinkSync(safePath);
  }
  const result = db.prepare(`DELETE FROM media WHERE organization_id = ? AND id IN (${placeholders})`).run(req.organizationId, ...ids);
  logAudit(req, 'DELETE', 'MEDIA', ids.join(','), `Deleted ${result.changes} media asset(s)`);
  res.json({ success: true, deleted: result.changes, message: `Deleted ${result.changes} media asset(s)` });
});

router.post('/sync-cloud', async (req, res) => {
  try {
    const result = await CloudStorage.syncAllToCloud(req.organizationId);
    if (!result.provider) return res.status(409).json({ success: false, code: 'CLOUD_STORAGE_NOT_CONFIGURED', error: result.message || 'Configure a non-local storage provider before syncing.' });
    logAudit(req, 'SYNC', 'MEDIA', null, `Synced ${result.count} of ${result.total} media asset(s) to ${result.provider}`);
    res.json({ success: true, ...result, message: `Synced ${result.count} of ${result.total} media asset(s) to ${result.provider}` });
  } catch (err) {
    sendSafeError(res, err, 'Cloud sync failed', 500);
  }
});

module.exports = router;
