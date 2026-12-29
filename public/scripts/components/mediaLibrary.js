// TWENO — MEDIA PICKER & LIBRARY COMPONENT
// STANDALONE MEDIA BROWSER, DRAG-AND-DROP UPLOAD & AI INGESTION MODAL

class MediaPicker {
  static open(onSelect) {
    const bodyHtml = `
      <div id="media-picker-modal-body">
        <div style="display: flex; gap: 10px; margin-bottom: 14px; align-items: center;">
          <input type="text" class="form-input" id="picker-media-search" placeholder="Search media by name or tags..." style="flex: 1;" />
          <select class="form-select" id="picker-media-category" style="width: 140px;">
            <option value="all">All Categories</option>
            <option value="image">Images</option>
            <option value="document">Documents</option>
            <option value="pdf">PDFs</option>
            <option value="video">Videos</option>
            <option value="audio">Audio</option>
          </select>
          <button type="button" class="btn btn-primary" id="picker-upload-toggle-btn">+ Upload New</button>
        </div>

        <!-- Quick Upload Dropzone (Collapsed by default) -->
        <div id="picker-upload-zone" style="display: none; margin-bottom: 14px;">
          <div class="media-dropzone" id="picker-dropzone-box">
            <svg class="icon" viewBox="0 0 24 24" style="width: 28px; height: 28px; color: var(--color-primary); margin-bottom: 4px;"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>
            <div style="font-weight: 700; font-size: 13px;">Drag & drop file here, or click to browse</div>
            <div style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">Supported: PNG, JPG, PDF, DOCX, TXT, MP4, MP3 (Max 50MB)</div>
            <input type="file" id="picker-file-input" style="display: none;" />
          </div>
        </div>

        <div id="picker-media-grid" style="display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 10px; max-height: 340px; overflow-y: auto; padding: 2px;">
          <div style="grid-column: 1 / -1; padding: 30px; text-align: center;"><div class="spinner spinner-dark"></div></div>
        </div>
      </div>
    `;

    window.Modal.open({
      title: 'Select Asset from Media Library',
      bodyHtml,
      footerHtml: '<button type="button" class="btn btn-secondary" onclick="window.Modal.close()">Cancel</button>',
      size: 'lg'
    });

    MediaPicker.loadPickerAssets(onSelect);

    const searchInput = document.getElementById('picker-media-search');
    const catSelect = document.getElementById('picker-media-category');
    if (searchInput) searchInput.addEventListener('input', () => MediaPicker.loadPickerAssets(onSelect));
    if (catSelect) catSelect.addEventListener('change', () => MediaPicker.loadPickerAssets(onSelect));

    const uploadToggle = document.getElementById('picker-upload-toggle-btn');
    const uploadZone = document.getElementById('picker-upload-zone');
    const dropzoneBox = document.getElementById('picker-dropzone-box');
    const fileInput = document.getElementById('picker-file-input');

    if (uploadToggle && uploadZone) {
      uploadToggle.addEventListener('click', () => {
        uploadZone.style.display = uploadZone.style.display === 'none' ? 'block' : 'none';
      });
    }

    if (dropzoneBox && fileInput) {
      dropzoneBox.addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
          MediaPicker.handleUpload(e.target.files[0], onSelect);
        }
      });
    }
  }

  static async loadPickerAssets(onSelect) {
    const grid = document.getElementById('picker-media-grid');
    if (!grid) return;

    const search = document.getElementById('picker-media-search')?.value || '';
    const category = document.getElementById('picker-media-category')?.value || 'all';

    try {
      const res = await window.api.get(`/media?search=${encodeURIComponent(search)}&category=${category}`);
      const assets = res.data || [];

      if (assets.length === 0) {
        grid.innerHTML = '<div style="grid-column: 1 / -1; padding: 30px; text-align: center; color: var(--text-muted); font-size: 12px;">No media assets found. Upload your first asset.</div>';
        return;
      }

      grid.innerHTML = assets.map(a => `
        <div class="media-card" style="cursor: pointer;" data-media-id="${a.id}">
          <div class="media-preview-box" style="height: 90px;">
            ${a.category === 'image' ? `
              <img src="/api/v1/media/${a.id}/file" alt="${a.original_name}" loading="lazy" />
            ` : `
              <div class="file-icon-placeholder">
                <svg class="icon" viewBox="0 0 24 24" style="width: 24px; height: 24px; color: var(--color-text-muted);"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>
              </div>
            `}
          </div>
          <div class="media-info" style="padding: 6px 8px;">
            <div class="media-title" style="font-size: 11px;" title="${a.original_name}">${a.original_name}</div>
            <div class="media-meta" style="font-size: 9.5px;">${(a.file_size / 1024).toFixed(0)} KB</div>
          </div>
        </div>
      `).join('');

      grid.querySelectorAll('.media-card').forEach((card, idx) => {
        card.addEventListener('click', () => {
          const selected = assets[idx];
          if (onSelect) onSelect(selected);
          window.Modal.close();
        });
      });
    } catch (e) {
      grid.innerHTML = `<div style="grid-column: 1 / -1; padding: 20px; color: var(--danger); font-size: 12px;">Error: ${e.message}</div>`;
    }
  }

  static async handleUpload(file, onSelect) {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        window.Toast.info('Uploading...', `Uploading ${file.name}`);
        const res = await window.api.post('/media/upload', {
          name: file.name,
          mime_type: file.type || 'application/octet-stream',
          data_base64: reader.result
        });

        window.Toast.success('Uploaded', `Asset ${file.name} saved`);
        if (onSelect && res.data) {
          onSelect(res.data);
          window.Modal.close();
        } else {
          MediaPicker.loadPickerAssets(onSelect);
        }
      } catch (err) {
        window.Toast.error('Upload Error', err.message);
      }
    };
    reader.readAsDataURL(file);
  }
}

window.MediaPicker = MediaPicker;
