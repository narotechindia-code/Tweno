// TWENO — AUTOMATED TEST SUITE: 6-DIGIT LOCK SCREEN & REAL-TIME ANALYTICS HUB
const assert = require('node:assert');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const app = require('../server/app');
const db = require('../server/database/db');
const { JWT_SECRET } = require('../server/utils/jwtSecret');

async function runLockScreenAndAnalyticsTests() {
  console.log('================================================================');
  console.log('🚀 RUNNING LOCK SCREEN & REAL-TIME ANALYTICS VERIFICATION SUITE');
  console.log('================================================================\n');

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://localhost:${port}/api/v1`;

  const adminUser = db.prepare("SELECT * FROM users WHERE organization_id = 'org-primary' LIMIT 1").get();
  assert.ok(adminUser, 'Admin user must exist in primary organization');

  // Reset lock_pin_hash to null before running test suite to verify initial fallback behavior
  db.prepare("UPDATE users SET lock_pin_hash = NULL WHERE id = ?").run(adminUser.id);

  const token = jwt.sign({
    id: adminUser.id,
    userId: adminUser.id,
    email: adminUser.email,
    role: adminUser.role,
    orgId: 'org-primary',
    organizationId: 'org-primary'
  }, JWT_SECRET, { expiresIn: '2h' });

  const authHeaders = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`
  };

  try {
    // ── TEST 1: Lock PIN Default Verification ──
    process.stdout.write('  ▶ Testing: Lock PIN Verification with default fallback PIN (001630)... ');
    const verifyDefault = await fetch(`${baseUrl}/auth/lock-pin/verify`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ pin: '001630' })
    });
    const verifyDefaultJson = await verifyDefault.json();
    assert.strictEqual(verifyDefault.status, 200);
    assert.strictEqual(verifyDefaultJson.verified, true);
    console.log('✅ PASSED');

    // ── TEST 2: Lock PIN Rejects Bad PIN ──
    process.stdout.write('  ▶ Testing: Lock PIN strictly rejects invalid PIN (999999)... ');
    const verifyBad = await fetch(`${baseUrl}/auth/lock-pin/verify`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ pin: '999999' })
    });
    assert.strictEqual(verifyBad.status, 401);
    console.log('✅ PASSED');

    // ── TEST 3: Configure New 6-Digit Lock PIN ──
    process.stdout.write('  ▶ Testing: Set New Custom 6-Digit Lock PIN (884422)... ');
    const setPin = await fetch(`${baseUrl}/auth/lock-pin/set`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ pin: '884422', current_pin: '001630' })
    });
    const setPinJson = await setPin.json();
    assert.strictEqual(setPin.status, 200);
    assert.strictEqual(setPinJson.success, true);

    const verifyNew = await fetch(`${baseUrl}/auth/lock-pin/verify`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ pin: '884422' })
    });
    const verifyNewJson = await verifyNew.json();
    assert.strictEqual(verifyNew.status, 200);
    assert.strictEqual(verifyNewJson.verified, true);
    console.log('✅ PASSED');

    // ── TEST 4: Analytics Metrics (Day, Week, Month) ──
    process.stdout.write('  ▶ Testing: Analytics Metrics API (/metrics) with Day, Week, Month periods... ');
    for (const period of ['day', 'week', 'month']) {
      const res = await fetch(`${baseUrl}/analytics/metrics?period=${period}`, { headers: authHeaders });
      const json = await res.json();
      assert.strictEqual(res.status, 200);
      assert.strictEqual(json.success, true);
      assert.ok(json.summary, 'Summary object must exist');
      assert.ok(Array.isArray(json.timeline), 'Timeline array must exist');
    }
    console.log('✅ PASSED');

    // ── TEST 5: Campaign Data Table with 3 Color-Coded Ratios ──
    process.stdout.write('  ▶ Testing: Campaign Data Table (/campaign-data) with 3 color ratio percentages... ');
    const campData = await fetch(`${baseUrl}/analytics/campaign-data`, { headers: authHeaders });
    const campDataJson = await campData.json();
    assert.strictEqual(campData.status, 200);
    assert.strictEqual(campDataJson.success, true);
    assert.ok(Array.isArray(campDataJson.data), 'Data array must exist');
    if (campDataJson.data.length > 0) {
      const first = campDataJson.data[0];
      assert.ok(first.ratios.delivery.color, 'Delivery ratio must have color tag');
      assert.ok(first.ratios.read_rate.color, 'Read rate ratio must have color tag');
      assert.ok(first.ratios.conversion.color, 'Conversion CTR ratio must have color tag');
    }
    console.log('✅ PASSED');

    // ── TEST 6: Popular / All-Time Highs Dropdown Endpoints ──
    process.stdout.write('  ▶ Testing: Popular Peak Performance (/popular) for all 4 categories... ');
    for (const cat of ['campaigns', 'customers', 'channels', 'templates']) {
      const res = await fetch(`${baseUrl}/analytics/popular?metric=${cat}`, { headers: authHeaders });
      const json = await res.json();
      assert.strictEqual(res.status, 200);
      assert.strictEqual(json.success, true);
      assert.ok(json.data.category, 'Category header must exist');
      assert.ok(Array.isArray(json.data.items), 'Items array must exist');
    }
    console.log('✅ PASSED');

    // ── TEST 7: Channels, Cohorts, Agents, Live Feed ──
    process.stdout.write('  ▶ Testing: Real-Time Channels, Cohorts, Agents, and Live Activity Streams... ');
    const channelsRes = await fetch(`${baseUrl}/analytics/channels`, { headers: authHeaders });
    assert.strictEqual(channelsRes.status, 200);
    const cohortsRes = await fetch(`${baseUrl}/analytics/cohorts`, { headers: authHeaders });
    assert.strictEqual(cohortsRes.status, 200);
    const agentsRes = await fetch(`${baseUrl}/analytics/agents`, { headers: authHeaders });
    assert.strictEqual(agentsRes.status, 200);
    const feedRes = await fetch(`${baseUrl}/analytics/live-feed`, { headers: authHeaders });
    assert.strictEqual(feedRes.status, 200);
    console.log('✅ PASSED');

    console.log('\n================================================================');
    console.log('🎉 ALL LOCK SCREEN & REAL-TIME ANALYTICS TESTS PASSED! (7/7)');
    console.log('================================================================\n');

  } finally {
    server.close();
  }
}

if (require.main === module) {
  runLockScreenAndAnalyticsTests().catch(err => {
    console.error('\n❌ TEST FAILED:', err);
    process.exit(1);
  });
}

module.exports = runLockScreenAndAnalyticsTests;
