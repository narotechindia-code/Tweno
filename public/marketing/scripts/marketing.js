/**
 * TWENO — MARKETING & HOMEPAGE ENGINE
 * God-Level Mouse Interactions: Magnetic Buttons, Lerp Cursor Glow, 3D Tilt & Interactive App Tabs
 */

(function () {
  'use strict';

  // ── 1. DUAL THEME ENGINE (DARK / LIGHT MODE) ───────────────────────────────
  const THEME_STORAGE_KEY = 'tweno-theme-mode';
  const htmlRoot = document.documentElement;
  const themeToggleBtn = document.getElementById('theme-toggle-btn');
  const themeIcon = document.getElementById('theme-icon');

  function getPreferredTheme() {
    const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
    if (savedTheme === 'light' || savedTheme === 'dark') {
      return savedTheme;
    }
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }

  function applyTheme(theme) {
    htmlRoot.setAttribute('data-theme', theme);
    localStorage.setItem(THEME_STORAGE_KEY, theme);

    if (themeIcon) {
      if (theme === 'light') {
        themeIcon.className = 'fa fa-sun';
        themeIcon.style.color = '#F59E0B';
        if (themeToggleBtn) themeToggleBtn.setAttribute('title', 'Switch to Dark Mode');
      } else {
        themeIcon.className = 'fa fa-moon';
        themeIcon.style.color = '';
        if (themeToggleBtn) themeToggleBtn.setAttribute('title', 'Switch to Light Mode');
      }
    }
  }

  const initialTheme = getPreferredTheme();
  applyTheme(initialTheme);

  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
      const currentTheme = htmlRoot.getAttribute('data-theme') || 'dark';
      const nextTheme = currentTheme === 'dark' ? 'light' : 'dark';
      applyTheme(nextTheme);
    });
  }

  // ── 2. LERP AMBIENT CURSOR GLOW FOLLOWER ──────────────────────────────────
  const cursorFollower = document.getElementById('cursor-glow-follower');
  let mouseX = window.innerWidth / 2;
  let mouseY = window.innerHeight / 2;
  let followerX = mouseX;
  let followerY = mouseY;
  let isCursorActive = false;

  window.addEventListener('mousemove', (e) => {
    mouseX = e.clientX;
    mouseY = e.clientY;
    if (!isCursorActive && cursorFollower) {
      cursorFollower.style.opacity = '1';
      isCursorActive = true;
    }
  }, { passive: true });

  window.addEventListener('mouseleave', () => {
    if (cursorFollower) cursorFollower.style.opacity = '0';
    isCursorActive = false;
  });

  function animateCursorFollower() {
    if (cursorFollower && isCursorActive) {
      followerX += (mouseX - followerX) * 0.12;
      followerY += (mouseY - followerY) * 0.12;
      cursorFollower.style.transform = `translate3d(${followerX}px, ${followerY}px, 0)`;
    }
    requestAnimationFrame(animateCursorFollower);
  }
  requestAnimationFrame(animateCursorFollower);

  // ── 3. INTERACTIVE MAGNETIC BUTTONS (PHYSICS ATTRACTION) ──────────────────
  const magneticWraps = document.querySelectorAll('.magnetic-btn-wrap');

  magneticWraps.forEach((wrap) => {
    const btn = wrap.querySelector('a, button');
    if (!btn) return;

    wrap.addEventListener('mousemove', (e) => {
      const rect = wrap.getBoundingClientRect();
      const x = e.clientX - (rect.left + rect.width / 2);
      const y = e.clientY - (rect.top + rect.height / 2);

      btn.style.transform = `translate3d(${x * 0.32}px, ${y * 0.32}px, 0)`;
    });

    wrap.addEventListener('mouseleave', () => {
      btn.style.transform = 'translate3d(0px, 0px, 0)';
    });
  });

  // ── 4. INTERACTIVE CLICK RIPPLE EFFECT ───────────────────────────────────
  document.addEventListener('click', (e) => {
    const target = e.target.closest('.bento-card, .btn-hero-primary, .btn-nav-cta, .mockup-side-item, .spotlight-box');
    if (!target) return;

    const ripple = document.createElement('span');
    ripple.className = 'click-ripple-fx';
    const rect = target.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height);
    const x = e.clientX - rect.left - size / 2;
    const y = e.clientY - rect.top - size / 2;

    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;

    target.style.position = target.style.position || 'relative';
    target.appendChild(ripple);

    setTimeout(() => { ripple.remove(); }, 650);
  });

  // ── 5. INTERACTIVE HERO DESKTOP APP TABS ──────────────────────────────────
  const mockupTabs = document.querySelectorAll('.mockup-side-item');
  const threadContainer = document.getElementById('mockup-thread-container');
  const userBubble = document.getElementById('mockup-user-bubble');
  const aiBubble = document.getElementById('mockup-ai-bubble');
  const citationsContainer = document.getElementById('mockup-citations-container');
  const inputLabel = document.getElementById('mockup-input-label');

  const tabScenarios = {
    inbox: {
      user: 'What are the active orders and recent WhatsApp interactions for Rajesh Sharma this week?',
      ai: '<strong>Found 2 active orders and 1 WhatsApp inquiry:</strong><br>• <strong>Order #ORD-8821:</strong> ₹4,499 (Delivered via courier today at 11:30 AM)<br>• <strong>Order #ORD-8904:</strong> ₹1,250 (Processing • WhatsApp confirmation dispatched)<br>• <strong>Customer Note:</strong> Inquired about product catalog via WhatsApp. Lead tagged as <em>High Value</em>.',
      citations: [
        { icon: 'fa-brands fa-whatsapp', color: '#25D366', text: 'WhatsApp Chat #4910' },
        { icon: 'fa fa-box', color: '#3B82F6', text: 'Orders Database' },
        { icon: 'fa fa-shield-halved', color: '#10B981', text: 'Verified Sync' }
      ],
      placeholder: 'Ask anything about customers, orders, or automations...'
    },
    whatsapp: {
      user: 'Show live WhatsApp Broadcast status for the Diwali Promotional Campaign.',
      ai: '<strong>WhatsApp Broadcast Campaign — Live Dispatch:</strong><br>• <strong>Total Audience:</strong> 12,400 Verified Contacts<br>• <strong>Delivered:</strong> 12,308 (99.2% Delivery Rate)<br>• <strong>Button Clicks:</strong> 3,842 click-throughs on <em>Track Offer</em> CTA.',
      citations: [
        { icon: 'fa-brands fa-whatsapp', color: '#25D366', text: 'Meta Cloud API' },
        { icon: 'fa fa-chart-line', color: '#8B5CF6', text: 'Live Analytics' }
      ],
      placeholder: 'Compose template or check campaign status...'
    },
    email: {
      user: 'Summarize all incoming enterprise support emails received in the last 2 hours.',
      ai: '<strong>Email Hub Summary (Last 2 Hours):</strong><br>• <strong>4 Inbound Emails</strong> routed through Zoho SMTP relay.<br>• 3 inquiries automatically resolved by AI Knowledge Base.<br>• 1 SLA-priority contract request forwarded to <em>Alex (Admin)</em>.',
      citations: [
        { icon: 'fa fa-envelope', color: '#3B82F6', text: 'Zoho SMTP Relay' },
        { icon: 'fa fa-robot', color: '#8B5CF6', text: 'AI Auto-Triaged' }
      ],
      placeholder: 'Search email threads or dispatch reply...'
    },
    campaigns: {
      user: 'What is our top-performing automation flow across WhatsApp and SMS?',
      ai: '<strong>Top Performing Flow: Abandoned Cart Recovery v2</strong><br>• <strong>Triggers:</strong> 30 minutes after checkout drop-off.<br>• <strong>Channel Split:</strong> WhatsApp (82% open) → SMS Fallback (18%).<br>• <strong>Revenue Recovered:</strong> ₹1,48,200 this month.',
      citations: [
        { icon: 'fa fa-bolt', color: '#10B981', text: 'Flow Engine' },
        { icon: 'fa fa-database', color: '#06B6D4', text: 'E-Commerce Sync' }
      ],
      placeholder: 'Create new automation trigger or schedule...'
    },
    knowledge: {
      user: 'What warranty policy is configured for international bulk distributors?',
      ai: '<strong>Knowledge Base Rule #KB-441:</strong><br>• <strong>Warranty Duration:</strong> 180 Days on all electronic components.<br>• <strong>Replacement Protocol:</strong> Auto-approve replacement upon RMA submission.<br>• <strong>Multi-Tenant Scope:</strong> Global Distributor Tier.',
      citations: [
        { icon: 'fa fa-cubes', color: '#F59E0B', text: 'Semantic Vector DB' },
        { icon: 'fa fa-lock', color: '#10B981', text: 'Tenant Protected' }
      ],
      placeholder: 'Search company docs or upload new guidelines...'
    },
    automations: {
      user: 'Run health diagnostic on all active webhooks and webhook subscribers.',
      ai: '<strong>Ingress Gateway & Webhook Diagnostics:</strong><br>• <strong>Cloudflare Ingress:</strong> 100% Operational (18ms avg edge latency)<br>• <strong>Inbound Webhooks:</strong> WhatsApp (Healthy), Stripe (Healthy), Shopify (Healthy)<br>• <strong>Zero Failed Deliveries in 24h.</strong>',
      citations: [
        { icon: 'fa fa-cloud', color: '#F38020', text: 'Cloudflare Edge' },
        { icon: 'fa fa-network-wired', color: '#10B981', text: '18ms Latency' }
      ],
      placeholder: 'Inspect webhook logs or test endpoint...'
    }
  };

  mockupTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const scenarioKey = tab.getAttribute('data-mockup-tab');
      const data = tabScenarios[scenarioKey];
      if (!data) return;

      mockupTabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');

      if (threadContainer) {
        threadContainer.style.opacity = '0.3';
        setTimeout(() => {
          if (userBubble) userBubble.textContent = data.user;
          if (aiBubble) aiBubble.innerHTML = data.ai;
          if (inputLabel) inputLabel.textContent = data.placeholder;

          if (citationsContainer) {
            citationsContainer.innerHTML = data.citations.map(c => 
              `<span class="mockup-citation-chip"><i class="${c.icon}" style="color:${c.color};"></i> ${c.text}</span>`
            ).join('');
          }
          threadContainer.style.opacity = '1';
        }, 180);
      }
    });
  });

  // ── 6. 3D CARD TILT & CURSOR SPOTLIGHT ────────────────────────────────────
  const tiltCards = document.querySelectorAll('.bento-card, .hero-mockup-window');

  tiltCards.forEach((card) => {
    let ticking = false;

    card.addEventListener('mousemove', (e) => {
      if (!ticking) {
        requestAnimationFrame(() => {
          const rect = card.getBoundingClientRect();
          const x = e.clientX - rect.left;
          const y = e.clientY - rect.top;

          const centerX = rect.width / 2;
          const centerY = rect.height / 2;
          const rotateX = ((y - centerY) / centerY) * -5;
          const rotateY = ((x - centerX) / centerX) * 5;

          card.style.setProperty('--mouse-x', `${x}px`);
          card.style.setProperty('--mouse-y', `${y}px`);
          card.style.transform = `perspective(1000px) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg) scale3d(1.01, 1.01, 1.01)`;
          ticking = false;
        });
        ticking = true;
      }
    });

    card.addEventListener('mouseleave', () => {
      card.style.transform = 'perspective(1000px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)';
    });
  });

  // ── 7. SCROLL-TRIGGERED ENTRANCE & EXIT ANIMATIONS ─────────────────────────
  const revealElements = document.querySelectorAll('.reveal-on-scroll');

  if ('IntersectionObserver' in window) {
    const scrollObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-revealed');
        } else {
          const rect = entry.boundingClientRect;
          if (rect.top > window.innerHeight || rect.bottom < 0) {
            entry.target.classList.remove('is-revealed');
          }
        }
      });
    }, {
      rootMargin: '0px 0px -40px 0px',
      threshold: 0.12
    });

    revealElements.forEach((el, index) => {
      const delay = (index % 3) * 0.12;
      el.style.transitionDelay = `${delay}s`;
      scrollObserver.observe(el);
    });
  } else {
    revealElements.forEach((el) => el.classList.add('is-revealed'));
  }

  // ── 8. HERO PARTICLE STARDUST CANVAS (60FPS LIGHTWEIGHT) ───────────────────
  const canvas = document.getElementById('hero-particles-canvas');
  if (canvas) {
    const ctx = canvas.getContext('2d');
    let particles = [];
    const particleCount = 28;

    function resizeCanvas() {
      canvas.width = canvas.parentElement.offsetWidth;
      canvas.height = canvas.parentElement.offsetHeight;
    }
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas, { passive: true });

    class Particle {
      constructor() {
        this.reset();
      }
      reset() {
        this.x = Math.random() * canvas.width;
        this.y = Math.random() * canvas.height;
        this.size = Math.random() * 2 + 0.8;
        this.speedX = (Math.random() - 0.5) * 0.4;
        this.speedY = (Math.random() - 0.5) * 0.4;
        this.opacity = Math.random() * 0.5 + 0.2;
      }
      update() {
        this.x += this.speedX;
        this.y += this.speedY;

        if (this.x < 0 || this.x > canvas.width || this.y < 0 || this.y > canvas.height) {
          this.reset();
        }
      }
      draw() {
        ctx.fillStyle = `rgba(129, 140, 248, ${this.opacity})`;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    for (let i = 0; i < particleCount; i++) {
      particles.push(new Particle());
    }

    function renderParticles() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      particles.forEach(p => {
        p.update();
        p.draw();
      });
      requestAnimationFrame(renderParticles);
    }
    requestAnimationFrame(renderParticles);
  }

  // ── 9. SPOTLIGHT SEARCH SIMULATION (⌘K / Ctrl+K) ─────────────────────────
  const spotlightTypedText = document.getElementById('spotlight-typed-text');
  const spotlightCard = document.getElementById('spotlight-demo-card');

  const demoQueries = [
    'refund policy for wholesale orders...',
    'recent WhatsApp customer interactions today...',
    'delivery success rate for marketing campaign...',
    'send automated WhatsApp order confirmation...'
  ];

  let queryIndex = 0;
  let charIndex = 0;
  let isDeleting = false;
  let typingTimer = null;

  function typeQueryLoop() {
    if (!spotlightTypedText) return;

    const currentQuery = demoQueries[queryIndex];

    if (!isDeleting) {
      charIndex++;
      spotlightTypedText.textContent = currentQuery.slice(0, charIndex);

      if (charIndex === currentQuery.length) {
        isDeleting = true;
        typingTimer = setTimeout(typeQueryLoop, 2600);
        return;
      }
    } else {
      charIndex--;
      spotlightTypedText.textContent = currentQuery.slice(0, charIndex);

      if (charIndex === 0) {
        isDeleting = false;
        queryIndex = (queryIndex + 1) % demoQueries.length;
        typingTimer = setTimeout(typeQueryLoop, 500);
        return;
      }
    }

    const speed = isDeleting ? 25 : 55;
    typingTimer = setTimeout(typeQueryLoop, speed);
  }

  setTimeout(typeQueryLoop, 1200);

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (spotlightCard) {
        spotlightCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
        spotlightCard.style.boxShadow = '0 0 40px rgba(99, 102, 241, 0.6)';
        setTimeout(() => { spotlightCard.style.boxShadow = ''; }, 2000);
      }
    }
  });

  // ── 10. STICKY HEADER & SMOOTH SCROLL ────────────────────────────────────
  const header = document.querySelector('.site-header');
  if (header) {
    window.addEventListener('scroll', () => {
      if (window.scrollY > 20) {
        header.classList.add('is-scrolled');
      } else {
        header.classList.remove('is-scrolled');
      }
    }, { passive: true });
  }

  const mobileToggle = document.getElementById('mobile-toggle');
  const navLinks = document.querySelector('.nav-links');
  if (mobileToggle && navLinks) {
    mobileToggle.addEventListener('click', () => {
      const isOpen = navLinks.style.display === 'flex';
      navLinks.style.display = isOpen ? 'none' : 'flex';
      if (!isOpen) {
        navLinks.style.flexDirection = 'column';
        navLinks.style.position = 'absolute';
        navLinks.style.top = '72px';
        navLinks.style.left = '0';
        navLinks.style.right = '0';
        navLinks.style.background = 'var(--bg-surface)';
        navLinks.style.padding = '24px';
        navLinks.style.borderBottom = '1px solid var(--border-default)';
        navLinks.style.gap = '16px';
        navLinks.style.boxShadow = '0 16px 32px rgba(0,0,0,0.2)';
      }
    });
  }

  document.querySelectorAll('a[href^="#"]').forEach((anchor) => {
    anchor.addEventListener('click', function (e) {
      const targetId = this.getAttribute('href').slice(1);
      const targetEl = document.getElementById(targetId);
      if (targetEl) {
        e.preventDefault();
        targetEl.scrollIntoView({ behavior: 'smooth' });
        if (navLinks && window.innerWidth <= 900) {
          navLinks.style.display = 'none';
        }
      }
    });
  });

  // Universal Loader Dismissal
  if (window.Loader) {
    setTimeout(() => {
      window.Loader.hide();
    }, 1400);
  }

})();
