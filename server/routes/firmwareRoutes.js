/**
 * TWENO Enterprise CRM - Firmware & OTA Codebase Management
 * Isolated route module for Super Admins to:
 * 1. Query runtime system/firmware diagnostics
 * 2. Export a clean, sanitized source code ZIP (zero secrets, zero databases)
 * 3. Safely flash OTA firmware updates
 */

const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { authMiddleware, requireSuperAdmin } = require('../middleware/auth');

router.use(authMiddleware);
router.use(requireSuperAdmin);

// Project Root Directory (g:/TwenoBot)
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

/**
 * Clean export safety blacklist
 */
const EXCLUDED_PATTERNS = [
  /^\.env($|\.(?!example$)[^/\\]+$)/i, // Exclude all .env* EXCEPT .env.example
  /\.sqlite(-wal|-shm|-journal)?$/i,
  /\.db(-wal|-shm)?$/i,
  /\.log$/i,
  /\.(zip|tar|tar\.gz|tgz|bak)$/i,
  /^node_modules[\\/]/i,
  /^data[\\/]/i,
  /^uploads[\\/]/i,
  /^public[\\/]uploads[\\/]/i,
  /^sessions[\\/]/i,
  /^backups[\\/]/i,
  /^release[\\/]/i,
  /^scratch[\\/]/i,
  /^scans[\\/]/i,
  /^\.git[\\/]/i,
  /^\.gemini[\\/]/i,
  /^\.agents[\\/]/i,
  /^\.cloudflared[\\/]/i,
  /^activepieces_data[\\/]/i,
  /^\.activepieces[\\/]/i,
  /^n8n[\\/]/i,
  /^\.n8n[\\/]/i,
  /^coverage[\\/]/i,
  /^dist[\\/]/i,
  /^SYSTEM_DIAGNOSTICS\.md$/i,
  /\.(pem|key|crt|pfx|p12)$/i,
  /Singleton(Lock|Cookie|Socket)/i,
  /\.DS_Store$/i,
  /Thumbs\.db$/i
];

function isSafeFile(relativePath) {
  const normalized = relativePath.replace(/\\/g, '/');
  for (const pattern of EXCLUDED_PATTERNS) {
    if (pattern.test(normalized)) return false;
  }
  return true;
}

/**
 * Content-Level Secret Scanner
 * Inspects file buffers for potential hardcoded credentials
 */
const SECRET_REGEXES = [
  { name: 'PRIVATE_KEY', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/g },
  { name: 'NVIDIA_KEY', re: /nvapi-[a-zA-Z0-9_\-]{24,}/g },
  { name: 'OPENAI_KEY', re: /\bsk-[a-zA-Z0-9_\-]{20,}/g },
  { name: 'GITHUB_TOKEN', re: /\b(?:ghp_[a-zA-Z0-9]{30,}|github_pat_[a-zA-Z0-9_]{30,})/g },
  { name: 'AWS_ACCESS_KEY', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'GOOGLE_API_KEY', re: /\bAIza[0-9A-Za-z_\-]{35}\b/g },
  { name: 'SLACK_TOKEN', re: /\bxox[baprs]-[0-9A-Za-z\-]{10,}\b/g },
  { name: 'HARDCODED_CRED', re: /(?:api[_-]?key|password|passwd|auth[_-]?token|bearer[_-]?token)\s*[:=]\s*['"][a-zA-Z0-9_\-\.]{20,}['"]/gi }
];

function scanAndSanitizeContent(relativePath, buffer) {
  const normalized = relativePath.replace(/\\/g, '/');
  // Safe examples & tests are permitted to contain mock placeholders
  if (normalized.endsWith('.env.example') || normalized.startsWith('tests/')) {
    return { isClean: true, buffer, warning: null, findingsCount: 0 };
  }

  // Only scan text files
  const textExtensions = ['.js', '.json', '.html', '.css', '.md', '.txt', '.yml', '.yaml', '.bat', '.ps1', '.sh', '.py'];
  const ext = path.extname(normalized).toLowerCase();
  if (!textExtensions.includes(ext)) {
    return { isClean: true, buffer, warning: null, findingsCount: 0 };
  }

  const content = buffer.toString('utf8');
  let sanitized = content;
  let findingsCount = 0;

  for (const { re } of SECRET_REGEXES) {
    re.lastIndex = 0;
    const matches = sanitized.match(re);
    if (matches && matches.length > 0) {
      findingsCount += matches.length;
      sanitized = sanitized.replace(re, 'REDACTED_FOR_OPEN_SOURCE_EXPORT');
    }
  }

  return {
    isClean: findingsCount === 0,
    buffer: findingsCount > 0 ? Buffer.from(sanitized, 'utf8') : buffer,
    warning: findingsCount > 0 ? `Sanitized ${findingsCount} potential secret pattern(s) in ${normalized}` : null,
    findingsCount
  };
}

/**
 * Pure Node.js Standard PKZip Builder (Zero Dependencies)
 */
function buildZipArchive(filesList) {
  const localFileHeaders = [];
  const centralDirectoryHeaders = [];
  let offset = 0;

  // CRC-32 table generator
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    crcTable[i] = c >>> 0;
  }

  function calculateCrc32(buf) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < buf.length; i++) {
      crc = (crc >>> 8) ^ crcTable[(crc ^ buf[i]) & 0xFF];
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  // Current DOS date/time
  const now = new Date();
  const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2)) & 0xFFFF;
  const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;

  for (const item of filesList) {
    const filenameBuf = Buffer.from(item.zipPath.replace(/\\/g, '/'), 'utf8');
    const uncompressedData = item.data;
    const uncompressedSize = uncompressedData.length;
    const crc32 = calculateCrc32(uncompressedData);

    // Deflate compression
    const compressedData = zlib.deflateRawSync(uncompressedData);
    const compressedSize = compressedData.length;
    const compressionMethod = 8; // Deflate

    // Local file header (30 bytes + name + data)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // Local header signature
    localHeader.writeUInt16LE(20, 4);         // Version needed (2.0)
    localHeader.writeUInt16LE(0, 6);          // General purpose bit flag
    localHeader.writeUInt16LE(compressionMethod, 8); // Compression method
    localHeader.writeUInt16LE(dosTime, 10);   // Last mod file time
    localHeader.writeUInt16LE(dosDate, 12);   // Last mod file date
    localHeader.writeUInt32LE(crc32, 14);     // CRC-32
    localHeader.writeUInt32LE(compressedSize, 18);   // Compressed size
    localHeader.writeUInt32LE(uncompressedSize, 22); // Uncompressed size
    localHeader.writeUInt16LE(filenameBuf.length, 26); // File name length
    localHeader.writeUInt16LE(0, 28);         // Extra field length

    localFileHeaders.push(localHeader, filenameBuf, compressedData);

    // Central Directory Header (46 bytes + name)
    const cdHeader = Buffer.alloc(46);
    cdHeader.writeUInt32LE(0x02014b50, 0); // Central directory signature
    cdHeader.writeUInt16LE(20, 4);         // Version made by (2.0)
    cdHeader.writeUInt16LE(20, 6);         // Version needed (2.0)
    cdHeader.writeUInt16LE(0, 8);          // General purpose bit flag
    cdHeader.writeUInt16LE(compressionMethod, 10); // Compression method
    cdHeader.writeUInt16LE(dosTime, 12);   // Last mod file time
    cdHeader.writeUInt16LE(dosDate, 14);   // Last mod file date
    cdHeader.writeUInt32LE(crc32, 16);     // CRC-32
    cdHeader.writeUInt32LE(compressedSize, 20);   // Compressed size
    cdHeader.writeUInt32LE(uncompressedSize, 24); // Uncompressed size
    cdHeader.writeUInt16LE(filenameBuf.length, 28); // File name length
    cdHeader.writeUInt16LE(0, 30);         // Extra field length
    cdHeader.writeUInt16LE(0, 32);         // File comment length
    cdHeader.writeUInt16LE(0, 34);         // Disk number start
    cdHeader.writeUInt16LE(0, 36);         // Internal file attributes
    cdHeader.writeUInt32LE(0, 38);         // External file attributes
    cdHeader.writeUInt32LE(offset, 42);    // Relative offset of local header

    centralDirectoryHeaders.push(cdHeader, filenameBuf);

    offset += localHeader.length + filenameBuf.length + compressedData.length;
  }

  const cdOffset = offset;
  let cdSize = 0;
  for (const buf of centralDirectoryHeaders) {
    cdSize += buf.length;
  }

  // End of Central Directory Record (22 bytes)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // EOCD signature
  eocd.writeUInt16LE(0, 4);          // Number of this disk
  eocd.writeUInt16LE(0, 6);          // Disk with start of CD
  eocd.writeUInt16LE(filesList.length, 8);  // Total entries on this disk
  eocd.writeUInt16LE(filesList.length, 10); // Total entries in CD
  eocd.writeUInt32LE(cdSize, 12);           // Size of central directory
  eocd.writeUInt32LE(cdOffset, 16);         // Offset of start of CD
  eocd.writeUInt16LE(0, 20);                // Comment length

  return Buffer.concat([...localFileHeaders, ...centralDirectoryHeaders, eocd]);
}

/**
 * Recursive file scanner with exclusion rules
 */
function scanSourceFiles(dir, baseDir = dir, stats = { sanitizedCount: 0 }) {
  const results = [];
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const relativePath = path.relative(baseDir, fullPath);

      if (!isSafeFile(relativePath)) continue;

      if (entry.isDirectory()) {
        results.push(...scanSourceFiles(fullPath, baseDir, stats));
      } else if (entry.isFile()) {
        try {
          const rawData = fs.readFileSync(fullPath);
          const { buffer, warning, findingsCount } = scanAndSanitizeContent(relativePath, rawData);
          if (findingsCount > 0) stats.sanitizedCount += findingsCount;
          if (warning) {
            console.log(`[FirmwareExporter] ${warning}`);
          }
          results.push({
            fullPath,
            zipPath: relativePath.replace(/\\/g, '/'),
            data: buffer
          });
        } catch (e) {
          // Skip if locked
        }
      }
    }
  } catch (err) {
    console.error('Scan error:', err.message);
  }
  return results;
}

/**
 * Simple ZIP Extractor for OTA Updates (with ZIP bomb, CRC32 & entry caps)
 */
const MAX_ZIP_ENTRIES = 2000;
const MAX_TOTAL_UNCOMPRESSED_BYTES = 100 * 1024 * 1024; // 100 MB

function parseZipEntries(zipBuffer) {
  const entries = [];
  let offset = 0;
  let totalBytes = 0;

  while (offset < zipBuffer.length - 4) {
    const sig = zipBuffer.readUInt32LE(offset);
    if (sig === 0x04034b50) { // Local file header
      if (entries.length >= MAX_ZIP_ENTRIES) {
        throw new Error(`Update archive exceeds maximum entry limit (${MAX_ZIP_ENTRIES}).`);
      }
      const compressionMethod = zipBuffer.readUInt16LE(offset + 8);
      const compressedSize = zipBuffer.readUInt32LE(offset + 18);
      const uncompressedSize = zipBuffer.readUInt32LE(offset + 22);
      const fileNameLength = zipBuffer.readUInt16LE(offset + 26);
      const extraLength = zipBuffer.readUInt16LE(offset + 28);

      const fileName = zipBuffer.toString('utf8', offset + 30, offset + 30 + fileNameLength);
      const dataOffset = offset + 30 + fileNameLength + extraLength;
      if (dataOffset + compressedSize > zipBuffer.length) {
        throw new Error('Malformed ZIP archive: truncated entry payload.');
      }
      const compressedData = zipBuffer.subarray(dataOffset, dataOffset + compressedSize);

      let uncompressedData;
      if (compressionMethod === 0) {
        uncompressedData = compressedData;
      } else if (compressionMethod === 8) {
        uncompressedData = zlib.inflateRawSync(compressedData, { maxOutputLength: MAX_TOTAL_UNCOMPRESSED_BYTES - totalBytes });
      } else {
        throw new Error(`Unsupported compression method in update package: ${compressionMethod}`);
      }

      totalBytes += uncompressedData.length;
      if (totalBytes > MAX_TOTAL_UNCOMPRESSED_BYTES || uncompressedData.length !== uncompressedSize) {
        throw new Error('Update archive failed integrity or size limit check.');
      }

      entries.push({
        fileName: fileName.replace(/\\/g, '/'),
        data: uncompressedData
      });

      offset = dataOffset + compressedSize;
    } else {
      break;
    }
  }

  return entries;
}

// -----------------------------------------------------------------------------
// ROUTES
// -----------------------------------------------------------------------------

/**
 * GET /api/v1/firmware/info
 * Returns system specs, runtime metrics, and firmware version
 */
router.get('/info', (req, res) => {
  try {
    let pkg = { version: '1.0.0', name: 'TWENO Enterprise' };
    try {
      const pkgRaw = fs.readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8');
      pkg = JSON.parse(pkgRaw);
    } catch (e) {}

    const totalSeconds = Math.floor(process.uptime());
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const uptimeStr = `${days > 0 ? days + 'd ' : ''}${hours}h ${minutes}m ${seconds}s`;

    res.json({
      success: true,
      data: {
        appName: pkg.name || 'TWENO Enterprise CRM',
        version: pkg.version || '1.0.0',
        nodeVersion: process.version,
        platform: `${process.platform} (${process.arch})`,
        uptime: uptimeStr,
        uptimeSeconds: totalSeconds,
        pid: process.pid,
        environment: process.env.NODE_ENV || 'production',
        timestamp: new Date().toISOString(),
        gateway: {
          wahaPort: process.env.WAHA_PORT || 3000,
          activepiecesPort: process.env.ACTIVEPIECES_PORT || 8080,
          crmPort: process.env.PORT || 4000
        }
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/v1/firmware/export
 * Downloads sanitized source code ZIP stripped of all credentials and database files
 */
router.get('/export', (req, res) => {
  try {
    let pkg = { version: '1.0.0', name: 'tweno' };
    try {
      const pkgRaw = fs.readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8');
      pkg = JSON.parse(pkgRaw);
    } catch (e) {}

    const scanStats = { sanitizedCount: 0 };
    const files = scanSourceFiles(PROJECT_ROOT, PROJECT_ROOT, scanStats);
    if (!files.length) {
      return res.status(500).json({ success: false, error: 'No exportable source files found.' });
    }

    // Generate EXPORT_MANIFEST.json and append to archive
    const manifest = {
      manifest_version: '1.0.0',
      project: 'TWENO Enterprise CRM',
      version: pkg.version || '1.0.0',
      export_timestamp: new Date().toISOString(),
      source_files_count: files.length + 1,
      total_uncompressed_bytes: files.reduce((acc, f) => acc + f.data.length, 0),
      security_audit: {
        sanitization_status: scanStats.sanitizedCount === 0 ? 'VERIFIED_CLEAN' : 'SANITIZED',
        secrets_scanned: true,
        sanitized_patterns_count: scanStats.sanitizedCount,
        databases_excluded: true,
        credentials_excluded: true,
        sessions_excluded: true
      },
      excluded_categories: [
        '.env secrets and production configs (safe .env.example included)',
        'SQLite database files (*.sqlite, *.db, WAL journals)',
        'WhatsApp session tokens and persistent keys (sessions/)',
        'Node modules and dependency caches (node_modules/)',
        'Uploads, runtime backups, and debug logs (uploads/, backups/, *.log)',
        'Activepieces runtime databases and encryption stores',
        'Developer scratch directories and local scan outputs'
      ]
    };

    files.unshift({
      fullPath: path.join(PROJECT_ROOT, 'EXPORT_MANIFEST.json'),
      zipPath: 'EXPORT_MANIFEST.json',
      data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8')
    });

    const zipBuffer = buildZipArchive(files);
    const filename = `twenobot-clean-source-v${pkg.version || '1.0.0'}-${Date.now()}.zip`;

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', zipBuffer.length);
    res.send(zipBuffer);
  } catch (err) {
    console.error('Firmware export failed:', err);
    res.status(500).json({ success: false, error: `Export failed: ${err.message}` });
  }
});

/**
 * POST /api/v1/firmware/update
 * Safely installs an OTA firmware update package (.zip)
 * Body: { zip_base64: "...", filename: "update.zip" }
 */
router.post('/update', (req, res) => {
  try {
    const { zip_base64 } = req.body || {};
    if (!zip_base64) {
      return res.status(400).json({
        success: false,
        error: 'Missing zip_base64 payload in firmware update request.'
      });
    }

    // Strip potential data URL prefix
    const base64Data = zip_base64.replace(/^data:[^;]+;base64,/, '');
    const zipBuffer = Buffer.from(base64Data, 'base64');

    if (zipBuffer.length < 22) {
      return res.status(400).json({ success: false, error: 'Invalid ZIP archive package.' });
    }

    const entries = parseZipEntries(zipBuffer);
    if (!entries.length) {
      return res.status(400).json({ success: false, error: 'Update archive contains no files.' });
    }

    const updatedFiles = [];
    const rejectedFiles = [];

    for (const entry of entries) {
      const cleanPath = entry.fileName.replace(/\\/g, '/');

      // 1. Strict Directory Traversal Protection
      if (cleanPath.includes('..') || cleanPath.startsWith('/') || path.isAbsolute(cleanPath)) {
        rejectedFiles.push({ file: cleanPath, reason: 'Directory traversal forbidden' });
        continue;
      }

      // 2. Strict Overwrite Blacklist (Never allow overwriting .env or databases)
      if (
        cleanPath.startsWith('.env') ||
        cleanPath.endsWith('.sqlite') ||
        cleanPath.endsWith('.db') ||
        cleanPath.startsWith('sessions/') ||
        cleanPath.startsWith('uploads/') ||
        cleanPath.startsWith('data/')
      ) {
        rejectedFiles.push({ file: cleanPath, reason: 'Target path is protected' });
        continue;
      }

      // Only allow updating safe application paths: public/, server/, activepieces/, scripts/, docs/, package.json
      const isAllowedArea = (
        cleanPath.startsWith('public/') ||
        cleanPath.startsWith('server/') ||
        cleanPath.startsWith('activepieces/') ||
        cleanPath.startsWith('scripts/') ||
        cleanPath.startsWith('docs/') ||
        cleanPath === 'package.json' ||
        cleanPath === 'docker-compose.yml' ||
        cleanPath === '.env.example'
      );

      if (!isAllowedArea) {
        rejectedFiles.push({ file: cleanPath, reason: 'Target path outside allowed update boundaries' });
        continue;
      }

      // Write file safely (verify containment inside PROJECT_ROOT)
      const destPath = path.resolve(PROJECT_ROOT, cleanPath);
      const relCheck = path.relative(PROJECT_ROOT, destPath);
      if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
        rejectedFiles.push({ file: cleanPath, reason: 'Path escapes project root' });
        continue;
      }
      const destDir = path.dirname(destPath);

      if (!fs.existsSync(destDir)) {
        fs.mkdirSync(destDir, { recursive: true });
      }

      fs.writeFileSync(destPath, entry.data);
      updatedFiles.push(cleanPath);
    }

    res.json({
      success: true,
      message: `Firmware updated successfully. ${updatedFiles.length} file(s) updated.`,
      data: {
        updatedFilesCount: updatedFiles.length,
        updatedFiles,
        rejectedFilesCount: rejectedFiles.length,
        rejectedFiles
      }
    });
  } catch (err) {
    console.error('Firmware update failed:', err);
    res.status(500).json({ success: false, error: `Update failed: ${err.message}` });
  }
});

module.exports = router;
