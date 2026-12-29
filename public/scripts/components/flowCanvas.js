// TWENO CONVERSATION FLOW CANVAS CONTROLLER
// REAL-TIME ACCELERATED CANVAS GRAPH - TYPE-SPECIFIC BLOCK EDITORS - DRAG DISTANCE GUARD

class FlowCanvasController {
  constructor(containerId, flowId, versionId, options = {}) {
    this.container = document.getElementById(containerId);
    this.flowId = flowId;
    this.versionId = versionId;
    this.options = options;

    this.blocks = [];
    this.connections = [];
    this.variables = [];
    this.version = null;

    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.isPanning = false;
    this.selectedBlockId = null;
    this.connectingSource = null;

    this.init();
  }

  async init() {
    await this.loadData();
    this.render();
  }

  async loadData() {
    try {
      const res = await window.api.get(`/flows/${this.flowId}/versions/${this.versionId}`);
      this.version = res.data.version;
      this.blocks = res.data.blocks || [];
      this.connections = res.data.connections || [];
      this.variables = res.data.variables || [];

      // If empty canvas, create default starter Welcome block
      if (this.blocks.length === 0) {
        this.blocks = [
          {
            block_id: 'start',
            type: 'reply_buttons',
            name: 'Start / Welcome Menu',
            description: 'Initial greeting and menu options',
            config: {
              text: 'Hello {{customer_name}}! Welcome to our automated service. How can we assist you today?',
              footer: 'TWENO CRM',
              buttons: [
                { id: 'btn_track', text: 'Track Order', action: 'flow_step' },
                { id: 'btn_support', text: 'Customer Support', action: 'flow_step' }
              ]
            },
            position_x: 140,
            position_y: 120
          }
        ];
      }

      if (this.version.viewport_json) {
        try {
          const vp = JSON.parse(this.version.viewport_json);
          this.zoom = vp.zoom || 1;
          this.panX = vp.x || 0;
          this.panY = vp.y || 0;
        } catch(e) {}
      }

      // Check local draft
      const draftKey = `flow_${this.flowId}_${this.versionId}`;
      if (window.DraftManager) {
        const localDraft = window.DraftManager.get(draftKey);
        if (localDraft && localDraft.data && localDraft.data.blocks && localDraft.data.blocks.length > 0) {
          this.blocks = localDraft.data.blocks;
          if (localDraft.data.connections) this.connections = localDraft.data.connections;
          if (localDraft.data.viewport) {
            this.zoom = localDraft.data.viewport.zoom || this.zoom;
            this.panX = localDraft.data.viewport.x || this.panX;
            this.panY = localDraft.data.viewport.y || this.panY;
          }
          window.Toast.info('Draft Restored', 'Restored uncommitted canvas changes from local cache');
        }
      }
    } catch (e) {
      window.Toast.error('Load Error', 'Failed to load flow version canvas: ' + e.message);
    }
  }

  render() {
    if (!this.container) return;

    this.container.innerHTML = `
      <div class="flow-builder-container" style="position: relative; overflow: hidden;">
        <!-- Canvas Header Toolbar -->
        <div class="flow-toolbar">
          <div class="flow-toolbar-left" style="display: flex; align-items: center; gap: 8px;">
            <button type="button" class="btn btn-sm btn-secondary" onclick="window.router.navigate('/whatsapp/flows')">
              <i class="fa fa-arrow-left"></i> Back to Flows
            </button>
            <span style="font-weight: 700; font-size: 13px; color: var(--text-primary);">${this.version?.status === 'Published' ? 'Live' : 'Draft'} v${this.version?.version_number || 1}</span>
            <span class="badge badge-${this.version?.status === 'Published' ? 'success' : 'warning'}">${this.version?.status || 'Draft'}</span>
            <button type="button" class="btn btn-sm ${this.isDefaultInbound ? 'btn-success' : 'btn-secondary'}" id="toggle-default-flow-btn" title="Set as default inbound welcome flow" style="font-size: 11px; padding: 3px 8px;">
              <i class="fa fa-star"></i> ${this.isDefaultInbound ? 'Default Inbound Flow' : 'Set as Default Flow'}
            </button>
          </div>

          <div class="flow-toolbar-right" style="display: flex; align-items: center; gap: 8px;">
            <button type="button" class="btn btn-sm btn-primary" id="ai-generate-flow-btn" style="background: linear-gradient(135deg, #4f46e5, #7c3aed); border: none; font-weight: 600; display: flex; align-items: center; gap: 6px;">
              <img src="/assets/logo.png" alt="TWENO AI Logo" style="width: 15px; height: 15px; object-fit: contain;" onerror="this.outerHTML='<i class=\\'fa fa-wand-magic-sparkles\\'></i>'" />
              <span>TWENO AI Generator</span>
            </button>

            <div class="dropdown" style="position: relative; display: inline-block;">
              <button type="button" class="btn btn-sm btn-primary" id="add-block-dropdown-btn">
                <i class="fa fa-plus"></i> Add Block
              </button>
              <div id="add-block-menu" style="display: none; position: absolute; top: 100%; right: 0; background: var(--bg-surface, #1e2430); border: 1px solid var(--border-subtle, rgba(255,255,255,0.12)); border-radius: 8px; box-shadow: 0 10px 30px rgba(0,0,0,0.5); z-index: 9999; min-width: 220px; padding: 6px;">
                <div class="dropdown-item" style="padding: 8px 12px; font-size: 12px; cursor: pointer; border-radius: 4px; display: flex; align-items: center; gap: 8px;" onclick="window.currentFlowCanvas.addBlock('reply_buttons')"><i class="fa fa-reply" style="color: #3b82f6; width: 16px;"></i> Reply Buttons (Interactive)</div>
                <div class="dropdown-item" style="padding: 8px 12px; font-size: 12px; cursor: pointer; border-radius: 4px; display: flex; align-items: center; gap: 8px;" onclick="window.currentFlowCanvas.addBlock('message')"><i class="fa fa-comment-dots" style="color: #60a5fa; width: 16px;"></i> Text Message</div>
                <div class="dropdown-item" style="padding: 8px 12px; font-size: 12px; cursor: pointer; border-radius: 4px; display: flex; align-items: center; gap: 8px;" onclick="window.currentFlowCanvas.addBlock('list')"><i class="fa fa-list-ul" style="color: #818cf8; width: 16px;"></i> List Menu (Multi-Option)</div>
                <div class="dropdown-item" style="padding: 8px 12px; font-size: 12px; cursor: pointer; border-radius: 4px; display: flex; align-items: center; gap: 8px;" onclick="window.currentFlowCanvas.addBlock('input')"><i class="fa fa-keyboard" style="color: #fbbf24; width: 16px;"></i> Customer Input Capture</div>
                <div class="dropdown-item" style="padding: 8px 12px; font-size: 12px; cursor: pointer; border-radius: 4px; display: flex; align-items: center; gap: 8px;" onclick="window.currentFlowCanvas.addBlock('poll')"><i class="fa fa-square-poll-vertical" style="color: #34d399; width: 16px;"></i> Poll (Survey Vote)</div>
                <div class="dropdown-item" style="padding: 8px 12px; font-size: 12px; cursor: pointer; border-radius: 4px; display: flex; align-items: center; gap: 8px;" onclick="window.currentFlowCanvas.addBlock('media')"><i class="fa fa-photo-film" style="color: #f472b6; width: 16px;"></i> Media Attachment</div>
                <div class="dropdown-item" style="padding: 8px 12px; font-size: 12px; cursor: pointer; border-radius: 4px; display: flex; align-items: center; gap: 8px;" onclick="window.currentFlowCanvas.addBlock('condition')"><i class="fa fa-code-branch" style="color: #a78bfa; width: 16px;"></i> Condition Logic</div>
                <div class="dropdown-item" style="padding: 8px 12px; font-size: 12px; cursor: pointer; border-radius: 4px; display: flex; align-items: center; gap: 8px;" onclick="window.currentFlowCanvas.addBlock('ai_decision')"><i class="fa fa-robot" style="color: #38bdf8; width: 16px;"></i> TWENO AI Intent Router</div>
                <div class="dropdown-item" style="padding: 8px 12px; font-size: 12px; cursor: pointer; border-radius: 4px; display: flex; align-items: center; gap: 8px;" onclick="window.currentFlowCanvas.addBlock('order_data')"><i class="fa fa-box-open" style="color: #fb923c; width: 16px;"></i> Order Data Lookup</div>
                <div class="dropdown-item" style="padding: 8px 12px; font-size: 12px; cursor: pointer; border-radius: 4px; display: flex; align-items: center; gap: 8px;" onclick="window.currentFlowCanvas.addBlock('customer_data')"><i class="fa fa-user-tag" style="color: #4ade80; width: 16px;"></i> Customer Profile Data</div>
                <div class="dropdown-item" style="padding: 8px 12px; font-size: 12px; cursor: pointer; border-radius: 4px; display: flex; align-items: center; gap: 8px;" onclick="window.currentFlowCanvas.addBlock('human_handoff')"><i class="fa fa-headset" style="color: #f87171; width: 16px;"></i> Human Agent Handoff</div>
                <div class="dropdown-item" style="padding: 8px 12px; font-size: 12px; cursor: pointer; border-radius: 4px; display: flex; align-items: center; gap: 8px;" onclick="window.currentFlowCanvas.addBlock('api_webhook')"><i class="fa fa-network-wired" style="color: #2dd4bf; width: 16px;"></i> API / Webhook</div>
                <div class="dropdown-item" style="padding: 8px 12px; font-size: 12px; cursor: pointer; border-radius: 4px; display: flex; align-items: center; gap: 8px;" onclick="window.currentFlowCanvas.addBlock('delay')"><i class="fa fa-clock" style="color: #94a3b8; width: 16px;"></i> Delay / Pause</div>
                <div class="dropdown-item" style="padding: 8px 12px; font-size: 12px; cursor: pointer; border-radius: 4px; display: flex; align-items: center; gap: 8px;" onclick="window.currentFlowCanvas.addBlock('end')"><i class="fa fa-circle-stop" style="color: #ef4444; width: 16px;"></i> End Conversation</div>
              </div>
            </div>

            <button type="button" class="btn btn-sm btn-secondary" id="export-flow-btn" title="Export Flow as JSON File"><i class="fa fa-download"></i> Export</button>
            <button type="button" class="btn btn-sm btn-secondary" id="import-flow-btn" title="Import Flow / Templates"><i class="fa fa-upload"></i> Import</button>
            <button type="button" class="btn btn-sm btn-secondary" id="preview-flow-btn"><i class="fa fa-play"></i> Customer Preview</button>
            <button type="button" class="btn btn-sm btn-secondary" id="validate-flow-btn"><i class="fa fa-check-double"></i> Validate</button>
            <button type="button" class="btn btn-sm btn-secondary" id="save-flow-btn"><i class="fa fa-floppy-disk"></i> Save Draft</button>
            <button type="button" class="btn btn-sm btn-success" id="publish-flow-btn"><i class="fa fa-cloud-arrow-up"></i> Publish Version</button>
          </div>
        </div>

        <!-- Flow Canvas Viewport -->
        <div class="flow-canvas-viewport" id="canvas-viewport">
          <div class="flow-canvas-stage" id="canvas-stage" style="transform: translate(${this.panX}px, ${this.panY}px) scale(${this.zoom});">
            <svg class="flow-connections-layer" id="connections-svg"></svg>
            <div id="blocks-layer"></div>
          </div>

          <!-- Bottom-left Zoom Controls -->
          <div class="flow-canvas-controls">
            <button type="button" class="flow-ctrl-btn" id="zoom-in-btn" title="Zoom In">+</button>
            <button type="button" class="flow-ctrl-btn" id="zoom-out-btn" title="Zoom Out">−</button>
            <button type="button" class="flow-ctrl-btn" id="zoom-reset-btn" title="Fit to View">Fit</button>
          </div>

          <!-- Sliding AI Generator Drawer -->
          <div id="ai-generator-drawer" class="ai-generator-drawer" style="display: none;">
            <!-- Header -->
            <div class="ai-drawer-header">
              <div class="ai-drawer-brand">
                <div class="ai-drawer-logo-badge">
                  <img src="/assets/logo.png" alt="TWENO AI Logo" style="width: 100%; height: 100%; object-fit: contain;" onerror="this.outerHTML='<i class=\\'fa fa-robot\\' style=\\'color: #6366f1; font-size: 16px;\\'></i>'" />
                </div>
                <div>
                  <h4 class="ai-drawer-title">TWENO AI Flow Generator</h4>
                  <span class="ai-drawer-subtitle">Conversational Workflow Engine</span>
                </div>
              </div>
              <button type="button" class="btn btn-sm btn-ghost" onclick="window.currentFlowCanvas.closeAIGeneratorDrawer()" style="font-size: 18px; line-height: 1; padding: 4px 8px; color: var(--text-muted); cursor: pointer;" title="Close">×</button>
            </div>

            <!-- Description -->
            <p style="font-size: 12px; color: var(--text-secondary); line-height: 1.5; margin: 0;">
              Describe your business workflow in natural language. The AI will design all conversational steps, interactive options, and routing logic automatically.
            </p>

            <!-- Quick Template Chips -->
            <div>
              <div style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 4px;">Quick Inspiration</div>
              <div class="ai-prompt-presets">
                <span class="ai-prompt-chip" onclick="window.currentFlowCanvas.setAIPrompt('Build a 4-step real estate inquiry workflow asking for budget, location, property type, and offering to schedule a site visit or speak to an agent.')"><i class="fa fa-building" style="color: #3b82f6;"></i> Real Estate</span>
                <span class="ai-prompt-chip" onclick="window.currentFlowCanvas.setAIPrompt('Create an e-commerce order support flow for tracking orders, initiating returns, and escalating to human support.')"><i class="fa fa-bag-shopping" style="color: #10b981;"></i> E-Commerce</span>
                <span class="ai-prompt-chip" onclick="window.currentFlowCanvas.setAIPrompt('Design a clinic appointment booking flow collecting patient name, doctor specialty, appointment date, and confirmation.')"><i class="fa fa-calendar-check" style="color: #8b5cf6;"></i> Appointments</span>
                <span class="ai-prompt-chip" onclick="window.currentFlowCanvas.setAIPrompt('Generate a 3-question customer satisfaction and feedback survey with 1-5 star ratings.')"><i class="fa fa-star" style="color: #f59e0b;"></i> Feedback</span>
              </div>
            </div>

            <!-- Prompt Input -->
            <div class="form-group" style="margin: 0;">
              <label class="form-label" style="font-size: 12px; font-weight: 600;">Workflow Description / Prompt *</label>
              <textarea class="form-textarea" id="ai-flow-prompt" style="min-height: 110px; font-size: 12px; width: 100%; box-sizing: border-box;" placeholder="e.g. Create a 4-step real estate inquiry workflow asking for budget, preferred location, property type, and offering to schedule a consultation or transfer to an agent."></textarea>
            </div>

            <!-- Category & Complexity Dropdowns -->
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; width: 100%; box-sizing: border-box;">
              <div class="form-group" style="margin: 0;">
                <label class="form-label" style="font-size: 11px; font-weight: 600;">Category</label>
                <select class="form-select form-select-sm" id="ai-flow-category" style="width: 100%;">
                  <option value="Support">Support Desk</option>
                  <option value="Sales">Sales & Leads</option>
                  <option value="Orders">Order Tracking</option>
                  <option value="General">General Inquiry</option>
                </select>
              </div>
              <div class="form-group" style="margin: 0;">
                <label class="form-label" style="font-size: 11px; font-weight: 600;">Complexity</label>
                <select class="form-select form-select-sm" id="ai-flow-complexity" style="width: 100%;">
                  <option value="standard">Standard (3-5 Steps)</option>
                  <option value="advanced">Advanced (5-8 Steps)</option>
                </select>
              </div>
            </div>

            <!-- Info Notice -->
            <div style="background: var(--bg-surface-subtle); padding: 10px 12px; border-radius: 6px; border: 1px solid var(--border-subtle); font-size: 11.5px; color: var(--text-muted); line-height: 1.4; display: flex; align-items: flex-start; gap: 8px;">
              <i class="fa fa-circle-info" style="color: #60a5fa; margin-top: 2px;"></i>
              <span>Generated nodes will replace canvas draft blocks with a complete valid visual flowchart.</span>
            </div>

            <!-- Live AI Thinking Process Panel -->
            <div id="ai-flow-thinking-container" class="ai-thinking-card" style="display: none;">
              <div style="display: flex; align-items: center; justify-content: space-between;">
                <div style="display: flex; align-items: center; gap: 8px;">
                  <div class="ai-thinking-spinner" style="width: 13px; height: 13px; border: 2px solid rgba(99, 102, 241, 0.3); border-top-color: #6366f1; border-radius: 50%; animation: spin 0.8s linear infinite;"></div>
                  <span style="font-size: 11px; font-weight: 700; color: #818cf8; text-transform: uppercase; letter-spacing: 0.5px;">TWENO AI Processing</span>
                </div>
                <span id="ai-thinking-step-badge" style="font-size: 10px; padding: 2px 7px; border-radius: 10px; background: rgba(99, 102, 241, 0.2); color: #a5b4fc; font-weight: 600;">Step 1/4</span>
              </div>
              <div id="ai-thinking-step-text" style="font-size: 11.5px; color: var(--text-primary); font-weight: 500; min-height: 18px; transition: all 0.2s ease;">
                Understanding workflow requirements and intent...
              </div>
              <div style="width: 100%; height: 4px; background: rgba(255,255,255,0.08); border-radius: 2px; overflow: hidden;">
                <div id="ai-thinking-progress-bar" style="width: 25%; height: 100%; background: linear-gradient(90deg, #4f46e5, #a855f7); border-radius: 2px; transition: width 0.4s ease;"></div>
              </div>
            </div>

            <!-- Footer Actions -->
            <div class="ai-drawer-footer">
              <button type="button" class="btn btn-secondary btn-sm" onclick="window.currentFlowCanvas.closeAIGeneratorDrawer()" style="flex: 1;">Cancel</button>
              <button type="button" class="btn btn-primary btn-sm" id="execute-ai-flow-btn" style="flex: 2; background: linear-gradient(135deg, #4f46e5, #7c3aed); border: none; font-weight: 600; display: inline-flex; align-items: center; justify-content: center; gap: 6px;">
                <i class="fa fa-wand-magic-sparkles"></i>
                <span>Generate with TWENO AI</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    this.bindEvents();
    this.renderBlocksAndConnections();
  }

  bindEvents() {
    const dropdownBtn = document.getElementById('add-block-dropdown-btn');
    const dropdownMenu = document.getElementById('add-block-menu');
    if (dropdownBtn && dropdownMenu) {
      dropdownBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        dropdownMenu.style.display = dropdownMenu.style.display === 'none' ? 'block' : 'none';
      });
      document.addEventListener('click', () => { if (dropdownMenu) dropdownMenu.style.display = 'none'; });
    }

    document.getElementById('ai-generate-flow-btn')?.addEventListener('click', () => this.openAIGeneratorDrawer());
    document.getElementById('execute-ai-flow-btn')?.addEventListener('click', () => this.executeAIGenerate());
    document.getElementById('toggle-default-flow-btn')?.addEventListener('click', () => this.toggleDefaultFlow());

    document.getElementById('export-flow-btn')?.addEventListener('click', () => this.exportFlow());
    document.getElementById('import-flow-btn')?.addEventListener('click', () => {
      if (window.router && typeof window.router.openImportFlowModal === 'function') {
        window.router.openImportFlowModal(this.flowId);
      }
    });

    document.getElementById('save-flow-btn')?.addEventListener('click', () => this.saveCanvas());
    document.getElementById('validate-flow-btn')?.addEventListener('click', () => this.validateFlow());
    document.getElementById('publish-flow-btn')?.addEventListener('click', () => this.publishFlow());
    document.getElementById('preview-flow-btn')?.addEventListener('click', () => this.openFlowPreview());

    document.getElementById('zoom-in-btn')?.addEventListener('click', () => this.setZoom(this.zoom + 0.15));
    document.getElementById('zoom-out-btn')?.addEventListener('click', () => this.setZoom(this.zoom - 0.15));
    document.getElementById('zoom-reset-btn')?.addEventListener('click', () => {
      this.zoom = 1;
      this.panX = 0;
      this.panY = 0;
      this.updateStageTransform();
    });

    const viewport = document.getElementById('canvas-viewport');
    if (!viewport) return;

    // Smooth Mouse Wheel Zoom (Centered on Cursor)
    viewport.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      const zoomFactor = e.deltaY < 0 ? 1.12 : 0.89;
      const newZoom = Math.min(Math.max(this.zoom * zoomFactor, 0.3), 2.5);

      this.panX = mouseX - (mouseX - this.panX) * (newZoom / this.zoom);
      this.panY = mouseY - (mouseY - this.panY) * (newZoom / this.zoom);
      this.zoom = newZoom;

      this.updateStageTransform();
    }, { passive: false });

    // Pan Dragging
    let startX = 0, startY = 0;

    viewport.addEventListener('mousedown', (e) => {
      if (e.target === viewport || e.target.id === 'connections-svg' || e.target.id === 'canvas-stage' || e.target.id === 'blocks-layer') {
        this.isPanning = true;
        startX = e.clientX - this.panX;
        startY = e.clientY - this.panY;
        viewport.classList.add('panning');
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (this.isPanning) {
        this.panX = e.clientX - startX;
        this.panY = e.clientY - startY;
        this.updateStageTransform();
      }
    });

    window.addEventListener('mouseup', () => {
      if (this.isPanning) {
        this.isPanning = false;
        viewport.classList.remove('panning');
      }
    });
  }

  setZoom(z) {
    this.zoom = Math.min(Math.max(z, 0.3), 2.5);
    this.updateStageTransform();
  }

  updateStageTransform() {
    const stage = document.getElementById('canvas-stage');
    if (stage) {
      stage.style.transform = `translate(${this.panX}px, ${this.panY}px) scale(${this.zoom})`;
    }
  }

  renderBlocksAndConnections() {
    const blocksLayer = document.getElementById('blocks-layer');
    const svgLayer = document.getElementById('connections-svg');
    if (!blocksLayer || !svgLayer) return;

    blocksLayer.innerHTML = '';
    svgLayer.innerHTML = '';

    // Render Blocks
    this.blocks.forEach((b, index) => {
      const cfg = b.config || {};
      const isStarting = b.block_id === 'start' || index === 0;
      const nodeEl = document.createElement('div');
      nodeEl.className = `flow-node type-${b.type} ${isStarting ? 'is-starting-step' : ''} ${b.block_id === this.selectedBlockId ? 'selected' : ''}`;
      nodeEl.id = `node-${b.block_id}`;
      nodeEl.style.left = `${b.position_x}px`;
      nodeEl.style.top = `${b.position_y}px`;

      let iconHtml = '<i class="fa fa-comment"></i>';
      let typeHeaderClass = 'type-message';

      if (b.type === 'reply_buttons' || b.type === 'choice' || b.type === 'button') {
        iconHtml = '<i class="fa fa-reply"></i>';
        typeHeaderClass = 'type-message';
      } else if (b.type === 'input' || b.type === 'question') {
        iconHtml = '<i class="fa fa-circle-question"></i>';
        typeHeaderClass = 'type-question';
      } else if (b.type === 'list') {
        iconHtml = '<i class="fa fa-list-ul"></i>';
        typeHeaderClass = 'type-message';
      } else if (b.type === 'condition') {
        iconHtml = '<i class="fa fa-code-branch"></i>';
        typeHeaderClass = 'type-condition';
      } else if (b.type === 'delay' || b.type === 'timer') {
        iconHtml = '<i class="fa fa-clock"></i>';
        typeHeaderClass = 'type-delay';
      } else if (b.type === 'ai_decision' || b.type === 'ai_agent' || b.type === 'knowbot') {
        iconHtml = '<i class="fa fa-robot"></i>';
        typeHeaderClass = 'type-knowbot';
      } else if (b.type === 'human_handoff' || b.type === 'assign_team' || b.type === 'assign_user') {
        iconHtml = '<i class="fa fa-headset"></i>';
        typeHeaderClass = 'type-team';
      } else if (b.type === 'api_webhook' || b.type === 'webhook') {
        iconHtml = '<i class="fa fa-network-wired"></i>';
        typeHeaderClass = 'type-webhook';
      } else if (b.type === 'product_message' || b.type === 'catalog') {
        iconHtml = '<i class="fa fa-bag-shopping"></i>';
        typeHeaderClass = 'type-catalog';
      } else if (b.type === 'trigger_flow' || b.type === 'next_flow') {
        iconHtml = '<i class="fa fa-arrow-right-arrow-left"></i>';
        typeHeaderClass = 'type-trigger_flow';
      }

      const buttons = cfg.buttons || cfg.options || [];

      // Build Block Content Preview
      let bodyPreview = '';
      if (b.type === 'condition') {
        bodyPreview = `<div style="font-weight: 600;">IF [${cfg.field || 'variable'}] ${cfg.operator || 'equals'} "${cfg.value || ''}"</div>`;
      } else if (b.type === 'input' || b.type === 'question') {
        bodyPreview = `<div>${cfg.text || 'Enter input:'}</div><div class="flow-node-meta-badge"><i class="fa fa-arrow-down-to-bracket"></i> Saves to: {{${cfg.save_to_variable || 'user_input'}}}</div>`;
      } else if (b.type === 'delay' || b.type === 'timer') {
        bodyPreview = `<div><i class="fa fa-hourglass-start" style="color: #8b5cf6;"></i> Pause for <strong>${cfg.duration || 5} ${cfg.unit || 'minutes'}</strong> before continuing</div>`;
      } else if (b.type === 'trigger_flow' || b.type === 'next_flow') {
        bodyPreview = `<div><i class="fa fa-play" style="color: #0ea5e9;"></i> Trigger Sub-Flow: <strong>${cfg.target_flow_name || 'Selected Flow'}</strong></div>`;
      } else if (b.type === 'api_webhook') {
        bodyPreview = `<div style="font-family: monospace; font-size: 11px;">[${cfg.method || 'GET'}] ${cfg.url || 'https://api.example.com'}</div>`;
      } else if (b.type === 'media') {
        bodyPreview = `<div><i class="fa fa-paperclip"></i> Type: <strong>${cfg.media_type || 'image'}</strong></div><div style="font-size: 10.5px; color: var(--text-muted); text-overflow: ellipsis; overflow: hidden; white-space: nowrap;">${cfg.media_url || 'No URL specified'}</div>`;
      } else if (b.type === 'human_handoff' || b.type === 'assign_team') {
        bodyPreview = `<div><i class="fa fa-headset"></i> Queue: <strong>${cfg.queue || cfg.team || 'Support Desk'}</strong></div><div style="font-size: 11px; color: var(--text-muted);">${cfg.text || 'Transferring to human agent...'}</div>`;
      } else if (b.type === 'ai_decision' || b.type === 'knowbot') {
        bodyPreview = `<div><i class="fa fa-brain"></i> KnowBot AI Grounding</div><div style="font-size: 11px; color: var(--text-muted);">${cfg.system_prompt ? cfg.system_prompt.slice(0, 60) + '...' : 'Queries knowledge documents & replies'}</div>`;
      } else {
        bodyPreview = cfg.text ? cfg.text.slice(0, 80) + (cfg.text.length > 80 ? '...' : '') : '<span style="color: var(--text-muted); font-style: italic;">No message text</span>';
      }

      // Build Ports / Pins
      let portsHtml = '';
      if (b.type === 'reply_buttons' || b.type === 'choice' || b.type === 'button') {
        portsHtml = `
          <div class="flow-node-options">
            ${buttons.map((btn, idx) => {
              const btnId = btn.id || btn.key || `btn_${idx + 1}`;
              return `
                <div class="flow-node-option-item" data-opt-key="${btnId}">
                  <div>
                    <span style="font-weight: 700;">${btn.text || btn.label}</span>
                    <span style="font-size: 9.5px; opacity: 0.8; margin-left: 4px; font-family: monospace;">(${btnId})</span>
                  </div>
                  <div class="flow-port-pin" title="Connect (${btnId}) to next block" onclick="window.currentFlowCanvas.startConnection('${b.block_id}', '${btnId}', event)"></div>
                </div>
              `;
            }).join('')}
          </div>
        `;
      } else if (b.type === 'list') {
        const rows = cfg.sections ? cfg.sections.flatMap(s => s.rows || []) : (cfg.options || []);
        portsHtml = `
          <div class="flow-node-options">
            ${rows.map((row, idx) => {
              const rId = row.id || `opt_${idx + 1}`;
              return `
                <div class="flow-node-option-item" data-opt-key="${rId}">
                  <div style="max-width: 190px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                    <span style="font-weight: 700;">${row.title || row.text || rId}</span>
                  </div>
                  <div class="flow-port-pin" title="Connect [${rId}] to next block" onclick="window.currentFlowCanvas.startConnection('${b.block_id}', '${rId}', event)"></div>
                </div>
              `;
            }).join('')}
          </div>
        `;
      } else if (b.type === 'condition') {
        portsHtml = `
          <div class="flow-node-options">
            <div class="flow-node-option-item" style="border-left: 3px solid #10b981;">
              <span style="color: #10b981; font-weight: 700;"><i class="fa fa-check"></i> IF TRUE</span>
              <div class="flow-port-pin" title="Connect TRUE branch" onclick="window.currentFlowCanvas.startConnection('${b.block_id}', 'true', event)"></div>
            </div>
            <div class="flow-node-option-item" style="border-left: 3px solid #ef4444;">
              <span style="color: #ef4444; font-weight: 700;"><i class="fa fa-xmark"></i> IF FALSE</span>
              <div class="flow-port-pin" title="Connect FALSE branch" onclick="window.currentFlowCanvas.startConnection('${b.block_id}', 'false', event)"></div>
            </div>
          </div>
        `;
      } else if (b.type === 'api_webhook') {
        portsHtml = `
          <div class="flow-node-options">
            <div class="flow-node-option-item" style="border-left: 3px solid #10b981;">
              <span style="color: #10b981; font-weight: 700;"><i class="fa fa-check"></i> Success (200 OK)</span>
              <div class="flow-port-pin" title="Connect on API Success" onclick="window.currentFlowCanvas.startConnection('${b.block_id}', 'success', event)"></div>
            </div>
            <div class="flow-node-option-item" style="border-left: 3px solid #ef4444;">
              <span style="color: #ef4444; font-weight: 700;"><i class="fa fa-triangle-exclamation"></i> Error / Timeout</span>
              <div class="flow-port-pin" title="Connect on API Error" onclick="window.currentFlowCanvas.startConnection('${b.block_id}', 'error', event)"></div>
            </div>
          </div>
        `;
      } else if (b.type === 'lookup_order' || b.type === 'order_data') {
        portsHtml = `
          <div class="flow-node-options">
            <div class="flow-node-option-item" style="border-left: 3px solid #10b981;">
              <span style="color: #10b981; font-weight: 700;"><i class="fa fa-box-check"></i> Order Found</span>
              <div class="flow-port-pin" title="Connect Order Found" onclick="window.currentFlowCanvas.startConnection('${b.block_id}', 'found', event)"></div>
            </div>
            <div class="flow-node-option-item" style="border-left: 3px solid #f59e0b;">
              <span style="color: #f59e0b; font-weight: 700;"><i class="fa fa-magnifying-glass-chart"></i> Not Found</span>
              <div class="flow-port-pin" title="Connect Order Not Found" onclick="window.currentFlowCanvas.startConnection('${b.block_id}', 'not_found', event)"></div>
            </div>
          </div>
        `;
      } else if (b.type !== 'end') {
        portsHtml = `
          <div style="padding: 4px 12px 8px; text-align: right; display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 10px; color: var(--text-muted); font-family: monospace;">Next Step →</span>
            <div class="flow-port-pin" style="display: inline-block;" title="Connect to next block" onclick="window.currentFlowCanvas.startConnection('${b.block_id}', 'default', event)"></div>
          </div>
        `;
      }

      nodeEl.innerHTML = `
        <div class="flow-node-header ${typeHeaderClass}">
          <div style="display: flex; align-items: center; gap: 6px; overflow: hidden;">
            ${iconHtml}
            <div class="flow-node-title" title="${b.name}">${b.name}</div>
          </div>
          <div class="flow-node-actions">
            <button type="button" class="btn-node-icon" title="Edit Block Details" onclick="window.currentFlowCanvas.openBlockEditor('${b.block_id}')"><i class="fa fa-pen"></i></button>
            <button type="button" class="btn-node-icon btn-danger-icon" title="Delete Block" onclick="window.currentFlowCanvas.deleteBlock('${b.block_id}')"><i class="fa fa-trash"></i></button>
          </div>
        </div>
        <div class="flow-node-body">
          ${bodyPreview}
        </div>
        ${portsHtml}
      `;

      this.makeBlockDraggable(nodeEl, b);
      nodeEl.addEventListener('click', (e) => {
        if (nodeEl._hasMoved) return;
        if (e.target.closest('.flow-port-pin') || e.target.closest('.btn-node-icon')) return;
        this.selectBlock(b.block_id, false);
      });

      nodeEl.addEventListener('dblclick', (e) => {
        if (e.target.closest('.flow-port-pin') || e.target.closest('.btn-node-icon')) return;
        this.openBlockEditor(b.block_id);
      });

      blocksLayer.appendChild(nodeEl);
    });

    this.renderConnectionsSVG();
  }

  renderConnectionsSVG() {
    const svgLayer = document.getElementById('connections-svg');
    if (!svgLayer) return;
    svgLayer.innerHTML = '';

    this.connections.forEach((c, idx) => {
      const srcNode = document.getElementById(`node-${c.source_block_id}`);
      const tgtNode = document.getElementById(`node-${c.target_block_id}`);

      if (srcNode && tgtNode) {
        const srcX = parseFloat(srcNode.style.left) + srcNode.offsetWidth;
        const srcY = parseFloat(srcNode.style.top) + (srcNode.offsetHeight / 2);
        const tgtX = parseFloat(tgtNode.style.left);
        const tgtY = parseFloat(tgtNode.style.top) + 24;

        const dx = Math.abs(tgtX - srcX) * 0.5;
        const pathData = `M ${srcX} ${srcY} C ${srcX + dx} ${srcY}, ${tgtX - dx} ${tgtY}, ${tgtX} ${tgtY}`;

        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', pathData);
        path.setAttribute('class', 'flow-connection-path');
        path.setAttribute('data-conn-idx', idx);

        svgLayer.appendChild(path);
      }
    });
  }

  makeBlockDraggable(el, blockObj) {
    let isDragging = false;
    let initialMouseX = 0, initialMouseY = 0;
    let initialBlockX = 0, initialBlockY = 0;

    el.addEventListener('mousedown', (e) => {
      if (e.target.closest('.flow-port-pin') || e.target.closest('.btn-node-icon') || e.target.tagName === 'BUTTON') return;
      isDragging = true;
      el._hasMoved = false;
      initialMouseX = e.clientX;
      initialMouseY = e.clientY;
      initialBlockX = blockObj.position_x;
      initialBlockY = blockObj.position_y;
      el.style.zIndex = '10';
      e.stopPropagation();
    });

    window.addEventListener('mousemove', (e) => {
      if (isDragging) {
        const dx = (e.clientX - initialMouseX) / this.zoom;
        const dy = (e.clientY - initialMouseY) / this.zoom;

        if (Math.hypot(dx, dy) > 4) {
          el._hasMoved = true;
        }

        blockObj.position_x = Math.max(0, Math.round(initialBlockX + dx));
        blockObj.position_y = Math.max(0, Math.round(initialBlockY + dy));
        el.style.left = `${blockObj.position_x}px`;
        el.style.top = `${blockObj.position_y}px`;
        this.renderConnectionsSVG();
      }
    });

    window.addEventListener('mouseup', () => {
      if (isDragging) {
        isDragging = false;
        el.style.zIndex = '2';
        setTimeout(() => {
          el._hasMoved = false;
        }, 150);
      }
    });
  }

  startConnection(sourceBlockId, outputKey, e) {
    e.stopPropagation();
    if (!this.connectingSource) {
      this.connectingSource = { sourceBlockId, outputKey };
      window.Toast.info('Connecting Branch', `Click destination block for [${outputKey}]`);
    } else {
      if (this.connectingSource.sourceBlockId !== sourceBlockId) {
        // Remove existing branch with exact same source output
        this.connections = this.connections.filter(c => !(c.source_block_id === this.connectingSource.sourceBlockId && c.source_output === this.connectingSource.outputKey));

        this.connections.push({
          source_block_id: this.connectingSource.sourceBlockId,
          source_output: this.connectingSource.outputKey,
          target_block_id: sourceBlockId,
          target_input: 'main',
          label: this.connectingSource.outputKey
        });
        window.Toast.success('Connected', `Connected [${this.connectingSource.outputKey}] to target block`);
        this.renderConnectionsSVG();
      }
      this.connectingSource = null;
    }
  }

  selectBlock(blockId, openEditor = true) {
    this.selectedBlockId = blockId;
    document.querySelectorAll('.flow-node').forEach(n => {
      if (n.id === `node-${blockId}`) n.classList.add('selected');
      else n.classList.remove('selected');
    });
    if (openEditor) {
      this.openBlockEditor(blockId);
    }
  }

  setAIPrompt(text) {
    const el = document.getElementById('ai-flow-prompt');
    if (el) {
      el.value = text;
      el.focus();
    }
  }

  openAIGeneratorDrawer() {
    const drawer = document.getElementById('ai-generator-drawer');
    if (drawer) {
      drawer.style.display = 'flex';
      document.getElementById('ai-flow-prompt')?.focus();
    }
  }

  closeAIGeneratorDrawer() {
    const drawer = document.getElementById('ai-generator-drawer');
    if (drawer) {
      drawer.style.display = 'none';
    }
  }

  async executeAIGenerate() {
    const promptInput = document.getElementById('ai-flow-prompt');
    const categorySelect = document.getElementById('ai-flow-category');
    const complexitySelect = document.getElementById('ai-flow-complexity');
    const executeBtn = document.getElementById('execute-ai-flow-btn');
    const thinkingContainer = document.getElementById('ai-flow-thinking-container');
    const thinkingText = document.getElementById('ai-thinking-step-text');
    const thinkingBadge = document.getElementById('ai-thinking-step-badge');
    const thinkingProgress = document.getElementById('ai-thinking-progress-bar');

    const prompt = promptInput?.value?.trim();
    if (!prompt) {
      window.Toast.warning('Prompt Required', 'Please enter a description for the AI flow generator.');
      promptInput?.focus();
      return;
    }

    const origBtnHtml = executeBtn ? executeBtn.innerHTML : '';
    if (executeBtn) {
      executeBtn.disabled = true;
      executeBtn.innerHTML = '<i class="fa fa-spinner fa-spin"></i> Processing...';
    }

    if (thinkingContainer) {
      thinkingContainer.style.display = 'flex';
      if (thinkingText) thinkingText.textContent = 'Understanding workflow requirements and intent...';
      if (thinkingBadge) thinkingBadge.textContent = 'Step 1/4';
      if (thinkingProgress) thinkingProgress.style.width = '25%';
    }

    let step = 1;
    const thinkingInterval = setInterval(() => {
      step++;
      if (step === 2) {
        if (thinkingText) thinkingText.textContent = 'Architecting interactive nodes, buttons, and branch paths...';
        if (thinkingBadge) thinkingBadge.textContent = 'Step 2/4';
        if (thinkingProgress) thinkingProgress.style.width = '55%';
      } else if (step === 3) {
        if (thinkingText) thinkingText.textContent = 'Validating connection integrity and grid layout...';
        if (thinkingBadge) thinkingBadge.textContent = 'Step 3/4';
        if (thinkingProgress) thinkingProgress.style.width = '80%';
      } else if (step >= 4) {
        if (thinkingText) thinkingText.textContent = 'Finalizing conversational flowchart graph...';
        if (thinkingBadge) thinkingBadge.textContent = 'Step 4/4';
        if (thinkingProgress) thinkingProgress.style.width = '95%';
      }
    }, 600);

    try {
      const res = await window.api.post('/flows/ai-generate', {
        prompt,
        category: categorySelect?.value || 'Support',
        complexity: complexitySelect?.value || 'standard'
      });

      clearInterval(thinkingInterval);

      if (res.success && res.data) {
        if (thinkingText) thinkingText.textContent = 'Flow generated successfully!';
        if (thinkingProgress) thinkingProgress.style.width = '100%';

        await new Promise(r => setTimeout(r, 400));

        this.blocks = res.data.blocks || [];
        this.connections = res.data.connections || [];
        this.selectedBlockId = null;
        this.zoom = 0.95;
        this.panX = 30;
        this.panY = 30;

        if (thinkingContainer) thinkingContainer.style.display = 'none';
        this.closeAIGeneratorDrawer();
        this.updateStageTransform();
        this.renderBlocksAndConnections();

        window.Toast.success('AI Flow Generated', `Generated ${this.blocks.length} conversational blocks with complete routing graph.`);
      } else {
        if (thinkingContainer) thinkingContainer.style.display = 'none';
        window.Toast.error('Generation Failed', res.error || 'Failed to generate flow graph.');
      }
    } catch (err) {
      clearInterval(thinkingInterval);
      if (thinkingContainer) thinkingContainer.style.display = 'none';
      window.Toast.error('AI Error', 'Error generating flow: ' + err.message);
    } finally {
      clearInterval(thinkingInterval);
      if (executeBtn) {
        executeBtn.disabled = false;
        executeBtn.innerHTML = origBtnHtml;
      }
    }
  }

  async toggleDefaultFlow() {
    const toggleBtn = document.getElementById('toggle-default-flow-btn');
    try {
      const res = await window.api.put(`/flows/${this.flowId}/default`);
      if (res.success) {
        this.isDefaultInbound = res.is_default_inbound;
        if (toggleBtn) {
          toggleBtn.className = `btn btn-sm ${this.isDefaultInbound ? 'btn-success' : 'btn-secondary'}`;
          toggleBtn.innerHTML = `<i class="fa fa-star"></i> ${this.isDefaultInbound ? 'Default Inbound Flow' : 'Set as Default Flow'}`;
        }
        window.Toast.success('Default Flow Updated', res.message);
      }
    } catch (err) {
      window.Toast.error('Update Failed', 'Failed to set default flow: ' + err.message);
    }
  }

  deleteBlock(blockId) {
    window.Modal.confirm({
      title: 'Delete Flow Block',
      message: 'Are you sure you want to delete this block? All incoming and outgoing branch connections will be removed.',
      confirmText: 'Delete Block',
      confirmStyle: 'danger',
      onConfirm: () => {
        this.blocks = this.blocks.filter(b => b.block_id !== blockId);
        this.connections = this.connections.filter(c => c.source_block_id !== blockId && c.target_block_id !== blockId);
        this.renderBlocksAndConnections();
        window.Toast.success('Block Deleted', 'Block removed from canvas');
      }
    });
  }

  addBlock(type) {
    const newId = 'b_' + Date.now();
    const x = Math.round(200 + Math.random() * 180);
    const y = Math.round(150 + Math.random() * 180);

    let defaultConfig = { text: 'New conversation message' };
    if (type === 'reply_buttons') {
      defaultConfig = {
        text: 'Do you agree to our service terms?',
        footer: 'TWENO CRM',
        buttons: [
          { id: 'btn_yes', text: 'Yes, I Agree', action: 'flow_step' },
          { id: 'btn_no', text: 'No, Decline', action: 'flow_step' }
        ]
      };
    } else if (type === 'list') {
      defaultConfig = {
        text: 'Please select a service option:',
        button_text: 'View Options',
        section_title: 'Customer Services',
        options: [
          { id: 'opt_track', title: 'Track Order', description: 'Check live status' },
          { id: 'opt_support', title: 'Customer Support', description: 'Contact team' }
        ]
      };
    } else if (type === 'input') {
      defaultConfig = {
        text: 'Please enter your delivery pincode / postal code:',
        save_to_variable: 'user_pincode',
        input_type: 'number',
        retry_message: 'Invalid pincode format. Please enter 6 numeric digits:'
      };
    } else if (type === 'poll') {
      defaultConfig = {
        text: 'How was your experience with our team?',
        options: ['Excellent (5/5)', 'Good (4/5)', 'Average (3/5)', 'Poor (1-2/5)'],
        multiple_answers: false
      };
    } else if (type === 'media') {
      defaultConfig = {
        media_type: 'image',
        media_url: 'https://example.com/promo-banner.jpg',
        text: 'Here is our latest catalog brochure!'
      };
    } else if (type === 'condition') {
      defaultConfig = { field: 'total_orders', operator: 'gt', value: '0' };
    } else if (type === 'api_webhook') {
      defaultConfig = { url: 'https://api.example.com/lookup', method: 'GET', headers: '{}', body: '{}' };
    } else if (type === 'ai_decision') {
      defaultConfig = { system_prompt: 'Classify user intention into: sales, support, billing, or general inquiry.', enable_kb: true };
    } else if (type === 'order_data') {
      defaultConfig = { lookup_key: 'phone' };
    } else if (type === 'customer_data') {
      defaultConfig = { action: 'add_tag', tag_name: 'VIP Client' };
    } else if (type === 'human_handoff') {
      defaultConfig = { queue: 'Support Desk', text: 'Connecting you with our support team specialist...' };
    } else if (type === 'delay') {
      defaultConfig = { delay_seconds: 5 };
    } else if (type === 'end') {
      defaultConfig = { text: 'Thank you for reaching out. Have a wonderful day!', reset_session: true };
    }

    const newBlock = {
      block_id: newId,
      type: type,
      name: `${type.toUpperCase().replace('_', ' ')} Node`,
      description: '',
      config: defaultConfig,
      position_x: x,
      position_y: y
    };

    this.blocks.push(newBlock);
    this.renderBlocksAndConnections();
    this.openBlockEditor(newId);
    window.Toast.success('Block Added', `Added ${type.toUpperCase().replace('_', ' ')} node`);
  }

  openBlockEditor(blockId) {
    const block = this.blocks.find(b => b.block_id === blockId);
    if (!block) return;

    const cfg = block.config || {};
    const otherBlocks = this.blocks.filter(b => b.block_id !== blockId);
    const type = block.type;

    let typeSpecificFields = '';

    // 1. REPLY BUTTONS
    if (type === 'reply_buttons' || type === 'choice' || type === 'button') {
      const buttons = cfg.buttons || cfg.options || [];
      typeSpecificFields = `
        <div class="form-group">
          <label class="form-label">Message Body *</label>
          <textarea class="form-textarea" id="b-edit-text" style="min-height: 70px;" required>${cfg.text || ''}</textarea>
          <div class="var-chips-container">
            <span class="var-chip" onclick="document.getElementById('b-edit-text').value += ' {{customer_name}}'">+ {{customer_name}}</span>
            <span class="var-chip" onclick="document.getElementById('b-edit-text').value += ' {{customer_phone}}'">+ {{customer_phone}}</span>
            <span class="var-chip" onclick="document.getElementById('b-edit-text').value += ' {{order_id}}'">+ {{order_id}}</span>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Footer Text (Optional)</label>
          <input type="text" class="form-input" id="b-edit-footer" value="${cfg.footer || ''}" placeholder="e.g. TWENO CRM" />
        </div>

        <div style="margin-top: 14px; border-top: 1px solid var(--border-subtle); padding-top: 10px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <div>
              <label class="form-label" style="margin-bottom: 0; font-weight: 700;">Interactive Quick Reply Buttons (Max 3)</label>
              <div style="font-size: 11px; color: var(--text-muted);">WhatsApp quick replies displayed directly under the message bubble.</div>
            </div>
            <button type="button" class="btn btn-sm btn-secondary" id="add-btn-row-btn" ${buttons.length >= 3 ? 'disabled' : ''}>+ Add Button</button>
          </div>
          <div id="buttons-rows-container" style="display: flex; flex-direction: column; gap: 6px;">
            ${buttons.slice(0, 3).map((btn, idx) => {
              const btnId = btn.id || btn.key || `btn_${idx + 1}`;
              const currentConn = this.connections.find(c => c.source_block_id === blockId && (c.source_output === btnId || c.source_output === btn.id));
              const currentTarget = currentConn ? currentConn.target_block_id : (btn.target_block_id || '');
              return `
                <div class="card" style="padding: 8px 10px; background: var(--bg-surface-subtle);" data-btn-idx="${idx}">
                  <div style="display: grid; grid-template-columns: 1.8fr 1.2fr 1.2fr 1.6fr auto; gap: 6px; align-items: center;">
                    <div>
                      <label style="font-size: 10px; color: var(--text-muted); display: block; margin-bottom: 2px;">Button Label *</label>
                      <input type="text" class="form-input form-input-sm btn-text-input" placeholder="e.g. Track Order" value="${btn.text || btn.label || ''}" required />
                    </div>
                    <div>
                      <label style="font-size: 10px; color: var(--text-muted); display: block; margin-bottom: 2px;">Button ID *</label>
                      <input type="text" class="form-input form-input-sm btn-id-input" placeholder="e.g. opt_track" value="${btnId}" required style="font-family: monospace;" />
                    </div>
                    <div>
                      <label style="font-size: 10px; color: var(--text-muted); display: block; margin-bottom: 2px;">Action Type</label>
                      <select class="form-select form-select-sm btn-action-select">
                        <option value="flow_step" ${btn.action === 'flow_step' ? 'selected' : ''}>Next Flow Block</option>
                        <option value="end" ${btn.action === 'end' ? 'selected' : ''}>End Conversation</option>
                        <option value="handoff" ${btn.action === 'handoff' ? 'selected' : ''}>Human Agent Handoff</option>
                        <option value="url" ${btn.action === 'url' ? 'selected' : ''}>Open Website URL</option>
                      </select>
                    </div>
                    <div>
                      <label style="font-size: 10px; color: var(--text-muted); display: block; margin-bottom: 2px;">Destination Block</label>
                      <select class="form-select form-select-sm btn-target-select">
                        <option value="">-- Disconnected --</option>
                        ${otherBlocks.map(ob => `<option value="${ob.block_id}" ${currentTarget === ob.block_id ? 'selected' : ''}>${ob.name || ob.block_id}</option>`).join('')}
                      </select>
                    </div>
                    <button type="button" class="btn btn-sm btn-danger" style="margin-top: 14px;" onclick="this.closest('.card').remove(); document.getElementById('add-btn-row-btn').disabled = false;">×</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }
    // 2. LIST MENU
    else if (type === 'list') {
      const rows = cfg.sections ? cfg.sections.flatMap(s => s.rows || []) : (cfg.options || []);
      typeSpecificFields = `
        <div class="form-group">
          <label class="form-label">Message Body / Description *</label>
          <textarea class="form-textarea" id="b-edit-text" style="min-height: 60px;" required>${cfg.text || ''}</textarea>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
          <div class="form-group">
            <label class="form-label">List Button Title *</label>
            <input type="text" class="form-input" id="b-edit-list-btn-text" value="${cfg.button_text || 'View Options'}" placeholder="e.g. Select Option" required />
          </div>
          <div class="form-group">
            <label class="form-label">Section Header Title</label>
            <input type="text" class="form-input" id="b-edit-list-sec-title" value="${cfg.section_title || (cfg.sections?.[0]?.title) || 'Main Menu'}" placeholder="e.g. Available Services" />
          </div>
        </div>

        <div style="margin-top: 12px; border-top: 1px solid var(--border-subtle); padding-top: 10px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <div>
              <label class="form-label" style="margin-bottom: 0; font-weight: 700;">List Menu Rows (Max 10)</label>
              <div style="font-size: 11px; color: var(--text-muted);">Options presented inside the WhatsApp native list selector.</div>
            </div>
            <button type="button" class="btn btn-sm btn-secondary" id="add-list-row-btn" ${rows.length >= 10 ? 'disabled' : ''}>+ Add Row</button>
          </div>
          <div id="list-rows-container" style="display: flex; flex-direction: column; gap: 6px;">
            ${rows.map((r, idx) => {
              const rId = r.id || `opt_${idx + 1}`;
              const currentConn = this.connections.find(c => c.source_block_id === blockId && c.source_output === rId);
              const currentTarget = currentConn ? currentConn.target_block_id : '';
              return `
                <div class="card" style="padding: 8px 10px; background: var(--bg-surface-subtle);" data-row-idx="${idx}">
                  <div style="display: grid; grid-template-columns: 1.8fr 2fr 1.2fr 1.8fr auto; gap: 6px; align-items: center;">
                    <div>
                      <label style="font-size: 10px; color: var(--text-muted); display: block; margin-bottom: 2px;">Row Title *</label>
                      <input type="text" class="form-input form-input-sm list-row-title" value="${r.title || r.text || ''}" placeholder="e.g. Fast Track Shipping" required />
                    </div>
                    <div>
                      <label style="font-size: 10px; color: var(--text-muted); display: block; margin-bottom: 2px;">Row Description</label>
                      <input type="text" class="form-input form-input-sm list-row-desc" value="${r.description || ''}" placeholder="e.g. 24-hour priority dispatch" />
                    </div>
                    <div>
                      <label style="font-size: 10px; color: var(--text-muted); display: block; margin-bottom: 2px;">Row ID *</label>
                      <input type="text" class="form-input form-input-sm list-row-id" value="${rId}" placeholder="e.g. opt_fast" required style="font-family: monospace;" />
                    </div>
                    <div>
                      <label style="font-size: 10px; color: var(--text-muted); display: block; margin-bottom: 2px;">Destination Block</label>
                      <select class="form-select form-select-sm list-row-target">
                        <option value="">-- Disconnected --</option>
                        ${otherBlocks.map(ob => `<option value="${ob.block_id}" ${currentTarget === ob.block_id ? 'selected' : ''}>${ob.name || ob.block_id}</option>`).join('')}
                      </select>
                    </div>
                    <button type="button" class="btn btn-sm btn-danger" style="margin-top: 14px;" onclick="this.closest('.card').remove(); document.getElementById('add-list-row-btn').disabled = false;">×</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }
    // 3. INPUT CAPTURE
    else if (type === 'input') {
      const currentConn = this.connections.find(c => c.source_block_id === blockId);
      const currentTarget = currentConn ? currentConn.target_block_id : '';
      typeSpecificFields = `
        <div class="form-group">
          <label class="form-label">Prompt Question Message *</label>
          <textarea class="form-textarea" id="b-edit-text" style="min-height: 60px;" required>${cfg.text || ''}</textarea>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
          <div class="form-group">
            <label class="form-label">Save Answer into Variable *</label>
            <input type="text" class="form-input" id="b-edit-var-name" value="${cfg.save_to_variable || 'user_input'}" placeholder="e.g. delivery_pincode" required style="font-family: monospace;" />
          </div>
          <div class="form-group">
            <label class="form-label">Expected Input Format</label>
            <select class="form-select" id="b-edit-input-type">
              <option value="text" ${cfg.input_type === 'text' ? 'selected' : ''}>Any Freeform Text</option>
              <option value="number" ${cfg.input_type === 'number' ? 'selected' : ''}>Numeric Digits / Amount</option>
              <option value="phone" ${cfg.input_type === 'phone' ? 'selected' : ''}>Phone Number</option>
              <option value="email" ${cfg.input_type === 'email' ? 'selected' : ''}>Email Address</option>
              <option value="date" ${cfg.input_type === 'date' ? 'selected' : ''}>Date (DD/MM/YYYY)</option>
              <option value="pincode" ${cfg.input_type === 'pincode' ? 'selected' : ''}>Postal Pincode</option>
            </select>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Invalid Input Retry Message</label>
          <input type="text" class="form-input" id="b-edit-retry-msg" value="${cfg.retry_message || 'Please enter a valid response format:'}" placeholder="Validation error message to customer" />
        </div>
        <div class="form-group">
          <label class="form-label">Next Destination Block (After Input Received)</label>
          <select class="form-select" id="b-edit-single-target">
            <option value="">-- Disconnected --</option>
            ${otherBlocks.map(ob => `<option value="${ob.block_id}" ${currentTarget === ob.block_id ? 'selected' : ''}>${ob.name || ob.block_id}</option>`).join('')}
          </select>
        </div>
      `;
    }
    // 4. POLL
    else if (type === 'poll') {
      const pollOpts = cfg.options || ['Option 1', 'Option 2'];
      const currentConn = this.connections.find(c => c.source_block_id === blockId);
      const currentTarget = currentConn ? currentConn.target_block_id : '';
      typeSpecificFields = `
        <div class="form-group">
          <label class="form-label">Poll Question *</label>
          <input type="text" class="form-input" id="b-edit-text" value="${cfg.text || cfg.name || ''}" placeholder="e.g. How satisfied are you with our service?" required />
        </div>
        <div class="form-group">
          <label class="form-label">Poll Options (2 to 12 choices)</label>
          <div id="poll-options-container" style="display: flex; flex-direction: column; gap: 6px;">
            ${pollOpts.map((opt, idx) => `
              <div style="display: flex; gap: 6px;">
                <input type="text" class="form-input form-input-sm poll-opt-input" value="${opt}" placeholder="Option ${idx + 1}" required />
                <button type="button" class="btn btn-sm btn-danger" onclick="if(document.querySelectorAll('.poll-opt-input').length > 2) this.parentElement.remove();">×</button>
              </div>
            `).join('')}
          </div>
          <button type="button" class="btn btn-sm btn-secondary" style="margin-top: 6px;" onclick="const c = document.getElementById('poll-options-container'); if(c.children.length < 12) { const d = document.createElement('div'); d.style.display='flex'; d.style.gap='6px'; d.innerHTML='<input type=\\'text\\' class=\\'form-input form-input-sm poll-opt-input\\' placeholder=\\'New Option\\' required /><button type=\\'button\\' class=\\'btn btn-sm btn-danger\\' onclick=\\'if(document.querySelectorAll(\\\".poll-opt-input\\\").length > 2) this.parentElement.remove();\\'>×</button>'; c.appendChild(d); }">+ Add Option</button>
        </div>
        <div class="form-group">
          <label class="form-label">Next Destination Block</label>
          <select class="form-select" id="b-edit-single-target">
            <option value="">-- Disconnected --</option>
            ${otherBlocks.map(ob => `<option value="${ob.block_id}" ${currentTarget === ob.block_id ? 'selected' : ''}>${ob.name || ob.block_id}</option>`).join('')}
          </select>
        </div>
      `;
    }
    // 5. CONDITION LOGIC
    else if (type === 'condition') {
      const trueConn = this.connections.find(c => c.source_block_id === blockId && c.source_output === 'true');
      const falseConn = this.connections.find(c => c.source_block_id === blockId && c.source_output === 'false');
      typeSpecificFields = `
        <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px;">
          <div class="form-group">
            <label class="form-label">Variable / Field Key *</label>
            <input type="text" class="form-input" id="b-edit-cond-field" value="${cfg.field || 'total_orders'}" placeholder="e.g. total_orders" required />
          </div>
          <div class="form-group">
            <label class="form-label">Operator</label>
            <select class="form-select" id="b-edit-cond-op">
              <option value="equals" ${cfg.operator === 'equals' ? 'selected' : ''}>Equals (==)</option>
              <option value="not_equals" ${cfg.operator === 'not_equals' ? 'selected' : ''}>Not Equals (!=)</option>
              <option value="contains" ${cfg.operator === 'contains' ? 'selected' : ''}>Contains text</option>
              <option value="gt" ${cfg.operator === 'gt' ? 'selected' : ''}>Greater Than (&gt;)</option>
              <option value="lt" ${cfg.operator === 'lt' ? 'selected' : ''}>Less Than (&lt;)</option>
              <option value="has_order" ${cfg.operator === 'has_order' ? 'selected' : ''}>Has Active Order</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Comparison Value</label>
            <input type="text" class="form-input" id="b-edit-cond-val" value="${cfg.value || '0'}" placeholder="e.g. 1" />
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px;">
          <div class="form-group" style="padding: 8px; border: 1px solid #10b981; border-radius: 6px; background: rgba(16,185,129,0.05);">
            <label class="form-label" style="color: #10b981; font-weight: 700;"><i class="fa fa-check"></i> IF TRUE Destination</label>
            <select class="form-select form-select-sm" id="b-edit-cond-true">
              <option value="">-- Disconnected --</option>
              ${otherBlocks.map(ob => `<option value="${ob.block_id}" ${trueConn?.target_block_id === ob.block_id ? 'selected' : ''}>${ob.name || ob.block_id}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="padding: 8px; border: 1px solid #ef4444; border-radius: 6px; background: rgba(239,68,68,0.05);">
            <label class="form-label" style="color: #ef4444; font-weight: 700;"><i class="fa fa-xmark"></i> IF FALSE Destination</label>
            <select class="form-select form-select-sm" id="b-edit-cond-false">
              <option value="">-- Disconnected --</option>
              ${otherBlocks.map(ob => `<option value="${ob.block_id}" ${falseConn?.target_block_id === ob.block_id ? 'selected' : ''}>${ob.name || ob.block_id}</option>`).join('')}
            </select>
          </div>
        </div>
      `;
    }
    // 6. API / WEBHOOK
    else if (type === 'api_webhook' || type === 'api') {
      const succConn = this.connections.find(c => c.source_block_id === blockId && c.source_output === 'success');
      const errConn = this.connections.find(c => c.source_block_id === blockId && c.source_output === 'error');
      typeSpecificFields = `
        <div style="display: grid; grid-template-columns: 1fr 3fr; gap: 8px;">
          <div class="form-group">
            <label class="form-label">HTTP Method</label>
            <select class="form-select" id="b-edit-api-method">
              <option value="GET" ${cfg.method === 'GET' ? 'selected' : ''}>GET</option>
              <option value="POST" ${cfg.method === 'POST' ? 'selected' : ''}>POST</option>
              <option value="PUT" ${cfg.method === 'PUT' ? 'selected' : ''}>PUT</option>
              <option value="DELETE" ${cfg.method === 'DELETE' ? 'selected' : ''}>DELETE</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Endpoint URL *</label>
            <input type="url" class="form-input" id="b-edit-api-url" value="${cfg.url || 'https://api.example.com/check'}" placeholder="https://api.yourdomain.com/v1/resource" required />
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px;">
          <div class="form-group" style="padding: 8px; border: 1px solid #10b981; border-radius: 6px; background: rgba(16,185,129,0.05);">
            <label class="form-label" style="color: #10b981; font-weight: 700;"><i class="fa fa-check"></i> On Success (200 OK)</label>
            <select class="form-select form-select-sm" id="b-edit-api-succ">
              <option value="">-- Disconnected --</option>
              ${otherBlocks.map(ob => `<option value="${ob.block_id}" ${succConn?.target_block_id === ob.block_id ? 'selected' : ''}>${ob.name || ob.block_id}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="padding: 8px; border: 1px solid #ef4444; border-radius: 6px; background: rgba(239,68,68,0.05);">
            <label class="form-label" style="color: #ef4444; font-weight: 700;"><i class="fa fa-triangle-exclamation"></i> On Failure / Timeout</label>
            <select class="form-select form-select-sm" id="b-edit-api-err">
              <option value="">-- Disconnected --</option>
              ${otherBlocks.map(ob => `<option value="${ob.block_id}" ${errConn?.target_block_id === ob.block_id ? 'selected' : ''}>${ob.name || ob.block_id}</option>`).join('')}
            </select>
          </div>
        </div>
      `;
    }
    // 7. AI INTENT ROUTER
    else if (type === 'ai_decision' || type === 'ai_agent') {
      const currentConn = this.connections.find(c => c.source_block_id === blockId);
      const currentTarget = currentConn ? currentConn.target_block_id : '';
      typeSpecificFields = `
        <div class="form-group">
          <label class="form-label">AI System Prompt / Agent Instructions *</label>
          <textarea class="form-textarea" id="b-edit-ai-prompt" style="min-height: 80px;" required>${cfg.system_prompt || 'Classify customer intent and answer questions naturally.'}</textarea>
        </div>
        <div class="form-group">
          <label style="display: flex; align-items: center; gap: 8px; font-size: 12.5px; font-weight: 600; cursor: pointer;">
            <input type="checkbox" id="b-edit-ai-kb" ${cfg.enable_kb !== false ? 'checked' : ''} />
            Ingest Client Knowledge Base Articles into AI Context
          </label>
        </div>
        <div class="form-group">
          <label class="form-label">Fallback Destination Block</label>
          <select class="form-select" id="b-edit-single-target">
            <option value="">-- Disconnected --</option>
            ${otherBlocks.map(ob => `<option value="${ob.block_id}" ${currentTarget === ob.block_id ? 'selected' : ''}>${ob.name || ob.block_id}</option>`).join('')}
          </select>
        </div>
      `;
    }
    // 8. MEDIA ATTACHMENT
    else if (type === 'media') {
      const currentConn = this.connections.find(c => c.source_block_id === blockId);
      const currentTarget = currentConn ? currentConn.target_block_id : '';
      typeSpecificFields = `
        <div style="display: grid; grid-template-columns: 1fr 2fr; gap: 8px;">
          <div class="form-group">
            <label class="form-label">Media Type</label>
            <select class="form-select" id="b-edit-media-type">
              <option value="image" ${cfg.media_type === 'image' ? 'selected' : ''}>Image (JPG/PNG)</option>
              <option value="document" ${cfg.media_type === 'document' ? 'selected' : ''}>PDF Document</option>
              <option value="video" ${cfg.media_type === 'video' ? 'selected' : ''}>Video (MP4)</option>
              <option value="audio" ${cfg.media_type === 'audio' ? 'selected' : ''}>Audio (MP3)</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Media File URL *</label>
            <input type="url" class="form-input" id="b-edit-media-url" value="${cfg.media_url || ''}" placeholder="https://domain.com/catalog.pdf" required />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Caption / Description</label>
          <textarea class="form-textarea" id="b-edit-text" style="min-height: 50px;">${cfg.text || ''}</textarea>
        </div>
        <div class="form-group">
          <label class="form-label">Next Destination Block</label>
          <select class="form-select" id="b-edit-single-target">
            <option value="">-- Disconnected --</option>
            ${otherBlocks.map(ob => `<option value="${ob.block_id}" ${currentTarget === ob.block_id ? 'selected' : ''}>${ob.name || ob.block_id}</option>`).join('')}
          </select>
        </div>
      `;
    }
    // 9. HUMAN HANDOFF
    else if (type === 'human_handoff') {
      typeSpecificFields = `
        <div class="form-group">
          <label class="form-label">Assignment Queue / Department *</label>
          <select class="form-select" id="b-edit-queue">
            <option value="Support Desk" ${cfg.queue === 'Support Desk' ? 'selected' : ''}>Support Desk (Tier 1 & 2)</option>
            <option value="Sales Team" ${cfg.queue === 'Sales Team' ? 'selected' : ''}>Sales & Commercial Team</option>
            <option value="Escalations" ${cfg.queue === 'Escalations' ? 'selected' : ''}>Management Escalations</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Handoff Message to Customer *</label>
          <textarea class="form-textarea" id="b-edit-text" style="min-height: 60px;" required>${cfg.text || 'You are now connected with our human support representative. An agent will respond shortly.'}</textarea>
        </div>
      `;
    }
    // 10. DEFAULT / TEXT MESSAGE / DELAY / END
    else {
      const currentConn = this.connections.find(c => c.source_block_id === blockId);
      const currentTarget = currentConn ? currentConn.target_block_id : '';
      typeSpecificFields = `
        <div class="form-group">
          <label class="form-label">${type === 'delay' ? 'Delay Duration (Seconds) *' : 'Message Body *'}</label>
          ${type === 'delay' ? `
            <input type="number" class="form-input" id="b-edit-delay-sec" value="${cfg.delay_seconds || 5}" min="1" max="300" required />
          ` : `
            <textarea class="form-textarea" id="b-edit-text" style="min-height: 70px;" required>${cfg.text || ''}</textarea>
            <div class="var-chips-container">
              <span class="var-chip" onclick="document.getElementById('b-edit-text').value += ' {{customer_name}}'">+ {{customer_name}}</span>
              <span class="var-chip" onclick="document.getElementById('b-edit-text').value += ' {{customer_phone}}'">+ {{customer_phone}}</span>
              <span class="var-chip" onclick="document.getElementById('b-edit-text').value += ' {{order_id}}'">+ {{order_id}}</span>
            </div>
          `}
        </div>
        ${type !== 'end' ? `
          <div class="form-group">
            <label class="form-label">Next Destination Block</label>
            <select class="form-select" id="b-edit-single-target">
              <option value="">-- Disconnected --</option>
              ${otherBlocks.map(ob => `<option value="${ob.block_id}" ${currentTarget === ob.block_id ? 'selected' : ''}>${ob.name || ob.block_id}</option>`).join('')}
            </select>
          </div>
        ` : ''}
      `;
    }

    const bodyHtml = `
      <form id="block-editor-form" style="display: flex; flex-direction: column; gap: 10px;">
        <div style="display: flex; justify-content: space-between; align-items: center; background: var(--bg-surface-subtle); padding: 8px 12px; border-radius: 6px; border: 1px solid var(--border-subtle);">
          <div>
            <span class="badge badge-primary">${type.toUpperCase().replace('_', ' ')}</span>
            <span style="font-family: monospace; font-size: 11px; color: var(--text-muted); margin-left: 6px;">ID: ${block.block_id}</span>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Block Display Name *</label>
          <input type="text" class="form-input" id="b-edit-name" value="${block.name}" required />
        </div>

        ${typeSpecificFields}
      </form>
    `;

    const footerHtml = `
      <button type="button" class="btn btn-danger" id="b-delete-btn"><i class="fa fa-trash"></i> Delete Block</button>
      <div style="display: flex; gap: 6px;">
        <button type="button" class="btn btn-secondary" onclick="window.Modal.close()">Cancel</button>
        <button type="button" class="btn btn-primary" id="b-save-changes-btn"><i class="fa fa-check"></i> Save Changes</button>
      </div>
    `;

    window.Modal.open({
      title: `Configure ${block.type.toUpperCase().replace('_', ' ')} Block`,
      bodyHtml,
      footerHtml,
      size: 'lg'
    });

    // Handle button addition in reply_buttons editor
    const addBtnRowBtn = document.getElementById('add-btn-row-btn');
    if (addBtnRowBtn) {
      addBtnRowBtn.addEventListener('click', () => {
        const c = document.getElementById('buttons-rows-container');
        const count = c.children.length + 1;
        if (count > 3) return;

        const row = document.createElement('div');
        row.className = 'card';
        row.style.padding = '8px 10px';
        row.style.background = 'var(--bg-surface-subtle)';
        row.innerHTML = `
          <div style="display: grid; grid-template-columns: 1.8fr 1.2fr 1.2fr 1.6fr auto; gap: 6px; align-items: center;">
            <div>
              <label style="font-size: 10px; color: var(--text-muted); display: block; margin-bottom: 2px;">Button Label *</label>
              <input type="text" class="form-input form-input-sm btn-text-input" placeholder="e.g. Option ${count}" value="Option ${count}" required />
            </div>
            <div>
              <label style="font-size: 10px; color: var(--text-muted); display: block; margin-bottom: 2px;">Button ID *</label>
              <input type="text" class="form-input form-input-sm btn-id-input" placeholder="e.g. opt_${count}" value="opt_${count}" required style="font-family: monospace;" />
            </div>
            <div>
              <label style="font-size: 10px; color: var(--text-muted); display: block; margin-bottom: 2px;">Action Type</label>
              <select class="form-select form-select-sm btn-action-select">
                <option value="flow_step">Next Flow Block</option>
                <option value="end">End Conversation</option>
                <option value="handoff">Human Agent Handoff</option>
                <option value="url">Open Website URL</option>
              </select>
            </div>
            <div>
              <label style="font-size: 10px; color: var(--text-muted); display: block; margin-bottom: 2px;">Destination Block</label>
              <select class="form-select form-select-sm btn-target-select">
                <option value="">-- Disconnected --</option>
                ${otherBlocks.map(ob => `<option value="${ob.block_id}">${ob.name || ob.block_id}</option>`).join('')}
              </select>
            </div>
            <button type="button" class="btn btn-sm btn-danger" style="margin-top: 14px;" onclick="this.closest('.card').remove(); document.getElementById('add-btn-row-btn').disabled = false;">×</button>
          </div>
        `;
        c.appendChild(row);
        if (c.children.length >= 3) addBtnRowBtn.disabled = true;
      });
    }

    // Handle list row addition in list editor
    const addListRowBtn = document.getElementById('add-list-row-btn');
    if (addListRowBtn) {
      addListRowBtn.addEventListener('click', () => {
        const c = document.getElementById('list-rows-container');
        const count = c.children.length + 1;
        if (count > 10) return;

        const row = document.createElement('div');
        row.className = 'card';
        row.style.padding = '8px 10px';
        row.style.background = 'var(--bg-surface-subtle)';
        row.innerHTML = `
          <div style="display: grid; grid-template-columns: 1.8fr 2fr 1.2fr 1.8fr auto; gap: 6px; align-items: center;">
            <div>
              <label style="font-size: 10px; color: var(--text-muted); display: block; margin-bottom: 2px;">Row Title *</label>
              <input type="text" class="form-input form-input-sm list-row-title" value="Item ${count}" placeholder="e.g. Option ${count}" required />
            </div>
            <div>
              <label style="font-size: 10px; color: var(--text-muted); display: block; margin-bottom: 2px;">Row Description</label>
              <input type="text" class="form-input form-input-sm list-row-desc" value="" placeholder="e.g. Details..." />
            </div>
            <div>
              <label style="font-size: 10px; color: var(--text-muted); display: block; margin-bottom: 2px;">Row ID *</label>
              <input type="text" class="form-input form-input-sm list-row-id" value="opt_${count}" placeholder="e.g. opt_${count}" required style="font-family: monospace;" />
            </div>
            <div>
              <label style="font-size: 10px; color: var(--text-muted); display: block; margin-bottom: 2px;">Destination Block</label>
              <select class="form-select form-select-sm list-row-target">
                <option value="">-- Disconnected --</option>
                ${otherBlocks.map(ob => `<option value="${ob.block_id}">${ob.name || ob.block_id}</option>`).join('')}
              </select>
            </div>
            <button type="button" class="btn btn-sm btn-danger" style="margin-top: 14px;" onclick="this.closest('.card').remove(); document.getElementById('add-list-row-btn').disabled = false;">×</button>
          </div>
        `;
        c.appendChild(row);
        if (c.children.length >= 10) addListRowBtn.disabled = true;
      });
    }

    document.getElementById('b-delete-btn')?.addEventListener('click', () => {
      this.deleteBlock(blockId);
      window.Modal.close();
    });

    document.getElementById('b-save-changes-btn')?.addEventListener('click', () => {
      block.name = document.getElementById('b-edit-name')?.value?.trim() || block.name;
      block.config = block.config || {};

      // 1. Reply Buttons save
      if (type === 'reply_buttons' || type === 'choice' || type === 'button') {
        block.config.text = document.getElementById('b-edit-text')?.value?.trim() || '';
        block.config.footer = document.getElementById('b-edit-footer')?.value?.trim() || '';

        const btnRows = document.querySelectorAll('#buttons-rows-container .card');
        this.connections = this.connections.filter(c => c.source_block_id !== blockId);

        block.config.buttons = Array.from(btnRows).map((r, idx) => {
          const bId = r.querySelector('.btn-id-input')?.value?.trim() || `btn_${idx + 1}`;
          const bText = r.querySelector('.btn-text-input')?.value?.trim() || `Option ${idx + 1}`;
          const bAction = r.querySelector('.btn-action-select')?.value || 'flow_step';
          const targetBlockId = r.querySelector('.btn-target-select')?.value || '';

          if (bAction === 'flow_step' && targetBlockId) {
            this.connections.push({
              source_block_id: blockId,
              source_output: bId,
              target_block_id: targetBlockId,
              target_input: 'main',
              label: bText
            });
          }

          return { id: bId, text: bText, action: bAction, target_block_id: targetBlockId || undefined };
        });
        block.config.options = block.config.buttons;
      }
      // 2. List save
      else if (type === 'list') {
        block.config.text = document.getElementById('b-edit-text')?.value?.trim() || '';
        block.config.button_text = document.getElementById('b-edit-list-btn-text')?.value?.trim() || 'View Options';
        block.config.section_title = document.getElementById('b-edit-list-sec-title')?.value?.trim() || 'Main Menu';

        const listRows = document.querySelectorAll('#list-rows-container .card');
        this.connections = this.connections.filter(c => c.source_block_id !== blockId);

        const rowsArr = Array.from(listRows).map((r, idx) => {
          const rId = r.querySelector('.list-row-id')?.value?.trim() || `opt_${idx + 1}`;
          const rTitle = r.querySelector('.list-row-title')?.value?.trim() || `Option ${idx + 1}`;
          const rDesc = r.querySelector('.list-row-desc')?.value?.trim() || '';
          const targetBlockId = r.querySelector('.list-row-target')?.value || '';

          if (targetBlockId) {
            this.connections.push({
              source_block_id: blockId,
              source_output: rId,
              target_block_id: targetBlockId,
              target_input: 'main',
              label: rTitle
            });
          }

          return { id: rId, title: rTitle, description: rDesc, target_block_id: targetBlockId || undefined };
        });

        block.config.sections = [{ title: block.config.section_title, rows: rowsArr }];
        block.config.options = rowsArr;
      }
      // 3. Input save
      else if (type === 'input') {
        block.config.text = document.getElementById('b-edit-text')?.value?.trim() || '';
        block.config.save_to_variable = document.getElementById('b-edit-var-name')?.value?.trim() || 'user_input';
        block.config.input_type = document.getElementById('b-edit-input-type')?.value || 'text';
        block.config.retry_message = document.getElementById('b-edit-retry-msg')?.value?.trim() || '';

        const target = document.getElementById('b-edit-single-target')?.value;
        this.connections = this.connections.filter(c => c.source_block_id !== blockId);
        if (target) {
          this.connections.push({ source_block_id: blockId, source_output: 'default', target_block_id: target, target_input: 'main', label: 'Input Received' });
        }
      }
      // 4. Poll save
      else if (type === 'poll') {
        block.config.text = document.getElementById('b-edit-text')?.value?.trim() || '';
        const optInputs = document.querySelectorAll('.poll-opt-input');
        block.config.options = Array.from(optInputs).map(i => i.value.trim()).filter(Boolean);

        const target = document.getElementById('b-edit-single-target')?.value;
        this.connections = this.connections.filter(c => c.source_block_id !== blockId);
        if (target) {
          this.connections.push({ source_block_id: blockId, source_output: 'default', target_block_id: target, target_input: 'main', label: 'Vote Received' });
        }
      }
      // 5. Condition save
      else if (type === 'condition') {
        block.config.field = document.getElementById('b-edit-cond-field')?.value?.trim() || 'total_orders';
        block.config.operator = document.getElementById('b-edit-cond-op')?.value || 'equals';
        block.config.value = document.getElementById('b-edit-cond-val')?.value?.trim() || '0';

        const trueTarget = document.getElementById('b-edit-cond-true')?.value;
        const falseTarget = document.getElementById('b-edit-cond-false')?.value;

        this.connections = this.connections.filter(c => c.source_block_id !== blockId);
        if (trueTarget) {
          this.connections.push({ source_block_id: blockId, source_output: 'true', target_block_id: trueTarget, target_input: 'main', label: 'TRUE' });
        }
        if (falseTarget) {
          this.connections.push({ source_block_id: blockId, source_output: 'false', target_block_id: falseTarget, target_input: 'main', label: 'FALSE' });
        }
      }
      // 6. API / Webhook save
      else if (type === 'api_webhook' || type === 'api') {
        block.config.method = document.getElementById('b-edit-api-method')?.value || 'GET';
        block.config.url = document.getElementById('b-edit-api-url')?.value?.trim() || '';

        const succTarget = document.getElementById('b-edit-api-succ')?.value;
        const errTarget = document.getElementById('b-edit-api-err')?.value;

        this.connections = this.connections.filter(c => c.source_block_id !== blockId);
        if (succTarget) {
          this.connections.push({ source_block_id: blockId, source_output: 'success', target_block_id: succTarget, target_input: 'main', label: '200 OK' });
        }
        if (errTarget) {
          this.connections.push({ source_block_id: blockId, source_output: 'error', target_block_id: errTarget, target_input: 'main', label: 'Error' });
        }
      }
      // 7. AI Decision save
      else if (type === 'ai_decision' || type === 'ai_agent') {
        block.config.system_prompt = document.getElementById('b-edit-ai-prompt')?.value?.trim() || '';
        block.config.enable_kb = document.getElementById('b-edit-ai-kb')?.checked ?? true;

        const target = document.getElementById('b-edit-single-target')?.value;
        this.connections = this.connections.filter(c => c.source_block_id !== blockId);
        if (target) {
          this.connections.push({ source_block_id: blockId, source_output: 'default', target_block_id: target, target_input: 'main', label: 'Intent Fallback' });
        }
      }
      // 8. Media save
      else if (type === 'media') {
        block.config.media_type = document.getElementById('b-edit-media-type')?.value || 'image';
        block.config.media_url = document.getElementById('b-edit-media-url')?.value?.trim() || '';
        block.config.text = document.getElementById('b-edit-text')?.value?.trim() || '';

        const target = document.getElementById('b-edit-single-target')?.value;
        this.connections = this.connections.filter(c => c.source_block_id !== blockId);
        if (target) {
          this.connections.push({ source_block_id: blockId, source_output: 'default', target_block_id: target, target_input: 'main', label: 'Next' });
        }
      }
      // 9. Human handoff save
      else if (type === 'human_handoff') {
        block.config.queue = document.getElementById('b-edit-queue')?.value || 'Support Desk';
        block.config.text = document.getElementById('b-edit-text')?.value?.trim() || '';
      }
      // 10. Default text / delay / end save
      else {
        if (type === 'delay') {
          block.config.delay_seconds = parseInt(document.getElementById('b-edit-delay-sec')?.value, 10) || 5;
        } else {
          block.config.text = document.getElementById('b-edit-text')?.value?.trim() || '';
        }

        const target = document.getElementById('b-edit-single-target')?.value;
        this.connections = this.connections.filter(c => c.source_block_id !== blockId);
        if (target) {
          this.connections.push({ source_block_id: blockId, source_output: 'default', target_block_id: target, target_input: 'main', label: 'Next' });
        }
      }

      window.Modal.close();
      this.renderBlocksAndConnections();
      window.Toast.success('Block Configured', `Saved configuration for ${block.name}`);
    });
  }

  async saveCanvas() {
    const btn = document.getElementById('save-flow-btn');
    if (btn) btn.classList.add('loading');

    try {
      await window.api.put(`/flows/${this.flowId}/versions/${this.versionId}`, {
        blocks: this.blocks,
        connections: this.connections,
        viewport: { x: this.panX, y: this.panY, zoom: this.zoom }
      });
      if (window.DraftManager) {
        window.DraftManager.clear(`flow_${this.flowId}_${this.versionId}`);
      }
      window.Toast.success('Flow Saved', 'Draft canvas saved to database');
    } catch (e) {
      window.Toast.error('Save Failed', e.message);
    } finally {
      if (btn) btn.classList.remove('loading');
    }
  }

  async validateFlow() {
    try {
      const res = await window.api.post(`/flows/${this.flowId}/versions/${this.versionId}/validate`, {});
      if (res.isValid) {
        window.Toast.success('Flow Valid', 'All nodes, button limits, and branch connections are valid');
      } else {
        const bodyHtml = `
          <div style="display: flex; flex-direction: column; gap: 8px;">
            ${res.errors.map(err => `
              <div style="padding: 8px 10px; background-color: rgba(239,68,68,0.1); border-left: 3px solid #ef4444; border-radius: 4px;">
                <div style="font-weight: 700; color: #ef4444; font-size: 12px;">Error: ${err.code}</div>
                <div style="font-size: 11.5px; color: var(--text-primary); margin-top: 1px;">${err.message}</div>
              </div>
            `).join('')}
          </div>
        `;
        window.Modal.open({
          title: 'Flow Validation Issues',
          bodyHtml,
          footerHtml: '<button type="button" class="btn btn-primary" onclick="window.Modal.close()">Fix Issues</button>',
          size: 'md'
        });
      }
    } catch (e) {
      window.Toast.error('Validation Failed', e.message);
    }
  }

  async publishFlow() {
    window.Modal.confirm({
      title: 'Publish Flow Version',
      message: 'Publishing will make this flow version the active live version for all assigned WhatsApp sessions. Continue?',
      confirmText: 'Publish Live',
      confirmStyle: 'success',
      onConfirm: async () => {
        try {
          await this.saveCanvas();
          await window.api.post(`/flows/${this.flowId}/versions/${this.versionId}/publish`, {});
          window.Toast.success('Flow Published', 'Version is now live and executing for WhatsApp sessions');
          await this.loadData();
          this.render();
        } catch (e) {
          window.Toast.error('Publish Error', e.message);
        }
      }
    });
  }

  openFlowPreview() {
    const startBlock = this.blocks.find(b => b.block_id === 'start') || this.blocks[0];
    if (!startBlock) {
      window.Toast.warning('No Start Block', 'Please add a block to test preview');
      return;
    }

    const cfg = startBlock.config || {};
    const buttons = cfg.buttons || cfg.options || [];

    const bodyHtml = `
      <div class="wa-sim-wrapper">
        <div class="wa-sim-topbar">
          <div class="wa-sim-avatar">NB</div>
          <div>
            <div style="font-weight: 700; font-size: 13px;">TWENO</div>
            <div style="font-size: 10px; opacity: 0.85;">Official Business Account • Online</div>
          </div>
        </div>

        <div class="wa-sim-chat-body" id="sim-chat-stream">
          <div class="wa-sim-bubble inbound">
            <div>${cfg.text || cfg.name || startBlock.name}</div>
            ${cfg.footer ? `<div style="font-size: 10px; color: #667781; margin-top: 4px;">${cfg.footer}</div>` : ''}
            ${buttons.length > 0 ? `
              <div class="wa-sim-buttons-stack">
                ${buttons.slice(0, 3).map(btn => {
                  const btnId = btn.id || btn.key || 'btn';
                  return `
                    <div class="wa-sim-interactive-btn" onclick="window.currentFlowCanvas.simClickOption('${startBlock.block_id}', '${btnId}', '${btn.text || btn.label}')">
                      ${btn.text || btn.label}
                    </div>
                  `;
                }).join('')}
              </div>
            ` : ''}
          </div>
        </div>

        <!-- Simulator Input Bar for Text/Number/Date input nodes -->
        <div style="display: flex; gap: 6px; padding: 8px 10px; background: #f0f2f5; border-top: 1px solid #d1d7db;">
          <input type="text" id="sim-user-input" class="form-input form-input-sm" placeholder="Type a message or answer..." style="background: #fff; border-radius: 18px; padding-left: 12px;" onkeydown="if(event.key==='Enter') window.currentFlowCanvas.simSendUserInput('${startBlock.block_id}')" />
          <button type="button" class="btn btn-sm btn-primary" style="border-radius: 50%; width: 32px; height: 32px; padding: 0; display: flex; align-items: center; justify-content: center;" onclick="window.currentFlowCanvas.simSendUserInput('${startBlock.block_id}')">
            <i class="fa fa-paper-plane" style="font-size: 12px;"></i>
          </button>
        </div>
      </div>
    `;

    window.Modal.open({
      title: 'Interactive WhatsApp Simulator',
      bodyHtml,
      footerHtml: '<button type="button" class="btn btn-secondary" onclick="window.Modal.close()">Close Preview</button>',
      size: 'sm'
    });
  }

  async simSendUserInput(fallbackBlockId) {
    const inputEl = document.getElementById('sim-user-input');
    if (!inputEl) return;
    const text = inputEl.value.trim();
    if (!text) return;
    inputEl.value = '';

    const currentBlockId = this._simCurrentBlockId || fallbackBlockId;
    await this.simClickOption(currentBlockId, 'input_answer', text);
  }

  async simClickOption(blockId, buttonId, buttonText) {
    const stream = document.getElementById('sim-chat-stream');
    if (!stream) return;

    // 1. Add customer response bubble
    const userBubble = document.createElement('div');
    userBubble.className = 'wa-sim-bubble outbound';
    userBubble.textContent = buttonText;
    stream.appendChild(userBubble);
    stream.scrollTop = stream.scrollHeight;

    // 2. Call simulate step API
    const block = this.blocks.find(b => b.block_id === blockId);
    try {
      const res = await window.api.post('/flows/simulate-step', {
        block: block,
        inputKey: buttonId,
        inputText: buttonText,
        variables: this._simVariables || {},
        customer: { name: 'Vimalesh Naro', phone: '919876543210' },
        connections: this.connections,
        allBlocks: this.blocks
      });

      if (res.variables) {
        this._simVariables = res.variables;
      }

      if (res.next_block_id) {
        this._simCurrentBlockId = res.next_block_id;
      }

      if (res.formatted_response) {
        setTimeout(() => {
          const botBubble = document.createElement('div');
          botBubble.className = 'wa-sim-bubble inbound';
          const r = res.formatted_response;

          let buttonsHtml = '';
          if (r.buttons && r.buttons.length > 0) {
            buttonsHtml = `
              <div class="wa-sim-buttons-stack">
                ${r.buttons.map(btn => `
                  <div class="wa-sim-interactive-btn" onclick="window.currentFlowCanvas.simClickOption('${r.block_id}', '${btn.id}', '${btn.text}')">
                    ${btn.text}
                  </div>
                `).join('')}
              </div>
            `;
          }

          botBubble.innerHTML = `
            <div>${r.text}</div>
            ${r.footer ? `<div style="font-size: 10px; color: #667781; margin-top: 4px;">${r.footer}</div>` : ''}
            ${buttonsHtml}
          `;
          stream.appendChild(botBubble);
          stream.scrollTop = stream.scrollHeight;
        }, 350);
      }
    } catch(e) {
      console.error('Sim error:', e);
    }
  }

  exportFlow() {
    if (window.router && typeof window.router.exportFlow === 'function') {
      window.router.exportFlow(this.flowId);
    }
  }
}

window.FlowCanvasController = FlowCanvasController;
