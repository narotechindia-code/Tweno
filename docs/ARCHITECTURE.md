# TWENO CRM — SYSTEM ARCHITECTURE & TECHNICAL SPECIFICATION

## 1. High-Level Architecture Overview

**TWENO** is a modern, production-grade omnichannel customer engagement platform and CRM. It unifies WhatsApp (WAHA Gateway & Meta Official Cloud API), Email Hub (Zoho SMTP/IMAP), SMS Gateways (MSG91 / Fast2SMS), visual chatbot workflows, event-driven automations, Customer 360 context, and AI intelligence into a cohesive workspace.

```mermaid
flowchart TD
    subgraph Clients ["Customer Channels"]
        WA["WhatsApp Mobile / Web\n(WAHA / Meta Cloud API)"]
        EM["Email Client\n(Zoho / SMTP Relay)"]
        SMS["SMS Mobile Phone\n(MSG91 / Fast2SMS)"]
    end

    subgraph Core ["TWENO Enterprise CRM (Port 4000)"]
        Router["Express Omnichannel Router & API Gateway"]
        Auth["Multi-Tenant Isolation & RBAC Engine"]
        DB[(SQLite Persistent Storage)]
        
        subgraph EngineLayer ["Core Engine & Workflow Layer"]
            FE["TWENO FlowEngine\n- Visual Chatbot State Machine\n- Delay Schedulers\n- Condition Nodes & Working Hours\n- Human Agent Escalation"]
            AE["TWENO AutomationEngine\n- Event-Driven Trigger Pipeline\n- Order & Customer Lifecycle Hooks\n- Webhook Dispatchers"]
            KB["KnowBot RAG Engine\n- Semantic Document Chunking\n- Knowledge Base Search"]
        end
    end

    subgraph AI ["AI Intelligence Providers"]
        NIM["NVIDIA NIM (Llama 3.1 8B/70B)"]
        OAI["OpenAI (GPT-4o / Assistants)"]
        GEM["Google AI Studio (Gemini 1.5)"]
    end

    subgraph External ["Optional External Integration Layer"]
        AP["Activepieces Studio (:8080)\n(No-Code Flows & 3rd-Party App Connectors)"]
    end

    WA -->|Inbound Webhook| Router
    EM -->|Inbound Webhook / IMAP| Router
    SMS -->|Inbound Webhook| Router
    
    Router --> Auth
    Auth --> DB
    Router --> FE
    Router --> AE
    FE --> KB
    FE --> NIM
    FE --> OAI
    FE --> GEM
    AE -->|Event Webhooks| AP
    Router -->|Outbound Dispatch| Clients
```

---

## 2. Component Responsibilities

### A. TWENO Native CRM & Omnichannel Inbox
- **Role:** Central workspace for multi-agent live chat, Customer 360 profiling, campaign broadcasting, order tracking, team queues, and role-based access control.
- **Port:** `4000` (Node.js Express / HTML5 Vanilla UI)
- **Database:** SQLite with WAL mode, parameterized multi-tenant queries, and automatic schema migrations.

### B. TWENO FlowEngine (`server/services/flowEngine.js`)
- **Role:** The **native visual chatbot engine** inside TWENO CRM.
- **Capabilities:**
  - Start / Message blocks with dynamic variable interpolation (`{{customer.name}}`, `{{order.id}}`).
  - Interactive buttons and list selectors.
  - Delay scheduling via persistent `flow_scheduled_jobs` background worker.
  - Smart condition evaluation (Regex, equality, contains, business working hours).
  - Webhook / REST API blocks with SSRF protection and JSONPath extraction.
  - AI completion blocks with fallback handlers.
  - Human agent handoff and round-robin team queue routing.

### C. TWENO AutomationEngine (`server/services/automationEngine.js`)
- **Role:** The **event-driven lifecycle automation pipeline**.
- **Capabilities:**
  - Triggers on business events: `customer_created`, `order_created`, `order_status_updated`, `form_submitted`, `ticket_created`.
  - Condition rule-set evaluation (order amounts, customer tags, delivery status).
  - Automated multi-channel actions: WhatsApp dispatch, Zoho email notifications, webhook webhooks, and team assignments.

### D. WhatsApp Gateways (WAHA & Meta Cloud API)
- **WAHA (WhatsApp HTTP API - Port 3000):** Self-hosted container managing session QR codes and bi-directional message routing with persistent token storage (`./sessions`).
- **Meta Official Cloud API:** Direct Graph API connection with approved WhatsApp business templates and green tick support.

### E. Activepieces (`activepieces/` - Port 8080)
- **Role:** **Optional external automation & integration layer**.
- **Purpose:** Connects TWENO webhooks to third-party tools (Google Sheets, Slack, Stripe, HubSpot) via a visual no-code flow interface.
- **Architecture Principle:** TWENO does **NOT** require Activepieces for its core CRM, inbox, or chatbot workflows; Activepieces serves as an open integration companion for custom enterprise pipelines.

---

## 3. Directory Layout

```text
TwenoBot/
├── .env                       # Active secrets (git-ignored)
├── .env.example               # Safe configuration template
├── .gitignore                 # Excludes credentials, databases, sessions, logs
├── docker-compose.yml         # Container definitions (WAHA + Activepieces)
├── package.json               # Node.js dependencies
├── README.md                  # Project overview & quickstart
├── TROUBLESHOOTING.md         # Diagnostics & resolution runbook
│
├── activepieces/              # Optional Activepieces flow templates
│   ├── README.md
│   └── flows/
│       └── TWENO_BOT_WhatsApp_AI_flow.json
│
├── docs/                      # Technical documentation
│   ├── ARCHITECTURE.md        # System architecture specification
│   └── BUSINESS_CONFIG.md     # Business & AI prompt configuration
│
├── public/                    # Frontend assets & Vanilla JS client
│   ├── index.html             # Main CRM Single-Page App
│   ├── login.html             # Authentication portal
│   ├── marketing/             # Public marketing & product landing site
│   ├── scripts/               # Client application logic
│   └── styles/                # Curated CSS stylesheets & design system
│
├── server/                    # Backend application core
│   ├── app.js                 # Express server & middleware mounts
│   ├── database/              # SQLite database schema, migrations & seed
│   ├── middleware/            # Auth, RBAC, tenant isolation & rate limiters
│   ├── routes/                # REST API route handlers
│   ├── services/              # FlowEngine, AutomationEngine, KnowBot RAG, Email
│   └── utils/                 # SafeFetch, cryptography, validators, exporters
│
├── scripts/                   # Management & maintenance scripts
│   ├── start.ps1              # Service starter
│   ├── stop.ps1               # Clean shutdown
│   ├── test-nvidia.ps1        # NVIDIA AI tester
│   └── test-waha.ps1          # WAHA gateway tester
│
└── tests/                     # Automated test suites
    ├── run-security-tests.js  # Security & multi-tenant isolation tests
    ├── run-wati-parity-tests.js # FlowEngine & WATI parity tests
    └── test-firmware-and-activepieces.js # Exporter & Activepieces tests
```

---

## 4. Production Deployment

1. **Clone repository:**
   ```bash
   git clone <repo_url> /opt/twenobot
   cd /opt/twenobot
   ```
2. **Install dependencies:**
   ```bash
   npm install --production
   ```
3. **Configure environment:**
   ```bash
   cp .env.example .env
   # Edit .env with your production credentials
   ```
4. **Start containers & server:**
   ```bash
   docker compose up -d
   npm start
   ```
5. **Reverse Proxy & SSL:**
   Configure Nginx, Caddy, or Cloudflare Tunnel to expose ports `4000` (CRM), `3000` (WAHA), and optionally `8080` (Activepieces) with HTTPS certificates.
