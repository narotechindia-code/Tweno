# TWENO — Open Source Multi-Tenant Omnichannel Platform & CRM

[![Node.js](https://img.shields.io/badge/Node.js-18%2B%20(22%2B%20recommended)-111111.svg?style=flat-square)](https://nodejs.org)
[![Express](https://img.shields.io/badge/Express-4.21-111111.svg?style=flat-square)](https://expressjs.com)
[![Docker](https://img.shields.io/badge/Docker-Ready-111111.svg?style=flat-square)](https://www.docker.com)
[![License: ISC](https://img.shields.io/badge/License-ISC-111111.svg?style=flat-square)](LICENSE)

**TWENO** is a self-hosted, open-source, multi-tenant customer engagement platform and CRM. It unifies WhatsApp (self-hosted WAHA & Meta Official Cloud API), Email (SMTP), SMS gateways (Fast2SMS / Twilio / custom HTTP), visual chatbot flows, event-driven automations, and KnowBot RAG AI in a single lightweight workspace.

> **Zero-Secret Release Guarantee:** All release archives are automatically scanned and stripped of `.env` files, SQLite databases, uploaded media, WhatsApp sessions, cloud tunnel configs, and credentials.

---

## Downloads & Releases

- **Public Download Site:** `site/index.html` (ready for GitHub Pages)
- **Releases Page:** `site/releases.html` (connects to GitHub Releases API + bundled manifest)
- **Build Clean Release Archives:** `npm run release:build` (outputs `.zip`, `.tar.gz`, `SHA256SUMS.txt`, and `RELEASE_MANIFEST.json` into `release/`)

---

## Key Capabilities

- **Omnichannel Unified Inbox:** Multi-agent conversations across WhatsApp, Email, and SMS.
- **Native FlowEngine (`server/services/flowEngine.js`):** Visual chatbot state machine with variables, delays, condition branching, working hours, webhooks, AI blocks, and human handoff.
- **Native AutomationEngine (`server/services/automationEngine.js`):** Event-driven lifecycle triggers with multi-channel actions.
- **Customer 360 & Orders:** Profiles, tags, custom fields, notes, CSV import/export, and order tracking.
- **Multi-Tenant Isolation & RBAC:** Organization-scoped parameterized queries, role-based access control (`Super Admin`, `Admin`, `Support Agent`, `Viewer`), and JWT + 2FA authentication.
- **KnowBot RAG Engine:** Document ingestion and retrieval for AI assistants.
- **Hardened Security Layer:** Server-verified captcha, hashed OTPs, strict CORS allowlists, SSRF-guarded HTTP client with redirect validation, allowlisted magic-byte uploads, and fail-closed production secret checks.
- **Clean Source Exporter:** Built-in zero-secret source exporter with automated secret scanning and SHA-256 verification.

---

## Quick Start

### 1. Prerequisites
- **Node.js** 18+ (22+ recommended for built-in `node:sqlite`)
- **Docker Desktop** (optional, for WAHA WhatsApp Gateway and Activepieces)

### 2. Install & Configure
```bash
# Install dependencies
npm install

# Create your local environment file
cp .env.example .env
```

Edit `.env` and set strong random values for:
- `JWT_SECRET` (at least 32 characters)
- `ADMIN_EMAIL` & `ADMIN_PASSWORD` (used for initial Super Admin bootstrap)
- `META_VERIFY_TOKEN`, `WEBHOOK_INGEST_SECRET`, `WAHA_WEBHOOK_SECRET`, `SHOPIFY_WEBHOOK_SECRET`
- Optional gateway credentials (`WAHA_API_KEY`, `SMTP_*`, `NVIDIA_API_KEY`, `FAST2SMS_API_KEY`, etc.)

### 3. Initialize Database & Run
```bash
# Initialize fresh database & bootstrap Super Admin account
npm run seed

# Start TWENO server (default http://localhost:4000)
npm start
```

### 4. Optional Docker Services
```bash
docker compose up -d
```

- **TWENO CRM:** `http://localhost:4000/login`
- **WAHA Dashboard:** `http://localhost:3000/dashboard`
- **Activepieces Studio (optional):** `http://localhost:8080`

---

## Publishing to GitHub Pages & Releases

1. Create a GitHub repository and push this code (`.gitignore` already excludes `.env`, `data/`, `.cloudflared/`, `activepieces_data/`, `backups/`, and `release/`).
2. Set your `owner` and `repo` once in `site/assets/config.js`.
3. In GitHub **Settings → Pages**, set **Source** to **GitHub Actions**.
4. Push a version tag to trigger an automated clean-source GitHub Release:
   ```bash
   git tag v1.0.0
   git push origin v1.0.0
   ```

The workflows in `.github/workflows/` automatically handle:
- `pages.yml` — deploys `site/` to GitHub Pages
- `release.yml` — builds and secret-scans `.zip` & `.tar.gz` archives + `SHA256SUMS.txt` and attaches them to the GitHub Release
- `ci.yml` — verifies syntax, security checks, and clean release build on every push/PR

---

## Security & Documentation

- [SECURITY.md](SECURITY.md) — Vulnerability reporting and production checklist
- [CHANGELOG.md](CHANGELOG.md) — Release history and security/bug fixes
- [CONTRIBUTING.md](CONTRIBUTING.md) — Contribution guidelines
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Technical architecture
- [docs/BUSINESS_CONFIG.md](docs/BUSINESS_CONFIG.md) — Business configuration guide
- [TROUBLESHOOTING.md](TROUBLESHOOTING.md) — Diagnostics runbook

---

## License

[ISC License](LICENSE). Copyright (c) 2026 TWENO Contributors.
