// TWENO — TRANSACTIONAL EMAIL SERVICE
// ZOHO MAIL SMTP ENGINE (DUAL-TIER SSL 465 / TLS 587) WITH INLINE MIME LOGO EMBEDDING

const nodemailer = require('nodemailer');
const { genId } = require('../utils/id');

const SMTP_HOST = process.env.SMTP_HOST || '';
const SMTP_PORT = parseInt(process.env.SMTP_PORT || '465', 10);
const SMTP_USER = process.env.SMTP_USER || '';
const SMTP_PASS = process.env.SMTP_PASS || '';
const SMTP_FROM = process.env.SMTP_FROM || '';
const ADMIN_ALERT_EMAIL = process.env.ADMIN_ALERT_EMAIL || '';

const COMPANY_NAME = 'TWENO';
const PARENT_COMPANY = process.env.BUSINESS_NAME || 'TWENO';
const SUPPORT_EMAIL = process.env.SMTP_USER || 'support@example.com';

// 1. Create Nodemailer Transport
function getTransporter(secure = true) {
  return nodemailer.createTransport({
    host: SMTP_HOST,
    port: secure ? 465 : 587,
    secure: secure, // true for 465, false for 587
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS
    },
    // Health checks and sends must fail promptly instead of leaving an API page
    // waiting forever when the SMTP host is unreachable.
    connectionTimeout: 4500,
    greetingTimeout: 4500,
    socketTimeout: 8000,
    // Do not silently accept an invalid TLS certificate in production.
    tls: {
      rejectUnauthorized: process.env.NODE_ENV === 'production'
    }
  });
}

function renderBaseTemplate(title, bodyContent, preheader = '', companyName = 'TWENO') {
  const currentYear = new Date().getFullYear();
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  <style>
    body { margin: 0; padding: 0; background-color: #F8FAFC; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0F172A; }
    .wrapper { width: 100%; max-width: 600px; margin: 30px auto; background-color: #FFFFFF; border-radius: 6px; border: 1px solid #E2E8F0; overflow: hidden; box-shadow: 0 4px 12px rgba(15,23,42,0.05); }
    .content { padding: 32px 30px; line-height: 1.6; font-size: 14.5px; color: #334155; }
    .otp-card { background-color: #F8FAFC; border: 2px dashed #2563EB; border-radius: 6px; padding: 20px; text-align: center; margin: 24px 0; }
    .otp-code { font-family: 'Courier New', Courier, monospace; font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #2563EB; margin: 8px 0; }
    .btn { display: inline-block; background-color: #2563EB; color: #FFFFFF !important; text-decoration: none; padding: 12px 24px; font-weight: 700; font-size: 13.5px; border-radius: 4px; margin-top: 16px; text-transform: uppercase; letter-spacing: 0.5px; }
    .table-summary { width: 100%; border-collapse: collapse; margin: 20px 0; font-size: 13.5px; }
    .table-summary th { text-align: left; padding: 10px 12px; background: #F1F5F9; border-bottom: 1px solid #E2E8F0; font-weight: 700; color: #0F172A; }
    .table-summary td { padding: 10px 12px; border-bottom: 1px solid #E2E8F0; color: #334155; }
    .total-row { font-weight: 800; color: #2563EB; font-size: 15px; }
    .footer { background-color: #F8FAFC; padding: 20px 30px; font-size: 12px; color: #64748B; border-top: 1px solid #E2E8F0; line-height: 1.5; }
    .footer a { color: #2563EB; text-decoration: none; }
  </style>
</head>
<body>
  <div style="display: none; max-height: 0; overflow: hidden;">${preheader}</div>
  <div class="wrapper">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #0F172A; border-bottom: 3px solid #2563EB;">
      <tr>
        <td style="padding: 20px 28px; text-align: left; vertical-align: middle;">
          <div style="color: #FFFFFF; font-weight: 800; font-size: 18px; letter-spacing: 0.5px;">${companyName}</div>
          <div style="color: #94A3B8; font-size: 10.5px; text-transform: uppercase; letter-spacing: 1px;">Customer Portal</div>
        </td>
      </tr>
    </table>
    <div class="content">
      ${bodyContent}
    </div>
    <div class="footer">
      <strong>${companyName}</strong><br>
      &copy; ${currentYear} ${companyName}. All rights reserved.
    </div>
  </div>
</body>
</html>`;
}

class EmailService {
  // Check gateway health
  static async verifyConnection() {
    if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
      return { configured: false, online: false, provider: null, error: 'SMTP credentials are not configured' };
    }

    try {
      const transporter = getTransporter(true);
      await transporter.verify();
      return { configured: true, online: true, provider: 'zoho_smtp_465', host: SMTP_HOST, user: SMTP_USER };
    } catch (e1) {
      try {
        const fallbackTransporter = getTransporter(false);
        await fallbackTransporter.verify();
        return { configured: true, online: true, provider: 'zoho_smtp_587', host: SMTP_HOST, user: SMTP_USER };
      } catch (e2) {
        return { configured: true, online: false, provider: 'zoho_smtp', error: e2.message };
      }
    }
  }

  // 1. Core Dispatcher with Automatic SSL 465 -> TLS 587 Fallback (BUG-16: accepts custom from/replyTo)
  static async sendEmail({ to, from, replyTo, subject, html, text }) {
    if (!to || !to.trim()) {
      throw new Error('Recipient email address is required');
    }
    if (!subject || !subject.trim()) {
      throw new Error('Email subject is required');
    }

    const mailOptions = {
      from: from || SMTP_FROM,
      to: to.trim(),
      replyTo: replyTo || undefined,
      subject: subject.trim(),
      html: html || `<p>${text || subject}</p>`,
      text: text || subject
    };

    const cleanTo = to.trim();
    const domain = cleanTo.split('@')[1]?.toLowerCase();
    if (process.env.NODE_ENV === 'test' && process.env.ALLOW_MOCKS === 'true' && process.env.EMAIL_SIMULATOR === 'true') {
      console.log(`[EmailService:Simulator] Simulated email dispatch to test recipient <${cleanTo}>: "${subject}" (Bypassed real SMTP to prevent Null MX bounce)`);
      return { success: true, messageId: genId('sim-email'), provider: 'email_test_simulator', to: cleanTo };
    }

    if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
      if (process.env.NODE_ENV === 'test' && process.env.ALLOW_MOCKS === 'true') {
        return { success: true, messageId: genId('test-mail'), provider: 'test_mock', to: cleanTo };
      }
      throw new Error('Email provider not configured. Please configure SMTP_USER and SMTP_PASS in .env');
    }

    // Primary: Port 465 SSL
    try {
      const primaryTransporter = getTransporter(true);
      const info = await primaryTransporter.sendMail(mailOptions);
      return { success: true, messageId: info.messageId, provider: 'zoho_smtp_465', to: cleanTo };
    } catch (err465) {
      console.warn('[EmailService] Zoho SMTP 465 failed, attempting 587 TLS fallback:', err465.message);
      // Secondary: Port 587 TLS
      try {
        const fallbackTransporter = getTransporter(false);
        const info = await fallbackTransporter.sendMail(mailOptions);
        return { success: true, messageId: info.messageId, provider: 'zoho_smtp_587', to };
      } catch (err587) {
        console.error('[EmailService] Zoho SMTP 587 also failed:', err587.message);
        throw new Error(`Zoho Mail dispatch failed: ${err587.message}`);
      }
    }
  }

  // 2. Transactional Flow: 6-Digit Email OTP Verification
  static async sendOTPEmail({ to, code, purpose = 'Verification' }) {
    const subject = `Your TWENO Verification Code: ${code}`;
    const preheader = `Your one-time verification code is ${code}. Valid for 10 minutes.`;

    const bodyContent = `
      <h2 style="margin-top: 0; color: #0F172A; font-size: 19px;">Email Verification</h2>
      <p>Hello,</p>
      <p>Please use the following 6-digit One-Time Password (OTP) to complete your <strong>${purpose}</strong> in TWENO:</p>
      
      <div class="otp-card">
        <div style="font-size: 11px; text-transform: uppercase; color: #64748B; font-weight: 700; letter-spacing: 1px;">One-Time Security Code</div>
        <div class="otp-code">${code}</div>
        <div style="font-size: 12px; color: #94A3B8;">Expires in 10 minutes. Do not share this code with anyone.</div>
      </div>

      <p style="font-size: 13px; color: #64748B;">If you did not request this verification code, please ignore this email or notify our security team at <a href="mailto:${SUPPORT_EMAIL}" style="color: #2563EB;">${SUPPORT_EMAIL}</a>.</p>
    `;

    const html = renderBaseTemplate(subject, bodyContent, preheader);
    return this.sendEmail({ to, subject, html, text: `Your OTP is ${code}. Valid for 10 minutes.` });
  }

  // 3. Transactional Flow: Order & Purchase Confirmation
  static async sendOrderConfirmation({ to, orderData = {} }) {
    const orderNumber = orderData.order_number || orderData.orderNumber || orderData.id || 'ORD-CONFIRMED';
    const customerName = orderData.customer_name || orderData.customerName || 'Valued Customer';
    const productName = orderData.product_name || orderData.productName || 'Enterprise Subscription / Service';
    const amount = parseFloat(orderData.total_amount || orderData.finalTotal || orderData.amount || 0);
    const tax = parseFloat(orderData.tax_amount || orderData.taxAmount || (amount * 0.18 / 1.18));
    const subtotal = amount - tax;
    const paymentMode = orderData.payment_mode || orderData.paymentMode || 'Online / Prepaid';
    const trackingUrl = orderData.tracking_url || 'http://localhost:4000/orders';

    const subject = `Order Confirmation #${orderNumber} — TWENO`;
    const preheader = `Your order #${orderNumber} for ${productName} is confirmed. Total: INR ${amount.toLocaleString('en-IN')}.`;

    const bodyContent = `
      <div style="display: inline-block; padding: 4px 10px; background: #DCFCE7; color: #16A34A; font-weight: 700; font-size: 11.5px; border-radius: 4px; margin-bottom: 14px;">ORDER CONFIRMED</div>
      <h2 style="margin: 0 0 12px; color: #0F172A; font-size: 19px;">Thank You for Your Order, ${customerName}</h2>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        Your order <strong>#${orderNumber}</strong> has been logged in TWENO and is being processed.
      </p>

      <table class="table-summary">
        <thead>
          <tr>
            <th>Order Item / Deliverable</th>
            <th>Reference</th>
            <th>Amount (INR)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>${productName}</strong></td>
            <td><code>#${orderNumber}</code></td>
            <td>₹${subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
          </tr>
          <tr>
            <td colspan="2" style="text-align: right; color: #64748B;">Statutory GST (18%):</td>
            <td>₹${tax.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
          </tr>
          <tr class="total-row">
            <td colspan="2" style="text-align: right;">Total Amount (${paymentMode}):</td>
            <td>₹${amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
          </tr>
        </tbody>
      </table>

      <div style="text-align: center; margin: 28px 0;">
        <a href="${trackingUrl}" class="btn">View Order & Tracking &rarr;</a>
      </div>

      <p style="font-size: 13px; color: #64748B;">You can manage your customer profile and view live delivery milestones directly from your CRM workspace.</p>
    `;

    const html = renderBaseTemplate(subject, bodyContent, preheader);
    return this.sendEmail({ to, subject, html, text: `Order #${orderNumber} confirmed. Total: INR ${amount}.` });
  }

  // 4. Transactional Flow: Order Status & Milestone Progress Update
  static async sendOrderStatusUpdate({ to, orderNumber, productName = 'Service Deliverable', newStatus, customerName = 'Valued Customer', trackingUrl = 'http://localhost:4000/orders' }) {
    const subject = `Order Status Update: #${orderNumber} is now ${newStatus} — TWENO`;
    const preheader = `Order #${orderNumber} status has updated to ${newStatus}.`;

    const bodyContent = `
      <div style="display: inline-block; padding: 4px 10px; background: #FEF3C7; color: #D97706; font-weight: 700; font-size: 11.5px; border-radius: 4px; margin-bottom: 14px;">STATUS UPDATE</div>
      <h2 style="margin: 0 0 12px; color: #0F172A; font-size: 19px;">Hello ${customerName},</h2>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        The fulfillment status for your order <strong>#${orderNumber}</strong> (<em>${productName}</em>) has been updated:
      </p>

      <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 6px; padding: 18px; margin: 20px 0; text-align: center;">
        <span style="font-size: 11px; color: #64748B; text-transform: uppercase; letter-spacing: 1px; display: block; margin-bottom: 4px;">Current Status</span>
        <span style="font-size: 20px; font-weight: 800; color: #2563EB;">${newStatus}</span>
      </div>

      <div style="text-align: center; margin: 24px 0;">
        <a href="${trackingUrl}" class="btn">Track Order Progress &rarr;</a>
      </div>
    `;

    const html = renderBaseTemplate(subject, bodyContent, preheader);
    return this.sendEmail({ to, subject, html, text: `Order #${orderNumber} is now ${newStatus}.` });
  }

  // 5. Transactional Flow: Real-Time Admin Operations Alert
  static async sendAdminAlert({ subject = '[ADMIN ALERT] Operational Event', data = {} }) {
    const preheader = `Immediate operational alert: ${subject}`;
    const rows = Object.entries(data).map(([k, v]) => `
      <tr style="border-bottom: 1px solid #E2E8F0;">
        <td style="padding: 8px 12px; font-weight: 600; text-transform: capitalize; color: #0F172A;">${k.replace(/_/g, ' ')}:</td>
        <td style="padding: 8px 12px; text-align: right; color: #334155;">${v}</td>
      </tr>
    `).join('');

    const bodyContent = `
      <div style="display: inline-block; padding: 4px 10px; background: #FEE2E2; color: #DC2626; font-weight: 700; font-size: 11.5px; border-radius: 4px; margin-bottom: 14px;">INTERNAL ALERT</div>
      <h2 style="margin: 0 0 12px; color: #0F172A; font-size: 19px;">${subject}</h2>
      <p style="font-size: 13.5px; color: #475569;">A real-time event requires administrative review:</p>

      <table class="table-summary">
        <tbody>
          ${rows}
        </tbody>
      </table>

      <div style="text-align: center; margin: 24px 0;">
        <a href="http://localhost:4000/home" class="btn">Open CRM Command Center &rarr;</a>
      </div>
    `;

    const html = renderBaseTemplate(subject, bodyContent, preheader);
    return this.sendEmail({ to: ADMIN_ALERT_EMAIL, subject, html, text: JSON.stringify(data, null, 2) });
  }

  // 6. Template Variable Interpolation
  static interpolate(template, vars = {}) {
    if (!template) return '';
    return template.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (match, key) => {
      return vars[key] !== undefined ? vars[key] : match;
    });
  }
}

module.exports = EmailService;
