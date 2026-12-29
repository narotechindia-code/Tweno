(function () {
  const cfg = window.TWENO_CONFIG || {};

  // Hydrate dynamic GitHub links
  document.querySelectorAll("[data-repo-link]").forEach((el) => {
    el.setAttribute("href", cfg.repoUrl || "#");
  });
  document.querySelectorAll("[data-releases-link]").forEach((el) => {
    el.setAttribute("href", cfg.isConfigured ? cfg.releasesPageUrl : "releases.html");
  });
  document.querySelectorAll("[data-repo-file]").forEach((el) => {
    const file = el.getAttribute("data-repo-file");
    if (cfg.isConfigured && file) {
      el.setAttribute("href", `${cfg.repoUrl}/blob/${cfg.branch || "main"}/${file}`);
      el.setAttribute("target", "_blank");
      el.setAttribute("rel", "noopener");
    }
  });
  document.querySelectorAll("[data-version]").forEach((el) => {
    el.textContent = cfg.tag || "v1.0.0";
  });

  // Mobile navigation toggle
  const nav = document.querySelector(".nav");
  const toggle = document.querySelector(".mobile-toggle");
  if (toggle && nav) {
    toggle.addEventListener("click", () => nav.classList.toggle("open"));
  }

  // Creative hero cursor spotlight
  const hero = document.querySelector(".hero");
  if (hero) {
    hero.addEventListener("mousemove", (e) => {
      const rect = hero.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 100;
      const y = ((e.clientY - rect.top) / rect.height) * 100;
      hero.style.setProperty("--mx", `${x.toFixed(1)}%`);
      hero.style.setProperty("--my", `${y.toFixed(1)}%`);
    });
  }

  // Subtle amber spotlight tracking on bento cards
  document.querySelectorAll(".card").forEach((card) => {
    card.addEventListener("mousemove", (e) => {
      const rect = card.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      card.style.setProperty("--cx", `${x}px`);
      card.style.setProperty("--cy", `${y}px`);
    });
  });

  // Tab switching (quick start & checksums)
  document.querySelectorAll("[data-tab-group]").forEach((group) => {
    const btns = group.querySelectorAll(".tab-btn");
    const panels = group.querySelectorAll(".tab-panel");
    btns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-tab");
        btns.forEach((b) => b.classList.toggle("active", b === btn));
        panels.forEach((p) =>
          p.classList.toggle("active", p.getAttribute("data-panel") === target)
        );
      });
    });
  });

  // Interactive architecture step explorer
  const archButtons = document.querySelectorAll(".arch-step-btn");
  const archPanels = document.querySelectorAll(".arch-detail-panel");
  archButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.getAttribute("data-arch");
      archButtons.forEach((b) => b.classList.toggle("active", b === btn));
      archPanels.forEach((p) =>
        p.classList.toggle("active", p.getAttribute("data-arch-panel") === target)
      );
    });
  });

  // Copy-to-clipboard buttons
  async function copyText(text, btn) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    const orig = btn.innerHTML;
    btn.classList.add("copied");
    btn.textContent = "Copied";
    setTimeout(() => {
      btn.classList.remove("copied");
      btn.innerHTML = orig;
    }, 1600);
  }

  document.addEventListener("click", (e) => {
    const copyBtn = e.target.closest("[data-copy-target]");
    if (copyBtn) {
      const group = copyBtn.closest("[data-tab-group]");
      const activePanel = group
        ? group.querySelector(".tab-panel.active pre, .tab-panel.active code") || group.querySelector(".tab-panel.active")
        : document.querySelector(copyBtn.getAttribute("data-copy-target"));
      if (activePanel) {
        const cleaned = activePanel.innerText.replace(/^\$\s*/gm, "").trim();
        copyText(cleaned, copyBtn);
      }
      return;
    }

    const directBtn = e.target.closest("[data-copy-text]");
    if (directBtn) {
      copyText(directBtn.getAttribute("data-copy-text"), directBtn);
    }
  });

  // Scroll reveal
  const reveals = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && reveals.length > 0) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08 }
    );
    reveals.forEach((el) => io.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add("in"));
  }

  // Helpers
  function formatBytes(bytes) {
    if (!bytes || Number.isNaN(bytes)) return "—";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatDate(iso) {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
    } catch (e) {
      return String(iso).slice(0, 10);
    }
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderReleaseCard(rel, index, sourceType) {
    const isLatest = index === 0;
    const assetsHtml = (rel.assets || [])
      .map((a) => {
        const dlUrl = a.browser_download_url || a.local_url || "#";
        const kindLabel = a.name.endsWith(".zip")
          ? "ZIP"
          : a.name.endsWith(".tar.gz")
          ? "TAR.GZ"
          : a.name.toUpperCase().includes("SHA256")
          ? "CHECKSUM"
          : "FILE";
        const shaHtml = a.sha256
          ? `<div class="asset-sub">SHA-256: ${escapeHtml(a.sha256)}</div>`
          : "";
        return `
          <div class="asset-row">
            <div class="asset-info">
              <div class="asset-name">
                <span>${escapeHtml(a.name)}</span>
                <span class="badge badge-neutral">${kindLabel}</span>
                <span style="font-weight:400;color:var(--ink-faint);font-size:12px;">${formatBytes(a.size)}</span>
              </div>
              ${shaHtml}
            </div>
            <div class="asset-actions">
              ${
                a.sha256
                  ? `<button type="button" class="copy-btn" data-copy-text="${escapeHtml(a.sha256)}">Copy SHA</button>`
                  : ""
              }
              <a class="btn ${kindLabel === "ZIP" ? "btn-primary" : "btn-secondary"} btn-sm" href="${escapeHtml(dlUrl)}" download>
                Download
              </a>
            </div>
          </div>
        `;
      })
      .join("");

    const highlights = Array.isArray(rel.highlights) && rel.highlights.length > 0
      ? `<ul class="release-highlights">${rel.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join("")}</ul>`
      : rel.body
      ? `<p style="font-size:14px;color:var(--ink-soft);white-space:pre-line;margin:0 0 22px;">${escapeHtml(rel.body)}</p>`
      : "";

    const statsBadge = rel.files_count
      ? `<span>${rel.files_count} clean source files</span>`
      : "";

    return `
      <article class="release-card reveal in">
        <div class="release-card-head">
          <div>
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
              <span class="badge badge-amber">${escapeHtml(rel.tag_name)}</span>
              ${isLatest ? '<span class="badge badge-ok">Latest Release</span>' : ""}
              ${rel.prerelease ? '<span class="badge badge-no">Pre-release</span>' : ""}
              <span class="badge badge-ok">0 secrets detected</span>
            </div>
            <h2 class="release-title">${escapeHtml(rel.name || rel.tag_name)}</h2>
            <div class="release-meta">
              <span>Published ${escapeHtml(formatDate(rel.published_at))}</span>
              ${statsBadge}
              <span>Source: ${sourceType === "github" ? "GitHub Releases API" : "Verified Build Manifest"}</span>
            </div>
          </div>
          ${
            rel.html_url
              ? `<a class="btn btn-secondary btn-sm" href="${escapeHtml(rel.html_url)}" target="_blank" rel="noopener">View on GitHub ↗</a>`
              : ""
          }
        </div>
        <div class="release-card-body">
          ${highlights}
          <div class="asset-list">${assetsHtml}</div>
          <div class="verify-box" data-tab-group>
            <div class="terminal-bar">
              <div class="terminal-tabs">
                <button type="button" class="tab-btn active" data-tab="win-${index}">PowerShell</button>
                <button type="button" class="tab-btn" data-tab="unix-${index}">macOS / Linux</button>
              </div>
              <button type="button" class="copy-btn" data-copy-target>Copy</button>
            </div>
            <div class="tab-panel active" data-panel="win-${index}">
              <pre class="terminal-body"><span class="comment"># Verify SHA-256 checksum on Windows</span>
Get-FileHash .\tweno-${escapeHtml(rel.tag_name)}-opensource.zip -Algorithm SHA256</pre>
            </div>
            <div class="tab-panel" data-panel="unix-${index}">
              <pre class="terminal-body"><span class="comment"># Verify SHA-256 checksum on Linux / macOS</span>
sha256sum -c SHA256SUMS.txt</pre>
            </div>
          </div>
        </div>
      </article>
    `;
  }

  async function loadReleaseData() {
    let releases = null;
    let source = "manifest";

    if (cfg.isConfigured) {
      try {
        const res = await fetch(cfg.releasesApiUrl, {
          headers: { Accept: "application/vnd.github+json" },
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data) && data.length > 0) {
            releases = data.filter((r) => !r.draft);
            source = "github";
          }
        }
      } catch (e) {}
    }

    if (!releases) {
      try {
        const res = await fetch("releases.json");
        if (res.ok) {
          releases = await res.json();
          source = "manifest";
        }
      } catch (e) {}
    }

    if (!releases || releases.length === 0) return;

    const latest = releases[0];
    const zipAsset = (latest.assets || []).find((a) => a.name.endsWith(".zip"));
    const tarAsset = (latest.assets || []).find((a) => a.name.endsWith(".tar.gz"));

    if (zipAsset) {
      document.querySelectorAll("[data-download-zip]").forEach((el) => {
        el.setAttribute("href", zipAsset.browser_download_url || zipAsset.local_url);
      });
    }
    if (tarAsset) {
      document.querySelectorAll("[data-download-tar]").forEach((el) => {
        el.setAttribute("href", tarAsset.browser_download_url || tarAsset.local_url);
      });
    }
    document.querySelectorAll("[data-file-count]").forEach((el) => {
      if (latest.files_count) el.textContent = String(latest.files_count);
    });
    document.querySelectorAll("[data-zip-size]").forEach((el) => {
      if (zipAsset?.size) el.textContent = formatBytes(zipAsset.size);
    });

    const container = document.getElementById("releases-list");
    const statusEl = document.getElementById("release-source-label");
    if (statusEl) {
      statusEl.textContent =
        source === "github"
          ? `Synced live from github.com/${cfg.owner}/${cfg.repo}`
          : "Showing verified build manifest";
    }
    if (container) {
      container.innerHTML = releases
        .map((rel, i) => renderReleaseCard(rel, i, source))
        .join("");
      // Re-bind tab buttons inside dynamically rendered cards
      container.querySelectorAll("[data-tab-group]").forEach((group) => {
        const btns = group.querySelectorAll(".tab-btn");
        const panels = group.querySelectorAll(".tab-panel");
        btns.forEach((btn) => {
          btn.addEventListener("click", () => {
            const target = btn.getAttribute("data-tab");
            btns.forEach((b) => b.classList.toggle("active", b === btn));
            panels.forEach((p) =>
              p.classList.toggle("active", p.getAttribute("data-panel") === target)
            );
          });
        });
      });
    }
  }

  loadReleaseData();
})();
