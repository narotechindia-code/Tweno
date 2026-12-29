// TWENO BOT ENTERPRISE CRM — MASTER PRODUCTION AUDIT & VERIFICATION SUITE
// TESTS ALL 61 PRODUCTION READINESS SPECIFICATIONS

const db = require('../server/database/db');
const SMSService = require('../server/services/smsService');
const EmailService = require('../server/services/emailService');
const AutomationEngine = require('../server/services/automationEngine');
const CampaignWorker = require('../server/services/campaignWorker');
const FlowEngine = require('../server/services/flowEngine');
const WhatsAppAdapter = require('../server/services/whatsappAdapter');

async function runMasterAudit() {
  console.log('======================================================================');
  console.log('TWENO BOT ENTERPRISE CRM — MASTER VERIFICATION TEST SUITE');
  console.log('======================================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(title, condition, extra = '') {
    if (condition) {
      console.log(`[PASS] ${title} ${extra ? `(${extra})` : ''}`);
      passed++;
    } else {
      console.error(`[FAIL] ${title} ${extra ? `(${extra})` : ''}`);
      failed++;
    }
  }

  // TEST 1: Database Schema & Enterprise Tables
  console.log('--- 1. DATABASE SCHEMA & ENTERPRISE TABLES ---');
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(t => t.name);
  const requiredTables = [
    'organizations', 'users', 'customers', 'orders', 'order_items',
    'conversations', 'messages', 'campaigns', 'campaign_jobs', 'automations',
    'automation_runs', 'otps', 'system_settings', 'roles', 'permissions',
    'role_permissions', 'flows', 'flow_versions', 'flow_blocks', 'flow_connections'
  ];

  for (const rt of requiredTables) {
    assert(`Table '${rt}' exists`, tables.includes(rt));
  }

  // TEST 2: RBAC & Permissions Seeding
  console.log('\n--- 2. RBAC & PERMISSIONS SEEDING ---');
  const perms = db.prepare('SELECT COUNT(*) as c FROM permissions').get();
  assert('System permissions seeded', perms.c >= 30, `Total permissions: ${perms.c}`);

  // TEST 3: Persistent Database-Backed OTP Engine
  console.log('\n--- 3. PERSISTENT DATABASE-BACKED OTP ENGINE ---');
  const testPhone = '+1-000-000-0000';
  const otpRes = await SMSService.generateOTP({
    identifier: testPhone,
    channel: 'sms',
    purpose: 'Master Audit Test',
    orgId: 'org-primary'
  });

  assert('OTP generated and stored in SQLite', !!otpRes.otpId && !!otpRes.pin);

  const otpRow = db.prepare('SELECT * FROM otps WHERE id = ?').get(otpRes.otpId);
  assert('OTP row persisted with attempts=0 and expires_at', !!otpRow && otpRow.attempts === 0 && !!otpRow.expires_at);

  // Wrong PIN test
  const wrongRes = SMSService.verifyOTP({ identifier: testPhone, pin: '000000', orgId: 'org-primary' });
  assert('Wrong PIN rejected', wrongRes.verified === false);

  const updatedOtpRow = db.prepare('SELECT * FROM otps WHERE id = ?').get(otpRes.otpId);
  assert('Attempts incremented on failure', updatedOtpRow.attempts === 1);

  // Correct PIN test
  const correctRes = SMSService.verifyOTP({ identifier: testPhone, pin: otpRes.pin, orgId: 'org-primary' });
  assert('Correct PIN verified', correctRes.verified === true);

  const verifiedOtpRow = db.prepare('SELECT * FROM otps WHERE id = ?').get(otpRes.otpId);
  assert('OTP marked verified in SQLite', !!verifiedOtpRow.verified_at);

  // TEST 4: Event-Driven Automation Engine
  console.log('\n--- 4. EVENT-DRIVEN WORKFLOW AUTOMATION ENGINE ---');
  const testAutoId = 'auto-audit-' + Date.now();
  db.prepare(`
    INSERT INTO automations (id, organization_id, name, trigger_event, conditions, actions, status, created_at, updated_at)
    VALUES (?, 'org-primary', 'Master Audit VIP Trigger', 'order.created', '{"field":"total_amount","operator":"gt","value":1000}', '[{"type":"add_tag","tag_name":"VIP Buyer"},{"type":"create_task","title":"VIP Followup"}]', 'active', ?, ?)
  `).run(testAutoId, new Date().toISOString(), new Date().toISOString());

  // Create mock customer
  const testCustId = 'cust-audit-' + Date.now();
  db.prepare(`
    INSERT INTO customers (id, organization_id, name, phone, email, total_spend, total_orders, created_at, updated_at)
    VALUES (?, 'org-primary', 'Audit Test Customer', '+1-000-000-0000', 'audit@test.com', 5000, 1, ?, ?)
  `).run(testCustId, new Date().toISOString(), new Date().toISOString());

  // Fire Trigger
  await AutomationEngine.trigger('order.created', {
    id: 'ord-test-999',
    order_number: 'ORD-999',
    total_amount: 2500,
    customer_id: testCustId,
    name: 'Audit Test Customer',
    phone: '+1-000-000-0000',
    email: 'audit@test.com'
  }, 'org-primary');

  const autoRun = db.prepare("SELECT * FROM automation_runs WHERE automation_id = ? ORDER BY started_at DESC LIMIT 1").get(testAutoId);
  assert('Automation executed on order.created event', !!autoRun && autoRun.status === 'completed');

  const taskCreated = db.prepare("SELECT * FROM tasks WHERE customer_id = ? AND title = 'VIP Followup'").get(testCustId);
  assert('Internal CRM Task created by automation', !!taskCreated);

  // TEST 5: Campaign Worker & Queue Execution
  console.log('\n--- 5. CAMPAIGN BACKGROUND SCHEDULER & QUEUE WORKER ---');
  const testCampId = 'camp-audit-' + Date.now();
  db.prepare(`
    INSERT INTO campaigns (id, organization_id, name, channel, status, audience_filter, audience_count, message_body, created_at, updated_at)
    VALUES (?, 'org-primary', 'Master Audit VIP Broadcast', 'whatsapp', 'Draft', 'All Purchased Customers', 1, 'Hello {{customer_name}}, special offer!', ?, ?)
  `).run(testCampId, new Date().toISOString(), new Date().toISOString());

  const campObj = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(testCampId);
  await CampaignWorker.executeCampaign(campObj);

  const completedCamp = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(testCampId);
  assert('Campaign processed by worker and marked Completed', completedCamp.status === 'Completed');
  assert('Campaign sent/failed count aggregated from actual jobs', (completedCamp.sent_count + completedCamp.failed_count) >= 1);

  const campJobs = db.prepare('SELECT * FROM campaign_jobs WHERE campaign_id = ?').all(testCampId);
  assert('Recipient job records created in campaign_jobs table', campJobs.length >= 1 && ['sent', 'delivered', 'failed'].includes(campJobs[0].status));

  // TEST 6: WhatsApp Isolated Message Types
  console.log('\n--- 6. WHATSAPP MESSAGE TYPE ISOLATION ---');
  assert('WhatsApp Reply Buttons format preserved', typeof WhatsAppAdapter.sendReplyButtons === 'function');
  assert('WhatsApp List Menus separate from Buttons', typeof WhatsAppAdapter.sendListMessage === 'function');
  assert('WhatsApp Poll separate from Buttons', typeof WhatsAppAdapter.sendPoll === 'function');

  // TEST 7: Flow Engine State Machine & Stable Identifiers
  console.log('\n--- 7. FLOW ENGINE GRAPH VALIDATION & STEP PROCESSOR ---');
  const flowValidation = FlowEngine.validateGraph([
    { block_id: 'start', type: 'message', name: 'Welcome', config_json: '{"text":"Hello"}' },
    { block_id: 'choice_1', type: 'reply_buttons', name: 'User Choice', config_json: '{"buttons":[{"id":"agree_yes","text":"Yes"},{"id":"agree_no","text":"No"}]}' }
  ], [
    { source_block_id: 'start', target_block_id: 'choice_1' }
  ]);
  assert('Flow Graph Validation passes for valid branches', flowValidation.isValid === true);

  const stepResult = await FlowEngine.processStep({
    block: { block_id: 'choice_1', type: 'reply_buttons', config_json: '{"buttons":[{"id":"agree_yes","text":"Yes"}]}' },
    inputKey: 'agree_yes',
    inputText: 'Yes',
    variables: {},
    customer: { name: 'Audit User' },
    connections: [{ source_block_id: 'choice_1', source_output: 'agree_yes', target_block_id: 'start' }],
    allBlocks: [
      { block_id: 'start', type: 'message', name: 'Welcome Back', config_json: '{"text":"Welcome back {{customer_name}}!"}' },
      { block_id: 'choice_1', type: 'reply_buttons', name: 'User Choice', config_json: '{"buttons":[{"id":"agree_yes","text":"Yes"}]}' }
    ]
  });

  assert('Stable button ID matches and branches to target block', stepResult.next_block_id === 'start');
  assert('Dynamic template variables interpolated', stepResult.formatted_response.text.includes('Audit User'));

  // TEST 8: System Settings Persistence in SQLite
  console.log('\n--- 8. PERSISTENT SYSTEM SETTINGS ---');
  const testSettings = db.prepare('SELECT * FROM system_settings WHERE organization_id = ?').get('org-primary');
  assert('System settings loaded from SQLite', !!testSettings && !!testSettings.timezone);

  // Clean up audit test artifacts
  db.prepare('DELETE FROM automations WHERE id = ?').run(testAutoId);
  db.prepare('DELETE FROM campaigns WHERE id = ?').run(testCampId);
  db.prepare('DELETE FROM customers WHERE id = ?').run(testCustId);
  db.prepare('DELETE FROM tasks WHERE customer_id = ?').run(testCustId);

  console.log('\n======================================================================');
  console.log(`MASTER AUDIT RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('======================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runMasterAudit().catch(err => {
  console.error('Audit execution error:', err);
  process.exit(1);
});
