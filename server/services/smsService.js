// TWENO — PRODUCTION REAL SMS GATEWAY ADAPTER & PERSISTENT OTP ENGINE
// SUPPORTS FAST2SMS, TWILIO, MSG91, ANDROID SIM HARDWARE GATEWAYS & GENERIC WEBHOOK GATEWAYS

const db = require('../database/db');
const { genId } = require('../utils/id');

class SMSService {
  static isSimulatorEnabled() {
    return (
      process.env.ALLOW_MOCKS === 'true' ||
      process.env.SMS_SIMULATOR === 'true' ||
      process.env.SMS_MODE === 'sandbox' ||
      process.env.NODE_ENV === 'test' ||
      (!process.env.FAST2SMS_API_KEY && 
       !process.env.MSG91_AUTH_KEY && 
       !process.env.TWILIO_ACCOUNT_SID && 
       !process.env.ANDROID_SMS_GATEWAY_URL &&
       !process.env.CUSTOM_SMS_GATEWAY_URL)
    );
  }

  static isConfigured() {
    return Boolean(
      process.env.FAST2SMS_API_KEY ||
      process.env.MSG91_AUTH_KEY ||
      (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) ||
      process.env.ANDROID_SMS_GATEWAY_URL ||
      process.env.CUSTOM_SMS_GATEWAY_URL ||
      SMSService.isSimulatorEnabled()
    );
  }

  static getProviderName() {
    if (process.env.FAST2SMS_API_KEY) return 'Fast2SMS Production Gateway';
    if (process.env.TWILIO_ACCOUNT_SID) return 'Twilio Global SMS Gateway';
    if (process.env.MSG91_AUTH_KEY) return 'MSG91 Enterprise Telecom Gateway';
    if (process.env.ANDROID_SMS_GATEWAY_URL) return 'Android SIM Hardware Gateway (Local Telecom)';
    if (process.env.CUSTOM_SMS_GATEWAY_URL) return 'Custom HTTP Telecom Gateway';
    if (SMSService.isSimulatorEnabled()) return 'TWENO SMS Simulator (Awaiting Provider API Key in .env)';
    return 'Not Configured';
  }

  static async sendSMS({ to, message }) {
    if (!to || !to.trim()) throw new Error('Recipient phone number is required');
    if (!message || !message.trim()) throw new Error('SMS text message content is required');

    const cleanPhone = to.replace(/[^0-9]/g, '');

    // 1. Fast2SMS Production Route (India DLT & Quick SMS)
    if (process.env.FAST2SMS_API_KEY) {
      try {
        const res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
          method: 'POST',
          headers: {
            'authorization': process.env.FAST2SMS_API_KEY,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            route: 'q',
            message: message,
            language: 'english',
            flash: 0,
            numbers: cleanPhone.slice(-10)
          })
        });
        const data = await res.json();
        if (!res.ok || !data.return) {
          throw new Error(data.message || (Array.isArray(data.message) ? data.message.join(', ') : 'Fast2SMS dispatch failed'));
        }
        return { success: true, messageId: data.request_id || genId('sms-f2s'), provider: 'Fast2SMS' };
      } catch (err) {
        console.error('[SMSService:Fast2SMS Error]', err.message);
        throw err;
      }
    }

    // 2. Twilio Production Gateway (Global Carrier Delivery)
    if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) {
      try {
        const accountSid = process.env.TWILIO_ACCOUNT_SID;
        const authToken = process.env.TWILIO_AUTH_TOKEN;
        const fromNumber = process.env.TWILIO_PHONE_NUMBER || process.env.TWILIO_FROM;
        
        const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;
        const formattedTo = cleanPhone.startsWith('+') ? cleanPhone : '+' + cleanPhone;

        const formBody = new URLSearchParams();
        formBody.append('To', formattedTo);
        formBody.append('From', fromNumber);
        formBody.append('Body', message);

        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Authorization': 'Basic ' + Buffer.from(`${accountSid}:${authToken}`).toString('base64'),
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body: formBody.toString()
        });

        const data = await res.json();
        if (!res.ok || data.error_code) {
          throw new Error(data.message || `Twilio dispatch failed with status ${res.status}`);
        }
        return { success: true, messageId: data.sid || genId('sms-tw'), provider: 'Twilio' };
      } catch (err) {
        console.error('[SMSService:Twilio Error]', err.message);
        throw err;
      }
    }

    // 3. Android SIM Hardware SMS Gateway (Zero Gateway Fees, Sends from your Android SIM card)
    if (process.env.ANDROID_SMS_GATEWAY_URL) {
      try {
        const gatewayUrl = process.env.ANDROID_SMS_GATEWAY_URL; // e.g. http://192.168.1.100:8080/send
        const apiKey = process.env.ANDROID_SMS_API_KEY || '';
        
        const headers = { 'Content-Type': 'application/json' };
        if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

        const res = await fetch(gatewayUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            phone: cleanPhone,
            number: cleanPhone,
            message: message,
            text: message
          })
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || data.message || `Android SIM Gateway returned HTTP ${res.status}`);
        }
        return { success: true, messageId: data.id || genId('sms-android'), provider: 'Android_SIM_Gateway' };
      } catch (err) {
        console.error('[SMSService:AndroidGateway Error]', err.message);
        throw err;
      }
    }

    // 4. MSG91 Enterprise Telecom Route
    if (process.env.MSG91_AUTH_KEY) {
      try {
        const templateId = process.env.MSG91_TEMPLATE_ID;
        const res = await fetch('https://control.msg91.com/api/v5/flow/', {
          method: 'POST',
          headers: {
            'authkey': process.env.MSG91_AUTH_KEY,
            'content-type': 'application/json'
          },
          body: JSON.stringify({
            template_id: templateId,
            short_url: '0',
            recipients: [{ mobiles: cleanPhone, message }]
          })
        });
        const data = await res.json();
        if (!res.ok || data.type === 'error') {
          throw new Error(data.message || 'MSG91 dispatch failed');
        }
        return { success: true, messageId: data.request_id || genId('sms-msg91'), provider: 'MSG91' };
      } catch (err) {
        console.error('[SMSService:MSG91 Error]', err.message);
        throw err;
      }
    }

    // 5. Generic Custom HTTP SMS Gateway
    if (process.env.CUSTOM_SMS_GATEWAY_URL) {
      try {
        const res = await fetch(process.env.CUSTOM_SMS_GATEWAY_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ to: cleanPhone, message })
        });
        const data = await res.json().catch(() => ({}));
        return { success: true, messageId: data.id || genId('sms-custom'), provider: 'Custom_Gateway' };
      } catch (err) {
        console.error('[SMSService:CustomGateway Error]', err.message);
        throw err;
      }
    }

    // 6. Real-Time SMS Sandbox Simulator (Active when no provider credentials exist in .env)
    if (SMSService.isSimulatorEnabled()) {
      const simMsgId = genId('sms-sim');
      console.log(`[SMSService:Simulator] Real-time SMS dispatched to +${cleanPhone}: "${message}"`);
      return { success: true, messageId: simMsgId, provider: 'SMS_Simulator' };
    }

    throw new Error('No SMS provider configured. Set FAST2SMS_API_KEY, TWILIO_ACCOUNT_SID, or ANDROID_SMS_GATEWAY_URL in .env');
  }

  // Persistent 6-Digit OTP Generator (CSPRNG)
  static async generateOTP({ identifier, channel = 'sms', purpose = 'Account Verification', orgId = 'org-primary' }) {
    const crypto = require('crypto');
    const cleanId = identifier.trim();
    const pin = String(crypto.randomInt(100000, 1000000));
    const otpId = genId('otp');
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString(); // 10 minutes

    // Invalidate prior active OTPs for this identifier
    db.prepare(`
      UPDATE otps 
      SET expires_at = ? 
      WHERE identifier = ? AND verified_at IS NULL AND organization_id = ?
    `).run(now, cleanId, orgId);

    // Insert persistent OTP record
    db.prepare(`
      INSERT INTO otps (id, organization_id, identifier, channel, pin, purpose, attempts, max_attempts, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, 5, ?, ?)
    `).run(otpId, orgId, cleanId, channel, pin, purpose, expiresAt, now);

    if (process.env.NODE_ENV !== 'production') {
      console.log(`[SMSService:OTP] Generated 6-Digit OTP for ${cleanId} (Purpose: ${purpose})`);
    }

    return {
      otpId,
      pin,
      expiresAt
    };
  }

  // Persistent 6-Digit OTP Validator (Constant-Time Comparison)
  static verifyOTP({ identifier, pin, orgId = 'org-primary' }) {
    const crypto = require('crypto');
    const cleanId = identifier.trim();
    const inputPin = String(pin).trim();
    const now = new Date().toISOString();

    const record = db.prepare(`
      SELECT * FROM otps 
      WHERE identifier = ? AND organization_id = ? AND verified_at IS NULL AND expires_at > ?
      ORDER BY created_at DESC LIMIT 1
    `).get(cleanId, orgId, now);

    if (!record) {
      return { verified: false, error: 'No active or valid OTP found for this identifier' };
    }

    if (record.attempts >= record.max_attempts) {
      return { verified: false, error: 'Maximum verification attempts exceeded. Please request a new code.' };
    }

    // Increment attempts
    db.prepare('UPDATE otps SET attempts = attempts + 1 WHERE id = ?').run(record.id);

    const a = Buffer.from(String(record.pin));
    const b = Buffer.from(inputPin);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      db.prepare('UPDATE otps SET verified_at = ? WHERE id = ?').run(now, record.id);
      return { verified: true, message: 'OTP verified successfully' };
    }

    const remaining = record.max_attempts - (record.attempts + 1);
    return { verified: false, error: `Invalid verification PIN code. (${remaining} attempts remaining)` };
  }
}

module.exports = SMSService;
