// TWENO — DEPARTMENT TEAMS & QUEUES CONTROLLER
// ORGANIZE AGENTS INTO SPECIALIZED ROUTING TEAMS (SUPPORT, SALES, BILLING)

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { logAudit, requireRole } = require('../middleware/auth');
const { genId } = require('../utils/id');
const { sendSafeError } = require('../utils/logger');

// 1. List Teams with Members
router.get('/', (req, res) => {
  const orgId = req.organizationId;
  const teams = db.prepare('SELECT * FROM teams WHERE organization_id = ? ORDER BY name ASC').all(orgId);

  const enriched = teams.map(t => {
    const members = db.prepare(`
      SELECT u.id, u.name, u.email, u.role 
      FROM team_members tm
      JOIN users u ON tm.user_id = u.id
      WHERE tm.team_id = ? AND tm.organization_id = ?
    `).all(t.id, orgId);

    const activeTickets = db.prepare('SELECT COUNT(*) as c FROM conversations WHERE assigned_team_id = ? AND status = ?').get(t.id, 'open')?.c || 0;

    return {
      ...t,
      members,
      member_count: members.length,
      active_tickets: activeTickets
    };
  });

  res.json({ success: true, data: enriched });
});

// 2. Create Team
router.post('/', requireRole(['Super Admin', 'Admin']), (req, res) => {
  const orgId = req.organizationId;
  const { name, description, member_ids = [] } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ success: false, error: 'Team name is required' });
  }

  const teamId = genId('team');
  const nowIso = new Date().toISOString();

  try {
    db.prepare('INSERT INTO teams (id, organization_id, name, description, created_at) VALUES (?, ?, ?, ?, ?)').run(
      teamId, orgId, name.trim(), description || null, nowIso
    );

    if (Array.isArray(member_ids) && member_ids.length > 0) {
      const memberInsert = db.prepare('INSERT OR IGNORE INTO team_members (team_id, user_id, organization_id) VALUES (?, ?, ?)');
      member_ids.forEach(uid => {
        memberInsert.run(teamId, uid, orgId);
      });
    }

    logAudit(req, 'CREATE', 'TEAM', teamId, `Created department team '${name}' with ${member_ids.length} members`);
    res.status(201).json({ success: true, message: 'Team created successfully', id: teamId });
  } catch (err) {
    sendSafeError(res, err, 'Failed to create team', 500);
  }
});

// 3. Add / Remove Team Members
router.post('/:id/members', requireRole(['Super Admin', 'Admin']), (req, res) => {
  const orgId = req.organizationId;
  const { user_id, action = 'add' } = req.body;

  const team = db.prepare('SELECT id, name FROM teams WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!team) return res.status(404).json({ success: false, error: 'Team not found' });

  if (action === 'add') {
    db.prepare('INSERT OR IGNORE INTO team_members (team_id, user_id, organization_id) VALUES (?, ?, ?)').run(team.id, user_id, orgId);
  } else if (action === 'remove') {
    db.prepare('DELETE FROM team_members WHERE team_id = ? AND user_id = ? AND organization_id = ?').run(team.id, user_id, orgId);
  }

  res.json({ success: true, message: `Team members updated` });
});

// 4. Delete Team
router.delete('/:id', requireRole(['Super Admin', 'Admin']), (req, res) => {
  const orgId = req.organizationId;
  const team = db.prepare('SELECT id, name FROM teams WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!team) return res.status(404).json({ success: false, error: 'Team not found' });

  db.prepare('DELETE FROM teams WHERE id = ? AND organization_id = ?').run(team.id, orgId);
  logAudit(req, 'DELETE', 'TEAM', team.id, `Deleted team '${team.name}'`);

  res.json({ success: true, message: 'Team deleted successfully' });
});

module.exports = router;
