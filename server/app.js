const express = require('express');
const cors = require('cors');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const { validateSecurityConfig } = require('./utils/securityConfig');
validateSecurityConfig();

const { authMiddleware } = require('./middleware/auth');
const { sendSafeError, generateCorrelationId } = require('./utils/logger');
const { authLimiter } = require('./utils/rateLimiters');

// Route imports
const { router: loginRoutes } = require('./routes/login');
const authRoutes = require('./routes/auth');
const statsRoutes = require('./routes/stats');
const customersRoutes = require('./routes/customers');
const ordersRoutes = require('./routes/orders');
const conversationsRoutes = require('./routes/conversations');
const whatsappRoutes = require('./routes/whatsapp');
const emailRoutes = require('./routes/email');
const smsRoutes = require('./routes/sms');
const campaignsRoutes = require('./routes/campaigns');
const automationsRoutes = require('./routes/automations');
const developerRoutes = require('./routes/developer');
const adminRoutes = require('./routes/admin');
const aiRoutes = require('./routes/ai');
const flowsRoutes = require('./routes/flows');
const settingsRoutes = require('./routes/settings');
const mediaRoutes = require('./routes/media');
const messagesRoutes = require('./routes/messages');
const otpRoutes = require('./routes/otp');
const broadcastsRoutes = require('./routes/broadcasts');
const webhooksRoutes = require('./routes/webhooks');
const publicMarketingRoutes = require('./routes/publicMarketing');
const servicesRoutes = require('./routes/servicesHub');
const storageRoutes = require('./routes/storageStores');
const formsRoutes = require('./routes/forms');
const emailTemplatesRoutes = require('./routes/emailTemplates');
const sequencesRoutes = require('./routes/sequences');
const quickRepliesRoutes = require('./routes/quickReplies');
const teamsRoutes = require('./routes/teams');
const knowbotRoutes = require('./routes/knowbot');
const integrationsRoutes = require('./routes/integrations');
const templatesRoutes = require('./routes/templates');
const analyticsRoutes = require('./routes/analytics');
const firmwareRoutes = require('./routes/firmwareRoutes');
const telegramRoutes = require('./routes/telegram');
const discordRoutes = require('./routes/discord');
const SequenceWorker = require('./services/sequenceWorker');
const DiscordService = require('./services/discordService');
const urlHelper = require('./services/urlHelper');

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.CRM_PORT || process.env.PORT) || 4000;
const isProduction = process.env.NODE_ENV === 'production';

function safeDecodeURIComponent(value) {
  try {
    return decodeURIComponent(value);
  } catch (e) {
    return null;
  }
}

function getHostnameFromUrl(urlStr) {
  if (!urlStr) return '';
  try {
    return new URL(urlStr).hostname.toLowerCase();
  } catch (e) {
    return '';
  }
}

function getOriginFromUrl(urlStr) {
  if (!urlStr) return '';
  try {
    return new URL(urlStr).origin;
  } catch (e) {
    return '';
  }
}

const PUBLIC_APP_ORIGIN = getOriginFromUrl(process.env.PUBLIC_APP_URL);
const PUBLIC_API_ORIGIN = getOriginFromUrl(process.env.PUBLIC_API_URL);
const PUBLIC_WEBHOOK_ORIGIN = getOriginFromUrl(process.env.PUBLIC_WEBHOOK_URL);
const PUBLIC_API_HOST = getHostnameFromUrl(process.env.PUBLIC_API_URL);
const PUBLIC_WEBHOOK_HOST = getHostnameFromUrl(process.env.PUBLIC_WEBHOOK_URL);
const EXTRA_CONNECT_ORIGINS = [PUBLIC_APP_ORIGIN, PUBLIC_API_ORIGIN, PUBLIC_WEBHOOK_ORIGIN]
  .filter(Boolean)
  .join(' ');

// ── Correlation ID & Request Context Middleware ───────────────────────────
app.use((req, res, next) => {
  req.reqId = req.headers['x-request-id'] || generateCorrelationId();
  res.setHeader('X-Request-Id', req.reqId);
  next();
});

// ── HTTPS Redirect (production behind reverse proxy / Cloudflare Tunnel) ──
app.use((req, res, next) => {
  const proto = req.headers['x-forwarded-proto'];
  if (isProduction && proto && proto.split(',')[0].trim() === 'http') {
    const safeHost = (req.get('host') || '').replace(/[\r\n]/g, '');
    if (safeHost && !safeHost.startsWith('localhost') && !safeHost.startsWith('127.0.0.1')) {
      return res.redirect(301, 'https://' + safeHost + req.originalUrl);
    }
  }
  next();
});

// ── Sensitive File Blocking Middleware (Protects SQLite DB, .env, keys) ───
const SENSITIVE_STATIC_PATTERNS = [
  /\.sqlite/i, /\.sqlite-wal/i, /\.sqlite-shm/i, /\.db$/i,
  /\.env/i, /\.pem$/i, /\.key$/i, /\.cert$/i, /\.bak$/i,
  /\/sessions\//i, /\/backups\//i, /\/node_modules\//i,
  /\/\.cloudflared\//i, /\/activepieces_data\//i, /\/\.git\//i
];

app.use((req, res, next) => {
  const decoded = safeDecodeURIComponent(req.path);
  if (decoded === null) {
    return res.status(400).json({
      success: false,
      error: 'Bad Request: Malformed URL encoding.',
      code: 'MALFORMED_URI'
    });
  }
  const reqPath = decoded.toLowerCase();
  for (const pattern of SENSITIVE_STATIC_PATTERNS) {
    if (pattern.test(reqPath)) {
      return res.status(403).json({
        success: false,
        error: 'Access Forbidden: Requested resource is protected.',
        code: 'FORBIDDEN_FILE'
      });
    }
  }
  next();
});

// ── Security Headers & Content Security Policy ────────────────────────────
app.use((req, res, next) => {
  const host = (req.get('host') || '').toLowerCase();
  const pathReq = req.path.toLowerCase();

  const crmBases = [
    '/app', '/crm', '/home', '/inbox', '/ai-chat', '/aichat', '/ai',
    '/whatsapp', '/email', '/sms', '/customers', '/clients', '/clientdata',
    '/orders', '/campaigns', '/media', '/automations', '/analytics',
    '/developer', '/admin', '/settings', '/server', '/services', '/storage'
  ];
  const isCrmSpa = (
    host.startsWith('app.') ||
    crmBases.some(base => pathReq === base || pathReq.startsWith(base + '/'))
  );

  const connectSrc = `connect-src 'self'${EXTRA_CONNECT_ORIGINS ? ' ' + EXTRA_CONNECT_ORIGINS : ''} https://cloudflareinsights.com https://api.qrserver.com wss: ws:`;

  const strictCSP = [
    "default-src 'self'",
    "script-src 'self' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://static.cloudflareinsights.com https://fonts.googleapis.com",
    "style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://fonts.googleapis.com https://fonts.gstatic.com",
    "font-src 'self' https://cdnjs.cloudflare.com https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https: http:",
    connectSrc,
    "media-src 'self' blob: data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join('; ');

  const crmCSP = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://static.cloudflareinsights.com https://fonts.googleapis.com",
    "style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://fonts.googleapis.com https://fonts.gstatic.com",
    "font-src 'self' https://cdnjs.cloudflare.com https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https: http:",
    connectSrc,
    "media-src 'self' blob: data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join('; ');

  res.setHeader('Content-Security-Policy', isCrmSpa ? crmCSP : strictCSP);
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.removeHeader('X-Powered-By');

  next();
});

// ── Global Network Bandwidth & Server Telemetry Middleware ───────────────────
global.__telemetry = global.__telemetry || {
  serverStartTime: Date.now(),
  bytesReceived: 0,
  bytesSent: 0,
  requestCount: 0
};

app.use((req, res, next) => {
  const reqSize = Number(req.headers['content-length']) || 0;
  global.__telemetry.bytesReceived += reqSize;
  global.__telemetry.requestCount++;

  const origWrite = res.write;
  const origEnd = res.end;
  let resSize = 0;

  res.write = function (chunk, ...args) {
    if (chunk) resSize += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(chunk);
    return origWrite.apply(res, [chunk, ...args]);
  };

  res.end = function (chunk, ...args) {
    if (chunk) resSize += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(chunk);
    global.__telemetry.bytesSent += resSize;
    return origEnd.apply(res, [chunk, ...args]);
  };

  next();
});

  // Enforce strict origin allowlist (avoid substring matching such as origin.includes('example.com'))
  const ALLOWED_ORIGINS = (
    process.env.ALLOWED_ORIGINS ||
    'http://localhost:4000,http://localhost:3000,http://127.0.0.1:4000'
  ).split(',').map(o => o.trim().replace(/\/+$/, '')).filter(Boolean);

  if (process.env.PUBLIC_APP_URL) ALLOWED_ORIGINS.push(process.env.PUBLIC_APP_URL.trim().replace(/\/+$/, ''));
  if (process.env.PUBLIC_API_URL) ALLOWED_ORIGINS.push(process.env.PUBLIC_API_URL.trim().replace(/\/+$/, ''));

const allowedOriginSet = new Set(ALLOWED_ORIGINS);

app.use(cors({
  origin: (origin, callback) => {
    // Allow non-browser requests (Postman, curl, backend microservices, mobile apps)
    if (!origin) return callback(null, true);
    const normalized = origin.replace(/\/+$/, '');
    if (allowedOriginSet.has(normalized)) {
      return callback(null, true);
    }
    // Allow loopback origins during local development only
    if (!isProduction) {
      try {
        const parsed = new URL(normalized);
        if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
          return callback(null, true);
        }
      } catch (e) {}
    }
    // Cleanly reject unknown cross-origins without throwing unhandled server exceptions
    return callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-API-Key', 'X-Organization-Id', 'X-Request-Id']
}));

// ── Reverse Proxy / Cloudflare Ingress Subdomain Routing (api.* & hooks.*) ─
app.use((req, res, next) => {
  const host = (req.get('host') || '').split(':')[0].toLowerCase();
  const docsBase = PUBLIC_APP_ORIGIN || `http://localhost:${PORT}`;

  // 1. Dedicated API Subdomain (e.g. api.your-domain.com)
  if ((PUBLIC_API_HOST && host === PUBLIC_API_HOST) || host.startsWith('api.')) {
    if (req.path === '/' || req.path === '') {
      return res.json({
        success: true,
        service: 'TWENO Public Developer & Business API',
        version: '1.0.0',
        status: 'ONLINE',
        documentation: `${docsBase}/developers`,
        endpoints: {
          ping: '/api/v1/public/ping',
          auth: '/api/v1/auth',
          customers: '/api/v1/customers',
          orders: '/api/v1/orders',
          messages: '/api/v1/messages',
          broadcasts: '/api/v1/broadcasts',
          flows: '/api/v1/flows',
          campaigns: '/api/v1/campaigns',
          developer: '/api/v1/developer'
        }
      });
    }
    // Auto-prefix /v1/... to /api/v1/...
    if (req.url.startsWith('/v1/')) {
      req.url = '/api' + req.url;
    } else if (!req.url.startsWith('/api/') && !req.url.startsWith('/webhooks/')) {
      req.url = '/api/v1' + req.url;
    }
  }

  // 2. Dedicated Webhooks Subdomain (e.g. hooks.your-domain.com)
  if ((PUBLIC_WEBHOOK_HOST && host === PUBLIC_WEBHOOK_HOST) || host.startsWith('hooks.')) {
    if (req.path === '/' || req.path === '') {
      return res.json({
        success: true,
        gateway: 'TWENO Webhook Ingress Gateway',
        status: 'ACTIVE',
        handshake: 'ESTABLISHED',
        routes: {
          whatsapp_webhook: '/api/v1/whatsapp/webhook',
          inbound_webhook: '/api/v1/webhooks/inbound'
        }
      });
    }
    if (req.url === '/whatsapp' || req.url === '/waha') {
      req.url = '/api/v1/whatsapp/webhook';
    }
  }

  next();
});

app.use(express.json({
  limit: '50mb',
  verify: (req, res, buf) => {
    if (req.originalUrl && req.originalUrl.includes('/discord/interactions')) {
      req.rawBody = buf;
    }
  }
}));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Static frontend assets
const publicPath = path.join(__dirname, '../public');

// Force no-cache for JS scripts so browser always fetches the latest version
app.use('/scripts', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  next();
});

app.use(express.static(publicPath, { index: false }));

// Public Inquiries & Demo API (No auth required)
app.use(['/api/v1/public', '/api/public', '/api/leads'], publicMarketingRoutes);

// ── Login & Token Issuance (PUBLIC — no auth gate, protected with authLimiter) ──
app.use('/api/v1/login', loginRoutes);
app.use('/login', loginRoutes);

// Inbound & Public Webhook Route Mounts
app.use('/api/v1/webhooks', webhooksRoutes);
app.use('/webhooks', webhooksRoutes);

// Media Router (Protected & Public access controlled via router)
app.use('/api/v1/media', mediaRoutes);
app.use('/media', mediaRoutes);

// API v1 Standard Developer & Business Routes
app.use('/api/v1/auth', authMiddleware, authRoutes);
app.use('/api/v1/stats', authMiddleware, statsRoutes);
app.use('/api/v1/customers', authMiddleware, customersRoutes);
app.use('/api/v1/orders', authMiddleware, ordersRoutes);
app.use('/api/v1/messages', authMiddleware, messagesRoutes);
app.use('/api/v1/otp', authMiddleware, otpRoutes);
app.use('/api/v1/broadcasts', authMiddleware, broadcastsRoutes);
app.use('/api/v1/conversations', authMiddleware, conversationsRoutes);
app.use('/api/v1/whatsapp', whatsappRoutes);
app.use('/api/v1/telegram', telegramRoutes);
app.use('/api/v1/discord', discordRoutes);
app.use('/api/v1/flows', authMiddleware, flowsRoutes);
app.use('/api/v1/email/templates', authMiddleware, emailTemplatesRoutes);
app.use('/api/v1/email', authMiddleware, emailRoutes);
app.use('/api/v1/sms', authMiddleware, smsRoutes);
app.use('/api/v1/campaigns', authMiddleware, campaignsRoutes);
app.use('/api/v1/automations', authMiddleware, automationsRoutes);
app.use('/api/v1/forms', formsRoutes);
app.use('/api/v1/developer', authMiddleware, developerRoutes);
app.use('/api/v1/admin', authMiddleware, adminRoutes);
app.use('/api/v1/ai', authMiddleware, aiRoutes);
app.use('/api/v1/settings', authMiddleware, settingsRoutes);
app.use('/api/v1/services', authMiddleware, servicesRoutes);
app.use('/api/v1/storage', authMiddleware, storageRoutes);
app.use('/api/v1/sequences', authMiddleware, sequencesRoutes);
app.use('/api/v1/quick-replies', authMiddleware, quickRepliesRoutes);
app.use('/api/v1/teams', authMiddleware, teamsRoutes);
app.use('/api/v1/knowbot', authMiddleware, knowbotRoutes);
app.use('/api/v1/integrations', integrationsRoutes);
app.use('/api/v1/templates', authMiddleware, templatesRoutes);
app.use('/api/v1/analytics', authMiddleware, analyticsRoutes);
app.use('/api/v1/firmware', firmwareRoutes);
app.use('/firmware', firmwareRoutes);

// SEO: robots.txt
app.get('/robots.txt', (req, res) => {
  const baseUrl = urlHelper.getPublicAppUrl(req).replace(/\/+$/, '');
  res.type('text/plain');
  res.send(`User-agent: *
Allow: /
Allow: /features
Allow: /integrations
Allow: /solutions
Allow: /developers
Allow: /pricing
Disallow: /home
Disallow: /customers
Disallow: /campaigns
Disallow: /orders
Disallow: /admin
Disallow: /api/
Sitemap: ${baseUrl}/sitemap.xml
`);
});

// SEO: sitemap.xml
app.get('/sitemap.xml', (req, res) => {
  const baseUrl = urlHelper.getPublicAppUrl(req).replace(/\/+$/, '');
  const today = new Date().toISOString().slice(0, 10);
  const routes = [
    { path: '/', freq: 'daily', priority: '1.0' },
    { path: '/features', freq: 'weekly', priority: '0.9' },
    { path: '/integrations', freq: 'weekly', priority: '0.9' },
    { path: '/solutions', freq: 'weekly', priority: '0.8' },
    { path: '/developers', freq: 'weekly', priority: '0.8' },
    { path: '/pricing', freq: 'weekly', priority: '0.8' }
  ];
  res.type('application/xml');
  res.send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${routes.map(r => `  <url>
    <loc>${baseUrl}${r.path}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${r.freq}</changefreq>
    <priority>${r.priority}</priority>
  </url>`).join('\n')}
</urlset>`);
});

// Clean URL Route Fallback (Public Marketing Website vs. Authenticated CRM)
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/') || req.path.startsWith('/webhooks/')) {
    return res.status(404).json({ success: false, error: 'Endpoint not found' });
  }

  const host = req.get('host') || '';
  const decodedPathRaw = safeDecodeURIComponent(req.path);
  if (decodedPathRaw === null) {
    return res.status(400).json({ success: false, error: 'Malformed URL encoding' });
  }
  const decodedPath = decodedPathRaw.toLowerCase();
  const normalizedPath = decodedPath.replace(/\s+/g, '-');

  // Explicit public marketing paths
  if (
    normalizedPath === '/' ||
    normalizedPath === '/features' ||
    normalizedPath === '/platform' ||
    normalizedPath === '/channels' ||
    normalizedPath === '/solutions' ||
    normalizedPath === '/developers' ||
    normalizedPath === '/pricing' ||
    normalizedPath === '/contact' ||
    normalizedPath === '/faq' ||
    normalizedPath === '/terms' ||
    normalizedPath === '/privacy' ||
    normalizedPath.startsWith('/marketing')
  ) {
    return res.sendFile(path.join(publicPath, 'marketing', 'index.html'));
  }

  // Login page — standalone
  if (normalizedPath === '/login' || normalizedPath === '/signin') {
    return res.sendFile(path.join(publicPath, 'login.html'));
  }

  const crmBases = [
    '/app', '/crm', '/home', '/inbox', '/ai-chat', '/aichat', '/ai',
    '/whatsapp', '/email', '/sms', '/customers', '/clients', '/clientdata',
    '/orders', '/campaigns', '/media', '/automations', '/analytics',
    '/developer', '/admin', '/settings', '/server', '/services', '/storage'
  ];

  const isCrmRoute = (
    host.startsWith('app.') ||
    crmBases.some(base => normalizedPath === base || normalizedPath.startsWith(base + '/')) ||
    decodedPath.includes('chat') ||
    decodedPath.includes('client') ||
    decodedPath.includes('service') ||
    decodedPath.includes('storage')
  );

  if (isCrmRoute) {
    return res.sendFile(path.join(publicPath, 'index.html'));
  }

  // Default to Public Marketing Website
  return res.sendFile(path.join(publicPath, 'marketing', 'index.html'));
});

// ── Global Error Handling Middleware (Catches unhandled errors safely) ────
app.use((err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }
  sendSafeError(res, err, 'An unexpected server error occurred.', err.status || 500);
});

// Process Level Error Guardians
process.on('uncaughtException', (err) => {
  console.error('[Process:UncaughtException]', err.message, err.stack);
  if (isProduction) {
    // Allow container/orchestrator to restart cleanly instead of serving in corrupted state
    process.exit(1);
  }
});

process.on('unhandledRejection', (reason) => {
  console.error('[Process:UnhandledRejection]', reason);
});

// Start Server
if (require.main === module) {
  const CampaignWorker = require('./services/campaignWorker');
  const SessionTimeoutWorker = require('./services/sessionTimeoutWorker');
  app.listen(PORT, () => {
    console.log(`======================================================`);
    console.log(`TWENO — MULTI-TENANT SAAS ONLINE`);
    console.log(`Local Origin:   http://localhost:${PORT}/home`);
    console.log(`Public App:     ${urlHelper.getPublicAppUrl()}`);
    console.log(`Public API:     ${urlHelper.getApiBaseUrl()}`);
    console.log(`Public Webhook: ${urlHelper.getPublicWebhookUrl()}`);
    console.log(`======================================================`);
    CampaignWorker.start(10000);
    SessionTimeoutWorker.start(15000);
    SequenceWorker.start(30000);
    DiscordService.startGatewayForConfiguredOrgs();
  });
}

module.exports = app;
