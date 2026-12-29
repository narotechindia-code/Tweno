// TWENO — PUBLIC OTP ENGINE API
// PERSISTENT 6-DIGIT MULTI-CHANNEL OTP GENERATION, ATTEMPT LIMITS & VERIFICATION

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { logAudit, requirePermission } = require('../middleware/auth');
const { otpLimiter } = require('../utils/rateLimiters');
const { sendSafeError } = require('../utils/logger');
const SMSService = require('../services/smsService');
const EmailService = require('../services/emailService');

// 1. Generate 6-Digit Persistent OTP
router.post('/generate', otpLimiter, requirePermission('otp.generate'), async (req, res) => {
  const orgId = req.organizationId;
  const { identifier, phone, email, channel = 'sms', purpose = 'Authentication' } = req.body;
  const targetId = (identifier || phone || email || '').trim();

  if (!targetId) {
    return res.status(400).json({ success: false, error: 'Identifier (phone or email) is required' });
  }

  const cleanId = channel === 'sms' ? targetId.replace(/[^0-9]/g, '') : targetId.toLowerCase();

  try {
    const otpData = await SMSService.generateOTP({
      identifier: cleanId,
      channel,
      purpose,
      orgId
    });

    let dispatchSuccess = false;
    let dispatchError = null;

    if (channel === 'email' && cleanId.includes('@')) {
      try {
        await EmailService.sendOTPEmail({ to: cleanId, code: otpData.pin, purpose });
        dispatchSuccess = true;
      } catch (err) {
        dispatchError = err.message;
      }
    } else if (channel === 'sms' && SMSService.isConfigured()) {
      try {
        await SMSService.sendSMS({ to: cleanId, message: `Your verification code is ${otpData.pin}. Valid for 10 minutes.` });
        dispatchSuccess = true;
      } catch (err) {
        dispatchError = err.message;
      }
    } else {
      // No external gateway configured for this channel
      dispatchSuccess = false;
      dispatchError = `No ${channel.toUpperCase()} delivery provider is configured.`;
    }

    logAudit(req, 'GENERATE_API', 'OTP', cleanId, `Generated OTP for ${cleanId} via ${channel}`);

    res.status(201).json({
      success: true,
      message: `OTP generated for ${cleanId} (${channel})`,
      otpId: otpData.otpId,
      channel,
      expiresAt: otpData.expiresAt,
      dispatched: dispatchSuccess,
      dispatchError: dispatchError || undefined
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to generate OTP', 500);
  }
});

// 2. Verify 6-Digit OTP
router.post('/verify', otpLimiter, requirePermission('otp.verify'), (req, res) => {
  const orgId = req.organizationId;
  const { identifier, phone, email, pin, code } = req.body;

  const targetId = (identifier || phone || email || '').trim();
  const inputPin = pin || code;

  if (!targetId || !inputPin) {
    return res.status(400).json({ success: false, error: 'Identifier (phone/email) and PIN code are required' });
  }

  const cleanId = targetId.includes('@') ? targetId.toLowerCase() : targetId.replace(/[^0-9]/g, '');

  try {
    const result = SMSService.verifyOTP({
      identifier: cleanId,
      pin: inputPin,
      orgId
    });

    if (result.verified) {
      logAudit(req, 'VERIFY_API', 'OTP', cleanId, `Successfully verified OTP for ${cleanId}`);
      return res.json({
        success: true,
        verified: true,
        message: 'OTP verified successfully'
      });
    }

    res.status(400).json({
      success: false,
      verified: false,
      error: result.error || 'Invalid OTP code'
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to verify OTP', 500);
  }
});

module.exports = router;
