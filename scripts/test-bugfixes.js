const { genId } = require('../server/utils/id');
const db = require('../server/database/db');
const FlowEngine = require('../server/services/flowEngine');
const AutomationEngine = require('../server/services/automationEngine');

console.log('--- RUNNING TWENOBOT BUGFIX VERIFICATION SUITE ---');

// 1. Test BUG-13 (genId)
const testId = genId('cust');
console.log('1. BUG-13 genId test:', testId);
if (!testId.startsWith('cust-') || testId.length < 16) {
  throw new Error('genId format is invalid: ' + testId);
}

// 2. Test BUG-17 (exact block_id === start validation)
const graph1 = FlowEngine.validateGraph([
  { block_id: 'start', type: 'choice', name: 'Start', config_json: JSON.stringify({ text: 'Hello', options: [{ key: 'k1', text: 'Opt 1' }] }) }
], []);
if (graph1.warnings.some(w => w.code === 'NO_START_LABEL')) {
  throw new Error('BUG-17 start block validation failed: falsely flagged start block');
}

const graph2 = FlowEngine.validateGraph([
  { block_id: 'welcome', type: 'choice', name: 'Start', config_json: JSON.stringify({ text: 'Hello', options: [{ key: 'k1', text: 'Opt 1' }] }) }
], []);
if (!graph2.warnings.some(w => w.code === 'NO_START_LABEL')) {
  throw new Error('BUG-17 should warn if block_id is not exactly "start"');
}
console.log('2. BUG-17 exact block_id === start validation: PASSED');

// 3. Test BUG-06 & BUG-07 (FlowEngine null safety & fallback interpolation)
const interpolated = FlowEngine.interpolateVariables('Welcome {{customer_name}}!', {});
if (interpolated !== 'Welcome Valued Customer!') throw new Error('BUG-07 interpolation fallback failed: ' + interpolated);
console.log('3. BUG-07 fallback interpolation: PASSED');

// 4. Test BUG-20 (DB indexes)
const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all();
const indexNames = indexes.map(i => i.name);
const requiredIndexes = ['idx_flow_runs_lookup', 'idx_messages_conv', 'idx_campaign_jobs_campaign', 'idx_customers_phone', 'idx_customers_org'];
for (const reqIdx of requiredIndexes) {
  if (!indexNames.includes(reqIdx)) {
    throw new Error('BUG-20 Missing database index: ' + reqIdx);
  }
}
console.log('4. BUG-20 performance indexes verification: PASSED (found ' + requiredIndexes.length + ' indexes)');

// 5. Test BUG-14 (Multi-condition evaluation logic)
const ruleItem = {
  conditions: [
    { field: 'phone', operator: 'contains', value: '9876' },
    { field: 'channel', operator: 'equals', value: 'whatsapp' }
  ]
};
const res1 = AutomationEngine.evaluateConditions(ruleItem, { phone: '+919876543210', channel: 'whatsapp' });
const res2 = AutomationEngine.evaluateConditions(ruleItem, { phone: '+919876543210', channel: 'sms' });
if (!res1.isMatch || res2.isMatch) throw new Error('BUG-14 multi-condition evaluator failed');
console.log('5. BUG-14 multi-condition evaluation: PASSED');

console.log('--- ALL BUGFIX AUDIT CHECKS PASSED SUCCESSFULLY ---');
process.exit(0);
