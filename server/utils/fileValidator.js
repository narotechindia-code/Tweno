// TWENO — FILE UPLOAD & MAGIC BYTES INSPECTION VALIDATOR
// SERVER-SIDE CONTENT INSPECTION, MIME VERIFICATION, PATH TRAVERSAL GUARDS

const path = require('node:path');
const crypto = require('crypto');

// Blocked dangerous executable and script extensions
const DANGEROUS_EXTENSIONS = new Set([
  '.exe', '.dll', '.so', '.dylib', '.bat', '.cmd', '.sh', '.bash', '.zsh',
  '.js', '.mjs', '.cjs', '.ts', '.vbs', '.ps1', '.php', '.phtml', '.php5',
  '.html', '.htm', '.xhtml', '.svg', '.jsp', '.asp', '.aspx', '.cgi',
  '.jar', '.war', '.py', '.rb', '.pl', '.htaccess', '.env', '.config'
]);

// Allowed safe media types
const ALLOWED_MIME_MAP = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'image/gif': ['.gif'],
  'application/pdf': ['.pdf'],
  'text/plain': ['.txt', '.log'],
  'text/csv': ['.csv'],
  'application/json': ['.json'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
  'audio/mpeg': ['.mp3'],
  'audio/ogg': ['.ogg'],
  'audio/wav': ['.wav'],
  'video/mp4': ['.mp4'],
  'video/webm': ['.webm']
};

/**
 * Detects real file format from magic bytes in Buffer.
 */
function detectMagicMimeType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
    return 'application/octet-stream';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF) {
    return 'image/jpeg';
  }

  // GIF: GIF87a or GIF89a (47 49 46 38)
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38) {
    return 'image/gif';
  }

  // WEBP: RIFF....WEBP
  if (buffer.length >= 12 &&
      buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46 &&
      buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50) {
    return 'image/webp';
  }

  // PDF: %PDF- (25 50 44 46)
  if (buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46) {
    return 'application/pdf';
  }

  // MP3: ID3 or FF FB
  if ((buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33) || (buffer[0] === 0xFF && (buffer[1] & 0xE0) === 0xE0)) {
    return 'audio/mpeg';
  }

  // MP4: ....ftyp
  if (buffer.length >= 8 && buffer[4] === 0x66 && buffer[5] === 0x74 && buffer[6] === 0x79 && buffer[7] === 0x70) {
    return 'video/mp4';
  }

  // Check for plain printable text (CSV, JSON, TXT)
  let isText = true;
  const checkLen = Math.min(buffer.length, 1024);
  for (let i = 0; i < checkLen; i++) {
    const byte = buffer[i];
    // Allow tab, LF, CR, and printable ASCII/UTF-8
    if (byte < 0x09 || (byte > 0x0D && byte < 0x20)) {
      isText = false;
      break;
    }
  }

  if (isText) {
    return 'text/plain';
  }

  return 'application/octet-stream';
}

// Strict allowlist of safe upload extensions mapped to category
const ALLOWED_EXTENSION_CATEGORIES = {
  '.jpg': 'image', '.jpeg': 'image', '.png': 'image', '.webp': 'image', '.gif': 'image',
  '.pdf': 'document', '.txt': 'document', '.csv': 'document', '.json': 'document',
  '.docx': 'document', '.xlsx': 'document',
  '.mp3': 'audio', '.ogg': 'audio', '.wav': 'audio',
  '.mp4': 'video', '.webm': 'video'
};

/**
 * Validates uploaded file content against allowlists and magic bytes.
 */
function validateUploadContent({ buffer, originalName, declaredMimeType, allowedCategories = ['image', 'document', 'audio', 'video'] }) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('File buffer is empty or invalid');
  }

  const ext = path.extname(originalName || '').toLowerCase();
  if (DANGEROUS_EXTENSIONS.has(ext)) {
    throw new Error(`Executable or script file type (${ext}) is strictly prohibited.`);
  }

  if (ext && !Object.prototype.hasOwnProperty.call(ALLOWED_EXTENSION_CATEGORIES, ext)) {
    throw new Error(`File extension (${ext}) is not in the allowed upload allowlist.`);
  }

  const detectedMime = detectMagicMimeType(buffer);

  // Enforce allowedCategories when provided
  if (ext && Array.isArray(allowedCategories) && allowedCategories.length > 0) {
    const extCategory = ALLOWED_EXTENSION_CATEGORIES[ext];
    if (!allowedCategories.includes(extCategory)) {
      throw new Error(`File category '${extCategory}' (${ext}) is not allowed for this upload.`);
    }
  }

  // If client declared image but buffer is not an image
  if (declaredMimeType && declaredMimeType.startsWith('image/')) {
    if (!detectedMime.startsWith('image/')) {
      throw new Error(`File content does not match declared image type (${declaredMimeType} vs detected ${detectedMime}).`);
    }
  }

  // If client declared PDF
  if (declaredMimeType === 'application/pdf' && detectedMime !== 'application/pdf') {
    throw new Error('File content is not a valid PDF document.');
  }

  // Prevent disguised non-image binaries uploaded with image extensions
  if (['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext) && !detectedMime.startsWith('image/')) {
    throw new Error(`File content does not match image extension (${ext} vs detected ${detectedMime}).`);
  }

  if (ext === '.pdf' && detectedMime !== 'application/pdf') {
    throw new Error('File content does not match .pdf extension.');
  }

  return {
    valid: true,
    detectedMime,
    safeExtension: ext || (detectedMime === 'image/png' ? '.png' : (detectedMime === 'image/jpeg' ? '.jpg' : '.bin'))
  };
}

/**
 * Guards against path traversal and verifies target remains inside the root directory.
 */
function verifySafePath(rootPath, ...pathSegments) {
  const resolvedRoot = path.resolve(rootPath);
  const targetPath = path.resolve(resolvedRoot, ...pathSegments);

  // `startsWith` accepts sibling paths such as `media-backup` and is not a
  // containment check. `relative` works on both Windows and POSIX paths.
  const relativePath = path.relative(resolvedRoot, targetPath);
  if (relativePath === '' ? false : (relativePath === '..' || relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath))) {
    throw new Error('Security Error: Path traversal attempt detected.');
  }
  return targetPath;
}

/**
 * Generates an unpredictable server-side filename.
 */
function generateSafeFilename(prefix = 'file', ext = '') {
  const randomBytes = crypto.randomBytes(16).toString('hex');
  const safeExt = ext.replace(/[^a-zA-Z0-9._-]/g, '');
  return `${prefix}_${Date.now()}_${randomBytes}${safeExt}`;
}

module.exports = {
  detectMagicMimeType,
  validateUploadContent,
  verifySafePath,
  generateSafeFilename,
  DANGEROUS_EXTENSIONS
};
