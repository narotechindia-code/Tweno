# Changelog

All notable changes to TWENO are documented in this file.

## [1.1.0] — 2026-12-28

### New Channels
- Added multi-tenant **Telegram** support (`server/services/telegramService.js`, `server/routes/telegram.js`) with outbound text/media/inline buttons, constant-time secret verification, and live incoming messages.
- Added multi-tenant **Discord** support (`server/services/discordService.js`, `server/routes/discord.js`) with outbound DMs/channel messages/buttons/embeds, native Node.js Ed25519 signature verification over `req.rawBody`, and optional zero-dependency live Gateway WebSocket listener for DMs and support channels.
- Added `telegram_enabled`, `discord_enabled`, `telegram_display_name`, `discord_display_name`, `telegram_chat_id`, `discord_user_id`, and `discord_channel_id` schema columns and indexes in `server/database/db.js`.
- Wired Telegram and Discord across `settings.js`, `conversations.js`, `automationEngine.js`, `campaignWorker.js`, `analytics.js`, `publicMarketing.js`, `admin.js`, `auth.js`, `developer.js`, and `servicesHub.js`.
- Redacted Telegram/Discord bot keys in `securityConfig.js` and preserved masked keys on settings updates.

### Clean Experience & Public Website
- Updated the public website and Downloads page to showcase all 5 channels (WhatsApp, Telegram, Discord, Email, SMS) with zero technical/developer jargon.
- Replaced remaining technical terms (`webhooks`, `REST API`) in user-facing HTML (`public/index.html`, `public/marketing/index.html`) with plain business wording.

## [1.0.0] — 2026-12-28 (Open Source Business Edition)

### Security & Hardening
- Removed test-header (`x-internal-test` / `x-test-mode`) and client-boolean (`is_robot_verified`) authentication/captcha bypasses from `server/routes/login.js`.
- Replaced `Math.random()` OTP generation with `crypto.randomInt()` and added SHA-256 OTP hashing with constant-time comparison across login and SMS OTP services.
- Closed cross-tenant SQL injection bypass in `server/routes/ai.js` by unconditionally wrapping queries in parameterized `organization_id = ?` subqueries and blocking comments, semicolons, joins, and nested subqueries.
- Fixed cross-tenant bulk tag injection in `server/routes/customers.js` and added ID count/type limits on bulk actions across customers and campaigns.
- Fixed CORS substring matching vulnerability in `server/app.js` to enforce exact origin allowlists.
- Hardened SSRF protection in `server/utils/safeFetch.js` to validate all DNS records, block CGNAT/multicast/reserved ranges, manually validate HTTP redirects, and enforce `maxResponseSizeBytes`.
- Enforced fail-closed `META_VERIFY_TOKEN` checks and shared-secret authentication on inbound webhooks (`webhooks.js`, `whatsapp.js`) and Shopify integration endpoints (`integrations.js`).
- Enforced extension allowlist and magic-byte matching in `server/utils/fileValidator.js`.
- Prevented TOTP secret disclosure on enabled 2FA accounts and added email uniqueness validation on profile updates (`server/routes/auth.js`).
- Fixed API key permissions failing open on invalid JSON and checked key active status/expiry on private media downloads.
- Hardened `server/routes/firmwareRoutes.js` archive exporter/updater with expanded secret scanning, accurate manifest counts, CRC/size limits, and containment checks.
- Restricted infrastructure and tunnel routes in `server/routes/servicesHub.js` to Admin/Super Admin roles.

### Bug Fixes (Fresh Open-Source Installs)
- Added missing `auth_login_otps` and `auth_sessions` tables and missing columns (`users`, `media`, `system_settings`) in `server/database/db.js`.
- Fixed `POST /api/v1/ai/knowledge` column mismatch (`tags`, `status`).
- Fixed `UPDATE api_keys SET status = 'expired'` SQL string quoting bug in `server/middleware/auth.js`.
- Fixed `process.env.PORT` being ignored in `server/app.js` and fixed malformed URI crashes via safe decoding.
- Fixed `jwtSecret.js` silent 0-row update when `system_settings` has no `org-primary` row yet.
- Fixed `server/routes/otp.js` reporting `dispatched: true` when no SMS/email provider is configured.
- Fixed `server/routes/publicMarketing.js` `req.url` mutation, `Date.now()` ID collisions, and unbounded rate-limit map growth.
- Fixed `server/routes/whatsapp.js` `targetMediaUrl` scoping and replaced fake latency fallback in `servicesHub.js`.
- Updated `docker-compose.yml` and `.env.example` to remove weak hardcoded defaults and align ports (`4000`).
- Added `ADMIN_EMAIL` / `ADMIN_PASSWORD` bootstrap support in `server/database/init-system.js`.

### Open Source Release & Website
- Added minimalist white-theme public download website (`site/index.html`) and GitHub Releases page (`site/releases.html`).
- Added GitHub Actions workflows for GitHub Pages deployment, automated clean source releases, and CI checks.
- Added zero-secret release packager (`scripts/build-open-source-release.py`) generating `.zip`, `.tar.gz`, `SHA256SUMS.txt`, and `RELEASE_MANIFEST.json`.
