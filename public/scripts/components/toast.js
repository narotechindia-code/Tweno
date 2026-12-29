// Custom Corporate Floating Toast Notification Engine (No native browser alerts)
class ToastEngine {
  constructor() {
    this.container = document.getElementById('toast-root');
    if (!this.container) {
      this.container = document.createElement('div');
      this.container.id = 'toast-root';
      document.body.appendChild(this.container);
    }
  }

  show({ type = 'info', title = '', message = '', duration = 4000 }) {
    const toast = document.createElement('div');
    toast.className = `toast-item toast-${type}`;

    toast.innerHTML = `
      <div class="toast-header-row">
        <span class="toast-title">${this.escape(title || type.toUpperCase())}</span>
        <button type="button" class="toast-close-btn">&times;</button>
      </div>
      <div class="toast-message">${this.escape(message)}</div>
      <div class="toast-progress" style="animation-duration: ${duration}ms;"></div>
    `;

    const closeBtn = toast.querySelector('.toast-close-btn');
    closeBtn.addEventListener('click', () => this.dismiss(toast));

    this.container.appendChild(toast);

    const timer = setTimeout(() => {
      this.dismiss(toast);
    }, duration);

    toast._timer = timer;
    return toast;
  }

  success(title, message, duration) {
    return this.show({ type: 'success', title: title || 'Success', message, duration });
  }

  error(title, message, duration) {
    return this.show({ type: 'error', title: title || 'Error', message, duration: duration || 6000 });
  }

  warning(title, message, duration) {
    return this.show({ type: 'warning', title: title || 'Warning', message, duration });
  }

  info(title, message, duration) {
    return this.show({ type: 'info', title: title || 'Information', message, duration });
  }

  dismiss(toast) {
    if (!toast) return;
    clearTimeout(toast._timer);
    toast.style.opacity = '0';
    setTimeout(() => {
      if (toast.parentNode) {
        toast.parentNode.removeChild(toast);
      }
    }, 200);
  }

  escape(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }
}

window.Toast = new ToastEngine();
