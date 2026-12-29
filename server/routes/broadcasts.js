// TWENO — PUBLIC BROADCASTS API
// LAUNCH & SCHEDULE OMNICHANNEL BROADCAST CAMPAIGNS FOR CLIENT ORGANIZATIONS

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { logAudit, requirePermission } = require('../middleware/auth');
const CampaignWorker = require('../services/campaignWorker');
const { sendSafeError } = require('../utils/logger');

// 1. List Broadcasts
router.get('/', requirePermission('campaigns.read'), (req, res) => {
  const orgId = req.organizationId;
  const broadcasts = db.prepare('SELECT * FROM campaigns WHERE organization_id = ? ORDER BY created_at DESC').all(orgId);
  res.json({ success: true, data: broadcasts });
});

// 2. Create and Trigger / Schedule Broadcast
router.post('/', requirePermission('campaigns.send'), async (req, res) => {
  const orgId = req.organizationId;
  const org = req.organization;
  const {
    name,
    channel = 'whatsapp',
    message_body,
    message,
    text,
    audience_filter = 'All Eligible Customers',
    media_url,
    interactive_buttons,
    scheduled_at,
    is_immediate = true
  } = req.body;

  const finalBody = message_body || message || text;
  if (!name || !finalBody) {
    return res.status(400).json({ success: false, error: 'Broadcast name and message body are required' });
  }

  // Check channel enablement
  const flagName = `${channel.toLowerCase()}_enabled`;
  if (org[flagName] === 0) {
    return res.status(403).json({
      success: false,
      error: `Channel '${channel.toUpperCase()}' is disabled for organization '${org.name}'.`,
      code: 'CHANNEL_DISABLED'
    });
  }

  const id = 'camp-' + Date.now();
  const now = new Date().toISOString();
  // Immediate broadcasts begin as Draft and are atomically claimed by the
  // worker. Creating them as Running bypassed the duplicate-send guard.
  const status = (!is_immediate && scheduled_at && new Date(scheduled_at) > new Date()) ? 'Scheduled' : 'Draft';

  try {
    db.prepare(`
      INSERT INTO campaigns (
        id, organization_id, name, channel, status, audience_filter, audience_count, suppressed_count,
        message_body, media_url, interactive_buttons, scheduled_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?)
    `).run(
      id, orgId, name.trim(), channel, status,
      audience_filter,
      finalBody.trim(),
      media_url || null,
      interactive_buttons ? (typeof interactive_buttons === 'object' ? JSON.stringify(interactive_buttons) : interactive_buttons) : null,
      scheduled_at || null,
      now, now
    );

    const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ? AND organization_id = ?').get(id, orgId);

    if (status === 'Draft' && campaign) {
      CampaignWorker.executeCampaign(campaign).catch(err => {
        console.error('[BroadcastAPI] Execution error:', err.message);
      });
    }

    logAudit(req, 'BROADCAST_API', 'CAMPAIGN', id, `API created broadcast '${name}' (${channel})`);

    res.status(201).json({
      success: true,
      message: status === 'Draft' ? 'Broadcast launched into execution queue' : `Broadcast scheduled for ${scheduled_at}`,
      id,
      status,
      channel,
      name
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to create broadcast', 500);
  }
});

module.exports = router;
