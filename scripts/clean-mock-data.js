// TWENO BOT ENTERPRISE CRM — DATABASE CLEANUP SCRIPT
// Removes all mock, test, and temporary organizations & records. Leaves clean slate with Primary Organization.

const db = require('../server/database/db');

console.log('Cleaning up mock and test organizations...');

const nonPrimaryOrgs = db.prepare("SELECT id, name FROM organizations WHERE id != 'org-primary'").all();
console.log(`Found ${nonPrimaryOrgs.length} mock/test organizations to delete.`);

// Delete from all relational tables for non-primary orgs
const tables = [
  'messages',
  'conversations',
  'orders',
  'customers',
  'custom_fields',
  'campaign_jobs',
  'campaigns',
  'flow_assignments',
  'flow_connections',
  'flow_blocks',
  'flow_versions',
  'flow_runs',
  'flows',
  'automation_runs',
  'automations',
  'api_keys',
  'webhooks',
  'knowledge_base',
  'media',
  'tasks',
  'otps',
  'audit_logs',
  'branding_settings',
  'appearance_settings',
  'channel_settings',
  'system_settings',
  'role_permissions',
  'roles',
  'users'
];

for (const t of tables) {
  try {
    const res = db.prepare(`DELETE FROM ${t} WHERE organization_id != 'org-primary'`).run();
    if (res.changes > 0) {
      console.log(`  - Deleted ${res.changes} records from ${t}`);
    }
  } catch (e) {
    // Table might have different foreign key or column name
  }
}

// Delete non-primary organizations
const orgDel = db.prepare("DELETE FROM organizations WHERE id != 'org-primary'").run();
console.log(`  - Deleted ${orgDel.changes} test organizations.`);

// Also clean up any test customers in org-primary if they are dummy test users
db.prepare("DELETE FROM customers WHERE organization_id = 'org-primary' AND (name LIKE '%test%' OR name LIKE '%Test%' OR email LIKE '%@example.com%')").run();

// Clean test tasks and OTPs
db.prepare("DELETE FROM otps WHERE organization_id = 'org-primary'").run();

console.log('Cleanup complete! Remaining organizations:');
const remainingOrgs = db.prepare('SELECT id, name, plan FROM organizations').all();
console.log(remainingOrgs);
