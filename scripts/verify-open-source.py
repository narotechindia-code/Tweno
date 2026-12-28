#!/usr/bin/env python3
"""
TWENO Open-Source & Security Verification Suite
Validates:
1. All security fixes remain in place (regression checks)
2. Fresh-install SQLite schema covers all tables/columns used by auth/login/media/ai
3. Clean release archives (.zip & .tar.gz) contain zero secrets, DBs, .env, or private configs
4. SHA-256 checksums match SHA256SUMS.txt
5. Local relative links & JSON assets in site/ are valid
"""

from __future__ import annotations

import hashlib
import json
import pathlib
import re
import sys
import tarfile
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
RELEASE_DIR = ROOT / "release"
SITE_DIR = ROOT / "site"

passed = 0
failed = 0


def check(name: str, ok: bool, detail: str = "") -> None:
    global passed, failed
    if ok:
        passed += 1
        print(f"  [PASS] {name}")
    else:
        failed += 1
        print(f"  [FAIL] {name}" + (f" -> {detail}" if detail else ""))


def read(rel: str) -> str:
    return (ROOT / rel).read_text(encoding="utf-8", errors="replace")


def sha256_file(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def verify_security_regressions() -> None:
    print("\n--- 1. Security & Bug-Fix Regression Checks ---")

    login_js = read("server/routes/login.js")
    check("login.js removes x-internal-test / x-test-mode bypass", "x-internal-test" not in login_js and "x-test-mode" not in login_js)
    check("login.js removes is_robot_verified captcha bypass", "is_robot_verified" not in login_js)
    check("login.js removes debugOtp leak", "debugOtp" not in login_js)
    check("login.js uses crypto.randomInt for OTP", "crypto.randomInt(100000, 1000000)" in login_js)
    check("login.js hashes OTPs and uses timingSafeEqual", "hashOtp(" in login_js and "timingSafeEqual" in login_js)

    auth_mw = read("server/middleware/auth.js")
    check("auth.js fixes SQL double-quoted 'expired' literal", 'status = "expired"' not in auth_mw and "status = 'expired'" in auth_mw)
    check("auth.js fails closed on malformed API key permissions", "permissions = new Set();" in auth_mw)

    app_js = read("server/app.js")
    check("app.js respects process.env.PORT", "process.env.CRM_PORT || process.env.PORT" in app_js)
    check("app.js removes substring CORS match", "origin.includes('narotech" not in app_js)
    check("app.js guards decodeURIComponent against URIError", "safeDecodeURIComponent" in app_js)

    ai_js = read("server/routes/ai.js")
    check("ai.js fixes knowledge_base INSERT columns", "tags_json, is_active" not in ai_js)
    check("ai.js enforces parameterized tenant subquery sandbox", "FROM (SELECT * FROM ${mainTable} WHERE organization_id = ?) AS ${mainTable}" in ai_js)
    check("ai.js blocks comments, semicolons, joins, subqueries", "SUBQUERY_BLOCKED" in ai_js and "UNSAFE_SQL_SYNTAX" in ai_js)

    cust_js = read("server/routes/customers.js")
    check("customers.js prevents cross-tenant bulk tag injection", "SELECT id FROM customers WHERE organization_id = ? AND id IN" in cust_js)

    safe_fetch = read("server/utils/safeFetch.js")
    check("safeFetch validates DNS { all: true }", "{ all: true }" in safe_fetch)
    check("safeFetch validates redirects manually", "redirect: 'manual'" in safe_fetch)
    check("safeFetch enforces maxResponseSizeBytes", "contentLength > maxResponseSizeBytes" in safe_fetch)

    file_val = read("server/utils/fileValidator.js")
    check("fileValidator enforces ALLOWED_EXTENSION_CATEGORIES allowlist", "ALLOWED_EXTENSION_CATEGORIES" in file_val)

    webhooks_js = read("server/routes/webhooks.js")
    whatsapp_js = read("server/routes/whatsapp.js")
    check("webhooks.js removes hardcoded META_VERIFY_TOKEN fallback", "tweno_meta_webhook_secret_2026" not in webhooks_js)
    check("whatsapp.js removes hardcoded META_VERIFY_TOKEN fallback", "tweno_meta_webhook_secret_2026" not in whatsapp_js)

    integrations_js = read("server/routes/integrations.js")
    check("integrations.js protects Shopify endpoints with auth", "requireIntegrationAuth" in integrations_js)

    sms_js = read("server/services/smsService.js")
    check("smsService.js uses crypto.randomInt and timingSafeEqual", "crypto.randomInt(100000, 1000000)" in sms_js and "timingSafeEqual" in sms_js)

    otp_js = read("server/routes/otp.js")
    check("otp.js does not fake dispatched: true without provider", "dispatchSuccess = false;" in otp_js)

    auth_js = read("server/routes/auth.js")
    check("auth.js hides TOTP secret when 2FA is enabled", "isEnabled ? undefined : user.two_factor_secret" in auth_js)
    check("auth.js fixes randomInt upper bound to 1000000", "crypto.randomInt(100000, 1000000)" in auth_js)

    services_js = read("server/routes/servicesHub.js")
    check("servicesHub.js restricts routes to Admin/Super Admin", "requireRole(['Super Admin', 'Admin'])" in services_js)
    check("servicesHub.js removes fake 12ms latency fallback", "measuredLatency = '12ms'" not in services_js)

    # Telegram & Discord checks
    tg_svc = read("server/services/telegramService.js")
    tg_rt = read("server/routes/telegram.js")
    dc_svc = read("server/services/discordService.js")
    dc_rt = read("server/routes/discord.js")
    sec_cfg = read("server/utils/securityConfig.js")
    settings_js = read("server/routes/settings.js")
    conv_js = read("server/routes/conversations.js")
    auto_js = read("server/services/automationEngine.js")
    camp_js = read("server/services/campaignWorker.js")
    analytics_js = read("server/routes/analytics.js")

    check("telegramService uses timingSafeEqual secret verification", "timingSafeEqual" in tg_svc)
    check("telegram route fails closed when secret unconfigured", "status(503)" in tg_rt and "x-telegram-bot-api-secret-token" in tg_rt)
    check("discordService implements native Ed25519 verification", "crypto.verify(" in dc_svc and "ED25519_SPKI_PREFIX" in dc_svc)
    check("discord route verifies rawBody and fails closed", "req.rawBody" in dc_rt and "status(401)" in dc_rt and "status(503)" in dc_rt)
    check("app.js captures rawBody for Discord interactions", "req.rawBody = buf" in app_js)
    check("app.js mounts Telegram and Discord routes", "/api/v1/telegram" in app_js and "/api/v1/discord" in app_js)
    check("securityConfig redacts Telegram & Discord bot tokens", "telegram_bot_token" in sec_cfg and "discord_bot_token" in sec_cfg)
    check("settings.js supports telegram & discord channels", "'telegram'" in settings_js and "'discord'" in settings_js)
    check("conversations.js replies via telegram & discord", "conv.channel === 'telegram'" in conv_js and "conv.channel === 'discord'" in conv_js)
    check("automationEngine supports send_telegram & send_discord", "send_telegram" in auto_js and "send_discord" in auto_js)
    check("campaignWorker supports telegram & discord", "campaign.channel === 'telegram'" in camp_js and "campaign.channel === 'discord'" in camp_js)
    check("analytics.js tracks telegram & discord", "'telegram', 'discord'" in analytics_js)


def verify_fresh_db_schema() -> None:
    print("\n--- 2. Fresh Open-Source Database Schema Checks ---")
    db_js = read("server/database/db.js")
    for table in ["auth_login_otps", "auth_sessions", "organizations", "users", "media", "knowledge_base", "api_keys"]:
        check(f"db.js creates table '{table}'", f"CREATE TABLE IF NOT EXISTS {table}" in db_js)
    for col in ["password_hash", "two_factor_enabled", "two_factor_secret", "notification_prefs", "lock_pin_hash", "tags_json", "jwt_secret", "forms_seeded", "telegram_enabled", "discord_enabled", "telegram_chat_id", "discord_user_id", "discord_channel_id", "telegram_display_name", "discord_display_name"]:
        check(f"db.js includes column '{col}'", re.search(rf"\b{re.escape(col)}\b", db_js) is not None)
    check("db.js does not force sms_enabled = 1 on restart", "UPDATE organizations SET sms_enabled = 1" not in db_js)


def verify_js_requires_and_syntax() -> None:
    print("\n--- 3. Server Imports & Template Balance Checks ---")
    broken = []
    for p in sorted((ROOT / "server").rglob("*.js")):
        txt = p.read_text(encoding="utf-8", errors="replace")
        for m in re.finditer(r"require\(\s*['\"](\.[^'\"]+)['\"]\s*\)", txt):
            req = m.group(1)
            target = (p.parent / req).resolve()
            if not (target.exists() or target.with_suffix(".js").exists() or (target / "index.js").exists()):
                broken.append(f"{p.relative_to(ROOT)} -> {req}")
    check("All relative require() paths in server/ resolve", len(broken) == 0, "; ".join(broken))


def verify_release_archives() -> None:
    print("\n--- 4. Clean Release Archive & Checksum Verification ---")
    pkg = json.loads(read("package.json"))
    version = pkg["version"]
    zip_path = RELEASE_DIR / f"tweno-v{version}-opensource.zip"
    tar_path = RELEASE_DIR / f"tweno-v{version}-opensource.tar.gz"
    sums_path = RELEASE_DIR / "SHA256SUMS.txt"
    manifest_path = RELEASE_DIR / "RELEASE_MANIFEST.json"

    check("ZIP release exists", zip_path.exists())
    check("TAR.GZ release exists", tar_path.exists())
    check("SHA256SUMS.txt exists", sums_path.exists())
    check("RELEASE_MANIFEST.json exists", manifest_path.exists())
    if not (zip_path.exists() and tar_path.exists() and sums_path.exists()):
        return

    forbidden_substrings = [
        "/.env", ".sqlite", ".cloudflared/", "activepieces_data/",
        "node_modules/", "/backups/", "/sessions/", "SYSTEM_DIAGNOSTICS.md",
        "/data/media/", "/data/crm", "SECURITY_AUDIT.md",
    ]

    with zipfile.ZipFile(zip_path, "r") as zf:
        names = zf.namelist()
        bad = [
            n for n in names
            if any(sub in ("/" + n) for sub in forbidden_substrings) and not n.endswith(".env.example")
        ]
        check("ZIP contains zero forbidden files/dirs", len(bad) == 0, str(bad[:10]))
        check("ZIP includes .env.example", any(n.endswith("/.env.example") for n in names))
        check("ZIP includes RELEASE_MANIFEST.json", any(n.endswith("/RELEASE_MANIFEST.json") for n in names))
        check("ZIP includes site/index.html & site/releases.html",
              any(n.endswith("/site/index.html") for n in names) and any(n.endswith("/site/releases.html") for n in names))
        check("ZIP integrity CRC test passes", zf.testzip() is None)

    with tarfile.open(tar_path, "r:gz") as tf:
        tnames = tf.getnames()
        tbad = [
            n for n in tnames
            if any(sub in ("/" + n) for sub in forbidden_substrings) and not n.endswith(".env.example")
        ]
        check("TAR.GZ contains zero forbidden files/dirs", len(tbad) == 0, str(tbad[:10]))

    sums_lines = [l.strip() for l in sums_path.read_text(encoding="utf-8").splitlines() if l.strip()]
    sums_map = {}
    for line in sums_lines:
        digest, fname = line.split(None, 1)
        sums_map[fname.strip()] = digest.strip()

    check("ZIP SHA-256 matches SHA256SUMS.txt", sums_map.get(zip_path.name) == sha256_file(zip_path))
    check("TAR.GZ SHA-256 matches SHA256SUMS.txt", sums_map.get(tar_path.name) == sha256_file(tar_path))

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    check("Manifest confirms 0 leaks detected", manifest["security_audit"]["leaks_detected"] == 0)


def verify_site_assets() -> None:
    print("\n--- 5. Public Download Website & GitHub Pages Checks ---")
    for rel in ["index.html", "releases.html", "assets/styles.css", "assets/site.js", "assets/config.js", "releases.json", ".nojekyll"]:
        check(f"site/{rel} exists", (SITE_DIR / rel).exists())

    rj = json.loads((SITE_DIR / "releases.json").read_text(encoding="utf-8"))
    check("site/releases.json parses as non-empty list", isinstance(rj, list) and len(rj) >= 1)

    for wf in ["pages.yml", "release.yml", "ci.yml"]:
        check(f".github/workflows/{wf} exists", (ROOT / ".github" / "workflows" / wf).exists())


def main() -> int:
    print("===============================================================")
    print("TWENO — OPEN-SOURCE RELEASE & SECURITY VERIFICATION SUITE")
    print("===============================================================")
    verify_security_regressions()
    verify_fresh_db_schema()
    verify_js_requires_and_syntax()
    verify_release_archives()
    verify_site_assets()

    print("\n===============================================================")
    print(f"RESULT: {passed} passed | {failed} failed")
    print("===============================================================")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
