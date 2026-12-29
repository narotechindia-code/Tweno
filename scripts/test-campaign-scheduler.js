// TEST SUITE: CAMPAIGN AUDIENCE & SCHEDULER ENGINE
// TESTS AUDIENCE SNAPSHOTS, CHANNEL CONSENT SUPPRESSION, AND CAMPAIGN JOB DISPATCH

const assert = require('node:assert');
const db = require('../server/database/db');
const CampaignWorker = require('../server/services/campaignWorker');

async function runCampaignSchedulerTests() {
  console.log('--- Starting Campaign Audience & Scheduler Tests ---');
  const now = new Date().toISOString();
  const orgId = 'org-camp-test-' + Date.now();

  // 1. Create test organization
  const campSlug = 'camp-test-org-' + Date.now();
  db.prepare(`
    INSERT INTO organizations (id, name, slug, plan, status, whatsapp_enabled, email_enabled, sms_enabled, created_at, updated_at)
    VALUES (?, 'Campaign Test Org', ?, 'Enterprise', 'active', 1, 1, 1, ?, ?)
  `).run(orgId, campSlug, now, now);

  // 2. Create test customers (some opted in, some opted out)
  const cust1 = 'cust-c1-' + Date.now();
  const cust2 = 'cust-c2-' + Date.now();
  const cust3 = 'cust-c3-' + Date.now();

  db.prepare("INSERT INTO customers (id, organization_id, name, phone, email, status, consent_whatsapp, consent_email, consent_marketing, is_archived, created_at, updated_at) VALUES (?, ?, 'OptedIn Cust 1', '+919811111111', 'c1@test.com', 'Customer', 1, 1, 1, 0, ?, ?)").run(cust1, orgId, now, now);
  db.prepare("INSERT INTO customers (id, organization_id, name, phone, email, status, consent_whatsapp, consent_email, consent_marketing, is_archived, created_at, updated_at) VALUES (?, ?, 'OptedIn Cust 2', '+919822222222', 'c2@test.com', 'Customer', 1, 1, 1, 0, ?, ?)").run(cust2, orgId, now, now);
  db.prepare("INSERT INTO customers (id, organization_id, name, phone, email, status, consent_whatsapp, consent_email, consent_marketing, is_archived, created_at, updated_at) VALUES (?, ?, 'OptedOut WhatsApp', '+919833333333', 'c3@test.com', 'Customer', 0, 1, 1, 0, ?, ?)").run(cust3, orgId, now, now);

  // 3. Create Campaign
  const campId = 'camp-test-' + Date.now();
  db.prepare(`
    INSERT INTO campaigns (id, organization_id, name, channel, status, audience_filter, message_body, created_at, updated_at)
    VALUES (?, ?, 'Weekend WhatsApp Blast', 'whatsapp', 'Draft', 'All Eligible Customers', 'Hello {{customer_name}}, this is a special test offer!', ?, ?)
  `).run(campId, orgId, now, now);

  const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(campId);

  // 4. Run Campaign Execution
  process.env.ALLOW_MOCKS = 'true';
  process.env.NODE_ENV = 'test';

  const WhatsAppAdapter = require('../server/services/whatsappAdapter');
  const origSendTextMessage = WhatsAppAdapter.sendTextMessage;
  WhatsAppAdapter.sendTextMessage = async () => ({ id: 'waha_camp_test_123', status: 'submitted' });

  try {
    await CampaignWorker.executeCampaign(campaign);

  // 5. Verify Results
  const updatedCamp = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(campId);
  assert.strictEqual(updatedCamp.status, 'Completed', 'Campaign should reach Completed state');
  assert.strictEqual(updatedCamp.audience_count, 2, 'Should process 2 opted-in customers');
  assert.strictEqual(updatedCamp.suppressed_count, 1, 'Should suppress 1 customer who opted out of WhatsApp');

  const jobs = db.prepare('SELECT * FROM campaign_jobs WHERE campaign_id = ?').all(campId);
  assert.strictEqual(jobs.length, 2, 'Should create 2 campaign jobs');

  // Verify variable interpolation in dispatched message record
  const msg = db.prepare('SELECT * FROM messages WHERE organization_id = ? AND recipient_id = ?').get(orgId, '+919811111111');
  assert.ok(msg, 'Outbound message record must be created');
  assert.ok(msg.content.includes('Hello OptedIn Cust 1'), 'Message content should contain recipient name');

  } finally {
    // 6. Cleanup
    db.prepare('DELETE FROM messages WHERE organization_id = ?').run(orgId);
    db.prepare('DELETE FROM campaign_jobs WHERE campaign_id = ?').run(campId);
    db.prepare('DELETE FROM campaigns WHERE id = ?').run(campId);
    db.prepare('DELETE FROM customers WHERE organization_id = ?').run(orgId);
    db.prepare('DELETE FROM organizations WHERE id = ?').run(orgId);
    WhatsAppAdapter.sendTextMessage = origSendTextMessage;
  }

  console.log('✓ Campaign Audience & Scheduler Test Passed: Opt-in filtering, suppression, and job processing verified.');
}

if (require.main === module) {
  runCampaignSchedulerTests().catch(err => {
    console.error('Test Failed:', err);
    process.exit(1);
  });
}

module.exports = runCampaignSchedulerTests;
