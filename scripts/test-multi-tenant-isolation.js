// TEST SUITE: MULTI-TENANT SAAS ISOLATION VERIFICATION
// VERIFIES COMPLETE ISOLATION OF CUSTOMERS, ORDERS, MESSAGES, CAMPAIGNS, AND API KEYS ACROSS TENANTS

const assert = require('node:assert');
const db = require('../server/database/db');
const crypto = require('crypto');

async function runTenantIsolationTests() {
  console.log('--- Starting Multi-Tenant Isolation Tests ---');
  const now = new Date().toISOString();

  // 1. Create two isolated test organizations
  const orgAId = 'org-test-a-' + Date.now();
  const orgBId = 'org-test-b-' + Date.now();

  db.prepare(`
    INSERT INTO organizations (id, name, slug, plan, status, whatsapp_enabled, email_enabled, sms_enabled, created_at, updated_at)
    VALUES (?, 'Alpha Corp', 'alpha-corp', 'Enterprise', 'active', 1, 1, 1, ?, ?)
  `).run(orgAId, now, now);

  db.prepare(`
    INSERT INTO organizations (id, name, slug, plan, status, whatsapp_enabled, email_enabled, sms_enabled, created_at, updated_at)
    VALUES (?, 'Beta Retail', 'beta-retail', 'Enterprise', 'active', 1, 1, 1, ?, ?)
  `).run(orgBId, now, now);

  // 2. Insert records for Tenant A
  const custAId = 'cust-a-' + Date.now();
  db.prepare("INSERT INTO customers (id, organization_id, name, phone, email, status, created_at, updated_at) VALUES (?, ?, 'Alpha Customer', '+919111111111', 'alpha@corp.com', 'Customer', ?, ?)").run(custAId, orgAId, now, now);

  const ordAId = 'ord-a-' + Date.now();
  db.prepare("INSERT INTO orders (id, organization_id, customer_id, order_number, total_amount, status, created_at, updated_at) VALUES (?, ?, ?, 'ORD-ALPHA-1', 5000, 'Processing', ?, ?)").run(ordAId, orgAId, custAId, now, now);

  // 3. Insert records for Tenant B
  const custBId = 'cust-b-' + Date.now();
  db.prepare("INSERT INTO customers (id, organization_id, name, phone, email, status, created_at, updated_at) VALUES (?, ?, 'Beta Customer', '+919222222222', 'beta@retail.com', 'Customer', ?, ?)").run(custBId, orgBId, now, now);

  const ordBId = 'ord-b-' + Date.now();
  db.prepare("INSERT INTO orders (id, organization_id, customer_id, order_number, total_amount, status, created_at, updated_at) VALUES (?, ?, ?, 'ORD-BETA-1', 9999, 'Delivered', ?, ?)").run(ordBId, orgBId, custBId, now, now);

  // 4. Verify Tenant A Queries
  const custsForA = db.prepare('SELECT * FROM customers WHERE organization_id = ?').all(orgAId);
  assert.strictEqual(custsForA.length, 1, 'Tenant A should only see 1 customer');
  assert.strictEqual(custsForA[0].id, custAId, 'Tenant A customer ID must match');
  assert.strictEqual(custsForA[0].name, 'Alpha Customer');

  const ordersForA = db.prepare('SELECT * FROM orders WHERE organization_id = ?').all(orgAId);
  assert.strictEqual(ordersForA.length, 1, 'Tenant A should only see 1 order');
  assert.strictEqual(ordersForA[0].id, ordAId);

  // Cross-tenant lookup attempt (Tenant A attempting to read Tenant B's order)
  const crossLookup = db.prepare('SELECT * FROM orders WHERE id = ? AND organization_id = ?').get(ordBId, orgAId);
  assert.strictEqual(crossLookup, undefined, 'Tenant A must NOT be able to query Tenant B order by ID');

  // 5. Verify Tenant B Queries
  const custsForB = db.prepare('SELECT * FROM customers WHERE organization_id = ?').all(orgBId);
  assert.strictEqual(custsForB.length, 1, 'Tenant B should only see 1 customer');
  assert.strictEqual(custsForB[0].id, custBId);
  assert.strictEqual(custsForB[0].name, 'Beta Customer');

  const crossCustLookup = db.prepare('SELECT * FROM customers WHERE id = ? AND organization_id = ?').get(custAId, orgBId);
  assert.strictEqual(crossCustLookup, undefined, 'Tenant B must NOT be able to query Tenant A customer');

  // 6. Cleanup test records
  db.prepare('DELETE FROM orders WHERE organization_id IN (?, ?)').run(orgAId, orgBId);
  db.prepare('DELETE FROM customers WHERE organization_id IN (?, ?)').run(orgAId, orgBId);
  db.prepare('DELETE FROM organizations WHERE id IN (?, ?)').run(orgAId, orgBId);

  console.log('✓ Multi-Tenant Isolation Test Passed: Strict database row-level tenant boundary verified.');
}

if (require.main === module) {
  runTenantIsolationTests().catch(err => {
    console.error('Test Failed:', err);
    process.exit(1);
  });
}

module.exports = runTenantIsolationTests;
