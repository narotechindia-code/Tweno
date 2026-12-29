// TWENO — INTERACTIVE SPOTLIGHT SEARCH & COMMAND PALETTE
// Provides instant live search, quick navigation, direct actions, and CRM data query.

class InteractiveSearchEngine {
  constructor() {
    this.wrapper = document.getElementById('topbar-search-wrapper');
    this.input = document.getElementById('global-search-input');
    this.popover = document.getElementById('topbar-search-popover');
    this.resultsList = document.getElementById('topbar-search-results');
    this.chipsContainer = document.getElementById('search-filter-chips');
    
    this.currentFilter = 'all';
    this.selectedIndex = 0;
    this.currentResults = [];
    this.debounceTimer = null;

    this.pages = [
      { id: 'page-home', label: 'Operations Dashboard', path: '/home', category: 'Pages', desc: 'KPIs, real-time activity stream & health', icon: 'grid' },
      { id: 'page-inbox', label: 'Unified Omnichannel Inbox', path: '/inbox', category: 'Pages', desc: 'WhatsApp, Email & SMS two-way live chat', icon: 'inbox' },
      { id: 'page-whatsapp', label: 'WhatsApp Business Studio (WAHA)', path: '/whatsapp', category: 'Pages', desc: 'Session manager, QR connect & broadcast', icon: 'message' },
      { id: 'page-email', label: 'Enterprise Email Hub (Zoho SMTP)', path: '/email', category: 'Pages', desc: 'GST invoice dispatches, order updates & OTPs', icon: 'mail' },
      { id: 'page-sms', label: 'SMS Dispatcher & Simulator', path: '/sms', category: 'Pages', desc: 'Real-time SMS simulator & OTP engine', icon: 'phone' },
      { id: 'page-customers', label: 'Customers 360 & Profiles', path: '/customers', category: 'Pages', desc: 'Contact directory, channel opt-ins & tags', icon: 'users' },
      { id: 'page-orders', label: 'E-Commerce Orders & Invoices', path: '/orders', category: 'Pages', desc: 'Order tracking, milestones & GST invoices', icon: 'shoppingBag' },
      { id: 'page-campaigns', label: 'Omnichannel Marketing Campaigns', path: '/campaigns', category: 'Pages', desc: 'Audience filtering, scheduler & broadcasts', icon: 'send' },
      { id: 'page-flows', label: 'Visual WhatsApp Flow Canvas', path: '/flows', category: 'Pages', desc: 'Drag-and-drop interactive chatbot designer', icon: 'gitBranch' },
      { id: 'page-automations', label: 'Event Workflow Automations', path: '/automations', category: 'Pages', desc: 'Order triggers, auto-replies & webhooks', icon: 'zap' },
      { id: 'page-analytics', label: 'Executive Analytics & Reports', path: '/analytics', category: 'Pages', desc: 'Delivery rates, channel ROI & volume charts', icon: 'chart' },
      { id: 'page-ai', label: 'AI Knowledge Base & Assistant', path: '/ai', category: 'Pages', desc: 'NVIDIA NIM embeddings & RAG answers', icon: 'cpu' },
      { id: 'page-developer', label: 'Developer API Keys & Webhooks', path: '/developer', category: 'Pages', desc: 'REST API documentation, logs & keys', icon: 'key' },
      { id: 'page-admin', label: 'Multi-Tenant Client Administration', path: '/admin', category: 'Pages', desc: 'Client workspaces, provisioning & audit logs', icon: 'building' },
      { id: 'page-settings', label: 'System & White-Label Settings', path: '/settings', category: 'Pages', desc: 'Branding logos, colors, domain & themes', icon: 'settings' }
    ];

    this.actions = [
      { id: 'act-add-cust', label: 'New Customer Profile', action: 'add-customer', category: 'Actions', desc: 'Create and onboard a new CRM customer record', icon: 'plus' },
      { id: 'act-create-camp', label: 'Launch Omnichannel Campaign', action: 'create-campaign', category: 'Actions', desc: 'Broadcast WhatsApp, Email or SMS to audience', icon: 'send' },
      { id: 'act-create-ord', label: 'Create New Customer Order', action: 'create-order', category: 'Actions', desc: 'Log an order, generate invoice & send alerts', icon: 'shoppingBag' },
      { id: 'act-switch-org', label: 'Switch Client Workspace', action: 'switch-org', category: 'Actions', desc: 'Switch tenant workspace or return to primary', icon: 'building' },
      { id: 'act-create-key', label: 'Generate Developer API Key', action: 'generate-key', category: 'Actions', desc: 'Issue a scoped Bearer token for automation', icon: 'key' }
    ];

    this.init();
  }

  init() {
    if (!this.input || !this.popover) return;

    // Focus & Input Listeners
    this.input.addEventListener('focus', () => this.open());
    this.input.addEventListener('input', () => {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = setTimeout(() => this.search(), 120);
    });

    // Keyboard Shortcuts & Navigation
    this.input.addEventListener('keydown', (e) => this.handleKeyDown(e));

    // Filter Chips
    if (this.chipsContainer) {
      this.chipsContainer.querySelectorAll('.search-chip').forEach(chip => {
        chip.addEventListener('click', (e) => {
          e.stopPropagation();
          this.chipsContainer.querySelectorAll('.search-chip').forEach(c => c.classList.remove('active'));
          chip.classList.add('active');
          this.currentFilter = chip.getAttribute('data-filter') || 'all';
          this.search();
          this.input.focus();
        });
      });
    }

    // Global Ctrl+K / Cmd+K listener
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        this.input.focus();
        this.input.select();
        this.open();
      } else if (e.key === 'Escape' && this.isOpen()) {
        this.close();
      }
    });

    // Click outside to dismiss
    document.addEventListener('click', (e) => {
      if (this.wrapper && !this.wrapper.contains(e.target)) {
        this.close();
      }
    });
  }

  isOpen() {
    return this.popover && this.popover.style.display === 'flex';
  }

  open() {
    if (!this.popover) return;
    this.popover.style.display = 'flex';
    this.search();
  }

  close() {
    if (!this.popover) return;
    this.popover.style.display = 'none';
  }

  toggle() {
    if (this.isOpen()) this.close();
    else {
      this.input.focus();
      this.open();
    }
  }

  async search() {
    const query = this.input.value.trim().toLowerCase();
    let results = [];

    // Filter Static Pages & Actions
    if (this.currentFilter === 'all' || this.currentFilter === 'pages') {
      const matchedPages = this.pages.filter(p => !query || p.label.toLowerCase().includes(query) || p.desc.toLowerCase().includes(query));
      results = results.concat(matchedPages);
    }

    if (this.currentFilter === 'all' || this.currentFilter === 'actions') {
      const matchedActions = this.actions.filter(a => !query || a.label.toLowerCase().includes(query) || a.desc.toLowerCase().includes(query));
      results = results.concat(matchedActions);
    }

    // Dynamic CRM Data Lookup if query has 2+ characters
    if (query.length >= 2 && (this.currentFilter === 'all' || this.currentFilter === 'customers')) {
      try {
        const custRes = await window.api.get(`/customers?search=${encodeURIComponent(query)}`);
        const custs = custRes.data || [];
        custs.slice(0, 4).forEach(c => {
          results.push({
            id: `cust-${c.id}`,
            label: c.name || c.phone || 'Customer Record',
            category: 'Customers',
            desc: `${c.phone || ''} ${c.email ? '• ' + c.email : ''}`,
            path: '/customers',
            badge: 'Customer'
          });
        });
      } catch (e) {}
    }

    if (query.length >= 2 && (this.currentFilter === 'all' || this.currentFilter === 'orders')) {
      try {
        const ordRes = await window.api.get(`/orders?search=${encodeURIComponent(query)}`);
        const ords = ordRes.data || [];
        ords.slice(0, 4).forEach(o => {
          results.push({
            id: `ord-${o.id}`,
            label: `Order ${o.order_number || o.id}`,
            category: 'Orders',
            desc: `₹${(o.total_amount || 0).toLocaleString('en-IN')} • Status: ${o.status || 'Pending'}`,
            path: '/orders',
            badge: 'Order'
          });
        });
      } catch (e) {}
    }

    this.currentResults = results;
    this.selectedIndex = 0;
    this.renderResults(query);
  }

  renderResults(query) {
    if (!this.resultsList) return;

    if (this.currentResults.length === 0) {
      this.resultsList.innerHTML = `
        <div style="padding: 24px 16px; text-align: center; color: var(--text-muted);">
          <div style="font-weight: 700; font-size: 13px; color: var(--text-secondary); margin-bottom: 4px;">No matching results</div>
          <div style="font-size: 11.5px;">Try searching by page name, customer phone, order number, or quick action.</div>
        </div>
      `;
      return;
    }

    let html = '';
    let lastCategory = '';

    this.currentResults.forEach((item, index) => {
      if (item.category !== lastCategory) {
        lastCategory = item.category;
        html += `
          <div style="padding: 6px 10px 4px; font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: var(--text-muted);">
            ${item.category}
          </div>
        `;
      }

      const isSelected = index === this.selectedIndex;
      html += `
        <div class="palette-item ${isSelected ? 'selected' : ''}" data-index="${index}" style="padding: 8px 10px; border-radius: var(--radius-sm, 6px); display: flex; align-items: center; justify-content: space-between; cursor: pointer; margin-bottom: 2px;">
          <div style="display: flex; align-items: center; gap: 8px; overflow: hidden;">
            <div style="width: 26px; height: 26px; border-radius: 4px; background: var(--bg-surface-subtle); display: flex; align-items: center; justify-content: center; flex-shrink: 0; color: var(--brand-primary, #2563eb); font-weight: 700; font-size: 11px;">
              ${item.category === 'Pages' ? '↗' : item.category === 'Actions' ? '+' : '●'}
            </div>
            <div style="overflow: hidden;">
              <div style="font-weight: 600; font-size: 12.5px; color: var(--text-primary); text-overflow: ellipsis; white-space: nowrap; overflow: hidden;">
                ${item.label}
              </div>
              <div style="font-size: 11px; color: var(--text-secondary); text-overflow: ellipsis; white-space: nowrap; overflow: hidden;">
                ${item.desc || ''}
              </div>
            </div>
          </div>
          <span class="badge badge-neutral" style="font-size: 10px; padding: 2px 6px; flex-shrink: 0;">${item.badge || item.category}</span>
        </div>
      `;
    });

    this.resultsList.innerHTML = html;

    // Attach click handlers
    this.resultsList.querySelectorAll('.palette-item').forEach(el => {
      el.addEventListener('click', () => {
        const idx = parseInt(el.getAttribute('data-index'), 10);
        this.selectItem(idx);
      });
    });
  }

  handleKeyDown(e) {
    if (!this.isOpen()) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        this.open();
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.selectedIndex = (this.selectedIndex + 1) % Math.max(1, this.currentResults.length);
      this.updateSelectionUI();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      this.selectedIndex = (this.selectedIndex - 1 + this.currentResults.length) % Math.max(1, this.currentResults.length);
      this.updateSelectionUI();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      this.selectItem(this.selectedIndex);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      this.close();
      this.input.blur();
    }
  }

  updateSelectionUI() {
    const items = this.resultsList.querySelectorAll('.palette-item');
    items.forEach((el, idx) => {
      if (idx === this.selectedIndex) {
        el.classList.add('selected');
        el.scrollIntoView({ block: 'nearest' });
      } else {
        el.classList.remove('selected');
      }
    });
  }

  selectItem(index) {
    const item = this.currentResults[index];
    if (!item) return;

    this.close();
    this.input.value = '';

    if (item.path) {
      if (window.router) window.router.navigate(item.path);
      else window.location.hash = item.path;
    } else if (item.action) {
      this.executeAction(item.action);
    }
  }

  executeAction(action) {
    if (action === 'add-customer') {
      if (window.router?.openCreateCustomerModal) window.router.openCreateCustomerModal();
      else if (window.router) window.router.navigate('/customers');
    } else if (action === 'create-campaign') {
      if (window.router?.openCreateCampaignModal) window.router.openCreateCampaignModal();
      else if (window.router) window.router.navigate('/campaigns');
    } else if (action === 'create-order') {
      if (window.router?.openCreateOrderModal) window.router.openCreateOrderModal();
      else if (window.router) window.router.navigate('/orders');
    } else if (action === 'switch-org') {
      if (window.router?.openOrgSwitcherModal) window.router.openOrgSwitcherModal();
    } else if (action === 'generate-key') {
      if (window.router?.openCreateKeyModal) window.router.openCreateKeyModal();
      else if (window.router) window.router.navigate('/developer');
    }
  }
}

// Instantiate on boot
document.addEventListener('DOMContentLoaded', () => {
  window.CommandPalette = new InteractiveSearchEngine();
});
if (document.readyState === 'complete' || document.readyState === 'interactive') {
  window.CommandPalette = new InteractiveSearchEngine();
}
