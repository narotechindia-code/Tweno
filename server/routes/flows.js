const express = require('express');
const router = express.Router();
const path = require('node:path');
const fs = require('node:fs');
const db = require('../database/db');
const { logAudit } = require('../middleware/auth');
const FlowEngine = require('../services/flowEngine');
const AIFlowService = require('../services/aiFlowService');
const { genId } = require('../utils/id');

const TEMPLATES_DIR = path.join(__dirname, '../../Templates/Flows');

// 1. List flows for current organization
router.get('/', (req, res) => {
  const orgId = req.organizationId;
  const flows = db.prepare(`
    SELECT f.*, 
      (SELECT COUNT(*) FROM flow_versions WHERE flow_id = f.id) as version_count,
      (SELECT version_number FROM flow_versions WHERE id = f.current_version_id) as published_version,
      (SELECT COUNT(*) FROM flow_runs WHERE flow_id = f.id) as total_runs,
      (SELECT COUNT(*) FROM flow_runs WHERE flow_id = f.id AND status = 'active') as active_runs,
      (SELECT session_name FROM flow_assignments WHERE flow_id = f.id AND is_active = 1 LIMIT 1) as assigned_session
    FROM flows f
    WHERE f.organization_id = ?
    ORDER BY f.created_at DESC
  `).all(orgId);

  res.json({ success: true, data: flows });
});

// 2. Create new flow with initial draft version
router.post('/', (req, res) => {
  const orgId = req.organizationId;
  const { name, description } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ success: false, error: 'Flow name is required' });
  }

  const flowId = genId('flow');
  const versionId = genId('ver');
  const now = new Date().toISOString();

  // Create Flow
  db.prepare(`
    INSERT INTO flows (id, organization_id, name, description, status, current_version_id, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'Draft', NULL, 0, ?, ?)
  `).run(flowId, orgId, name.trim(), description || '', now, now);

  // Create initial Version 1 (Draft)
  db.prepare(`
    INSERT INTO flow_versions (id, flow_id, organization_id, version_number, status, viewport_json, created_at)
    VALUES (?, ?, ?, 1, 'Draft', '{"x":0,"y":0,"zoom":1}', ?)
  `).run(versionId, flowId, orgId, now);

  // Create default Start / Welcome Block
  const startBlockId = 'start';
  const startConfig = JSON.stringify({
    text: 'Good day! How can I assist you with your orders and inquiries today?',
    options: [
      { key: 'opt_orders', text: 'Track Order', action: 'flow_step' },
      { key: 'opt_support', text: 'Support & Inquiries', action: 'flow_step' }
    ]
  });

  db.prepare(`
    INSERT INTO flow_blocks (id, version_id, organization_id, block_id, type, name, description, config_json, position_x, position_y, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'choice', 'Welcome Menu', 'Initial customer greetings and main choice options', ?, 120, 100, ?, ?)
  `).run(genId('blk'), versionId, orgId, startBlockId, startConfig, now, now);

  logAudit(req, 'CREATE', 'FLOW', flowId, `Created conversation flow "${name}"`);

  res.status(201).json({
    success: true,
    message: 'Flow created successfully',
    id: flowId,
    flow_id: flowId,
    version_id: versionId,
    data: { id: flowId, flow_id: flowId, version_id: versionId }
  });
});

// 2b. Global Flow Assignment (supports WAHA sessions and Meta WhatsApp Cloud API)
router.post('/assign', (req, res) => {
  const orgId = req.organizationId || req.organization?.id || 'org-primary';
  const { flow_id, session_name = 'default', version_id } = req.body;

  if (!flow_id) return res.status(400).json({ success: false, error: 'Flow ID is required' });

  const flow = db.prepare('SELECT * FROM flows WHERE id = ? AND organization_id = ?').get(flow_id, orgId);
  if (!flow) return res.status(404).json({ success: false, error: 'Flow not found' });

  const activeVersionId = version_id || flow.current_version_id;
  if (!activeVersionId) {
    return res.status(400).json({ success: false, error: 'Flow must have a published version before assigning.' });
  }

  const version = db.prepare(
    "SELECT * FROM flow_versions WHERE id = ? AND flow_id = ? AND status = 'Published'"
  ).get(activeVersionId, flow.id);
  if (!version) {
    return res.status(400).json({
      success: false,
      error: 'The current version is not in Published status. Please publish the flow version first.'
    });
  }

  const now = new Date().toISOString();
  const assignId = genId('asgn');

  db.prepare('UPDATE flow_assignments SET is_active = 0 WHERE session_name = ? AND organization_id = ?').run(session_name, orgId);

  db.prepare(`
    INSERT INTO flow_assignments (id, organization_id, session_name, flow_id, version_id, assignment_type, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, 'default', 1, ?)
  `).run(assignId, orgId, session_name, flow.id, version.id, now);

  const targetLabel = session_name === 'meta_cloud_api' || session_name === 'whatsapp_meta'
    ? 'Official Meta WhatsApp Cloud API'
    : `WAHA Session "${session_name}"`;

  logAudit(req, 'ASSIGN', 'FLOW', flow.id, `Assigned flow "${flow.name}" to ${targetLabel}`);

  res.json({ success: true, message: `Flow "${flow.name}" successfully assigned to ${targetLabel}` });
});

// 2b-2. Assign flow via /:id/assign
router.post('/:id/assign', (req, res) => {
  const orgId = req.organizationId || req.organization?.id || 'org-primary';
  const flowId = req.params.id;
  const { session_name = 'default', version_id } = req.body;

  const flow = db.prepare('SELECT * FROM flows WHERE id = ? AND organization_id = ?').get(flowId, orgId);
  if (!flow) return res.status(404).json({ success: false, error: 'Flow not found' });

  const activeVersionId = version_id || flow.current_version_id;
  if (!activeVersionId) {
    return res.status(400).json({ success: false, error: 'Flow must have a published version before assigning.' });
  }

  const version = db.prepare(
    "SELECT * FROM flow_versions WHERE id = ? AND flow_id = ? AND status = 'Published'"
  ).get(activeVersionId, flow.id);
  if (!version) {
    return res.status(400).json({
      success: false,
      error: 'The current version is not in Published status. Please publish the flow version first.'
    });
  }

  const now = new Date().toISOString();
  const assignId = genId('asgn');

  db.prepare('UPDATE flow_assignments SET is_active = 0 WHERE session_name = ? AND organization_id = ?').run(session_name, orgId);

  db.prepare(`
    INSERT INTO flow_assignments (id, organization_id, session_name, flow_id, version_id, assignment_type, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, 'default', 1, ?)
  `).run(assignId, orgId, session_name, flow.id, version.id, now);

  const targetLabel = session_name === 'meta_cloud_api' || session_name === 'whatsapp_meta'
    ? 'Official Meta WhatsApp Cloud API'
    : `WAHA Session "${session_name}"`;

  logAudit(req, 'ASSIGN', 'FLOW', flow.id, `Assigned flow "${flow.name}" to ${targetLabel}`);

  res.json({ success: true, message: `Flow "${flow.name}" successfully assigned to ${targetLabel}` });
});

// 2c. List All Active Flow Assignments
router.get('/assignments', (req, res) => {
  const orgId = req.organizationId;
  try {
    const assignments = db.prepare(`
      SELECT a.*, f.name as flow_name, f.status as flow_status, v.version_number
      FROM flow_assignments a
      JOIN flows f ON f.id = a.flow_id
      JOIN flow_versions v ON v.id = a.version_id
      WHERE a.organization_id = ? AND a.is_active = 1
      ORDER BY a.created_at DESC
    `).all(orgId);

    res.json({ success: true, data: assignments });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 2d. Unassign flow from a session or Meta Cloud API
router.post('/unassign', (req, res) => {
  const orgId = req.organizationId;
  const { session_name } = req.body;

  if (!session_name) return res.status(400).json({ success: false, error: 'Target session/channel is required' });

  db.prepare('UPDATE flow_assignments SET is_active = 0 WHERE session_name = ? AND organization_id = ?').run(session_name, orgId);
  logAudit(req, 'UNASSIGN', 'FLOW', session_name, `Unassigned flow from target "${session_name}"`);

  res.json({ success: true, message: `Flow unassigned from ${session_name}` });
});

// 3. Get single flow with versions and assignments
router.get('/:id', (req, res) => {
  const orgId = req.organizationId;
  const flow = db.prepare('SELECT * FROM flows WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!flow) return res.status(404).json({ success: false, error: 'Flow not found' });

  const versions = db.prepare('SELECT * FROM flow_versions WHERE flow_id = ? AND organization_id = ? ORDER BY version_number DESC').all(flow.id, orgId);
  const assignments = db.prepare('SELECT * FROM flow_assignments WHERE flow_id = ? AND organization_id = ?').all(flow.id, orgId);

  res.json({
    success: true,
    data: {
      ...flow,
      versions,
      assignments
    }
  });
});

// 4. Get specific version with blocks, connections, and variables
router.get('/:id/versions/:versionId', (req, res) => {
  const orgId = req.organizationId;
  const version = db.prepare('SELECT * FROM flow_versions WHERE id = ? AND flow_id = ? AND organization_id = ?').get(req.params.versionId, req.params.id, orgId);
  if (!version) return res.status(404).json({ success: false, error: 'Flow version not found' });

  const blocks = db.prepare('SELECT * FROM flow_blocks WHERE version_id = ? AND organization_id = ?').all(version.id, orgId);
  const connections = db.prepare('SELECT * FROM flow_connections WHERE version_id = ? AND organization_id = ?').all(version.id, orgId);
  const variables = db.prepare('SELECT * FROM flow_variables WHERE flow_id = ? AND organization_id = ?').all(req.params.id, orgId);

  // Parse JSON configs
  const parsedBlocks = blocks.map(b => ({
    ...b,
    config: typeof b.config_json === 'string' ? JSON.parse(b.config_json || '{}') : (b.config_json || {})
  }));

  res.json({
    success: true,
    data: {
      version,
      blocks: parsedBlocks,
      connections,
      variables
    }
  });
});

// 5. Save version canvas (blocks, connections, viewport)
router.put('/:id/versions/:versionId', (req, res) => {
  const orgId = req.organizationId;
  const { blocks = [], connections = [], viewport } = req.body;

  const version = db.prepare('SELECT * FROM flow_versions WHERE id = ? AND flow_id = ? AND organization_id = ?').get(req.params.versionId, req.params.id, orgId);
  if (!version) return res.status(404).json({ success: false, error: 'Flow version not found' });

  const now = new Date().toISOString();

  // If published, saving directly is blocked - must create a draft version first!
  if (version.status === 'Published') {
    return res.status(400).json({ success: false, error: 'Cannot directly edit a published version. Create a new draft version first.' });
  }

  // Transactionally replace blocks and connections for this version
  db.exec('BEGIN TRANSACTION');
  try {
    // Delete existing blocks and connections for this version
    db.prepare('DELETE FROM flow_connections WHERE version_id = ? AND organization_id = ?').run(version.id, orgId);
    db.prepare('DELETE FROM flow_blocks WHERE version_id = ? AND organization_id = ?').run(version.id, orgId);

    // Insert blocks
    const insertBlock = db.prepare(`
      INSERT INTO flow_blocks (id, version_id, organization_id, block_id, type, name, description, config_json, position_x, position_y, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    blocks.forEach((b, idx) => {
      const bId = b.id || ('blk-' + Date.now() + '-' + idx);
      const cfg = typeof b.config === 'object' ? JSON.stringify(b.config) : (b.config_json || '{}');
      insertBlock.run(
        bId, version.id, orgId, b.block_id || ('b_' + idx),
        b.type || 'message', b.name || 'Block ' + (idx + 1),
        b.description || '', cfg,
        b.position_x || 0, b.position_y || 0,
        now, now
      );
    });

    // Insert connections
    const insertConn = db.prepare(`
      INSERT INTO flow_connections (id, version_id, organization_id, source_block_id, source_output, target_block_id, target_input, label, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    connections.forEach((c, idx) => {
      const cId = c.id || ('conn-' + Date.now() + '-' + idx);
      insertConn.run(
        cId, version.id, orgId,
        c.source_block_id, c.source_output || 'default',
        c.target_block_id, c.target_input || 'main',
        c.label || null, now
      );
    });

    // Update viewport and flow updated_at
    if (viewport) {
      db.prepare('UPDATE flow_versions SET viewport_json = ? WHERE id = ?').run(JSON.stringify(viewport), version.id);
    }
    db.prepare('UPDATE flows SET updated_at = ? WHERE id = ?').run(now, req.params.id);

    db.exec('COMMIT');

    logAudit(req, 'SAVE', 'FLOW_VERSION', version.id, `Saved canvas layout for flow version ${version.version_number}`);

    res.json({ success: true, message: 'Flow version canvas saved successfully' });
  } catch (e) {
    db.exec('ROLLBACK');
    res.status(500).json({ success: false, error: 'Failed to save flow canvas: ' + e.message });
  }
});

// 6. Validate flow version
router.post('/:id/versions/:versionId/validate', (req, res) => {
  const orgId = req.organizationId;
  const version = db.prepare('SELECT * FROM flow_versions WHERE id = ? AND flow_id = ? AND organization_id = ?').get(req.params.versionId, req.params.id, orgId);
  if (!version) return res.status(404).json({ success: false, error: 'Flow version not found' });

  const blocks = db.prepare('SELECT * FROM flow_blocks WHERE version_id = ? AND organization_id = ?').all(version.id, orgId);
  const connections = db.prepare('SELECT * FROM flow_connections WHERE version_id = ? AND organization_id = ?').all(version.id, orgId);

  const result = FlowEngine.validateGraph(blocks, connections);
  res.json({ success: true, ...result });
});

// 7. Publish flow version
router.post('/:id/versions/:versionId/publish', (req, res) => {
  const orgId = req.organizationId;
  const version = db.prepare('SELECT * FROM flow_versions WHERE id = ? AND flow_id = ? AND organization_id = ?').get(req.params.versionId, req.params.id, orgId);
  if (!version) return res.status(404).json({ success: false, error: 'Flow version not found' });

  const blocks = db.prepare('SELECT * FROM flow_blocks WHERE version_id = ? AND organization_id = ?').all(version.id, orgId);
  const connections = db.prepare('SELECT * FROM flow_connections WHERE version_id = ? AND organization_id = ?').all(version.id, orgId);

  const validation = FlowEngine.validateGraph(blocks, connections);
  if (!validation.isValid) {
    return res.status(400).json({
      success: false,
      error: 'Flow cannot be published due to validation errors',
      errors: validation.errors,
      warnings: validation.warnings
    });
  }

  const now = new Date().toISOString();

  db.exec('BEGIN TRANSACTION');
  try {
    // Archive previous published versions
    db.prepare("UPDATE flow_versions SET status = 'Archived' WHERE flow_id = ? AND status = 'Published' AND organization_id = ?").run(req.params.id, orgId);
    
    // Set this version to published
    db.prepare("UPDATE flow_versions SET status = 'Published', published_at = ? WHERE id = ?").run(now, version.id);
    
    // Update main flow
    db.prepare("UPDATE flows SET status = 'Published', current_version_id = ?, is_active = 1, updated_at = ? WHERE id = ?").run(version.id, now, req.params.id);

    db.exec('COMMIT');

    logAudit(req, 'PUBLISH', 'FLOW_VERSION', version.id, `Published version ${version.version_number} of flow ${req.params.id}`);

    res.json({ success: true, message: `Version ${version.version_number} published successfully and is now active` });
  } catch (e) {
    db.exec('ROLLBACK');
    res.status(500).json({ success: false, error: 'Failed to publish flow: ' + e.message });
  }
});

// 8. Create new draft version (fork)
router.post('/:id/versions', (req, res) => {
  const orgId = req.organizationId;
  const flow = db.prepare('SELECT * FROM flows WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!flow) return res.status(404).json({ success: false, error: 'Flow not found' });

  const latestVer = db.prepare('SELECT MAX(version_number) as max_v FROM flow_versions WHERE flow_id = ? AND organization_id = ?').get(flow.id, orgId);
  const nextVerNum = (latestVer ? latestVer.max_v : 0) + 1;
  const newVerId = genId('ver');
  const now = new Date().toISOString();

  // Fork from current version or create empty
  const sourceVerId = req.body.fork_from_version_id || flow.current_version_id;

  db.exec('BEGIN TRANSACTION');
  try {
    db.prepare(`
      INSERT INTO flow_versions (id, flow_id, organization_id, version_number, status, viewport_json, created_at)
      VALUES (?, ?, ?, ?, 'Draft', '{"x":0,"y":0,"zoom":1}', ?)
    `).run(newVerId, flow.id, orgId, nextVerNum, now);

    if (sourceVerId) {
      const sourceBlocks = db.prepare('SELECT * FROM flow_blocks WHERE version_id = ? AND organization_id = ?').all(sourceVerId, orgId);
      const sourceConns = db.prepare('SELECT * FROM flow_connections WHERE version_id = ? AND organization_id = ?').all(sourceVerId, orgId);

      const insertBlock = db.prepare(`
        INSERT INTO flow_blocks (id, version_id, organization_id, block_id, type, name, description, config_json, position_x, position_y, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      sourceBlocks.forEach((b) => {
        insertBlock.run(genId('blk'), newVerId, orgId, b.block_id, b.type, b.name, b.description, b.config_json, b.position_x, b.position_y, now, now);
      });

      const insertConn = db.prepare(`
        INSERT INTO flow_connections (id, version_id, organization_id, source_block_id, source_output, target_block_id, target_input, label, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      sourceConns.forEach((c) => {
        insertConn.run(genId('conn'), newVerId, orgId, c.source_block_id, c.source_output, c.target_block_id, c.target_input, c.label, now);
      });
    }

    db.exec('COMMIT');

    logAudit(req, 'CREATE', 'FLOW_VERSION', newVerId, `Created draft version ${nextVerNum} for flow ${flow.name}`);

    res.status(201).json({
      success: true,
      message: `Draft version ${nextVerNum} created successfully`,
      version_id: newVerId,
      version_number: nextVerNum
    });
  } catch (e) {
    db.exec('ROLLBACK');
    res.status(500).json({ success: false, error: 'Failed to create version: ' + e.message });
  }
});

// 10. Simulate step in interactive customer preview
router.post('/simulate-step', async (req, res) => {
  const { block, inputKey, inputText, variables = {}, customer = {}, order = {}, connections = [], allBlocks = [] } = req.body;

  if (!block) {
    return res.status(400).json({ success: false, error: 'Current block definition is required' });
  }

  try {
    const result = await FlowEngine.processStep({
      block, inputKey, inputText, variables, customer, order, connections, allBlocks
    });

    res.json(result);
  } catch (e) {
    res.status(500).json({ success: false, error: 'Simulation failed: ' + e.message });
  }
});

// 11. Import flow from document text with NVIDIA NIM AI extraction
router.post('/import-document', async (req, res) => {
  const orgId = req.organizationId;
  const { document_text, file_name = 'Flow_Document.txt' } = req.body;

  if (!document_text || !document_text.trim()) {
    return res.status(400).json({ success: false, error: 'Document text is required for AI flow extraction' });
  }

  try {
    let generatedFlow = null;

    if (NVIDIA_API_KEY) {
      const prompt = `You are an enterprise WhatsApp Conversation Flow Architect.
Analyze the following specification/document and extract a structured conversation flow with nodes and connections.
Return ONLY valid JSON matching this schema:
{
  "flow_name": "Extracted Flow Name",
  "description": "Short description",
  "blocks": [
    {
      "block_id": "unique_string_id",
      "type": "choice|message|input|condition|end",
      "name": "Block Display Name",
      "description": "Block intent",
      "config": {
        "text": "The exact message shown to the customer",
        "options": [
          { "key": "opt_key", "text": "Button Label", "action": "flow_step" }
        ]
      },
      "position_x": 100,
      "position_y": 100
    }
  ],
  "connections": [
    {
      "source_block_id": "source_id",
      "source_output": "opt_key",
      "target_block_id": "target_id",
      "label": "Button Label"
    }
  ]
}

DOCUMENT CONTENT:
"""
${document_text.slice(0, 4000)}
"""`;

      const response = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${NVIDIA_API_KEY}`
        },
        body: JSON.stringify({
          model: NVIDIA_MODEL,
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.1,
          max_tokens: 2048
        })
      });

      if (response.ok) {
        const json = await response.json();
        const rawContent = json.choices?.[0]?.message?.content || '{}';
        const match = rawContent.match(/\{[\s\S]*\}/);
        if (match) {
          try {
            generatedFlow = JSON.parse(match[0]);
          } catch(err) {
            console.error('LLM JSON parse error:', err.message);
          }
        }
      }
    }

    // Fallback if AI service is offline or not configured
    if (!generatedFlow || !generatedFlow.blocks) {
      generatedFlow = {
        flow_name: 'Imported Document Flow',
        description: 'Auto-extracted from ' + file_name,
        blocks: [
          {
            block_id: 'welcome',
            type: 'choice',
            name: 'Welcome Greeting',
            config: {
              text: 'Hello! Welcome to our automated service. How can we help you?',
              options: [
                { key: 'opt_yes', text: 'Yes, Proceed', action: 'flow_step' },
                { key: 'opt_no', text: 'No, Exit', action: 'flow_step' }
              ]
            },
            position_x: 100,
            position_y: 100
          },
          {
            block_id: 'main_menu',
            type: 'choice',
            name: 'Main Menu',
            config: {
              text: 'Please select an option below:',
              options: [
                { key: 'opt_track', text: 'Track Order', action: 'flow_step' },
                { key: 'opt_support', text: 'Customer Support', action: 'flow_step' }
              ]
            },
            position_x: 380,
            position_y: 60
          },
          {
            block_id: 'exit_block',
            type: 'end',
            name: 'Exit Conversation',
            config: { text: 'Thank you for reaching out. Have a wonderful day!' },
            position_x: 380,
            position_y: 260
          }
        ],
        connections: [
          { source_block_id: 'welcome', source_output: 'opt_yes', target_block_id: 'main_menu', label: 'Yes, Proceed' },
          { source_block_id: 'welcome', source_output: 'opt_no', target_block_id: 'exit_block', label: 'No, Exit' }
        ]
      };
    }

    const importId = genId('imp');
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO flow_imports (id, organization_id, file_name, file_type, raw_text, generated_flow_json, confidence_score, status, created_at)
      VALUES (?, ?, ?, 'TXT', ?, ?, 'High', 'Draft', ?)
    `).run(importId, orgId, file_name, document_text, JSON.stringify(generatedFlow), now);

    res.json({
      success: true,
      import_id: importId,
      extracted_flow: generatedFlow
    });
  } catch (e) {
    res.status(500).json({ success: false, error: 'Document parsing failed: ' + e.message });
  }
});

// 12. Flow Analytics
router.get('/:id/analytics', (req, res) => {
  const orgId = req.organizationId;
  const flow = db.prepare('SELECT * FROM flows WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!flow) return res.status(404).json({ success: false, error: 'Flow not found' });

  const totalRuns = db.prepare('SELECT COUNT(*) as c FROM flow_runs WHERE flow_id = ? AND organization_id = ?').get(flow.id, orgId);
  const activeRuns = db.prepare("SELECT COUNT(*) as c FROM flow_runs WHERE flow_id = ? AND status = 'active' AND organization_id = ?").get(flow.id, orgId);
  const completedRuns = db.prepare("SELECT COUNT(*) as c FROM flow_runs WHERE flow_id = ? AND status = 'completed' AND organization_id = ?").get(flow.id, orgId);
  const handoffs = db.prepare('SELECT COUNT(*) as c FROM flow_runs WHERE flow_id = ? AND human_takeover = 1 AND organization_id = ?').get(flow.id, orgId);

  const blockEvents = db.prepare(`
    SELECT block_id, event_type, COUNT(*) as count 
    FROM flow_block_events 
    WHERE flow_id = ? AND organization_id = ? 
    GROUP BY block_id, event_type
  `).all(flow.id, orgId);

  const choiceSelections = db.prepare(`
    SELECT block_id, choice_key, COUNT(*) as selections 
    FROM flow_block_events 
    WHERE flow_id = ? AND event_type = 'choice_selected' AND organization_id = ? 
    GROUP BY block_id, choice_key
  `).all(flow.id, orgId);

  res.json({
    success: true,
    data: {
      total_runs: totalRuns ? totalRuns.c : 0,
      active_runs: activeRuns ? activeRuns.c : 0,
      completed_runs: completedRuns ? completedRuns.c : 0,
      handoff_count: handoffs ? handoffs.c : 0,
      block_events: blockEvents,
      choice_selections: choiceSelections
    }
  });
});

// 12b. Update Flow Details / Status
router.put('/:id', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const { name, description, is_active, status } = req.body;

  const flow = isSuper
    ? db.prepare('SELECT * FROM flows WHERE id = ?').get(req.params.id)
    : db.prepare('SELECT * FROM flows WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!flow) return res.status(404).json({ success: false, error: 'Flow not found' });

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE flows SET
      name = COALESCE(?, name),
      description = COALESCE(?, description),
      is_active = COALESCE(?, is_active),
      status = COALESCE(?, status),
      updated_at = ?
    WHERE id = ?
  `).run(name || null, description !== undefined ? description : null, is_active !== undefined ? (is_active ? 1 : 0) : null, status || null, now, flow.id);

  logAudit(req, 'UPDATE', 'FLOW', flow.id, `Updated flow details for "${name || flow.name}"`);
  res.json({ success: true, message: 'Flow updated successfully' });
});

// 13. AI Flow Generator (LLM graph generator with canvas coordinate layout)
router.post('/ai-generate', async (req, res) => {
  const orgId = req.organizationId;
  const { prompt, category = 'General', complexity = 'standard' } = req.body;
  const NVIDIA_API_KEY = process.env.NVIDIA_API_KEY || '';
  const NVIDIA_MODEL = process.env.NVIDIA_MODEL || 'meta/llama-3.1-8b-instruct';

  if (!prompt || !prompt.trim()) {
    return res.status(400).json({ success: false, error: 'A descriptive prompt is required for AI flow generation.' });
  }

  const cleanPrompt = prompt.trim();
  let generatedData = null;

  // Try NVIDIA LLaMA LLM generation
  if (NVIDIA_API_KEY) {
    try {
      const systemPrompt = `You are an enterprise conversation flow designer for TWENO CRM.
Generate a valid JSON WhatsApp conversational workflow based on user requirements.
STRICT RULES:
1. Do NOT include ANY emojis in any text, name, description, button label, or message.
2. Return ONLY a pure raw JSON object without markdown fences, comments, or extra text.
3. Schema:
{
  "name": "Flow Title",
  "description": "Brief description of the workflow",
  "blocks": [
    {
      "block_id": "start",
      "type": "reply_buttons",
      "name": "Welcome Greeting",
      "description": "Initial entry point",
      "config": {
        "text": "Hello! How can we assist you today?",
        "footer": "Support Services",
        "buttons": [
          { "id": "btn_opt1", "text": "Option 1", "action": "flow_step" },
          { "id": "btn_opt2", "text": "Option 2", "action": "flow_step" }
        ]
      }
    }
  ],
  "connections": [
    { "source_block_id": "start", "source_output": "btn_opt1", "target_block_id": "target_block_id" }
  ]
}
Allowed block types: reply_buttons, message, list, input, condition, lookup_order, add_tag, human_handoff, end.
Every reply_buttons block supports up to 3 buttons. Button ids must match source_output in connections.`;

      const response = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${NVIDIA_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: NVIDIA_MODEL,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: `Create a comprehensive ${complexity} conversational flow for: ${cleanPrompt}` }
          ],
          temperature: 0.2,
          max_tokens: 2048
        }),
        signal: AbortSignal.timeout(12000)
      });

      if (response.ok) {
        const jsonRes = await response.json();
        const rawContent = jsonRes.choices?.[0]?.message?.content || '';
        const cleanedJson = rawContent.replace(/```json\s*|```/g, '').trim();
        const parsed = JSON.parse(cleanedJson);
        if (parsed.name && Array.isArray(parsed.blocks) && parsed.blocks.length > 0) {
          generatedData = parsed;
        }
      }
    } catch (err) {
      console.warn('[AIFlowGenerator] NVIDIA generation fallback triggered:', err.message);
    }
  }

  // Deterministic Intelligent Fallback Generator if AI is offline or prompt needs standard structure
  if (!generatedData) {
    const isSupport = /support|help|issue|complaint|repair|warranty/i.test(cleanPrompt);
    const isOrder = /order|track|shipment|delivery|status|purchase/i.test(cleanPrompt);
    const isLead = /lead|sales|quote|pricing|real estate|demo|contact/i.test(cleanPrompt);

    if (isOrder) {
      generatedData = {
        name: 'Order Tracking and Inquiry Flow',
        description: 'Automated lookup for order status, tracking links, and live assistance',
        blocks: [
          {
            block_id: 'start',
            type: 'reply_buttons',
            name: 'Welcome and Order Menu',
            description: 'Greet customer and prompt for order intent',
            config: {
              text: 'Welcome to Order Support. Please select an option below to proceed.',
              footer: 'Order Desk',
              buttons: [
                { id: 'btn_track', text: 'Track Order', action: 'flow_step' },
                { id: 'btn_delivery', text: 'Delivery Estimate', action: 'flow_step' },
                { id: 'btn_agent', text: 'Talk to Agent', action: 'human_handoff' }
              ]
            }
          },
          {
            block_id: 'blk_ask_ord',
            type: 'input',
            name: 'Capture Order ID',
            description: 'Prompt user for order number',
            config: {
              text: 'Please enter your Order Number (e.g. ORD-1001) to look up your details.',
              save_to_variable: 'order_number'
            }
          },
          {
            block_id: 'blk_lookup',
            type: 'lookup_order',
            name: 'CRM Order Database Lookup',
            description: 'Query orders table by order number',
            config: {}
          },
          {
            block_id: 'blk_found',
            type: 'message',
            name: 'Order Details Display',
            description: 'Show tracking number and status',
            config: {
              text: 'Order Status: {{order_status}}\nTracking Number: {{tracking_number}}\nEstimated Delivery: 2-3 Business Days\n\nTracking Link: {{tracking_url}}'
            }
          },
          {
            block_id: 'blk_handoff',
            type: 'human_handoff',
            name: 'Support Representative Transfer',
            description: 'Route to human support queue with priority',
            config: {
              text: 'Your request has been routed to our order fulfillment team. A specialist will assist you shortly.'
            }
          }
        ],
        connections: [
          { source_block_id: 'start', source_output: 'btn_track', target_block_id: 'blk_ask_ord' },
          { source_block_id: 'start', source_output: 'btn_delivery', target_block_id: 'blk_ask_ord' },
          { source_block_id: 'start', source_output: 'btn_agent', target_block_id: 'blk_handoff' },
          { source_block_id: 'blk_ask_ord', source_output: 'default', target_block_id: 'blk_lookup' },
          { source_block_id: 'blk_lookup', source_output: 'found', target_block_id: 'blk_found' },
          { source_block_id: 'blk_lookup', source_output: 'not_found', target_block_id: 'blk_handoff' }
        ]
      };
    } else if (isLead) {
      generatedData = {
        name: 'Inbound Lead Qualification Flow',
        description: 'Collect prospect requirements, budget, and schedule consultation',
        blocks: [
          {
            block_id: 'start',
            type: 'reply_buttons',
            name: 'Welcome and Inquiry Type',
            description: 'Initial greeting and service selection',
            config: {
              text: 'Welcome to our consultation desk. Which service are you interested in exploring today?',
              footer: 'Business Solutions',
              buttons: [
                { id: 'btn_enterprise', text: 'Enterprise Plan', action: 'flow_step' },
                { id: 'btn_custom', text: 'Custom Solution', action: 'flow_step' },
                { id: 'btn_pricing', text: 'Request Quote', action: 'flow_step' }
              ]
            }
          },
          {
            block_id: 'blk_ask_budget',
            type: 'reply_buttons',
            name: 'Budget Band Qualification',
            description: 'Segment lead by budget',
            config: {
              text: 'What is your estimated monthly deployment volume?',
              footer: 'Volume Planning',
              buttons: [
                { id: 'btn_vol_small', text: 'Under 10k messages', action: 'flow_step' },
                { id: 'btn_vol_med', text: '10k to 50k messages', action: 'flow_step' },
                { id: 'btn_vol_large', text: '50k+ Enterprise', action: 'flow_step' }
              ]
            }
          },
          {
            block_id: 'blk_add_tag',
            type: 'add_tag',
            name: 'Tag Qualified Lead',
            description: 'Apply Hot Lead tag in CRM',
            config: { tag_name: 'Hot Lead' }
          },
          {
            block_id: 'blk_confirm',
            type: 'message',
            name: 'Consultation Confirmation',
            description: 'Provide confirmation and next steps',
            config: {
              text: 'Thank you for providing your requirements. Our sales engineering team has received your profile and will contact you via WhatsApp or Email within 2 business hours.'
            }
          }
        ],
        connections: [
          { source_block_id: 'start', source_output: 'btn_enterprise', target_block_id: 'blk_ask_budget' },
          { source_block_id: 'start', source_output: 'btn_custom', target_block_id: 'blk_ask_budget' },
          { source_block_id: 'start', source_output: 'btn_pricing', target_block_id: 'blk_ask_budget' },
          { source_block_id: 'blk_ask_budget', source_output: 'default', target_block_id: 'blk_add_tag' },
          { source_block_id: 'blk_add_tag', source_output: 'default', target_block_id: 'blk_confirm' }
        ]
      };
    } else {
      // General Customer Support Triage
      generatedData = {
        name: cleanPrompt.slice(0, 40) + ' Flow',
        description: `Automated conversational flow generated for: ${cleanPrompt}`,
        blocks: [
          {
            block_id: 'start',
            type: 'reply_buttons',
            name: 'Welcome and Service Menu',
            description: 'Primary customer choice point',
            config: {
              text: 'Welcome to customer assistance. How may our automated system serve you today?',
              footer: 'Support Portal',
              buttons: [
                { id: 'btn_kb', text: 'FAQ and Guides', action: 'flow_step' },
                { id: 'btn_status', text: 'Account Status', action: 'flow_step' },
                { id: 'btn_rep', text: 'Talk to Agent', action: 'human_handoff' }
              ]
            }
          },
          {
            block_id: 'blk_faq',
            type: 'message',
            name: 'Knowledge Base Portal',
            description: 'Deliver self-service information',
            config: {
              text: 'You can explore our full product specifications, API documentation, and billing guides at our documentation portal.\n\nType any specific question anytime for immediate answers.'
            }
          },
          {
            block_id: 'blk_agent_handoff',
            type: 'human_handoff',
            name: 'Customer Support Escalation',
            description: 'Transfer ticket to available agents',
            config: {
              text: 'Connecting you with a support representative. Please hold while we transfer your session.'
            }
          }
        ],
        connections: [
          { source_block_id: 'start', source_output: 'btn_kb', target_block_id: 'blk_faq' },
          { source_block_id: 'start', source_output: 'btn_status', target_block_id: 'blk_faq' },
          { source_block_id: 'start', source_output: 'btn_rep', target_block_id: 'blk_agent_handoff' }
        ]
      };
    }
  }

  // Compute 2D grid coordinates for clean visual layout
  const startX = 140;
  const startY = 120;
  const colSpacing = 340;
  const rowSpacing = 220;

  generatedData.blocks.forEach((block, idx) => {
    if (!block.position_x || !block.position_y) {
      if (block.block_id === 'start' || idx === 0) {
        block.position_x = startX;
        block.position_y = startY;
      } else {
        const col = Math.floor((idx + 1) / 2);
        const row = (idx % 2 === 0) ? 0 : 1;
        block.position_x = startX + (col * colSpacing);
        block.position_y = startY + (row * rowSpacing);
      }
    }
    // Clean any emojis from names and texts
    block.name = (block.name || '').replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '').trim();
    if (block.config?.text) {
      block.config.text = block.config.text.replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '').trim();
    }
  });

  res.json({
    success: true,
    data: generatedData,
    message: 'AI flow graph generated successfully'
  });
});

// 14. Toggle Default Inbound Flow for Organization
router.put('/:id/default', (req, res) => {
  const orgId = req.organizationId;
  const flow = db.prepare('SELECT id, name, is_default_inbound FROM flows WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!flow) return res.status(404).json({ success: false, error: 'Flow not found' });

  const newStatus = flow.is_default_inbound ? 0 : 1;
  const now = new Date().toISOString();

  // If making default, reset other flows in this org
  if (newStatus === 1) {
    db.prepare('UPDATE flows SET is_default_inbound = 0, updated_at = ? WHERE organization_id = ?').run(now, orgId);
  }

  db.prepare('UPDATE flows SET is_default_inbound = ?, updated_at = ? WHERE id = ?').run(newStatus, now, flow.id);
  logAudit(req, 'UPDATE', 'FLOW', flow.id, `Set default inbound flow status to ${newStatus} for "${flow.name}"`);

  res.json({
    success: true,
    is_default_inbound: newStatus,
    message: newStatus ? `"${flow.name}" is now the Default Inbound Flow` : `Default Inbound Flow disabled for "${flow.name}"`
  });
});

// 15. Delete flow
router.delete('/:id', (req, res) => {
  const orgId = req.organizationId;
  const flow = db.prepare('SELECT id, name FROM flows WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!flow) return res.status(404).json({ success: false, error: 'Flow not found' });

  db.prepare('DELETE FROM flows WHERE id = ? AND organization_id = ?').run(flow.id, orgId);
  logAudit(req, 'DELETE', 'FLOW', flow.id, `Deleted conversation flow "${flow.name}"`);

  res.json({ success: true, message: 'Flow deleted successfully' });
});

// ==========================================
// 16. FLOW TEMPLATES & IMPORT / EXPORT ENGINE
// ==========================================

// 16a. List All Enterprise Flow Templates from Templates/Flows
router.get('/templates/list', (req, res) => {
  try {
    if (!fs.existsSync(TEMPLATES_DIR)) {
      fs.mkdirSync(TEMPLATES_DIR, { recursive: true });
    }

    const files = fs.readdirSync(TEMPLATES_DIR).filter(f => f.endsWith('.json'));
    const templates = [];

    for (const file of files) {
      try {
        const filePath = path.join(TEMPLATES_DIR, file);
        const content = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(content);
        templates.push({
          id: file.replace('.json', ''),
          filename: file,
          name: parsed.name || file.replace('.json', '').replace(/-/g, ' '),
          description: parsed.description || 'Enterprise Conversation Flow Template',
          category: parsed.category || 'General',
          trigger_keywords: parsed.trigger_keywords || [],
          block_count: (parsed.blocks || []).length,
          connection_count: (parsed.connections || []).length,
          preview_data: parsed
        });
      } catch(e) {}
    }

    res.json({ success: true, data: templates });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 16b. Instantiate Flow from Template
router.post('/templates/instantiate', (req, res) => {
  const orgId = req.organizationId;
  const { template_id, custom_name } = req.body;

  if (!template_id) {
    return res.status(400).json({ success: false, error: 'template_id is required' });
  }

  const filename = template_id.endsWith('.json') ? template_id : `${template_id}.json`;
  const filePath = path.join(TEMPLATES_DIR, filename);

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ success: false, error: `Template "${template_id}" not found in Templates/Flows` });
  }

  try {
    const rawContent = fs.readFileSync(filePath, 'utf8');
    const templateData = JSON.parse(rawContent);

    const flowId = genId('flow');
    const versionId = genId('ver');
    const now = new Date().toISOString();
    const flowName = (custom_name || templateData.name || 'Imported Template Flow').trim();

    db.exec('BEGIN TRANSACTION');

    // 1. Create Flow
    db.prepare(`
      INSERT INTO flows (id, organization_id, name, description, status, current_version_id, is_active, is_default_inbound, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'Draft', ?, 1, 0, ?, ?)
    `).run(flowId, orgId, flowName, templateData.description || '', versionId, now, now);

    // 2. Create Published Version 1
    const viewportJson = JSON.stringify(templateData.viewport || { x: 0, y: 0, zoom: 1 });
    db.prepare(`
      INSERT INTO flow_versions (id, flow_id, organization_id, version_number, status, viewport_json, created_at, published_at)
      VALUES (?, ?, ?, 1, 'Published', ?, ?, ?)
    `).run(versionId, flowId, orgId, viewportJson, now, now);

    // Update current_version_id on flow
    db.prepare("UPDATE flows SET current_version_id = ?, status = 'Published' WHERE id = ?").run(versionId, flowId);

    // 3. Insert Blocks
    const insertBlock = db.prepare(`
      INSERT INTO flow_blocks (id, version_id, organization_id, block_id, type, name, description, config_json, position_x, position_y, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    (templateData.blocks || []).forEach((b, idx) => {
      const bId = genId('blk');
      const cfg = typeof b.config === 'object' ? JSON.stringify(b.config) : (b.config_json || '{}');
      insertBlock.run(
        bId, versionId, orgId, b.block_id || ('b_' + idx),
        b.type || 'message', b.name || `Step ${idx + 1}`,
        b.description || '', cfg,
        b.position_x || (100 + (idx * 220)), b.position_y || 120,
        now, now
      );
    });

    // 4. Insert Connections
    const insertConn = db.prepare(`
      INSERT INTO flow_connections (id, version_id, organization_id, source_block_id, source_output, target_block_id, target_input, label, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    (templateData.connections || []).forEach(c => {
      const cId = genId('conn');
      insertConn.run(
        cId, versionId, orgId,
        c.source_block_id, c.source_output || 'default',
        c.target_block_id, c.target_input || 'main',
        c.label || null, now
      );
    });

    // 5. Insert Variables
    const insertVar = db.prepare(`
      INSERT INTO flow_variables (id, flow_id, organization_id, name, type, default_value, description, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    (templateData.variables || []).forEach(v => {
      insertVar.run(
        genId('var'), flowId, orgId,
        v.name, v.type || 'string',
        v.default_value || '', v.description || '',
        now
      );
    });

    db.exec('COMMIT');

    logAudit(req, 'CREATE', 'FLOW', flowId, `Instantiated flow "${flowName}" from template "${template_id}"`);

    res.status(201).json({
      success: true,
      message: `Flow "${flowName}" created and published from template!`,
      flow_id: flowId,
      version_id: versionId,
      data: { id: flowId, flow_id: flowId, version_id: versionId }
    });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ success: false, error: `Failed to instantiate template: ${err.message}` });
  }
});

// 16c. Export Flow as JSON File
router.get('/:id/export', (req, res) => {
  const orgId = req.organizationId;
  const flow = db.prepare('SELECT * FROM flows WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!flow) return res.status(404).json({ success: false, error: 'Flow not found' });

  // Get active or latest version
  let version = null;
  if (flow.current_version_id) {
    version = db.prepare('SELECT * FROM flow_versions WHERE id = ? AND organization_id = ?').get(flow.current_version_id, orgId);
  }
  if (!version) {
    version = db.prepare('SELECT * FROM flow_versions WHERE flow_id = ? AND organization_id = ? ORDER BY version_number DESC LIMIT 1').get(flow.id, orgId);
  }

  if (!version) {
    return res.status(400).json({ success: false, error: 'Flow has no versions to export' });
  }

  const rawBlocks = db.prepare('SELECT * FROM flow_blocks WHERE version_id = ? AND organization_id = ?').all(version.id, orgId);
  const connections = db.prepare('SELECT source_block_id, source_output, target_block_id, target_input, label FROM flow_connections WHERE version_id = ? AND organization_id = ?').all(version.id, orgId);
  const variables = db.prepare('SELECT name, type, default_value, description FROM flow_variables WHERE flow_id = ? AND organization_id = ?').all(flow.id, orgId);

  const blocks = rawBlocks.map(b => {
    let cfg = {};
    try { cfg = typeof b.config_json === 'string' ? JSON.parse(b.config_json) : (b.config_json || {}); } catch(e) {}
    return {
      block_id: b.block_id,
      type: b.type,
      name: b.name,
      description: b.description || '',
      position_x: b.position_x,
      position_y: b.position_y,
      config: cfg
    };
  });

  let viewport = { x: 0, y: 0, zoom: 1 };
  try {
    viewport = typeof version.viewport_json === 'string' ? JSON.parse(version.viewport_json) : (version.viewport_json || viewport);
  } catch(e) {}

  const exportPayload = {
    schema_version: '1.0',
    tweno_flow_version: '2.0',
    exported_at: new Date().toISOString(),
    flow: {
      name: flow.name,
      description: flow.description || '',
      is_default_inbound: flow.is_default_inbound || 0
    },
    viewport,
    variables,
    blocks,
    connections
  };

  const safeFilename = flow.name.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase();
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}-flow.json"`);
  res.send(JSON.stringify(exportPayload, null, 2));
});

// 16d. Import Flow from JSON Payload / File
router.post('/import', (req, res) => {
  const orgId = req.organizationId;
  const { flow_data, target_flow_id, custom_name } = req.body;

  if (!flow_data) {
    return res.status(400).json({ success: false, error: 'flow_data is required for import' });
  }

  let parsed = flow_data;
  if (typeof flow_data === 'string') {
    try {
      parsed = JSON.parse(flow_data);
    } catch(e) {
      return res.status(400).json({ success: false, error: 'Invalid JSON format in flow_data' });
    }
  }

  const flowMeta = parsed.flow || parsed;
  const blocks = parsed.blocks || [];
  const connections = parsed.connections || [];
  const variables = parsed.variables || [];
  const viewport = parsed.viewport || { x: 0, y: 0, zoom: 1 };

  if (blocks.length === 0) {
    return res.status(400).json({ success: false, error: 'Imported flow must contain at least 1 block' });
  }

  const now = new Date().toISOString();
  db.exec('BEGIN TRANSACTION');

  try {
    let flowId = target_flow_id;
    let flowName = (custom_name || flowMeta.name || 'Imported Flow').trim();

    if (flowId) {
      // Import as new Version in existing flow
      const existingFlow = db.prepare('SELECT * FROM flows WHERE id = ? AND organization_id = ?').get(flowId, orgId);
      if (!existingFlow) {
        db.exec('ROLLBACK');
        return res.status(404).json({ success: false, error: 'Target flow not found' });
      }
      flowName = existingFlow.name;
    } else {
      // Create Brand New Flow
      flowId = genId('flow');
      db.prepare(`
        INSERT INTO flows (id, organization_id, name, description, status, current_version_id, is_active, is_default_inbound, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'Draft', NULL, 1, 0, ?, ?)
      `).run(flowId, orgId, flowName, flowMeta.description || '', now, now);
    }

    // Determine new version number
    const maxVerRow = db.prepare('SELECT MAX(version_number) as max_v FROM flow_versions WHERE flow_id = ? AND organization_id = ?').get(flowId, orgId);
    const nextVerNum = (maxVerRow?.max_v || 0) + 1;
    const versionId = genId('ver');

    // Create Published Version
    db.prepare(`
      INSERT INTO flow_versions (id, flow_id, organization_id, version_number, status, viewport_json, created_at, published_at)
      VALUES (?, ?, ?, ?, 'Published', ?, ?, ?)
    `).run(versionId, flowId, orgId, nextVerNum, JSON.stringify(viewport), now, now);

    // Update flow current version
    db.prepare("UPDATE flows SET current_version_id = ?, status = 'Published', updated_at = ? WHERE id = ?").run(versionId, now, flowId);

    // Insert Blocks
    const insertBlock = db.prepare(`
      INSERT INTO flow_blocks (id, version_id, organization_id, block_id, type, name, description, config_json, position_x, position_y, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    blocks.forEach((b, idx) => {
      const bId = genId('blk');
      const cfg = typeof b.config === 'object' ? JSON.stringify(b.config) : (b.config_json || '{}');
      insertBlock.run(
        bId, versionId, orgId, b.block_id || ('b_' + idx),
        b.type || 'message', b.name || `Step ${idx + 1}`,
        b.description || '', cfg,
        b.position_x || (100 + (idx * 220)), b.position_y || 120,
        now, now
      );
    });

    // Insert Connections
    const insertConn = db.prepare(`
      INSERT INTO flow_connections (id, version_id, organization_id, source_block_id, source_output, target_block_id, target_input, label, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    connections.forEach(c => {
      const cId = genId('conn');
      insertConn.run(
        cId, versionId, orgId,
        c.source_block_id, c.source_output || 'default',
        c.target_block_id, c.target_input || 'main',
        c.label || null, now
      );
    });

    // Insert Variables
    const insertVar = db.prepare(`
      INSERT INTO flow_variables (id, flow_id, organization_id, name, type, default_value, description, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    variables.forEach(v => {
      insertVar.run(
        genId('var'), flowId, orgId,
        v.name, v.type || 'string',
        v.default_value || '', v.description || '',
        now
      );
    });

    db.exec('COMMIT');

    logAudit(req, 'IMPORT', 'FLOW', flowId, `Imported flow "${flowName}" (v${nextVerNum}) with ${blocks.length} blocks`);

    res.status(201).json({
      success: true,
      message: `Flow "${flowName}" (v${nextVerNum}) imported successfully!`,
      flow_id: flowId,
      version_id: versionId,
      data: { id: flowId, flow_id: flowId, version_id: versionId }
    });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ success: false, error: `Import failed: ${err.message}` });
  }
});

module.exports = router;

