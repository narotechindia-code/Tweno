const bcrypt = require('bcryptjs');
const db = require('./db');

function initSystem() {
  const now = new Date().toISOString();
  const businessName = process.env.BUSINESS_NAME || 'Primary Organization';
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@example.com').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || '';
  const slug = businessName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'primary-org';

  const orgCount = db.prepare('SELECT COUNT(*) as c FROM organizations').get();
  if (!orgCount || orgCount.c === 0) {
    console.log('Initializing fresh production system records...');
    db.prepare(`
      INSERT INTO organizations (id, name, slug, plan, status, created_at, updated_at)
      VALUES (?, ?, ?, 'Enterprise', 'active', ?, ?)
    `).run('org-primary', businessName, slug, now, now);
  }

  const userCount = db.prepare('SELECT COUNT(*) as c FROM users').get();
  if (!userCount || userCount.c === 0) {
    const passwordHash = adminPassword ? bcrypt.hashSync(adminPassword, 12) : null;
    db.prepare(`
      INSERT INTO users (id, organization_id, name, email, role, status, password_hash, created_at)
      VALUES (?, ?, ?, ?, 'Super Admin', 'active', ?, ?)
    `).run('usr-admin', 'org-primary', 'Administrator', adminEmail, passwordHash, now);

    db.prepare(`
      INSERT INTO audit_logs (id, organization_id, user_name, action, entity_type, entity_id, description, ip_address, created_at)
      VALUES (?, ?, ?, 'SYSTEM_INIT', 'SYSTEM', 'system', 'Production CRM Database Initialized', '127.0.0.1', ?)
    `).run('aud-init', 'org-primary', 'System', now);

    if (passwordHash) {
      console.log(`Initialized Super Admin account: ${adminEmail}`);
    } else {
      console.warn(`Created Super Admin account (${adminEmail}) without password. Set ADMIN_PASSWORD in .env and re-run npm run seed.`);
    }
  } else if (adminPassword) {
    const existing = db.prepare('SELECT id, password_hash FROM users WHERE email = ?').get(adminEmail);
    if (existing && !existing.password_hash) {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(adminPassword, 12), existing.id);
      console.log(`Set initial password for ${adminEmail}`);
    }
  }
}

initSystem();

module.exports = { initSystem };
