const fs = require('fs');
const path = require('path');

console.log('--- EXECUTING GLOBAL REBRANDING TO TWENO ---');

function replaceInFile(filePath, replacements) {
  if (!fs.existsSync(filePath)) return 0;
  let content = fs.readFileSync(filePath, 'utf8');
  let original = content;
  
  replacements.forEach(([from, to]) => {
    if (typeof from === 'string') {
      content = content.split(from).join(to);
    } else {
      content = content.replace(from, to);
    }
  });

  if (content !== original) {
    fs.writeFileSync(filePath, content, 'utf8');
    return 1;
  }
  return 0;
}

const standardReplacements = [
  ['TWENO BOT ENTERPRISE CRM', 'TWENO'],
  ['TWENO BOT ENTERPRISE', 'TWENO'],
  ['TWENO BOT', 'TWENO'],
  ['TWENO ENTERPRISE CRM', 'TWENO'],
  ['TWENO ENTERPRISE', 'TWENO'],
  ['TwenoBot Enterprise CRM', 'TWENO'],
  ['TwenoBot Enterprise AI CRM', 'TWENO'],
  ['TwenoBot Enterprise', 'TWENO'],
  ['TwenoBot AI CRM', 'TWENO'],
  ['Tweno Bot Enterprise CRM', 'TWENO'],
  ['Tweno Bot Enterprise', 'TWENO'],
  ['Tweno Bot', 'TWENO'],
  ['TwenoBot', 'TWENO'],
  ['TWENOBOT', 'TWENO'],
  ['twenobot', 'tweno'],
  ['Tweno Enterprise CRM', 'TWENO'],
  ['Tweno Enterprise', 'TWENO']
];

// List of critical frontend and backend files
const specificFiles = [
  'public/index.html',
  'public/login.html',
  'public/marketing/index.html',
  'public/marketing/scripts/marketing.js',
  'public/marketing/styles/marketing.css',
  'public/scripts/app.js',
  'public/scripts/login-auth.js',
  'public/scripts/services/api.js',
  'public/scripts/components/modal.js',
  'public/scripts/components/loader.js',
  'public/scripts/components/toast.js',
  'public/scripts/components/commandPalette.js',
  'public/scripts/components/flowCanvas.js',
  'public/scripts/components/clientWizard.js',
  'public/scripts/components/mediaLibrary.js',
  'public/scripts/components/richEditor.js',
  'public/scripts/components/draftManager.js',
  'public/styles/shell.css',
  'public/styles/views.css',
  'public/styles/modals.css',
  'public/styles/loader.css',
  'public/styles/main.css',
  'public/styles/components.css',
  'package.json'
];

let updatedCount = 0;
specificFiles.forEach(f => {
  if (replaceInFile(f, standardReplacements)) {
    console.log('Updated:', f);
    updatedCount++;
  }
});

// Recursively update server/ files
function scanAndReplace(dir) {
  const list = fs.readdirSync(dir);
  list.forEach(item => {
    const full = path.join(dir, item);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      scanAndReplace(full);
    } else if (full.endsWith('.js') || full.endsWith('.json')) {
      if (replaceInFile(full, standardReplacements)) {
        console.log('Updated server file:', full);
        updatedCount++;
      }
    }
  });
}

scanAndReplace('server');
console.log('Total files updated:', updatedCount);
