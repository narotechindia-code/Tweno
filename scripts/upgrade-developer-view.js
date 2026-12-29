const fs = require('fs');
const path = require('path');

const appJsPath = path.join(__dirname, '../public/scripts/app.js');
let appJs = fs.readFileSync(appJsPath, 'utf8');

const oldDevRegex = /async renderDeveloper\(\) \{[\s\S]*?document\.getElementById\('add-webhook-btn'\)\.addEventListener\('click', \(\) => this\.openCreateWebhookModal\(\(\) => this\.renderDeveloper\(\)\)\);\s*\}\s*catch \(e\) \{[\s\S]*?\}\s*\}/;

const newDev = `async renderDeveloper(activeTab = 'keys') {
    const main = document.getElementById('main-content');
    try {
      const [keysRes, whRes, docsRes] = await Promise.all([
        window.api.get('/developer/keys'),
        window.api.get('/developer/webhooks'),
        window.api.get('/developer/docs')
      ]);
      const keys = keysRes.data || [];
      const webhooks = whRes.data || [];
      const docs = docsRes.data || {};

      main.innerHTML = \`
        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 18px;">
          <div>
            <h1 style="font-size: 18px; font-weight: 800;">Developer Platform & API Studio</h1>
            <p style="font-size: 12px; color: var(--text-muted); margin-top: 2px;">Channel-scoped API credentials, rate limiting, audit logs, HMAC webhooks, and live client API documentation.</p>
          </div>
          <div style="display: flex; gap: 8px;">
            <button type="button" class="btn btn-secondary" id="add-webhook-btn">\${ICONS.plus} New Webhook</button>
            <button type="button" class="btn btn-primary" id="gen-key-btn">\${ICONS.plus} Generate API Key</button>
          </div>
        </div>

        <div class="tabs" style="margin-bottom: 16px;">
          <button type="button" class="tab-btn \${activeTab === 'keys' ? 'active' : ''}" onclick="window.router.renderDeveloper('keys')">
            🔑 API Keys & Webhooks
          </button>
          <button type="button" class="tab-btn \${activeTab === 'docs' ? 'active' : ''}" onclick="window.router.renderDeveloper('docs')">
            📖 Interactive API Reference & SDKs
          </button>
        </div>

        \${activeTab === 'keys' ? \`
          <!-- Section 1: Developer API Keys -->
          <div class="card" style="margin-bottom: 16px;">
            <div class="card-header" style="display: flex; justify-content: space-between; align-items: center;">
              <h3 class="card-title">Active REST API Keys (\${keys.length})</h3>
              <span style="font-size: 11px; color: var(--text-muted);">Secrets stored with SHA-256 hash</span>
            </div>
            <div class="table-wrapper">
              \${keys.length > 0 ? \`
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Key Name</th>
                      <th>Prefix</th>
                      <th>Scopes</th>
                      <th>Rate Limit</th>
                      <th>Status</th>
                      <th>Requests</th>
                      <th>Last Used</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    \${keys.map(k => \`
                      <tr>
                        <td style="font-weight: 700;">\${k.name}</td>
                        <td><code>\${k.key_prefix}••••••••</code></td>
                        <td style="font-size: 11px; max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">\${k.permissions}</td>
                        <td style="font-size: 11.5px;">\${k.rate_limit_per_min || 60} req/min</td>
                        <td><span class="badge badge-\${k.display_status === 'active' ? 'success' : k.display_status === 'expiring_soon' ? 'warning' : 'danger'}">\${k.display_status || k.status}</span></td>
                        <td style="font-size: 11.5px; font-weight: 700;">\${k.total_requests || 0}</td>
                        <td style="font-size: 11px; color: var(--text-muted);">\${k.last_used_at ? new Date(k.last_used_at).toLocaleDateString() : 'Never'}</td>
                        <td>
                          <div class="table-actions">
                            <button type="button" class="action-btn-sm" onclick="window.router.openKeyMetricsModal('\${k.id}')">📊 Metrics</button>
                            <button type="button" class="action-btn-sm" onclick="window.router.openKeyLogsModal('\${k.id}')">📜 Logs</button>
                            <button type="button" class="action-btn-sm" onclick="window.router.openRotateKeyModal(\${JSON.stringify(k).replace(/"/g, '&quot;')})">🔄 Rotate</button>
                            \${k.status === 'active' ? \`<button type="button" class="action-btn-sm" onclick="window.router.openRevokeKeyModal(\${JSON.stringify(k).replace(/"/g, '&quot;')})">🚫 Revoke</button>\` : ''}
                            <button type="button" class="action-btn-sm" onclick="window.router.confirmDeleteKey('\${k.id}', '\${k.name}')">\${ICONS.trash}</button>
                          </div>
                        </td>
                      </tr>
                    \`).join('')}
                  </tbody>
                </table>
              \` : '<div class="empty-state" style="padding: 24px;"><div class="empty-state-title">No API keys generated</div><div class="empty-state-description">Generate your first API key to integrate external stores, mobile apps, or backend servers.</div></div>'}
            </div>
          </div>

          <!-- Section 2: Webhooks Management -->
          <div class="card">
            <div class="card-header" style="display: flex; justify-content: space-between; align-items: center;">
              <h3 class="card-title">Outbound Webhooks Subscriptions (\${webhooks.length})</h3>
              <span style="font-size: 11px; color: var(--text-muted);">HMAC-SHA256 Signed Deliveries</span>
            </div>
            <div class="table-wrapper">
              \${webhooks.length > 0 ? \`
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Destination URL</th>
                      <th>Events</th>
                      <th>Status</th>
                      <th>Deliveries</th>
                      <th>Failures</th>
                      <th>Last Delivery</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    \${webhooks.map(w => \`
                      <tr>
                        <td style="font-family: monospace; font-size: 11.5px; font-weight: 600; max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">\${w.url}</td>
                        <td style="font-size: 11px; max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">\${w.events}</td>
                        <td><span class="badge badge-\${w.status === 'active' ? 'success' : 'neutral'}">\${w.status}</span></td>
                        <td style="font-weight: 700; font-size: 11.5px;">\${w.total_deliveries || 0}</td>
                        <td style="font-size: 11.5px; color: \${w.failure_count > 0 ? 'var(--danger)' : 'var(--text-muted)'}; font-weight: \${w.failure_count > 0 ? '700' : 'normal'};">\${w.failure_count || 0}</td>
                        <td style="font-size: 11px; color: var(--text-muted);">\${w.last_successful_delivery ? new Date(w.last_successful_delivery).toLocaleTimeString() : (w.last_triggered_at ? new Date(w.last_triggered_at).toLocaleTimeString() : 'Never')}</td>
                        <td>
                          <div class="table-actions">
                            <button type="button" class="action-btn-sm" onclick="window.router.testWebhookDelivery('\${w.id}')">⚡ Test</button>
                            <button type="button" class="action-btn-sm" onclick="window.router.openWebhookDeliveriesModal('\${w.id}')">📜 History</button>
                            <button type="button" class="action-btn-sm" onclick="window.router.openRotateWebhookSecretModal('\${w.id}')">🔄 Secret</button>
                            <button type="button" class="action-btn-sm" onclick="window.router.toggleWebhookStatus('\${w.id}', '\${w.status}')">\${w.status === 'active' ? 'Disable' : 'Enable'}</button>
                            <button type="button" class="action-btn-sm" onclick="window.router.confirmDeleteWebhook('\${w.id}', '\${w.url}')">\${ICONS.trash}</button>
                          </div>
                        </td>
                      </tr>
                    \`).join('')}
                  </tbody>
                </table>
              \` : '<div class="empty-state" style="padding: 24px;"><div class="empty-state-title">No webhook subscriptions</div><div class="empty-state-description">Add an HTTPS destination to receive instant event webhooks for orders, incoming messages, and status updates.</div></div>'}
            </div>
          </div>
        \` : \`
          <!-- Section 3: Interactive API Documentation -->
          <div style="display: grid; grid-template-columns: 1.2fr 1fr; gap: 16px;">
            <div style="display: flex; flex-direction: column; gap: 14px;">
              <div class="card">
                <div class="card-header"><h3 class="card-title">Authentication & Headers</h3></div>
                <div style="font-size: 12px; color: var(--text-secondary); line-height: 1.6;">
                  All API requests must include your Bearer secret token in the authorization header:
                  <pre style="background: var(--bg-surface-subtle); padding: 10px; border-radius: var(--radius-xs); font-size: 11px; margin-top: 6px; overflow-x: auto;">Authorization: Bearer naro_live_YOUR_SECRET_KEY</pre>
                  <strong>Client Base URL:</strong> <code>\${docs.apiBaseUrl || 'http://localhost:4000/api/v1'}</code>
                </div>
              </div>

              <div class="card">
                <div class="card-header"><h3 class="card-title">Available REST Endpoints for \${docs.organizationName}</h3></div>
                <div style="display: flex; flex-direction: column; gap: 8px;">
                  \${(docs.endpoints || []).map(ep => \`
                    <div style="padding: 10px 12px; border: 1px solid var(--border-subtle); border-radius: var(--radius-xs); background: var(--bg-surface-subtle);">
                      <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px;">
                        <div style="display: flex; align-items: center; gap: 6px;">
                          <span class="badge badge-\${ep.method === 'GET' ? 'primary' : 'success'}">\${ep.method}</span>
                          <code style="font-weight: 700; font-size: 12px;">\${ep.path}</code>
                        </div>
                        <span class="badge badge-neutral" style="font-size: 10px;">Scope: \${ep.scope}</span>
                      </div>
                      <div style="font-size: 11.5px; color: var(--text-secondary);">\${ep.summary}</div>
                    </div>
                  \`).join('')}
                </div>
              </div>
            </div>

            <!-- Code Snippets -->
            <div class="card">
              <div class="card-header"><h3 class="card-title">Live Code Snippets</h3></div>
              <div style="display: flex; flex-direction: column; gap: 10px;">
                <div>
                  <div style="font-weight: 700; font-size: 11px; color: var(--text-muted); text-transform: uppercase;">cURL</div>
                  <pre style="background: var(--bg-surface-subtle); padding: 10px; border-radius: var(--radius-xs); font-size: 10.5px; overflow-x: auto;">\${docs.codeSamples?.curl || ''}</pre>
                </div>
                <div>
                  <div style="font-weight: 700; font-size: 11px; color: var(--text-muted); text-transform: uppercase;">JavaScript / Node.js</div>
                  <pre style="background: var(--bg-surface-subtle); padding: 10px; border-radius: var(--radius-xs); font-size: 10.5px; overflow-x: auto;">\${docs.codeSamples?.javascript || ''}</pre>
                </div>
                <div>
                  <div style="font-weight: 700; font-size: 11px; color: var(--text-muted); text-transform: uppercase;">Python</div>
                  <pre style="background: var(--bg-surface-subtle); padding: 10px; border-radius: var(--radius-xs); font-size: 10.5px; overflow-x: auto;">\${docs.codeSamples?.python || ''}</pre>
                </div>
              </div>
            </div>
          </div>
        \`}
      \`;

      document.getElementById('gen-key-btn')?.addEventListener('click', () => this.openCreateKeyModal(() => this.renderDeveloper()));
      document.getElementById('add-webhook-btn')?.addEventListener('click', () => this.openCreateWebhookModal(() => this.renderDeveloper()));
    } catch (e) {
      main.innerHTML = \`<div class="empty-state"><div class="empty-state-title">Developer Error</div><div class="empty-state-description">\${e.message}</div></div>\`;
    }
  }`;

appJs = appJs.replace(oldDevRegex, newDev);

fs.writeFileSync(appJsPath, appJs, 'utf8');
console.log('Successfully updated renderDeveloper in app.js');
