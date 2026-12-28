const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');

const dbDir = path.join(__dirname, '../../data');
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

const mediaDir = path.join(dbDir, 'media');
if (!fs.existsSync(mediaDir)) {
  fs.mkdirSync(mediaDir, { recursive: true });
}

const dbPath = path.join(dbDir, 'crm.sqlite');
const db = new DatabaseSync(dbPath);

// Enable WAL mode for high concurrency & foreign keys
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

// `node:sqlite` exposes synchronous statements but no better-sqlite3-style
// `transaction` helper. Keep the small familiar API used by routes while
// ensuring all synchronous writes are committed or rolled back together.
db.transaction = function transaction(work) {
  if (typeof work !== 'function') throw new TypeError('Transaction work must be a function');
  return (...args) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work(...args);
      db.exec('COMMIT');
      return result;
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch (rollbackError) {}
      throw error;
    }
  };
};

function initSchema() {
  db.exec(`
    /* 1. TENANT CLIENT ORGANIZATIONS */
    CREATE TABLE IF NOT EXISTS organizations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      legal_name TEXT,
      slug TEXT UNIQUE NOT NULL,
      business_email TEXT,
      phone TEXT,
      website TEXT,
      industry TEXT,
      country TEXT DEFAULT 'India',
      state TEXT,
      city TEXT,
      address TEXT,
      timezone TEXT DEFAULT 'Asia/Kolkata',
      currency TEXT DEFAULT 'INR',
      language TEXT DEFAULT 'en',
      plan TEXT DEFAULT 'Enterprise',
      status TEXT DEFAULT 'active',
      whatsapp_enabled INTEGER DEFAULT 1,
      email_enabled INTEGER DEFAULT 1,
      sms_enabled INTEGER DEFAULT 1,
      telegram_enabled INTEGER DEFAULT 0,
      discord_enabled INTEGER DEFAULT 0,
      ai_enabled INTEGER DEFAULT 1,
      developer_api_enabled INTEGER DEFAULT 1,
      media_library_enabled INTEGER DEFAULT 1,
      flow_builder_enabled INTEGER DEFAULT 1,
      automation_enabled INTEGER DEFAULT 1,
      powered_by_tweno INTEGER DEFAULT 0,
      max_customers INTEGER DEFAULT 50000,
      max_monthly_messages INTEGER DEFAULT 100000,
      max_monthly_emails INTEGER DEFAULT 50000,
      max_monthly_sms INTEGER DEFAULT 10000,
      max_media_storage_mb INTEGER DEFAULT 1024,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    /* 2. WHITE-LABEL BRANDING & "FACE" SETTINGS */
    CREATE TABLE IF NOT EXISTS branding_settings (
      organization_id TEXT PRIMARY KEY,
      app_name TEXT DEFAULT 'TWENO',
      site_title TEXT DEFAULT 'TWENO — Enterprise Operations',
      logo_url TEXT,
      logo_dark_url TEXT,
      compact_logo_url TEXT,
      favicon_url TEXT,
      whatsapp_display_name TEXT DEFAULT 'Customer Support',
      email_display_name TEXT DEFAULT 'Customer Care',
      email_from_name TEXT DEFAULT 'Enterprise CRM',
      email_from_address TEXT,
      email_reply_to TEXT,
      email_signature TEXT,
      email_footer TEXT,
      sms_sender_id TEXT DEFAULT 'TWENO',
      telegram_display_name TEXT DEFAULT 'Support Bot',
      discord_display_name TEXT DEFAULT 'Support Bot',
      show_platform_attribution INTEGER DEFAULT 0,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 3. DYNAMIC APPEARANCE & THEME SETTINGS */
    CREATE TABLE IF NOT EXISTS appearance_settings (
      organization_id TEXT PRIMARY KEY,
      theme TEXT DEFAULT 'dark',
      font_family TEXT DEFAULT 'Montserrat',
      primary_color TEXT DEFAULT '#2563eb',
      secondary_color TEXT DEFAULT '#3b82f6',
      density TEXT DEFAULT 'comfortable',
      border_radius TEXT DEFAULT 'standard',
      sidebar_style TEXT DEFAULT 'dark',
      content_width TEXT DEFAULT 'standard',
      updated_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 4. PER-TENANT CHANNEL / PROVIDER CONFIGURATIONS */
    CREATE TABLE IF NOT EXISTS channel_settings (
      organization_id TEXT NOT NULL,
      channel TEXT NOT NULL,
      provider TEXT NOT NULL,
      is_enabled INTEGER DEFAULT 1,
      sender_identity TEXT,
      config_json TEXT,
      status TEXT DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (organization_id, channel),
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 5. USERS AND STAFF */
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      role TEXT NOT NULL DEFAULT 'Admin',
      phone TEXT,
      avatar_url TEXT,
      status TEXT DEFAULT 'active',
      last_login_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 6. ISOLATED CUSTOMER DATABASE */
    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      name TEXT NOT NULL,
      first_name TEXT,
      last_name TEXT,
      phone TEXT NOT NULL,
      whatsapp_phone TEXT,
      telegram_chat_id TEXT,
      discord_user_id TEXT,
      discord_channel_id TEXT,
      email TEXT,
      company TEXT,
      address TEXT,
      city TEXT,
      state TEXT,
      country TEXT DEFAULT 'India',
      postal_code TEXT,
      date_of_birth TEXT,
      gender TEXT,
      status TEXT DEFAULT 'Customer',
      health_score TEXT DEFAULT 'Healthy',
      total_orders INTEGER DEFAULT 0,
      total_spend REAL DEFAULT 0,
      average_order_value REAL DEFAULT 0,
      first_purchase_at TEXT,
      last_purchase_at TEXT,
      preferred_channel TEXT DEFAULT 'whatsapp',
      preferred_language TEXT DEFAULT 'en',
      consent_marketing INTEGER DEFAULT 1,
      consent_whatsapp INTEGER DEFAULT 1,
      consent_email INTEGER DEFAULT 1,
      consent_sms INTEGER DEFAULT 0,
      external_id TEXT,
      source TEXT DEFAULT 'manual',
      custom_fields_json TEXT,
      notes_count INTEGER DEFAULT 0,
      owner_name TEXT,
      owner_user_id TEXT,
      is_archived INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 7. DYNAMIC CUSTOM FIELD DEFINITIONS */
    CREATE TABLE IF NOT EXISTS custom_field_definitions (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      field_key TEXT NOT NULL,
      field_label TEXT NOT NULL,
      field_type TEXT NOT NULL,
      options_json TEXT,
      is_required INTEGER DEFAULT 0,
      default_value TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 8. TAGS AND CUSTOMER TAGS */
    CREATE TABLE IF NOT EXISTS tags (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      name TEXT NOT NULL,
      color TEXT DEFAULT '#2563eb',
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS customer_tags (
      customer_id TEXT NOT NULL,
      tag_id TEXT NOT NULL,
      PRIMARY KEY (customer_id, tag_id),
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
      FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
    );

    /* 9. PRODUCTS & ORDERS */
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      name TEXT NOT NULL,
      sku TEXT UNIQUE NOT NULL,
      price REAL NOT NULL,
      stock INTEGER DEFAULT 100,
      category TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      order_number TEXT NOT NULL,
      total_amount REAL NOT NULL,
      currency TEXT DEFAULT 'INR',
      status TEXT DEFAULT 'Processing',
      payment_status TEXT DEFAULT 'Paid',
      shipping_status TEXT DEFAULT 'Shipped',
      tracking_number TEXT,
      items_count INTEGER DEFAULT 1,
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      sku TEXT,
      quantity INTEGER NOT NULL,
      unit_price REAL NOT NULL,
      total_price REAL NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    /* 10. CONVERSATIONS & MESSAGES */
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'whatsapp',
      subject TEXT,
      status TEXT DEFAULT 'open',
      priority TEXT DEFAULT 'normal',
      assigned_to_user_id TEXT,
      last_message_at TEXT NOT NULL,
      unread_count INTEGER DEFAULT 0,
      is_ai_enabled INTEGER DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'whatsapp',
      direction TEXT NOT NULL DEFAULT 'inbound',
      sender_name TEXT,
      sender_id TEXT NOT NULL,
      recipient_id TEXT NOT NULL,
      content TEXT NOT NULL,
      media_url TEXT,
      media_type TEXT,
      status TEXT DEFAULT 'pending',
      error_message TEXT,
      metadata TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );

    /* 11. CAMPAIGNS & RECIPIENT DISPATCH QUEUE */
    CREATE TABLE IF NOT EXISTS campaigns (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      name TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'whatsapp',
      status TEXT DEFAULT 'Draft',
      audience_filter TEXT,
      audience_count INTEGER DEFAULT 0,
      suppressed_count INTEGER DEFAULT 0,
      message_body TEXT NOT NULL,
      media_url TEXT,
      interactive_buttons TEXT,
      scheduled_at TEXT,
      sent_at TEXT,
      completed_at TEXT,
      sent_count INTEGER DEFAULT 0,
      delivered_count INTEGER DEFAULT 0,
      read_count INTEGER DEFAULT 0,
      failed_count INTEGER DEFAULT 0,
      revenue_generated REAL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS campaign_jobs (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      campaign_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      recipient_address TEXT NOT NULL,
      channel TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      message_id TEXT,
      error_message TEXT,
      dispatched_at TEXT,
      delivered_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE,
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 12. MESSAGE TEMPLATES */
    CREATE TABLE IF NOT EXISTS templates (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      name TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'whatsapp',
      category TEXT DEFAULT 'Marketing',
      subject TEXT,
      content TEXT NOT NULL,
      html_content TEXT,
      visual_design_json TEXT,
      description TEXT,
      thumbnail_url TEXT,
      variables TEXT,
      status TEXT DEFAULT 'Approved',
      version INTEGER DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 13. AUTOMATIONS & EXECUTION LOGS */
    CREATE TABLE IF NOT EXISTS automations (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      name TEXT NOT NULL,
      trigger_event TEXT NOT NULL,
      conditions TEXT,
      actions TEXT NOT NULL,
      status TEXT DEFAULT 'active',
      runs_count INTEGER DEFAULT 0,
      last_run_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS automation_runs (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      automation_id TEXT NOT NULL,
      trigger_event TEXT NOT NULL,
      entity_id TEXT,
      status TEXT NOT NULL,
      execution_log TEXT,
      started_at TEXT NOT NULL,
      completed_at TEXT,
      FOREIGN KEY (automation_id) REFERENCES automations(id) ON DELETE CASCADE,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 14. TASKS & NOTES */
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      customer_id TEXT,
      order_id TEXT,
      assigned_to_user_id TEXT,
      due_date TEXT,
      priority TEXT DEFAULT 'Medium',
      status TEXT DEFAULT 'Pending',
      completed_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      content TEXT NOT NULL,
      is_pinned INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
    );

    /* 15. CLIENT-SPECIFIC MEDIA LIBRARY & OBJECT STORAGE */
    CREATE TABLE IF NOT EXISTS media (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      storage_path TEXT NOT NULL,
      file_hash TEXT,
      category TEXT DEFAULT 'document',
      tags TEXT,
      uploaded_by_user_id TEXT,
      uploaded_by_name TEXT,
      usage_count INTEGER DEFAULT 0,
      last_used_at TEXT,
      is_ai_knowledge_source INTEGER DEFAULT 0,
      knowledge_base_id TEXT,
      processing_status TEXT DEFAULT 'ready',
      error_message TEXT,
      metadata_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 16. CSV / DATA IMPORT JOBS */
    CREATE TABLE IF NOT EXISTS customer_imports (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      file_name TEXT NOT NULL,
      total_rows INTEGER DEFAULT 0,
      valid_rows INTEGER DEFAULT 0,
      invalid_rows INTEGER DEFAULT 0,
      duplicates_count INTEGER DEFAULT 0,
      imported_count INTEGER DEFAULT 0,
      skipped_count INTEGER DEFAULT 0,
      failed_count INTEGER DEFAULT 0,
      duplicate_handling TEXT DEFAULT 'skip',
      column_mapping_json TEXT,
      errors_json TEXT,
      status TEXT DEFAULT 'completed',
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 17. DEVELOPER API KEYS & TELEMETRY */
    CREATE TABLE IF NOT EXISTS api_keys (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      name TEXT NOT NULL,
      key_prefix TEXT NOT NULL,
      key_secret TEXT NOT NULL,
      secret_hash TEXT,
      permissions TEXT NOT NULL,
      environment TEXT DEFAULT 'production',
      rate_limit_per_min INTEGER DEFAULT 60,
      inactivity_timeout_days INTEGER DEFAULT 90,
      last_used_at TEXT,
      expires_at TEXT,
      status TEXT DEFAULT 'active',
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS api_key_logs (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      api_key_id TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      method TEXT NOT NULL,
      status_code INTEGER NOT NULL,
      response_time_ms REAL DEFAULT 0,
      ip_address TEXT,
      user_agent TEXT,
      error_reason TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (api_key_id) REFERENCES api_keys(id) ON DELETE CASCADE,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 18. WEBHOOKS & DELIVERIES */
    CREATE TABLE IF NOT EXISTS webhooks (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      url TEXT NOT NULL,
      secret TEXT NOT NULL,
      events TEXT NOT NULL,
      status TEXT DEFAULT 'active',
      failure_count INTEGER DEFAULT 0,
      last_triggered_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS webhook_deliveries (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      webhook_id TEXT NOT NULL,
      event TEXT NOT NULL,
      payload TEXT,
      response_status INTEGER,
      response_body TEXT,
      latency_ms REAL,
      status TEXT NOT NULL,
      error_message TEXT,
      attempts INTEGER DEFAULT 1,
      created_at TEXT NOT NULL,
      FOREIGN KEY (webhook_id) REFERENCES webhooks(id) ON DELETE CASCADE,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 19. AUDIT LOGS & NOTIFICATIONS */
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      description TEXT NOT NULL,
      ip_address TEXT DEFAULT '127.0.0.1',
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      user_id TEXT,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT DEFAULT 'info',
      is_read INTEGER DEFAULT 0,
      action_url TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 20. TENANT-ISOLATED KNOWLEDGE BASE */
    CREATE TABLE IF NOT EXISTS knowledge_base (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT DEFAULT 'General',
      content TEXT NOT NULL,
      tags TEXT,
      status TEXT DEFAULT 'Published',
      version INTEGER DEFAULT 1,
      source_media_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 21. WHATSAPP CONVERSATION FLOWS STATE MACHINE SCHEMA */
    CREATE TABLE IF NOT EXISTS flows (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      status TEXT DEFAULT 'Draft',
      current_version_id TEXT,
      is_active INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS flow_versions (
      id TEXT PRIMARY KEY,
      flow_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      version_number INTEGER NOT NULL DEFAULT 1,
      status TEXT DEFAULT 'Draft',
      viewport_json TEXT,
      created_at TEXT NOT NULL,
      published_at TEXT,
      FOREIGN KEY (flow_id) REFERENCES flows(id) ON DELETE CASCADE,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS flow_blocks (
      id TEXT PRIMARY KEY,
      version_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      block_id TEXT NOT NULL,
      type TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      config_json TEXT NOT NULL,
      position_x REAL NOT NULL DEFAULT 0,
      position_y REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (version_id) REFERENCES flow_versions(id) ON DELETE CASCADE,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS flow_connections (
      id TEXT PRIMARY KEY,
      version_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      source_block_id TEXT NOT NULL,
      source_output TEXT NOT NULL,
      target_block_id TEXT NOT NULL,
      target_input TEXT DEFAULT 'main',
      label TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (version_id) REFERENCES flow_versions(id) ON DELETE CASCADE,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS flow_variables (
      id TEXT PRIMARY KEY,
      flow_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT DEFAULT 'string',
      default_value TEXT,
      description TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (flow_id) REFERENCES flows(id) ON DELETE CASCADE,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS flow_assignments (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      session_name TEXT NOT NULL,
      flow_id TEXT NOT NULL,
      version_id TEXT NOT NULL,
      assignment_type TEXT DEFAULT 'default',
      is_active INTEGER DEFAULT 1,
      created_at TEXT NOT NULL,
      FOREIGN KEY (flow_id) REFERENCES flows(id) ON DELETE CASCADE,
      FOREIGN KEY (version_id) REFERENCES flow_versions(id) ON DELETE CASCADE,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS flow_runs (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      flow_id TEXT NOT NULL,
      version_id TEXT NOT NULL,
      current_block_id TEXT NOT NULL,
      previous_block_id TEXT,
      variables_json TEXT,
      status TEXT DEFAULT 'active',
      human_takeover INTEGER DEFAULT 0,
      started_at TEXT NOT NULL,
      last_activity_at TEXT NOT NULL,
      completed_at TEXT,
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      FOREIGN KEY (flow_id) REFERENCES flows(id) ON DELETE CASCADE,
      FOREIGN KEY (version_id) REFERENCES flow_versions(id) ON DELETE CASCADE,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS flow_run_events (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      block_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      payload_json TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (run_id) REFERENCES flow_runs(id) ON DELETE CASCADE,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS flow_block_events (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      flow_id TEXT NOT NULL,
      version_id TEXT NOT NULL,
      block_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      choice_key TEXT,
      customer_id TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (flow_id) REFERENCES flows(id) ON DELETE CASCADE,
      FOREIGN KEY (version_id) REFERENCES flow_versions(id) ON DELETE CASCADE,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS flow_imports (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      file_name TEXT NOT NULL,
      file_type TEXT NOT NULL,
      raw_text TEXT NOT NULL,
      generated_flow_json TEXT NOT NULL,
      confidence_score TEXT DEFAULT 'High',
      status TEXT DEFAULT 'Draft',
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 22. RBAC & PERMISSIONS */
    CREATE TABLE IF NOT EXISTS permissions (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT
    );

    CREATE TABLE IF NOT EXISTS roles (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      is_system INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      role_id TEXT NOT NULL,
      permission_id TEXT NOT NULL,
      PRIMARY KEY (role_id, permission_id),
      FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
      FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
    );

    /* 23. PERSISTENT OTP & SYSTEM SETTINGS */
    CREATE TABLE IF NOT EXISTS otps (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      identifier TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'email',
      pin TEXT NOT NULL,
      purpose TEXT NOT NULL,
      attempts INTEGER DEFAULT 0,
      max_attempts INTEGER DEFAULT 5,
      expires_at TEXT NOT NULL,
      verified_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      organization_id TEXT PRIMARY KEY,
      timezone TEXT DEFAULT 'Asia/Kolkata',
      business_name TEXT DEFAULT 'TWENO Organization',
      business_contact TEXT,
      support_email TEXT,
      waha_url TEXT DEFAULT 'http://localhost:3000',
      sms_provider TEXT DEFAULT 'Fast2SMS',
      webhook_secret TEXT,
      ai_model TEXT DEFAULT 'meta/llama-3.1-8b-instruct',
      updated_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 24. AI CHAT SESSIONS & THREADS (DISCORD-STYLE INTELLIGENCE) */
    CREATE TABLE IF NOT EXISTS ai_chats (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      title TEXT NOT NULL,
      model TEXT DEFAULT 'llama-3.1-8b',
      is_pinned INTEGER DEFAULT 0,
      is_archived INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ai_chat_messages (
      id TEXT PRIMARY KEY,
      chat_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      attachments_json TEXT,
      sql_queries_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (chat_id) REFERENCES ai_chats(id) ON DELETE CASCADE,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 25. STORAGE STORES & MULTI-CLOUD BUCKETS (S3, R2, SUPABASE, LOCAL) */
    CREATE TABLE IF NOT EXISTS storage_stores (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      name TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'local',
      endpoint_url TEXT,
      bucket_name TEXT NOT NULL,
      region TEXT DEFAULT 'auto',
      access_key TEXT,
      secret_key TEXT,
      is_default INTEGER DEFAULT 0,
      quota_gb REAL DEFAULT 5.0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 26. INTERACTIVE FORMS & SURVEYS (META FLOWS & WAHA BOT) */
    CREATE TABLE IF NOT EXISTS forms (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      fields_json TEXT NOT NULL,
      success_message TEXT DEFAULT 'Thank you for your submission! Our team will contact you shortly.',
      redirect_url TEXT,
      is_active INTEGER DEFAULT 1,
      submissions_count INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS form_submissions (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      form_id TEXT NOT NULL,
      customer_id TEXT,
      phone TEXT,
      email TEXT,
      answers_json TEXT NOT NULL,
      source TEXT DEFAULT 'whatsapp',
      created_at TEXT NOT NULL,
      FOREIGN KEY (form_id) REFERENCES forms(id) ON DELETE CASCADE,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 27. EMAIL TEMPLATES STUDIO */
    CREATE TABLE IF NOT EXISTS email_templates (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      name TEXT NOT NULL,
      subject TEXT NOT NULL,
      category TEXT DEFAULT 'transactional',
      html_content TEXT NOT NULL,
      plain_content TEXT,
      variables_json TEXT,
      is_default INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 28. PAYMENT & UPI SETTINGS */
    CREATE TABLE IF NOT EXISTS payment_settings (
      organization_id TEXT PRIMARY KEY,
      upi_id TEXT DEFAULT '',
      merchant_name TEXT DEFAULT 'TWENO Merchant',
      currency TEXT DEFAULT 'INR',
      custom_qr_url TEXT,
      auto_send_wa INTEGER DEFAULT 1,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 28b. AUTHENTICATION 2FA OTPs & ACTIVE SESSIONS */
    CREATE TABLE IF NOT EXISTS auth_login_otps (
      email TEXT PRIMARY KEY,
      otp_code TEXT NOT NULL,
      otp_session_token TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      attempts INTEGER DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS auth_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      ip_address TEXT,
      user_agent TEXT,
      device_type TEXT,
      browser TEXT,
      os TEXT,
      location TEXT,
      is_whitelisted INTEGER DEFAULT 0,
      last_active_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 29. FLOW SCHEDULED SUSPENSION & DELAY QUEUE */
    CREATE TABLE IF NOT EXISTS flow_scheduled_jobs (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      flow_run_id TEXT NOT NULL,
      flow_id TEXT NOT NULL,
      version_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      target_block_id TEXT NOT NULL,
      variables_json TEXT DEFAULT '{}',
      execute_at TEXT NOT NULL,
      status TEXT DEFAULT 'pending',
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 30. DRIP SEQUENCES & MULTI-DAY LIFECYCLE AUTOMATION */
    CREATE TABLE IF NOT EXISTS sequences (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      trigger_type TEXT DEFAULT 'tag_added',
      trigger_config_json TEXT DEFAULT '{}',
      stop_on_reply INTEGER DEFAULT 1,
      stop_on_goal_tag TEXT,
      status TEXT DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sequence_steps (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      sequence_id TEXT NOT NULL,
      step_number INTEGER NOT NULL,
      delay_minutes INTEGER NOT NULL DEFAULT 0,
      channel TEXT DEFAULT 'whatsapp',
      message_type TEXT DEFAULT 'text',
      content TEXT NOT NULL,
      template_id TEXT,
      media_url TEXT,
      interactive_buttons_json TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (sequence_id) REFERENCES sequences(id) ON DELETE CASCADE,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sequence_enrollments (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      sequence_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      phone TEXT,
      current_step INTEGER DEFAULT 1,
      next_run_at TEXT NOT NULL,
      status TEXT DEFAULT 'active',
      last_executed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (sequence_id) REFERENCES sequences(id) ON DELETE CASCADE,
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 31. SMART TEAM INBOX & ROUTING DEPARTMENTS */
    CREATE TABLE IF NOT EXISTS teams (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS team_members (
      team_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      PRIMARY KEY (team_id, user_id),
      FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 32. CANNED RESPONSES & QUICK REPLIES SNIPPETS */
    CREATE TABLE IF NOT EXISTS quick_replies (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      shortcut TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      media_url TEXT,
      category TEXT DEFAULT 'General',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    /* 33. DOCUMENT RAG KNOWLEDGE BASE (KNOWBOT) */
    CREATE TABLE IF NOT EXISTS knowbot_documents (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      filename TEXT NOT NULL,
      file_type TEXT NOT NULL,
      char_count INTEGER NOT NULL,
      chunks_count INTEGER NOT NULL,
      status TEXT DEFAULT 'indexed',
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS knowbot_chunks (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      document_id TEXT NOT NULL,
      chunk_index INTEGER NOT NULL,
      content TEXT NOT NULL,
      keywords TEXT,
      embedding_json TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (document_id) REFERENCES knowbot_documents(id) ON DELETE CASCADE,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );
  `);

  // Safe Column Migrations for Existing Databases
  try {
    const orgCols = db.prepare("PRAGMA table_info(organizations)").all().map(c => c.name);
    const orgColDefs = {
      legal_name: 'TEXT',
      logo_url: 'TEXT',
      business_email: 'TEXT',
      phone: 'TEXT',
      website: 'TEXT',
      industry: 'TEXT',
      country: "TEXT DEFAULT 'India'",
      state: 'TEXT',
      city: 'TEXT',
      address: 'TEXT',
      timezone: "TEXT DEFAULT 'Asia/Kolkata'",
      currency: "TEXT DEFAULT 'INR'",
      language: "TEXT DEFAULT 'en'",
      whatsapp_enabled: 'INTEGER DEFAULT 1',
      email_enabled: 'INTEGER DEFAULT 1',
      sms_enabled: 'INTEGER DEFAULT 0',
      telegram_enabled: 'INTEGER DEFAULT 0',
      discord_enabled: 'INTEGER DEFAULT 0',
      ai_enabled: 'INTEGER DEFAULT 1',
      developer_api_enabled: 'INTEGER DEFAULT 1',
      media_library_enabled: 'INTEGER DEFAULT 1',
      flow_builder_enabled: 'INTEGER DEFAULT 1',
      automation_enabled: 'INTEGER DEFAULT 1',
      powered_by_tweno: 'INTEGER DEFAULT 0',
      max_customers: 'INTEGER DEFAULT 50000',
      max_monthly_messages: 'INTEGER DEFAULT 100000',
      max_monthly_emails: 'INTEGER DEFAULT 50000',
      max_monthly_sms: 'INTEGER DEFAULT 10000',
      max_media_storage_mb: 'INTEGER DEFAULT 1024'
    };
    for (const [col, type] of Object.entries(orgColDefs)) {
      if (!orgCols.includes(col)) {
        db.exec(`ALTER TABLE organizations ADD COLUMN ${col} ${type};`);
      }
    }

    const custCols = db.prepare("PRAGMA table_info(customers)").all().map(c => c.name);
    const custColDefs = {
      first_name: 'TEXT',
      last_name: 'TEXT',
      whatsapp_phone: 'TEXT',
      telegram_chat_id: 'TEXT',
      discord_user_id: 'TEXT',
      discord_channel_id: 'TEXT',
      company: 'TEXT',
      address: 'TEXT',
      city: 'TEXT',
      state: 'TEXT',
      country: "TEXT DEFAULT 'India'",
      postal_code: 'TEXT',
      date_of_birth: 'TEXT',
      gender: 'TEXT',
      health_score: "TEXT DEFAULT 'Healthy'",
      total_orders: 'INTEGER DEFAULT 0',
      total_spend: 'REAL DEFAULT 0',
      average_order_value: 'REAL DEFAULT 0',
      first_purchase_at: 'TEXT',
      last_purchase_at: 'TEXT',
      preferred_channel: "TEXT DEFAULT 'whatsapp'",
      preferred_language: "TEXT DEFAULT 'en'",
      consent_marketing: 'INTEGER DEFAULT 1',
      consent_whatsapp: 'INTEGER DEFAULT 1',
      consent_email: 'INTEGER DEFAULT 1',
      consent_sms: 'INTEGER DEFAULT 0',
      external_id: 'TEXT',
      source: "TEXT DEFAULT 'manual'",
      custom_fields_json: 'TEXT',
      notes_count: 'INTEGER DEFAULT 0',
      owner_name: 'TEXT',
      owner_user_id: 'TEXT',
      is_archived: 'INTEGER DEFAULT 0'
    };
    for (const [col, type] of Object.entries(custColDefs)) {
      if (!custCols.includes(col)) {
        db.exec(`ALTER TABLE customers ADD COLUMN ${col} ${type};`);
      }
    }

    const userCols = db.prepare("PRAGMA table_info(users)").all().map(c => c.name);
    const userColDefs = {
      phone: 'TEXT',
      avatar_url: 'TEXT',
      status: "TEXT DEFAULT 'active'",
      last_login_at: 'TEXT',
      permissions_json: "TEXT DEFAULT '{}'",
      password_hash: 'TEXT',
      failed_login_count: 'INTEGER DEFAULT 0',
      first_name: 'TEXT',
      last_name: 'TEXT',
      dob: 'TEXT',
      country: 'TEXT',
      city: 'TEXT',
      postal_code: 'TEXT',
      street_address: 'TEXT',
      state_region: 'TEXT',
      timezone: 'TEXT',
      tax_id: 'TEXT',
      two_factor_enabled: "TEXT DEFAULT '0'",
      two_factor_secret: 'TEXT',
      notification_prefs: 'TEXT',
      lock_pin_hash: 'TEXT'
    };
    for (const [col, type] of Object.entries(userColDefs)) {
      if (!userCols.includes(col)) {
        db.exec(`ALTER TABLE users ADD COLUMN ${col} ${type};`);
      }
    }

    const campCols = db.prepare("PRAGMA table_info(campaigns)").all().map(c => c.name);
    if (!campCols.includes('suppressed_count')) {
      db.exec('ALTER TABLE campaigns ADD COLUMN suppressed_count INTEGER DEFAULT 0;');
    }
    if (!campCols.includes('interactive_buttons')) {
      db.exec('ALTER TABLE campaigns ADD COLUMN interactive_buttons TEXT;');
    }
    if (!campCols.includes('frequency')) {
      db.exec("ALTER TABLE campaigns ADD COLUMN frequency TEXT DEFAULT 'once';");
    }
    if (!campCols.includes('target_client_id')) {
      db.exec('ALTER TABLE campaigns ADD COLUMN target_client_id TEXT;');
    }
    if (!campCols.includes('throttle_rate')) {
      db.exec('ALTER TABLE campaigns ADD COLUMN throttle_rate INTEGER DEFAULT 20;');
    }
    if (!campCols.includes('selected_customer_ids_json')) {
      db.exec('ALTER TABLE campaigns ADD COLUMN selected_customer_ids_json TEXT;');
    }
    if (!campCols.includes('subject')) {
      db.exec('ALTER TABLE campaigns ADD COLUMN subject TEXT;');
    }
    if (!campCols.includes('html_content')) {
      db.exec('ALTER TABLE campaigns ADD COLUMN html_content TEXT;');
    }
    if (!campCols.includes('visual_design_json')) {
      db.exec('ALTER TABLE campaigns ADD COLUMN visual_design_json TEXT;');
    }
    if (!campCols.includes('from_name')) {
      db.exec('ALTER TABLE campaigns ADD COLUMN from_name TEXT;');
    }
    if (!campCols.includes('from_email')) {
      db.exec('ALTER TABLE campaigns ADD COLUMN from_email TEXT;');
    }
    if (!campCols.includes('reply_to')) {
      db.exec('ALTER TABLE campaigns ADD COLUMN reply_to TEXT;');
    }
    if (!campCols.includes('preview_text')) {
      db.exec('ALTER TABLE campaigns ADD COLUMN preview_text TEXT;');
    }
    if (!campCols.includes('provider')) {
      db.exec('ALTER TABLE campaigns ADD COLUMN provider TEXT;');
    }
    if (!campCols.includes('template_id')) {
      db.exec('ALTER TABLE campaigns ADD COLUMN template_id TEXT;');
    }
    if (!campCols.includes('template_language')) {
      db.exec('ALTER TABLE campaigns ADD COLUMN template_language TEXT;');
    }

    const tmplCols = db.prepare("PRAGMA table_info(templates)").all().map(c => c.name);
    if (!tmplCols.includes('html_content')) {
      db.exec('ALTER TABLE templates ADD COLUMN html_content TEXT;');
    }
    if (!tmplCols.includes('visual_design_json')) {
      db.exec('ALTER TABLE templates ADD COLUMN visual_design_json TEXT;');
    }
    if (!tmplCols.includes('description')) {
      db.exec('ALTER TABLE templates ADD COLUMN description TEXT;');
    }
    if (!tmplCols.includes('thumbnail_url')) {
      db.exec('ALTER TABLE templates ADD COLUMN thumbnail_url TEXT;');
    }

    const kbCols = db.prepare("PRAGMA table_info(knowledge_base)").all().map(c => c.name);
    if (!kbCols.includes('source_media_id')) {
      db.exec('ALTER TABLE knowledge_base ADD COLUMN source_media_id TEXT;');
    }

    const convCols = db.prepare("PRAGMA table_info(conversations)").all().map(c => c.name);
    if (!convCols.includes('is_pinned')) {
      db.exec('ALTER TABLE conversations ADD COLUMN is_pinned INTEGER DEFAULT 0;');
    }
    if (!convCols.includes('ticket_id')) {
      db.exec('ALTER TABLE conversations ADD COLUMN ticket_id TEXT;');
    }
    if (!convCols.includes('session_status')) {
      db.exec("ALTER TABLE conversations ADD COLUMN session_status TEXT DEFAULT 'open';");
    }
    if (!convCols.includes('session_started_at')) {
      db.exec('ALTER TABLE conversations ADD COLUMN session_started_at TEXT;');
    }
    if (!convCols.includes('session_timeout_at')) {
      db.exec('ALTER TABLE conversations ADD COLUMN session_timeout_at TEXT;');
    }
    if (!convCols.includes('warned_at')) {
      db.exec('ALTER TABLE conversations ADD COLUMN warned_at TEXT;');
    }
    if (!convCols.includes('needs_human')) {
      db.exec('ALTER TABLE conversations ADD COLUMN needs_human INTEGER DEFAULT 0;');
    }
    if (!convCols.includes('human_requested_at')) {
      db.exec('ALTER TABLE conversations ADD COLUMN human_requested_at TEXT;');
    }
    if (!convCols.includes('raw_chat_id')) {
      db.exec('ALTER TABLE conversations ADD COLUMN raw_chat_id TEXT;');
    }
    if (!convCols.includes('assigned_team_id')) {
      db.exec('ALTER TABLE conversations ADD COLUMN assigned_team_id TEXT;');
    }
    if (!convCols.includes('last_assigned_user_id')) {
      db.exec('ALTER TABLE conversations ADD COLUMN last_assigned_user_id TEXT;');
    }
    if (!convCols.includes('routing_status')) {
      db.exec("ALTER TABLE conversations ADD COLUMN routing_status TEXT DEFAULT 'unassigned';");
    }

    const flowCols = db.prepare("PRAGMA table_info(flows)").all().map(c => c.name);
    if (!flowCols.includes('is_default_inbound')) {
      db.exec('ALTER TABLE flows ADD COLUMN is_default_inbound INTEGER DEFAULT 0;');
    }

    const sysSettingsCols = db.prepare("PRAGMA table_info(system_settings)").all().map(c => c.name);
    if (!sysSettingsCols.includes('notification_phones_json')) {
      db.exec("ALTER TABLE system_settings ADD COLUMN notification_phones_json TEXT DEFAULT '[]';");
    }
    if (!sysSettingsCols.includes('session_timeout_minutes')) {
      db.exec('ALTER TABLE system_settings ADD COLUMN session_timeout_minutes INTEGER DEFAULT 5;');
    }
    if (!sysSettingsCols.includes('session_warning_minutes')) {
      db.exec('ALTER TABLE system_settings ADD COLUMN session_warning_minutes INTEGER DEFAULT 1;');
    }
    if (!sysSettingsCols.includes('scheduled_restart_enabled')) {
      db.exec('ALTER TABLE system_settings ADD COLUMN scheduled_restart_enabled INTEGER DEFAULT 0;');
    }
    if (!sysSettingsCols.includes('scheduled_restart_time')) {
      db.exec("ALTER TABLE system_settings ADD COLUMN scheduled_restart_time TEXT DEFAULT '03:00';");
    }
    if (!sysSettingsCols.includes('scheduled_restart_frequency')) {
      db.exec("ALTER TABLE system_settings ADD COLUMN scheduled_restart_frequency TEXT DEFAULT 'daily';");
    }
    if (!sysSettingsCols.includes('last_restart_at')) {
      db.exec('ALTER TABLE system_settings ADD COLUMN last_restart_at TEXT;');
    }
    if (!sysSettingsCols.includes('forms_seeded')) {
      db.exec('ALTER TABLE system_settings ADD COLUMN forms_seeded INTEGER DEFAULT 0;');
    }
    if (!sysSettingsCols.includes('jwt_secret')) {
      db.exec('ALTER TABLE system_settings ADD COLUMN jwt_secret TEXT;');
    }

    const medCols = db.prepare("PRAGMA table_info(media)").all().map(c => c.name);
    if (!medCols.includes('is_ai_knowledge_source')) {
      db.exec('ALTER TABLE media ADD COLUMN is_ai_knowledge_source INTEGER DEFAULT 0;');
    }
    if (!medCols.includes('knowledge_base_id')) {
      db.exec('ALTER TABLE media ADD COLUMN knowledge_base_id TEXT;');
    }

    const keyCols = db.prepare("PRAGMA table_info(api_keys)").all().map(c => c.name);
    if (!keyCols.includes('secret_hash')) {
      db.exec('ALTER TABLE api_keys ADD COLUMN secret_hash TEXT;');
    }
    if (!keyCols.includes('environment')) {
      db.exec("ALTER TABLE api_keys ADD COLUMN environment TEXT DEFAULT 'production';");
    }
    if (!keyCols.includes('inactivity_timeout_days')) {
      db.exec('ALTER TABLE api_keys ADD COLUMN inactivity_timeout_days INTEGER DEFAULT 90;');
    }
    const whCols = db.prepare("PRAGMA table_info(webhooks)").all().map(c => c.name);
    if (!whCols.includes('updated_at')) {
      db.exec('ALTER TABLE webhooks ADD COLUMN updated_at TEXT;');
    }

    const brandCols = db.prepare("PRAGMA table_info(branding_settings)").all().map(c => c.name);
    if (!brandCols.includes('telegram_display_name')) {
      db.exec("ALTER TABLE branding_settings ADD COLUMN telegram_display_name TEXT DEFAULT 'Support Bot';");
    }
    if (!brandCols.includes('discord_display_name')) {
      db.exec("ALTER TABLE branding_settings ADD COLUMN discord_display_name TEXT DEFAULT 'Support Bot';");
    }
  } catch (err) {
    console.error('Column migration error:', err.message);
  }

  // Performance Indexes (BUG-20)
  try {
    db.exec("CREATE INDEX IF NOT EXISTS idx_flow_runs_lookup ON flow_runs (customer_id, flow_id, status);");
    db.exec("CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages (conversation_id, created_at);");
    db.exec("CREATE INDEX IF NOT EXISTS idx_campaign_jobs_campaign ON campaign_jobs (campaign_id, status);");
    db.exec("CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers (phone);");
    db.exec("CREATE INDEX IF NOT EXISTS idx_customers_org ON customers (organization_id, is_archived);");
    db.exec("CREATE INDEX IF NOT EXISTS idx_customers_tg ON customers (organization_id, telegram_chat_id);");
    db.exec("CREATE INDEX IF NOT EXISTS idx_customers_dc ON customers (organization_id, discord_user_id);");

    // Dynamic Media Table Columns Migration
    const mediaCols = db.prepare("PRAGMA table_info(media)").all().map(c => c.name);
    if (!mediaCols.includes('filename')) db.exec("ALTER TABLE media ADD COLUMN filename TEXT;");
    if (!mediaCols.includes('file_type')) db.exec("ALTER TABLE media ADD COLUMN file_type TEXT DEFAULT 'document';");
    if (!mediaCols.includes('file_size_bytes')) db.exec("ALTER TABLE media ADD COLUMN file_size_bytes INTEGER DEFAULT 0;");
    if (!mediaCols.includes('folder')) db.exec("ALTER TABLE media ADD COLUMN folder TEXT DEFAULT 'General';");
    if (!mediaCols.includes('is_public')) db.exec("ALTER TABLE media ADD COLUMN is_public INTEGER DEFAULT 0;");
    if (!mediaCols.includes('extension')) db.exec("ALTER TABLE media ADD COLUMN extension TEXT;");
    if (!mediaCols.includes('storage_provider')) db.exec("ALTER TABLE media ADD COLUMN storage_provider TEXT DEFAULT 'local';");
    if (!mediaCols.includes('tags_json')) db.exec("ALTER TABLE media ADD COLUMN tags_json TEXT;");
    if (!mediaCols.includes('is_archived')) db.exec("ALTER TABLE media ADD COLUMN is_archived INTEGER DEFAULT 0;");
    // Dynamic Users Table Columns Migration
    const userCols = db.prepare("PRAGMA table_info(users)").all().map(c => c.name);
    if (!userCols.includes('lock_pin_hash')) {
      db.exec("ALTER TABLE users ADD COLUMN lock_pin_hash TEXT;");
    }
  } catch (idxErr) {
    console.error('Index creation / migration error:', idxErr.message);
  }

  // Seed default system permissions if not present
  const permCount = db.prepare('SELECT COUNT(*) as c FROM permissions').get();
  if (permCount.c === 0) {
    const defaultPerms = [
      ['customers.view', 'Customers', 'View customer profiles and lists'],
      ['customers.create', 'Customers', 'Create new customer profiles'],
      ['customers.edit', 'Customers', 'Edit customer details'],
      ['customers.archive', 'Customers', 'Archive and restore customers'],
      ['customers.delete', 'Customers', 'Permanently delete customers'],
      ['customers.export', 'Customers', 'Export customer data to CSV'],
      ['customers.import', 'Customers', 'Import customer records via CSV'],
      ['orders.view', 'Orders', 'View customer orders and revenue'],
      ['orders.create', 'Orders', 'Create new customer orders'],
      ['orders.edit', 'Orders', 'Edit order amounts and notes'],
      ['orders.update_status', 'Orders', 'Update order and shipping status'],
      ['orders.delete', 'Orders', 'Delete order records'],
      ['orders.export', 'Orders', 'Export order data to CSV'],
      ['campaigns.view', 'Campaigns', 'View broadcast campaigns'],
      ['campaigns.create', 'Campaigns', 'Create marketing campaigns'],
      ['campaigns.edit', 'Campaigns', 'Edit draft campaigns'],
      ['campaigns.send', 'Campaigns', 'Launch immediate campaigns'],
      ['campaigns.schedule', 'Campaigns', 'Schedule campaigns for future delivery'],
      ['campaigns.pause', 'Campaigns', 'Pause and resume active campaigns'],
      ['campaigns.delete', 'Campaigns', 'Delete campaigns'],
      ['media.view', 'Media', 'View organization media library'],
      ['media.upload', 'Media', 'Upload media assets and documents'],
      ['media.delete', 'Media', 'Delete media files'],
      ['flows.view', 'Flows', 'View WhatsApp conversation flows'],
      ['flows.create', 'Flows', 'Create new conversation flows'],
      ['flows.edit', 'Flows', 'Edit flow nodes and connections in canvas'],
      ['flows.publish', 'Flows', 'Publish flow versions to live session'],
      ['flows.delete', 'Flows', 'Delete conversation flows'],
      ['api_keys.view', 'Developer', 'View API keys'],
      ['api_keys.create', 'Developer', 'Generate new API keys'],
      ['api_keys.revoke', 'Developer', 'Revoke API keys'],
      ['organizations.manage', 'Administration', 'Manage tenant organizations'],
      ['users.manage', 'Administration', 'Manage users and assign roles'],
      ['roles.manage', 'Administration', 'Manage roles and permissions'],
      ['branding.manage', 'Administration', 'Configure white-label branding and face'],
      ['appearance.manage', 'Administration', 'Customize appearance and themes'],
      ['audit_logs.view', 'Administration', 'Inspect immutable audit logs'],
      ['settings.manage', 'Administration', 'Configure platform and provider settings']
    ];

    const insertPerm = db.prepare('INSERT INTO permissions (id, category, description, name) VALUES (?, ?, ?, ?)');
    for (const [id, category, desc] of defaultPerms) {
      insertPerm.run(id, category, desc, id);
    }
  }

  // Ensure default primary organization exists
  const orgCount = db.prepare('SELECT COUNT(*) as c FROM organizations').get();
  const now = new Date().toISOString();
  if (orgCount.c === 0) {
    db.prepare(`
      INSERT INTO organizations (
        id, name, legal_name, slug, business_email, phone, website, industry,
        country, state, city, address, timezone, currency, language,
        plan, status, whatsapp_enabled, email_enabled, sms_enabled, ai_enabled,
        developer_api_enabled, media_library_enabled, flow_builder_enabled, automation_enabled,
        created_at, updated_at
      ) VALUES (
        'org-primary', 'Primary Business', 'Primary Business Pvt Ltd', 'primary-business', 'admin@example.com', '+1-000-000-0000', 'https://example.com', 'Technology',
        'India', 'State', 'City', 'Corporate Office', 'Asia/Kolkata', 'INR', 'en',
        'Enterprise', 'active', 1, 1, 1, 1, 1, 1, 1, 1,
        ?, ?
      )
    `).run(now, now);
  }

  // Ensure branding & appearance & system_settings records exist for all organizations
  const allOrgs = db.prepare('SELECT id, name FROM organizations').all();
  for (const org of allOrgs) {
    db.prepare(`
      INSERT OR IGNORE INTO branding_settings (
        organization_id, app_name, site_title, whatsapp_display_name, email_display_name, email_from_name, sms_sender_id, show_platform_attribution, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'TWENO', 0, ?)
    `).run(org.id, org.name, `${org.name} — Customer Platform`, `${org.name} Support`, `${org.name} Care`, org.name, now);

    db.prepare(`
      INSERT OR IGNORE INTO appearance_settings (
        organization_id, theme, font_family, primary_color, secondary_color, density, border_radius, sidebar_style, content_width, updated_at
      ) VALUES (?, 'dark', 'Montserrat', '#2563eb', '#3b82f6', 'comfortable', 'standard', 'dark', 'standard', ?)
    `).run(org.id, now);

    db.prepare(`
      INSERT OR IGNORE INTO system_settings (
        organization_id, timezone, business_name, updated_at
      ) VALUES (?, 'Asia/Kolkata', ?, ?)
    `).run(org.id, org.name, now);

    db.prepare(`
      INSERT OR IGNORE INTO payment_settings (
        organization_id, upi_id, merchant_name, currency, auto_send_wa, updated_at
      ) VALUES (?, ?, ?, 'INR', 1, ?)
    `).run(org.id, process.env.BUSINESS_UPI_ID || '', org.name, now);
  }

  // Ensure default knowledge base seed articles exist
  const kbCount = db.prepare('SELECT COUNT(*) as c FROM knowledge_base').get();
  if (kbCount.c === 0) {
    const bizName = process.env.BUSINESS_NAME || 'Your Business';
    const bizWebsite = process.env.PUBLIC_APP_URL || 'https://example.com';
    const bizContact = process.env.BUSINESS_CONTACT || '+1-000-000-0000';
    const bizEmail = process.env.SMTP_USER || 'support@example.com';
    const defaultKb = [
      ['kb-welcome', 'Welcome & Getting Started', 'General', `Welcome to ${bizName}! Edit these sample knowledge base articles in the AI Knowledge Studio so your assistant accurately reflects your products, policies, and hours.`, 'welcome,getting-started,help,faq', 'Published'],
      ['kb-warranty', 'Returns, Refunds & Support Policy', 'Support', `Customize this article with your warranty, replacement, and return policy for ${bizName}.`, 'warranty,replacement,return,refund,support', 'Published'],
      ['kb-contact', 'Company Information, Website & Helpline', 'Company Info', `Official Website: ${bizWebsite}\nPhone / WhatsApp: ${bizContact}\nEmail: ${bizEmail}\nWorking Hours: Monday to Friday, 9:00 AM - 6:00 PM.`, 'contact,phone,email,website,hours,location,address', 'Published']
    ];

    const insertKb = db.prepare(`
      INSERT INTO knowledge_base (id, organization_id, title, category, content, tags, status, version, created_at, updated_at)
      VALUES (?, 'org-primary', ?, ?, ?, ?, ?, 1, ?, ?)
    `);

    for (const [id, title, category, content, tags, status] of defaultKb) {
      insertKb.run(id, title, category, content, tags, status, now, now);
    }
  }
}

initSchema();

module.exports = db;
