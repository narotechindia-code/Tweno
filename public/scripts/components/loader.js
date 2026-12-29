// ==========================================================================
// TWENO — UNIVERSAL HEXAGONAL LOGO FULL-SCREEN LOADER
// Hexagonal Border-Fill Progress Animation, Walking Logo Mascot, 60fps Physics
// ==========================================================================

class PenguinLoaderEngine {
  constructor() {
    this.root = document.getElementById('fullscreen-penguin-loader');
    if (!this.root) {
      this.root = document.createElement('div');
      this.root.id = 'fullscreen-penguin-loader';
      this.root.className = 'penguin-loader-overlay';
      document.body.appendChild(this.root);
    }
    this.totalPathLength = 742;
    this._renderHtml();
  }

  _renderHtml() {
    this.root.innerHTML = `
      <!-- Ambient Cyber Grid & Floating Sparkles -->
      <div class="hex-loader-background">
        <div class="hex-loader-grid"></div>
        <div class="hex-ambient-glow"></div>
      </div>

      <div class="hex-particles-track">
        <span class="hex-particle hp1"></span>
        <span class="hex-particle hp2"></span>
        <span class="hex-particle hp3"></span>
        <span class="hex-particle hp4"></span>
        <span class="hex-particle hp5"></span>
        <span class="hex-particle hp6"></span>
        <span class="hex-particle hp7"></span>
      </div>

      <!-- Center Hero Stage -->
      <div class="hex-loader-center-stage">
        <!-- Hexagon Frame & Walking Mascot -->
        <div class="hex-frame-container">
          <!-- Hexagonal Edge Loading Border SVG -->
          <svg class="hex-svg-overlay" viewBox="0 0 260 280">
            <defs>
              <!-- Light Mode Gradient -->
              <linearGradient id="hexGradLight" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#2563eb"/>
                <stop offset="50%" stop-color="#06b6d4"/>
                <stop offset="100%" stop-color="#10b981"/>
              </linearGradient>
              <!-- Dark Mode Gradient -->
              <linearGradient id="hexGradDark" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#38bdf8"/>
                <stop offset="50%" stop-color="#22d3ee"/>
                <stop offset="100%" stop-color="#34d399"/>
              </linearGradient>
            </defs>

            <!-- Base Inactive Hexagon Track -->
            <path class="hex-path-track" d="M 130,20 L 240,80 L 240,200 L 130,260 L 20,200 L 20,80 Z"/>

            <!-- Active Border-Fill Progress Hexagon -->
            <path id="hex-progress-stroke" class="hex-path-progress" d="M 130,20 L 240,80 L 240,200 L 130,260 L 20,200 L 20,80 Z"/>

            <!-- 6 Corner Nodes that illuminate dynamically -->
            <circle id="hex-node-1" class="hex-corner-node active" cx="130" cy="20"/>
            <circle id="hex-node-2" class="hex-corner-node" cx="240" cy="80"/>
            <circle id="hex-node-3" class="hex-corner-node" cx="240" cy="200"/>
            <circle id="hex-node-4" class="hex-corner-node" cx="130" cy="260"/>
            <circle id="hex-node-5" class="hex-corner-node" cx="20" cy="200"/>
            <circle id="hex-node-6" class="hex-corner-node" cx="20" cy="80"/>
          </svg>

          <!-- Inner Badge with Walking Official Brand Logo Mascot -->
          <div class="hex-inner-badge">
            <div class="hex-mascot-wrapper">
              <img src="/assets/logo.png" alt="TWENO Mascot" class="hex-logo-img" decoding="sync" fetchpriority="high" />
            </div>
          </div>

          <!-- Stepping Walking Feet -->
          <div class="hex-walking-feet">
            <div class="hex-foot left"></div>
            <div class="hex-foot right"></div>
          </div>

          <!-- Ground Shadow -->
          <div class="hex-walking-shadow"></div>
        </div>

        <!-- Metadata, Percentage Counter & Dynamic Status -->
        <div class="hex-loader-meta">
          <div class="hex-percentage-pill">
            <i class="fa fa-bolt-lightning"></i>
            <span id="penguin-loader-pct">0%</span>
          </div>

          <h2 class="hex-loader-title">TWENO</h2>
          <div class="hex-loader-status" id="penguin-loader-msg">
            <i class="fa fa-circle-notch fa-spin"></i> Initializing core engine...
          </div>
        </div>
      </div>
    `;
  }

  setProgress(pct, message) {
    const stroke = document.getElementById('hex-progress-stroke');
    const pctEl = document.getElementById('penguin-loader-pct');
    const msgEl = document.getElementById('penguin-loader-msg');
    const clamped = Math.min(100, Math.max(0, Math.round(pct)));

    if (stroke) {
      const offset = this.totalPathLength * (1 - clamped / 100);
      stroke.style.strokeDashoffset = `${offset}`;
    }

    // Illuminate corner nodes progressively
    const nodes = [
      { id: 'hex-node-1', threshold: 0 },
      { id: 'hex-node-2', threshold: 16 },
      { id: 'hex-node-3', threshold: 33 },
      { id: 'hex-node-4', threshold: 50 },
      { id: 'hex-node-5', threshold: 66 },
      { id: 'hex-node-6', threshold: 83 }
    ];

    nodes.forEach(n => {
      const el = document.getElementById(n.id);
      if (el) {
        if (clamped >= n.threshold) {
          el.classList.add('active');
        } else {
          el.classList.remove('active');
        }
      }
    });

    if (pctEl) pctEl.textContent = `${clamped}%`;
    if (message && msgEl) {
      msgEl.innerHTML = `<i class="fa fa-circle-notch fa-spin"></i> ${message}`;
    }
  }

  show(message = 'Loading workspace...') {
    const msgEl = document.getElementById('penguin-loader-msg');
    if (msgEl) msgEl.innerHTML = `<i class="fa fa-circle-notch fa-spin"></i> ${message}`;
    this.root.classList.add('active');
    this.setProgress(20, message);
  }

  hide() {
    this.setProgress(100, 'Command Center Ready!');
    setTimeout(() => {
      this.root.classList.remove('active');
    }, 400);
  }

  updateText(message) {
    const msgEl = document.getElementById('penguin-loader-msg');
    if (msgEl) msgEl.innerHTML = `<i class="fa fa-circle-notch fa-spin"></i> ${message}`;
  }

  // 3.2s+ Progressive Boot Sequence with Hexagonal Edge Fill
  async runBootSequence(minDurationMs = 3200) {
    this.root.classList.add('active');
    this.setProgress(5, 'Initializing TWENO Kernel & Theme Engine...');

    const stages = [
      { delay: 350, pct: 24, msg: 'Loading SQLite Database & Multi-Tenant Registry...' },
      { delay: 1000, pct: 50, msg: 'Connecting Omnichannel Dispatcher (WhatsApp & Email)...' },
      { delay: 1800, pct: 75, msg: 'Configuring Real-Time Event Bus & AI Services...' },
      { delay: 2500, pct: 95, msg: 'Building Command Center UI & Flow Canvases...' },
      { delay: minDurationMs, pct: 100, msg: 'Command Center Ready!' }
    ];

    stages.forEach(stage => {
      setTimeout(() => {
        this.setProgress(stage.pct, stage.msg);
      }, stage.delay);
    });

    return new Promise(resolve => {
      setTimeout(() => {
        this.hide();
        resolve();
      }, minDurationMs + 450);
    });
  }
}

window.Loader = new PenguinLoaderEngine();
