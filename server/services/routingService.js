// TWENO — SMART TEAM INBOX & ROUTING ENGINE
// ROUND-ROBIN LOAD BALANCING, STICKY AGENT AFFINITY & DEPARTMENT QUEUE ASSIGNMENT

const db = require('../database/db');

class RoutingService {
  /**
   * Automatically routes an incoming conversation using Keyword Rules, Sticky Agent, or Round-Robin
   */
  static autoAssignConversation({ convId, customerId, orgId, messageText = '', channel = 'whatsapp' }) {
    if (!convId || !orgId) return null;

    const conv = db.prepare('SELECT * FROM conversations WHERE id = ? AND organization_id = ?').get(convId, orgId);
    if (!conv) return null;

    // If already assigned, keep existing
    if (conv.assigned_to_user_id) {
      return conv.assigned_to_user_id;
    }

    const nowIso = new Date().toISOString();
    const cleanText = String(messageText || '').trim().toLowerCase();

    // 1. Check Active Automation Keyword Routing Rules
    if (cleanText) {
      try {
        const automations = db.prepare(`
          SELECT actions FROM automations 
          WHERE organization_id = ? AND status = 'active'
        `).all(orgId);

        for (const auto of automations) {
          let actions = [];
          try {
            actions = typeof auto.actions === 'string' ? JSON.parse(auto.actions) : (auto.actions || []);
          } catch(e) {}

          if (Array.isArray(actions)) {
            for (const act of actions) {
              if (act.type === 'keyword_route' && Array.isArray(act.keywords) && act.agent_id) {
                const matches = act.keywords.some(kw => kw && cleanText.includes(String(kw).toLowerCase().trim()));
                if (matches) {
                  const targetUser = db.prepare("SELECT id, name FROM users WHERE id = ? AND organization_id = ? AND status = 'active'").get(act.agent_id, orgId);
                  if (targetUser) {
                    db.prepare(`
                      UPDATE conversations 
                      SET assigned_to_user_id = ?, routing_status = 'keyword_assigned', updated_at = ?
                      WHERE id = ?
                    `).run(targetUser.id, nowIso, convId);
                    console.log(`[RoutingService] Conversation ${convId} keyword-assigned to agent ${targetUser.name} (${targetUser.id})`);
                    return targetUser.id;
                  }
                }
              }
            }
          }
        }
      } catch (err) {
        console.warn('[RoutingService] Keyword rule check note:', err.message);
      }
    }

    // 2. Check Sticky Agent Routing: Find previous handler for this customer
    if (customerId) {
      const prevConv = db.prepare(`
        SELECT assigned_to_user_id 
        FROM conversations 
        WHERE customer_id = ? AND organization_id = ? AND assigned_to_user_id IS NOT NULL AND id != ?
        ORDER BY updated_at DESC LIMIT 1
      `).get(customerId, orgId, convId);

      if (prevConv && prevConv.assigned_to_user_id) {
        // Verify user still active
        const user = db.prepare("SELECT id, name FROM users WHERE id = ? AND organization_id = ? AND status = 'active'").get(prevConv.assigned_to_user_id, orgId);
        if (user) {
          db.prepare(`
            UPDATE conversations 
            SET assigned_to_user_id = ?, routing_status = 'sticky_assigned', updated_at = ?
            WHERE id = ?
          `).run(user.id, nowIso, convId);
          console.log(`[RoutingService] Conversation ${convId} sticky-assigned to agent ${user.name} (${user.id})`);
          return user.id;
        }
      }
    }

    // 3. Round-Robin Routing across active Support Agents and Admins
    const activeAgents = db.prepare(`
      SELECT u.id, u.name, COUNT(c.id) as open_tickets
      FROM users u
      LEFT JOIN conversations c ON u.id = c.assigned_to_user_id AND c.status = 'open' AND c.organization_id = u.organization_id
      WHERE u.organization_id = ? AND u.status = 'active' 
        AND lower(u.role) IN ('support agent', 'admin', 'super admin', 'staff', 'agent')
      GROUP BY u.id
      ORDER BY open_tickets ASC, u.name ASC
    `).all(orgId);

    if (activeAgents.length > 0) {
      const selectedAgent = activeAgents[0]; // Least loaded agent
      db.prepare(`
        UPDATE conversations 
        SET assigned_to_user_id = ?, routing_status = 'round_robin_assigned', updated_at = ?
        WHERE id = ?
      `).run(selectedAgent.id, nowIso, convId);
      console.log(`[RoutingService] Conversation ${convId} round-robin assigned to agent ${selectedAgent.name} (${selectedAgent.id})`);
      return selectedAgent.id;
    }

    return null;
  }

  /**
   * Assigns conversation to a specific Department Team
   */
  static assignToTeam({ convId, teamId, orgId }) {
    if (!convId || !teamId || !orgId) return false;
    const nowIso = new Date().toISOString();

    const team = db.prepare('SELECT id, name FROM teams WHERE id = ? AND organization_id = ?').get(teamId, orgId);
    if (!team) throw new Error('Team not found');

    db.prepare(`
      UPDATE conversations 
      SET assigned_team_id = ?, routing_status = 'team_assigned', updated_at = ?
      WHERE id = ? AND organization_id = ?
    `).run(team.id, nowIso, convId, orgId);

    return true;
  }
}

module.exports = RoutingService;
