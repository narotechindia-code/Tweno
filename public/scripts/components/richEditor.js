// TWENO — CHANNEL-AWARE WORD-LIKE RICH TEXT EDITOR
// FULL TOOLBAR, WHATSAPP SYNTAX PARSER, HTML EXPORT & LIVE VARIABLE PICKER

class RichTextEditor {
  constructor(options = {}) {
    this.containerId = options.containerId;
    this.initialContent = options.initialContent || '';
    this.channel = options.channel || 'whatsapp'; // 'whatsapp' | 'email' | 'sms'
    this.placeholder = options.placeholder || 'Type your message or document here...';
    this.variables = options.variables || [
      'customer_name', 'customer_phone', 'customer_email', 'company',
      'city', 'order_id', 'order_status', 'tracking_url', 'discount_code'
    ];
    this.onChange = options.onChange || (() => {});
    this.onMediaAttach = options.onMediaAttach || null;
  }

  render(targetElement) {
    if (typeof targetElement === 'string') {
      targetElement = document.getElementById(targetElement);
    }
    if (!targetElement) return;

    targetElement.innerHTML = `
      <div class="rich-editor-container" id="editor-wrapper-${this.containerId || 'default'}">
        <div class="editor-channel-mode">
          <div style="display: flex; align-items: center; gap: 6px;">
            <span>Mode:</span>
            <span class="channel-tag tag-${this.channel}" id="editor-channel-tag">${this.channel.toUpperCase()}</span>
          </div>
          <div id="editor-sms-counter" style="display: ${this.channel === 'sms' ? 'block' : 'none'}; font-weight: 700; color: var(--text-secondary);">
            0 chars • 1 segment (GSM-7)
          </div>
        </div>

        ${this.channel === 'whatsapp' ? `
          <div class="editor-warning-banner" id="editor-whatsapp-notice">
            <svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
            <span>WhatsApp mode converts rich styles into WhatsApp markdown (*bold*, _italic_, ~strike~, monospace).</span>
          </div>
        ` : ''}

        ${this.channel === 'sms' ? `
          <div class="editor-warning-banner" id="editor-sms-notice">
            <svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
            <span>SMS mode outputs plain text only. Formatting tags will be stripped before transmission.</span>
          </div>
        ` : ''}

        <!-- Word-like Toolbar -->
        <div class="rich-editor-toolbar">
          <div class="editor-toolbar-group">
            <button type="button" class="editor-btn" data-command="undo" title="Undo (Ctrl+Z)">⤺</button>
            <button type="button" class="editor-btn" data-command="redo" title="Redo (Ctrl+Y)">⤻</button>
          </div>

          <div class="editor-toolbar-group">
            <select class="editor-select" data-command="fontName" title="Font Family" ${this.channel !== 'email' ? 'disabled style="opacity: 0.5;"' : ''}>
              <option value="Montserrat" selected>Montserrat</option>
              <option value="Inter">Inter</option>
              <option value="Roboto">Roboto</option>
              <option value="Outfit">Outfit</option>
              <option value="Arial">Arial</option>
              <option value="Georgia">Georgia</option>
              <option value="monospace">Monospace</option>
            </select>
            <select class="editor-select" data-command="fontSize" title="Font Size" ${this.channel !== 'email' ? 'disabled style="opacity: 0.5;"' : ''}>
              <option value="2">11px</option>
              <option value="3" selected>13px</option>
              <option value="4">15px</option>
              <option value="5">18px</option>
              <option value="6">24px</option>
            </select>
          </div>

          <div class="editor-toolbar-group">
            <button type="button" class="editor-btn" data-command="bold" title="Bold (Ctrl+B)"><strong>B</strong></button>
            <button type="button" class="editor-btn" data-command="italic" title="Italic (Ctrl+I)"><em>I</em></button>
            <button type="button" class="editor-btn" data-command="underline" title="Underline (Ctrl+U)" ${this.channel === 'sms' ? 'disabled style="opacity: 0.5;"' : ''}><u>U</u></button>
            <button type="button" class="editor-btn" data-command="strikeThrough" title="Strikethrough" ${this.channel === 'sms' ? 'disabled style="opacity: 0.5;"' : ''}><s>S</s></button>
          </div>

          ${this.channel === 'email' ? `
            <div class="editor-toolbar-group">
              <input type="color" class="editor-color-picker" id="editor-fore-color" title="Text Color" value="#111827" />
              <input type="color" class="editor-color-picker" id="editor-hilite-color" title="Highlight Color" value="#ffff00" />
            </div>
          ` : ''}

          <div class="editor-toolbar-group">
            <button type="button" class="editor-btn" data-command="justifyLeft" title="Align Left">⇤</button>
            <button type="button" class="editor-btn" data-command="justifyCenter" title="Align Center" ${this.channel !== 'email' ? 'disabled style="opacity: 0.5;"' : ''}>≡</button>
            <button type="button" class="editor-btn" data-command="justifyRight" title="Align Right" ${this.channel !== 'email' ? 'disabled style="opacity: 0.5;"' : ''}>⇥</button>
          </div>

          <div class="editor-toolbar-group">
            <button type="button" class="editor-btn" data-command="insertUnorderedList" title="Bulleted List">• List</button>
            <button type="button" class="editor-btn" data-command="insertOrderedList" title="Numbered List">1. List</button>
          </div>

          <div class="editor-toolbar-group">
            <button type="button" class="editor-btn" id="editor-link-btn" title="Insert Link">
              <svg class="icon icon-sm" viewBox="0 0 24 24" style="width: 14px; height: 14px;"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg>
            </button>
            <button type="button" class="editor-btn" data-command="removeFormat" title="Clear Formatting">
              <svg class="icon icon-sm" viewBox="0 0 24 24" style="width: 14px; height: 14px;"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
            </button>
          </div>

          <div class="editor-toolbar-group">
            <button type="button" class="editor-btn" id="editor-media-attach-btn" title="Select from Media Library" style="width: auto; padding: 0 8px; font-weight: 600; display: inline-flex; align-items: center; gap: 4px;">
              <svg class="icon icon-sm" viewBox="0 0 24 24" style="width: 14px; height: 14px;"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline></svg>
              <span>Media</span>
            </button>
          </div>
        </div>

        <!-- Editable Canvas -->
        <div class="rich-editor-content" id="editor-content-area" contenteditable="true" data-placeholder="${this.placeholder}">
          ${this.initialContent}
        </div>

        <!-- Variable Shortcuts & Footer -->
        <div class="rich-editor-footer">
          <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
            <span>Variables:</span>
            ${this.variables.map(v => `
              <span class="variable-pill" data-var="{{${v}}}">{{${v}}}</span>
            `).join('')}
          </div>
        </div>
      </div>
    `;

    this.bindEvents(targetElement);
  }

  setChannel(channel) {
    this.channel = channel;
    const content = this.getContent();
    this.initialContent = content;
    const wrapper = document.getElementById(`editor-wrapper-${this.containerId || 'default'}`);
    if (wrapper && wrapper.parentElement) {
      this.render(wrapper.parentElement);
    }
  }

  bindEvents(container) {
    const contentArea = container.querySelector('#editor-content-area');
    if (!contentArea) return;

    // Command buttons
    container.querySelectorAll('.editor-btn[data-command]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const cmd = btn.getAttribute('data-command');
        document.execCommand(cmd, false, null);
        contentArea.focus();
        this.triggerChange();
      });
    });

    // Select dropdowns
    container.querySelectorAll('.editor-select').forEach(sel => {
      sel.addEventListener('change', () => {
        const cmd = sel.getAttribute('data-command');
        document.execCommand(cmd, false, sel.value);
        contentArea.focus();
        this.triggerChange();
      });
    });

    // Colors
    const foreColor = container.querySelector('#editor-fore-color');
    if (foreColor) {
      foreColor.addEventListener('input', () => {
        document.execCommand('foreColor', false, foreColor.value);
        contentArea.focus();
        this.triggerChange();
      });
    }

    const hiliteColor = container.querySelector('#editor-hilite-color');
    if (hiliteColor) {
      hiliteColor.addEventListener('input', () => {
        document.execCommand('hiliteColor', false, hiliteColor.value);
        contentArea.focus();
        this.triggerChange();
      });
    }

    // Link
    const linkBtn = container.querySelector('#editor-link-btn');
    if (linkBtn) {
      linkBtn.addEventListener('click', () => {
        if (window.Modal && window.Modal.prompt) {
          window.Modal.prompt({
            title: 'Insert Link',
            message: 'Enter destination URL (e.g., https://example.com):',
            defaultValue: 'https://',
            placeholder: 'https://example.com',
            confirmText: 'Insert Link',
            onConfirm: (url) => {
              if (url && url.trim() !== '' && url.trim() !== 'https://') {
                contentArea.focus();
                document.execCommand('createLink', false, url.trim());
                this.triggerChange();
              }
            }
          });
        }
      });
    }

    // Media Attach
    const mediaBtn = container.querySelector('#editor-media-attach-btn');
    if (mediaBtn) {
      mediaBtn.addEventListener('click', () => {
        if (window.MediaPicker) {
          window.MediaPicker.open((selectedMedia) => {
            const fileUrl = `/api/v1/media/${selectedMedia.id}/file`;
            if (this.channel === 'email') {
              if (selectedMedia.category === 'image') {
                document.execCommand('insertHTML', false, `<img src="${fileUrl}" alt="${selectedMedia.original_name}" style="max-width: 100%; border-radius: 4px;" /><br/>`);
              } else {
                document.execCommand('insertHTML', false, `<a href="${fileUrl}" target="_blank" style="color: #2563eb; font-weight: 600; text-decoration: underline;">${selectedMedia.original_name}</a><br/>`);
              }
            } else {
              this.insertText(`\n[Attachment: ${selectedMedia.original_name} (${fileUrl})]\n`);
            }
            this.triggerChange();
          });
        } else if (this.onMediaAttach) {
          this.onMediaAttach();
        }
      });
    }

    // Variable insertion
    container.querySelectorAll('.variable-pill').forEach(pill => {
      pill.addEventListener('click', () => {
        const varText = pill.getAttribute('data-var');
        this.insertText(varText);
        this.triggerChange();
      });
    });

    // Content change & SMS counter update
    contentArea.addEventListener('input', () => {
      this.updateCounters(contentArea);
      this.triggerChange();
    });

    this.updateCounters(contentArea);
  }

  insertText(text) {
    const sel = window.getSelection();
    if (sel.getRangeAt && sel.rangeCount) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const textNode = document.createTextNode(text);
      range.insertNode(textNode);
      range.setStartAfter(textNode);
      range.setEndAfter(textNode);
      sel.removeAllRanges();
      sel.addRange(range);
    } else {
      const contentArea = document.getElementById('editor-content-area');
      if (contentArea) contentArea.innerText += text;
    }
  }

  updateCounters(contentArea) {
    const text = contentArea.innerText || '';
    const smsCounter = document.getElementById('editor-sms-counter');
    if (smsCounter && this.channel === 'sms') {
      const charCount = text.length;
      const segments = Math.ceil(charCount / 160) || 1;
      smsCounter.textContent = `${charCount} chars • ${segments} segment${segments > 1 ? 's' : ''} (GSM-7)`;
    }
  }

  triggerChange() {
    const contentArea = document.getElementById('editor-content-area');
    if (!contentArea) return;
    const rawHtml = contentArea.innerHTML;
    const plainText = contentArea.innerText;
    this.onChange({
      html: rawHtml,
      text: plainText,
      channelFormatted: this.getChannelFormatted()
    });
  }

  getContent() {
    const contentArea = document.getElementById('editor-content-area');
    return contentArea ? contentArea.innerHTML : this.initialContent;
  }

  getChannelFormatted() {
    const contentArea = document.getElementById('editor-content-area');
    if (!contentArea) return '';

    if (this.channel === 'email') {
      return contentArea.innerHTML;
    }

    if (this.channel === 'whatsapp') {
      let html = contentArea.innerHTML;
      // Convert standard tags to WhatsApp markdown
      html = html.replace(/<b>(.*?)<\/b>/gi, '*$1*')
                 .replace(/<strong>(.*?)<\/strong>/gi, '*$1*')
                 .replace(/<i>(.*?)<\/i>/gi, '_$1_')
                 .replace(/<em>(.*?)<\/em>/gi, '_$1_')
                 .replace(/<s>(.*?)<\/s>/gi, '~$1~')
                 .replace(/<strike>(.*?)<\/strike>/gi, '~$1~')
                 .replace(/<code>(.*?)<\/code>/gi, '```$1```')
                 .replace(/<br\s*[\/]?>/gi, '\n')
                 .replace(/<div>(.*?)<\/div>/gi, '\n$1')
                 .replace(/<p>(.*?)<\/p>/gi, '\n$1\n');
      
      // Strip remaining HTML tags
      const div = document.createElement('div');
      div.innerHTML = html;
      return (div.textContent || div.innerText || '').trim();
    }

    // Plain text for SMS
    return (contentArea.innerText || '').trim();
  }
}

window.RichTextEditor = RichTextEditor;
