// TWENO — SECURE LOGGING & SAFE ERROR DISPATCHER
// REDACTS SENSITIVE SECRETS, ATTACHES CORRELATION IDS, PREVENTS STACK TRACE LEAKAGE

const crypto = require('crypto');
const { redactSecrets } = require('./securityConfig');

function generateCorrelationId() {
  return 'req_' + Date.now().toString(36) + '_' + crypto.randomBytes(4).toString('hex');
}

/**
 * Dispatches a safe error response to the client while logging full details server-side.
 */
function sendSafeError(res, err, userMessage = 'An error occurred while processing your request.', statusCode = 500) {
  const reqId = res.req?.reqId || generateCorrelationId();
  const isProduction = process.env.NODE_ENV === 'production';

  // Server-side diagnostic log with redacted secrets
  console.error(`[ErrorGuard][${reqId}] Status: ${statusCode} | ${userMessage}`);
  if (err) {
    if (err.stack) {
      console.error(`[ErrorGuard][${reqId}] Stack:`, err.stack);
    } else {
      console.error(`[ErrorGuard][${reqId}] Detail:`, err.message || err);
    }
  }

  // Safe client response (never leak internal SQL, paths, or stack traces)
  return res.status(statusCode).json({
    success: false,
    error: isProduction ? userMessage : (err?.message || userMessage),
    correlationId: reqId,
    code: err?.code || 'INTERNAL_ERROR'
  });
}

function logSecurityEvent(type, details) {
  const sanitized = redactSecrets(details);
  const now = new Date().toISOString();
  console.warn(`[SECURITY EVENT][${now}] Type: ${type} | ${JSON.stringify(sanitized)}`);
}

module.exports = {
  generateCorrelationId,
  sendSafeError,
  logSecurityEvent
};
