// TEST SUITE: CONVERSATION FLOW ENGINE & VALIDATOR
// TESTS FLOW GRAPH INTEGRITY, REPLY BUTTON LIMITS (MAX 3), VARIABLE INTERPOLATION, AND STEP TRANSITIONS

const assert = require('node:assert');
const FlowEngine = require('../server/services/flowEngine');

async function runFlowEngineTests() {
  console.log('--- Starting Flow Engine & Validator Tests ---');

  // Test 1: Empty Flow Validation
  const emptyRes = FlowEngine.validateGraph([], []);
  assert.strictEqual(emptyRes.isValid, false);
  assert.strictEqual(emptyRes.errors[0].code, 'EMPTY_FLOW');

  // Test 2: Reply Buttons Block with 4 buttons (Exceeds WhatsApp max 3 limit)
  const invalidButtonBlocks = [
    {
      block_id: 'block_buttons_1',
      name: 'Options Choice',
      type: 'reply_buttons',
      config_json: JSON.stringify({
        text: 'Please select an option:',
        buttons: [
          { id: 'b1', text: 'Option 1' },
          { id: 'b2', text: 'Option 2' },
          { id: 'b3', text: 'Option 3' },
          { id: 'b4', text: 'Option 4' } // 4th button violates WhatsApp limit
        ]
      })
    }
  ];
  const invalidBtnRes = FlowEngine.validateGraph(invalidButtonBlocks, []);
  assert.strictEqual(invalidBtnRes.isValid, false);
  assert.strictEqual(invalidBtnRes.errors[0].code, 'TOO_MANY_BUTTONS');

  // Test 3: Valid Flow Graph (Reply Buttons <= 3 + Message Block)
  const validBlocks = [
    {
      block_id: 'start_welcome',
      name: 'Welcome Start',
      type: 'message',
      config_json: JSON.stringify({ text: 'Welcome to our service!' })
    },
    {
      block_id: 'choice_block',
      name: 'User Menu',
      type: 'reply_buttons',
      config_json: JSON.stringify({
        text: 'How can we help?',
        buttons: [
          { id: 'btn_track', text: 'Track Order' },
          { id: 'btn_support', text: 'Speak to Human' }
        ]
      })
    }
  ];

  const validConnections = [
    {
      source_block_id: 'start_welcome',
      source_output: 'default',
      target_block_id: 'choice_block',
      target_input: 'default'
    }
  ];

  const validRes = FlowEngine.validateGraph(validBlocks, validConnections);
  assert.strictEqual(validRes.isValid, true, 'Valid flow graph with <=3 buttons should pass validation');

  // Test 4: Variable Interpolation
  const template = 'Hello {{customer_name}}, your order {{order_id}} is currently {{order_status}}. Total: ₹{{total_spend}}.';
  const vars = { total_spend: '3,499' };
  const customer = { name: 'Rahul Roy', phone: '+919876543210' };
  const order = { order_number: 'ORD-5501', status: 'In Transit' };

  const interpolated = FlowEngine.interpolateVariables(template, vars, customer, order);
  assert.strictEqual(
    interpolated,
    'Hello Rahul Roy, your order ORD-5501 is currently In Transit. Total: ₹3,499.',
    'Variables must be accurately substituted into message text'
  );

  // Test 5: Step Processing for Reply Buttons selection
  const stepResult = await FlowEngine.processStep({
    block: validBlocks[1],
    inputKey: 'btn_track',
    inputText: 'Track Order',
    variables: {},
    customer,
    order,
    connections: [],
    allBlocks: validBlocks
  });

  assert.strictEqual(stepResult.nextOutputKey, 'btn_track', 'Selection of button ID should resolve to that output branch');

  console.log('✓ Flow Engine & Validator Test Passed: Graph rules, button limits, and variable interpolations verified.');
}

if (require.main === module) {
  runFlowEngineTests().catch(err => {
    console.error('Test Failed:', err);
    process.exit(1);
  });
}

module.exports = runFlowEngineTests;
