// TWENO — CUSTOMER DATABASE & OPERATIONS CONTROLLER
// MULTI-TENANT CUSTOMER 360, CUSTOM FIELDS, CSV IMPORT CENTER, EXPORTS, AND DEDUPLICATION

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { logAudit } = require('../middleware/auth');
const { genId } = require('../utils/id');
const { sendSafeError } = require('../utils/logger');

// ==========================================
// 1. CUSTOM FIELD DEFINITIONS CRUD
// ==========================================
router.get('/custom-fields', (req, res) => {
  const orgId = req.organizationId;
  const fields = db.prepare('SELECT * FROM custom_field_definitions WHERE organization_id = ? ORDER BY created_at ASC').all(orgId);
  res.json({ success: true, data: fields });
});

router.post('/custom-fields', (req, res) => {
  const orgId = req.organizationId;
  const { field_key, field_label, field_type = 'text', options = [], is_required = false, default_value } = req.body;

  if (!field_key || !field_label) {
    return res.status(400).json({ success: false, error: 'Field key and field label are required' });
  }

  const cleanKey = field_key.toLowerCase().replace(/[^a-z0-9_]+/g, '_');
  const id = genId('cf');
  const now = new Date().toISOString();

  try {
    db.prepare(`
      INSERT INTO custom_field_definitions (id, organization_id, field_key, field_label, field_type, options_json, is_required, default_value, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, orgId, cleanKey, field_label.trim(), field_type,
      Array.isArray(options) ? JSON.stringify(options) : null,
      is_required ? 1 : 0, default_value || null, now
    );

    logAudit(req, 'CREATE', 'CUSTOM_FIELD', id, `Defined custom field '${field_label}' (${cleanKey})`);
    res.status(201).json({ success: true, message: 'Custom field defined successfully', id });
  } catch (e) {
    res.status(409).json({ success: false, error: 'A custom field with this key already exists.' });
  }
});

router.delete('/custom-fields/:id', (req, res) => {
  const orgId = req.organizationId;
  const field = db.prepare('SELECT id, field_label FROM custom_field_definitions WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!field) return res.status(404).json({ success: false, error: 'Custom field not found' });

  db.prepare('DELETE FROM custom_field_definitions WHERE id = ? AND organization_id = ?').run(field.id, orgId);
  logAudit(req, 'DELETE', 'CUSTOM_FIELD', field.id, `Deleted custom field '${field.field_label}'`);

  res.json({ success: true, message: 'Custom field deleted successfully' });
});

// ==========================================
// AUDIENCE SEGMENTS / TAGS CRUD
// ==========================================
router.get('/tags', (req, res) => {
  const orgId = req.organizationId;
  const tags = db.prepare(`
    SELECT t.*, COUNT(ct.customer_id) as count
    FROM tags t
    LEFT JOIN customer_tags ct ON ct.tag_id = t.id
    WHERE t.organization_id = ?
    GROUP BY t.id
    ORDER BY t.name ASC
  `).all(orgId);
  res.json({ success: true, data: tags });
});

router.post('/tags', (req, res) => {
  const orgId = req.organizationId;
  const { name, color = '#3b82f6' } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ success: false, error: 'Tag name is required' });
  }
  const id = genId('tag');
  const now = new Date().toISOString();
  try {
    db.prepare('INSERT INTO tags (id, organization_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)').run(id, orgId, name.trim(), color, now);
    logAudit(req, 'CREATE', 'TAG', id, `Created segment tag '${name.trim()}'`);
    res.status(201).json({ success: true, message: 'Segment tag created', id, name: name.trim(), color });
  } catch (e) {
    sendSafeError(res, e, 'Failed to create tag', 500);
  }
});

router.delete('/tags/:id', (req, res) => {
  const orgId = req.organizationId;
  const tag = db.prepare('SELECT id, name FROM tags WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!tag) return res.status(404).json({ success: false, error: 'Tag not found' });
  db.prepare('DELETE FROM customer_tags WHERE tag_id = ?').run(tag.id);
  db.prepare('DELETE FROM tags WHERE id = ? AND organization_id = ?').run(tag.id, orgId);
  logAudit(req, 'DELETE', 'TAG', tag.id, `Deleted segment tag '${tag.name}'`);
  res.json({ success: true, message: 'Tag deleted' });
});

// ==========================================
// 2. CSV IMPORT CENTER
// ==========================================

function parseCSVLine(text) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      if (inQuotes && text[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}

// Step 1: Validate Uploaded CSV & Suggest Column Mappings
router.post('/import/validate', (req, res) => {
  const { csv_text } = req.body;
  if (!csv_text || !csv_text.trim()) {
    return res.status(400).json({ success: false, error: 'CSV text content is required' });
  }

  const lines = csv_text.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
  if (lines.length < 2) {
    return res.status(400).json({ success: false, error: 'CSV must contain a header row and at least one data row' });
  }

  const headers = parseCSVLine(lines[0]);
  const sampleRows = lines.slice(1, 6).map(l => parseCSVLine(l));

  const standardFields = [
    { key: 'name', label: 'Full Name', required: true, aliases: ['name', 'full name', 'customer name', 'contact name', 'client name'] },
    { key: 'first_name', label: 'First Name', required: false, aliases: ['first name', 'fname', 'given name'] },
    { key: 'last_name', label: 'Last Name', required: false, aliases: ['last name', 'lname', 'surname'] },
    { key: 'phone', label: 'Phone Number', required: true, aliases: ['phone', 'mobile', 'cell', 'contact', 'telephone', 'phone number', 'mobile number'] },
    { key: 'whatsapp_phone', label: 'WhatsApp Phone', required: false, aliases: ['whatsapp', 'wa phone', 'whatsapp number', 'wa'] },
    { key: 'email', label: 'Email Address', required: false, aliases: ['email', 'email address', 'e-mail', 'mail'] },
    { key: 'company', label: 'Company / Organization', required: false, aliases: ['company', 'organization', 'business', 'org', 'company name'] },
    { key: 'address', label: 'Street Address', required: false, aliases: ['address', 'street', 'street address'] },
    { key: 'city', label: 'City', required: false, aliases: ['city', 'town'] },
    { key: 'state', label: 'State / Province', required: false, aliases: ['state', 'province', 'region'] },
    { key: 'country', label: 'Country', required: false, aliases: ['country', 'nation'] },
    { key: 'postal_code', label: 'Postal / ZIP Code', required: false, aliases: ['zip', 'postal code', 'zipcode', 'pincode', 'pin'] },
    { key: 'status', label: 'Status (Customer / Lead / VIP)', required: false, aliases: ['status', 'customer status', 'type', 'stage'] },
    { key: 'preferred_channel', label: 'Preferred Channel', required: false, aliases: ['channel', 'preferred channel', 'source channel'] },
    { key: 'external_id', label: 'External / ERP ID', required: false, aliases: ['id', 'external id', 'erp id', 'customer id', 'client id'] }
  ];

  const suggestedMapping = {};
  headers.forEach((h) => {
    const lowerH = h.toLowerCase().replace(/[^a-z0-9]/g, ' ').trim();
    for (const field of standardFields) {
      if (field.aliases.some(alias => lowerH === alias || lowerH.includes(alias))) {
        suggestedMapping[h] = field.key;
        break;
      }
    }
  });

  res.json({
    success: true,
    totalRows: lines.length - 1,
    headers,
    sampleRows,
    standardFields,
    suggestedMapping,
    suggestedMappings: suggestedMapping
  });
});

// Step 2: Process & Execute Import Job
const handleImportProcess = (req, res) => {
  const orgId = req.organizationId;
  const {
    csv_text,
    column_mapping = {},
    duplicate_handling = 'skip',
    default_channel = 'whatsapp',
    default_tags = [],
    file_name = 'imported_customers.csv'
  } = req.body;

  if (!csv_text || !csv_text.trim()) {
    return res.status(400).json({ success: false, error: 'CSV data is required' });
  }

  const lines = csv_text.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
  if (lines.length < 2) {
    return res.status(400).json({ success: false, error: 'CSV must contain data' });
  }

  const headers = parseCSVLine(lines[0]);
  const rows = lines.slice(1);
  const now = new Date().toISOString();
  const importJobId = genId('imp');

  let validRows = 0;
  let invalidRows = 0;
  let duplicatesCount = 0;
  let importedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  const errors = [];

  const findExisting = db.prepare(`
    SELECT id, name FROM customers 
    WHERE organization_id = ? AND (phone = ? OR (whatsapp_phone IS NOT NULL AND whatsapp_phone = ?) OR (email IS NOT NULL AND email = ?) OR (external_id IS NOT NULL AND external_id = ?))
    LIMIT 1
  `);

  const insertCust = db.prepare(`
    INSERT INTO customers (
      id, organization_id, name, first_name, last_name, phone, whatsapp_phone,
      email, company, address, city, state, country, postal_code, status,
      preferred_channel, external_id, source, owner_name, owner_user_id,
      created_at, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, 'csv_import', ?, ?,
      ?, ?
    )
  `);

  const updateCust = db.prepare(`
    UPDATE customers SET
      name = COALESCE(?, name),
      first_name = COALESCE(?, first_name),
      last_name = COALESCE(?, last_name),
      whatsapp_phone = COALESCE(?, whatsapp_phone),
      email = COALESCE(?, email),
      company = COALESCE(?, company),
      city = COALESCE(?, city),
      state = COALESCE(?, state),
      country = COALESCE(?, country),
      postal_code = COALESCE(?, postal_code),
      updated_at = ?
    WHERE id = ? AND organization_id = ?
  `);

  const insertTag = db.prepare('INSERT OR IGNORE INTO customer_tags (customer_id, tag_id) VALUES (?, ?)');

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    const rawCols = parseCSVLine(rows[rowIndex]);
    const record = {};

    headers.forEach((h, colIdx) => {
      const fieldKey = column_mapping[h];
      if (fieldKey && rawCols[colIdx] !== undefined) {
        record[fieldKey] = rawCols[colIdx].trim();
      }
    });

    if (!record.name && (record.first_name || record.last_name)) {
      record.name = `${record.first_name || ''} ${record.last_name || ''}`.trim();
    }

    let phone = record.phone ? record.phone.replace(/[^0-9+]/g, '') : '';
    if (!phone && record.whatsapp_phone) {
      phone = record.whatsapp_phone.replace(/[^0-9+]/g, '');
    }

    if (!phone || phone.length < 5) {
      invalidRows++;
      errors.push({ row: rowIndex + 2, reason: 'Invalid or missing phone number', data: record });
      continue;
    }

    if (!record.name) {
      record.name = `Customer ${phone}`;
    }

    validRows++;

    const existing = findExisting.get(
      orgId,
      phone,
      record.whatsapp_phone || phone,
      record.email || '',
      record.external_id || ''
    );

    if (existing) {
      duplicatesCount++;
      if (duplicate_handling === 'skip') {
        skippedCount++;
        continue;
      } else if (duplicate_handling === 'merge') {
        updateCust.run(
          record.name || null,
          record.first_name || null,
          record.last_name || null,
          record.whatsapp_phone || null,
          record.email || null,
          record.company || null,
          record.city || null,
          record.state || null,
          record.country || null,
          record.postal_code || null,
          now,
          existing.id,
          orgId
        );
        importedCount++;
        continue;
      }
    }

    try {
      const custId = genId('cust');
      insertCust.run(
        custId,
        orgId,
        record.name,
        record.first_name || null,
        record.last_name || null,
        phone,
        record.whatsapp_phone || phone,
        record.email || null,
        record.company || null,
        record.address || null,
        record.city || null,
        record.state || null,
        record.country || 'India',
        record.postal_code || null,
        record.status || 'Customer',
        record.preferred_channel || default_channel,
        record.external_id || null,
        req.user?.name || null,
        req.user?.id || null,
        now,
        now
      );

      if (default_tags && default_tags.length > 0) {
        default_tags.forEach(tid => insertTag.run(custId, tid));
      }

      importedCount++;
    } catch (err) {
      failedCount++;
      errors.push({ row: rowIndex + 2, reason: err.message, data: record });
    }
  }

  db.prepare(`
    INSERT INTO customer_imports (
      id, organization_id, file_name, total_rows, valid_rows, invalid_rows,
      duplicates_count, imported_count, skipped_count, failed_count,
      duplicate_handling, column_mapping_json, errors_json, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)
  `).run(
    importJobId,
    orgId,
    file_name,
    rows.length,
    validRows,
    invalidRows,
    duplicatesCount,
    importedCount,
    skippedCount,
    failedCount,
    duplicate_handling,
    JSON.stringify(column_mapping),
    JSON.stringify(errors.slice(0, 50)),
    now
  );

  logAudit(req, 'IMPORT', 'CUSTOMERS', importJobId, `Imported ${importedCount} customers from CSV '${file_name}' (${duplicatesCount} duplicates, ${skippedCount} skipped)`);

  res.json({
    success: true,
    message: `Import completed: ${importedCount} imported, ${skippedCount} skipped, ${failedCount} failed.`,
    report: {
      importJobId,
      totalRows: rows.length,
      validRows,
      invalidRows,
      duplicatesCount,
      importedCount,
      skippedCount,
      failedCount,
      errorsCount: errors.length,
      errors: errors.slice(0, 20)
    }
  });
};

router.post('/import/process', handleImportProcess);
router.post('/import/execute', handleImportProcess);

router.get('/import/history', (req, res) => {
  const orgId = req.organizationId;
  const history = db.prepare('SELECT * FROM customer_imports WHERE organization_id = ? ORDER BY created_at DESC LIMIT 20').all(orgId);
  res.json({ success: true, data: history });
});

router.get('/import/:id/report', (req, res) => {
  const orgId = req.organizationId;
  const job = db.prepare('SELECT * FROM customer_imports WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!job) return res.status(404).json({ success: false, error: 'Import job record not found' });

  let errors = [];
  try {
    errors = JSON.parse(job.errors_json || '[]');
  } catch (e) {}

  let csv = 'Row Number,Reason,Data\n';
  errors.forEach(e => {
    csv += `"${e.row}","${e.reason}","${JSON.stringify(e.data).replace(/"/g, '""')}"\n`;
  });

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="import-errors-${job.id}.csv"`);
  res.send(csv);
});

// ==========================================
// 3. CUSTOMER EXPORT (CSV / FILTERED)
// ==========================================
router.get('/export', (req, res) => {
  const orgId = req.organizationId;
  const { is_archived = '0', search, status, health_score, channel, tag_id, ids } = req.query;

  let query = `
    SELECT c.*, 
      GROUP_CONCAT(t.name) as tag_names
    FROM customers c
    LEFT JOIN customer_tags ct ON c.id = ct.customer_id
    LEFT JOIN tags t ON ct.tag_id = t.id
    WHERE c.organization_id = ? AND c.is_archived = ?
  `;
  const params = [orgId, parseInt(is_archived, 10)];

  if (ids) {
    const idList = ids.split(',').map(i => i.trim()).filter(Boolean);
    if (idList.length > 0) {
      query += ` AND c.id IN (${idList.map(() => '?').join(',')})`;
      params.push(...idList);
    }
  }

  if (search && search.trim()) {
    query += ` AND (c.name LIKE ? OR c.phone LIKE ? OR c.email LIKE ? OR c.company LIKE ? OR c.city LIKE ?)`;
    const s = `%${search.trim()}%`;
    params.push(s, s, s, s, s);
  }

  if (status && status !== 'all') {
    query += ` AND c.status = ?`;
    params.push(status);
  }

  if (health_score && health_score !== 'all') {
    query += ` AND c.health_score = ?`;
    params.push(health_score);
  }

  if (channel && channel !== 'all') {
    query += ` AND c.preferred_channel = ?`;
    params.push(channel);
  }

  if (tag_id && tag_id !== 'all') {
    query += ` AND ct.tag_id = ?`;
    params.push(tag_id);
  }

  query += ` GROUP BY c.id ORDER BY c.created_at DESC`;

  const customers = db.prepare(query).all(...params);

  let csv = 'ID,External ID,Name,Phone,WhatsApp Phone,Email,Company,City,State,Country,Postal Code,Status,Health Score,Preferred Channel,WhatsApp Consent,Email Consent,SMS Consent,Total Spend,Total Orders,Tags,Owner,Source,Created At\n';
  customers.forEach(c => {
    csv += `"${c.id}","${c.external_id || ''}","${c.name}","${c.phone}","${c.whatsapp_phone || c.phone}","${c.email || ''}","${c.company || ''}","${c.city || ''}","${c.state || ''}","${c.country || ''}","${c.postal_code || ''}","${c.status}","${c.health_score}","${c.preferred_channel}","${c.consent_whatsapp ? 'Yes' : 'No'}","${c.consent_email ? 'Yes' : 'No'}","${c.consent_sms ? 'Yes' : 'No'}","${c.total_spend || 0}","${c.total_orders || 0}","${c.tag_names || ''}","${c.owner_name || ''}","${c.source || ''}","${c.created_at}"\n`;
  });

  logAudit(req, 'EXPORT', 'CUSTOMERS', null, `Exported ${customers.length} customer records to CSV`);

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="customers-export-${Date.now()}.csv"`);
  res.send(csv);
});

// ==========================================
// 4. LIST CUSTOMERS WITH ADVANCED SEARCH & FILTERING
// ==========================================
router.get('/', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const {
    search, status, health_score, preferred_channel, tag_id, is_archived = '0',
    client_id, organization_id,
    page = 1, limit = 20, sort_by = 'created_at', sort_dir = 'DESC'
  } = req.query;

  const allowedSortCols = ['name', 'created_at', 'total_spend', 'total_orders', 'last_purchase_at', 'health_score', 'status'];
  const sortCol = allowedSortCols.includes(sort_by) ? sort_by : 'created_at';
  const sortDirection = sort_dir.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  // Strict tenant scoping: normal users are locked to req.organizationId
  let filterOrgId = orgId;
  if (isSuper) {
    if (client_id && client_id !== 'all') filterOrgId = client_id;
    else if (organization_id && organization_id !== 'all') filterOrgId = organization_id;
    else if (client_id === 'all' || organization_id === 'all') filterOrgId = null;
  }

  let query = `
    SELECT c.*, 
      o.name as client_name,
      o.slug as client_slug,
      GROUP_CONCAT(t.name) as tag_names,
      GROUP_CONCAT(t.color) as tag_colors
    FROM customers c
    LEFT JOIN organizations o ON c.organization_id = o.id
    LEFT JOIN customer_tags ct ON c.id = ct.customer_id
    LEFT JOIN tags t ON ct.tag_id = t.id
    WHERE c.is_archived = ?
  `;
  const params = [parseInt(is_archived, 10)];

  if (filterOrgId) {
    query += ` AND c.organization_id = ?`;
    params.push(filterOrgId);
  }

  if (search && search.trim()) {
    query += ` AND (c.name LIKE ? OR c.phone LIKE ? OR c.whatsapp_phone LIKE ? OR c.email LIKE ? OR c.company LIKE ? OR c.city LIKE ? OR c.external_id LIKE ?)`;
    const s = `%${search.trim()}%`;
    params.push(s, s, s, s, s, s, s);
  }

  if (status && status !== 'all') {
    query += ` AND c.status = ?`;
    params.push(status);
  }

  if (health_score && health_score !== 'all') {
    query += ` AND c.health_score = ?`;
    params.push(health_score);
  }

  if (preferred_channel && preferred_channel !== 'all') {
    query += ` AND c.preferred_channel = ?`;
    params.push(preferred_channel);
  }

  if (tag_id && tag_id !== 'all') {
    query += ` AND ct.tag_id = ?`;
    params.push(tag_id);
  }

  query += ` GROUP BY c.id ORDER BY c.${sortCol} ${sortDirection}`;

  const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);
  query += ` LIMIT ? OFFSET ?`;
  params.push(parseInt(limit, 10), offset);

  const customers = db.prepare(query).all(...params);

  // Total Count Query
  let countQuery = `
    SELECT COUNT(DISTINCT c.id) as total 
    FROM customers c 
    LEFT JOIN customer_tags ct ON c.id = ct.customer_id
    WHERE c.is_archived = ?
  `;
  const countParams = [parseInt(is_archived, 10)];

  if (filterOrgId) {
    countQuery += ` AND c.organization_id = ?`;
    countParams.push(filterOrgId);
  }

  if (search && search.trim()) {
    countQuery += ` AND (c.name LIKE ? OR c.phone LIKE ? OR c.whatsapp_phone LIKE ? OR c.email LIKE ? OR c.company LIKE ? OR c.city LIKE ? OR c.external_id LIKE ?)`;
    const s = `%${search.trim()}%`;
    countParams.push(s, s, s, s, s, s, s);
  }
  if (status && status !== 'all') {
    countQuery += ` AND c.status = ?`;
    countParams.push(status);
  }
  if (health_score && health_score !== 'all') {
    countQuery += ` AND c.health_score = ?`;
    countParams.push(health_score);
  }
  if (preferred_channel && preferred_channel !== 'all') {
    countQuery += ` AND c.preferred_channel = ?`;
    countParams.push(preferred_channel);
  }
  if (tag_id && tag_id !== 'all') {
    countQuery += ` AND ct.tag_id = ?`;
    countParams.push(tag_id);
  }

  const countResult = db.prepare(countQuery).get(...countParams);

  res.json({
    success: true,
    data: customers,
    pagination: {
      total: countResult ? countResult.total : 0,
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
      totalPages: Math.ceil((countResult ? countResult.total : 0) / parseInt(limit, 10))
    }
  });
});

// ==========================================
// 5. GET SINGLE CUSTOMER 360 PROFILE
// ==========================================
router.get('/:id', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const cust = isSuper
    ? db.prepare('SELECT c.*, o.name as client_name FROM customers c LEFT JOIN organizations o ON c.organization_id = o.id WHERE c.id = ?').get(req.params.id)
    : db.prepare('SELECT c.*, o.name as client_name FROM customers c LEFT JOIN organizations o ON c.organization_id = o.id WHERE c.id = ? AND c.organization_id = ?').get(req.params.id, orgId);

  if (!cust) {
    return res.status(404).json({ success: false, error: 'Customer not found or access denied' });
  }

  const targetOrgId = cust.organization_id;

  const tags = db.prepare(`
    SELECT t.* FROM tags t
    JOIN customer_tags ct ON t.id = ct.tag_id
    WHERE ct.customer_id = ?
  `).all(cust.id);

  const orders = db.prepare('SELECT * FROM orders WHERE customer_id = ? AND organization_id = ? ORDER BY created_at DESC').all(cust.id, targetOrgId);
  const ordersWithItems = orders.map(o => {
    const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(o.id);
    return { ...o, items };
  });

  const conversations = db.prepare('SELECT * FROM conversations WHERE customer_id = ? AND organization_id = ? ORDER BY last_message_at DESC').all(cust.id, targetOrgId);
  const notes = db.prepare('SELECT * FROM notes WHERE customer_id = ? AND organization_id = ? ORDER BY created_at DESC').all(cust.id, targetOrgId);
  const tasks = db.prepare('SELECT * FROM tasks WHERE customer_id = ? AND organization_id = ? ORDER BY created_at DESC').all(cust.id, targetOrgId);
  const customFields = db.prepare('SELECT * FROM custom_field_definitions WHERE organization_id = ?').all(targetOrgId);

  let parsedCustomValues = {};
  try {
    parsedCustomValues = cust.custom_fields_json ? JSON.parse(cust.custom_fields_json) : {};
  } catch (e) {}

  const timeline = [];
  orders.forEach(o => {
    timeline.push({
      type: 'order',
      title: `Order ${o.order_number} placed`,
      detail: `Amount: ₹${(o.total_amount || 0).toLocaleString()} • Status: ${o.status}`,
      date: o.created_at
    });
  });

  notes.forEach(n => {
    timeline.push({
      type: 'note',
      title: `Note by ${n.author_name}`,
      detail: n.content,
      date: n.created_at
    });
  });

  timeline.push({
    type: 'customer',
    title: `Customer record created (${cust.source || 'manual'})`,
    detail: `Owner: ${cust.owner_name || 'Unassigned'} • Channel: ${cust.preferred_channel}`,
    date: cust.created_at
  });

  timeline.sort((a, b) => new Date(b.date) - new Date(a.date));

  res.json({
    success: true,
    data: {
      ...cust,
      custom_values: parsedCustomValues,
      available_custom_fields: customFields,
      tags,
      orders: ordersWithItems,
      conversations,
      notes,
      tasks,
      timeline,
      commercial_metrics: {
        total_spend: cust.total_spend || 0,
        total_orders: cust.total_orders || 0,
        average_order_value: cust.average_order_value || 0,
        first_purchase_at: cust.first_purchase_at,
        last_purchase_at: cust.last_purchase_at,
        health_score: cust.health_score
      }
    }
  });
});

// ==========================================
// 6. CREATE CUSTOMER
// ==========================================
router.post('/', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const {
    name, first_name, last_name, phone, whatsapp_phone, email, company,
    address, city, state, country = 'India', postal_code, date_of_birth, gender,
    status = 'Customer', health_score = 'Healthy', preferred_channel = 'whatsapp',
    preferred_language = 'en', consent_marketing = true, consent_whatsapp = true,
    consent_email = true, consent_sms = false, external_id, source = 'manual',
    custom_fields = {}, owner_name, owner_user_id,
    organization_id, client_id
  } = req.body;

  // Strict tenant scoping
  const targetOrgId = (isSuper && (organization_id || client_id)) ? (organization_id || client_id) : orgId;

  if (!phone || !phone.trim()) {
    return res.status(400).json({ success: false, error: 'Phone number is required' });
  }

  const finalName = name ? name.trim() : (`${first_name || ''} ${last_name || ''}`.trim() || `Customer ${phone}`);

  // Duplicate Check within tenant
  const existing = db.prepare(`
    SELECT id, name FROM customers 
    WHERE organization_id = ? AND (phone = ? OR (whatsapp_phone IS NOT NULL AND whatsapp_phone = ?))
  `).get(targetOrgId, phone.trim(), (whatsapp_phone || phone).trim());

  if (existing) {
    return res.status(409).json({
      success: false,
      error: `Customer with phone '${phone}' already exists (${existing.name})`,
      existingId: existing.id
    });
  }

  const id = genId('cust');
  const now = new Date().toISOString();

  try {
    db.prepare(`
      INSERT INTO customers (
        id, organization_id, name, first_name, last_name, phone, whatsapp_phone,
        email, company, address, city, state, country, postal_code,
        date_of_birth, gender, status, health_score, preferred_channel, preferred_language,
        consent_marketing, consent_whatsapp, consent_email, consent_sms,
        external_id, source, custom_fields_json, owner_name, owner_user_id,
        created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?
      )
    `).run(
      id, targetOrgId, finalName, first_name || null, last_name || null, phone.trim(),
      whatsapp_phone ? whatsapp_phone.trim() : phone.trim(),
      email ? email.trim() : null, company ? company.trim() : null,
      address || null, city || null, state || null, country, postal_code || null,
      date_of_birth || null, gender || null, status, health_score, preferred_channel, preferred_language,
      consent_marketing ? 1 : 0, consent_whatsapp ? 1 : 0, consent_email ? 1 : 0, consent_sms ? 1 : 0,
      external_id || null, source, JSON.stringify(custom_fields),
      owner_name || (req.user?.name || null), owner_user_id || (req.user?.id || null),
      now, now
    );

    logAudit(req, 'CREATE', 'CUSTOMER', id, `Created customer record for ${finalName} (${phone})`);

    res.status(201).json({ success: true, message: 'Customer created successfully', id });
  } catch (err) {
    sendSafeError(res, err, 'Failed to create customer', 500);
  }
});

// ==========================================
// 7. EDIT CUSTOMER
// ==========================================
router.put('/:id', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const cust = isSuper
    ? db.prepare('SELECT * FROM customers WHERE id = ?').get(req.params.id)
    : db.prepare('SELECT * FROM customers WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);

  if (!cust) return res.status(404).json({ success: false, error: 'Customer not found or access denied' });

  const {
    name, first_name, last_name, phone, whatsapp_phone, email, company,
    address, city, state, country, postal_code, date_of_birth, gender,
    status, health_score, preferred_channel, preferred_language,
    consent_marketing, consent_whatsapp, consent_email, consent_sms,
    external_id, custom_fields, owner_name, owner_user_id, organization_id, client_id
  } = req.body;

  const targetOrgId = (isSuper && (organization_id || client_id)) ? (organization_id || client_id) : cust.organization_id;
  const now = new Date().toISOString();

  let finalCustomFields = cust.custom_fields_json;
  if (custom_fields !== undefined) {
    finalCustomFields = typeof custom_fields === 'object' ? JSON.stringify(custom_fields) : custom_fields;
  }

  try {
    db.prepare(`
      UPDATE customers SET 
        organization_id = COALESCE(?, organization_id),
        name = COALESCE(?, name),
        first_name = COALESCE(?, first_name),
        last_name = COALESCE(?, last_name),
        phone = COALESCE(?, phone),
        whatsapp_phone = COALESCE(?, whatsapp_phone),
        email = ?,
        company = ?,
        address = ?,
        city = ?,
        state = ?,
        country = COALESCE(?, country),
        postal_code = ?,
        date_of_birth = ?,
        gender = ?,
        status = COALESCE(?, status),
        health_score = COALESCE(?, health_score),
        preferred_channel = COALESCE(?, preferred_channel),
        preferred_language = COALESCE(?, preferred_language),
        consent_marketing = COALESCE(?, consent_marketing),
        consent_whatsapp = COALESCE(?, consent_whatsapp),
        consent_email = COALESCE(?, consent_email),
        consent_sms = COALESCE(?, consent_sms),
        external_id = ?,
        custom_fields_json = ?,
        owner_name = COALESCE(?, owner_name),
        owner_user_id = COALESCE(?, owner_user_id),
        updated_at = ?
      WHERE id = ? AND organization_id = ?
    `).run(
      targetOrgId || null,
      name || null, first_name || null, last_name || null, phone || null, whatsapp_phone || null,
      email !== undefined ? (email ? email.trim() : null) : cust.email,
      company !== undefined ? (company ? company.trim() : null) : cust.company,
      address !== undefined ? address : cust.address,
      city !== undefined ? city : cust.city,
      state !== undefined ? state : cust.state,
      country || cust.country,
      postal_code !== undefined ? postal_code : cust.postal_code,
      date_of_birth !== undefined ? date_of_birth : cust.date_of_birth,
      gender !== undefined ? gender : cust.gender,
      status || cust.status,
      health_score || cust.health_score,
      preferred_channel || cust.preferred_channel,
      preferred_language || cust.preferred_language,
      consent_marketing !== undefined ? (consent_marketing ? 1 : 0) : cust.consent_marketing,
      consent_whatsapp !== undefined ? (consent_whatsapp ? 1 : 0) : cust.consent_whatsapp,
      consent_email !== undefined ? (consent_email ? 1 : 0) : cust.consent_email,
      consent_sms !== undefined ? (consent_sms ? 1 : 0) : cust.consent_sms,
      external_id !== undefined ? external_id : cust.external_id,
      finalCustomFields,
      owner_name !== undefined ? owner_name : cust.owner_name,
      owner_user_id !== undefined ? owner_user_id : cust.owner_user_id,
      now,
      cust.id,
      cust.organization_id
    );

    logAudit(req, 'UPDATE', 'CUSTOMER', cust.id, `Updated details for customer ${name || cust.name}`);

    res.json({ success: true, message: 'Customer updated successfully' });
  } catch (err) {
    sendSafeError(res, err, 'Failed to update customer', 500);
  }
});

// ==========================================
// 8. MERGE DUPLICATES (Strict Tenant Scoping)
// ==========================================
router.post('/merge', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const { masterId, duplicateId, fields = {} } = req.body;

  if (!masterId || !duplicateId || masterId === duplicateId) {
    return res.status(400).json({ success: false, error: 'Valid masterId and distinct duplicateId are required' });
  }

  const master = isSuper
    ? db.prepare('SELECT * FROM customers WHERE id = ?').get(masterId)
    : db.prepare('SELECT * FROM customers WHERE id = ? AND organization_id = ?').get(masterId, orgId);
  const duplicate = isSuper
    ? db.prepare('SELECT * FROM customers WHERE id = ?').get(duplicateId)
    : db.prepare('SELECT * FROM customers WHERE id = ? AND organization_id = ?').get(duplicateId, orgId);

  if (!master || !duplicate || master.organization_id !== duplicate.organization_id) {
    return res.status(404).json({ success: false, error: 'One or both customer records not found in the same organization' });
  }

  const targetOrgId = master.organization_id;

  try {
    db.prepare('UPDATE orders SET customer_id = ? WHERE customer_id = ? AND organization_id = ?').run(master.id, duplicate.id, targetOrgId);
    db.prepare('UPDATE conversations SET customer_id = ? WHERE customer_id = ? AND organization_id = ?').run(master.id, duplicate.id, targetOrgId);
    db.prepare('UPDATE notes SET customer_id = ? WHERE customer_id = ? AND organization_id = ?').run(master.id, duplicate.id, targetOrgId);
    db.prepare('UPDATE tasks SET customer_id = ? WHERE customer_id = ? AND organization_id = ?').run(master.id, duplicate.id, targetOrgId);

    const dupTags = db.prepare('SELECT tag_id FROM customer_tags WHERE customer_id = ?').all(duplicate.id);
    const insertTag = db.prepare('INSERT OR IGNORE INTO customer_tags (customer_id, tag_id) VALUES (?, ?)');
    dupTags.forEach(t => insertTag.run(master.id, t.tag_id));
    db.prepare('DELETE FROM customer_tags WHERE customer_id = ?').run(duplicate.id);

    const newTotalOrders = (master.total_orders || 0) + (duplicate.total_orders || 0);
    const newTotalSpend = (master.total_spend || 0) + (duplicate.total_spend || 0);
    const newAOV = newTotalOrders > 0 ? newTotalSpend / newTotalOrders : 0;

    db.prepare(`
      UPDATE customers SET 
        name = ?,
        email = ?,
        company = ?,
        address = ?,
        city = ?,
        status = ?,
        preferred_channel = ?,
        total_orders = ?, 
        total_spend = ?, 
        average_order_value = ?,
        notes_count = notes_count + ?,
        updated_at = ?
      WHERE id = ? AND organization_id = ?
    `).run(
      fields.name || master.name,
      fields.email !== undefined ? fields.email : (master.email || duplicate.email),
      fields.company !== undefined ? fields.company : (master.company || duplicate.company),
      fields.address !== undefined ? fields.address : (master.address || duplicate.address),
      fields.city !== undefined ? fields.city : (master.city || duplicate.city),
      fields.status || master.status,
      fields.preferred_channel || master.preferred_channel,
      newTotalOrders, newTotalSpend, newAOV,
      duplicate.notes_count || 0,
      new Date().toISOString(),
      master.id,
      targetOrgId
    );

    db.prepare('DELETE FROM customers WHERE id = ? AND organization_id = ?').run(duplicate.id, targetOrgId);

    logAudit(req, 'MERGE', 'CUSTOMER', master.id, `Merged duplicate customer ${duplicate.name} (${duplicate.id}) into ${master.name}`);

    res.json({ success: true, message: `Successfully merged records into ${master.name}`, masterId: master.id });
  } catch (err) {
    sendSafeError(res, err, 'Failed to merge customer records', 500);
  }
});

// ==========================================
// 9. BULK ACTIONS (Strict Tenant Scoping)
// ==========================================
router.post('/bulk', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const { action, ids, value } = req.body;

  if (!action || !Array.isArray(ids) || ids.length === 0 || ids.length > 500 || ids.some(id => typeof id !== 'string' || !id.trim())) {
    return res.status(400).json({ success: false, error: 'Action and 1–500 valid customer IDs are required' });
  }

  const placeholders = ids.map(() => '?').join(',');

  try {
    if (action === 'archive') {
      if (isSuper) {
        db.prepare(`UPDATE customers SET is_archived = 1, updated_at = ? WHERE id IN (${placeholders})`).run(new Date().toISOString(), ...ids);
      } else {
        db.prepare(`UPDATE customers SET is_archived = 1, updated_at = ? WHERE organization_id = ? AND id IN (${placeholders})`).run(new Date().toISOString(), orgId, ...ids);
      }
      logAudit(req, 'BULK_ARCHIVE', 'CUSTOMER', null, `Bulk archived ${ids.length} customers`);
    } else if (action === 'restore') {
      if (isSuper) {
        db.prepare(`UPDATE customers SET is_archived = 0, updated_at = ? WHERE id IN (${placeholders})`).run(new Date().toISOString(), ...ids);
      } else {
        db.prepare(`UPDATE customers SET is_archived = 0, updated_at = ? WHERE organization_id = ? AND id IN (${placeholders})`).run(new Date().toISOString(), orgId, ...ids);
      }
      logAudit(req, 'BULK_RESTORE', 'CUSTOMER', null, `Bulk restored ${ids.length} customers`);
    } else if (action === 'delete') {
      if (isSuper) {
        db.prepare(`DELETE FROM customers WHERE id IN (${placeholders})`).run(...ids);
      } else {
        db.prepare(`DELETE FROM customers WHERE organization_id = ? AND id IN (${placeholders})`).run(orgId, ...ids);
      }
      logAudit(req, 'BULK_DELETE', 'CUSTOMER', null, `Bulk deleted ${ids.length} customers`);
    } else if (action === 'tag' && value) {
      let tag = db.prepare('SELECT id FROM tags WHERE (id = ? OR name = ?) AND organization_id = ?').get(value, String(value).trim(), orgId);
      if (!tag) {
        const tagId = genId('tag');
        db.prepare('INSERT INTO tags (id, organization_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)').run(tagId, orgId, String(value).trim(), '#2563eb', new Date().toISOString());
        tag = { id: tagId };
      }
      // Strictly verify customer ownership before attaching tags (prevents cross-tenant tag injection)
      const allowedRows = isSuper
        ? db.prepare(`SELECT id FROM customers WHERE id IN (${placeholders})`).all(...ids)
        : db.prepare(`SELECT id FROM customers WHERE organization_id = ? AND id IN (${placeholders})`).all(orgId, ...ids);
      const insertTag = db.prepare('INSERT OR IGNORE INTO customer_tags (customer_id, tag_id) VALUES (?, ?)');
      allowedRows.forEach(row => insertTag.run(row.id, tag.id));
      logAudit(req, 'BULK_TAG', 'CUSTOMER', null, `Added tag '${value}' to ${allowedRows.length} customers`);
    } else if (action === 'assign_owner' && value) {
      if (isSuper) {
        db.prepare(`UPDATE customers SET owner_name = ?, updated_at = ? WHERE id IN (${placeholders})`).run(value, new Date().toISOString(), ...ids);
      } else {
        db.prepare(`UPDATE customers SET owner_name = ?, updated_at = ? WHERE organization_id = ? AND id IN (${placeholders})`).run(value, new Date().toISOString(), orgId, ...ids);
      }
      logAudit(req, 'BULK_ASSIGN_OWNER', 'CUSTOMER', null, `Assigned owner ${value} to ${ids.length} customers`);
    }

    res.json({ success: true, message: `Bulk action '${action}' applied to ${ids.length} records` });
  } catch (err) {
    sendSafeError(res, err, 'Bulk action failed', 500);
  }
});

// ==========================================
// 10. TAGS, NOTES, ARCHIVE, DELETE
// ==========================================
router.post('/:id/tags', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const { name, color = '#2563eb' } = req.body;

  if (!name || !name.trim()) return res.status(400).json({ success: false, error: 'Tag name is required' });

  const cust = isSuper
    ? db.prepare('SELECT id, name, organization_id FROM customers WHERE id = ?').get(req.params.id)
    : db.prepare('SELECT id, name, organization_id FROM customers WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!cust) return res.status(404).json({ success: false, error: 'Customer not found or access denied' });

  const targetOrgId = cust.organization_id;
  let tag = db.prepare('SELECT id FROM tags WHERE name = ? AND organization_id = ?').get(name.trim(), targetOrgId);
  if (!tag) {
    const tagId = genId('tag');
    db.prepare('INSERT INTO tags (id, organization_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)').run(tagId, targetOrgId, name.trim(), color, new Date().toISOString());
    tag = { id: tagId };
  }

  db.prepare('INSERT OR IGNORE INTO customer_tags (customer_id, tag_id) VALUES (?, ?)').run(cust.id, tag.id);
  logAudit(req, 'ADD_TAG', 'CUSTOMER', cust.id, `Added tag '${name}' to customer ${cust.name}`);

  res.json({ success: true, message: `Tag '${name}' added to customer` });
});

router.post('/:id/assign', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const { owner_name, owner_user_id } = req.body;

  const cust = isSuper
    ? db.prepare('SELECT id, name, organization_id FROM customers WHERE id = ?').get(req.params.id)
    : db.prepare('SELECT id, name, organization_id FROM customers WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!cust) return res.status(404).json({ success: false, error: 'Customer not found or access denied' });

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE customers SET 
      owner_name = ?, 
      owner_user_id = ?,
      updated_at = ?
    WHERE id = ? AND organization_id = ?
  `).run(owner_name || null, owner_user_id || null, now, cust.id, cust.organization_id);

  logAudit(req, 'ASSIGN_OWNER', 'CUSTOMER', cust.id, `Assigned owner '${owner_name || 'Unassigned'}' to customer ${cust.name}`);

  res.json({ success: true, message: `Owner assigned to ${cust.name}`, owner_name });
});

router.delete('/:id/tags/:tagId', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const cust = isSuper
    ? db.prepare('SELECT id, name, organization_id FROM customers WHERE id = ?').get(req.params.id)
    : db.prepare('SELECT id, name, organization_id FROM customers WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!cust) return res.status(404).json({ success: false, error: 'Customer not found or access denied' });

  db.prepare('DELETE FROM customer_tags WHERE customer_id = ? AND tag_id = ?').run(cust.id, req.params.tagId);
  logAudit(req, 'REMOVE_TAG', 'CUSTOMER', cust.id, `Removed tag from customer ${cust.name}`);

  res.json({ success: true, message: 'Tag removed successfully' });
});

router.post('/:id/notes', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const { content } = req.body;
  if (!content || !content.trim()) return res.status(400).json({ success: false, error: 'Note content is required' });

  const cust = isSuper
    ? db.prepare('SELECT id, name, organization_id FROM customers WHERE id = ?').get(req.params.id)
    : db.prepare('SELECT id, name, organization_id FROM customers WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!cust) return res.status(404).json({ success: false, error: 'Customer not found or access denied' });

  const targetOrgId = cust.organization_id;
  const id = genId('note');
  const now = new Date().toISOString();
  const author = req.user ? req.user.name : 'Team Agent';

  db.prepare('INSERT INTO notes (id, organization_id, customer_id, author_name, content, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, targetOrgId, cust.id, author, content.trim(), now);
  db.prepare('UPDATE customers SET notes_count = notes_count + 1, updated_at = ? WHERE id = ? AND organization_id = ?').run(now, cust.id, targetOrgId);

  logAudit(req, 'CREATE', 'NOTE', id, `Added note to customer ${cust.name}`);

  res.json({ success: true, message: 'Note added successfully', id });
});

router.post('/:id/archive', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const cust = isSuper
    ? db.prepare('SELECT * FROM customers WHERE id = ?').get(req.params.id)
    : db.prepare('SELECT * FROM customers WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!cust) return res.status(404).json({ success: false, error: 'Customer not found or access denied' });

  const newStatus = cust.is_archived ? 0 : 1;
  db.prepare('UPDATE customers SET is_archived = ?, updated_at = ? WHERE id = ? AND organization_id = ?').run(newStatus, new Date().toISOString(), cust.id, cust.organization_id);

  logAudit(req, newStatus ? 'ARCHIVE' : 'RESTORE', 'CUSTOMER', cust.id, `${newStatus ? 'Archived' : 'Restored'} customer ${cust.name}`);

  res.json({ success: true, message: `Customer ${newStatus ? 'archived' : 'restored'} successfully`, is_archived: newStatus });
});

router.delete('/:id', (req, res) => {
  const orgId = req.organizationId;
  const isSuper = req.isSuperAdmin;
  const cust = isSuper
    ? db.prepare('SELECT id, name, organization_id FROM customers WHERE id = ?').get(req.params.id)
    : db.prepare('SELECT id, name, organization_id FROM customers WHERE id = ? AND organization_id = ?').get(req.params.id, orgId);
  if (!cust) return res.status(404).json({ success: false, error: 'Customer not found or access denied' });

  db.prepare('DELETE FROM customers WHERE id = ? AND organization_id = ?').run(cust.id, cust.organization_id);
  logAudit(req, 'DELETE', 'CUSTOMER', cust.id, `Deleted customer ${cust.name}`);

  res.json({ success: true, message: 'Customer deleted successfully' });
});

module.exports = router;
