// TWENO — AUTOMATIONS ROUTE CONTROLLER
// WORKFLOW DEFINITIONS, EXECUTION RUNS, AND TEST TRIGGERS

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { logAudit } = require('../middleware/auth');
const AutomationEngine = require('../services/automationEngine');
const { sendSafeError } = require('../utils/logger');

// 1. List automations
router.get('/', (req, res) => {
  const orgId = req.organizationId;
  const list = db.prepare('SELECT * FROM automations WHERE organization_id = ? ORDER BY created_at DESC').all(orgId);
  res.json({ success: true, data: list });
});

// 2. Single automation detail with execution history
router.get('/:id', (req, res) => {
  const orgId = req.organizationId;
  const auto = db.prepare('SELECT * FROM automations WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!auto) return res.status(404).json({ success: false, error: 'Automation not found' });

  const runs = db.prepare('SELECT * FROM automation_runs WHERE automation_id = ? ORDER BY started_at DESC LIMIT 50').all(auto.id);

  res.json({ success: true, data: { ...auto, runs } });
});

// 3. Create automation
router.post('/', (req, res) => {
  const orgId = req.organizationId;
  const { name, trigger_event, conditions = {}, actions = [] } = req.body;

  let finalActions = actions;
  if ((!finalActions || finalActions.length === 0) && req.body.action_type) {
    finalActions = [{ type: req.body.action_type, payload: req.body.action_payload_json || {} }];
  }

  if (!name || !trigger_event || !finalActions || finalActions.length === 0) {
    return res.status(400).json({ success: false, error: 'Workflow name, Trigger Event, and at least one Action are required' });
  }

  const id = 'auto-' + Date.now();
  const now = new Date().toISOString();

  try {
    const insert = db.prepare(`
      INSERT INTO automations (id, organization_id, name, trigger_event, conditions, actions, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `);

    insert.run(
      id, orgId, name.trim(), trigger_event, 
      typeof conditions === 'string' ? conditions : JSON.stringify(conditions || {}), 
      typeof finalActions === 'string' ? finalActions : JSON.stringify(finalActions), 
      now, now
    );

    logAudit(req, 'CREATE', 'AUTOMATION', id, `Created automation workflow '${name}' on trigger '${trigger_event}'`);

    res.status(201).json({ success: true, message: 'Automation workflow created successfully', id, data: { id, name } });
  } catch (err) {
    sendSafeError(res, err, 'Failed to create automation', 500);
  }
});

// 4. Toggle automation active/paused
router.post('/:id/toggle', (req, res) => {
  const orgId = req.organizationId;
  const auto = db.prepare('SELECT id, name, status FROM automations WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!auto) return res.status(404).json({ success: false, error: 'Automation not found' });

  const newStatus = auto.status === 'active' ? 'paused' : 'active';
  try {
    db.prepare('UPDATE automations SET status = ?, updated_at = ? WHERE id = ? AND organization_id = ?').run(newStatus, new Date().toISOString(), auto.id, orgId);

    logAudit(req, 'UPDATE', 'AUTOMATION', auto.id, `${newStatus === 'active' ? 'Activated' : 'Paused'} automation workflow ${auto.name}`);

    res.json({ success: true, message: `Automation ${newStatus === 'active' ? 'activated' : 'paused'} successfully`, status: newStatus });
  } catch (err) {
    sendSafeError(res, err, 'Failed to toggle automation status', 500);
  }
});

// 5. Test trigger automation
router.post('/:id/test', async (req, res) => {
  const orgId = req.organizationId;
  const auto = db.prepare('SELECT * FROM automations WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!auto) return res.status(404).json({ success: false, error: 'Automation not found' });

  const testPayload = req.body.payload || {
    id: 'test-cust-' + Date.now(),
    name: 'Test Customer',
    phone: process.env.BUSINESS_CONTACT || '+1-000-000-0000',
    email: process.env.SMTP_USER || 'support@example.com',
    total_spend: 15000,
    order_number: 'ORD-TEST-1001'
  };

  try {
    await AutomationEngine.trigger(auto.trigger_event, testPayload, orgId);
    res.json({ success: true, message: `Test trigger executed for workflow '${auto.name}'` });
  } catch (e) {
    sendSafeError(res, e, 'Automation test execution failed', 500);
  }
});

// 6. External Developer API Trigger Endpoint: POST /api/v1/automations/trigger
router.post('/trigger', async (req, res) => {
  const orgId = req.organizationId;
  const { event, event_name, trigger_event, payload = {}, data = {} } = req.body;
  const finalEvent = event || event_name || trigger_event;

  if (!finalEvent) {
    return res.status(400).json({ success: false, error: 'Event name (event / event_name) is required' });
  }

  const mergedPayload = {
    ...payload,
    ...data,
    triggered_at: new Date().toISOString()
  };

  try {
    await AutomationEngine.trigger(finalEvent, mergedPayload, orgId);
    logAudit(req, 'TRIGGER_API', 'AUTOMATION', finalEvent, `API triggered automation event '${finalEvent}'`);
    res.json({
      success: true,
      message: `Automation event '${finalEvent}' triggered successfully`,
      event: finalEvent
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to trigger automation', 500);
  }
});

// 7. Delete automation
router.delete('/:id', (req, res) => {
  const orgId = req.organizationId;
  const auto = db.prepare('SELECT id, name FROM automations WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!auto) return res.status(404).json({ success: false, error: 'Automation not found' });

  try {
    db.prepare('DELETE FROM automations WHERE id = ? AND organization_id = ?').run(auto.id, orgId);
    logAudit(req, 'DELETE', 'AUTOMATION', auto.id, `Deleted automation ${auto.name}`);

    res.json({ success: true, message: 'Automation deleted successfully' });
  } catch (err) {
    sendSafeError(res, err, 'Failed to delete automation', 500);
  }
});

module.exports = router;
