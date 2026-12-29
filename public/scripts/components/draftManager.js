// TWENO — DRAFT PERSISTENCE & AUTO-SAVE ENGINE
// Automatic local storage state persistence, draft restoration, and discard controls

class DraftManagerEngine {
  constructor() {
    this.prefix = 'tweno_draft_';
    this.debounceTimers = new Map();
  }

  getKey(key) {
    return this.prefix + key;
  }

  save(draftKey, data) {
    try {
      const payload = {
        data,
        updatedAt: new Date().toISOString(),
        timestamp: Date.now()
      };
      localStorage.setItem(this.getKey(draftKey), JSON.stringify(payload));
      this.updateStatusBadge(draftKey, payload.updatedAt);
    } catch (e) {
      console.warn('[DraftManager] Failed to persist draft to localStorage:', e);
    }
  }

  get(draftKey) {
    try {
      const raw = localStorage.getItem(this.getKey(draftKey));
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  has(draftKey) {
    return localStorage.getItem(this.getKey(draftKey)) !== null;
  }

  clear(draftKey) {
    try {
      localStorage.removeItem(this.getKey(draftKey));
      const badge = document.getElementById(`draft-badge-${draftKey}`);
      if (badge) badge.remove();
    } catch (e) {
      console.warn('[DraftManager] Failed to clear draft:', e);
    }
  }

  formatTime(isoString) {
    try {
      const d = new Date(isoString);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch {
      return 'just now';
    }
  }

  updateStatusBadge(draftKey, isoString) {
    const badgeContainer = document.getElementById(`draft-status-container-${draftKey}`);
    if (!badgeContainer) return;

    badgeContainer.innerHTML = `
      <div class="draft-indicator" id="draft-badge-${draftKey}">
        <svg class="icon icon-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 13px; height: 13px; color: var(--brand-primary); margin-right: 4px;">
          <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
          <polyline points="17 21 17 13 7 13 7 21"></polyline>
          <polyline points="7 3 7 8 15 8"></polyline>
        </svg>
        <span style="font-size: 11.5px; color: var(--text-secondary);">Draft auto-saved at ${this.formatTime(isoString)}</span>
        <button type="button" class="btn-link draft-discard-btn" style="margin-left: 8px; font-size: 11.5px; color: var(--color-danger, #ef4444); text-decoration: underline; background: none; border: none; cursor: pointer; padding: 0;">Discard</button>
      </div>
    `;

    const discardBtn = badgeContainer.querySelector('.draft-discard-btn');
    if (discardBtn) {
      discardBtn.addEventListener('click', (e) => {
        e.preventDefault();
        window.Modal.confirm({
          title: 'Discard Draft',
          message: 'Are you sure you want to discard this saved draft and reset fields?',
          confirmText: 'Discard Draft',
          confirmStyle: 'danger',
          onConfirm: () => {
            this.clear(draftKey);
            const form = document.querySelector(`[data-draft-key="${draftKey}"]`) || document.getElementById(draftKey);
            if (form && typeof form.reset === 'function') form.reset();
            window.Toast.info('Draft Discarded', 'Saved draft cleared');
          }
        });
      });
    }
  }

  bindForm(formOrSelector, draftKey, options = {}) {
    const form = typeof formOrSelector === 'string' ? document.querySelector(formOrSelector) : formOrSelector;
    if (!form) return null;

    form.setAttribute('data-draft-key', draftKey);

    // 1. Check & Restore existing draft
    const saved = this.get(draftKey);
    if (saved && saved.data) {
      let restoredCount = 0;
      Object.entries(saved.data).forEach(([name, value]) => {
        const field = form.elements[name] || form.querySelector(`[name="${name}"]`) || form.querySelector(`#${name}`);
        if (field && value !== undefined && value !== null) {
          if (field.type === 'checkbox') {
            field.checked = Boolean(value);
          } else if (field.type === 'radio') {
            if (field.value === value) field.checked = true;
          } else {
            field.value = value;
          }
          restoredCount++;
        }
      });

      if (restoredCount > 0) {
        this.updateStatusBadge(draftKey, saved.updatedAt);
        if (options.onRestore) options.onRestore(saved.data);
      }
    }

    // 2. Debounced auto-save on user input
    const saveHandler = () => {
      if (this.debounceTimers.has(draftKey)) {
        clearTimeout(this.debounceTimers.get(draftKey));
      }

      this.debounceTimers.set(draftKey, setTimeout(() => {
        const formData = new FormData(form);
        const data = {};
        for (const [key, val] of formData.entries()) {
          data[key] = val;
        }

        // Also capture non-named input IDs if needed
        form.querySelectorAll('input, textarea, select').forEach(el => {
          if (el.id && !data[el.name || el.id]) {
            data[el.id] = el.type === 'checkbox' ? el.checked : el.value;
          }
        });

        // Only save if at least one meaningful field has content
        const hasContent = Object.values(data).some(v => typeof v === 'string' ? v.trim().length > 0 : Boolean(v));
        if (hasContent) {
          this.save(draftKey, data);
        }
      }, options.debounce || 400));
    };

    form.addEventListener('input', saveHandler);
    form.addEventListener('change', saveHandler);

    return {
      saveNow: () => saveHandler(),
      clear: () => this.clear(draftKey)
    };
  }
}

window.DraftManager = new DraftManagerEngine();
