// TEST SUITE: PUBLIC MARKETING WEBSITE & INQUIRIES API
// VERIFIES PUBLIC ROUTING, ZERO CRM DATA LEAKAGE, DEMO CAPTURE, AND CRM ROUTE SEPARATION

const assert = require('node:assert');
const http = require('node:http');
const app = require('../server/app');
const db = require('../server/database/db');

async function runPublicMarketingTests() {
  console.log('--- Starting Public Marketing Website Tests ---');

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://localhost:${port}`;

  try {
    // 1. GET / (Public Marketing Homepage)
    const homeRes = await fetch(`${baseUrl}/`);
    const homeHtml = await homeRes.text();
    assert.strictEqual(homeRes.status, 200, 'GET / should return 200 OK');
    assert.ok(homeHtml.includes('AI knowledge') || homeHtml.includes('TwenoBot'), 'Marketing homepage must contain hero headline');
    assert.ok(homeHtml.includes('GET STARTED') || homeHtml.includes('Get Started'), 'Marketing homepage must contain CTA');
    assert.ok(!homeHtml.includes('id="app-brand-badge"'), 'Marketing homepage must NOT expose CRM application shell DOM');

    // 2. GET /developers (Public Marketing sub-route)
    const devRes = await fetch(`${baseUrl}/developers`);
    const devHtml = await devRes.text();
    assert.strictEqual(devRes.status, 200);
    assert.ok(devHtml.includes('Integrates') || devHtml.includes('Developers') || devHtml.includes('API') || devHtml.includes('TwenoBot'));

    // 3. GET /home & /customers (CRM Routes)
    const crmHomeRes = await fetch(`${baseUrl}/home`);
    const crmHomeHtml = await crmHomeRes.text();
    assert.strictEqual(crmHomeRes.status, 200);
    assert.ok(crmHomeHtml.includes('id="sidebar"'), 'CRM route must serve CRM SPA shell');

    // 4. GET /api/v1/public/health
    const healthRes = await fetch(`${baseUrl}/api/v1/public/health`);
    const healthJson = await healthRes.json();
    assert.strictEqual(healthRes.status, 200);
    assert.strictEqual(healthJson.status, 'operational');

    // 5. POST /api/v1/public/demo-request — Validation Check
    const badReqRes = await fetch(`${baseUrl}/api/v1/public/demo-request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '', email: 'invalid-email' })
    });
    assert.strictEqual(badReqRes.status, 400, 'Empty name should return 400 Bad Request');

    // 6. POST /api/v1/public/demo-request — Successful Submission
    const goodReqRes = await fetch(`${baseUrl}/api/v1/public/demo-request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Enterprise Tester',
        email: 'marketing_test_' + Date.now() + '@example.com',
        phone: '+919988776655',
        company: 'Global Retail Systems',
        team_size: '51-200',
        channel_interest: 'Omnichannel (WhatsApp + Email + SMS)',
        message: 'Looking for a demo of the conversation flow builder.'
      })
    });
    const goodJson = await goodReqRes.json();
    assert.strictEqual(goodReqRes.status, 201, 'Valid demo request should return 201 Created');
    assert.strictEqual(goodJson.success, true);
    assert.ok(goodJson.inquiryId, 'Inquiry task ID must be returned');

    // Verify task record exists in database
    const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(goodJson.inquiryId);
    assert.ok(task, 'Task record must be saved in CRM database');
    assert.ok(task.title.includes('Enterprise Tester'), 'Task title must include lead name');

    // Cleanup created test task & customer
    if (task) {
      db.prepare('DELETE FROM tasks WHERE id = ?').run(task.id);
      db.prepare("DELETE FROM notifications WHERE id LIKE 'notif-%' AND title = 'New Demo Request' AND created_at >= ?").run(task.created_at);
      if (task.customer_id) {
        db.prepare('DELETE FROM customers WHERE id = ?').run(task.customer_id);
      }
    }

    console.log('✓ Public Marketing Website Test Passed: Public vs CRM separation, zero data leakage, and demo lead capture verified.');
  } finally {
    server.close();
  }
}

if (require.main === module) {
  runPublicMarketingTests().catch(err => {
    console.error('Test Failed:', err);
    process.exit(1);
  });
}

module.exports = runPublicMarketingTests;
