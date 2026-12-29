const fs = require('fs');
const path = require('path');

const appJsPath = path.join(__dirname, '../public/scripts/app.js');
let appJs = fs.readFileSync(appJsPath, 'utf8');

const oldCampRegex = /async openCreateCampaignModal\(onSuccess\) \{[\s\S]*?else this\.renderCampaigns\(\);\s*\}\s*catch \(e\) \{[\s\S]*?window\.Toast\.error\('Campaign Failed', e\.message\);\s*\}\s*\}\);\s*\}/;

const newCamp = `async openCreateCampaignModal(onSuccess) {
    let currentChannel = 'whatsapp';
    let audienceCount = 0;
    let suppressedCount = 0;
    let suppressionReason = '';
    let editorInstance = null;

    const updateAudience = async (channel, filter) => {
      try {
        const res = await window.api.post('/campaigns/audience-preview', { channel, filter_type: filter });
        audienceCount = res.audience_count || 0;
        suppressedCount = res.suppressed_count || 0;
        suppressionReason = res.suppression_reason || '';
        
        const countEl = document.getElementById('camp-audience-stat');
        if (countEl) {
          countEl.innerHTML = \`
            <strong style="color: var(--primary);">\${audienceCount} Eligible Recipients</strong>
            \${suppressedCount > 0 ? \`<span style="color: var(--warning-text); font-size: 11px; margin-left: 6px;">(\${suppressedCount} suppressed by channel consent)</span>\` : ''}
          \`;
        }
      } catch (e) {
        console.error('Audience preview error:', e.message);
      }
    };

    const bodyHtml = \`
      <form id="create-campaign-form">
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px;">
          <div class="form-group" style="margin: 0;">
            <label class="form-label">Campaign Name *</label>
            <input type="text" class="form-input" id="m-camp-name" placeholder="e.g. VIP Summer Promotion" required />
          </div>
          <div class="form-group" style="margin: 0;">
            <label class="form-label">Delivery Channel *</label>
            <select class="form-select" id="m-camp-channel">
              <option value="whatsapp" selected>WhatsApp Broadcast (WAHA)</option>
              <option value="email">Email Campaign (SMTP)</option>
              <option value="sms">SMS Text Broadcast</option>
            </select>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Target Audience Filter</label>
          <div style="display: flex; gap: 10px; align-items: center;">
            <select class="form-select" id="m-camp-audience" style="flex: 1;">
              <option value="all">All Active Customers</option>
              <option value="purchased">Customers with Orders (>0 Orders)</option>
              <option value="high_value">High-Value Customers (> ₹5,000 spend)</option>
              <option value="recent_buyers">Recent Buyers (Last 30 Days)</option>
              <option value="inactive_90_days">Winback Inactive (90+ Days)</option>
            </select>
            <div id="camp-audience-stat" style="font-size: 11.5px; white-space: nowrap;">Calculating...</div>
          </div>
        </div>

        <!-- Rich Text Editor Canvas Mount Point -->
        <div class="form-group">
          <label class="form-label">Campaign Message / Document *</label>
          <div id="camp-rich-editor-mount"></div>
        </div>
      </form>
    \`;

    window.Modal.open({
      title: 'Create & Schedule Omnichannel Campaign',
      bodyHtml,
      footerHtml: \`
        <button type="button" class="btn btn-secondary" onclick="window.Modal.close()">Cancel</button>
        <button type="button" class="btn btn-primary" id="m-camp-submit-btn">\${ICONS.send} Launch Campaign Now</button>
      \`,
      size: 'lg'
    });

    // Mount Word-like Rich Text Editor
    if (window.RichTextEditor) {
      editorInstance = new window.RichTextEditor({
        containerId: 'campaign-builder',
        initialContent: '<p>Hello {{customer_name}}, we are excited to share special offers with you!</p>',
        channel: currentChannel,
        placeholder: 'Compose campaign broadcast...'
      });
      editorInstance.render('camp-rich-editor-mount');
    }

    const channelSelect = document.getElementById('m-camp-channel');
    const audienceSelect = document.getElementById('m-camp-audience');

    if (channelSelect) {
      channelSelect.addEventListener('change', () => {
        currentChannel = channelSelect.value;
        if (editorInstance) editorInstance.setChannel(currentChannel);
        updateAudience(currentChannel, audienceSelect.value);
      });
    }

    if (audienceSelect) {
      audienceSelect.addEventListener('change', () => {
        updateAudience(channelSelect.value, audienceSelect.value);
      });
    }

    updateAudience('whatsapp', 'all');

    document.getElementById('m-camp-submit-btn')?.addEventListener('click', async () => {
      const name = document.getElementById('m-camp-name')?.value?.trim();
      const channel = channelSelect?.value || 'whatsapp';
      const audience_filter = audienceSelect?.value || 'all';
      const message_body = editorInstance ? editorInstance.getChannelFormatted() : '';

      if (!name || !message_body) {
        window.Toast.warning('Validation', 'Campaign name and message body are required');
        return;
      }

      try {
        const createRes = await window.api.post('/campaigns', {
          name,
          channel,
          audience_filter,
          audience_count: audienceCount,
          suppressed_count: suppressedCount,
          message_body
        });
        await window.api.post(\`/campaigns/\${createRes.id}/schedule\`, {});
        window.Toast.success('Campaign Launched', \`Dispatched '\${name}' to \${audienceCount} recipients\`);
        window.Modal.close();
        if (onSuccess) onSuccess();
        else this.renderCampaigns();
      } catch (e) {
        window.Toast.error('Campaign Failed', e.message);
      }
    });
  }`;

appJs = appJs.replace(oldCampRegex, newCamp);

fs.writeFileSync(appJsPath, appJs, 'utf8');
console.log('Successfully upgraded openCreateCampaignModal with Word-like RichTextEditor and consent suppression stats!');
