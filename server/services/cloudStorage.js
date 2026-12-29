// TWENO CLOUD STORAGE ENGINE
// MULTI-CLOUD ADAPTER: SUPABASE STORAGE, CLOUDFLARE R2, AWS S3, BACKBLAZE B2, LOCAL DISK

const crypto = require('crypto');
const fs = require('node:fs');
const path = require('node:path');
const db = require('../database/db');

const MEDIA_ROOT = path.join(__dirname, '../../data/media');
if (!fs.existsSync(MEDIA_ROOT)) {
  fs.mkdirSync(MEDIA_ROOT, { recursive: true });
}

class CloudStorage {
  static getOrgMediaDir(orgId) {
    const orgDir = path.join(MEDIA_ROOT, orgId);
    if (!fs.existsSync(orgDir)) {
      fs.mkdirSync(orgDir, { recursive: true });
    }
    return orgDir;
  }

  static getActiveStore(orgId) {
    // 1. Check for explicit default store for org
    let store = db.prepare('SELECT * FROM storage_stores WHERE organization_id = ? AND is_default = 1').get(orgId);
    if (!store) {
      // 2. Check for any store for org
      store = db.prepare('SELECT * FROM storage_stores WHERE organization_id = ? ORDER BY created_at ASC LIMIT 1').get(orgId);
    }
    return store;
  }

  static getSignatureKey(key, dateStamp, regionName, serviceName) {
    const kDate = crypto.createHmac('sha256', 'AWS4' + key).update(dateStamp, 'utf8').digest();
    const kRegion = crypto.createHmac('sha256', kDate).update(regionName, 'utf8').digest();
    const kService = crypto.createHmac('sha256', kRegion).update(serviceName, 'utf8').digest();
    const kSigning = crypto.createHmac('sha256', kService).update('aws4_request', 'utf8').digest();
    return kSigning;
  }

  static signS3Request({ method, host, path, region, accessKey, secretKey, payload = '' }) {
    const payloadHash = crypto.createHash('sha256').update(payload).digest('hex');
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);

    const canonicalUri = path;
    const canonicalQuery = '';
    const canonicalHeaders = `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
    const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';

    const canonicalRequest = [
      method,
      canonicalUri,
      canonicalQuery,
      canonicalHeaders,
      signedHeaders,
      payloadHash
    ].join('\n');

    const algorithm = 'AWS4-HMAC-SHA256';
    const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
    const stringToSign = [
      algorithm,
      amzDate,
      credentialScope,
      crypto.createHash('sha256').update(canonicalRequest, 'utf8').digest('hex')
    ].join('\n');

    const signingKey = this.getSignatureKey(secretKey, dateStamp, region, 's3');
    const signature = crypto.createHmac('sha256', signingKey).update(stringToSign, 'utf8').digest('hex');

    const authHeader = `${algorithm} Credential=${accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    return {
      amzDate,
      payloadHash,
      authHeader
    };
  }

  static async ensureBucketExists(store) {
    if (!store || store.provider === 'local') return { ok: true };

    let endpoint = store.endpoint_url || '';
    if (!endpoint.startsWith('http://') && !endpoint.startsWith('https://')) endpoint = 'https://' + endpoint;
    const urlObj = new URL(endpoint);
    const region = store.region || 'ap-south-1';
    const accessKey = store.access_key || '';
    const secretKey = store.secret_key || '';
    const bucket = store.bucket_name || 'tweno-media';

    const host = urlObj.host;
    let path = `/${bucket}`;
    if (store.provider === 'supabase') {
      path = `/storage/v1/s3/${bucket}`;
    }

    const { amzDate, payloadHash, authHeader } = this.signS3Request({
      method: 'PUT',
      host,
      path,
      region,
      accessKey,
      secretKey,
      payload: ''
    });

    try {
      const res = await fetch(`${urlObj.origin}${path}`, {
        method: 'PUT',
        headers: {
          'Host': host,
          'x-amz-date': amzDate,
          'x-amz-content-sha256': payloadHash,
          'Authorization': authHeader
        },
        signal: AbortSignal.timeout(8000)
      });
      return { status: res.status, ok: res.ok || res.status === 409 }; // 409 = BucketAlreadyExists
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  /**
   * Upload buffer to cloud store + local disk cache
   */
  static async uploadMedia({ orgId, buffer, filename, mimeType = 'application/octet-stream' }) {
    // 1. Save local disk copy for instant streaming & fallback
    const orgDir = this.getOrgMediaDir(orgId);
    const localFilePath = path.join(orgDir, filename);
    fs.writeFileSync(localFilePath, buffer);

    const store = this.getActiveStore(orgId);
    let publicUrl = `/api/v1/media/${path.parse(filename).name}/file`;
    let provider = 'local';
    let bucket = 'local';

    if (store && store.provider !== 'local' && store.access_key && store.secret_key) {
      provider = store.provider;
      bucket = store.bucket_name;

      try {
        let endpoint = store.endpoint_url || '';
        if (!endpoint.startsWith('http://') && !endpoint.startsWith('https://')) endpoint = 'https://' + endpoint;
        const urlObj = new URL(endpoint);
        const region = store.region || 'ap-south-1';
        const accessKey = store.access_key || '';
        const secretKey = store.secret_key || '';

        const host = urlObj.host;
        let s3Path = `/${bucket}/${filename}`;
        if (store.provider === 'supabase') {
          s3Path = `/storage/v1/s3/${bucket}/${filename}`;
        }

        let { amzDate, payloadHash, authHeader } = this.signS3Request({
          method: 'PUT',
          host,
          path: s3Path,
          region,
          accessKey,
          secretKey,
          payload: buffer
        });

        let res = await fetch(`${urlObj.origin}${s3Path}`, {
          method: 'PUT',
          headers: {
            'Host': host,
            'Content-Type': mimeType,
            'x-amz-date': amzDate,
            'x-amz-content-sha256': payloadHash,
            'Authorization': authHeader
          },
          body: buffer,
          signal: AbortSignal.timeout(12000)
        });

        // If bucket not found on first upload, auto-create bucket and retry
        if (res.status === 404) {
          await this.ensureBucketExists(store);

          const retrySign = this.signS3Request({
            method: 'PUT',
            host,
            path: s3Path,
            region,
            accessKey,
            secretKey,
            payload: buffer
          });

          res = await fetch(`${urlObj.origin}${s3Path}`, {
            method: 'PUT',
            headers: {
              'Host': host,
              'Content-Type': mimeType,
              'x-amz-date': retrySign.amzDate,
              'x-amz-content-sha256': retrySign.payloadHash,
              'Authorization': retrySign.authHeader
            },
            body: buffer,
            signal: AbortSignal.timeout(12000)
          });
        }

        if (res.ok || res.status === 200 || res.status === 201) {
          if (store.provider === 'supabase') {
            publicUrl = `${urlObj.origin}/storage/v1/object/public/${bucket}/${filename}`;
          } else if (store.provider === 'r2') {
            publicUrl = `${endpoint}/${bucket}/${filename}`;
          } else if (store.provider === 's3') {
            publicUrl = `https://${bucket}.s3.${region}.amazonaws.com/${filename}`;
          } else if (store.provider === 'backblaze') {
            publicUrl = `https://${bucket}.s3.${region}.backblazeb2.com/${filename}`;
          }
          console.log(`[CloudStorage] Successfully uploaded '${filename}' to ${store.provider.toUpperCase()} (${bucket}) -> ${publicUrl}`);
        } else {
          console.warn(`[CloudStorage] Upload to ${store.provider} returned status ${res.status}: ${res.statusText}`);
        }
      } catch (cloudErr) {
        console.error(`[CloudStorage] Cloud upload error for ${store.provider}:`, cloudErr.message);
      }
    }

    return {
      localFilePath,
      publicUrl,
      provider,
      bucket
    };
  }

  /**
   * Sync all existing local media files to active cloud store
   */
  static async syncAllToCloud(orgId) {
    const store = this.getActiveStore(orgId);
    if (!store || store.provider === 'local') {
      return { count: 0, message: 'Active storage is local disk mount' };
    }

    const items = db.prepare('SELECT * FROM media WHERE organization_id = ?').all(orgId);
    let synced = 0;

    for (const item of items) {
      if (item.storage_path && fs.existsSync(item.storage_path)) {
        const buffer = fs.readFileSync(item.storage_path);
        const filename = path.basename(item.storage_path);
        const uploadRes = await this.uploadMedia({
          orgId,
          buffer,
          filename,
          mimeType: item.mime_type || 'application/octet-stream'
        });

        if (uploadRes.publicUrl) {
          const meta = typeof item.metadata_json === 'string' ? JSON.parse(item.metadata_json || '{}') : (item.metadata_json || {});
          meta.provider = uploadRes.provider;
          meta.bucket = uploadRes.bucket;
          meta.public_url = uploadRes.publicUrl;

          db.prepare('UPDATE media SET metadata_json = ?, updated_at = ? WHERE id = ?').run(
            JSON.stringify(meta),
            new Date().toISOString(),
            item.id
          );
          synced++;
        }
      }
    }

    return { count: synced, total: items.length, provider: store.provider, bucket: store.bucket_name };
  }
}

module.exports = CloudStorage;
