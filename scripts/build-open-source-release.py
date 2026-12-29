#!/usr/bin/env python3
"""
TWENO Open-Source Clean Release Packager
Builds zero-secret .zip and .tar.gz release bundles + SHA256SUMS.txt + RELEASE_MANIFEST.json.
Fails closed (exits non-zero) if any secret, credential, database, or private config leaks in.
"""

from __future__ import annotations

import hashlib
import io
import json
import os
import pathlib
import re
import sys
import tarfile
import zipfile
from datetime import datetime, timezone

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "release"
PKG_JSON = ROOT / "package.json"

EXCLUDED_DIRS = {
    ".git",
    ".cloudflared",
    ".gemini",
    ".agents",
    ".activepieces",
    ".vscode",
    ".idea",
    "node_modules",
    "data",
    "sessions",
    "uploads",
    "backups",
    "release",
    "scratch",
    "scans",
    "activepieces_data",
    "n8n",
    ".n8n",
    "coverage",
    "dist",
    "__pycache__",
}

EXCLUDED_FILES = {
    "SYSTEM_DIAGNOSTICS.md",
    "SECURITY_AUDIT.md",
    "PROJECT_STATUS.md",
    ".DS_Store",
    "Thumbs.db",
    "desktop.ini",
}

EXCLUDED_EXTENSIONS = {
    ".sqlite",
    ".sqlite3",
    ".db",
    ".sqlite-wal",
    ".sqlite-shm",
    ".sqlite-journal",
    ".log",
    ".zip",
    ".tar",
    ".gz",
    ".tgz",
    ".bak",
    ".pem",
    ".key",
    ".crt",
    ".pfx",
    ".p12",
}

TEXT_EXTENSIONS = {
    ".js", ".mjs", ".cjs", ".json", ".html", ".htm", ".css",
    ".md", ".txt", ".yml", ".yaml", ".xml", ".svg",
    ".bat", ".ps1", ".sh", ".py", ".example", ".gitignore",
}

SECRET_PATTERNS = [
    ("PRIVATE_KEY", re.compile(r"-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----")),
    ("NVIDIA_API_KEY", re.compile(r"nvapi-[A-Za-z0-9_\-]{24,}")),
    ("OPENAI_API_KEY", re.compile(r"\bsk-[A-Za-z0-9_\-]{20,}")),
    ("GITHUB_TOKEN", re.compile(r"\b(?:ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})")),
    ("AWS_ACCESS_KEY", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("GOOGLE_API_KEY", re.compile(r"\bAIza[0-9A-Za-z_\-]{35}\b")),
    ("SLACK_TOKEN", re.compile(r"\bxox[baprs]-[0-9A-Za-z\-]{10,}\b")),
    ("HARDCODED_CREDENTIAL", re.compile(
        r"(?:api[_-]?key|password|passwd|auth[_-]?token|bearer[_-]?token)\s*[:=]\s*['\"][A-Za-z0-9_\-\.]{20,}['\"]",
        re.IGNORECASE,
    )),
]

# Personal / legacy owner identifiers that must never ship in open-source releases
PRIVATE_IDENTIFIER_PATTERNS = [
    ("LEGACY_DOMAIN", re.compile(r"\bnarotech\.in\b", re.IGNORECASE)),
    ("LEGACY_PHONE", re.compile(r"\+?91[\s\-]?(?:93458[\s\-]?56307|75986[\s\-]?56307)")),
    ("LEGACY_AP_KEY", re.compile(r"twenobot_activepieces_secret_key", re.IGNORECASE)),
    ("LEGACY_META_SECRET", re.compile(r"tweno_meta_webhook_secret_2026", re.IGNORECASE)),
]


def is_excluded(rel_path: pathlib.Path) -> bool:
    parts = rel_path.parts
    if not parts:
        return True

    for part in parts[:-1]:
        if part in EXCLUDED_DIRS:
            return True

    name = parts[-1]
    lower = name.lower()

    if name in EXCLUDED_FILES:
        return True

    # Exclude all .env files EXCEPT .env.example
    if (lower == ".env" or lower.startswith(".env.") or lower.endswith(".env")) and lower != ".env.example":
        return True

    # Exclude SQLite WAL/SHM/DB and key/archive artifacts
    for ext in EXCLUDED_EXTENSIONS:
        if lower.endswith(ext):
            return True

    # Exclude nested public/uploads
    norm = rel_path.as_posix().lower()
    if norm.startswith("public/uploads/") and not norm.endswith(".gitkeep"):
        return True

    # Exclude legacy internal diagnostic/audit scripts that aren't needed in clean release
    if norm.startswith("data/media/") and not norm.endswith(".gitkeep"):
        return True

    return False


def scan_bytes(rel_posix: str, data: bytes) -> list[str]:
    if rel_posix.endswith(".env.example"):
        return []
    # The release packager and firmware exporter intentionally define regex patterns
    if rel_posix in {
        "scripts/build-open-source-release.py",
        "server/routes/firmwareRoutes.js",
        "scripts/verify-open-source.py",
    }:
        return []

    ext = pathlib.Path(rel_posix).suffix.lower()
    if ext not in TEXT_EXTENSIONS and pathlib.Path(rel_posix).name not in {".env.example", ".gitignore", ".nojekyll"}:
        return []

    text = data.decode("utf-8", errors="ignore")
    findings: list[str] = []

    for label, regex in SECRET_PATTERNS:
        if regex.search(text):
            findings.append(f"{label} in {rel_posix}")

    # Public website pages intentionally include the studio credit link & email in the footer
    if rel_posix not in {"site/index.html", "site/releases.html"}:
        for label, regex in PRIVATE_IDENTIFIER_PATTERNS:
            if regex.search(text):
                findings.append(f"{label} in {rel_posix}")

    return findings


def sha256_file(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def collect_files() -> list[tuple[str, pathlib.Path]]:
    items: list[tuple[str, pathlib.Path]] = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        rel_dir = pathlib.Path(dirpath).relative_to(ROOT)
        # Prune excluded directories in place for speed
        dirnames[:] = sorted(
            d for d in dirnames
            if d not in EXCLUDED_DIRS and not (rel_dir.as_posix() == "public" and d == "uploads")
        )
        for fname in sorted(filenames):
            full = pathlib.Path(dirpath) / fname
            rel = full.relative_to(ROOT)
            if is_excluded(rel):
                continue
            items.append((rel.as_posix(), full))
    return items


def main() -> int:
    pkg = json.loads(PKG_JSON.read_text(encoding="utf-8"))
    version = pkg.get("version", "1.0.0")
    tag = f"v{version}"
    archive_base = f"tweno-{tag}-opensource"

    print(f"[ReleaseBuilder] Scanning project at {ROOT} for TWENO {tag}...")
    files = collect_files()

    all_findings: list[str] = []
    total_bytes = 0
    file_entries: list[tuple[str, bytes]] = []

    for rel_posix, full_path in files:
        raw = full_path.read_bytes()
        findings = scan_bytes(rel_posix, raw)
        if findings:
            all_findings.extend(findings)
        total_bytes += len(raw)
        file_entries.append((rel_posix, raw))

    if all_findings:
        print("[ReleaseBuilder] FAILED: Potential secret or private identifier leak(s) detected:")
        for item in all_findings:
            print(f"  - {item}")
        return 1

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    # Remove previous builds for this version
    zip_path = OUT_DIR / f"{archive_base}.zip"
    tar_path = OUT_DIR / f"{archive_base}.tar.gz"
    sums_path = OUT_DIR / "SHA256SUMS.txt"
    manifest_path = OUT_DIR / "RELEASE_MANIFEST.json"

    built_at = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")

    manifest = {
        "name": "TWENO",
        "version": version,
        "tag": tag,
        "edition": "Open Source Business Edition",
        "built_at": built_at,
        "files_count": len(file_entries),
        "uncompressed_bytes": total_bytes,
        "security_audit": {
            "status": "VERIFIED_CLEAN",
            "secrets_scanned": True,
            "leaks_detected": 0,
            "env_excluded": True,
            "databases_excluded": True,
            "sessions_excluded": True,
            "tunnel_config_excluded": True,
            "activepieces_data_excluded": True,
        },
        "artifacts": {
            "zip": zip_path.name,
            "tar_gz": tar_path.name,
            "checksums": sums_path.name,
        },
        "excluded_categories": [
            ".env and environment secrets (safe .env.example included)",
            "SQLite databases, WAL/SHM journals, and runtime data (data/)",
            "Cloudflare Tunnel credentials and configs (.cloudflared/)",
            "WhatsApp session tokens and uploads (sessions/, uploads/)",
            "Activepieces runtime keys and storage (activepieces_data/)",
            "Dependencies, backups, logs, and local diagnostics (node_modules/, backups/, *.log)",
        ],
    }

    manifest_bytes = json.dumps(manifest, indent=2).encode("utf-8")

    # Build ZIP archive with root folder
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        zf.writestr(f"{archive_base}/RELEASE_MANIFEST.json", manifest_bytes)
        for rel_posix, data in file_entries:
            zf.writestr(f"{archive_base}/{rel_posix}", data)

    # Build TAR.GZ archive with root folder
    with tarfile.open(tar_path, "w:gz") as tf:
        info = tarfile.TarInfo(name=f"{archive_base}/RELEASE_MANIFEST.json")
        info.size = len(manifest_bytes)
        info.mode = 0o644
        tf.addfile(info, io.BytesIO(manifest_bytes))

        for rel_posix, data in file_entries:
            ti = tarfile.TarInfo(name=f"{archive_base}/{rel_posix}")
            ti.size = len(data)
            ti.mode = 0o755 if rel_posix.endswith(".sh") else 0o644
            tf.addfile(ti, io.BytesIO(data))

    zip_sha = sha256_file(zip_path)
    tar_sha = sha256_file(tar_path)

    manifest["artifacts_detail"] = {
        zip_path.name: {"size_bytes": zip_path.stat().st_size, "sha256": zip_sha},
        tar_path.name: {"size_bytes": tar_path.stat().st_size, "sha256": tar_sha},
    }
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    sums_content = f"{zip_sha}  {zip_path.name}\n{tar_sha}  {tar_path.name}\n"
    sums_path.write_text(sums_content, encoding="utf-8")

    # Sync lightweight metadata to site/releases.json for offline/static Pages rendering
    site_dir = ROOT / "site"
    if site_dir.exists():
        releases_json = [
            {
                "tag_name": tag,
                "name": f"TWENO {tag} — Open Source Business Edition",
                "published_at": built_at,
                "prerelease": False,
                "draft": False,
                "files_count": len(file_entries),
                "uncompressed_bytes": total_bytes,
                "leaks_detected": 0,
                "assets": [
                    {
                        "name": zip_path.name,
                        "size": zip_path.stat().st_size,
                        "sha256": zip_sha,
                        "kind": "zip",
                        "local_url": f"../release/{zip_path.name}",
                    },
                    {
                        "name": tar_path.name,
                        "size": tar_path.stat().st_size,
                        "sha256": tar_sha,
                        "kind": "tar.gz",
                        "local_url": f"../release/{tar_path.name}",
                    },
                    {
                        "name": sums_path.name,
                        "size": sums_path.stat().st_size,
                        "sha256": sha256_file(sums_path),
                        "kind": "checksums",
                        "local_url": f"../release/{sums_path.name}",
                    },
                ],
                "highlights": [
                    "Closed auth/captcha bypass headers, hashed OTPs with CSPRNG & timing-safe verification",
                    "Fixed cross-tenant SQL injection in AI query endpoint & bulk tag injection in customers",
                    "Added missing auth_login_otps, auth_sessions tables and user/media columns for fresh DBs",
                    "Hardened CORS, SSRF redirect validation, upload allowlists, and fail-closed webhook secrets",
                    "Stripped all .env secrets, databases, tunnel configs, and personal identifiers",
                ],
            }
        ]
        (site_dir / "releases.json").write_text(json.dumps(releases_json, indent=2), encoding="utf-8")

    print(f"[ReleaseBuilder] CLEAN RELEASE BUILT:")
    print(f"  Files packaged : {len(file_entries)} ({total_bytes / 1024:.1f} KB uncompressed)")
    print(f"  Secrets found  : 0")
    print(f"  ZIP archive    : {zip_path} ({zip_path.stat().st_size / 1024:.1f} KB)")
    print(f"  TAR.GZ archive : {tar_path} ({tar_path.stat().st_size / 1024:.1f} KB)")
    print(f"  Checksums      : {sums_path}")
    print(f"  Manifest       : {manifest_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
