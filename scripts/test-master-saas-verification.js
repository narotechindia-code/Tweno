// TWENO BOT ENTERPRISE CRM — MASTER SAAS VERIFICATION SUITE
// END-TO-END AUTOMATED VERIFICATION OF MULTI-TENANT ISOLATION, WIZARD, CUSTOM FIELDS, MEDIA, EDITOR, BRANDING & DEVELOPER PLATFORM

const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const app = require('../server/app');
const db = require('../server/database/db');
const { JWT_SECRET } = require('../server/utils/jwtSecret');

let server;
let baseUrl;

const user = db.prepare("SELECT * FROM users WHERE organization_id = 'org-primary' LIMIT 1").get() || { id: 'usr-admin-1', role: 'Super Admin' };
const token = jwt.sign({
  id: user.id,
  userId: user.id,
  email: user.email || 'admin@example.com',
  role: user.role || 'Super Admin',
  orgId: 'org-primary',
  organizationId: 'org-primary'
}, JWT_SECRET, { expiresIn: '2h' });

async function request(path, options = {}) {
  const url = `${baseUrl}${path}`;
  const method = options.method || 'GET';
  const headers = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`,
    ...(options.headers || {})
  };

  const res = await fetch(url, {
    method,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined
  });

  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    data = text;
  }

  return { status: res.status, ok: res.ok, data };
}

async function runTests() {
  console.log('================================================================');
  console.log('🚀 RUNNING MASTER MULTI-TENANT SAAS PLATFORM VERIFICATION TEST');
  console.log('================================================================\n');

  let passed = 0;
  let failed = 0;

  function test(name, fn) {
    return (async () => {
      try {
        process.stdout.write(`  ▶ Testing: ${name}... `);
        await fn();
        console.log('✅ PASSED');
        passed++;
      } catch (err) {
        console.log('❌ FAILED');
        console.error('     Error:', err.message);
        failed++;
      }
    })();
  }

  // Start temporary server on port 4099
  const TEST_PORT = 4099;
  await new Promise((resolve) => {
    server = app.listen(TEST_PORT, () => {
      baseUrl = `http://localhost:${TEST_PORT}/api/v1`;
      resolve();
    });
  });

  try {
    // -------------------------------------------------------------
    // TEST 1: 6-Step Create Client Wizard
    // -------------------------------------------------------------
    let clientAlphaId = '';
    let clientBetaId = '';
    let clientAlphaApiKey = '';

    await test('6-Step Create Client Wizard provisions Client Alpha', async () => {
      const payload = {
        name: 'Alpha Retail Private Limited',
        legal_name: 'Alpha Retail India Pvt Ltd',
        business_email: 'contact@alpharetail.com',
        phone: '+1-000-000-0000',
        industry: 'E-Commerce & Retail',
        city: 'Mumbai',
        country: 'India',
        plan: 'Enterprise',
        whatsapp_enabled: true,
        email_enabled: true,
        sms_enabled: false, // SMS explicitly disabled
        whatsapp_session: 'alpha-wa-session',
        email_mailbox: 'orders@alpharetail.com',
        admin_name: 'Alpha Admin',
        admin_email: 'admin@alpharetail.com',
        admin_role: 'Super Admin',
        app_name: 'Alpha Hub',
        site_title: 'Alpha Retail — Customer Portal',
        whatsapp_display_name: 'Alpha Support',
        email_display_name: 'Alpha Care',
        primary_color: '#059669',
        secondary_color: '#10b981',
        create_api_key: true,
        api_key_name: 'Alpha Production Key',
        api_key_env: 'production',
        rate_limit_per_min: 120
      };

      const res = await request('/admin/organizations/wizard', {
        method: 'POST',
        headers: { 'x-organization-id': 'org-primary' },
        body: payload
      });

      assert.strictEqual(res.status, 201);
      assert.strictEqual(res.data.success, true);
      assert.ok(res.data.data.clientId);
      assert.strictEqual(res.data.data.enabledChannels.whatsapp, true);
      assert.strictEqual(res.data.data.enabledChannels.email, true);
      assert.strictEqual(res.data.data.enabledChannels.sms, false);
      assert.ok(res.data.data.apiKey.fullSecretKey);

      clientAlphaId = res.data.data.clientId;
      clientAlphaApiKey = res.data.data.apiKey.fullSecretKey;
    });

    await test('6-Step Create Client Wizard provisions Client Beta', async () => {
      const payload = {
        name: 'Beta Logistics Solutions',
        legal_name: 'Beta Global Logistics LLP',
        business_email: 'ops@betalogistics.com',
        phone: '+1-000-000-0000',
        industry: 'Travel & Hospitality',
        city: 'Bengaluru',
        country: 'India',
        plan: 'Growth',
        whatsapp_enabled: false, // WhatsApp disabled
        email_enabled: true,
        sms_enabled: true,       // SMS enabled
        admin_name: 'Beta Admin',
        admin_email: 'admin@betalogistics.com',
        app_name: 'Beta Ops',
        primary_color: '#dc2626',
        secondary_color: '#ef4444'
      };

      const res = await request('/admin/organizations/wizard', {
        method: 'POST',
        headers: { 'x-organization-id': 'org-primary' },
        body: payload
      });

      assert.strictEqual(res.status, 201);
      assert.ok(res.data.data.clientId);
      clientBetaId = res.data.data.clientId;
    });

    // -------------------------------------------------------------
    // TEST 2: Multi-Tenant Database Isolation
    // -------------------------------------------------------------
    await test('Strict Customer Database Isolation between Client Alpha & Beta', async () => {
      // 1. Insert customer in Client Alpha
      const createAlphaCust = await request('/customers', {
        method: 'POST',
        headers: { 'x-organization-id': clientAlphaId },
        body: {
          name: 'Alpha Customer Priya',
          phone: '+1-000-000-0000',
          email: 'priya@alpha.com',
          company: 'Alpha Corp'
        }
      });
      assert.strictEqual(createAlphaCust.status, 201);

      // 2. Fetch customers as Client Alpha -> MUST contain Priya
      const alphaList = await request('/customers', {
        headers: { 'x-organization-id': clientAlphaId }
      });
      assert.strictEqual(alphaList.status, 200);
      assert.ok(alphaList.data.data.some(c => c.name === 'Alpha Customer Priya'));

      // 3. Fetch customers as Client Beta -> MUST NOT contain Priya
      const betaList = await request('/customers', {
        headers: { 'x-organization-id': clientBetaId }
      });
      assert.strictEqual(betaList.status, 200);
      assert.strictEqual(betaList.data.data.some(c => c.name === 'Alpha Customer Priya'), false);
    });

    // -------------------------------------------------------------
    // TEST 3: Custom Field Definitions & Value Storage
    // -------------------------------------------------------------
    await test('Custom Field Definitions & CRUD on Customers', async () => {
      // 1. Define custom field for Alpha
      const cfRes = await request('/customers/custom-fields', {
        method: 'POST',
        headers: { 'x-organization-id': clientAlphaId },
        body: {
          field_key: 'loyalty_tier',
          field_label: 'Loyalty Tier',
          field_type: 'text'
        }
      });
      assert.strictEqual(cfRes.status, 201);

      // 2. Create customer with custom field
      const custRes = await request('/customers', {
        method: 'POST',
        headers: { 'x-organization-id': clientAlphaId },
        body: {
          name: 'Rohan Gupta',
          phone: '+1-000-000-0000',
          email: 'rohan@alpha.com',
          custom_fields: { loyalty_tier: 'Platinum VIP' }
        }
      });
      assert.strictEqual(custRes.status, 201);

      // 3. Retrieve Customer 360 profile and verify custom field
      const cust360 = await request(`/customers/${custRes.data.id}`, {
        headers: { 'x-organization-id': clientAlphaId }
      });
      assert.strictEqual(cust360.status, 200);
      assert.strictEqual(cust360.data.data.custom_values.loyalty_tier, 'Platinum VIP');
    });

    // -------------------------------------------------------------
    // TEST 4: CSV Import Center with Mapping & Deduplication
    // -------------------------------------------------------------
    await test('CSV Import Center validation and batch execution with deduplication', async () => {
      const csvContent = `Full Name,Mobile Phone,Email ID,City
Ananya Verma,+1-000-000-0000,ananya@test.com,Delhi
Vikram Singh,+1-000-000-0000,vikram@test.com,Pune
Rohan Gupta,+1-000-000-0000,rohan@duplicate.com,Mumbai`; // Duplicate phone

      // Step 1: Validate
      const valRes = await request('/customers/import/validate', {
        method: 'POST',
        headers: { 'x-organization-id': clientAlphaId },
        body: { csv_text: csvContent }
      });
      assert.strictEqual(valRes.status, 200);
      assert.strictEqual(valRes.data.totalRows, 3);
      assert.strictEqual(valRes.data.suggestedMappings['Full Name'], 'name');
      assert.strictEqual(valRes.data.suggestedMappings['Mobile Phone'], 'phone');

      // Step 2: Execute with 'skip' duplicate strategy
      const execRes = await request('/customers/import/execute', {
        method: 'POST',
        headers: { 'x-organization-id': clientAlphaId },
        body: {
          csv_text: csvContent,
          column_mapping: {
            'Full Name': 'name',
            'Mobile Phone': 'phone',
            'Email ID': 'email',
            'City': 'city'
          },
          duplicate_handling: 'skip'
        }
      });

      assert.strictEqual(execRes.status, 200);
      assert.strictEqual(execRes.data.report.totalRows, 3);
      assert.strictEqual(execRes.data.report.importedCount, 2);
      assert.strictEqual(execRes.data.report.duplicatesCount, 1);
      assert.strictEqual(execRes.data.report.skippedCount, 1);
    });

    // -------------------------------------------------------------
    // TEST 5: Media Library Isolation, Upload & AI Ingestion
    // -------------------------------------------------------------
    let alphaMediaId = '';
    await test('Media Library Upload, Serving, AI Ingestion & Flow Drafting', async () => {
      // 1. Upload sample text document for Client Alpha
      const sampleText = 'Welcome to Alpha Retail support. We specialize in electronics and warranty services.';
      const uploadRes = await request('/media/upload', {
        method: 'POST',
        headers: { 'x-organization-id': clientAlphaId },
        body: {
          name: 'alpha-support-guidelines.txt',
          mime_type: 'text/plain',
          raw_text: sampleText
        }
      });
      assert.strictEqual(uploadRes.status, 201);
      alphaMediaId = uploadRes.data.data.id;

      // 2. Tenant isolation check: Client Beta cannot download Alpha media
      const betaAccess = await request(`/media/${alphaMediaId}/file`, {
        headers: { 'x-organization-id': clientBetaId }
      });
      assert.strictEqual(betaAccess.status, 404);

      // 3. Ingest into AI knowledge base
      const aiIngest = await request(`/media/${alphaMediaId}/ingest-ai`, {
        method: 'POST',
        headers: { 'x-organization-id': clientAlphaId }
      });
      assert.strictEqual(aiIngest.status, 200);
      assert.ok(aiIngest.data.knowledgeBaseId);

      // 4. Draft conversation flow from document
      const flowDraft = await request(`/media/${alphaMediaId}/generate-flow`, {
        method: 'POST',
        headers: { 'x-organization-id': clientAlphaId }
      });
      assert.strictEqual(flowDraft.status, 201);
      assert.ok(flowDraft.data.flowId);
    });

    // -------------------------------------------------------------
    // TEST 6: Audience Preview & Channel Consent Suppression
    // -------------------------------------------------------------
    await test('Campaign Audience Preview with Channel-Level Consent Suppression', async () => {
      // Create a customer without WhatsApp consent
      await request('/customers', {
        method: 'POST',
        headers: { 'x-organization-id': clientAlphaId },
        body: {
          name: 'Opted Out User',
          phone: '+1-000-000-0000',
          consent_whatsapp: false
        }
      });

      const audRes = await request('/campaigns/audience-preview', {
        method: 'POST',
        headers: { 'x-organization-id': clientAlphaId },
        body: { channel: 'whatsapp', filter_type: 'all' }
      });

      assert.strictEqual(audRes.status, 200);
      assert.ok(audRes.data.suppressed_count > 0);
      assert.strictEqual(typeof audRes.data.audience_count, 'number');
    });

    // -------------------------------------------------------------
    // TEST 7: White-Label Branding & Appearance Persistence & Reset
    // -------------------------------------------------------------
    await test('White-Label Branding & Appearance persistence and reset', async () => {
      // 1. Update branding
      const brandUp = await request('/settings/branding', {
        method: 'PUT',
        headers: { 'x-organization-id': clientAlphaId },
        body: {
          app_name: 'Alpha Super Hub',
          whatsapp_display_name: 'Alpha VIP Desk',
          sms_sender_id: 'ALPHAVIP'
        }
      });
      assert.strictEqual(brandUp.status, 200);
      assert.strictEqual(brandUp.data.data.app_name, 'Alpha Super Hub');

      // 2. Hydration check via /auth/me
      const meRes = await request('/auth/me', {
        headers: { 'x-organization-id': clientAlphaId }
      });
      assert.strictEqual(meRes.status, 200);
      assert.strictEqual(meRes.data.currentOrganization.branding.app_name, 'Alpha Super Hub');

      // 3. Reset branding
      const brandReset = await request('/settings/branding/reset', {
        method: 'POST',
        headers: { 'x-organization-id': clientAlphaId }
      });
      assert.strictEqual(brandReset.status, 200);
      assert.strictEqual(brandReset.data.data.app_name, 'Alpha Retail Private Limited');
    });

    // -------------------------------------------------------------
    // TEST 8: Scoped Developer API & Authorization Headers
    // -------------------------------------------------------------
    await test('Developer API Key Authentication & Scoped Channel Access', async () => {
      // Access Customers endpoint using Bearer Token generated by wizard
      const authApiRes = await request('/customers', {
        headers: {
          'Authorization': `Bearer ${clientAlphaApiKey}`
        }
      });
      assert.strictEqual(authApiRes.status, 200);
      assert.strictEqual(authApiRes.data.success, true);
    });

    // -------------------------------------------------------------
    // TEST 9: Server-Side Channel Enablement Guards
    // -------------------------------------------------------------
    await test('Channel Enablement Guards block disabled channels with 403', async () => {
      // Client Alpha has SMS disabled -> Discard or block SMS send
      const smsRes = await request('/sms/send', {
        method: 'POST',
        headers: { 'x-organization-id': clientAlphaId },
        body: { phone: '+1-000-000-0000', message: 'Test message' }
      });
      assert.strictEqual(smsRes.status, 403);
      assert.strictEqual(smsRes.data.code, 'CHANNEL_DISABLED');

      // Client Beta has WhatsApp disabled -> Block WhatsApp send
      const waRes = await request('/whatsapp/send', {
        method: 'POST',
        headers: { 'x-organization-id': clientBetaId },
        body: { phone: '+1-000-000-0000', message: 'Test message' }
      });
      assert.strictEqual(waRes.status, 403);
      assert.strictEqual(waRes.data.code, 'CHANNEL_DISABLED');
    });

    // -------------------------------------------------------------
    // TEST 10: Interactive API Documentation Endpoint
    // -------------------------------------------------------------
    await test('Interactive Developer API Documentation matches tenant capabilities', async () => {
      const docsRes = await request('/developer/docs', {
        headers: { 'x-organization-id': clientAlphaId }
      });
      assert.strictEqual(docsRes.status, 200);
      assert.strictEqual(docsRes.data.data.organizationName, 'Alpha Retail Private Limited');
      // WhatsApp & Email are enabled, SMS is not
      const scopes = docsRes.data.data.availableScopes.map(s => s.scope);
      assert.ok(scopes.includes('whatsapp.send'));
      assert.ok(scopes.includes('email.send'));
      assert.strictEqual(scopes.includes('sms.send'), false);
    });

  } finally {
    if (server) server.close();
  }

  console.log('\n================================================================');
  console.log(`TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch(err => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
