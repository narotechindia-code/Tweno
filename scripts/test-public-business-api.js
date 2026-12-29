// TEST SUITE: PUBLIC DEVELOPER BUSINESS API & AUTHENTICATION LIFECYCLE
// TESTS ALL SECTION 6 DEVELOPER ENDPOINTS, BEARER TOKENS, SHA-256 HASHES, AND REVOCATION

const assert = require('node:assert');
const http = require('node:http');

// Set test environment flags
process.env.NODE_ENV = 'test';
process.env.ALLOW_MOCKS = 'true';

const app = require('../server/app');
const db = require('../server/database/db');
const crypto = require('crypto');
const WhatsAppAdapter = require('../server/services/whatsappAdapter');

function hashSecret(secret) {
  return crypto.createHash('sha256').update(String(secret)).digest('hex');
}

async function runPublicApiTests() {
  console.log('--- Starting Public Developer Business API Tests ---');
  
  const origSendTextMessage = WhatsAppAdapter.sendTextMessage;
  WhatsAppAdapter.sendTextMessage = async () => ({ id: 'waha_test_msg_123', status: 'submitted' });

  // Start server on ephemeral port for tests
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://localhost:${port}/api/v1`;

  const now = new Date().toISOString();
  const testOrgId = 'org-api-test-' + Date.now();

  // 1. Setup isolated test organization
  const testOrgSlug = 'api-test-org-' + Date.now();
  db.prepare(`
    INSERT INTO organizations (id, name, slug, plan, status, whatsapp_enabled, email_enabled, sms_enabled, created_at, updated_at)
    VALUES (?, 'Public API Test Org', ?, 'Enterprise', 'active', 1, 1, 1, ?, ?)
  `).run(testOrgId, testOrgSlug, now, now);

  // 2. Generate test API Key
  const rawKeySecret = 'tb_live_' + crypto.randomBytes(24).toString('hex');
  const secretHash = hashSecret(rawKeySecret);
  const keyId = 'key-test-' + Date.now();

  db.prepare(`
    INSERT INTO api_keys (id, organization_id, name, key_prefix, key_secret, secret_hash, permissions, environment, rate_limit_per_min, status, created_at)
    VALUES (?, ?, 'Test Key', 'tb_live_test', ?, ?, '["*"]', 'production', 120, 'active', ?)
  `).run(keyId, testOrgId, secretHash, secretHash, now);

  const authHeaders = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${rawKeySecret}`
  };

  try {
    // Test 1: POST /api/v1/customers
    const createCustRes = await fetch(`${baseUrl}/customers`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        name: 'Dev Test Customer',
        phone: '+919988776655',
        email: 'devtest@example.com',
        company: 'Dev Inc',
        city: 'Bengaluru',
        source: 'api'
      })
    });
    const custJson = await createCustRes.json();
    assert.strictEqual(createCustRes.status, 201, 'POST /customers should return 201 Created');
    assert.strictEqual(custJson.success, true);
    const custId = custJson.id || custJson.data?.id;
    assert.ok(custId, 'Customer ID must be returned');

    // Test 2: GET /api/v1/customers
    const listCustRes = await fetch(`${baseUrl}/customers`, { headers: authHeaders });
    const listCustJson = await listCustRes.json();
    assert.strictEqual(listCustRes.status, 200);
    assert.strictEqual(listCustJson.success, true);
    assert.ok(listCustJson.data.length >= 1, 'Customer list should contain created customer');

    // Test 3: GET /api/v1/customers/:id (Customer 360)
    const getCustRes = await fetch(`${baseUrl}/customers/${custId}`, { headers: authHeaders });
    const getCustJson = await getCustRes.json();
    assert.strictEqual(getCustRes.status, 200);
    assert.strictEqual(getCustJson.data.id, custId);
    assert.strictEqual(getCustJson.data.name, 'Dev Test Customer');

    // Test 4: PUT /api/v1/customers/:id
    const putCustRes = await fetch(`${baseUrl}/customers/${custId}`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({ company: 'Dev Enterprise Global' })
    });
    const putCustJson = await putCustRes.json();
    assert.strictEqual(putCustRes.status, 200);
    assert.strictEqual(putCustJson.success, true);

    // Test 5: POST /api/v1/orders
    const createOrdRes = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        customer_id: custId,
        order_number: 'ORD-DEV-9001',
        total_amount: 4500,
        payment_status: 'Paid',
        shipping_status: 'Processing',
        items: [
          { product_name: 'CRM Pro License', quantity: 1, unit_price: 4500 }
        ]
      })
    });
    const ordJson = await createOrdRes.json();
    assert.strictEqual(createOrdRes.status, 201, 'POST /orders should return 201 Created');
    const ordId = ordJson.id || ordJson.data?.id;

    // Test 6: GET /api/v1/orders
    const listOrdRes = await fetch(`${baseUrl}/orders`, { headers: authHeaders });
    const listOrdJson = await listOrdRes.json();
    assert.strictEqual(listOrdRes.status, 200);
    assert.ok(listOrdJson.data.length >= 1);

    // Test 7: GET /api/v1/orders/:id
    const getOrdRes = await fetch(`${baseUrl}/orders/${ordId}`, { headers: authHeaders });
    const getOrdJson = await getOrdRes.json();
    assert.strictEqual(getOrdRes.status, 200);
    assert.strictEqual(getOrdJson.data.order_number, 'ORD-DEV-9001');

    // Test 8: PUT /api/v1/orders/:id
    const putOrdRes = await fetch(`${baseUrl}/orders/${ordId}`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({
        shipping_status: 'Shipped',
        tracking_number: 'TRACK-IND-88221'
      })
    });
    const putOrdJson = await putOrdRes.json();
    assert.strictEqual(putOrdRes.status, 200);

    // Test 9: POST /api/v1/messages/whatsapp
    const waRes = await fetch(`${baseUrl}/messages/whatsapp`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        phone: '+919988776655',
        message: 'Hello from Developer API test!'
      })
    });
    const waJson = await waRes.json();
    assert.strictEqual(waRes.status, 201);
    assert.strictEqual(waJson.success, true);
    assert.ok(waJson.id);

    // Test 10: POST /api/v1/messages/email
    const emRes = await fetch(`${baseUrl}/messages/email`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        to: 'devtest@example.com',
        subject: 'Order Confirmation ORD-DEV-9001',
        body: 'Thank you for your business!'
      })
    });
    const emJson = await emRes.json();
    assert.strictEqual(emRes.status, 201);
    assert.strictEqual(emJson.success, true);

    // Test 11: POST /api/v1/messages/sms
    const smsRes = await fetch(`${baseUrl}/messages/sms`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        phone: '+919988776655',
        message: 'Your verification OTP is 729104.'
      })
    });
    const smsJson = await smsRes.json();
    assert.strictEqual(smsRes.status, 201);
    assert.strictEqual(smsJson.success, true);

    // Test 12: POST /api/v1/otp/generate
    const otpGenRes = await fetch(`${baseUrl}/otp/generate`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        identifier: '+919988776655',
        channel: 'sms',
        purpose: 'API Test Verification'
      })
    });
    const otpGenJson = await otpGenRes.json();
    assert.strictEqual(otpGenRes.status, 201);
    assert.strictEqual(otpGenJson.success, true);

    // Test 13: POST /api/v1/otp/verify
    const storedOtp = db.prepare("SELECT pin FROM otps WHERE identifier = ? AND verified_at IS NULL ORDER BY created_at DESC LIMIT 1").get('+919988776655'.replace(/[^0-9]/g, ''));
    assert.ok(storedOtp, 'OTP record must be saved in database');

    const otpVerRes = await fetch(`${baseUrl}/otp/verify`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        identifier: '+919988776655',
        pin: storedOtp.pin
      })
    });
    const otpVerJson = await otpVerRes.json();
    assert.strictEqual(otpVerRes.status, 200);
    assert.strictEqual(otpVerJson.verified, true);

    // Test 14: POST /api/v1/broadcasts
    const broadRes = await fetch(`${baseUrl}/broadcasts`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        name: 'Automated Test Broadcast',
        channel: 'whatsapp',
        message_body: 'Broadcast message test',
        is_immediate: false
      })
    });
    const broadJson = await broadRes.json();
    assert.strictEqual(broadRes.status, 201);
    assert.strictEqual(broadJson.success, true);

    // Test 15: POST /api/v1/automations/trigger
    const autoRes = await fetch(`${baseUrl}/automations/trigger`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        event: 'order.created',
        payload: { order_number: 'ORD-DEV-9001', total_amount: 4500 }
      })
    });
    const autoJson = await autoRes.json();
    assert.strictEqual(autoRes.status, 200);
    assert.strictEqual(autoJson.success, true);

    // Test 16: Key Revocation Enforcement (Revoke key -> subsequent calls must return HTTP 401)
    db.prepare("UPDATE api_keys SET status = 'revoked' WHERE id = ?").run(keyId);
    const revokedRes = await fetch(`${baseUrl}/customers`, { headers: authHeaders });
    assert.strictEqual(revokedRes.status, 401, 'Revoked API key must return HTTP 401 Unauthorized');

    console.log('✓ Public Developer Business API Test Passed: All 16 developer endpoints & lifecycle controls verified.');
  } finally {
    // Cleanup
    db.prepare('DELETE FROM api_key_logs WHERE organization_id = ?').run(testOrgId);
    db.prepare('DELETE FROM api_keys WHERE organization_id = ?').run(testOrgId);
    db.prepare('DELETE FROM orders WHERE organization_id = ?').run(testOrgId);
    db.prepare('DELETE FROM messages WHERE organization_id = ?').run(testOrgId);
    db.prepare('DELETE FROM conversations WHERE organization_id = ?').run(testOrgId);
    db.prepare('DELETE FROM customers WHERE organization_id = ?').run(testOrgId);
    db.prepare('DELETE FROM campaigns WHERE organization_id = ?').run(testOrgId);
    db.prepare('DELETE FROM organizations WHERE id = ?').run(testOrgId);
    WhatsAppAdapter.sendTextMessage = origSendTextMessage;
    server.close();
  }
}

if (require.main === module) {
  runPublicApiTests().catch(err => {
    console.error('Test Failed:', err);
    process.exit(1);
  });
}

module.exports = runPublicApiTests;
