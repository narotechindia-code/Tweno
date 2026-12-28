(function () {
  const cfg = window.TWENO_CONFIG || {};
  const prefersReduced =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Hydrate version & links
  document.querySelectorAll("[data-repo-link]").forEach((el) => {
    el.setAttribute("href", cfg.repoUrl || "#");
  });
  document.querySelectorAll("[data-version]").forEach((el) => {
    el.textContent = cfg.tag || "v1.0.0";
  });

  // ── 1. Cinematic Opening Loader ──────────────────────────────────────────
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
    const minDuration = 680;
    function tick(now) {
      const elapsed = now - start;
      const pct = Math.min(100, Math.round((elapsed / minDuration) * 100));
      if (loaderBar) loaderBar.style.width = `${pct}%`;
      if (loaderPct) loaderPct.textContent = `${pct}%`;
      if (elapsed < minDuration) requestAnimationFrame(tick);
      else setTimeout(finishLoader, 90);
    }
    requestAnimationFrame(tick);
    setTimeout(finishLoader, 1450);
  }

  // ── 2. Smooth Blur-Veil Page Transition ──────────────────────────────────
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
    setTimeout(() => { window.location.href = href; }, 260);
  });

  // Mobile nav toggle
  const nav = document.querySelector(".nav");
  const toggle = document.querySelector(".mobile-toggle");
  if (toggle && nav) toggle.addEventListener("click", () => nav.classList.toggle("open"));

  // ── 3. Floating Cursor Micro-Label (Desktop Only) ────────────────────────
  const cursorTag = document.querySelector(".cursor-tag");
  if (cursorTag && window.matchMedia("(hover: hover)").matches) {
    document.addEventListener("mousemove", (e) => {
      cursorTag.style.setProperty("--tx", `${e.clientX + 16}px`);
      cursorTag.style.setProperty("--ty", `${e.clientY + 14}px`);
    }, { passive: true });
    document.querySelectorAll("[data-cursor-label]").forEach((el) => {
      el.addEventListener("mouseenter", () => {
        cursorTag.textContent = el.getAttribute("data-cursor-label");
        cursorTag.classList.add("visible");
      });
      el.addEventListener("mouseleave", () => cursorTag.classList.remove("visible"));
    });
  }

  // ── 4. Scrollytelling Word-by-Word Illumination Setup ────────────────────
  const manifestoEl = document.querySelector("[data-manifesto]");
  let manifestoWords = [];
  if (manifestoEl) {
    const rawHtml = manifestoEl.innerHTML.trim();
    // Preserve <span class="amber-mark">...</span> word highlights cleanly
    const temp = document.createElement("div");
    temp.innerHTML = rawHtml;
    const frag = document.createDocumentFragment();
    temp.childNodes.forEach((node) => {
      const isAmber = node.nodeType === 1 && node.classList && node.classList.contains("amber-mark");
      const text = node.textContent || "";
      text.split(/(\s+)/).forEach((part) => {
        if (!part) return;
        if (/^\s+$/.test(part)) {
          frag.appendChild(document.createTextNode(part));
        } else {
          const span = document.createElement("span");
          span.className = "manifesto-word" + (isAmber ? " amber" : "");
          span.textContent = part;
          frag.appendChild(span);
          manifestoWords.push(span);
        }
      });
    });
    manifestoEl.innerHTML = "";
    manifestoEl.appendChild(frag);
  }

  // ── 5. Scroll Engine: Dock, Progress, Delayed Hero Blur, 3D Tilt & Words ─
  const progressBar = document.querySelector(".scroll-progress");
  const hero = document.querySelector(".hero");
  const heroStage = document.querySelector(".hero-stage");
  const workbench = document.querySelector(".workbench");
  const orbs = document.querySelectorAll(".orb");
  const stackCards = document.querySelectorAll(".stack-card");

  let scheduled = false;
  function updateScroll() {
    scheduled = false;
    const y = window.scrollY || window.pageYOffset || 0;
    const vh = window.innerHeight || 800;
    const docH = Math.max(1, document.documentElement.scrollHeight - vh);
    if (progressBar) progressBar.style.transform = `scaleX(${Math.min(1, Math.max(0, y / docH)).toFixed(4)})`;
    if (nav) nav.classList.toggle("scrolled", y > 48);
    if (prefersReduced) return;

    // Keep hero & Download buttons 100% sharp until scrolled past 320px
    if (heroStage && y < 1150) {
      const blurStart = 320;
      const p = y <= blurStart ? 0 : Math.min(1, (y - blurStart) / 580);
      heroStage.style.transform = p === 0
        ? "translate3d(0, 0, 0) scale(1)"
        : `translate3d(0, ${(p * 40).toFixed(1)}px, 0) scale(${(1 - p * 0.032).toFixed(4)})`;
      heroStage.style.filter = p * 3.4 > 0.15 ? `blur(${(p * 3.4).toFixed(2)}px)` : "none";
      heroStage.style.opacity = Math.max(0.35, 1 - p * 0.58).toFixed(3);
    }

    // Scroll-linked 3D perspective flattening on showcase
    if (workbench) {
      const r = workbench.getBoundingClientRect();
      const enter = Math.min(1, Math.max(0, (vh - r.top) / (vh * 0.72)));
      workbench.style.setProperty("--tilt", `${((1 - enter) * 9).toFixed(2)}deg`);
      workbench.style.setProperty("--wb-scale", (0.945 + enter * 0.055).toFixed(4));
    }

    // Word-by-word illumination for editorial manifesto
    if (manifestoEl && manifestoWords.length > 0) {
      const r = manifestoEl.getBoundingClientRect();
      const progress = Math.min(1, Math.max(0, (vh * 0.82 - r.top) / (vh * 0.62)));
      const litCount = Math.round(progress * manifestoWords.length);
      manifestoWords.forEach((w, i) => w.classList.toggle("lit", i < litCount));
    }

    // Subtle depth scaling on sticky stacked cards
    if (window.innerWidth > 1020 && stackCards.length > 1) {
      stackCards.forEach((card, i) => {
        const next = stackCards[i + 1];
        if (!next) return;
        const nr = next.getBoundingClientRect();
        const overlap = Math.min(1, Math.max(0, (vh * 0.65 - nr.top) / (vh * 0.5)));
        const sc = 1 - overlap * 0.032;
        card.style.transform = `scale(${sc.toFixed(4)})`;
      });
    } else {
      stackCards.forEach((c) => { c.style.transform = ""; });
    }

    orbs.forEach((orb, idx) => {
      orb.style.marginTop = `${(-y * (idx + 1) * 0.035).toFixed(1)}px`;
    });
  }

  window.addEventListener("scroll", () => {
    if (!scheduled) { scheduled = true; requestAnimationFrame(updateScroll); }
  }, { passive: true });
  updateScroll();

  // Hero spotlight & magnetic buttons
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

  // ── 6. Interactive Stack Card 01: Live Inbox Channel Filter ──────────────
  const filterBtns = document.querySelectorAll("[data-channel-filter]");
  const inboxRows = document.querySelectorAll("[data-channel]");
  filterBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const f = btn.getAttribute("data-channel-filter");
      filterBtns.forEach((b) => b.classList.toggle("active", b === btn));
      inboxRows.forEach((row) => {
        row.classList.toggle("hidden", f !== "all" && row.getAttribute("data-channel") !== f);
      });
    });
  });

  // ── 7. Interactive Stack Card 02: Live AI Assistant Playground ───────────
  const AI_DEMOS = {
    delivery: {
      q: "Customer asked: \"Do you deliver on weekends?\"",
      a: "Yes! Express weekend delivery is available in all major cities. Orders placed before Friday 6 PM arrive Saturday morning — would you like me to reserve a slot?",
    },
    returns: {
      q: "Customer asked: \"What is your return policy?\"",
      a: "You have a full 7-day easy replacement window on every order. Simply reply with your order number and our team will arrange a free doorstep pickup.",
    },
    booking: {
      q: "Customer asked: \"Can I speak with someone today?\"",
      a: "Of course! I've alerted our support team and reserved the next available slot today between 3:00 PM and 5:00 PM. A teammate will join this chat shortly.",
    },
  };
  let typeTimer = null;
  const aiQ = document.getElementById("ai-question");
  const aiA = document.getElementById("ai-answer");
  const promptChips = document.querySelectorAll("[data-ai-prompt]");

  function playAiDemo(key) {
    const demo = AI_DEMOS[key];
    if (!demo || !aiQ || !aiA) return;
    clearInterval(typeTimer);
    aiQ.textContent = demo.q;
    aiA.textContent = "";
    if (prefersReduced) { aiA.textContent = demo.a; return; }
    let i = 0;
    typeTimer = setInterval(() => {
      i += 2;
      aiA.textContent = demo.a.slice(0, i);
      if (i >= demo.a.length) clearInterval(typeTimer);
    }, 18);
  }
  promptChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      promptChips.forEach((c) => c.classList.toggle("active", c === chip));
      playAiDemo(chip.getAttribute("data-ai-prompt"));
    });
  });
  if (aiQ && aiA) aiA.textContent = AI_DEMOS.delivery.a;

  // ── 8. Interactive Stack Card 03: Live Campaign Reach Simulator ──────────
  const simRange = document.getElementById("sim-range");
  const simCount = document.getElementById("sim-count");
  const simDelivered = document.getElementById("sim-delivered");
  const simReplies = document.getElementById("sim-replies");
  const simHours = document.getElementById("sim-hours");
  const simBar = document.getElementById("sim-bar");

  if (simRange) {
    function updateSim() {
      const n = Number(simRange.value) || 2500;
      const pct = ((n - 500) / (10000 - 500)) * 100;
      if (simCount) simCount.textContent = n.toLocaleString("en-US");
      if (simDelivered) simDelivered.textContent = Math.round(n * 0.98).toLocaleString("en-US");
      if (simReplies) simReplies.textContent = Math.round(n * 0.095).toLocaleString("en-US");
      if (simHours) simHours.textContent = `${Math.max(2, Math.round(n / 180))} hrs`;
      if (simBar) simBar.style.width = `${Math.max(12, Math.min(100, pct)).toFixed(0)}%`;
    }
    simRange.addEventListener("input", updateSim);
    updateSim();
  }

  // ── 9. Draggable Before / After Comparison Slider ────────────────────────
  const compare = document.getElementById("compare-shell");
  const handle = document.getElementById("compare-handle");
  if (compare && handle) {
    let dragging = false;
    function setSplit(pct) {
      const clamped = Math.max(12, Math.min(88, pct));
      compare.style.setProperty("--split", `${clamped.toFixed(1)}%`);
    }
    function updateFromClientX(clientX) {
      const r = compare.getBoundingClientRect();
      setSplit(((clientX - r.left) / r.width) * 100);
    }
    handle.addEventListener("pointerdown", (e) => {
      dragging = true;
      handle.setPointerCapture(e.pointerId);
    });
    compare.addEventListener("pointermove", (e) => {
      if (dragging) updateFromClientX(e.clientX);
    });
    window.addEventListener("pointerup", () => { dragging = false; });
    compare.addEventListener("click", (e) => {
      if (!e.target.closest("#compare-handle")) updateFromClientX(e.clientX);
    });
    document.querySelectorAll("[data-compare-preset]").forEach((btn) => {
      btn.addEventListener("click", () => setSplit(Number(btn.getAttribute("data-compare-preset"))));
    });
  }

  // ── 10. Blur-to-Sharp Reveals & Animated Counters ────────────────────────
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

  // ── 11. Releases Data Hydration (Clean Business Labels Only) ─────────────
  function formatBytes(bytes) {
    if (!bytes || Number.isNaN(bytes)) return "";
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  function formatDate(iso) {
    if (!iso) return "";
    try { return new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }); }
    catch (e) { return ""; }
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
      .filter((item) => item.meta !== null)
      .sort((a, b) => (b.meta.primary ? 1 : 0) - (a.meta.primary ? 1 : 0));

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
          <a class="btn ${meta.primary ? "btn-primary" : "btn-secondary"} btn-sm" href="${escapeHtml(asset.browser_download_url || asset.local_url || "#")}" download>Download</a>
        </div>
      </div>
    `).join("");

    const highlights = [
      "Now supports WhatsApp, Telegram, Discord, Email, and SMS in one calm inbox",
      "Instant automated replies with interactive buttons on Telegram and Discord",
      "Built-in AI assistant grounded in your own business information",
      "Clean business-friendly interface with zero technical clutter",
      "Fresh, private starting state with zero personal data or logins included",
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

    if (zipAsset) document.querySelectorAll("[data-download-zip]").forEach((el) => el.setAttribute("href", zipAsset.browser_download_url || zipAsset.local_url));
    if (tarAsset) document.querySelectorAll("[data-download-tar]").forEach((el) => el.setAttribute("href", tarAsset.browser_download_url || tarAsset.local_url));
    document.querySelectorAll("[data-zip-size]").forEach((el) => { if (zipAsset?.size) el.textContent = formatBytes(zipAsset.size); });

    const container = document.getElementById("releases-list");
    const statusEl = document.getElementById("release-source-label");
    if (statusEl) statusEl.textContent = `Latest version ${latest.tag_name} ready to download`;
    if (container) container.innerHTML = releases.map((rel, i) => renderReleaseCard(rel, i)).join("");
  }

  loadReleaseData();
})();
