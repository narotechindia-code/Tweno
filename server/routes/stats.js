const express = require('express');
const router = express.Router();
const db = require('../database/db');

router.get('/overview', (req, res) => {
  const orgId = req.organizationId;

  const totalCust = db.prepare('SELECT COUNT(*) as c FROM customers WHERE organization_id = ? AND is_archived = 0').get(orgId);
  const totalOrders = db.prepare('SELECT COUNT(*) as c, COALESCE(SUM(total_amount), 0) as rev FROM orders WHERE organization_id = ?').get(orgId);
  
  const waMsgs = db.prepare("SELECT COUNT(*) as c FROM messages WHERE organization_id = ? AND channel LIKE 'whatsapp%'").get(orgId);
  const waJobs = db.prepare("SELECT COUNT(*) as c FROM campaign_jobs j LEFT JOIN messages m ON m.id = j.message_id WHERE j.organization_id = ? AND j.channel LIKE 'whatsapp%' AND m.id IS NULL").get(orgId);
  const emailMsgs = db.prepare("SELECT COUNT(*) as c FROM messages WHERE organization_id = ? AND channel = 'email'").get(orgId);
  const emailJobs = db.prepare("SELECT COUNT(*) as c FROM campaign_jobs j LEFT JOIN messages m ON m.id = j.message_id WHERE j.organization_id = ? AND j.channel = 'email' AND m.id IS NULL").get(orgId);
  const smsMsgs = db.prepare("SELECT COUNT(*) as c FROM messages WHERE organization_id = ? AND channel = 'sms'").get(orgId);
  const smsJobs = db.prepare("SELECT COUNT(*) as c FROM campaign_jobs j LEFT JOIN messages m ON m.id = j.message_id WHERE j.organization_id = ? AND j.channel = 'sms' AND m.id IS NULL").get(orgId);
  
  const totalWa = (waMsgs?.c || 0) + (waJobs?.c || 0);
  const totalEmail = (emailMsgs?.c || 0) + (emailJobs?.c || 0);
  const totalSms = (smsMsgs?.c || 0) + (smsJobs?.c || 0);
  const totalMsgs = totalWa + totalEmail + totalSms;

  const deliveredMsgs = db.prepare("SELECT COUNT(*) as c FROM messages WHERE organization_id = ? AND status IN ('delivered', 'read', 'Delivered', 'Read')").get(orgId);
  const deliveredJobs = db.prepare("SELECT COUNT(*) as c FROM campaign_jobs j LEFT JOIN messages m ON m.id = j.message_id WHERE j.organization_id = ? AND lower(j.status) IN ('delivered', 'read') AND m.id IS NULL").get(orgId);
  const totalDelivered = (deliveredMsgs?.c || 0) + (deliveredJobs?.c || 0);

  const deliveryRate = totalMsgs > 0 ? Math.round((totalDelivered / totalMsgs) * 1000) / 10 : 0;

  const unreadConv = db.prepare('SELECT COUNT(*) as c FROM conversations WHERE organization_id = ? AND unread_count > 0').get(orgId);
  const activeCampaigns = db.prepare("SELECT COUNT(*) as c FROM campaigns WHERE organization_id = ? AND status IN ('Scheduled', 'Sending', 'Running')").get(orgId);
  const pendingTasks = db.prepare("SELECT COUNT(*) as c FROM tasks WHERE organization_id = ? AND status = 'Pending'").get(orgId);

  const recentAudits = db.prepare(`
    SELECT * FROM audit_logs 
    WHERE organization_id = ? 
    ORDER BY created_at DESC 
    LIMIT 6
  `).all(orgId);

  const recentOrders = db.prepare(`
    SELECT o.*, c.name as customer_name, c.phone as customer_phone 
    FROM orders o 
    JOIN customers c ON o.customer_id = c.id 
    WHERE o.organization_id = ? 
    ORDER BY o.created_at DESC 
    LIMIT 5
  `).all(orgId);

  res.json({
    success: true,
    data: {
      totalCustomers: totalCust ? totalCust.c : 0,
      totalOrders: totalOrders ? totalOrders.c : 0,
      totalRevenue: totalOrders ? totalOrders.rev : 0,
      whatsappCount: totalWa,
      emailCount: totalEmail,
      smsCount: totalSms,
      deliveryRate: deliveryRate,
      unreadConversations: unreadConv ? unreadConv.c : 0,
      activeCampaigns: activeCampaigns ? activeCampaigns.c : 0,
      pendingTasks: pendingTasks ? pendingTasks.c : 0,
      recentActivities: recentAudits,
      recentOrders: recentOrders
    }
  });
});

module.exports = router;
