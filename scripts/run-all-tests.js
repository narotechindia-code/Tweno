// TWENO BOT ENTERPRISE CRM — MASTER AUTOMATED TEST RUNNER
// EXECUTES ALL SUITES AND VERIFIES END-TO-END SYSTEM INTEGRITY

const runTenantIsolationTests = require('./test-multi-tenant-isolation');
const runPublicApiTests = require('./test-public-business-api');
const runFlowEngineTests = require('./test-flow-engine');
const runCampaignSchedulerTests = require('./test-campaign-scheduler');
const runPublicMarketingTests = require('./test-public-marketing');
const runAuthSecurityTests = require('./test-auth-security');

async function main() {
  console.log('================================================================');
  console.log('TWENO BOT ENTERPRISE CRM — FINAL AUTOMATED VERIFICATION SUITE');
  console.log('================================================================\n');

  const startTime = Date.now();
  let passedSuites = 0;
  let totalSuites = 6;

  try {
    // Suite 1: Multi-Tenant Isolation
    await runTenantIsolationTests();
    passedSuites++;
    console.log('');

    // Suite 2: Public Developer Business API
    await runPublicApiTests();
    passedSuites++;
    console.log('');

    // Suite 3: Flow Engine & WhatsApp Reply Buttons
    await runFlowEngineTests();
    passedSuites++;
    console.log('');

    // Suite 4: Campaign Scheduler & Suppression Engine
    await runCampaignSchedulerTests();
    passedSuites++;
    console.log('');

    // Suite 5: Public Marketing Website & Demo API
    await runPublicMarketingTests();
    passedSuites++;
    console.log('');

    // Suite 6: Authentication & Security Hardening
    await runAuthSecurityTests();
    passedSuites++;
    console.log('');

    // Final Cleanup to leave database 100% pristine with only Primary Organization
    const db = require('../server/database/db');
    db.prepare("DELETE FROM organizations WHERE id != 'org-primary'").run();
    db.prepare("DELETE FROM customers WHERE organization_id != 'org-primary'").run();

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
    console.log('================================================================');
    console.log(`ALL TEST SUITES PASSED! (${passedSuites}/${totalSuites}) in ${elapsed}s`);
    console.log('✓ Multi-Tenant Isolation: Verified across tables');
    console.log('✓ Public Developer API: All Section 6 endpoints operational');
    console.log('✓ Flow Engine: Strict graph & button limits enforced');
    console.log('✓ Campaign Scheduler: Audience consent & variable dispatch verified');
    console.log('✓ Public Marketing Website: Real lead capture & SPA separation verified');
    console.log('✓ Authentication & Security Hardening: JWT, bcrypt, brute-force & headers verified');
    console.log('================================================================');
    process.exit(0);
  } catch (err) {
    console.error('\n❌ MASTER VERIFICATION SUITE FAILED:');
    console.error(err);
    process.exit(1);
  }
}

main();
