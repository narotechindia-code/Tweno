const fs = require('fs');
const path = require('path');

const appJsPath = path.join(__dirname, '../public/scripts/app.js');
let appJs = fs.readFileSync(appJsPath, 'utf8');

// 1. Add '/media' to routes
if (!appJs.includes("'/media': () => this.renderMediaLibrary()")) {
  appJs = appJs.replace(
    "'/campaigns': () => this.renderCampaigns(),",
    "'/campaigns': () => this.renderCampaigns(),\n      '/media': () => this.renderMediaLibrary(),"
  );
}

// 2. Replace initShell
const oldInitShellRegex = /async initShell\(\) \{[\s\S]*?console\.error\('Shell error:', e\.message\);\s*\}\s*\}/;
const newInitShell = `async initShell() {
    document.querySelectorAll('.nav-item').forEach(el => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        const path = el.getAttribute('data-path');
        this.navigate(path);
      });
    });

    const toggleBtn = document.getElementById('sidebar-toggle-btn');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        document.getElementById('sidebar').classList.toggle('collapsed');
      });
    }

    const searchBtn = document.getElementById('global-search-trigger');
    if (searchBtn) {
      searchBtn.addEventListener('click', () => window.CommandPalette.open());
    }

    const notifBtn = document.getElementById('notifications-btn');
    if (notifBtn) {
      notifBtn.addEventListener('click', () => this.openNotificationsModal());
    }

    const orgSelector = document.getElementById('org-selector-btn');
    if (orgSelector) {
      orgSelector.addEventListener('click', () => this.openOrgSwitcherModal());
    }

    try {
      const auth = await window.api.get('/auth/me');
      const org = auth.currentOrganization;
      const branding = org?.branding || {};
      const appearance = org?.appearance || {};

      if (org) {
        document.getElementById('active-org-display').textContent = org.name;
        
        // Dynamic Branding & White-Label Face
        const brandName = branding.app_name || org.name;
        const brandTitle = branding.site_title || (brandName + ' — Omnichannel SaaS Platform');
        
        const titleEl = document.getElementById('page-site-title');
        if (titleEl) titleEl.textContent = brandTitle;
        else document.title = brandTitle;

        const favEl = document.getElementById('page-favicon');
        if (favEl && branding.favicon_url) favEl.href = branding.favicon_url;

        const brandTextEl = document.getElementById('app-brand-text');
        if (brandTextEl) brandTextEl.textContent = brandName.toUpperCase();

        const badgeEl = document.getElementById('app-brand-badge');
        if (badgeEl) {
          if (branding.compact_logo_url) {
            badgeEl.innerHTML = \`<img src="\${branding.compact_logo_url}" alt="logo" style="width: 100%; height: 100%; border-radius: 4px; object-fit: contain;" />\`;
          } else {
            const initials = brandName.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase() || 'TB';
            badgeEl.textContent = initials;
          }
        }

        // Dynamic Appearance Engine Application
        const theme = appearance.theme || 'dark';
        document.documentElement.setAttribute('data-theme', theme);
        
        const density = appearance.density || 'comfortable';
        document.documentElement.setAttribute('data-density', density);

        if (appearance.primary_color) {
          document.documentElement.style.setProperty('--primary', appearance.primary_color);
        }
        if (appearance.font_family) {
          document.documentElement.style.setProperty('--font-sans', \`'\${appearance.font_family}', -apple-system, BlinkMacSystemFont, sans-serif\`);
        }
        if (appearance.border_radius) {
          const rSm = appearance.border_radius === 'sharp' ? '0px' : appearance.border_radius === 'rounded' ? '8px' : '4px';
          const rMd = appearance.border_radius === 'sharp' ? '0px' : appearance.border_radius === 'rounded' ? '12px' : '6px';
          document.documentElement.style.setProperty('--radius-sm', rSm);
          document.documentElement.style.setProperty('--radius-md', rMd);
        }

        // Dynamic Channel Capability & Feature Flag Sidebar Filtering
        const waNav = document.getElementById('nav-whatsapp');
        const flowsNav = document.getElementById('nav-flows');
        if (waNav) waNav.style.display = org.whatsapp_enabled === 0 ? 'none' : 'flex';
        if (flowsNav) flowsNav.style.display = org.whatsapp_enabled === 0 || org.flow_builder_enabled === 0 ? 'none' : 'flex';

        const emNav = document.getElementById('nav-email');
        if (emNav) emNav.style.display = org.email_enabled === 0 ? 'none' : 'flex';

        const smsNav = document.getElementById('nav-sms');
        if (smsNav) smsNav.style.display = org.sms_enabled === 0 ? 'none' : 'flex';

        const medNav = document.getElementById('nav-media');
        if (medNav) medNav.style.display = org.media_library_enabled === 0 ? 'none' : 'flex';

        const devNav = document.getElementById('nav-developer');
        if (devNav) devNav.style.display = org.developer_api_enabled === 0 ? 'none' : 'flex';

        const aiNav = document.getElementById('nav-ai');
        if (aiNav) aiNav.style.display = org.ai_enabled === 0 ? 'none' : 'flex';
      }

      if (auth.user) {
        document.getElementById('user-name-display').textContent = auth.user.name;
        document.getElementById('user-role-display').textContent = auth.user.role;
        const initials = auth.user.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase() || 'U';
        document.getElementById('user-avatar-display').textContent = initials;
      }

      const notifData = await window.api.get('/auth/notifications');
      const unreadCount = notifData.unreadCount || 0;
      const notifBadge = document.getElementById('topbar-notif-badge');
      if (notifBadge) {
        if (unreadCount > 0) {
          notifBadge.textContent = unreadCount;
          notifBadge.style.display = 'inline-flex';
        } else {
          notifBadge.style.display = 'none';
        }
      }

      const statsRes = await window.api.get('/stats/overview');
      const unreadConvs = statsRes.data?.unreadConversations || 0;
      const inboxBadge = document.getElementById('inbox-badge-count');
      if (inboxBadge) {
        if (unreadConvs > 0) {
          inboxBadge.textContent = unreadConvs;
          inboxBadge.style.display = 'inline-flex';
        } else {
          inboxBadge.style.display = 'none';
        }
      }
    } catch (e) {
      console.error('Shell error:', e.message);
    }
  }`;

appJs = appJs.replace(oldInitShellRegex, newInitShell);

// 3. Replace openOrgSwitcherModal with Clean Tenant Switcher + Create Client Wizard button
const oldOrgSwitcherRegex = /async openOrgSwitcherModal\(\) \{[\s\S]*?switchOrganization\(orgId\) \{[\s\S]*?\}, 400\);\s*\}/;
const newOrgSwitcher = `async openOrgSwitcherModal() {
    try {
      const auth = await window.api.get('/auth/me');
      const orgs = auth.organizations || [];
      const currentOrg = auth.currentOrganization;

      const bodyHtml = \`
        <div>
          <p style="font-size: 12px; color: var(--text-secondary); margin-bottom: 12px;">
            Switch active organization context to view isolated customer data, order streams, media assets, and campaigns.
          </p>
          <div style="display: flex; flex-direction: column; gap: 8px; margin-bottom: 14px; max-height: 280px; overflow-y: auto;">
            \${orgs.map(o => \`
              <div style="padding: 10px 12px; border: 1px solid \${o.id === currentOrg?.id ? 'var(--primary)' : 'var(--border-subtle)'}; background: \${o.id === currentOrg?.id ? 'var(--primary-subtle)' : 'var(--bg-surface)'}; border-radius: var(--radius-sm); display: flex; justify-content: space-between; align-items: center; cursor: pointer;" onclick="window.router.switchOrganization('\${o.id}')">
                <div>
                  <div style="font-weight: 700; font-size: 13px;">\${o.name}</div>
                  <div style="font-size: 11px; color: var(--text-muted);">
                    Plan: \${o.plan} • Channels: 
                    \${o.whatsapp_enabled ? 'WA ' : ''}\${o.email_enabled ? 'EM ' : ''}\${o.sms_enabled ? 'SMS' : ''}
                  </div>
                </div>
                \${o.id === currentOrg?.id ? '<span class="badge badge-primary">Active Context</span>' : '<button type="button" class="btn btn-sm btn-secondary">Switch</button>'}
              </div>
            \`).join('')}
          </div>
        </div>
      \`;

      window.Modal.open({
        title: 'Multi-Tenant Organization Switcher',
        bodyHtml,
        footerHtml: \`
          <button type="button" class="btn btn-secondary" onclick="window.Modal.close()">Close</button>
          <button type="button" class="btn btn-primary" onclick="window.Modal.close(); window.ClientWizard.open(() => window.router.renderAdmin());">+ Create Client Organization</button>
        \`,
        size: 'md'
      });
    } catch (e) {
      window.Toast.error('Org Switcher Error', e.message);
    }
  }

  switchOrganization(orgId) {
    localStorage.setItem('active_org_id', orgId);
    localStorage.setItem('tweno_org_id', orgId);
    window.api.setOrganization(orgId);
    window.Toast.success('Context Switched', 'Loading client data...');
    window.Modal.close();
    setTimeout(() => {
      window.location.reload();
    }, 300);
  }`;

appJs = appJs.replace(oldOrgSwitcherRegex, newOrgSwitcher);

// 4. Add renderMediaLibrary & openMediaUploadModal
const mediaLibraryMethods = `
  // ==========================================
  // VIEW: MEDIA LIBRARY & OBJECT ASSET STORAGE
  // ==========================================
  async renderMediaLibrary(category = 'all', search = '') {
    const main = document.getElementById('main-content');
    try {
      const res = await window.api.get(\`/media?category=\${category}&search=\${encodeURIComponent(search)}\`);
      const assets = res.data || [];
      const metrics = res.metrics || { totalAssets: 0, totalStorageMB: '0.00' };

      main.innerHTML = \`
        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 18px;">
          <div>
            <h1 style="font-size: 18px; font-weight: 800;">Media & Document Library</h1>
            <p style="font-size: 12px; color: var(--text-muted); margin-top: 2px;">Dedicated client asset storage, AI document ingestion sources, and flow drafting.</p>
          </div>
          <div style="display: flex; gap: 8px;">
            <button type="button" class="btn btn-primary" id="med-upload-btn">\${ICONS.plus} Upload Asset</button>
          </div>
        </div>

        <div class="stats-grid" style="grid-template-columns: repeat(3, 1fr); margin-bottom: 16px;">
          <div class="kpi-card">
            <div class="kpi-header"><span class="kpi-title">TOTAL ASSETS</span><span class="badge badge-primary">FILES</span></div>
            <div class="kpi-value">\${metrics.totalAssets}</div>
            <div class="kpi-subtext">Isolated client media assets</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-header"><span class="kpi-title">STORAGE USAGE</span><span class="badge badge-info">DISK</span></div>
            <div class="kpi-value">\${metrics.totalStorageMB} MB</div>
            <div class="kpi-subtext">Of 5,000 MB storage quota</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-header"><span class="kpi-title">AI KNOWLEDGE SOURCES</span><span class="badge badge-success">AI</span></div>
            <div class="kpi-value">\${assets.filter(a => a.is_ai_knowledge_source).length}</div>
            <div class="kpi-subtext">Documents indexed for AI assistant</div>
          </div>
        </div>

        <div class="table-container">
          <div class="table-toolbar">
            <div class="table-toolbar-left">
              <input type="text" class="form-input table-search-input" id="med-search-input" value="\${search}" placeholder="Search file name or tags..." />
              <select class="form-select table-filter-select" id="med-cat-filter">
                <option value="all" \${category === 'all' ? 'selected' : ''}>All Categories</option>
                <option value="image" \${category === 'image' ? 'selected' : ''}>Images</option>
                <option value="document" \${category === 'document' ? 'selected' : ''}>Documents</option>
                <option value="pdf" \${category === 'pdf' ? 'selected' : ''}>PDFs</option>
                <option value="video" \${category === 'video' ? 'selected' : ''}>Videos</option>
                <option value="audio" \${category === 'audio' ? 'selected' : ''}>Audio</option>
              </select>
            </div>
            <div class="table-toolbar-right">
              <span style="font-size: 11.5px; color: var(--text-muted);">\${assets.length} Assets Found</span>
            </div>
          </div>

          <div style="padding: 16px;">
            <!-- Dropzone Container -->
            <div class="media-dropzone" id="main-media-dropzone" style="margin-bottom: 16px;">
              <div style="font-size: 28px; margin-bottom: 6px;">📂</div>
              <div style="font-weight: 700; font-size: 13px;">Drag and drop files here, or click to upload</div>
              <div style="font-size: 11px; color: var(--text-muted); margin-top: 4px;">PNG, JPG, SVG, PDF, DOCX, TXT, CSV, MP4, MP3 (Max 50MB)</div>
              <input type="file" id="main-media-file-input" style="display: none;" />
            </div>

            \${assets.length > 0 ? \`
              <div class="media-grid">
                \${assets.map(a => \`
                  <div class="media-card">
                    <div class="media-preview-box">
                      \${a.category === 'image' ? \`
                        <img src="/api/v1/media/\${a.id}/file" alt="\${a.original_name}" loading="lazy" />
                      \` : \`
                        <div class="file-icon-placeholder">\${a.category === 'pdf' ? '📕' : a.category === 'video' ? '🎬' : a.category === 'audio' ? '🎵' : '📄'}</div>
                      \`}
                      \${a.is_ai_knowledge_source ? '<div class="media-badge-ai">AI Ingested</div>' : ''}
                    </div>

                    <div class="media-info">
                      <div class="media-title" title="\${a.original_name}">\${a.original_name}</div>
                      <div class="media-meta">
                        <span>\${(a.file_size / 1024).toFixed(1)} KB</span>
                        <span class="badge badge-neutral" style="font-size: 9px;">Used: \${a.usage_count || 0}</span>
                      </div>
                    </div>

                    <div class="media-actions">
                      <div style="display: flex; gap: 4px;">
                        <a href="/api/v1/media/\${a.id}/file" target="_blank" class="action-btn-sm" title="View / Download">\${ICONS.eye}</a>
                        <button type="button" class="action-btn-sm" title="Ingest into AI Knowledge Base" onclick="window.router.ingestMediaToAI('\${a.id}', '\${a.original_name}')">🤖 AI</button>
                        <button type="button" class="action-btn-sm" title="Draft Conversation Flow" onclick="window.router.draftFlowFromMedia('\${a.id}', '\${a.original_name}')">⚡ Flow</button>
                      </div>
                      <button type="button" class="action-btn-sm" title="Delete Asset" onclick="window.router.deleteMediaAsset('\${a.id}', '\${a.original_name}')">\${ICONS.trash}</button>
                    </div>
                  </div>
                \`).join('')}
              </div>
            \` : \`
              <div class="empty-state">
                <div class="empty-state-title">No Media Assets Found</div>
                <div class="empty-state-description">Upload images, product catalogs, flow documents, or PDFs into your organization library.</div>
              </div>
            \`}
          </div>
        </div>
      \`;

      // Event handlers
      const searchInput = document.getElementById('med-search-input');
      const catFilter = document.getElementById('med-cat-filter');
      if (searchInput) {
        searchInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') this.renderMediaLibrary(catFilter.value, searchInput.value.trim());
        });
      }
      if (catFilter) {
        catFilter.addEventListener('change', () => this.renderMediaLibrary(catFilter.value, searchInput.value.trim()));
      }

      const dropzone = document.getElementById('main-media-dropzone');
      const fileInput = document.getElementById('main-media-file-input');
      const uploadBtn = document.getElementById('med-upload-btn');

      if (dropzone && fileInput) {
        dropzone.addEventListener('click', () => fileInput.click());
        if (uploadBtn) uploadBtn.addEventListener('click', () => fileInput.click());

        fileInput.addEventListener('change', (e) => {
          if (e.target.files && e.target.files[0]) {
            this.handleMediaUpload(e.target.files[0]);
          }
        });

        dropzone.addEventListener('dragover', (e) => {
          e.preventDefault();
          dropzone.classList.add('dragover');
        });
        dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
        dropzone.addEventListener('drop', (e) => {
          e.preventDefault();
          dropzone.classList.remove('dragover');
          if (e.dataTransfer.files && e.dataTransfer.files[0]) {
            this.handleMediaUpload(e.dataTransfer.files[0]);
          }
        });
      }
    } catch (e) {
      main.innerHTML = \`<div class="empty-state"><div class="empty-state-title">Media Library Error</div><div class="empty-state-description">\${e.message}</div></div>\`;
    }
  }

  async handleMediaUpload(file) {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        window.Toast.info('Uploading...', \`Uploading \${file.name}\`);
        await window.api.post('/media/upload', {
          name: file.name,
          mime_type: file.type || 'application/octet-stream',
          data_base64: reader.result
        });
        window.Toast.success('Uploaded', \`Media asset \${file.name} saved\`);
        this.renderMediaLibrary();
      } catch (err) {
        window.Toast.error('Upload Error', err.message);
      }
    };
    reader.readAsDataURL(file);
  }

  async ingestMediaToAI(mediaId, mediaName) {
    try {
      window.Toast.info('Ingesting...', \`Processing \${mediaName} into AI knowledge base\`);
      const res = await window.api.post(\`/media/\${mediaId}/ingest-ai\`);
      window.Toast.success('AI Ingested', res.message);
      this.renderMediaLibrary();
    } catch (e) {
      window.Toast.error('Ingest Error', e.message);
    }
  }

  async draftFlowFromMedia(mediaId, mediaName) {
    try {
      window.Toast.info('Drafting Flow...', \`Extracting conversation nodes from \${mediaName}\`);
      const res = await window.api.post(\`/media/\${mediaId}/generate-flow\`);
      window.Toast.success('Flow Drafted', res.message);
      setTimeout(() => {
        window.router.navigate(\`/whatsapp/flows/\${res.flowId}/\${res.versionId}\`);
      }, 500);
    } catch (e) {
      window.Toast.error('Flow Error', e.message);
    }
  }

  async deleteMediaAsset(mediaId, mediaName) {
    if (!confirm(\`Are you sure you want to delete media asset '\${mediaName}'?\`)) return;
    try {
      await window.api.delete(\`/media/\${mediaId}\`);
      window.Toast.success('Deleted', \`Asset \${mediaName} deleted\`);
      this.renderMediaLibrary();
    } catch (e) {
      window.Toast.error('Delete Failed', e.message);
    }
  }
`;

// Insert media methods before renderSettings
appJs = appJs.replace('async renderSettings() {', mediaLibraryMethods + '\n  async renderSettings(activeTab = "appearance") {');

// 5. Replace renderSettings with Full 4-Tab Architecture
const oldRenderSettingsRegex = /async renderSettings\(activeTab = "appearance"\) \{[\s\S]*?window\.Toast\.error\('Settings Save Error', e\.message\);\s*\}\s*\}\);\s*\}\s*catch \(e\) \{[\s\S]*?\}\s*\}/;

const newRenderSettings = `async renderSettings(activeTab = "appearance") {
    const main = document.getElementById('main-content');
    try {
      const [appRes, brandRes, chanRes, genRes] = await Promise.all([
        window.api.get('/settings/appearance'),
        window.api.get('/settings/branding'),
        window.api.get('/settings/channels'),
        window.api.get('/settings/general')
      ]);

      const app = appRes.data || {};
      const brand = brandRes.data || {};
      const channels = chanRes.data || [];
      const gen = genRes.data || {};

      main.innerHTML = \`
        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 18px;">
          <div>
            <h1 style="font-size: 18px; font-weight: 800;">Organization & System Settings</h1>
            <p style="font-size: 12px; color: var(--text-muted); margin-top: 2px;">Configure Appearance themes, White-Label Branding, Channels, and Platform Settings.</p>
          </div>
        </div>

        <!-- Navigation Tabs -->
        <div class="tabs" style="margin-bottom: 16px;">
          <button type="button" class="tab-btn \${activeTab === 'appearance' ? 'active' : ''}" onclick="window.router.renderSettings('appearance')">
            🎨 Appearance & Theme
          </button>
          <button type="button" class="tab-btn \${activeTab === 'branding' ? 'active' : ''}" onclick="window.router.renderSettings('branding')">
            🏷️ White-Label & "Face"
          </button>
          <button type="button" class="tab-btn \${activeTab === 'channels' ? 'active' : ''}" onclick="window.router.renderSettings('channels')">
            📡 Channel Gateways
          </button>
          <button type="button" class="tab-btn \${activeTab === 'general' ? 'active' : ''}" onclick="window.router.renderSettings('general')">
            ⚙️ General Settings
          </button>
        </div>

        <!-- TAB 1: APPEARANCE -->
        \${activeTab === 'appearance' ? \`
          <div style="display: grid; grid-template-columns: 1.2fr 1fr; gap: 16px;">
            <div class="card">
              <div class="card-header"><h3 class="card-title">Theme, Typography & UI Density</h3></div>
              <form id="appearance-form">
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
                  <div class="form-group">
                    <label class="form-label">Theme Mode</label>
                    <select class="form-select" id="set-theme">
                      <option value="dark" \${app.theme === 'dark' ? 'selected' : ''}>Dark Mode</option>
                      <option value="light" \${app.theme === 'light' ? 'selected' : ''}>Light Mode</option>
                    </select>
                  </div>
                  <div class="form-group">
                    <label class="form-label">Font Family</label>
                    <select class="form-select" id="set-font">
                      <option value="Montserrat" \${app.font_family === 'Montserrat' ? 'selected' : ''}>Montserrat</option>
                      <option value="Inter" \${app.font_family === 'Inter' ? 'selected' : ''}>Inter</option>
                      <option value="Roboto" \${app.font_family === 'Roboto' ? 'selected' : ''}>Roboto</option>
                      <option value="Outfit" \${app.font_family === 'Outfit' ? 'selected' : ''}>Outfit</option>
                      <option value="Arial" \${app.font_family === 'Arial' ? 'selected' : ''}>Arial</option>
                    </select>
                  </div>
                  <div class="form-group">
                    <label class="form-label">Primary Accent Color (HEX)</label>
                    <div style="display: flex; gap: 8px; align-items: center;">
                      <input type="color" id="set-color-picker" value="\${app.primary_color || '#2563eb'}" style="width: 36px; height: 32px; border: none; cursor: pointer;" />
                      <input type="text" class="form-input" id="set-primary-color" value="\${app.primary_color || '#2563eb'}" style="flex: 1;" />
                    </div>
                  </div>
                  <div class="form-group">
                    <label class="form-label">Secondary Color (HEX)</label>
                    <input type="text" class="form-input" id="set-secondary-color" value="\${app.secondary_color || '#3b82f6'}" />
                  </div>
                  <div class="form-group">
                    <label class="form-label">UI Density</label>
                    <select class="form-select" id="set-density">
                      <option value="comfortable" \${app.density === 'comfortable' ? 'selected' : ''}>Comfortable</option>
                      <option value="compact" \${app.density === 'compact' ? 'selected' : ''}>Compact (Data-Dense)</option>
                      <option value="spacious" \${app.density === 'spacious' ? 'selected' : ''}>Spacious</option>
                    </select>
                  </div>
                  <div class="form-group">
                    <label class="form-label">Border Radius</label>
                    <select class="form-select" id="set-border-radius">
                      <option value="standard" \${app.border_radius === 'standard' ? 'selected' : ''}>Standard (4px/6px)</option>
                      <option value="sharp" \${app.border_radius === 'sharp' ? 'selected' : ''}>Sharp (0px)</option>
                      <option value="rounded" \${app.border_radius === 'rounded' ? 'selected' : ''}>Rounded (8px/12px)</option>
                    </select>
                  </div>
                </div>

                <div style="margin-top: 18px; display: flex; justify-content: space-between; align-items: center;">
                  <button type="button" class="btn btn-secondary" id="reset-appearance-btn">Reset to Defaults</button>
                  <button type="submit" class="btn btn-primary" id="save-appearance-btn">\${ICONS.check} Save Appearance</button>
                </div>
              </form>
            </div>

            <!-- Live Interactive Preview -->
            <div class="card">
              <div class="card-header"><h3 class="card-title">Live Appearance Preview</h3></div>
              <div id="appearance-preview-card" style="padding: 16px; border: 1px solid var(--border-subtle); border-radius: var(--radius-md); background: var(--bg-surface); display: flex; flex-direction: column; gap: 10px;">
                <div style="display: flex; align-items: center; justify-content: space-between;">
                  <div style="font-weight: 800; font-size: 14px; color: var(--primary);" id="prev-accent-text">Accent Header</div>
                  <span class="badge badge-primary" id="prev-accent-badge">Primary Tag</span>
                </div>
                <p style="font-size: 12px; color: var(--text-secondary); margin: 0;">This preview demonstrates how your typography, primary accent colors, and component radii will render across all tables, badges, and buttons.</p>
                <div style="display: flex; gap: 8px;">
                  <button type="button" class="btn btn-primary" id="prev-sample-btn" style="flex: 1;">Active Button</button>
                  <button type="button" class="btn btn-secondary" style="flex: 1;">Secondary Button</button>
                </div>
              </div>
            </div>
          </div>
        \` : ''}

        <!-- TAB 2: BRANDING & WHITE-LABEL FACE -->
        \${activeTab === 'branding' ? \`
          <div style="display: grid; grid-template-columns: 1.2fr 1fr; gap: 16px;">
            <div class="card">
              <div class="card-header"><h3 class="card-title">White-Label Identities & Channel Display Names</h3></div>
              <form id="branding-form">
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
                  <div class="form-group">
                    <label class="form-label">Application / Portal Name *</label>
                    <input type="text" class="form-input" id="set-brand-app-name" value="\${brand.app_name || ''}" required />
                  </div>
                  <div class="form-group">
                    <label class="form-label">Browser Site Title</label>
                    <input type="text" class="form-input" id="set-brand-site-title" value="\${brand.site_title || ''}" />
                  </div>
                  <div class="form-group">
                    <label class="form-label">WhatsApp Display Name</label>
                    <input type="text" class="form-input" id="set-brand-wa-name" value="\${brand.whatsapp_display_name || ''}" placeholder="e.g. Acme Support" />
                  </div>
                  <div class="form-group">
                    <label class="form-label">Email From / Display Name</label>
                    <input type="text" class="form-input" id="set-brand-em-name" value="\${brand.email_display_name || ''}" placeholder="e.g. Acme Care" />
                  </div>
                  <div class="form-group">
                    <label class="form-label">Email From Address</label>
                    <input type="email" class="form-input" id="set-brand-em-addr" value="\${brand.email_from_address || ''}" placeholder="support@domain.com" />
                  </div>
                  <div class="form-group">
                    <label class="form-label">SMS Sender ID</label>
                    <input type="text" class="form-input" id="set-brand-sms-id" value="\${brand.sms_sender_id || 'TWENOBOT'}" placeholder="e.g. ACMECO" />
                  </div>
                  <div class="form-group" style="grid-column: 1 / -1;">
                    <label class="form-label">Email Custom Signature / Footer</label>
                    <textarea class="form-input" id="set-brand-em-footer" rows="2" placeholder="© 2026 Acme Corp. All rights reserved.">\${brand.email_footer || ''}</textarea>
                  </div>
                  <div class="form-group" style="grid-column: 1 / -1;">
                    <label style="display: flex; align-items: center; gap: 8px; font-size: 12px; cursor: pointer;">
                      <input type="checkbox" id="set-brand-attribution" \${brand.show_platform_attribution ? 'checked' : ''} />
                      <span>Show "Powered by TwenoBot" watermark footer in emails</span>
                    </label>
                  </div>
                </div>

                <div style="margin-top: 18px; display: flex; justify-content: space-between; align-items: center;">
                  <button type="button" class="btn btn-secondary" id="reset-branding-btn">Reset to Defaults</button>
                  <button type="submit" class="btn btn-primary" id="save-branding-btn">\${ICONS.check} Save Branding & Face</button>
                </div>
              </form>
            </div>

            <!-- Branding Live Card -->
            <div class="card">
              <div class="card-header"><h3 class="card-title">Front-Facing Brand Preview</h3></div>
              <div style="padding: 16px; border: 1px solid var(--border-subtle); border-radius: var(--radius-md); background: var(--bg-surface-subtle); display: flex; flex-direction: column; gap: 12px;">
                <div>
                  <div style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">WhatsApp Message Header</div>
                  <div style="font-weight: 800; font-size: 14px; color: #16a34a;" id="prev-wa-name">\${brand.whatsapp_display_name || 'Brand Support'}</div>
                </div>
                <div>
                  <div style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Email Dispatcher Header</div>
                  <div style="font-weight: 800; font-size: 14px; color: #2563eb;" id="prev-em-name">\${brand.email_display_name || 'Brand Care'} &lt;\${brand.email_from_address || 'support@domain.com'}&gt;</div>
                </div>
                <div>
                  <div style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">SMS Sender Identity</div>
                  <div style="font-weight: 800; font-size: 14px; color: #d97706;" id="prev-sms-name">\${brand.sms_sender_id || 'TWENOBOT'}</div>
                </div>
              </div>
            </div>
          </div>
        \` : ''}

        <!-- TAB 3: CHANNELS -->
        \${activeTab === 'channels' ? \`
          <div class="card" style="max-width: 720px;">
            <div class="card-header"><h3 class="card-title">Omnichannel Capabilities & Gateways</h3></div>
            <div style="display: flex; flex-direction: column; gap: 14px;">
              <!-- WhatsApp -->
              <div style="padding: 14px; border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); background: var(--bg-surface-subtle);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                  <div style="font-weight: 700; font-size: 13px; color: #16a34a;">WhatsApp Gateway</div>
                  <span class="badge badge-success">Active</span>
                </div>
                <div style="font-size: 11.5px; color: var(--text-muted); margin-bottom: 8px;">Direct HTTP integration with WAHA session dispatcher.</div>
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
                  <input type="text" class="form-input" id="chan-wa-sender" value="\${channels.find(c => c.channel === 'whatsapp')?.sender_identity || 'default'}" placeholder="Session ID" />
                  <button type="button" class="btn btn-secondary" onclick="window.router.saveChannelSetting('whatsapp')">Save WhatsApp Settings</button>
                </div>
              </div>

              <!-- Email -->
              <div style="padding: 14px; border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); background: var(--bg-surface-subtle);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                  <div style="font-weight: 700; font-size: 13px; color: #2563eb;">Email Gateway</div>
                  <span class="badge badge-success">Active</span>
                </div>
                <div style="font-size: 11.5px; color: var(--text-muted); margin-bottom: 8px;">Dual-tier SMTP & Zoho Mail transactional gateway.</div>
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
                  <input type="text" class="form-input" id="chan-em-sender" value="\${channels.find(c => c.channel === 'email')?.sender_identity || ''}" placeholder="Sender Mailbox" />
                  <button type="button" class="btn btn-secondary" onclick="window.router.saveChannelSetting('email')">Save Email Settings</button>
                </div>
              </div>

              <!-- SMS -->
              <div style="padding: 14px; border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); background: var(--bg-surface-subtle);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                  <div style="font-weight: 700; font-size: 13px; color: #d97706;">SMS Gateway</div>
                  <span class="badge badge-neutral">Enabled</span>
                </div>
                <div style="font-size: 11.5px; color: var(--text-muted); margin-bottom: 8px;">Fast2SMS & MSG91 high-speed transactional OTP gateway.</div>
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
                  <input type="text" class="form-input" id="chan-sms-sender" value="\${channels.find(c => c.channel === 'sms')?.sender_identity || 'TWENOBOT'}" placeholder="Sender Header" />
                  <button type="button" class="btn btn-secondary" onclick="window.router.saveChannelSetting('sms')">Save SMS Settings</button>
                </div>
              </div>
            </div>
          </div>
        \` : ''}

        <!-- TAB 4: GENERAL -->
        \${activeTab === 'general' ? \`
          <div class="card" style="max-width: 640px;">
            <div class="card-header"><h3 class="card-title">General Platform Settings</h3></div>
            <form id="general-settings-form">
              <div class="form-group">
                <label class="form-label">Business Display Name *</label>
                <input type="text" class="form-input" id="set-business-name" value="\${gen.business_name || ''}" required />
              </div>
              <div class="form-group">
                <label class="form-label">Support Contact Number</label>
                <input type="text" class="form-input" id="set-business-contact" value="\${gen.business_contact || ''}" />
              </div>
              <div class="form-group">
                <label class="form-label">Support Email Address</label>
                <input type="email" class="form-input" id="set-support-email" value="\${gen.support_email || ''}" />
              </div>
              <div class="form-group">
                <label class="form-label">Default Organization Timezone</label>
                <select class="form-select" id="set-timezone">
                  <option value="Asia/Kolkata" \${gen.timezone === 'Asia/Kolkata' ? 'selected' : ''}>Asia/Kolkata (IST - UTC+05:30)</option>
                  <option value="UTC" \${gen.timezone === 'UTC' ? 'selected' : ''}>UTC (Coordinated Universal Time)</option>
                  <option value="America/New_York" \${gen.timezone === 'America/New_York' ? 'selected' : ''}>America/New_York (EST)</option>
                  <option value="Europe/London" \${gen.timezone === 'Europe/London' ? 'selected' : ''}>Europe/London (GMT)</option>
                  <option value="Asia/Dubai" \${gen.timezone === 'Asia/Dubai' ? 'selected' : ''}>Asia/Dubai (GST)</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">WAHA Server URL</label>
                <input type="text" class="form-input" id="set-waha-url" value="\${gen.waha_url || 'http://localhost:3000'}" />
              </div>
              <div class="form-group">
                <label class="form-label">AI Intelligence Model</label>
                <input type="text" class="form-input" id="set-ai-model" value="\${gen.ai_model || 'meta/llama-3.1-8b-instruct'}" />
              </div>
              <div style="margin-top: 18px; display: flex; justify-content: flex-end;">
                <button type="submit" class="btn btn-primary" id="save-gen-settings-btn">\${ICONS.check} Save General Settings</button>
              </div>
            </form>
          </div>
        \` : ''}
      \`;

      // Wire Appearance Form & Live Color Sync
      const appForm = document.getElementById('appearance-form');
      if (appForm) {
        const colorPicker = document.getElementById('set-color-picker');
        const colorInput = document.getElementById('set-primary-color');
        const prevText = document.getElementById('prev-accent-text');
        const prevBadge = document.getElementById('prev-accent-badge');
        const prevBtn = document.getElementById('prev-sample-btn');

        if (colorPicker && colorInput) {
          colorPicker.addEventListener('input', () => {
            colorInput.value = colorPicker.value;
            if (prevText) prevText.style.color = colorPicker.value;
            if (prevBadge) prevBadge.style.backgroundColor = colorPicker.value;
            if (prevBtn) prevBtn.style.backgroundColor = colorPicker.value;
          });
          colorInput.addEventListener('input', () => {
            if (/^#[0-9A-F]{6}$/i.test(colorInput.value)) {
              colorPicker.value = colorInput.value;
              if (prevText) prevText.style.color = colorInput.value;
              if (prevBadge) prevBadge.style.backgroundColor = colorInput.value;
              if (prevBtn) prevBtn.style.backgroundColor = colorInput.value;
            }
          });
        }

        appForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await window.api.put('/settings/appearance', {
              theme: document.getElementById('set-theme').value,
              font_family: document.getElementById('set-font').value,
              primary_color: document.getElementById('set-primary-color').value,
              secondary_color: document.getElementById('set-secondary-color').value,
              density: document.getElementById('set-density').value,
              border_radius: document.getElementById('set-border-radius').value
            });
            window.Toast.success('Appearance Saved', 'Reloading theme styles...');
            setTimeout(() => window.location.reload(), 400);
          } catch (err) {
            window.Toast.error('Save Error', err.message);
          }
        });

        document.getElementById('reset-appearance-btn')?.addEventListener('click', async () => {
          if (!confirm('Reset appearance to system defaults?')) return;
          try {
            await window.api.post('/settings/appearance/reset');
            window.Toast.success('Reset', 'Appearance restored to default');
            setTimeout(() => window.location.reload(), 400);
          } catch (err) {
            window.Toast.error('Reset Error', err.message);
          }
        });
      }

      // Wire Branding Form
      const brandForm = document.getElementById('branding-form');
      if (brandForm) {
        brandForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await window.api.put('/settings/branding', {
              app_name: document.getElementById('set-brand-app-name').value.trim(),
              site_title: document.getElementById('set-brand-site-title').value.trim(),
              whatsapp_display_name: document.getElementById('set-brand-wa-name').value.trim(),
              email_display_name: document.getElementById('set-brand-em-name').value.trim(),
              email_from_address: document.getElementById('set-brand-em-addr').value.trim(),
              sms_sender_id: document.getElementById('set-brand-sms-id').value.trim(),
              email_footer: document.getElementById('set-brand-em-footer').value.trim(),
              show_platform_attribution: document.getElementById('set-brand-attribution').checked
            });
            window.Toast.success('Branding Saved', 'Updated white-label identities');
            setTimeout(() => window.location.reload(), 400);
          } catch (err) {
            window.Toast.error('Save Error', err.message);
          }
        });

        document.getElementById('reset-branding-btn')?.addEventListener('click', async () => {
          if (!confirm('Reset white-label branding to defaults?')) return;
          try {
            await window.api.post('/settings/branding/reset');
            window.Toast.success('Reset', 'Branding restored to default');
            setTimeout(() => window.location.reload(), 400);
          } catch (err) {
            window.Toast.error('Reset Error', err.message);
          }
        });
      }

      // Wire General Settings Form
      const genForm = document.getElementById('general-settings-form');
      if (genForm) {
        genForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await window.api.put('/settings/general', {
              business_name: document.getElementById('set-business-name').value.trim(),
              business_contact: document.getElementById('set-business-contact').value.trim(),
              support_email: document.getElementById('set-support-email').value.trim(),
              timezone: document.getElementById('set-timezone').value,
              waha_url: document.getElementById('set-waha-url').value.trim(),
              ai_model: document.getElementById('set-ai-model').value.trim()
            });
            window.Toast.success('Saved', 'General platform settings updated');
          } catch (err) {
            window.Toast.error('Save Error', err.message);
          }
        });
      }
    } catch (e) {
      main.innerHTML = \`<div class="empty-state"><div class="empty-state-title">Settings Error</div><div class="empty-state-description">\${e.message}</div></div>\`;
    }
  }

  async saveChannelSetting(channel) {
    const input = document.getElementById(\`chan-\${channel === 'whatsapp' ? 'wa' : channel === 'email' ? 'em' : 'sms'}-sender\`);
    if (!input) return;
    try {
      await window.api.put(\`/settings/channels/\${channel}\`, {
        sender_identity: input.value.trim(),
        is_enabled: true
      });
      window.Toast.success('Saved', \`\${channel.toUpperCase()} configuration saved\`);
    } catch (e) {
      window.Toast.error('Error', e.message);
    }
  }`;

appJs = appJs.replace(oldRenderSettingsRegex, newRenderSettings);

// 6. Upgrade Customers 360 with Custom Fields Manager and CSV Import Center
const customFieldsAndImportMethods = `
  async openCustomFieldsModal() {
    try {
      const res = await window.api.get('/customers/custom-fields');
      const fields = res.data || [];

      const bodyHtml = \`
        <div>
          <p style="font-size: 12px; color: var(--text-secondary); margin-bottom: 14px;">
            Define client-specific dynamic fields (e.g. Loyalty ID, Shopify Tier, GSTIN, Anniversary Date).
          </p>

          <div style="background: var(--bg-surface-subtle); padding: 12px; border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); margin-bottom: 14px;">
            <div style="font-weight: 700; font-size: 12px; margin-bottom: 8px;">+ Add New Custom Field</div>
            <div style="display: grid; grid-template-columns: 1fr 1fr 1fr auto; gap: 8px; align-items: end;">
              <div>
                <label class="form-label" style="font-size: 10px;">Field Key *</label>
                <input type="text" class="form-input" id="new-cf-key" placeholder="e.g. loyalty_tier" />
              </div>
              <div>
                <label class="form-label" style="font-size: 10px;">Label *</label>
                <input type="text" class="form-input" id="new-cf-label" placeholder="e.g. Loyalty Tier" />
              </div>
              <div>
                <label class="form-label" style="font-size: 10px;">Type</label>
                <select class="form-select" id="new-cf-type">
                  <option value="text">Text</option>
                  <option value="number">Number</option>
                  <option value="date">Date</option>
                  <option value="boolean">Boolean (Yes/No)</option>
                </select>
              </div>
              <button type="button" class="btn btn-primary" id="add-cf-btn" style="height: 32px;">Add</button>
            </div>
          </div>

          <div style="font-weight: 700; font-size: 12px; margin-bottom: 6px;">Defined Custom Fields (\${fields.length})</div>
          <div style="max-height: 200px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px;">
            \${fields.length > 0 ? fields.map(f => \`
              <div style="padding: 8px 10px; border: 1px solid var(--border-subtle); border-radius: var(--radius-xs); display: flex; justify-content: space-between; align-items: center; background: var(--bg-surface);">
                <div>
                  <strong style="font-size: 12px;">\${f.field_label}</strong>
                  <span style="font-size: 11px; color: var(--text-muted); font-family: monospace;"> (\${f.field_key} • \${f.field_type})</span>
                </div>
                <button type="button" class="action-btn-sm" onclick="window.router.deleteCustomField('\${f.id}')">\${ICONS.trash}</button>
              </div>
            \`).join('') : '<div style="font-size: 11.5px; color: var(--text-muted);">No custom fields defined yet.</div>'}
          </div>
        </div>
      \`;

      window.Modal.open({
        title: 'Custom Field Definitions Manager',
        bodyHtml,
        footerHtml: '<button type="button" class="btn btn-secondary" onclick="window.Modal.close()">Close</button>',
        size: 'md'
      });

      document.getElementById('add-cf-btn')?.addEventListener('click', async () => {
        const field_key = document.getElementById('new-cf-key')?.value?.trim();
        const field_label = document.getElementById('new-cf-label')?.value?.trim();
        const field_type = document.getElementById('new-cf-type')?.value;

        if (!field_key || !field_label) {
          window.Toast.warning('Validation', 'Field key and label are required');
          return;
        }

        try {
          await window.api.post('/customers/custom-fields', { field_key, field_label, field_type });
          window.Toast.success('Created', \`Defined field '\${field_label}'\`);
          window.Modal.close();
          this.openCustomFieldsModal();
        } catch (err) {
          window.Toast.error('Error', err.message);
        }
      });
    } catch (e) {
      window.Toast.error('Error', e.message);
    }
  }

  async deleteCustomField(id) {
    if (!confirm('Delete this custom field definition?')) return;
    try {
      await window.api.delete(\`/customers/custom-fields/\${id}\`);
      window.Toast.success('Deleted', 'Custom field removed');
      window.Modal.close();
      this.openCustomFieldsModal();
    } catch (e) {
      window.Toast.error('Error', e.message);
    }
  }

  openCsvImportModal() {
    let parsedData = null;
    let rawCsvText = '';

    const bodyHtml = \`
      <div id="import-modal-step-1">
        <p style="font-size: 12px; color: var(--text-secondary); margin-bottom: 12px;">
          Upload a CSV file containing your customer database. We will validate headers, suggest column mappings, and check for duplicates.
        </p>

        <div class="media-dropzone" id="csv-import-dropzone" style="margin-bottom: 14px;">
          <div style="font-size: 28px; margin-bottom: 4px;">📊</div>
          <div style="font-weight: 700; font-size: 13px;">Click to select CSV file, or drag and drop here</div>
          <div style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">Accepts .csv UTF-8 text files</div>
          <input type="file" id="csv-import-file-input" accept=".csv,text/csv" style="display: none;" />
        </div>

        <div class="form-group">
          <label class="form-label">Or Paste CSV Text directly</label>
          <textarea class="form-input" id="csv-raw-input" rows="4" placeholder="Name,Phone,Email,Company,City&#10;Rahul Sharma,+919876543210,rahul@example.com,Sharma Retail,Mumbai"></textarea>
        </div>
      </div>

      <div id="import-modal-step-2" style="display: none;">
        <div style="font-weight: 700; font-size: 12.5px; margin-bottom: 6px;">Map CSV Columns to Customer Fields</div>
        <div id="csv-mapping-grid" style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; max-height: 220px; overflow-y: auto; margin-bottom: 14px; padding: 4px;"></div>

        <div style="background: var(--bg-surface-subtle); padding: 12px; border: 1px solid var(--border-subtle); border-radius: var(--radius-sm);">
          <label class="form-label" style="font-size: 11px;">Duplicate Handling Strategy</label>
          <select class="form-select" id="csv-dup-strategy">
            <option value="skip" selected>Skip Duplicate Records (Keep Existing)</option>
            <option value="merge">Merge & Update Existing Records</option>
            <option value="import_anyway">Import Anyway (Allow Multiple)</option>
          </select>
        </div>
      </div>

      <div id="import-modal-step-3" style="display: none;"></div>
    \`;

    window.Modal.open({
      title: 'Customer CSV Import Center',
      bodyHtml,
      footerHtml: \`
        <button type="button" class="btn btn-secondary" onclick="window.Modal.close()">Cancel</button>
        <button type="button" class="btn btn-primary" id="csv-validate-btn">Validate CSV →</button>
      \`,
      size: 'lg'
    });

    const dropzone = document.getElementById('csv-import-dropzone');
    const fileInput = document.getElementById('csv-import-file-input');
    const rawInput = document.getElementById('csv-raw-input');
    const validateBtn = document.getElementById('csv-validate-btn');

    if (dropzone && fileInput) {
      dropzone.addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
          const reader = new FileReader();
          reader.onload = () => {
            rawCsvText = reader.result;
            if (rawInput) rawInput.value = rawCsvText.slice(0, 1000) + '... (Loaded)';
          };
          reader.readAsText(e.target.files[0]);
        }
      });
    }

    if (validateBtn) {
      validateBtn.addEventListener('click', async () => {
        const text = rawCsvText || rawInput.value.trim();
        if (!text) {
          window.Toast.warning('Validation', 'Please upload or paste CSV data');
          return;
        }

        try {
          validateBtn.classList.add('loading');
          const res = await window.api.post('/customers/import/validate', { csv_text: text });
          parsedData = res;
          rawCsvText = text;

          document.getElementById('import-modal-step-1').style.display = 'none';
          document.getElementById('import-modal-step-2').style.display = 'block';

          // Build mapping UI
          const mapGrid = document.getElementById('csv-mapping-grid');
          mapGrid.innerHTML = res.headers.map(h => \`
            <div style="display: flex; align-items: center; justify-content: space-between; padding: 6px 10px; background: var(--bg-surface); border: 1px solid var(--border-subtle); border-radius: var(--radius-xs);">
              <span style="font-weight: 700; font-size: 11.5px; font-family: monospace;">\${h}</span>
              <select class="form-select" data-csv-header="\${h}" style="width: 140px; font-size: 11px;">
                <option value="">-- Ignore --</option>
                \${res.availableFields.map(f => \`
                  <option value="\${f.key}" \${res.suggestedMappings[h] === f.key ? 'selected' : ''}>\${f.label}</option>
                \`).join('')}
              </select>
            </div>
          \`).join('');

          // Update footer
          const modalFooter = document.querySelector('.modal-footer');
          if (modalFooter) {
            modalFooter.innerHTML = \`
              <button type="button" class="btn btn-secondary" onclick="window.Modal.close()">Cancel</button>
              <button type="button" class="btn btn-primary" id="csv-execute-btn">✓ Execute Import (\${res.totalRows} Rows)</button>
            \`;

            document.getElementById('csv-execute-btn')?.addEventListener('click', async () => {
              const mapping = {};
              document.querySelectorAll('#csv-mapping-grid select').forEach(sel => {
                const header = sel.getAttribute('data-csv-header');
                const target = sel.value;
                if (target) mapping[header] = target;
              });

              const duplicate_handling = document.getElementById('csv-dup-strategy')?.value || 'skip';

              try {
                const execRes = await window.api.post('/customers/import/execute', {
                  csv_text: rawCsvText,
                  column_mapping: mapping,
                  duplicate_handling
                });

                const rep = execRes.report || {};
                document.getElementById('import-modal-step-2').style.display = 'none';
                const step3 = document.getElementById('import-modal-step-3');
                step3.style.display = 'block';

                step3.innerHTML = \`
                  <div class="wizard-success-box">
                    <div style="font-size: 16px; font-weight: 800; color: #166534;">✓ CSV Import Completed</div>
                    <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 10px; font-size: 12px; background: #ffffff; padding: 12px; border-radius: var(--radius-sm);">
                      <div><strong>Total Rows:</strong> \${rep.totalRows}</div>
                      <div><strong>Imported:</strong> \${rep.importedCount}</div>
                      <div><strong>Duplicates:</strong> \${rep.duplicatesCount} (\${duplicate_handling})</div>
                      <div><strong>Skipped:</strong> \${rep.skippedCount}</div>
                      <div><strong>Failed:</strong> \${rep.failedCount}</div>
                      <div><strong>Errors:</strong> \${rep.errorsCount}</div>
                    </div>

                    \${rep.errorsCount > 0 ? \`
                      <div style="margin-top: 10px;">
                        <a href="/api/v1/customers/import/\${rep.importJobId}/report" class="btn btn-secondary" style="font-size: 11px;">⬇️ Download Error Report (CSV)</a>
                      </div>
                    \` : ''}
                  </div>
                \`;

                modalFooter.innerHTML = \`
                  <button type="button" class="btn btn-primary" onclick="window.Modal.close(); window.router.renderCustomers();">Done</button>
                \`;

                window.Toast.success('Import Finished', execRes.message);
              } catch (err) {
                window.Toast.error('Import Failed', err.message);
              }
            });
          }
        } catch (err) {
          validateBtn.classList.remove('loading');
          window.Toast.error('Validation Error', err.message);
        }
      });
    }
  }
`;

// Insert custom fields & import methods before renderOrders
appJs = appJs.replace('async renderOrders() {', customFieldsAndImportMethods + '\n  async renderOrders() {');

// 7. Update Customers Header with Custom Fields & CSV Import buttons
appJs = appJs.replace(
  '<a href="/api/v1/customers/export" target="_blank" class="btn btn-secondary">${ICONS.export} Export CSV</a>',
  `<button type="button" class="btn btn-secondary" onclick="window.router.openCustomFieldsModal()">🏷️ Custom Fields</button>
            <button type="button" class="btn btn-secondary" onclick="window.router.openCsvImportModal()">📥 Import CSV</button>
            <a href="/api/v1/customers/export" target="_blank" class="btn btn-secondary">\${ICONS.export} Export CSV</a>`
);

// 8. Update Admin view with Client Wizard button
appJs = appJs.replace(
  '<button type="button" class="btn btn-primary" onclick="window.router.openCreateOrgModal(() => window.router.renderAdmin())">${ICONS.plus} Onboard Organization</button>',
  '<button type="button" class="btn btn-primary" onclick="window.ClientWizard.open(() => window.router.renderAdmin())">${ICONS.plus} Create Client Wizard</button>'
);

fs.writeFileSync(appJsPath, appJs, 'utf8');
console.log('Successfully upgraded app.js with Media Library, Settings Tabs, Custom Fields & CSV Import Center!');
