// TWENO — ORDERS ROUTE CONTROLLER
// COMPLETE LIFECYCLE, EVENT TRIGGERS, AND CSV EXPORT

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { logAudit } = require('../middleware/auth');
const AutomationEngine = require('../services/automationEngine');
const { genId } = require('../utils/id');
const { sendSafeError } = require('../utils/logger');

// 1. List orders with server-side search, filtering, and pagination
router.get('/', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const { search, status, payment_status, shipping_status, customer_id, client_id, organization_id, page = 1, limit = 20 } = req.query;

  let query = `
    SELECT o.*, c.name as customer_name, c.phone as customer_phone, c.email as customer_email,
           org.name as client_name
    FROM orders o
    LEFT JOIN customers c ON o.customer_id = c.id
    LEFT JOIN organizations org ON o.organization_id = org.id
    WHERE 1=1
  `;
  const params = [];

  let filterOrgId = orgId;
  if (isSuper) {
    if (client_id && client_id !== 'all') filterOrgId = client_id;
    else if (organization_id && organization_id !== 'all') filterOrgId = organization_id;
    else if (client_id === 'all' || organization_id === 'all') filterOrgId = null;
  }

  if (filterOrgId) {
    query += ` AND o.organization_id = ?`;
    params.push(filterOrgId);
  }

  if (search && search.trim()) {
    query += ` AND (o.order_number LIKE ? OR o.tracking_number LIKE ? OR c.name LIKE ? OR c.phone LIKE ?)`;
    const s = `%${search.trim()}%`;
    params.push(s, s, s, s);
  }

  if (status && status !== 'all') {
    query += ` AND o.status = ?`;
    params.push(status);
  }

  if (payment_status && payment_status !== 'all') {
    query += ` AND o.payment_status = ?`;
    params.push(payment_status);
  }

  if (shipping_status && shipping_status !== 'all') {
    query += ` AND o.shipping_status = ?`;
    params.push(shipping_status);
  }

  if (customer_id) {
    query += ` AND o.customer_id = ?`;
    params.push(customer_id);
  }

  query += ` ORDER BY o.created_at DESC`;

  const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);
  query += ` LIMIT ? OFFSET ?`;
  params.push(parseInt(limit, 10), offset);

  const orders = db.prepare(query).all(...params);

  let countQuery = `
    SELECT COUNT(*) as total 
    FROM orders o 
    LEFT JOIN customers c ON o.customer_id = c.id 
    WHERE 1=1
  `;
  const countParams = [];
  if (filterOrgId) {
    countQuery += ` AND o.organization_id = ?`;
    countParams.push(filterOrgId);
  }

  if (search && search.trim()) {
    countQuery += ` AND (o.order_number LIKE ? OR o.tracking_number LIKE ? OR c.name LIKE ? OR c.phone LIKE ?)`;
    const s = `%${search.trim()}%`;
    countParams.push(s, s, s, s);
  }
  if (status && status !== 'all') { countQuery += ` AND o.status = ?`; countParams.push(status); }
  if (payment_status && payment_status !== 'all') { countQuery += ` AND o.payment_status = ?`; countParams.push(payment_status); }
  if (shipping_status && shipping_status !== 'all') { countQuery += ` AND o.shipping_status = ?`; countParams.push(shipping_status); }
  if (customer_id) { countQuery += ` AND o.customer_id = ?`; countParams.push(customer_id); }

  const countResult = db.prepare(countQuery).get(...countParams);

  res.json({
    success: true,
    data: orders,
    pagination: {
      total: countResult ? countResult.total : 0,
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
      totalPages: Math.ceil((countResult ? countResult.total : 0) / parseInt(limit, 10))
    }
  });
});

// 2. Export orders to CSV
router.get('/export', (req, res) => {
  const orgId = req.organizationId;
  const orders = db.prepare(`
    SELECT o.order_number, c.name as customer_name, c.phone as customer_phone, c.email as customer_email,
           o.total_amount, o.status, o.payment_status, o.shipping_status, o.tracking_number, o.created_at
    FROM orders o
    LEFT JOIN customers c ON o.customer_id = c.id
    WHERE o.organization_id = ?
    ORDER BY o.created_at DESC
  `).all(orgId);

  let csv = 'Order Number,Customer Name,Phone,Email,Total Amount,Status,Payment Status,Shipping Status,Tracking Number,Created At\n';
  orders.forEach(o => {
    csv += `"${o.order_number}","${o.customer_name || 'Customer'}","${o.customer_phone || ''}","${o.customer_email || ''}","${o.total_amount}","${o.status}","${o.payment_status}","${o.shipping_status}","${o.tracking_number || ''}","${o.created_at}"\n`;
  });

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="orders-export.csv"');
  res.send(csv);
});

// 3. Single order detail with items
router.get('/:id', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const order = isSuper
    ? db.prepare(`
        SELECT o.*, c.name as customer_name, c.phone as customer_phone, c.email as customer_email, c.address as customer_address, c.city as customer_city
        FROM orders o
        LEFT JOIN customers c ON o.customer_id = c.id
        WHERE o.id = ?
      `).get(req.params.id)
    : db.prepare(`
        SELECT o.*, c.name as customer_name, c.phone as customer_phone, c.email as customer_email, c.address as customer_address, c.city as customer_city
        FROM orders o
        LEFT JOIN customers c ON o.customer_id = c.id
        WHERE o.id = ? AND o.organization_id = ?
      `).get(req.params.id, orgId);

  if (!order) return res.status(404).json({ success: false, error: 'Order not found' });

  const targetOrgId = order.organization_id;
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);

  const paySettings = db.prepare('SELECT * FROM payment_settings WHERE organization_id = ?').get(targetOrgId);
  const upiVpa = paySettings?.upi_id || process.env.BUSINESS_UPI_VPA || process.env.BUSINESS_UPI_ID || '';
  const merchantName = paySettings?.merchant_name || req.organization?.name || 'TWENO';
  const upiUri = `upi://pay?pa=${upiVpa}&pn=${encodeURIComponent(merchantName)}&am=${parseFloat(order.total_amount).toFixed(2)}&cu=INR&tn=${encodeURIComponent('Order ' + order.order_number)}`;
  const upiQrUrl = paySettings?.custom_qr_url || `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(upiUri)}`;

  res.json({
    success: true,
    data: {
      ...order,
      items,
      upi: {
        vpa: upiVpa,
        merchant_name: merchantName,
        uri: upiUri,
        qr_url: upiQrUrl,
        is_custom_qr: Boolean(paySettings?.custom_qr_url)
      }
    }
  });
});

// 4. Create order
router.post('/', async (req, res) => {
  const orgId = req.organizationId;
  const { customer_id, order_number, items = [], total_amount, payment_status = 'Paid', shipping_status = 'Processing', tracking_number, notes } = req.body;

  if (!customer_id || !total_amount) {
    return res.status(400).json({ success: false, error: 'Customer and Total Amount are required' });
  }

  const cust = db.prepare('SELECT * FROM customers WHERE id = ? AND organization_id = ?').get(customer_id, orgId);
  if (!cust) return res.status(404).json({ success: false, error: 'Customer not found in your organization' });

  const id = genId('ord');
  const finalOrderNumber = order_number ? String(order_number).trim() : ('ORD-' + new Date().getFullYear() + '-' + genId('').slice(1, 6).toUpperCase());
  const now = new Date().toISOString();

  try {
    const insertOrder = db.prepare(`
      INSERT INTO orders (id, organization_id, customer_id, order_number, total_amount, currency, status, payment_status, shipping_status, tracking_number, items_count, notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'INR', 'Processing', ?, ?, ?, ?, ?, ?, ?)
    `);

    insertOrder.run(id, orgId, cust.id, finalOrderNumber, parseFloat(total_amount), payment_status, shipping_status, tracking_number || null, items.length || 1, notes || null, now, now);

    const insertItem = db.prepare(`
      INSERT INTO order_items (id, order_id, product_name, sku, quantity, unit_price, total_price)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    if (items.length > 0) {
      items.forEach((item) => {
        insertItem.run(genId('oi'), id, item.product_name || item.name || 'Product', item.sku || 'SKU-GEN', item.quantity || 1, item.unit_price || total_amount, (item.quantity || 1) * (item.unit_price || total_amount));
      });
    } else {
      insertItem.run(genId('oi'), id, 'Standard Product Order', 'SKU-DEFAULT', 1, parseFloat(total_amount), parseFloat(total_amount));
    }

    // Update customer commercial metrics
    const newTotalOrders = (cust.total_orders || 0) + 1;
    const newTotalSpend = (cust.total_spend || 0) + parseFloat(total_amount);
    const newAOV = newTotalSpend / newTotalOrders;

    db.prepare(`
      UPDATE customers SET 
        total_orders = ?, total_spend = ?, average_order_value = ?, 
        last_purchase_at = ?,
        updated_at = ?
      WHERE id = ? AND organization_id = ?
    `).run(newTotalOrders, newTotalSpend, newAOV, now, now, cust.id, orgId);

    logAudit(req, 'CREATE', 'ORDER', id, `Created order ${finalOrderNumber} (₹${total_amount}) for ${cust.name}`);

    // Trigger automation event
    AutomationEngine.trigger('order.created', {
      id,
      order_number: finalOrderNumber,
      total_amount: parseFloat(total_amount),
      payment_status,
      customer_id: cust.id,
      name: cust.name,
      phone: cust.phone,
      email: cust.email
    }, orgId).catch(() => {});

    // Generate UPI Payment URI & QR Code
    const paySettings = db.prepare('SELECT * FROM payment_settings WHERE organization_id = ?').get(orgId);
    const upiVpa = paySettings?.upi_id || process.env.BUSINESS_UPI_VPA || process.env.BUSINESS_UPI_ID || '';
    const merchantName = paySettings?.merchant_name || req.organization?.name || 'TWENO';
    const upiUri = `upi://pay?pa=${upiVpa}&pn=${encodeURIComponent(merchantName)}&am=${parseFloat(total_amount).toFixed(2)}&cu=INR&tn=${encodeURIComponent('Order ' + finalOrderNumber)}`;
    const upiQrUrl = paySettings?.custom_qr_url || `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(upiUri)}`;

    res.status(201).json({
      success: true,
      message: 'Order created successfully',
      id,
      orderNumber: finalOrderNumber,
      upi: {
        vpa: upiVpa,
        merchant_name: merchantName,
        uri: upiUri,
        qr_url: upiQrUrl,
        is_custom_qr: Boolean(paySettings?.custom_qr_url)
      }
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to create order', 500);
  }
});

// 5. Update order status & tracking
router.put('/:id', (req, res) => {
  const orgId = req.organizationId;
  const { status, payment_status, shipping_status, tracking_number, total_amount, notes } = req.body;

  const order = db.prepare('SELECT o.*, c.name as customer_name, c.phone as customer_phone, c.email as customer_email FROM orders o JOIN customers c ON o.customer_id = c.id WHERE o.id = ? AND o.organization_id = ?').get(req.params.id, orgId);
  if (!order) return res.status(404).json({ success: false, error: 'Order not found' });

  const now = new Date().toISOString();
  try {
    db.prepare(`
      UPDATE orders SET 
        status = COALESCE(?, status),
        payment_status = COALESCE(?, payment_status),
        shipping_status = COALESCE(?, shipping_status),
        tracking_number = COALESCE(?, tracking_number),
        total_amount = COALESCE(?, total_amount),
        notes = COALESCE(?, notes),
        updated_at = ?
      WHERE id = ? AND organization_id = ?
    `).run(
      status || null, 
      payment_status || null, 
      shipping_status || null, 
      tracking_number !== undefined ? tracking_number : null, 
      total_amount ? parseFloat(total_amount) : null,
      notes !== undefined ? notes : null, 
      now, 
      order.id, 
      orgId
    );

    // Recalculate customer commercial metrics if amount changed
    if (total_amount && parseFloat(total_amount) !== order.total_amount) {
      const custAgg = db.prepare('SELECT COUNT(*) as ord_count, SUM(total_amount) as spend_sum FROM orders WHERE customer_id = ? AND organization_id = ?').get(order.customer_id, orgId);
      const ordCount = custAgg?.ord_count || 0;
      const spendSum = custAgg?.spend_sum || 0;
      const aov = ordCount > 0 ? spendSum / ordCount : 0;
      db.prepare('UPDATE customers SET total_orders = ?, total_spend = ?, average_order_value = ?, updated_at = ? WHERE id = ? AND organization_id = ?')
        .run(ordCount, spendSum, aov, now, order.customer_id, orgId);
    }

    logAudit(req, 'UPDATE', 'ORDER', order.id, `Updated status of order ${order.order_number} to ${status || order.status}`);

    // Trigger automation event
    AutomationEngine.trigger('order.status_updated', {
      id: order.id,
      order_number: order.order_number,
      new_status: status || order.status,
      tracking_number: tracking_number || order.tracking_number,
      customer_id: order.customer_id,
      name: order.customer_name,
      phone: order.customer_phone,
      email: order.customer_email
    }, orgId).catch(() => {});

    res.json({ success: true, message: 'Order updated successfully' });
  } catch (err) {
    sendSafeError(res, err, 'Failed to update order', 500);
  }
});

// 6. Send Direct Customer Tracking Update
router.post('/:id/notify', async (req, res) => {
  const orgId = req.organizationId;
  const order = db.prepare(`
    SELECT o.*, c.name as customer_name, c.phone as customer_phone, c.email as customer_email, c.preferred_channel
    FROM orders o
    JOIN customers c ON o.customer_id = c.id
    WHERE o.id = ? AND o.organization_id = ?
  `).get(req.params.id, orgId);

  if (!order) return res.status(404).json({ success: false, error: 'Order not found' });

  const WhatsAppAdapter = require('../services/whatsappAdapter');
  const EmailService = require('../services/emailService');
  const SMSService = require('../services/smsService');

  const channel = req.body.channel || order.preferred_channel || 'whatsapp';
  const trackingMsg = `Hello ${order.customer_name}, update on your order ${order.order_number}: Status is now ${order.status}. ${order.tracking_number ? `Tracking code: ${order.tracking_number}` : ''}`;
  let sent = false;
  let errorMsg = null;

  try {
    if (channel === 'whatsapp' && order.customer_phone) {
      await WhatsAppAdapter.sendTextMessage({ chatId: order.customer_phone, text: trackingMsg });
      sent = true;
    } else if (channel === 'email' && order.customer_email) {
      await EmailService.sendEmail({ to: order.customer_email, subject: `Order Status Update: ${order.order_number}`, text: trackingMsg });
      sent = true;
    } else if (channel === 'sms' && order.customer_phone) {
      await SMSService.sendSMS({ to: order.customer_phone, message: trackingMsg });
      sent = true;
    } else {
      throw new Error(`Recipient contact details missing for ${channel}`);
    }
  } catch(e) {
    errorMsg = e.message;
  }

  logAudit(req, 'NOTIFY', 'ORDER', order.id, `Sent customer tracking update for ${order.order_number} via ${channel}: ${sent ? 'SUCCESS' : 'FAILED'}`);

  if (sent) {
    res.json({ success: true, message: `Notification dispatched to customer via ${channel.toUpperCase()}` });
  } else {
    res.status(400).json({ success: false, error: errorMsg || 'Notification dispatch failed' });
  }
});

// 7. Delete order
router.delete('/:id', (req, res) => {
  const orgId = req.organizationId;
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!order) return res.status(404).json({ success: false, error: 'Order not found' });

  try {
    db.prepare('DELETE FROM orders WHERE id = ? AND organization_id = ?').run(order.id, orgId);

    // Recalculate customer commercial metrics
    const now = new Date().toISOString();
    const custAgg = db.prepare('SELECT COUNT(*) as ord_count, SUM(total_amount) as spend_sum FROM orders WHERE customer_id = ? AND organization_id = ?').get(order.customer_id, orgId);
    const ordCount = custAgg?.ord_count || 0;
    const spendSum = custAgg?.spend_sum || 0;
    const aov = ordCount > 0 ? spendSum / ordCount : 0;
    db.prepare('UPDATE customers SET total_orders = ?, total_spend = ?, average_order_value = ?, updated_at = ? WHERE id = ? AND organization_id = ?')
      .run(ordCount, spendSum, aov, now, order.customer_id, orgId);

    logAudit(req, 'DELETE', 'ORDER', order.id, `Deleted order ${order.order_number}`);

    res.json({ success: true, message: 'Order deleted successfully' });
  } catch (err) {
    sendSafeError(res, err, 'Failed to delete order', 500);
  }
});

module.exports = router;
