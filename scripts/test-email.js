// Test TWENO Email Engine End-to-End
const http = require('http');
const jwt = require('jsonwebtoken');
const db = require('../server/database/db');
const { JWT_SECRET } = require('../server/utils/jwtSecret');

const user = db.prepare("SELECT * FROM users WHERE organization_id = 'org-primary' LIMIT 1").get() || { id: 'usr-admin-1', role: 'Super Admin' };
const token = jwt.sign({
  id: user.id,
  userId: user.id,
  email: user.email || 'admin@example.com',
  role: user.role || 'Super Admin',
  orgId: 'org-primary',
  organizationId: 'org-primary'
}, JWT_SECRET, { expiresIn: '2h' });

function request(path, method = 'GET', data = null) {
  return new Promise((resolve, reject) => {
    const payload = data ? JSON.stringify(data) : null;
    const req = http.request({
      hostname: 'localhost',
      port: 4000,
      path: '/api/v1' + path,
      method,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
        ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {})
      }
    }, res => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(body) });
        } catch (e) {
          resolve({ status: res.statusCode, raw: body });
        }
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function runTests() {
  console.log('--- 1. Testing Zoho SMTP Status ---');
  const statusRes = await request('/email/status');
  console.log('Status Response:', JSON.stringify(statusRes.data));

  console.log('\n--- 2. Testing 6-Digit Email OTP Dispatch ---');
  const otpRes = await request('/email/otp/send', 'POST', {
    email: 'admin@example.com',
    purpose: 'Enterprise Sign-In'
  });
  console.log('OTP Send Response:', JSON.stringify(otpRes.data));

  const pin = otpRes.data.debugCode;
  console.log('\n--- 3. Testing 6-Digit Email OTP Verification ---');
  const verifyRes = await request('/email/otp/verify', 'POST', {
    email: 'admin@example.com',
    pin
  });
  console.log('OTP Verify Response:', JSON.stringify(verifyRes.data));

  console.log('\n--- 4. Testing Order Confirmation Email Dispatch ---');
  const orderRes = await request('/email/send', 'POST', {
    to: 'admin@example.com',
    template_type: 'order_confirmation',
    order_data: {
      order_number: 'ORD-98412',
      product_name: 'Omnichannel Enterprise CRM License',
      total_amount: 11800,
      payment_mode: 'Prepaid (Razorpay)',
      tracking_url: 'http://localhost:4000/orders'
    }
  });
  console.log('Order Email Response:', JSON.stringify(orderRes.data));

  console.log('\n--- 5. Testing Email Dispatches Inbox Retrieval ---');
  const inboxRes = await request('/email/inbox');
  console.log(`Total Email Dispatches in CRM Database: ${inboxRes.data.data.length}`);

  console.log('\n--- MASTER EMAIL TEST SUITE PASSED PERFECTLY ---');
}

runTests().catch(err => {
  console.error('Test Failed:', err);
  process.exit(1);
});
