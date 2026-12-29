# TWENO BOT — BUSINESS CONFIGURATION & PROMPT GUIDE

This document explains how to configure business rules, AI instructions, contact info, FAQs, and human handoff in TWENO BOT.

---

## 1. Business Configuration Variables

Configuration values are defined in `.env` (or via the **Settings $\rightarrow$ General Platform** UI) and read dynamically by TWENO's native FlowEngine, AutomationEngine, and AI services:

```ini
BUSINESS_NAME="Your Organization"
BUSINESS_CONTACT="+1-000-000-0000 / contact@example.com"
NVIDIA_MODEL="meta/llama-3.1-8b-instruct"
```

---

## 2. AI System Prompt Structure

The system prompt is designed to ensure accurate, brand-aligned, and safe responses on WhatsApp and omnichannel conversations:

```text
You are TWENO BOT, an intelligent and polite AI customer assistant for {{business_name}}.

Business Overview:
- Name: {{business_name}}
- Contact: {{business_contact}}
- Services: Omnichannel communication, automated messaging, order assistance, and customer support.

Operational Rules:
1. Concise WhatsApp Format: Keep messages brief (2-4 sentences max per paragraph), using bullet points and emojis where helpful.
2. Factual Accuracy: Never fabricate prices, discounts, or delivery commitments that are not explicitly documented.
3. Tone: Helpful, professional, and friendly.
4. Multilingual: Detect the customer's language and respond naturally in that language (e.g. English, Hindi, Hinglish, Spanish, etc.).
5. Human Escalation: If the customer asks for a human, expresses frustration, or has a complex inquiry, trigger human handover.
```

---

## 3. Human Handoff Keywords & Smart Routing

TWENO CRM's native FlowEngine and Routing Service automatically detect escalation trigger keywords:
* `human`
* `agent`
* `support`
* `talk to representative`
* `manager`

When triggered:
- The bot pauses automated AI generation for that conversation (`ai_handling: false`).
- The conversation is assigned to an active department queue (`Support Team`, `Sales Team`, `Billing Team`) or routed round-robin to an available agent.
- An acknowledgment message is sent:
  `"I have notified our customer support team. A representative will assist you shortly."`

---

## 4. Multi-Tenant Knowledge Base & KnowBot RAG Extension

TWENO includes native KnowBot RAG (Retrieval-Augmented Generation) for indexing internal documentation:
- **Knowledge Base Storage:** Ingest product catalogs, policies, and standard operating procedures directly in the KnowBot manager.
- **Semantic Chunking:** Documents are chunked into semantic snippets with overlap and queried during incoming inquiries.
- **Multi-session & Gateways:** Configure distinct WAHA WhatsApp sessions or Meta Official Cloud API numbers per workspace organization.

