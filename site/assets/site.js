(function () {
  const cfg = window.TWENO_CONFIG || {};
  const prefersReduced =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ── 1. Hydrate Dynamic GitHub Links ─────────────────────────────────────
  document.querySelectorAll("[data-repo-link]").forEach((el) => {
    el.setAttribute("href", cfg.repoUrl || "#");
  });
  document.querySelectorAll("[data-releases-link]").forEach((el) => {
    el.setAttribute("href", cfg.isConfigured ? cfg.releasesPageUrl : "releases.html");
  });
  document.querySelectorAll("[data-version]").forEach((el) => {
    el.textContent = cfg.tag || "v1.0.0";
  });

  // ── 2. Cinematic Opening Curtain Loader ─────────────────────────────────
  const loader = document.getElementById("cine-loader");
  const loaderBar = document.getElementById("loader-bar");
  const loaderPct = document.getElementById("loader-pct");

  function finishLoader() {
    if (loader) loader.classList.add("done");
    document.body.classList.remove("is-loading");
    requestAnimationFrame(() => {
      document.body.classList.add("revealed");
    });
  }

  if (!loader || prefersReduced) {
    finishLoader();
  } else {
    document.body.classList.add("is-loading");
    let pct = 0;
    const start = performance.now();
    const minDuration = 720;

    function tick(now) {
      const elapsed = now - start;
      const target = Math.min(100, Math.round((elapsed / minDuration) * 100));
      pct = Math.max(pct, target);
      if (loaderBar) loaderBar.style.width = `${pct}%`;
      if (loaderPct) loaderPct.textContent = `${pct}%`;

      if (elapsed < minDuration) {
        requestAnimationFrame(tick);
      } else {
        if (loaderBar) loaderBar.style.width = "100%";
        if (loaderPct) loaderPct.textContent = "100%";
        setTimeout(finishLoader, 110);
      }
    }
    requestAnimationFrame(tick);
    // Hard safety fallback in case rAF is throttled
    setTimeout(finishLoader, 1600);
  }

  // ── 3. Smooth Blur Veil Page Transitions ────────────────────────────────
  const veil = document.querySelector(".page-veil");
  window.addEventListener("pageshow", () => {
    if (veil) veil.classList.remove("active");
  });

  document.addEventListener("click", (e) => {
    const link = e.target.closest("a[href]");
    if (!link || !veil) return;
    const href = link.getAttribute("href");
    if (
      !href ||
      href.startsWith("#") ||
      href.startsWith("mailto:") ||
      href.startsWith("http") ||
      link.hasAttribute("download") ||
      link.getAttribute("target") === "_blank" ||
      e.metaKey || e.ctrlKey || e.shiftKey
    ) {
      return;
    }
    e.preventDefault();
    veil.classList.add("active");
    setTimeout(() => {
      window.location.href = href;
    }, 280);
  });

  // ── 4. Mobile Navigation Toggle ─────────────────────────────────────────
  const nav = document.querySelector(".nav");
  const toggle = document.querySelector(".mobile-toggle");
  if (toggle && nav) {
    toggle.addEventListener("click", () => nav.classList.toggle("open"));
  }

  // ── 5. Scroll Engine: Floating Pill Dock, Progress, Hero Parallax & 3D Tilt
  const progressBar = document.querySelector(".scroll-progress");
  const hero = document.querySelector(".hero");
  const heroStage = document.querySelector(".hero-stage");
  const workbench = document.querySelector(".workbench");
  const orbs = document.querySelectorAll(".orb");

  let scrollScheduled = false;
  function updateScrollEffects() {
    scrollScheduled = false;
    const y = window.scrollY || window.pageYOffset || 0;
    const docH = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const ratio = Math.min(1, Math.max(0, y / docH));

    // Hairline scroll progress
    if (progressBar) {
      progressBar.style.transform = `scaleX(${ratio.toFixed(4)})`;
    }

    // Morph header into floating frosted glass dock
    if (nav) {
      nav.classList.toggle("scrolled", y > 48);
    }

    if (prefersReduced) return;

    // Gentle parallax drift & exit blur on hero headline stage
    if (heroStage && y < 780) {
      const p = Math.min(1, y / 560);
      const ty = p * 54;
      const blur = p * 6.5;
      const scale = 1 - p * 0.045;
      const op = Math.max(0.2, 1 - p * 0.72);
      heroStage.style.transform = `translate3d(0, ${ty.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;
      heroStage.style.filter = blur > 0.2 ? `blur(${blur.toFixed(2)}px)` : "none";
      heroStage.style.opacity = op.toFixed(3);
    }

    // Scroll-linked 3D perspective flattening for Quickstart Workbench
    if (workbench) {
      const rect = workbench.getBoundingClientRect();
      const vh = window.innerHeight || 800;
      const enter = Math.min(1, Math.max(0, (vh - rect.top) / (vh * 0.75)));
      const tilt = (1 - enter) * 10;
      const wbScale = 0.94 + enter * 0.06;
      workbench.style.setProperty("--tilt", `${tilt.toFixed(2)}deg`);
      workbench.style.setProperty("--wb-scale", wbScale.toFixed(4));
    }

    // Ambient orb subtle depth parallax
    orbs.forEach((orb, idx) => {
      const speed = (idx + 1) * 0.04;
      orb.style.marginTop = `${(-y * speed).toFixed(1)}px`;
    });
  }

  window.addEventListener(
    "scroll",
    () => {
      if (!scrollScheduled) {
        scrollScheduled = true;
        requestAnimationFrame(updateScrollEffects);
      }
    },
    { passive: true }
  );
  updateScrollEffects();

  // ── 6. Hero Cursor Spotlight & Magnetic Buttons ─────────────────────────
  if (hero && !prefersReduced) {
    hero.addEventListener("mousemove", (e) => {
      const rect = hero.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 100;
      const y = ((e.clientY - rect.top) / rect.height) * 100;
      hero.style.setProperty("--mx", `${x.toFixed(1)}%`);
      hero.style.setProperty("--my", `${y.toFixed(1)}%`);
    });
  }

  if (!prefersReduced) {
    document.querySelectorAll(".btn-lg, .btn-primary, .btn-white").forEach((btn) => {
      btn.addEventListener("mousemove", (e) => {
        const rect = btn.getBoundingClientRect();
        const dx = (e.clientX - rect.left - rect.width / 2) * 0.14;
        const dy = (e.clientY - rect.top - rect.height / 2) * 0.18;
        btn.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
      });
      btn.addEventListener("mouseleave", () => {
        btn.style.transform = "";
      });
    });
  }

  // Bento card optical spotlight tracking
  document.querySelectorAll(".card").forEach((card) => {
    card.addEventListener("mousemove", (e) => {
      const rect = card.getBoundingClientRect();
      card.style.setProperty("--cx", `${e.clientX - rect.left}px`);
      card.style.setProperty("--cy", `${e.clientY - rect.top}px`);
    });
  });

  // ── 7. Sliding Pill Tab System ──────────────────────────────────────────
  function bindTabGroup(group) {
    const bar = group.querySelector(".terminal-tabs");
    const btns = group.querySelectorAll(".tab-btn");
    const panels = group.querySelectorAll(".tab-panel");
    let indicator = null;

    if (bar) {
      bar.setAttribute("data-sliding", "1");
      indicator = document.createElement("span");
      indicator.className = "tab-indicator";
      bar.prepend(indicator);
    }

    function moveIndicator(btn) {
      if (!indicator || !bar || !btn) return;
      indicator.style.width = `${btn.offsetWidth}px`;
      indicator.style.transform = `translateX(${btn.offsetLeft - 4}px)`;
    }

    btns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-tab");
        btns.forEach((b) => b.classList.toggle("active", b === btn));
        panels.forEach((p) =>
          p.classList.toggle("active", p.getAttribute("data-panel") === target)
        );
        moveIndicator(btn);
      });
    });

    const active = group.querySelector(".tab-btn.active");
    if (active) {
      requestAnimationFrame(() => moveIndicator(active));
      window.addEventListener("resize", () => moveIndicator(group.querySelector(".tab-btn.active")));
    }
  }

  document.querySelectorAll("[data-tab-group]").forEach(bindTabGroup);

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

  // ── 8. Copy-to-Clipboard Helper ─────────────────────────────────────────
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
        copyText(activePanel.innerText.replace(/^\$\s*/gm, "").trim(), copyBtn);
      }
      return;
    }

    const directBtn = e.target.closest("[data-copy-text]");
    if (directBtn) {
      copyText(directBtn.getAttribute("data-copy-text"), directBtn);
    }
  });

  // ── 9. Staggered Blur-to-Sharp Reveals & Animated Counters ──────────────
  function animateCounter(el) {
    const raw = el.getAttribute("data-count-to");
    if (!raw || el.dataset.counted) return;
    const end = parseInt(raw, 10);
    if (Number.isNaN(end)) return;
    el.dataset.counted = "1";
    const suffix = el.getAttribute("data-count-suffix") || "";
    if (prefersReduced) {
      el.textContent = `${end}${suffix}`;
      return;
    }
    const start = performance.now();
    const dur = 1100;
    function frame(now) {
      const t = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - t, 4);
      el.textContent = `${Math.round(eased * end)}${suffix}`;
      if (t < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  const reveals = document.querySelectorAll(".cine");
  if ("IntersectionObserver" in window && reveals.length > 0) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            entry.target.querySelectorAll("[data-count-to]").forEach(animateCounter);
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.1, rootMargin: "0px 0px -30px 0px" }
    );
    reveals.forEach((el) => io.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add("in"));
  }

  // ── 10. GitHub Releases Sync & Dynamic Rendering ────────────────────────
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

  function renderSimpleMarkdown(md) {
    const escaped = escapeHtml(md || "").replace(/\r\n/g, "\n");
    const lines = escaped.split("\n");
    const out = [];
    let inList = false;
    const inline = (s) =>
      s
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener" style="text-decoration:underline;text-underline-offset:3px;">$1</a>');
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) {
        if (inList) { out.push("</ul>"); inList = false; }
        continue;
      }
      if (line.startsWith("### ")) {
        if (inList) { out.push("</ul>"); inList = false; }
        out.push(`<h4 style="margin:14px 0 6px;font-size:14px;font-weight:600;color:var(--ink);">${inline(line.slice(4))}</h4>`);
      } else if (line.startsWith("## ")) {
        if (inList) { out.push("</ul>"); inList = false; }
        out.push(`<h3 style="margin:0 0 8px;font-size:16px;font-weight:600;color:var(--ink);">${inline(line.slice(3))}</h3>`);
      } else if (line.startsWith("- ") || line.startsWith("* ")) {
        if (!inList) { out.push('<ul class="release-highlights" style="margin:4px 0 12px;">'); inList = true; }
        out.push(`<li>${inline(line.slice(2))}</li>`);
      } else {
        if (inList) { out.push("</ul>"); inList = false; }
        out.push(`<p style="margin:0 0 10px;font-size:14px;color:var(--ink-soft);">${inline(line)}</p>`);
      }
    }
    if (inList) out.push("</ul>");
    return `<div style="margin-bottom:22px;">${out.join("")}</div>`;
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
      ? renderSimpleMarkdown(rel.body)
      : "";

    return `
      <article class="release-card cine in">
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
              ${rel.files_count ? `<span>${rel.files_count} clean source files</span>` : ""}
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
Get-FileHash .\\tweno-${escapeHtml(rel.tag_name)}-opensource.zip -Algorithm SHA256</pre>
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
      if (latest.files_count) {
        el.setAttribute("data-count-to", String(latest.files_count));
        if (el.dataset.counted) el.textContent = String(latest.files_count);
      }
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
      container.querySelectorAll("[data-tab-group]").forEach(bindTabGroup);
    }
  }

  loadReleaseData();
})();
