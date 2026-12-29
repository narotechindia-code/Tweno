const express = require('express');
const router = express.Router();
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('crypto');
const db = require('../database/db');
const { safeFetch } = require('../utils/safeFetch');
const { sendSafeError } = require('../utils/logger');
const { logAudit } = require('../middleware/auth');

// ── GET /api/v1/storage/stores ────────────────────────────────────────────
// List all configured storage stores/buckets for the organization
router.get('/stores', (req, res) => {
  const orgId = req.organizationId || req.organization.id;

  try {
    const stores = db.prepare(`
      SELECT s.*, 
        (SELECT COUNT(*) FROM media WHERE organization_id = s.organization_id) as media_count
      FROM storage_stores s
      WHERE s.organization_id = ?
      ORDER BY s.is_default DESC, s.created_at ASC
    `).all(orgId);

    // Mask sensitive keys
    const sanitized = stores.map(s => ({
      ...s,
      access_key_masked: s.access_key ? '••••••••' + s.access_key.slice(-4) : '',
      has_secret: Boolean(s.secret_key)
    }));

    return res.json({ success: true, stores: sanitized });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to list storage stores', 500);
  }
});

// ── POST /api/v1/storage/stores ───────────────────────────────────────────
// Connect a new storage store (Cloudflare R2, AWS S3, Supabase, Local)
router.post('/stores', (req, res) => {
  const orgId = req.organizationId || req.organization.id;
  const { name, provider, endpoint_url, region, access_key, secret_key, is_default } = req.body;
  const bucket_name = req.body.bucket_name || req.body.bucket;

  if (!name || !bucket_name) {
    return res.status(400).json({ success: false, error: 'Store Name and Bucket Name are required.' });
  }

  const now = new Date().toISOString();
  const id = 'store-' + crypto.randomBytes(6).toString('hex');
  const finalDefault = is_default ? 1 : 0;

  try {
    if (finalDefault === 1) {
      db.prepare('UPDATE storage_stores SET is_default = 0 WHERE organization_id = ?').run(orgId);
    }

    db.prepare(`
      INSERT INTO storage_stores (
        id, organization_id, name, provider, endpoint_url, bucket_name, region,
        access_key, secret_key, is_default, quota_gb, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 5.0, ?, ?)
    `).run(
      id, orgId, name.trim(), provider || 's3', endpoint_url || '', bucket_name.trim(), region || 'auto',
      access_key || '', secret_key || '', finalDefault, now, now
    );

    logAudit(req, 'CREATE', 'STORAGE_STORE', id, `Connected storage store '${name}' (${provider})`);

    return res.status(201).json({ success: true, message: `Storage bucket '${name}' connected successfully.`, id, store_id: id, data: { id, name } });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to connect storage store', 500);
  }
});

// ── PUT /api/v1/storage/stores/:id ────────────────────────────────────────
router.put('/stores/:id', (req, res) => {
  const orgId = req.organizationId || req.organization.id;
  const { id } = req.params;
  const { name, provider, endpoint_url, bucket_name, region, access_key, secret_key, is_default } = req.body;
  const now = new Date().toISOString();

  try {
    const existing = db.prepare('SELECT * FROM storage_stores WHERE id = ? AND organization_id = ?').get(id, orgId);
    if (!existing) return res.status(404).json({ success: false, error: 'Storage store not found.' });

    if (is_default) {
      db.prepare('UPDATE storage_stores SET is_default = 0 WHERE organization_id = ?').run(orgId);
    }

    db.prepare(`
      UPDATE storage_stores
      SET name = ?, provider = ?, endpoint_url = ?, bucket_name = ?, region = ?,
          access_key = COALESCE(NULLIF(?, ''), access_key),
          secret_key = COALESCE(NULLIF(?, ''), secret_key),
          is_default = COALESCE(?, is_default),
          updated_at = ?
      WHERE id = ? AND organization_id = ?
    `).run(
      name || existing.name,
      provider || existing.provider,
      endpoint_url !== undefined ? endpoint_url : existing.endpoint_url,
      bucket_name || existing.bucket_name,
      region !== undefined ? region : existing.region,
      access_key !== undefined ? access_key : existing.access_key,
      secret_key !== undefined ? secret_key : existing.secret_key,
      is_default !== undefined ? (is_default ? 1 : 0) : existing.is_default,
      now,
      id,
      orgId
    );

    logAudit(req, 'UPDATE', 'STORAGE_STORE', id, `Updated storage store '${name || existing.name}'`);

    return res.json({ success: true, message: 'Storage store updated successfully.' });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to update storage store', 500);
  }
});

// ── DELETE /api/v1/storage/stores/:id ─────────────────────────────────────
router.delete('/stores/:id', (req, res) => {
  const orgId = req.organizationId || req.organization.id;
  const { id } = req.params;

  try {
    const store = db.prepare('SELECT * FROM storage_stores WHERE id = ? AND organization_id = ?').get(id, orgId);
    if (!store) return res.status(404).json({ success: false, error: 'Storage store not found.' });

    db.prepare('DELETE FROM storage_stores WHERE id = ? AND organization_id = ?').run(id, orgId);
    logAudit(req, 'DELETE', 'STORAGE_STORE', id, `Deleted storage store '${store.name}'`);

    return res.json({ success: true, message: 'Storage store deleted.' });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to delete storage store', 500);
  }
});

// ── POST /api/v1/storage/test & /api/v1/storage/test-connection ──────────────
// SSRF-Protected Storage Probe
const testStorageProbe = async (req, res) => {
  const { provider = 's3', endpoint_url, region, bucket_name } = req.body;

  try {
    if (provider === 'local') {
      const mediaRoot = path.join(__dirname, '../../data/media');
      const start = Date.now();
      if (!fs.existsSync(mediaRoot)) {
        fs.mkdirSync(mediaRoot, { recursive: true });
      }
      fs.accessSync(mediaRoot, fs.constants.R_OK | fs.constants.W_OK);
      const latency = Date.now() - start;
      return res.json({
        success: true,
        latency_ms: Math.max(1, latency),
        message: `Local server storage mount verified. Read/Write permissions active.`
      });
    }

    // Cloud Providers: Backblaze B2, AWS S3, Cloudflare R2, Supabase Storage
    let probeUrl = endpoint_url;
    if (!probeUrl || !probeUrl.trim()) {
      if (provider === 'backblaze') {
        probeUrl = `https://${bucket_name}.s3.${region || 'us-west-004'}.backblazeb2.com`;
      } else if (provider === 'r2') {
        probeUrl = `https://${bucket_name}.r2.cloudflarestorage.com`;
      } else if (provider === 'supabase') {
        probeUrl = `https://${bucket_name}.supabase.co/storage/v1/s3`;
      } else {
        probeUrl = `https://${bucket_name}.s3.${region || 'us-east-1'}.amazonaws.com`;
      }
    }

    if (!probeUrl.startsWith('http://') && !probeUrl.startsWith('https://')) {
      probeUrl = 'https://' + probeUrl;
    }

    const start = Date.now();
    try {
      const probeRes = await safeFetch(probeUrl, {
        method: 'HEAD',
        timeoutMs: 6000
      });
      const latency = Date.now() - start;

      if (probeRes.status < 500) {
        return res.json({
          success: true,
          latency_ms: latency,
          message: `Connection verified to ${provider.toUpperCase()} (${probeRes.status} ${probeRes.statusText || 'OK'}).`
        });
      } else {
        return res.status(502).json({
          success: false,
          error: `${provider.toUpperCase()} returned status ${probeRes.status} (${probeRes.statusText})`
        });
      }
    } catch (netErr) {
      return res.status(502).json({
        success: false,
        error: `Could not connect to ${provider.toUpperCase()} endpoint (${probeUrl}): ${netErr.message}`
      });
    }
  } catch (err) {
    return sendSafeError(res, err, 'Storage connection test failed', 500);
  }
};

router.post('/test', testStorageProbe);
router.post('/test-connection', testStorageProbe);

// ── GET /api/v1/storage/stats ─────────────────────────────────────────────
router.get('/stats', (req, res) => {
  const orgId = req.organizationId || req.organization.id;

  try {
    const stores = db.prepare('SELECT * FROM storage_stores WHERE organization_id = ?').all(orgId);
    const mediaItems = db.prepare('SELECT * FROM media WHERE organization_id = ?').all(orgId);

    const totalBytes = mediaItems.reduce((acc, m) => acc + (m.file_size_bytes || 524288), 0);
    const usedMb = totalBytes / (1024 * 1024);
    const quotaGb = stores[0]?.quota_gb || 5.0;
    const quotaMb = quotaGb * 1024;
    const remMb = Math.max(0, quotaMb - usedMb);

    return res.json({
      success: true,
      stats: {
        total_stores: stores.length,
        total_files: mediaItems.length,
        used_mb: parseFloat(usedMb.toFixed(2)),
        quota_gb: quotaGb,
        remaining_mb: parseFloat(remMb.toFixed(2)),
        percent_used: Math.min(100, parseFloat(((usedMb / quotaMb) * 100).toFixed(1)))
      }
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to fetch storage stats', 500);
  }
});

// ── POST /api/v1/storage/quota ────────────────────────────────────────────
router.post('/quota', (req, res) => {
  const orgId = req.organizationId || req.organization.id;
  const { quota_gb } = req.body;
  const q = parseFloat(quota_gb) || 5.0;

  try {
    db.prepare('UPDATE storage_stores SET quota_gb = ? WHERE organization_id = ?').run(q, orgId);
    logAudit(req, 'UPDATE', 'STORAGE_QUOTA', orgId, `Updated storage quota to ${q} GB`);
    return res.json({ success: true, message: `Storage quota updated to ${q} GB.` });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to update quota', 500);
  }
});

module.exports = router;
