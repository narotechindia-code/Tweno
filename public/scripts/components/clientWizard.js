// TWENO — 6-STEP CREATE CLIENT ONBOARDING WIZARD
// STEPPER STATE MANAGEMENT, CAPABILITY CONFIGURATION, BRANDING & INITIAL API PROVISIONING

class ClientWizard {
  static open(onSuccess) {
    let currentStep = 1;
    const wizardData = {
      // Step 1
      name: '',
      legal_name: '',
      business_email: '',
      phone: '',
      website: '',
      industry: 'E-Commerce & Retail',
      country: 'India',
      state: 'Maharashtra',
      city: 'Mumbai',
      address: '',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      language: 'en',
      plan: 'Enterprise',

      // Step 2
      whatsapp_enabled: true,
      email_enabled: true,
      sms_enabled: false,

      // Step 3
      whatsapp_provider: 'WAHA (WhatsApp HTTP API)',
      whatsapp_session: '',
      email_provider: 'Zoho Mail / SMTP',
      email_mailbox: '',
      sms_provider: 'Fast2SMS Gateway',
      sms_sender_id: 'TWENO',

      // Step 4
      admin_name: '',
      admin_email: '',
      admin_phone: '',
      admin_role: 'Super Admin',

      // Step 5
      app_name: '',
      logo_url: '',
      favicon_url: '',
      whatsapp_display_name: '',
      email_display_name: '',
      primary_color: '#2563eb',
      secondary_color: '#3b82f6',

      // Step 6
      create_api_key: true,
      api_key_name: 'Production SaaS Key',
      api_key_env: 'production',
      rate_limit_per_min: 60
    };

    const renderStep = () => {
      const container = document.getElementById('wizard-content-container');
      const footer = document.getElementById('wizard-footer-buttons');
      if (!container || !footer) return;

      // Update stepper header indicators
      document.querySelectorAll('.wizard-step-item').forEach((item, idx) => {
        const stepNum = idx + 1;
        if (stepNum === currentStep) {
          item.className = 'wizard-step-item active';
        } else if (stepNum < currentStep) {
          item.className = 'wizard-step-item completed';
        } else {
          item.className = 'wizard-step-item';
        }
      });

      // Render step body
      if (currentStep === 1) {
        container.innerHTML = `
          <div style="font-weight: 700; font-size: 13px; margin-bottom: 4px;">Step 1: Business Profile & Legal Identity</div>
          <p style="font-size: 11.5px; color: var(--text-muted); margin-bottom: 14px;">Define the core business metadata and localization settings for this client.</p>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
            <div class="form-group">
              <label class="form-label">Business Name *</label>
              <input type="text" class="form-input" id="wz-name" value="${wizardData.name}" placeholder="e.g. ABC Electronics Pvt Ltd" required />
            </div>
            <div class="form-group">
              <label class="form-label">Legal Name</label>
              <input type="text" class="form-input" id="wz-legal-name" value="${wizardData.legal_name}" placeholder="e.g. ABC Electronics India Private Limited" />
            </div>
            <div class="form-group">
              <label class="form-label">Business Email *</label>
              <input type="email" class="form-input" id="wz-email" value="${wizardData.business_email}" placeholder="contact@abcelectronics.com" required />
            </div>
            <div class="form-group">
              <label class="form-label">Business Phone</label>
              <input type="tel" class="form-input" id="wz-phone" value="${wizardData.phone}" placeholder="+1-000-000-0000" />
            </div>
            <div class="form-group">
              <label class="form-label">Website</label>
              <input type="url" class="form-input" id="wz-website" value="${wizardData.website}" placeholder="https://abcelectronics.com" />
            </div>
            <div class="form-group">
              <label class="form-label">Industry</label>
              <select class="form-select" id="wz-industry">
                <option value="E-Commerce & Retail" selected>E-Commerce & Retail</option>
                <option value="Healthcare & Pharma">Healthcare & Pharma</option>
                <option value="Financial Services">Financial Services</option>
                <option value="Education & EdTech">Education & EdTech</option>
                <option value="Travel & Hospitality">Travel & Hospitality</option>
                <option value="Technology & SaaS">Technology & SaaS</option>
                <option value="Manufacturing">Manufacturing</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">City</label>
              <input type="text" class="form-input" id="wz-city" value="${wizardData.city}" placeholder="e.g. Mumbai" />
            </div>
            <div class="form-group">
              <label class="form-label">Country</label>
              <input type="text" class="form-input" id="wz-country" value="${wizardData.country}" placeholder="India" />
            </div>
            <div class="form-group">
              <label class="form-label">Timezone</label>
              <select class="form-select" id="wz-timezone">
                <option value="Asia/Kolkata" selected>Asia/Kolkata (IST +5:30)</option>
                <option value="UTC">UTC (GMT +0:00)</option>
                <option value="America/New_York">America/New_York (EST -5:00)</option>
                <option value="Europe/London">Europe/London (GMT +0:00)</option>
                <option value="Asia/Dubai">Asia/Dubai (GST +4:00)</option>
                <option value="Asia/Singapore">Asia/Singapore (SGT +8:00)</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Currency & Plan</label>
              <div style="display: flex; gap: 8px;">
                <select class="form-select" id="wz-currency" style="width: 100px;">
                  <option value="INR" selected>INR (₹)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="AED">AED (د.إ)</option>
                </select>
                <select class="form-select" id="wz-plan" style="flex: 1;">
                  <option value="Enterprise" selected>Enterprise Plan</option>
                  <option value="Growth">Growth Plan</option>
                  <option value="Starter">Starter Plan</option>
                </select>
              </div>
            </div>
          </div>
        `;
      } else if (currentStep === 2) {
        container.innerHTML = `
          <div style="font-weight: 700; font-size: 13px; margin-bottom: 4px;">Step 2: Channel Capabilities Enablement</div>
          <p style="font-size: 11.5px; color: var(--text-muted); margin-bottom: 14px;">Select which communication channels are enabled for this client. Disabled channels will be hidden from UI and blocked at the API layer.</p>

          <div class="capability-grid">
            <div class="capability-card ${wizardData.whatsapp_enabled ? 'selected' : ''}" id="wz-cap-whatsapp">
              <div class="capability-header">
                <div class="capability-title">WhatsApp</div>
                <input type="checkbox" id="wz-chk-whatsapp" ${wizardData.whatsapp_enabled ? 'checked' : ''} />
              </div>
              <div class="capability-desc">High-speed conversational messaging, quick reply buttons, list menus, and visual flow state machines.</div>
            </div>

            <div class="capability-card ${wizardData.email_enabled ? 'selected' : ''}" id="wz-cap-email">
              <div class="capability-header">
                <div class="capability-title">Email</div>
                <input type="checkbox" id="wz-chk-email" ${wizardData.email_enabled ? 'checked' : ''} />
              </div>
              <div class="capability-desc">Rich HTML marketing campaigns, order confirmations, fulfillment alerts, and deliverability tracking.</div>
            </div>

            <div class="capability-card ${wizardData.sms_enabled ? 'selected' : ''}" id="wz-cap-sms">
              <div class="capability-header">
                <div class="capability-title">SMS Gateway</div>
                <input type="checkbox" id="wz-chk-sms" ${wizardData.sms_enabled ? 'checked' : ''} />
              </div>
              <div class="capability-desc">High-deliverability transactional notifications, DLT-approved templates, and OTP verifications.</div>
            </div>
          </div>
        `;

        // Bind capability card clicks
        ['whatsapp', 'email', 'sms'].forEach(ch => {
          const card = document.getElementById(`wz-cap-${ch}`);
          const chk = document.getElementById(`wz-chk-${ch}`);
          if (card && chk) {
            card.addEventListener('click', (e) => {
              if (e.target !== chk) chk.checked = !chk.checked;
              wizardData[`${ch}_enabled`] = chk.checked;
              card.classList.toggle('selected', chk.checked);
            });
          }
        });
      } else if (currentStep === 3) {
        container.innerHTML = `
          <div style="font-weight: 700; font-size: 13px; margin-bottom: 4px;">Step 3: Provider & Sender Configurations</div>
          <p style="font-size: 11.5px; color: var(--text-muted); margin-bottom: 14px;">Configure provider credentials and sender identities for enabled channels.</p>

          <div style="display: flex; flex-direction: column; gap: 14px;">
            ${wizardData.whatsapp_enabled ? `
              <div style="padding: 12px; border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); background: var(--bg-surface-subtle);">
                <div style="font-weight: 700; font-size: 12px; margin-bottom: 8px; color: #16a34a;">WhatsApp Provider Configuration</div>
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
                  <div class="form-group" style="margin: 0;">
                    <label class="form-label">Provider</label>
                    <input type="text" class="form-input" id="wz-wa-prov" value="${wizardData.whatsapp_provider}" />
                  </div>
                  <div class="form-group" style="margin: 0;">
                    <label class="form-label">Session Name</label>
                    <input type="text" class="form-input" id="wz-wa-session" value="${wizardData.whatsapp_session || (wizardData.name.toLowerCase().replace(/[^a-z0-9]/g, '-') + '-waha')}" placeholder="e.g. client-waha" />
                  </div>
                </div>
              </div>
            ` : '<div style="font-size: 11.5px; color: var(--text-muted);">WhatsApp channel is disabled for this tenant.</div>'}

            ${wizardData.email_enabled ? `
              <div style="padding: 12px; border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); background: var(--bg-surface-subtle);">
                <div style="font-weight: 700; font-size: 12px; margin-bottom: 8px; color: #2563eb;">Email Gateway Configuration</div>
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
                  <div class="form-group" style="margin: 0;">
                    <label class="form-label">Mail Provider</label>
                    <input type="text" class="form-input" id="wz-em-prov" value="${wizardData.email_provider}" />
                  </div>
                  <div class="form-group" style="margin: 0;">
                    <label class="form-label">Sender Mailbox</label>
                    <input type="email" class="form-input" id="wz-em-box" value="${wizardData.email_mailbox || wizardData.business_email}" placeholder="support@domain.com" />
                  </div>
                </div>
              </div>
            ` : '<div style="font-size: 11.5px; color: var(--text-muted);">Email channel is disabled for this tenant.</div>'}

            ${wizardData.sms_enabled ? `
              <div style="padding: 12px; border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); background: var(--bg-surface-subtle);">
                <div style="font-weight: 700; font-size: 12px; margin-bottom: 8px; color: #d97706;">SMS Provider Configuration</div>
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
                  <div class="form-group" style="margin: 0;">
                    <label class="form-label">SMS Provider</label>
                    <input type="text" class="form-input" id="wz-sms-prov" value="${wizardData.sms_provider}" />
                  </div>
                  <div class="form-group" style="margin: 0;">
                    <label class="form-label">DLT Sender ID</label>
                    <input type="text" class="form-input" id="wz-sms-sender" value="${wizardData.sms_sender_id}" placeholder="e.g. ABCELE" />
                  </div>
                </div>
              </div>
            ` : '<div style="font-size: 11.5px; color: var(--text-muted);">SMS channel is disabled for this tenant.</div>'}
          </div>
        `;
      } else if (currentStep === 4) {
        container.innerHTML = `
          <div style="font-weight: 700; font-size: 13px; margin-bottom: 4px;">Step 4: Client Administrator User</div>
          <p style="font-size: 11.5px; color: var(--text-muted); margin-bottom: 14px;">Create the primary client administrator user account to manage this organization.</p>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
            <div class="form-group">
              <label class="form-label">Admin Full Name *</label>
              <input type="text" class="form-input" id="wz-adm-name" value="${wizardData.admin_name || 'Organization Admin'}" required />
            </div>
            <div class="form-group">
              <label class="form-label">Admin Email Address *</label>
              <input type="email" class="form-input" id="wz-adm-email" value="${wizardData.admin_email || wizardData.business_email}" required />
            </div>
            <div class="form-group">
              <label class="form-label">Admin Phone Number</label>
              <input type="tel" class="form-input" id="wz-adm-phone" value="${wizardData.admin_phone || wizardData.phone}" />
            </div>
            <div class="form-group">
              <label class="form-label">Role Assignment</label>
              <select class="form-select" id="wz-adm-role">
                <option value="Super Admin" selected>Super Admin (Full Wildcard Access)</option>
                <option value="Admin">Admin</option>
                <option value="Operations Manager">Operations Manager</option>
              </select>
            </div>
          </div>
        `;
      } else if (currentStep === 5) {
        container.innerHTML = `
          <div style="font-weight: 700; font-size: 13px; margin-bottom: 4px;">Step 5: White-Label Branding & "Face"</div>
          <p style="font-size: 11.5px; color: var(--text-muted); margin-bottom: 14px;">Configure front-facing identities, channel display names, and theme colors.</p>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
            <div class="form-group">
              <label class="form-label">Application / Portal Name</label>
              <input type="text" class="form-input" id="wz-app-name" value="${wizardData.app_name || wizardData.name}" />
            </div>
            <div class="form-group">
              <label class="form-label">WhatsApp Display Name</label>
              <input type="text" class="form-input" id="wz-wa-name" value="${wizardData.whatsapp_display_name || (wizardData.name + ' Support')}" />
            </div>
            <div class="form-group">
              <label class="form-label">Email From / Display Name</label>
              <input type="text" class="form-input" id="wz-em-name" value="${wizardData.email_display_name || (wizardData.name + ' Care')}" />
            </div>
            <div class="form-group">
              <label class="form-label">SMS Sender Header</label>
              <input type="text" class="form-input" id="wz-sms-name" value="${wizardData.sms_sender_id || 'TWENO'}" />
            </div>
            <div class="form-group">
              <label class="form-label">Primary Accent Color (HEX)</label>
              <div style="display: flex; gap: 8px; align-items: center;">
                <input type="color" id="wz-color-picker" value="${wizardData.primary_color}" style="width: 36px; height: 32px; border: none; cursor: pointer;" />
                <input type="text" class="form-input" id="wz-primary-color" value="${wizardData.primary_color}" style="flex: 1;" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Secondary Color (HEX)</label>
              <input type="text" class="form-input" id="wz-sec-color" value="${wizardData.secondary_color}" />
            </div>
          </div>
        `;

        const colorPicker = document.getElementById('wz-color-picker');
        const colorInput = document.getElementById('wz-primary-color');
        if (colorPicker && colorInput) {
          colorPicker.addEventListener('input', () => colorInput.value = colorPicker.value);
          colorInput.addEventListener('input', () => {
            if (/^#[0-9A-F]{6}$/i.test(colorInput.value)) colorPicker.value = colorInput.value;
          });
        }
      } else if (currentStep === 6) {
        container.innerHTML = `
          <div style="font-weight: 700; font-size: 13px; margin-bottom: 4px;">Step 6: Developer API Key Provisioning</div>
          <p style="font-size: 11.5px; color: var(--text-muted); margin-bottom: 14px;">Generate an initial scoped API credential with automatic scope granting based on enabled channels.</p>

          <div style="display: flex; flex-direction: column; gap: 12px;">
            <div class="form-group">
              <label class="form-label">API Key Name</label>
              <input type="text" class="form-input" id="wz-key-name" value="${wizardData.api_key_name}" />
            </div>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
              <div class="form-group">
                <label class="form-label">Environment</label>
                <select class="form-select" id="wz-key-env">
                  <option value="production" selected>Production Live (naro_live_...)</option>
                  <option value="sandbox">Sandbox / Test (naro_test_...)</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Rate Limit (requests / min)</label>
                <input type="number" class="form-input" id="wz-key-limit" value="${wizardData.rate_limit_per_min}" min="10" max="1000" />
              </div>
            </div>

            <div style="padding: 10px 12px; background: var(--bg-surface-subtle); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); font-size: 11.5px;">
              <strong>Auto-granted Scopes:</strong> customers.read, customers.write, orders.read
              ${wizardData.whatsapp_enabled ? ', whatsapp.send, whatsapp.read' : ''}
              ${wizardData.email_enabled ? ', email.send, email.read' : ''}
              ${wizardData.sms_enabled ? ', sms.send' : ''}
            </div>
          </div>
        `;
      }

      // Update footer buttons
      footer.innerHTML = `
        <button type="button" class="btn btn-secondary" id="wz-prev-btn" ${currentStep === 1 ? 'disabled style="opacity: 0.5;"' : ''}>Back</button>
        <div style="display: flex; gap: 8px;">
          <button type="button" class="btn btn-secondary" onclick="window.Modal.close()">Cancel</button>
          <button type="button" class="btn btn-primary" id="wz-next-btn">
            ${currentStep === 6 ? 'Finalize & Onboard Client' : 'Next Step'}
          </button>
        </div>
      `;

      // Button handlers
      const prevBtn = document.getElementById('wz-prev-btn');
      const nextBtn = document.getElementById('wz-next-btn');

      if (prevBtn) {
        prevBtn.addEventListener('click', () => {
          if (currentStep > 1) {
            saveCurrentStepData();
            currentStep--;
            renderStep();
          }
        });
      }

      if (nextBtn) {
        nextBtn.addEventListener('click', async () => {
          if (!validateCurrentStep()) return;
          saveCurrentStepData();

          if (currentStep < 6) {
            currentStep++;
            renderStep();
          } else {
            // Final submission
            await submitWizard();
          }
        });
      }
    };

    const saveCurrentStepData = () => {
      if (currentStep === 1) {
        wizardData.name = document.getElementById('wz-name')?.value?.trim() || wizardData.name;
        wizardData.legal_name = document.getElementById('wz-legal-name')?.value?.trim() || '';
        wizardData.business_email = document.getElementById('wz-email')?.value?.trim() || wizardData.business_email;
        wizardData.phone = document.getElementById('wz-phone')?.value?.trim() || '';
        wizardData.website = document.getElementById('wz-website')?.value?.trim() || '';
        wizardData.industry = document.getElementById('wz-industry')?.value || wizardData.industry;
        wizardData.city = document.getElementById('wz-city')?.value?.trim() || '';
        wizardData.country = document.getElementById('wz-country')?.value?.trim() || 'India';
        wizardData.timezone = document.getElementById('wz-timezone')?.value || 'Asia/Kolkata';
        wizardData.currency = document.getElementById('wz-currency')?.value || 'INR';
        wizardData.plan = document.getElementById('wz-plan')?.value || 'Enterprise';
      } else if (currentStep === 3) {
        wizardData.whatsapp_provider = document.getElementById('wz-wa-prov')?.value || wizardData.whatsapp_provider;
        wizardData.whatsapp_session = document.getElementById('wz-wa-session')?.value || '';
        wizardData.email_provider = document.getElementById('wz-em-prov')?.value || wizardData.email_provider;
        wizardData.email_mailbox = document.getElementById('wz-em-box')?.value || '';
        wizardData.sms_provider = document.getElementById('wz-sms-prov')?.value || wizardData.sms_provider;
        wizardData.sms_sender_id = document.getElementById('wz-sms-sender')?.value || wizardData.sms_sender_id;
      } else if (currentStep === 4) {
        wizardData.admin_name = document.getElementById('wz-adm-name')?.value?.trim() || '';
        wizardData.admin_email = document.getElementById('wz-adm-email')?.value?.trim() || '';
        wizardData.admin_phone = document.getElementById('wz-adm-phone')?.value?.trim() || '';
        wizardData.admin_role = document.getElementById('wz-adm-role')?.value || 'Super Admin';
      } else if (currentStep === 5) {
        wizardData.app_name = document.getElementById('wz-app-name')?.value?.trim() || wizardData.name;
        wizardData.whatsapp_display_name = document.getElementById('wz-wa-name')?.value?.trim() || '';
        wizardData.email_display_name = document.getElementById('wz-em-name')?.value?.trim() || '';
        wizardData.sms_sender_id = document.getElementById('wz-sms-name')?.value?.trim() || 'TWENO';
        wizardData.primary_color = document.getElementById('wz-primary-color')?.value?.trim() || '#2563eb';
        wizardData.secondary_color = document.getElementById('wz-sec-color')?.value?.trim() || '#3b82f6';
      } else if (currentStep === 6) {
        wizardData.api_key_name = document.getElementById('wz-key-name')?.value?.trim() || wizardData.api_key_name;
        wizardData.api_key_env = document.getElementById('wz-key-env')?.value || 'production';
        wizardData.rate_limit_per_min = parseInt(document.getElementById('wz-key-limit')?.value, 10) || 60;
      }
    };

    const validateCurrentStep = () => {
      if (currentStep === 1) {
        const name = document.getElementById('wz-name')?.value?.trim();
        const email = document.getElementById('wz-email')?.value?.trim();
        if (!name) {
          window.Toast.warning('Validation', 'Business Name is required');
          return false;
        }
        if (!email || !email.includes('@')) {
          window.Toast.warning('Validation', 'Valid Business Email is required');
          return false;
        }
      } else if (currentStep === 4) {
        const email = document.getElementById('wz-adm-email')?.value?.trim();
        if (!email || !email.includes('@')) {
          window.Toast.warning('Validation', 'Valid Admin Email is required');
          return false;
        }
      }
      return true;
    };

    const submitWizard = async () => {
      const container = document.getElementById('wizard-content-container');
      const footer = document.getElementById('wizard-footer-buttons');
      container.innerHTML = '<div style="padding: 40px; text-align: center;"><div class="spinner spinner-dark"></div><p style="margin-top: 10px; font-weight: 600;">Onboarding Client Organization...</p></div>';
      footer.innerHTML = '';

      try {
        const res = await window.api.post('/admin/organizations/wizard', wizardData);
        const data = res.data || {};

        container.innerHTML = `
          <div class="wizard-success-box">
            <div style="font-size: 18px; font-weight: 800; color: #166534; display: flex; align-items: center; gap: 6px;">
              <svg class="icon icon-sm" viewBox="0 0 24 24" style="color: #166534; width: 18px; height: 18px;"><polyline points="20 6 9 17 4 12"></polyline></svg>
              <span>Client Created Successfully</span>
            </div>
            <p style="font-size: 12.5px; color: #15803d; margin: 0;">Organization <strong>${data.name}</strong> has been provisioned with its own isolated customer database and configured channels.</p>

            <div style="background: #ffffff; padding: 14px; border-radius: var(--radius-sm); border: 1px solid var(--border-subtle); display: grid; grid-template-columns: 1fr 1fr; gap: 10px; font-size: 12px; margin-top: 8px;">
              <div><strong>Client ID:</strong> <code>${data.clientId}</code></div>
              <div><strong>API Base URL:</strong> <code>${data.apiBaseUrl}</code></div>
              <div><strong>Enabled Channels:</strong> 
                ${data.enabledChannels?.whatsapp ? '<span class="badge badge-success">WhatsApp</span> ' : ''}
                ${data.enabledChannels?.email ? '<span class="badge badge-primary">Email</span> ' : ''}
                ${data.enabledChannels?.sms ? '<span class="badge badge-warning">SMS</span>' : ''}
              </div>
              <div><strong>Admin User:</strong> ${data.adminUser?.name} (${data.adminUser?.email})</div>
            </div>

            ${data.apiKey ? `
              <div style="background: #ffffff; padding: 14px; border-radius: var(--radius-sm); border: 1px solid var(--border-subtle); margin-top: 6px;">
                <div style="font-weight: 700; color: var(--danger); margin-bottom: 4px; display: flex; align-items: center; gap: 6px;">
                  <svg class="icon icon-sm" viewBox="0 0 24 24" style="color: var(--danger); width: 16px; height: 16px;"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>
                  <span>Initial Secret API Key (Save Now):</span>
                </div>
                <div style="display: flex; gap: 6px; align-items: center;">
                  <input type="text" class="form-input" value="${data.apiKey.fullSecretKey}" readonly style="font-family: monospace; font-size: 11.5px; background: var(--bg-surface-subtle);" id="wz-copied-key" />
                  <button type="button" class="btn btn-secondary" onclick="navigator.clipboard.writeText('${data.apiKey.fullSecretKey}'); window.Toast.success('Copied', 'API key copied to clipboard');">Copy</button>
                </div>
              </div>
            ` : ''}
          </div>
        `;

        footer.innerHTML = `
          <button type="button" class="btn btn-secondary" onclick="window.Modal.close(); window.router.navigate('/admin');">Done</button>
          <button type="button" class="btn btn-primary" id="wz-switch-now-btn">Switch to this Client →</button>
        `;

        document.getElementById('wz-switch-now-btn')?.addEventListener('click', () => {
          window.api.setOrganization(data.clientId);
          window.Modal.close();
          window.router.switchOrganization(data.clientId);
        });

        if (onSuccess) onSuccess();
      } catch (err) {
        container.innerHTML = `<div style="padding: 20px; color: var(--danger); font-weight: 700;">Onboarding Error: ${err.message}</div>`;
        footer.innerHTML = '<button type="button" class="btn btn-secondary" onclick="window.Modal.close()">Close</button>';
      }
    };

    const modalBodyHtml = `
      <div class="wizard-stepper">
        <div class="wizard-step-item active">
          <div class="wizard-step-circle">1</div>
          <div class="wizard-step-label">Business</div>
        </div>
        <div class="wizard-step-item">
          <div class="wizard-step-circle">2</div>
          <div class="wizard-step-label">Channels</div>
        </div>
        <div class="wizard-step-item">
          <div class="wizard-step-circle">3</div>
          <div class="wizard-step-label">Providers</div>
        </div>
        <div class="wizard-step-item">
          <div class="wizard-step-circle">4</div>
          <div class="wizard-step-label">Admin</div>
        </div>
        <div class="wizard-step-item">
          <div class="wizard-step-circle">5</div>
          <div class="wizard-step-label">Branding</div>
        </div>
        <div class="wizard-step-item">
          <div class="wizard-step-circle">6</div>
          <div class="wizard-step-label">API</div>
        </div>
      </div>

      <div id="wizard-content-container"></div>
    `;

    window.Modal.open({
      title: 'Create Client Organization — 6-Step Provisioning Wizard',
      bodyHtml: modalBodyHtml,
      footerHtml: '<div id="wizard-footer-buttons"></div>',
      size: 'lg'
    });

    renderStep();
  }
}

window.ClientWizard = ClientWizard;
