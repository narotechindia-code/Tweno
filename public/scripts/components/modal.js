// ==========================================================================
// TWENO — FULL-SCREEN CONTENT SPACE MODAL VIEW ENGINE
// Converts all dialogs and builders into full-screen views in the content space
// (after the sidebar & sub-sidebar) with Back, Home, and Close header controls
// ==========================================================================

class ModalEngine {
  constructor() {
    this.root = document.getElementById('modal-root');
    if (!this.root) {
      this.root = document.createElement('div');
      this.root.id = 'modal-root';
      const mainWrapper = document.querySelector('.main-wrapper') || document.body;
      mainWrapper.appendChild(this.root);
    }
    this.root.style.pointerEvents = 'none';

    // Close on Escape key
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isOpen()) {
        this.close();
      }
    });
  }

  isOpen() {
    return this.root.classList.contains('active');
  }

  create(options = {}) {
    let footerHtml = options.footerHtml || '';
    if (!footerHtml && Array.isArray(options.actions)) {
      footerHtml = options.actions.map((act, i) => {
        return `<button type="button" class="${act.className || 'btn btn-secondary'}" id="modal-action-btn-${i}">${act.label}</button>`;
      }).join(' ');
    }
    const bodyHtml = options.bodyHtml || options.content || '';
    this.open({
      title: options.title || 'Dialog',
      bodyHtml,
      footerHtml,
      size: options.size === 'large' ? 'xl' : (options.size === 'full' ? 'full' : options.size || 'lg'),
      onClose: options.onClose || null
    });
    if (Array.isArray(options.actions)) {
      options.actions.forEach((act, i) => {
        const btn = document.getElementById(`modal-action-btn-${i}`);
        if (btn && typeof act.onClick === 'function') {
          btn.addEventListener('click', () => act.onClick());
        }
      });
    }
    return this;
  }

  open({ title = 'Action Center', bodyHtml = '', footerHtml = '', size = 'lg', onClose = null }) {
    this.onCloseCallback = onClose;

    this.root.innerHTML = `
      <div class="modal-fullscreen-view" role="dialog" aria-modal="true">
        <!-- Top Navigation Bar in Content Space -->
        <div class="modal-fullscreen-topbar">
          <div class="modal-fullscreen-topbar-left">
            <button type="button" class="btn btn-secondary btn-sm" id="modal-global-back-btn" title="Back to previous view">
              <i class="fa fa-arrow-left"></i> <span>Back</span>
            </button>
            <button type="button" class="btn btn-secondary btn-sm" id="modal-global-home-btn" title="Go to Command Center Home">
              <i class="fa fa-house"></i> <span>Home</span>
            </button>
            <div class="modal-fullscreen-title-badge">
              <h2 class="modal-fullscreen-title" id="modal-screen-title">${title}</h2>
            </div>
          </div>
          <div class="modal-fullscreen-topbar-right">
            <button type="button" class="btn btn-secondary btn-sm" id="modal-global-close" title="Close view">
              <i class="fa fa-times"></i> <span>Close</span>
            </button>
          </div>
        </div>

        <!-- Fullscreen Scrollable Content Body -->
        <div class="modal-fullscreen-scroll-body" id="modal-dialog-body">
          <div class="modal-fullscreen-container ${size ? 'modal-size-' + size : 'modal-size-lg'}">
            ${bodyHtml}
          </div>
        </div>

        <!-- Sticky Bottom Footer Bar (if provided) -->
        ${footerHtml ? `
          <div class="modal-fullscreen-footer">
            <div class="modal-fullscreen-footer-inner">
              ${footerHtml}
            </div>
          </div>
        ` : ''}
      </div>
    `;

    document.getElementById('modal-global-back-btn')?.addEventListener('click', () => this.close());
    document.getElementById('modal-global-home-btn')?.addEventListener('click', () => {
      this.close();
      if (window.router) window.router.navigate('/home');
    });
    document.getElementById('modal-global-close')?.addEventListener('click', () => this.close());

    this.root.style.pointerEvents = 'auto';
    this.root.classList.add('active');
  }

  alert({ title = 'Notice', message = '', buttonText = 'OK', type = 'info', onOk = null }) {
    const footerHtml = `
      <button type="button" class="btn btn-primary" id="modal-alert-ok-btn">${buttonText}</button>
    `;

    const bodyHtml = `
      <div class="card" style="padding: 24px; background: var(--bg-surface); border: 1px solid var(--border-subtle); border-radius: 12px;">
        <div style="display: flex; gap: 16px; align-items: flex-start;">
          <div style="width: 40px; height: 40px; border-radius: 10px; background: rgba(59, 130, 246, 0.1); color: #3b82f6; display: flex; align-items: center; justify-content: center; font-size: 18px; flex-shrink: 0;">
            <i class="fa fa-circle-info"></i>
          </div>
          <div style="flex: 1; color: var(--text-primary); font-size: 13.5px; line-height: 1.6;">${message}</div>
        </div>
      </div>
    `;

    this.open({
      title,
      bodyHtml,
      footerHtml,
      size: 'sm'
    });

    document.getElementById('modal-alert-ok-btn')?.addEventListener('click', () => {
      this.close();
      if (onOk) onOk();
    });
  }

  confirm({ title = 'Confirm Action', message = 'Are you sure you want to proceed?', confirmText = 'Confirm', confirmStyle = 'primary', onConfirm, onCancel }) {
    const footerHtml = `
      <button type="button" class="btn btn-secondary" id="modal-cancel-btn">Cancel</button>
      <button type="button" class="btn btn-${confirmStyle}" id="modal-confirm-btn">${confirmText}</button>
    `;

    const bodyHtml = `
      <div class="card" style="padding: 24px; background: var(--bg-surface); border: 1px solid var(--border-subtle); border-radius: 12px;">
        <div style="display: flex; gap: 16px; align-items: flex-start;">
          <div style="width: 40px; height: 40px; border-radius: 10px; background: rgba(239, 68, 68, 0.1); color: #ef4444; display: flex; align-items: center; justify-content: center; font-size: 18px; flex-shrink: 0;">
            <i class="fa fa-triangle-exclamation"></i>
          </div>
          <div style="flex: 1;">
            <p style="color: var(--text-primary); font-size: 14px; font-weight: 700; line-height: 1.5; margin: 0 0 4px;">${title}</p>
            <p style="color: var(--text-secondary); font-size: 13px; line-height: 1.5; margin: 0;">${message}</p>
          </div>
        </div>
      </div>
    `;

    this.open({
      title,
      bodyHtml,
      footerHtml,
      size: 'sm'
    });

    document.getElementById('modal-cancel-btn')?.addEventListener('click', () => {
      this.close();
      if (onCancel) onCancel();
    });

    document.getElementById('modal-confirm-btn')?.addEventListener('click', async (e) => {
      const btn = e.target;
      btn.classList.add('loading');
      btn.innerHTML = `<span class="spinner"></span> Processing...`;
      try {
        if (onConfirm) await onConfirm();
        this.close();
      } catch (err) {
        btn.classList.remove('loading');
        btn.innerHTML = confirmText;
        window.Toast.error('Operation Failed', err.message);
      }
    });
  }

  prompt({ title = 'Input Required', message = 'Please enter a value:', defaultValue = '', placeholder = '', confirmText = 'Submit', onConfirm, onCancel }) {
    const footerHtml = `
      <button type="button" class="btn btn-secondary" id="modal-prompt-cancel-btn">Cancel</button>
      <button type="button" class="btn btn-primary" id="modal-prompt-confirm-btn">${confirmText}</button>
    `;

    const bodyHtml = `
      <div class="card" style="padding: 24px; background: var(--bg-surface); border: 1px solid var(--border-subtle); border-radius: 12px; display: flex; flex-direction: column; gap: 14px;">
        <label class="form-label" style="font-size: 13px; font-weight: 600; color: var(--text-primary); margin: 0;">${message}</label>
        <input type="text" class="form-input" id="modal-prompt-input" value="${defaultValue}" placeholder="${placeholder}" autofocus />
      </div>
    `;

    this.open({
      title,
      bodyHtml,
      footerHtml,
      size: 'sm'
    });

    const input = document.getElementById('modal-prompt-input');
    if (input) {
      setTimeout(() => {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }, 50);

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          document.getElementById('modal-prompt-confirm-btn')?.click();
        }
      });
    }

    document.getElementById('modal-prompt-cancel-btn')?.addEventListener('click', () => {
      this.close();
      if (onCancel) onCancel();
    });

    document.getElementById('modal-prompt-confirm-btn')?.addEventListener('click', async (e) => {
      const val = input ? input.value : '';
      const btn = e.target;
      btn.classList.add('loading');
      btn.innerHTML = `<span class="spinner"></span> Processing...`;
      try {
        if (onConfirm) await onConfirm(val);
        this.close();
      } catch (err) {
        btn.classList.remove('loading');
        btn.innerHTML = confirmText;
        window.Toast.error('Operation Failed', err.message);
      }
    });
  }

  close() {
    this.root.classList.remove('active');
    this.root.style.pointerEvents = 'none';
    this.root.innerHTML = '';
    if (this.onCloseCallback) {
      this.onCloseCallback();
      this.onCloseCallback = null;
    }
  }
}

window.Modal = new ModalEngine();
