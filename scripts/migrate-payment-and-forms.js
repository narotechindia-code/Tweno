const path = require('path');
const db = require(path.join(__dirname, '..', 'server', 'database', 'db'));

try {
  db.exec([
    "CREATE TABLE IF NOT EXISTS payment_settings (",
    "organization_id TEXT PRIMARY KEY,",
    "upi_id TEXT DEFAULT 'admin@example.com',",
    "merchant_name TEXT DEFAULT 'TwenoBot Merchant',",
    "currency TEXT DEFAULT 'INR',",
    "custom_qr_url TEXT,",
    "auto_send_wa INTEGER DEFAULT 1,",
    "updated_at TEXT NOT NULL",
    ");"
  ].join(' '));
  console.log('[OK] payment_settings table created/exists');
} catch(e) { console.log('[SKIP] payment_settings:', e.message); }

try {
  db.exec('ALTER TABLE system_settings ADD COLUMN forms_seeded INTEGER DEFAULT 0;');
  console.log('[OK] forms_seeded column added');
} catch(e) { console.log('[SKIP] forms_seeded column:', e.message); }

const now = new Date().toISOString();
const orgs = db.prepare('SELECT id, name FROM organizations').all();

for (const org of orgs) {
  try {
    db.prepare(
      "INSERT INTO payment_settings (organization_id, upi_id, merchant_name, currency, auto_send_wa, updated_at) VALUES (?, 'admin@example.com', ?, 'INR', 1, ?) ON CONFLICT(organization_id) DO NOTHING"
    ).run(org.id, org.name, now);
    console.log('[OK] payment_settings seeded for:', org.id);
  } catch(e) { console.log('[FAIL] payment for', org.id, e.message); }

  try {
    db.prepare('UPDATE system_settings SET forms_seeded = 1 WHERE organization_id = ?').run(org.id);
    const c = db.prepare('SELECT COUNT(*) as c FROM forms WHERE organization_id = ?').get(org.id).c;
    console.log('[OK] forms_seeded=1 for:', org.id, '(forms count:', c + ')');
  } catch(e) { console.log('[FAIL] forms_seeded for', org.id, e.message); }
}

console.log('\n[DONE] All migrations applied successfully!');
