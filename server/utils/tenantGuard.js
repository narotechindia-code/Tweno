// TWENO — MULTI-TENANT ISOLATION GUARDIAN & REPOSITORY HELPER
// ENFORCES STRICT SERVER-SIDE TENANT OWNERSHIP ON ALL READS, WRITES, AND DELETES

const db = require('../database/db');

class TenantSecurityError extends Error {
  constructor(message = 'Resource not found or cross-tenant access denied', statusCode = 404) {
    super(message);
    this.name = 'TenantSecurityError';
    this.statusCode = statusCode;
  }
}

/**
 * Finds a single record ensuring it belongs to the given organization.
 * Returns null or the record. Never leaks cross-tenant existence.
 */
function findTenantRecord(table, id, orgId, columns = '*') {
  if (!table || !id || !orgId) return undefined;
  const colList = Array.isArray(columns) ? columns.join(', ') : columns;
  return db.prepare(`SELECT ${colList} FROM ${table} WHERE id = ? AND organization_id = ?`).get(id, orgId);
}

/**
 * Asserts that a record exists and belongs to the given organization.
 * Throws TenantSecurityError (404) if not found or organization mismatch.
 */
function assertTenantOwnership(table, id, orgId, isSuper = false) {
  if (isSuper) {
    const record = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
    if (!record) throw new TenantSecurityError(`${table.slice(0, -1)} not found`);
    return record;
  }
  const record = findTenantRecord(table, id, orgId);
  if (!record) {
    throw new TenantSecurityError(`${table.slice(0, -1)} not found`);
  }
  return record;
}

/**
 * Deletes a record strictly scoped to organization_id.
 * Returns true if row was deleted, false otherwise.
 */
function safeTenantDelete(table, id, orgId) {
  if (!table || !id || !orgId) return false;
  const result = db.prepare(`DELETE FROM ${table} WHERE id = ? AND organization_id = ?`).run(id, orgId);
  return result.changes > 0;
}

/**
 * Validates that an array of child resource IDs all belong to the specified organization.
 */
function assertAllBelongToOrg(table, ids, orgId) {
  if (!Array.isArray(ids) || ids.length === 0) return true;
  const placeholders = ids.map(() => '?').join(',');
  const count = db.prepare(`SELECT COUNT(*) as c FROM ${table} WHERE organization_id = ? AND id IN (${placeholders})`).get(orgId, ...ids)?.c || 0;
  if (count !== ids.length) {
    throw new TenantSecurityError('One or more selected resources do not belong to your organization');
  }
  return true;
}

module.exports = {
  TenantSecurityError,
  findTenantRecord,
  assertTenantOwnership,
  safeTenantDelete,
  assertAllBelongToOrg
};
