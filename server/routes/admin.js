// TWENO — ADMINISTRATION & CLIENT MANAGEMENT CONTROLLER
// MULTI-TENANT ORGANIZATIONS, 6-STEP CREATE CLIENT WIZARD, RBAC, AND SYSTEM HEALTH

const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const os = require('os');
const bcrypt = require('bcryptjs');
const db = require('../database/db');
const { logAudit, hashSecret, requireRole, requirePermission, requireSuperAdmin, requireNotImpersonated } = require('../middleware/auth');
const { genId } = require('../utils/id');
const SMSService = require('../services/smsService');
const EmailService = require('../services/emailService');
const { sendSafeError } = require('../utils/logger');

// ==========================================
// 1. CLIENT ORGANIZATIONS MANAGEMENT (SUPER ADMIN ONLY)
// ==========================================

// List all client organizations
router.get('/organizations', requireSuperAdmin, (req, res) => {
  try {
    const orgs = db.prepare(`
      SELECT o.*, 
        b.logo_url, b.compact_logo_url, b.app_name,
        (SELECT COUNT(*) FROM customers WHERE organization_id = o.id) as customer_count,
        (SELECT COUNT(*) FROM orders WHERE organization_id = o.id) as order_count,
        (SELECT COUNT(*) FROM users WHERE organization_id = o.id) as user_count,
        (SELECT COUNT(*) FROM campaigns WHERE organization_id = o.id) as campaign_count,
        (SELECT COUNT(*) FROM media WHERE organization_id = o.id) as media_count
      FROM organizations o 
      LEFT JOIN branding_settings b ON b.organization_id = o.id
      ORDER BY o.created_at DESC
    `).all();
    res.json({ success: true, data: orgs });
  } catch (err) {
    sendSafeError(res, err, 'Failed to retrieve organizations', 500);
  }
});

// Aliases for ClientData: GET /clients & POST /clients
router.get('/clients', requireSuperAdmin, (req, res) => {
  try {
    const orgs = db.prepare(`
      SELECT o.*, 
        b.logo_url, b.compact_logo_url, b.app_name,
        (SELECT COUNT(*) FROM customers WHERE organization_id = o.id) as customer_count,
        (SELECT COUNT(*) FROM orders WHERE organization_id = o.id) as order_count,
        (SELECT COUNT(*) FROM users WHERE organization_id = o.id) as user_count,
        (SELECT COUNT(*) FROM campaigns WHERE organization_id = o.id) as campaign_count,
        (SELECT COUNT(*) FROM media WHERE organization_id = o.id) as media_count
      FROM organizations o 
      LEFT JOIN branding_settings b ON b.organization_id = o.id
      ORDER BY o.created_at DESC
    `).all();
    res.json({ success: true, data: orgs });
  } catch (err) {
    sendSafeError(res, err, 'Failed to retrieve clients', 500);
  }
});

router.post(['/clients', '/organizations'], requireSuperAdmin, (req, res) => {
  const { name, logo_url, business_email, address, phone, website, industry = 'Enterprise', plan = 'Enterprise' } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ success: false, error: 'Client name is required' });
  }

  const orgId = genId('org');
  const baseSlug = name.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'client';
  let slug = baseSlug;
  let suffix = 1;
  while (db.prepare('SELECT id FROM organizations WHERE slug = ?').get(slug)) {
    slug = `${baseSlug}-${suffix++}`;
  }
  const now = new Date().toISOString();

  try {
    db.prepare(`
      INSERT INTO organizations (
        id, name, slug, logo_url, business_email, phone, address, website, industry,
        plan, status, whatsapp_enabled, email_enabled, sms_enabled, ai_enabled,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, 1, 1, 1, ?, ?)
    `).run(
      orgId, name.trim(), slug, logo_url || '/assets/logo.png',
      business_email || null, phone || null, address || null, website || null, industry,
      plan, now, now
    );

    db.prepare(`
      INSERT INTO branding_settings (
        organization_id, app_name, site_title, logo_url, compact_logo_url, favicon_url,
        whatsapp_display_name, email_display_name, email_from_name, sms_sender_id, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'TWENO', ?)
    `).run(
      orgId, name.trim(), `${name.trim()} — Operations`,
      logo_url || '/assets/logo.png', logo_url || '/assets/logo.png', logo_url || '/assets/logo.png',
      name.trim(), name.trim(), name.trim(), now
    );

    db.prepare(`
      INSERT INTO appearance_settings (organization_id, theme, font_family, primary_color, secondary_color, updated_at)
      VALUES (?, 'dark', 'Montserrat', '#2563eb', '#3b82f6', ?)
    `).run(orgId, now);

    logAudit(req, 'CREATE', 'CLIENT_ORGANIZATION', orgId, `SuperAdmin created client organization '${name}'`);

    const client = db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId);
    res.status(201).json({ success: true, data: client, message: 'Client created successfully' });
  } catch (err) {
    sendSafeError(res, err, 'Failed to create organization', 500);
  }
});

router.put(['/clients/:id', '/organizations/:id'], requireSuperAdmin, (req, res) => {
  const { name, logo_url, business_email, address, phone, website, industry, plan, status } = req.body;
  const now = new Date().toISOString();

  const org = db.prepare('SELECT id, name FROM organizations WHERE id = ?').get(req.params.id);
  if (!org) return res.status(404).json({ success: false, error: 'Organization not found' });

  try {
    db.prepare(`
      UPDATE organizations SET
        name = COALESCE(?, name),
        logo_url = COALESCE(?, logo_url),
        business_email = COALESCE(?, business_email),
        address = COALESCE(?, address),
        phone = COALESCE(?, phone),
        website = COALESCE(?, website),
        industry = COALESCE(?, industry),
        plan = COALESCE(?, plan),
        status = COALESCE(?, status),
        updated_at = ?
      WHERE id = ?
    `).run(
      name !== undefined ? name : null,
      logo_url !== undefined ? logo_url : null,
      business_email !== undefined ? business_email : null,
      address !== undefined ? address : null,
      phone !== undefined ? phone : null,
      website !== undefined ? website : null,
      industry !== undefined ? industry : null,
      plan !== undefined ? plan : null,
      status !== undefined ? status : null,
      now,
      org.id
    );

    if (logo_url || name) {
      db.prepare(`
        UPDATE branding_settings SET
          app_name = COALESCE(?, app_name),
          logo_url = COALESCE(?, logo_url),
          compact_logo_url = COALESCE(?, compact_logo_url),
          updated_at = ?
        WHERE organization_id = ?
      `).run(
        name !== undefined ? name : null,
        logo_url !== undefined ? logo_url : null,
        logo_url !== undefined ? logo_url : null,
        now,
        org.id
      );
    }

    logAudit(req, 'UPDATE', 'CLIENT_ORGANIZATION', org.id, `SuperAdmin updated organization '${name || org.name}'`);

    const updated = db.prepare('SELECT * FROM organizations WHERE id = ?').get(org.id);
    res.json({ success: true, data: updated });
  } catch (err) {
    sendSafeError(res, err, 'Failed to update organization', 500);
  }
});

router.delete(['/clients/:id', '/organizations/:id'], requireSuperAdmin, (req, res) => {
  if (req.params.id === 'org-primary') {
    return res.status(400).json({ success: false, error: 'Cannot delete primary system organization' });
  }

  const org = db.prepare('SELECT id, name FROM organizations WHERE id = ?').get(req.params.id);
  if (!org) return res.status(404).json({ success: false, error: 'Organization not found' });

  try {
    db.prepare('DELETE FROM organizations WHERE id = ?').run(org.id);
    logAudit(req, 'DELETE', 'CLIENT_ORGANIZATION', org.id, `SuperAdmin deleted organization '${org.name}'`);
    res.json({ success: true, message: `Organization '${org.name}' deleted successfully` });
  } catch (err) {
    sendSafeError(res, err, 'Failed to delete organization', 500);
  }
});

// Single client organization full details
router.get('/organizations/:id', requireSuperAdmin, (req, res) => {
  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(req.params.id);
  if (!org) return res.status(404).json({ success: false, error: 'Organization not found' });

  const branding = db.prepare('SELECT * FROM branding_settings WHERE organization_id = ?').get(org.id);
  const appearance = db.prepare('SELECT * FROM appearance_settings WHERE organization_id = ?').get(org.id);
  const channels = db.prepare('SELECT * FROM channel_settings WHERE organization_id = ?').all(org.id);
  const adminUsers = db.prepare('SELECT id, name, email, role, phone, status, created_at FROM users WHERE organization_id = ?').all(org.id);
  const apiKeys = db.prepare('SELECT id, name, key_prefix, permissions, rate_limit_per_min, status, expires_at FROM api_keys WHERE organization_id = ?').all(org.id);

  res.json({
    success: true,
    data: {
      ...org,
      branding: branding || {},
      appearance: appearance || {},
      channels: channels || [],
      adminUsers: adminUsers || [],
      apiKeys: apiKeys || []
    }
  });
});

// 6-Step Master Onboarding Wizard
router.post('/organizations/wizard', requireSuperAdmin, (req, res) => {
  const {
    name, legal_name, business_email, phone, website, industry,
    country = 'India', state, city, address, timezone = 'Asia/Kolkata', currency = 'INR', language = 'en', plan = 'Enterprise',
    whatsapp_enabled = true, email_enabled = true, sms_enabled = false, telegram_enabled = false, discord_enabled = false, ai_enabled = true, developer_api_enabled = true, media_library_enabled = true,
    whatsapp_provider = 'WAHA', whatsapp_session = '', email_provider = 'Zoho / SMTP', email_mailbox = '', sms_provider = 'Fast2SMS', sms_sender_id = 'TWENO',
    admin_name, admin_email, admin_phone, admin_role = 'Super Admin',
    app_name, logo_url, favicon_url, whatsapp_display_name, email_display_name, primary_color = '#2563eb', secondary_color = '#3b82f6',
    create_api_key = true, api_key_name = 'Production Integration Key', api_key_env = 'production', rate_limit_per_min = 60
  } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ success: false, error: 'Business Name is required' });
  }

  const orgId = genId('org');
  let slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  if (!slug) slug = 'org';
  const baseSlug = slug;
  let suffix = 1;
  while (db.prepare('SELECT id FROM organizations WHERE slug = ?').get(slug)) {
    slug = `${baseSlug}-${suffix++}`;
  }
  const now = new Date().toISOString();

  try {
    // 1. Insert Organization
    db.prepare(`
      INSERT INTO organizations (
        id, name, legal_name, slug, business_email, phone, website, industry,
        country, state, city, address, timezone, currency, language,
        plan, status, whatsapp_enabled, email_enabled, sms_enabled, telegram_enabled, discord_enabled, ai_enabled,
        developer_api_enabled, media_library_enabled, flow_builder_enabled, automation_enabled,
        created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?,
        ?, 'active', ?, ?, ?, ?, ?, ?,
        ?, ?, 1, 1,
        ?, ?
      )
    `).run(
      orgId, name.trim(), legal_name ? legal_name.trim() : null, slug,
      business_email ? business_email.trim() : null, phone || null,
      website || null, industry || 'General Business',
      country, state || null, city || null, address || null,
      timezone, currency, language,
      plan,
      whatsapp_enabled ? 1 : 0, email_enabled ? 1 : 0, sms_enabled ? 1 : 0, telegram_enabled ? 1 : 0, discord_enabled ? 1 : 0, ai_enabled ? 1 : 0,
      developer_api_enabled ? 1 : 0, media_library_enabled ? 1 : 0,
      now, now
    );

    // 2. Insert Channels
    const insertChannel = db.prepare(`
      INSERT INTO channel_settings (organization_id, channel, provider, is_enabled, sender_identity, config_json, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `);

    if (whatsapp_enabled) {
      insertChannel.run(orgId, 'whatsapp', whatsapp_provider || 'WAHA', 1, whatsapp_session || `${slug}-waha`, JSON.stringify({ session: whatsapp_session || `${slug}-waha` }), now, now);
    }
    if (email_enabled) {
      insertChannel.run(orgId, 'email', email_provider || 'Zoho SMTP', 1, email_mailbox || business_email || `support@${slug}.com`, JSON.stringify({ mailbox: email_mailbox }), now, now);
    }
    if (sms_enabled) {
      insertChannel.run(orgId, 'sms', sms_provider || 'Fast2SMS', 1, sms_sender_id || 'TWENO', JSON.stringify({ sender_id: sms_sender_id }), now, now);
    }

    // 3. Insert Admin User with Random Initial Password
    const finalAdminName = admin_name ? admin_name.trim() : 'Administrator';
    const finalAdminEmail = admin_email ? admin_email.trim().toLowerCase() : (business_email || `admin@${slug}.local`);
    const adminUserId = genId('usr');
    const initialTempPassword = crypto.randomBytes(8).toString('hex') + '!1Aa';
    const tempPasswordHash = bcrypt.hashSync(initialTempPassword, 12);

    db.prepare(`
      INSERT INTO users (id, organization_id, name, email, phone, role, status, password_hash, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
      ON CONFLICT(email) DO UPDATE SET
        organization_id = excluded.organization_id,
        name = excluded.name,
        phone = excluded.phone,
        role = excluded.role,
        status = excluded.status
    `).run(adminUserId, orgId, finalAdminName, finalAdminEmail, admin_phone || null, admin_role, tempPasswordHash, now);

    // 4. Branding Settings
    const finalAppName = app_name ? app_name.trim() : name.trim();
    db.prepare(`
      INSERT INTO branding_settings (
        organization_id, app_name, site_title, logo_url, favicon_url,
        whatsapp_display_name, email_display_name, email_from_name, email_from_address,
        sms_sender_id, show_platform_attribution, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      orgId, finalAppName, `${finalAppName} — Customer Platform`, logo_url || null, favicon_url || null,
      whatsapp_display_name || `${finalAppName} Support`, email_display_name || `${finalAppName} Care`,
      finalAppName, business_email || null, sms_sender_id || 'TWENO', now
    );

    // 5. Appearance & System Settings
    db.prepare(`
      INSERT INTO appearance_settings (organization_id, theme, font_family, primary_color, secondary_color, density, border_radius, sidebar_style, content_width, updated_at)
      VALUES (?, 'dark', 'Montserrat', ?, ?, 'comfortable', 'standard', 'dark', 'standard', ?)
    `).run(orgId, primary_color, secondary_color, now);

    db.prepare(`
      INSERT INTO system_settings (organization_id, timezone, business_name, business_contact, support_email, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(orgId, timezone, name.trim(), phone || null, business_email || null, now);

    // 6. Generate First API Key if requested
    let apiKeyDetails = null;
    if (create_api_key && developer_api_enabled) {
      const rawToken = crypto.randomBytes(24).toString('hex');
      const fullSecret = `naro_live_${rawToken}`;
      const prefix = fullSecret.slice(0, 14);
      const secretHash = hashSecret(fullSecret);
      const keyId = genId('key');

      const scopes = ['customers.read', 'customers.write', 'orders.read'];
      if (whatsapp_enabled) scopes.push('whatsapp.send', 'whatsapp.read');
      if (email_enabled) scopes.push('email.send', 'email.read');
      if (sms_enabled) scopes.push('sms.send');
      if (telegram_enabled) scopes.push('telegram.send', 'telegram.read');
      if (discord_enabled) scopes.push('discord.send', 'discord.read');

      db.prepare(`
        INSERT INTO api_keys (id, organization_id, name, key_prefix, key_secret, secret_hash, permissions, environment, rate_limit_per_min, inactivity_timeout_days, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 90, 'active', ?)
      `).run(keyId, orgId, api_key_name, prefix, secretHash, secretHash, JSON.stringify(scopes), api_key_env, rate_limit_per_min, now);

      apiKeyDetails = {
        id: keyId,
        name: api_key_name,
        prefix,
        fullSecretKey: fullSecret,
        scopes,
        environment: api_key_env
      };
    }

    logAudit(req, 'CREATE', 'CLIENT_ORGANIZATION', orgId, `SuperAdmin created new client organization '${name}' through onboarding wizard`);

    res.status(201).json({
      success: true,
      message: `Client '${name}' successfully onboarded and configured.`,
      data: {
        clientId: orgId,
        name: name.trim(),
        slug,
        enabledChannels: {
          whatsapp: !!whatsapp_enabled,
          email: !!email_enabled,
          sms: !!sms_enabled,
          telegram: !!telegram_enabled,
          discord: !!discord_enabled
        },
        adminUser: {
          id: adminUserId,
          name: finalAdminName,
          email: finalAdminEmail,
          role: admin_role,
          initialTemporaryPassword: initialTempPassword
        },
        apiKey: apiKeyDetails,
        configurationStatus: 'Ready'
      }
    });
  } catch (err) {
    sendSafeError(res, err, 'Failed to complete client onboarding wizard', 500);
  }
});

// ==========================================
// 2. USERS MANAGEMENT & RBAC (ADMIN ONLY)
// ==========================================

// List users for organization
router.get('/users', requireRole(['Super Admin', 'Admin']), (req, res) => {
  const orgId = req.organizationId;
  const users = db.prepare('SELECT id, name, email, phone, role, status, avatar_url, permissions_json, last_login_at, created_at FROM users WHERE organization_id = ? ORDER BY created_at DESC').all(orgId);

  const parsedUsers = users.map(u => {
    let permissions = {};
    try {
      permissions = typeof u.permissions_json === 'string' ? JSON.parse(u.permissions_json || '{}') : (u.permissions_json || {});
    } catch(e) {
      permissions = {};
    }
    return { ...u, permissions };
  });

  res.json({ success: true, data: parsedUsers });
});

// Create new user (Requires Super Admin or Admin role)
router.post('/users', requireRole(['Super Admin', 'Admin']), requireNotImpersonated, (req, res) => {
  const orgId = req.organizationId;
  const callerUser = req.user;
  const { name, email, phone, role = 'Support Agent', password, permissions_json, permissions } = req.body;

  if (!name || !email) return res.status(400).json({ success: false, error: 'Name and Email are required' });

  // Privilege escalation check: Regular Admin cannot create a Super Admin user
  if (role === 'Super Admin' && callerUser.role !== 'Super Admin') {
    return res.status(403).json({
      success: false,
      error: 'Access Denied: Only Super Administrators can provision accounts with the Super Admin role.',
      code: 'CANNOT_ELEVATE_ROLE'
    });
  }

  const id = genId('usr');
  const now = new Date().toISOString();
  const initialPassword = password && password.length >= 8 ? password : (crypto.randomBytes(6).toString('hex') + '!1Aa');
  const finalPasswordHash = bcrypt.hashSync(initialPassword, 12);

  let finalPermsJson = '{}';
  if (permissions_json !== undefined) {
    finalPermsJson = typeof permissions_json === 'object' ? JSON.stringify(permissions_json) : String(permissions_json);
  } else if (permissions !== undefined) {
    finalPermsJson = JSON.stringify(permissions);
  }

  try {
    db.prepare(`
      INSERT INTO users (id, organization_id, name, email, phone, role, status, password_hash, permissions_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
    `).run(id, orgId, name.trim(), email.trim().toLowerCase(), phone || null, role, finalPasswordHash, finalPermsJson, now);

    logAudit(req, 'CREATE', 'USER', id, `Provisioned user ${name} (${email}) with role ${role}`);
    res.status(201).json({
      success: true,
      message: 'User created successfully',
      id,
      generatedPassword: password ? undefined : initialPassword
    });
  } catch (e) {
    res.status(409).json({ success: false, error: 'A user with this email address already exists.' });
  }
});

// Update user details & roles (Requires Super Admin or Admin role)
router.put('/users/:id', requireRole(['Super Admin', 'Admin']), requireNotImpersonated, (req, res) => {
  const orgId = req.organizationId;
  const callerUser = req.user;
  const { role, status, name, phone, email, password, permissions_json, permissions } = req.body;

  const user = db.prepare('SELECT id, name, role FROM users WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!user) return res.status(404).json({ success: false, error: 'User not found' });

  // Privilege escalation check: Regular Admin cannot assign Super Admin role or modify a Super Admin user
  if ((role === 'Super Admin' || user.role === 'Super Admin') && callerUser.role !== 'Super Admin') {
    return res.status(403).json({
      success: false,
      error: 'Access Denied: Only Super Administrators can assign or modify Super Admin privileges.',
      code: 'CANNOT_ELEVATE_ROLE'
    });
  }

  let finalPermsJson = undefined;
  if (permissions_json !== undefined) {
    finalPermsJson = typeof permissions_json === 'object' ? JSON.stringify(permissions_json) : String(permissions_json);
  } else if (permissions !== undefined) {
    finalPermsJson = JSON.stringify(permissions);
  }

  const updatedPasswordHash = password && password.trim() && password.length >= 8 ? bcrypt.hashSync(password.trim(), 12) : null;

  try {
    db.prepare(`
      UPDATE users SET 
        name = COALESCE(?, name),
        email = COALESCE(?, email),
        phone = COALESCE(?, phone),
        role = COALESCE(?, role),
        status = COALESCE(?, status),
        password_hash = COALESCE(?, password_hash),
        permissions_json = COALESCE(?, permissions_json)
      WHERE id = ? AND organization_id = ?
    `).run(
      name || null,
      email ? email.trim().toLowerCase() : null,
      phone || null,
      role || null,
      status || null,
      updatedPasswordHash,
      finalPermsJson !== undefined ? finalPermsJson : null,
      user.id,
      orgId
    );

    logAudit(req, 'UPDATE', 'USER', user.id, `Updated user profile and permissions for ${name || user.name}`);

    res.json({ success: true, message: 'User updated successfully' });
  } catch (err) {
    sendSafeError(res, err, 'Failed to update user', 500);
  }
});

// Delete user
router.delete('/users/:id', requireRole(['Super Admin', 'Admin']), requireNotImpersonated, (req, res) => {
  const orgId = req.organizationId;
  const callerUser = req.user;
  const user = db.prepare('SELECT id, name, role FROM users WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!user) return res.status(404).json({ success: false, error: 'User not found' });

  if (user.id === callerUser.id) {
    return res.status(400).json({ success: false, error: 'Cannot delete your own currently active account.' });
  }

  if (user.role === 'Super Admin' && callerUser.role !== 'Super Admin') {
    return res.status(403).json({ success: false, error: 'Access Denied: Only Super Administrators can delete a Super Admin account.' });
  }

  const adminCount = db.prepare("SELECT COUNT(*) as c FROM users WHERE organization_id = ? AND (role = 'Admin' OR role = 'Super Admin')").get(orgId)?.c || 0;
  if ((user.role === 'Admin' || user.role === 'Super Admin') && adminCount <= 1) {
    return res.status(400).json({ success: false, error: 'Cannot delete the only remaining Administrator account in this organization.' });
  }

  try {
    db.prepare('DELETE FROM users WHERE id = ? AND organization_id = ?').run(user.id, orgId);
    logAudit(req, 'DELETE', 'USER', user.id, `Removed user account ${user.name}`);

    res.json({ success: true, message: 'User removed successfully' });
  } catch (err) {
    sendSafeError(res, err, 'Failed to remove user account', 500);
  }
});

// ==========================================
// 3. ROLES & PERMISSIONS (ADMIN ONLY)
// ==========================================

router.get('/roles', requireRole(['Super Admin', 'Admin']), (req, res) => {
  const orgId = req.organizationId;
  const permissions = db.prepare('SELECT * FROM permissions ORDER BY category, id').all();
  const roles = db.prepare('SELECT * FROM roles WHERE organization_id = ? ORDER BY name').all(orgId);

  const rolesWithPerms = roles.map(r => {
    const rolePerms = db.prepare('SELECT permission_id FROM role_permissions WHERE role_id = ?').all(r.id);
    return {
      ...r,
      permissions: rolePerms.map(p => p.permission_id)
    };
  });

  res.json({ success: true, permissions, roles: rolesWithPerms });
});

router.post('/roles', requireRole(['Super Admin', 'Admin']), requireNotImpersonated, (req, res) => {
  const orgId = req.organizationId;
  const { name, description = '', permissions = [] } = req.body;

  if (!name || !name.trim()) return res.status(400).json({ success: false, error: 'Role name is required' });

  const id = genId('role');
  const now = new Date().toISOString();

  try {
    db.prepare('INSERT INTO roles (id, organization_id, name, description, is_system, created_at) VALUES (?, ?, ?, ?, 0, ?)')
      .run(id, orgId, name.trim(), description, now);

    const insertRP = db.prepare('INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)');
    for (const p of permissions) {
      try {
        insertRP.run(id, p);
      } catch(e) {}
    }

    logAudit(req, 'CREATE', 'ROLE', id, `Created custom role '${name}' with ${permissions.length} permissions`);

    res.status(201).json({ success: true, message: 'Role created successfully', id });
  } catch (err) {
    sendSafeError(res, err, 'Failed to create role', 500);
  }
});

// ==========================================
// 4. AUDIT LOGS (ADMIN ONLY & IMMUTABLE TO REGULAR USERS)
// ==========================================

router.get('/audit-logs', requireRole(['Super Admin', 'Admin']), (req, res) => {
  const orgId = req.organizationId;
  const { search, action, page = 1, limit = 50 } = req.query;

  let query = 'SELECT * FROM audit_logs WHERE organization_id = ?';
  const params = [orgId];

  if (search && search.trim()) {
    query += ' AND (description LIKE ? OR user_name LIKE ? OR entity_type LIKE ?)';
    const s = `%${search.trim()}%`;
    params.push(s, s, s);
  }

  if (action && action !== 'all') {
    query += ' AND action = ?';
    params.push(action);
  }

  query += ' ORDER BY created_at DESC';

  const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);
  query += ' LIMIT ? OFFSET ?';
  params.push(parseInt(limit, 10), offset);

  const logs = db.prepare(query).all(...params);
  const totalCount = db.prepare('SELECT COUNT(*) as c FROM audit_logs WHERE organization_id = ?').get(orgId)?.c || 0;

  res.json({ success: true, data: logs, total: totalCount });
});

// Only Super Admin can reset or archive audit logs
router.post('/audit-logs/clear', requireSuperAdmin, requireNotImpersonated, (req, res) => {
  const orgId = req.organizationId;
  const actorName = req.user?.name || 'Super Administrator';
  const now = new Date().toISOString();

  try {
    db.prepare('DELETE FROM audit_logs WHERE organization_id = ?').run(orgId);

    // Insert single record acknowledging the clear
    db.prepare(`
      INSERT INTO audit_logs (id, organization_id, user_name, action, entity_type, entity_id, description, ip_address, created_at)
      VALUES (?, ?, ?, 'CLEAR', 'AUDIT_LOGS', 'all', ?, ?, ?)
    `).run(genId('aud'), orgId, actorName, `Audit log archive reset by Super Administrator ${actorName}`, req.ip || '127.0.0.1', now);

    res.json({ success: true, message: 'Audit logs cleared successfully.' });
  } catch (err) {
    sendSafeError(res, err, 'Failed to clear audit logs', 500);
  }
});

// ==========================================
// 5. SYSTEM HEALTH & DIAGNOSTICS
// ==========================================

router.get('/health', requireRole(['Super Admin', 'Admin']), async (req, res) => {
  const memUsage = process.memoryUsage();

  // WAHA Probe
  let wahaOnline = false;
  let wahaLatency = '-';
  const wahaUrl = process.env.WAHA_URL || 'http://localhost:3000';
  const wahaApiKey = process.env.WAHA_API_KEY || '';
  if (wahaApiKey) {
    const t0 = Date.now();
    try {
      const r = await fetch(`${wahaUrl}/api/server/version`, {
        headers: { 'X-Api-Key': wahaApiKey },
        signal: AbortSignal.timeout(3000)
      });
      wahaOnline = r.ok;
      wahaLatency = `${Date.now() - t0}ms`;
    } catch (e) {
      wahaOnline = false;
    }
  }

  // Zoho Mail / SMTP
  const tEmail0 = Date.now();
  const emailStatus = await EmailService.verifyConnection();
  const emailLatency = emailStatus.online ? `${Date.now() - tEmail0}ms` : '-';

  // SMS Gateway
  const smsConfigured = SMSService.isConfigured();
  const smsLatency = smsConfigured ? 'Connected' : '-';

  // SQLite
  const tSql = Date.now();
  db.prepare('SELECT 1').get();
  const sqlLatency = `${Math.max(1, Date.now() - tSql)}ms`;

  res.json({
    success: true,
    system: {
      uptime: Math.round(process.uptime()),
      osPlatform: os.platform(),
      osRelease: os.release(),
      totalMemMB: Math.round(os.totalmem() / 1024 / 1024),
      freeMemMB: Math.round(os.freemem() / 1024 / 1024),
      heapUsedMB: Math.round(memUsage.heapUsed / 1024 / 1024)
    },
    providers: [
      { name: 'WhatsApp Gateway (WAHA)', status: wahaOnline ? 'ONLINE' : (wahaApiKey ? 'OFFLINE' : 'NOT CONFIGURED'), latency: wahaLatency },
      { name: 'Zoho Mail / SMTP Service', status: emailStatus.online ? 'ONLINE' : (emailStatus.configured ? 'OFFLINE' : 'NOT CONFIGURED'), latency: emailLatency },
      { name: 'SMS Gateway (' + SMSService.getProviderName() + ')', status: smsConfigured ? 'ONLINE' : 'NOT CONFIGURED', latency: smsLatency },
      { name: 'SQLite Enterprise Multi-Tenant DB', status: 'HEALTHY', latency: sqlLatency }
    ]
  });
});

module.exports = router;
