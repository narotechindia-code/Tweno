// Shared JWT Secret Provider
const crypto = require('crypto');
const db = require('../database/db');

function getJwtSecret() {
  if (process.env.JWT_SECRET) {
    return process.env.JWT_SECRET;
  }

  const isProduction = process.env.NODE_ENV === 'production';
  if (isProduction) {
    throw new Error('FATAL: JWT_SECRET environment variable is required in production environment.');
  }

  try {
    // Check if column jwt_secret exists in system_settings, add if missing
    const cols = db.prepare("PRAGMA table_info(system_settings)").all().map(c => c.name);
    if (!cols.includes('jwt_secret')) {
      db.exec("ALTER TABLE system_settings ADD COLUMN jwt_secret TEXT;");
    }

    // Retrieve persistent secret from system_settings
    const row = db.prepare("SELECT jwt_secret FROM system_settings WHERE organization_id = 'org-primary'").get();
    if (row && row.jwt_secret && row.jwt_secret.length >= 32) {
      return row.jwt_secret;
    }

    const newSecret = crypto.randomBytes(64).toString('hex');
    const now = new Date().toISOString();
    const updateRes = db.prepare("UPDATE system_settings SET jwt_secret = ?, updated_at = ? WHERE organization_id = 'org-primary'").run(newSecret, now);
    if (!updateRes || updateRes.changes === 0) {
      db.prepare(`
        INSERT OR IGNORE INTO system_settings (organization_id, timezone, business_name, jwt_secret, updated_at)
        VALUES ('org-primary', 'UTC', 'TWENO Organization', ?, ?)
      `).run(newSecret, now);
    }
    return newSecret;
  } catch (e) {
    // Never silently replace a signing key with a source-controlled value.
    // A failed persistence layer means tokens could become unverifiable after
    // restart, so surface the configuration failure instead.
    throw new Error(`FATAL: Unable to load or persist JWT signing secret: ${e.message}`);
  }
}

const JWT_SECRET = getJwtSecret();

module.exports = { getJwtSecret, JWT_SECRET };
