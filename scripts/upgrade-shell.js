const fs = require('fs');
const path = require('path');

const appJsPath = path.join(__dirname, 'public/scripts/app.js');
let appJs = fs.readFileSync(appJsPath, 'utf8');

// 1. Add '/media' route to constructor if missing
if (!appJs.includes("'/media': () => this.renderMediaLibrary()")) {
  appJs = appJs.replace(
    "'/campaigns': () => this.renderCampaigns(),",
    "'/campaigns': () => this.renderCampaigns(),\n      '/media': () => this.renderMediaLibrary(),"
  );
}

// 2. Enhance initShell with dynamic branding, appearance application, and channel enablement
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
        const brandTitle = branding.site_title || (brandName + ' — Omnichannel Operations');
        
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

fs.writeFileSync(appJsPath, appJs, 'utf8');
console.log('Successfully updated initShell in app.js');
