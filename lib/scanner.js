const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const MAX_XML_UNCOMPRESSED = 2 * 1024 * 1024;
const MAX_READ_BYTES = 4 * 1024 * 1024;
const MAX_DOCX_INSPECT_BYTES = 26 * 1024 * 1024;

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(/\.0$/, '')} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace(/\.00$/, '')} МБ`;
}

function formatNumRu(n) {
  return Math.round(n).toLocaleString('ru-RU');
}

function sanitizeFilename(rawName) {
  const base = path.basename(String(rawName || 'file'));
  // Strip control chars, BiDi override marks and Windows-forbidden characters
  const cleaned = base
    .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[<>:"/\\|?*]/g, '_')
    .trim();
  if (!cleaned) return 'file';
  if (cleaned.length <= 180) return cleaned;
  const ext = path.extname(cleaned).slice(0, 12);
  const stem = cleaned.slice(0, 180 - ext.length).trim() || 'file';
  return `${stem}${ext}`;
}

function classifyKind(ext, mimeType) {
  const e = (ext || '').toLowerCase();
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.heic'].includes(e) || (mimeType || '').startsWith('image/')) {
    return 'image';
  }
  if (e === '.pdf') return 'pdf';
  if (e === '.docx') return 'docx';
  if (['.doc', '.rtf', '.odt'].includes(e)) return 'doc';
  if (['.txt', '.md', '.csv'].includes(e)) return 'text';
  if (['.pptx', '.ppt'].includes(e)) return 'presentation';
  if (['.xlsx', '.xls'].includes(e)) return 'spreadsheet';
  if (['.zip', '.rar', '.7z'].includes(e)) return 'archive';
  return 'other';
}

function getImageDimensions(buf, ext) {
  try {
    if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (buf.length >= 10 && buf.toString('ascii', 0, 3) === 'GIF') {
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    }
    if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let offset = 2;
      while (offset < buf.length - 9) {
        if (buf[offset] !== 0xff) break;
        const marker = buf[offset + 1];
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          return {
            height: buf.readUInt16BE(offset + 5),
            width: buf.readUInt16BE(offset + 7),
          };
        }
        const segLen = buf.readUInt16BE(offset + 2);
        if (segLen < 2) break;
        offset += 2 + segLen;
      }
    }
    if (ext === '.webp' && buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      const chunk = buf.toString('ascii', 12, 16);
      if (chunk === 'VP8X' && buf.length >= 30) {
        const w = 1 + buf.readUIntLE(24, 3);
        const h = 1 + buf.readUIntLE(27, 3);
        return { width: w, height: h };
      }
    }
  } catch {
    return null;
  }
  return null;
}

function parseZipDirectory(buf) {
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) {
    return null;
  }
  const minOffset = Math.max(0, buf.length - 65558);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return null;

  const entryCount = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  let ptr = cdOffset;
  const entries = [];

  for (let i = 0; i < Math.min(entryCount, 2000); i += 1) {
    if (ptr + 46 > buf.length) return null;
    if (buf.readUInt32LE(ptr) !== 0x02014b50) return null;

    const flags = buf.readUInt16LE(ptr + 8);
    const method = buf.readUInt16LE(ptr + 10);
    const compSize = buf.readUInt32LE(ptr + 20);
    const uncompSize = buf.readUInt32LE(ptr + 24);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localHeaderOffset = buf.readUInt32LE(ptr + 42);
    if (ptr + 46 + nameLen > buf.length) return null;
    const name = buf.toString('utf8', ptr + 46, ptr + 46 + nameLen);

    entries.push({ name, flags, method, compSize, uncompSize, localHeaderOffset });
    ptr += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

function readZipEntries(buf, targetNames, preParsed) {
  const results = {};
  const targets = new Set(targetNames);
  const entries = preParsed || parseZipDirectory(buf);
  if (!entries) return results;

  for (const entry of entries) {
    if (!targets.has(entry.name)) continue;
    if (entry.flags & 1) continue;
    if (entry.uncompSize > MAX_XML_UNCOMPRESSED || entry.compSize > MAX_READ_BYTES) continue;
    if (entry.localHeaderOffset + 30 > buf.length) continue;
    if (buf.readUInt32LE(entry.localHeaderOffset) !== 0x04034b50) continue;

    const lNameLen = buf.readUInt16LE(entry.localHeaderOffset + 26);
    const lExtraLen = buf.readUInt16LE(entry.localHeaderOffset + 28);
    const dataStart = entry.localHeaderOffset + 30 + lNameLen + lExtraLen;
    if (dataStart + entry.compSize > buf.length) continue;

    const raw = buf.subarray(dataStart, dataStart + entry.compSize);
    try {
      if (entry.method === 0) {
        results[entry.name] = raw.toString('utf8');
      } else if (entry.method === 8) {
        const inflated = zlib.inflateRawSync(raw, { maxOutputLength: MAX_XML_UNCOMPRESSED });
        results[entry.name] = inflated.toString('utf8');
      }
    } catch {
      // Ignore malformed zip member
    }
  }
  return results;
}

function validateDocx(filePath) {
  const stat = fs.statSync(filePath);
  if (stat.size === 0 || stat.size > MAX_DOCX_INSPECT_BYTES) {
    return { valid: false, error: 'Не удалось прочитать DOCX. Проверь, что файл не пустой и не повреждён.' };
  }
  const buf = fs.readFileSync(filePath);
  const entries = parseZipDirectory(buf);
  if (!entries) {
    return { valid: false, error: 'Это не похоже на настоящий DOCX. Сохрани документ заново в Word.' };
  }
  const names = new Set(entries.map((e) => e.name));
  if (!names.has('[Content_Types].xml') || !names.has('word/document.xml')) {
    return { valid: false, error: 'Файл DOCX повреждён или имеет неверный формат.' };
  }
  if (entries.some((e) => e.flags & 1)) {
    return { valid: false, error: 'DOCX защищён паролем. Сними пароль перед отправкой.' };
  }
  if (entries.some((e) => e.name.toLowerCase().endsWith('/vbaproject.bin') || e.name.toLowerCase() === 'vbaproject.bin')) {
    return { valid: false, error: 'В DOCX обнаружены макросы. Сохрани копию без макросов (.docx).' };
  }
  return { valid: true, entries, buf };
}

function countWords(text) {
  if (!text) return 0;
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 0;
  return cleaned.split(' ').filter(Boolean).length;
}

function scanDocx(filePath, preloaded) {
  const stat = fs.statSync(filePath);
  let buf = preloaded?.buf;
  let parsed = preloaded?.entries;
  if (!buf || !parsed) {
    if (stat.size > MAX_DOCX_INSPECT_BYTES) {
      return { summary: `DOCX · ${formatBytes(stat.size)}` };
    }
    buf = fs.readFileSync(filePath);
    parsed = parseZipDirectory(buf);
  }
  const entries = readZipEntries(buf, ['docProps/app.xml', 'word/document.xml'], parsed);

  let pages = null;
  let words = null;

  if (entries['docProps/app.xml']) {
    const pagesMatch = entries['docProps/app.xml'].match(/<Pages>(\d+)<\/Pages>/i);
    const wordsMatch = entries['docProps/app.xml'].match(/<Words>(\d+)<\/Words>/i);
    if (pagesMatch) pages = parseInt(pagesMatch[1], 10);
    if (wordsMatch) words = parseInt(wordsMatch[1], 10);
  }

  if (entries['word/document.xml']) {
    const textOnly = entries['word/document.xml']
      .replace(/<w:p[^>]*>/g, ' ')
      .replace(/<[^>]+>/g, '')
      .replace(/&[a-z#0-9]+;/gi, ' ');
    const counted = countWords(textOnly);
    if (counted > 0 && (!words || words < counted / 2)) {
      words = counted;
    }
  }

  if ((!pages || pages <= 0) && words && words > 0) {
    pages = Math.max(1, Math.round(words / 260));
  }

  const parts = [];
  if (pages && pages > 0) parts.push(`~${pages} стр.`);
  if (words && words > 0) parts.push(`${formatNumRu(words)} слов`);
  if (!parts.length) parts.push(`DOCX · ${formatBytes(stat.size)}`);
  return { pages: pages || null, words: words || null, summary: parts.join(' · ') };
}

function scanPdf(filePath) {
  const stat = fs.statSync(filePath);
  const readSize = Math.min(stat.size, MAX_READ_BYTES);
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(readSize);
  try {
    fs.readSync(fd, buf, 0, readSize, 0);
  } finally {
    fs.closeSync(fd);
  }
  const text = buf.toString('latin1');
  const matches = text.match(/\/Type\s*\/Page\b(?!s)/g);
  const pages = matches ? matches.length : null;
  if (pages && pages > 0) {
    const approxPrefix = stat.size > MAX_READ_BYTES ? '~>' : '~';
    return { pages, summary: `PDF · ${approxPrefix}${pages} стр.` };
  }
  return { pages: null, summary: `PDF · ${formatBytes(stat.size)}` };
}

function scanText(filePath) {
  const stat = fs.statSync(filePath);
  const readSize = Math.min(stat.size, 512 * 1024);
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(readSize);
  try {
    fs.readSync(fd, buf, 0, readSize, 0);
  } finally {
    fs.closeSync(fd);
  }
  const text = buf.toString('utf8');
  const words = countWords(text);
  const lines = text ? text.split(/\r?\n/).length : 0;
  const pages = Math.max(1, Math.round(words / 280));
  return {
    pages,
    words,
    lines,
    summary: `~${pages} стр. · ${formatNumRu(words)} слов`,
  };
}

function scanFile(filePath, originalName, mimeType, preloadedDocx) {
  const ext = path.extname(originalName || '').toLowerCase();
  const kind = classifyKind(ext, mimeType);
  let stat = { size: 0 };
  try {
    stat = fs.statSync(filePath);
  } catch {
    return { kind, summary: 'Файл сохранён' };
  }

  try {
    if (kind === 'docx') return { kind, ...scanDocx(filePath, preloadedDocx) };
    if (kind === 'pdf') return { kind, ...scanPdf(filePath) };
    if (kind === 'text') return { kind, ...scanText(filePath) };
    if (kind === 'image') {
      const fd = fs.openSync(filePath, 'r');
      const head = Buffer.alloc(Math.min(stat.size, 65536));
      try {
        fs.readSync(fd, head, 0, head.length, 0);
      } finally {
        fs.closeSync(fd);
      }
      const dims = getImageDimensions(head, ext);
      if (dims && dims.width && dims.height) {
        return {
          kind,
          width: dims.width,
          height: dims.height,
          summary: `Скан · ${dims.width}×${dims.height}`,
        };
      }
      return { kind, summary: `Скан фото · ${formatBytes(stat.size)}` };
    }
  } catch {
    // Graceful fallback
  }

  const labelMap = {
    doc: 'Документ',
    presentation: 'Презентация',
    spreadsheet: 'Таблица',
    archive: 'Архив',
    other: ext ? ext.slice(1).toUpperCase() : 'Файл',
  };
  return {
    kind,
    summary: `${labelMap[kind] || 'Файл'} · ${formatBytes(stat.size)}`,
  };
}

module.exports = {
  scanFile,
  validateDocx,
  sanitizeFilename,
  classifyKind,
  formatBytes,
};
