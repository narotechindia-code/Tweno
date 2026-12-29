/**
 * TWENO BOT ENTERPRISE CRM — ASSET CACHE BUSTING UTILITY
 * Stamps all script and stylesheet links in public HTML files with a fresh timestamp query param.
 */

const fs = require('fs');
const path = require('path');

const rootDir = path.join(__dirname, '..');
const htmlFiles = [
  path.join(rootDir, 'public', 'index.html'),
  path.join(rootDir, 'public', 'login.html'),
  path.join(rootDir, 'public', 'marketing', 'index.html')
];

const versionTag = Date.now().toString(36);
let totalReplacements = 0;

console.log(`[Cache Buster] Generating fresh asset version: ?v=${versionTag}`);

htmlFiles.forEach(file => {
  if (!fs.existsSync(file)) return;

  let content = fs.readFileSync(file, 'utf8');
  let fileReplacements = 0;

  // 1. Script tags: src="/scripts/...(?:\?v=...)?"
  content = content.replace(/(src=["']\/scripts\/[^"']+?)(?:\?v=[^"']*)?(["'])/g, (match, prefix, suffix) => {
    fileReplacements++;
    return `${prefix}?v=${versionTag}${suffix}`;
  });

  // 2. Style tags: href="/styles/...(?:\?v=...)?"
  content = content.replace(/(href=["']\/(?:styles|marketing\/styles)\/[^"']+?)(?:\?v=[^"']*)?(["'])/g, (match, prefix, suffix) => {
    fileReplacements++;
    return `${prefix}?v=${versionTag}${suffix}`;
  });

  // 3. Marketing scripts: src="/marketing/scripts/...(?:\?v=...)?"
  content = content.replace(/(src=["']\/marketing\/scripts\/[^"']+?)(?:\?v=[^"']*)?(["'])/g, (match, prefix, suffix) => {
    fileReplacements++;
    return `${prefix}?v=${versionTag}${suffix}`;
  });

  fs.writeFileSync(file, content, 'utf8');
  totalReplacements += fileReplacements;
  console.log(`  ? Updated ${path.relative(rootDir, file)} (${fileReplacements} asset links stamped)`);
});

console.log(`[Cache Buster] Successfully updated ${totalReplacements} asset links with version ${versionTag}`);
