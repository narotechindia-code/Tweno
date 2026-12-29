const { randomUUID } = require('crypto');

/**
 * Generate a collision-resistant unique ID with a specified prefix.
 * @param {string} prefix - The prefix for the ID (e.g. 'cust', 'run', 'msg', 'conv', 'job')
 * @returns {string} - Unique identifier (e.g. 'cust-a1b2c3d4e5f6')
 */
function genId(prefix = 'id') {
  return `${prefix}-${randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

module.exports = {
  genId
};
