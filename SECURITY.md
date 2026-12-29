# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :---: |
| `1.0.x` | Yes |

## Reporting a Vulnerability

Please do **not** open a public GitHub issue for security vulnerabilities.
Instead, use GitHub Private Vulnerability Reporting (Security Advisories) in the repository or contact the repository maintainers privately.

Include:
1. Affected route, file, or component
2. Reproduction steps or proof-of-concept
3. Impact assessment

## Production Hardening Checklist

Before exposing TWENO to the internet (e.g., via Cloudflare Tunnel or reverse proxy):

- Set `NODE_ENV=production`
- Generate a unique `JWT_SECRET` (minimum 32 random characters)
- Set `ALLOWED_ORIGINS` strictly to your own domain(s)
- Configure `META_VERIFY_TOKEN`, `WEBHOOK_INGEST_SECRET`, `WAHA_WEBHOOK_SECRET`, and `SHOPIFY_WEBHOOK_SECRET`
- Set strong `WAHA_API_KEY`, `WAHA_DASHBOARD_PASSWORD`, `AP_ENCRYPTION_KEY`, and `AP_JWT_SECRET`
- Never commit `.env`, `data/*.sqlite*`, `sessions/`, `.cloudflared/`, or `activepieces_data/`
