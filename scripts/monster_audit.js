const fs = require('fs');
const path = require('path');

console.log('====================================================');
console.log('TWENO ENTERPRISE DEEP MONSTER AUDIT & SCANNER');
console.log('====================================================\n');

const appJs = fs.readFileSync('public/scripts/app.js', 'utf8');

// 1. Scan Method Definitions in AppRouter
const lines = appJs.split('\n');
const methodDefs = new Set();
lines.forEach((line, idx) => {
  const m = line.match(/^\s*(?:async\s+)?([a-zA-Z0-9_$]+)\s*\([^)]*\)\s*\{/);
  if (m) {
    methodDefs.add(m[1]);
  }
});

console.log(`[1] Scanned AppRouter methods: ${methodDefs.size} methods defined.`);

// 2. Scan All router calls & onclick bindings
const calls = new Set();
const callMatches = appJs.matchAll(/(?:window\.router|this)\.([a-zA-Z0-9_$]+)\s*\(/g);
for (const match of callMatches) {
  calls.add(match[1]);
}

const specialBuiltins = new Set([
  'constructor', 'setTimeout', 'setInterval', 'clearInterval', 'clearTimeout',
  'fetch', 'alert', 'confirm', 'prompt', 'addEventListener', 'removeEventListener',
  'dispatchEvent', 'closest', 'match', 'test', 'replace', 'trim', 'toLowerCase',
  'toUpperCase', 'split', 'slice', 'join', 'padStart', 'charAt', 'filter', 'map',
  'forEach', 'includes', 'startsWith', 'endsWith', 'push', 'pop', 'shift', 'unshift',
  'reduce', 'some', 'every', 'find', 'findIndex', 'concat', 'reverse', 'sort', 'querySelectorAll',
  'querySelector', 'getElementById', 'getElementsByClassName', 'open', 'close', 'show', 'hide',
  'add', 'remove', 'toggle', 'contains', 'scrollIntoView', 'scrollTo', 'focus', 'blur',
  'preventDefault', 'stopPropagation', 'setAttribute', 'getAttribute', 'removeAttribute', 'hasAttribute'
]);

const missingMethods = [];
calls.forEach(fn => {
  if (!methodDefs.has(fn) && !specialBuiltins.has(fn)) {
    missingMethods.push(fn);
  }
});

console.log(`[2] Total method call invocations: ${calls.size}.`);
console.log(`[2] Missing / Ghost Methods: ${JSON.stringify(missingMethods)}`);

// 3. Scan All HTML and Modal Templates for inline onclick references
const onclickRegex = /onclick=["']([^"']+)["']/g;
const allOnclicks = [];
let match;
while ((match = onclickRegex.exec(appJs)) !== null) {
  allOnclicks.push(match[1]);
}

// Check index.html onclicks
const indexHtml = fs.readFileSync('public/index.html', 'utf8');
while ((match = onclickRegex.exec(indexHtml)) !== null) {
  allOnclicks.push(match[1]);
}

console.log(`[3] Scanned ${allOnclicks.length} inline onclick attributes across HTML & templates.`);
const brokenOnclicks = [];
allOnclicks.forEach(expr => {
  const m = expr.match(/(?:window\.router\.)?([a-zA-Z0-9_$]+)\s*\(/);
  if (m) {
    const fn = m[1];
    if (!methodDefs.has(fn) && !specialBuiltins.has(fn) && !fn.startsWith('event.')) {
      brokenOnclicks.push({ expr, fn });
    }
  }
});

console.log(`[3] Broken Onclicks: ${JSON.stringify(brokenOnclicks)}`);

// 4. Scan Sub-Sidebar navigation paths vs Router routes
const routesInRouter = new Set();
const routeMatches = appJs.matchAll(/this\.routes\s*=\s*\{([^}]+)\}/gs);
for (const rm of routeMatches) {
  const routeLines = rm[1].split('\n');
  routeLines.forEach(rl => {
    const rMatch = rl.match(/['"](\/[^'"]*)['"]\s*:/);
    if (rMatch) routesInRouter.add(rMatch[1]);
  });
}
console.log(`[4] Total declared routes in Router: ${routesInRouter.size}`);
routesInRouter.forEach(r => console.log('   - ' + r));

// 5. Scan window._* global helper definitions vs invocations
const windowGlobalDefs = new Set();
const windowGlobalCalls = new Set();

const winDefMatches = appJs.matchAll(/window\.(_[a-zA-Z0-9_$]+)\s*=\s*/g);
for (const m of winDefMatches) {
  windowGlobalDefs.add(m[1]);
}

const winCallMatches = appJs.matchAll(/window\.(_[a-zA-Z0-9_$]+)\s*\(/g);
for (const m of winCallMatches) {
  windowGlobalCalls.add(m[1]);
}

console.log(`\n[5] Scanned window._* Global Helpers:`);
console.log(`   - Defined: ${windowGlobalDefs.size} globals -> ${Array.from(windowGlobalDefs).join(', ')}`);
console.log(`   - Invocations: ${windowGlobalCalls.size} globals -> ${Array.from(windowGlobalCalls).join(', ')}`);

const missingWindowGlobals = [];
windowGlobalCalls.forEach(fn => {
  if (!windowGlobalDefs.has(fn)) {
    missingWindowGlobals.push(fn);
  }
});
console.log(`   - MISSING WINDOW GLOBALS: ${JSON.stringify(missingWindowGlobals)}`);

// 6. Scan All Modal openers
const modalOpeners = [];
lines.forEach((l, idx) => {
  const m = l.match(/^\s*(?:async\s+)?(open[A-Za-z0-9]+Modal)\s*\(/);
  if (m) {
    modalOpeners.push({ line: idx + 1, name: m[1] });
  }
});
console.log(`\n[6] Discovered ${modalOpeners.length} Modal Opening Handlers:`);
modalOpeners.forEach(m => console.log(`   - Line ${m.line}: ${m.name}`));

// 7. Verify Server Routes and DB Tables
const db = require('../server/database/db');
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name ASC").all();
console.log(`\n[7] Database Integrity: ${tables.length} SQLite tables verified:`);
tables.forEach(t => console.log(`   - ${t.name}`));

console.log('\n====================================================');
console.log('AUDIT COMPLETE: All core checks finished.');
console.log('====================================================');
