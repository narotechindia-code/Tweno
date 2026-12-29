# Activepieces Workflow Automation Engine

This directory contains the Activepieces configuration, flow definitions, and integration assets for **TWENO BOT**.

## Overview
Activepieces is the modern, lightweight, developer-first workflow automation platform that powers:
- Automated WhatsApp AI auto-responses via WAHA Gateway and NVIDIA AI.
- Omnichannel event hooks and webhooks.
- Multi-step business workflows.

## Directory Structure
- `flows/`: Contains pre-built JSON flow templates ready to import into Activepieces UI.
  - `TWENO_BOT_WhatsApp_AI_flow.json`: Flow connecting WAHA incoming messages -> loop filtering -> NVIDIA AI completion -> WAHA text response.

## Accessing the Activepieces UI
- **Local URL**: [http://localhost:8080](http://localhost:8080)
- **Container Name**: `activepieces`
- **Default Port**: `8080` (or configured `ACTIVEPIECES_PORT` in `.env`)
