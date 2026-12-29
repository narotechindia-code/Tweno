# TWENO BOT — COMPREHENSIVE TROUBLESHOOTING & RUNBOOK

This document details verified root causes, diagnostic commands, and exact solutions for common issues across the TWENO BOT stack (**Docker**, **WAHA**, **Activepieces**, **TWENO Native FlowEngine**, and **NVIDIA AI**).

---

## 1. Docker & Container Issues

### Issue 1.1: Docker Daemon Not Running / Command Not Found
* **Symptom:** `docker : The term 'docker' is not recognized` or `error during connect: This error may indicate that the docker daemon is not running`.
* **Root Cause:** Docker Desktop is either not installed, not in system PATH, or the background service hasn't initialized.
* **Exact Fix:**
  1. If not installed, run:
     ```powershell
     powershell -ExecutionPolicy Bypass -File G:\Twenobot\scripts\install-prerequisites.ps1
     ```
  2. Launch **Docker Desktop** from the Windows Start Menu.
  3. Wait until the whale icon in the Windows taskbar tray shows green ("Docker Desktop is running").
  4. Verify with: `docker info`.

### Issue 1.2: Containers Disappear or Exit on Machine/PowerShell Restart
* **Symptom:** Running `docker ps` shows no containers after reboot or closing terminal.
* **Root Cause:** Containers were started with `docker run --rm` or without a restart policy.
* **Exact Fix:**
  - TWENO BOT `docker-compose.yml` uses `restart: unless-stopped` for all services (`waha` and `activepieces`).
  - Containers will automatically recover when Docker Desktop starts.
  - To start all services: `docker compose up -d`.

---

## 2. WAHA (WhatsApp HTTP API) Troubleshooting

### Issue 2.1: WAHA Dashboard Shows "Server connection failed" or 401 Unauthorized
* **Symptom:** Opening `http://localhost:3000/dashboard` gives connection errors or prompts repeatedly for credentials.
* **Root Cause:** API key authentication is enabled via `WAHA_API_KEY`, and the dashboard UI or API client has not passed the `X-Api-Key` header / secret key.
* **Exact Fix:**
  1. Open `http://localhost:3000/dashboard`.
  2. In the Dashboard settings/auth modal, paste the exact `WAHA_API_KEY` stored in `G:\Twenobot\.env`.
  3. For Swagger (`http://localhost:3000`), use HTTP Basic Auth with `WHATSAPP_SWAGGER_USERNAME` and `WHATSAPP_SWAGGER_PASSWORD`.
  4. Do **not** disable API security in `.env`.

### Issue 2.2: WAHA Engine / Browser Disconnects (`WEBJS` / Puppeteer Errors)
* **Symptom:** Docker logs show `browser disconnected`, `Page.navigate timed out`, `Puppeteer error`, or `sendText 500`.
* **Root Cause:** Chromium Puppeteer browser instance crashed or ran out of shared memory.
* **Exact Fix:**
  1. Do **NOT** delete the `sessions/` directory! Working pairing data is preserved there.
  2. Inspect the tail logs:
     ```powershell
     docker logs --tail 100 waha
     ```
  3. Restart the WAHA container to restart the headless browser without deleting session auth:
     ```powershell
     docker compose restart waha
     ```
  4. Alternatively, use the lightweight, browserless `NOWEB` engine in `.env` (`WHATSAPP_DEFAULT_ENGINE=NOWEB`), which consumes ~80% less memory and avoids Puppeteer crashes.

### Issue 2.3: `sendText` Fails with 400 Bad Request or LID Chat ID Errors
* **Symptom:** WAHA API returns error when sending message: `chatId is invalid` or fails for `@lid` format.
* **Root Cause:** WhatsApp multi-device identifiers sometimes use `@lid` format instead of `@c.us` or missing country code format.
* **Exact Fix:**
  - Always use the sender's incoming `payload.from` verbatim as the outgoing `chatId` in the API payload.
  - Do not manually strip `@c.us` or `@lid` suffixes.

---

## 3. Activepieces & Webhook Troubleshooting

### Issue 3.1: WAHA Webhook Returns 404 or Cannot Connect
* **Symptom:** WAHA logs show `Webhook error: ECONNREFUSED http://localhost:8080/api/v1/webhooks/tweno-whatsapp`.
* **Root Cause:** Inside a Docker container, `localhost` points to the container itself, not the host machine or other containers.
* **Exact Fix:**
  - Use `http://host.docker.internal:8080/api/v1/webhooks/tweno-whatsapp` as the webhook URL.
  - The `docker-compose.yml` includes `extra_hosts: ["host.docker.internal:host-gateway"]` to route container-to-host and container-to-container requests reliably.

### Issue 3.2: Activepieces Webhook Flow Not Triggering
* **Symptom:** Sending a POST request returns 404 or flow does not execute.
* **Root Cause:** In Activepieces, newly created or imported flows must be **Published (Enabled)** for the webhook endpoint to receive production traffic.
* **Exact Fix:**
  - Open `http://localhost:8080` in your browser.
  - Open the `TWENO BOT WhatsApp AI` flow and click **Publish** in the top right corner.

### Issue 3.3: Infinite Reply Loops (Bot Replies to Itself)
* **Symptom:** Customer sends a message, bot replies, then WAHA receives the bot's own reply as an incoming event, triggering another reply infinitely.
* **Root Cause:** The webhook is not filtering out `fromMe: true` events.
* **Exact Fix:**
  - In `Filter & Loop Prevention` piece, we enforce:
    ```javascript
    if (payload.fromMe === true || payload.fromMe === 'true') {
      return { shouldProcess: false }; // Terminate execution immediately
    }
    ```
  - This guarantees bot outgoing messages are never fed back into the AI pipeline.

---

## 4. NVIDIA AI Integration Troubleshooting

### Issue 4.1: NVIDIA API 401 / 403 Authentication Failed
* **Symptom:** HTTP Request node returns `401 Unauthorized` or `403 Forbidden`.
* **Root Cause:** Invalid or expired API key, or missing `Bearer ` prefix in Authorization header.
* **Exact Fix:**
  1. Verify the key at [build.nvidia.com](https://build.nvidia.com).
  2. Ensure header format in Activepieces, TWENO CRM, or `.env` is: `Authorization: Bearer nvapi-...`.
  3. Test directly using the script:
     ```powershell
     powershell -ExecutionPolicy Bypass -File G:\Twenobot\scripts\test-nvidia.ps1
     ```

### Issue 4.2: NVIDIA API 504 Gateway Timeout or Rate Limit (429)
* **Symptom:** HTTP Request node times out after 30 seconds or returns `429 Too Many Requests`.
* **Root Cause:** Upstream NVIDIA server load on specific preview models.
* **Exact Fix:**
  - In `TWENO BOT WhatsApp AI` flow or native FlowEngine, the NVIDIA AI block has error fallback handling.
  - The handler catches empty or error responses and provides an immediate polite fallback:
    `"Thank you for contacting us. We have received your message and an agent will follow up shortly."`
  - Switch model in `.env` to `meta/llama-3.1-8b-instruct` for maximum speed and lower latency.

