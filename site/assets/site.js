(function () {
  const cfg = window.TWENO_CONFIG || {};
  const prefersReduced =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Hydrate version & links cleanly
  document.querySelectorAll("[data-repo-link]").forEach((el) => {
    el.setAttribute("href", cfg.repoUrl || "#");
  });
  document.querySelectorAll("[data-version]").forEach((el) => {
    el.textContent = cfg.tag || "v1.0.0";
  });

  // Cinematic opening loader curtain
  const loader = document.getElementById("cine-loader");
  const loaderBar = document.getElementById("loader-bar");
  const loaderPct = document.getElementById("loader-pct");

  function finishLoader() {
    if (loader) loader.classList.add("done");
    document.body.classList.remove("is-loading");
    requestAnimationFrame(() => document.body.classList.add("revealed"));
  }

  if (!loader || prefersReduced) {
    finishLoader();
  } else {
    document.body.classList.add("is-loading");
    const start = performance.now();
    const minDuration = 700;
    function tick(now) {
      const elapsed = now - start;
      const pct = Math.min(100, Math.round((elapsed / minDuration) * 100));
      if (loaderBar) loaderBar.style.width = `${pct}%`;
      if (loaderPct) loaderPct.textContent = `${pct}%`;
      if (elapsed < minDuration) requestAnimationFrame(tick);
      else setTimeout(finishLoader, 100);
    }
    requestAnimationFrame(tick);
    setTimeout(finishLoader, 1500);
  }

  // Smooth frosted blur veil page transition
  const veil = document.querySelector(".page-veil");
  window.addEventListener("pageshow", () => { if (veil) veil.classList.remove("active"); });
  document.addEventListener("click", (e) => {
    const link = e.target.closest("a[href]");
    if (!link || !veil) return;
    const href = link.getAttribute("href");
    if (
      !href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("http") ||
      link.hasAttribute("download") || link.getAttribute("target") === "_blank" ||
      e.metaKey || e.ctrlKey || e.shiftKey
    ) return;
    e.preventDefault();
    veil.classList.add("active");
    setTimeout(() => { window.location.href = href; }, 270);
  });

  // Mobile nav toggle
  const nav = document.querySelector(".nav");
  const toggle = document.querySelector(".mobile-toggle");
  if (toggle && nav) toggle.addEventListener("click", () => nav.classList.toggle("open"));

  // Scroll motion engine: pill dock, progress hairline, hero exit blur, 3D tilt
  const progressBar = document.querySelector(".scroll-progress");
  const hero = document.querySelector(".hero");
  const heroStage = document.querySelector(".hero-stage");
  const workbench = document.querySelector(".workbench");
  const orbs = document.querySelectorAll(".orb");

  let scheduled = false;
  function updateScroll() {
    scheduled = false;
    const y = window.scrollY || window.pageYOffset || 0;
    const docH = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    if (progressBar) progressBar.style.transform = `scaleX(${Math.min(1, Math.max(0, y / docH)).toFixed(4)})`;
    if (nav) nav.classList.toggle("scrolled", y > 48);
    if (prefersReduced) return;

    // Keep hero & Download button 100% crisp until scrolled well past them
    if (heroStage && y < 1050) {
      const blurStart = 280;
      const p = y <= blurStart ? 0 : Math.min(1, (y - blurStart) / 560);
      heroStage.style.transform = p === 0
        ? "translate3d(0, 0, 0) scale(1)"
        : `translate3d(0, ${(p * 42).toFixed(1)}px, 0) scale(${(1 - p * 0.035).toFixed(4)})`;
      heroStage.style.filter = p * 3.5 > 0.15 ? `blur(${(p * 3.5).toFixed(2)}px)` : "none";
      heroStage.style.opacity = Math.max(0.32, 1 - p * 0.62).toFixed(3);
    }

    if (workbench) {
      const rect = workbench.getBoundingClientRect();
      const vh = window.innerHeight || 800;
      const enter = Math.min(1, Math.max(0, (vh - rect.top) / (vh * 0.75)));
      workbench.style.setProperty("--tilt", `${((1 - enter) * 10).toFixed(2)}deg`);
      workbench.style.setProperty("--wb-scale", (0.94 + enter * 0.06).toFixed(4));
    }

    orbs.forEach((orb, idx) => {
      orb.style.marginTop = `${(-y * (idx + 1) * 0.04).toFixed(1)}px`;
    });
  }

  window.addEventListener("scroll", () => {
    if (!scheduled) { scheduled = true; requestAnimationFrame(updateScroll); }
  }, { passive: true });
  updateScroll();

  // Hero cursor glow & magnetic buttons
  if (hero && !prefersReduced) {
    hero.addEventListener("mousemove", (e) => {
      const r = hero.getBoundingClientRect();
      hero.style.setProperty("--mx", `${(((e.clientX - r.left) / r.width) * 100).toFixed(1)}%`);
      hero.style.setProperty("--my", `${(((e.clientY - r.top) / r.height) * 100).toFixed(1)}%`);
    });
  }

  if (!prefersReduced) {
    document.querySelectorAll(".btn-lg, .btn-primary, .btn-white").forEach((btn) => {
      btn.addEventListener("mousemove", (e) => {
        const r = btn.getBoundingClientRect();
        btn.style.transform = `translate(${((e.clientX - r.left - r.width / 2) * 0.14).toFixed(1)}px, ${((e.clientY - r.top - r.height / 2) * 0.18).toFixed(1)}px)`;
      });
      btn.addEventListener("mouseleave", () => { btn.style.transform = ""; });
    });
  }

  // Bento optical spotlight
  document.querySelectorAll(".card").forEach((card) => {
    card.addEventListener("mousemove", (e) => {
      const r = card.getBoundingClientRect();
      card.style.setProperty("--cx", `${e.clientX - r.left}px`);
      card.style.setProperty("--cy", `${e.clientY - r.top}px`);
    });
  });

  // Sliding pill tabs
  document.querySelectorAll("[data-tab-group]").forEach((group) => {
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

    function move(btn) {
      if (!indicator || !bar || !btn) return;
      indicator.style.width = `${btn.offsetWidth}px`;
      indicator.style.transform = `translateX(${btn.offsetLeft - 4}px)`;
    }

    btns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-tab");
        btns.forEach((b) => b.classList.toggle("active", b === btn));
        panels.forEach((p) => p.classList.toggle("active", p.getAttribute("data-panel") === target));
        move(btn);
      });
    });

    const active = group.querySelector(".tab-btn.active");
    if (active) {
      requestAnimationFrame(() => move(active));
      window.addEventListener("resize", () => move(group.querySelector(".tab-btn.active")));
    }
  });

  // Interactive 3-step explorer
  const archButtons = document.querySelectorAll(".arch-step-btn");
  const archPanels = document.querySelectorAll(".arch-detail-panel");
  archButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.getAttribute("data-arch");
      archButtons.forEach((b) => b.classList.toggle("active", b === btn));
      archPanels.forEach((p) => p.classList.toggle("active", p.getAttribute("data-arch-panel") === target));
    });
  });

  // Blur-to-sharp reveals & animated counters
  function animateCounter(el) {
    const raw = el.getAttribute("data-count-to");
    if (!raw || el.dataset.counted) return;
    const end = parseInt(raw, 10);
    if (Number.isNaN(end)) return;
    el.dataset.counted = "1";
    const suffix = el.getAttribute("data-count-suffix") || "";
    if (prefersReduced) { el.textContent = `${end}${suffix}`; return; }
    const start = performance.now();
    const dur = 1100;
    function frame(now) {
      const t = Math.min(1, (now - start) / dur);
      el.textContent = `${Math.round((1 - Math.pow(1 - t, 4)) * end)}${suffix}`;
      if (t < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  const reveals = document.querySelectorAll(".cine");
  if ("IntersectionObserver" in window && reveals.length > 0) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          entry.target.querySelectorAll("[data-count-to]").forEach(animateCounter);
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1, rootMargin: "0px 0px -30px 0px" });
    reveals.forEach((el) => io.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add("in"));
  }

  // Helpers
  function formatBytes(bytes) {
    if (!bytes || Number.isNaN(bytes)) return "";
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatDate(iso) {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
    } catch (e) { return ""; }
  }

  function escapeHtml(str) {
    return String(str || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function friendlyAssetInfo(name) {
    if (name.endsWith(".zip")) return { title: "TWENO Complete Package (Windows & All Devices)", sub: "Easy unzip-and-go bundle — clean, private, and ready for setup.", tag: "Recommended", primary: true };
    if (name.endsWith(".tar.gz")) return { title: "TWENO Complete Package (Linux & macOS)", sub: "Compact archive for cloud servers and desktop environments.", tag: "Archive", primary: false };
    return null;
  }

  function renderReleaseCard(rel, index) {
    const isLatest = index === 0;
    const downloadAssets = (rel.assets || [])
      .map((a) => ({ asset: a, meta: friendlyAssetInfo(a.name) }))
      .filter((item) => item.meta !== null);

    // Put ZIP (Recommended) first
    downloadAssets.sort((a, b) => (b.meta.primary ? 1 : 0) - (a.meta.primary ? 1 : 0));

    const assetsHtml = downloadAssets.map(({ asset, meta }) => `
      <div class="asset-row">
        <div class="asset-info">
          <div class="asset-name">
            <span>${escapeHtml(meta.title)}</span>
            <span class="badge ${meta.primary ? "badge-amber" : "badge-neutral"}">${escapeHtml(meta.tag)}</span>
            ${asset.size ? `<span style="font-weight:500;color:var(--ink-faint);font-size:12.5px;">${formatBytes(asset.size)}</span>` : ""}
          </div>
          <div class="asset-sub">${escapeHtml(meta.sub)}</div>
        </div>
        <div class="asset-actions">
          <a class="btn ${meta.primary ? "btn-primary" : "btn-secondary"} btn-sm" href="${escapeHtml(asset.browser_download_url || asset.local_url || "#")}" download>
            Download
          </a>
        </div>
      </div>
    `).join("");

    const highlights = [
      "Unified WhatsApp, Email, and SMS inbox in one calm workspace",
      "Visual conversation flows and instant automated replies",
      "Built-in AI assistant grounded in your own business information",
      "Fresh, private starting state with zero personal data or logins included",
      "Enhanced privacy, reliability, and multi-brand workspace protection",
    ];

    return `
      <article class="release-card cine in">
        <div class="release-card-head">
          <div>
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
              <span class="badge badge-amber">${escapeHtml(rel.tag_name)}</span>
              ${isLatest ? '<span class="badge badge-ok">Latest Release</span>' : ""}
              <span class="badge badge-ok">Clean &amp; Private</span>
            </div>
            <h2 class="release-title">TWENO ${escapeHtml(rel.tag_name)} — Business Edition</h2>
            <div class="release-meta">
              <span>Released ${escapeHtml(formatDate(rel.published_at))}</span>
              <span>Ready for your own workspace</span>
            </div>
          </div>
        </div>
        <div class="release-card-body">
          <ul class="release-highlights">${highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join("")}</ul>
          <div class="asset-list">${assetsHtml}</div>
        </div>
      </article>
    `;
  }

  async function loadReleaseData() {
    let releases = null;
    if (cfg.isConfigured) {
      try {
        const res = await fetch(cfg.releasesApiUrl, { headers: { Accept: "application/vnd.github+json" } });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data) && data.length > 0) releases = data.filter((r) => !r.draft);
        }
      } catch (e) {}
    }
    if (!releases) {
      try {
        const res = await fetch("releases.json");
        if (res.ok) releases = await res.json();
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
    document.querySelectorAll("[data-zip-size]").forEach((el) => {
      if (zipAsset?.size) el.textContent = formatBytes(zipAsset.size);
    });

    const container = document.getElementById("releases-list");
    const statusEl = document.getElementById("release-source-label");
    if (statusEl) statusEl.textContent = `Latest version ${latest.tag_name} ready to download`;
    if (container) container.innerHTML = releases.map((rel, i) => renderReleaseCard(rel, i)).join("");
  }

  loadReleaseData();
})();
