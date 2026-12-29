// TWENO — E-COMMERCE INTEGRATIONS (SHOPIFY & WOOCOMMERCE)
// ABANDONED CART RECOVERY, CASH ON DELIVERY (COD) 1-CLICK VERIFICATION & TRACKING NOTIFICATIONS

const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const db = require('../database/db');
const { genId } = require('../utils/id');
const { sendSafeError } = require('../utils/logger');
const { authMiddleware } = require('../middleware/auth');
const urlHelper = require('../services/urlHelper');
const WhatsAppAdapter = require('../services/whatsappAdapter');
const { apiKeyLimiter } = require('../utils/rateLimiters');

// Authenticate e-commerce integration webhooks via shared secret header or API key/JWT
function requireIntegrationAuth(req, res, next) {
  const expectedSecret = process.env.SHOPIFY_WEBHOOK_SECRET || process.env.WEBHOOK_INGEST_SECRET;
  const providedSecret = req.headers['x-webhook-secret'] || '';

  if (expectedSecret && providedSecret) {
    const a = Buffer.from(String(providedSecret));
    const b = Buffer.from(String(expectedSecret));
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return next();
    }
  }

  return authMiddleware(req, res, next);
}

router.use(requireIntegrationAuth);

// 1. Shopify Abandoned Cart Webhook Trigger
router.post('/shopify/abandoned-cart', apiKeyLimiter, async (req, res) => {
  const orgId = req.organizationId || 'org-primary';
  const { id: cartId, email, phone, customer, line_items, abandoned_checkout_url, total_price } = req.body;

  const targetPhone = phone || customer?.phone || customer?.default_address?.phone;
  const customerName = customer?.first_name ? `${customer.first_name} ${customer.last_name || ''}`.trim() : (customer?.name || 'Valued Shopper');

  if (!targetPhone) {
    return res.status(400).json({ success: false, error: 'Customer phone number not found in abandoned checkout payload' });
  }

  const cleanPhone = String(targetPhone).replace(/[^0-9]/g, '');
  const nowIso = new Date().toISOString();

  // Create or update customer in CRM
  let custRecord = db.prepare('SELECT id FROM customers WHERE phone LIKE ? AND organization_id = ?').get(`%${cleanPhone.slice(-10)}`, orgId);
  if (!custRecord) {
    const custId = genId('cust');
    db.prepare(`
      INSERT INTO customers (id, organization_id, name, phone, email, source, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'shopify_cart', ?, ?)
    `).run(custId, orgId, customerName, `+${cleanPhone}`, email || null, nowIso, nowIso);
    custRecord = { id: custId };
  }

  // Tag customer with 'Abandoned Cart'
  try {
    let tag = db.prepare('SELECT id FROM tags WHERE name = ? AND organization_id = ?').get('Abandoned Cart', orgId);
    if (!tag) {
      const tagId = genId('tag');
      db.prepare('INSERT INTO tags (id, organization_id, name, created_at) VALUES (?, ?, ?, ?)').run(tagId, orgId, 'Abandoned Cart', nowIso);
      tag = { id: tagId };
    }
    db.prepare('INSERT OR IGNORE INTO customer_tags (customer_id, tag_id) VALUES (?, ?)').run(custRecord.id, tag.id);
  } catch(e) {}

  // Format recovery message
  const firstItem = Array.isArray(line_items) && line_items.length > 0 ? line_items[0].title : 'your selected items';
  const recoveryUrl = abandoned_checkout_url || urlHelper.getPublicAppUrl(req);
  const messageText = `Hi ${customerName}! 👋\n\nWe noticed you left ${firstItem} in your shopping bag (Total: ₹${total_price || ''}).\n\nYour cart is saved! Complete your order now with special flat 10% instant checkout discount:`;

  try {
    if (cleanPhone.length >= 10) {
      await WhatsAppAdapter.sendInteractiveButtons({
        to: cleanPhone,
        text: messageText,
        footer: 'TWENO Recovery',
        buttons: [
          { id: 'btn_recover_cart', title: '🛍️ Complete Order' },
          { id: 'btn_need_help', title: '💬 Need Help?' }
        ]
      });
    }

    res.json({
      success: true,
      message: `Abandoned cart recovery WhatsApp dispatched to +${cleanPhone}`,
      cartId,
      customerId: custRecord.id
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to dispatch abandoned cart recovery', 500);
  }
});

// 2. Shopify Order Created — 1-Click COD Verification
router.post('/shopify/order-created', apiKeyLimiter, async (req, res) => {
  const orgId = req.organizationId || 'org-primary';
  const { id: orderId, name: orderNumber, email, phone, customer, total_price, payment_gateway_names, line_items } = req.body;

  const targetPhone = phone || customer?.phone || customer?.default_address?.phone;
  const customerName = customer?.first_name ? `${customer.first_name} ${customer.last_name || ''}`.trim() : (customer?.name || 'Valued Customer');
  const isCod = Array.isArray(payment_gateway_names) && payment_gateway_names.some(p => p.toLowerCase().includes('cash on delivery') || p.toLowerCase().includes('cod'));

  if (!targetPhone) {
    return res.status(400).json({ success: false, error: 'Customer phone number required' });
  }

  const cleanPhone = String(targetPhone).replace(/[^0-9]/g, '');
  const nowIso = new Date().toISOString();

  // Upsert Customer
  let custRecord = db.prepare('SELECT id FROM customers WHERE phone LIKE ? AND organization_id = ?').get(`%${cleanPhone.slice(-10)}`, orgId);
  if (!custRecord) {
    const custId = genId('cust');
    db.prepare(`
      INSERT INTO customers (id, organization_id, name, phone, email, source, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'shopify', ?, ?)
    `).run(custId, orgId, customerName, `+${cleanPhone}`, email || null, nowIso, nowIso);
    custRecord = { id: custId };
  }

  // Create Order Record in CRM
  const crmOrderId = 'ord-' + (orderId || Date.now());
  const finalOrderNumber = orderNumber || `ORD-${orderId || Date.now()}`;

  db.prepare(`
    INSERT OR IGNORE INTO orders (
      id, organization_id, customer_id, order_number, total_amount, currency, status, payment_status, shipping_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'INR', ?, ?, 'Unfulfilled', ?, ?)
  `).run(
    crmOrderId, orgId, custRecord.id, finalOrderNumber,
    parseFloat(total_price || 0), isCod ? 'Pending COD Verification' : 'Confirmed',
    isCod ? 'Pending' : 'Paid', nowIso, nowIso
  );

  // Dispatch Confirmation / 1-Click COD Verification Message
  try {
    if (isCod) {
      const codText = `📦 Order Received: ${finalOrderNumber}\n\nHi ${customerName}, thank you for placing your Cash on Delivery (COD) order for ₹${total_price}.\n\nPlease click below to instantly confirm your shipping details so we can dispatch your parcel immediately:`;
      await WhatsAppAdapter.sendInteractiveButtons({
        to: cleanPhone,
        text: codText,
        footer: 'COD Verification',
        buttons: [
          { id: `cod_confirm_${crmOrderId}`, title: '✅ Confirm Order' },
          { id: `cod_cancel_${crmOrderId}`, title: '❌ Cancel Order' }
        ]
      });
    } else {
      const prepaidText = `🎉 Order Confirmed: ${finalOrderNumber}!\n\nHi ${customerName}, thank you for your payment of ₹${total_price}. Our warehouse team is now packing your order.\n\nYou will receive a tracking update as soon as your package is dispatched.`;
      await WhatsAppAdapter.sendTextMessage({
        to: cleanPhone,
        text: prepaidText
      });
    }

    res.json({
      success: true,
      message: isCod ? `COD verification request sent to +${cleanPhone}` : `Order confirmation sent to +${cleanPhone}`,
      orderId: crmOrderId,
      isCod
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to process order webhook', 500);
  }
});

// 3. Shopify Fulfillment / Tracking Update
router.post('/shopify/fulfillment-update', apiKeyLimiter, async (req, res) => {
  const orgId = req.organizationId || 'org-primary';
  const { order_id, order_number, tracking_number, tracking_company, tracking_url, customer_phone, customer_name } = req.body;

  if (!customer_phone) {
    return res.status(400).json({ success: false, error: 'customer_phone is required' });
  }

  const cleanPhone = String(customer_phone).replace(/[^0-9]/g, '');
  const trackingLink = tracking_url || (tracking_number ? `https://track.courier.in/${tracking_number}` : urlHelper.getPublicAppUrl(req));
  const messageText = `🚚 Great news ${customer_name || 'there'}!\n\nYour order ${order_number || ''} has been shipped via ${tracking_company || 'Express Courier'}.\n\nTracking Number: ${tracking_number || 'N/A'}\nLive Tracking: ${trackingLink}`;

  try {
    if (cleanPhone.length >= 10) {
      await WhatsAppAdapter.sendTextMessage({
        to: cleanPhone,
        text: messageText
      });
    }

    res.json({
      success: true,
      message: `Tracking alert dispatched to +${cleanPhone}`
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to send fulfillment update', 500);
  }
});

module.exports = router;
