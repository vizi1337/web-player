'use strict';

const fs = require('fs');
const path = require('path');
const { URL } = require('url');

function createStateStore({ rootDir }) {
  const CACHE_DIR = path.join(rootDir, 'cache');
  const DATA_DIR = path.join(rootDir, 'data');
  const COVERS_DIR = path.join(DATA_DIR, 'covers');
  const CUSTOM_BG_DIR = path.join(DATA_DIR, 'custom-backgrounds');
  const OFFLINE_DIR = path.join(DATA_DIR, 'offline');
  const LOCAL_DIR = path.join(DATA_DIR, 'local');
  const LYRICS_TR_DIR = path.join(CACHE_DIR, 'lyrics-tr');
  const STATE_FILE = path.join(DATA_DIR, 'user-state.json');

  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.mkdirSync(COVERS_DIR, { recursive: true });
  fs.mkdirSync(CUSTOM_BG_DIR, { recursive: true });
  fs.mkdirSync(OFFLINE_DIR, { recursive: true });
  fs.mkdirSync(LOCAL_DIR, { recursive: true });
  fs.mkdirSync(LYRICS_TR_DIR, { recursive: true });

const CUSTOM_BG_MIME = {
  '.png': 'image/png',
  '.apng': 'image/apng',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.m4v': 'video/x-m4v',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.ogv': 'video/ogg'
};
const CUSTOM_BG_EXT_BY_MIME = {
  'image/png': '.png',
  'image/apng': '.apng',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/x-m4v': '.m4v',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/ogg': '.ogv'
};
const CUSTOM_BG_VIDEO_EXTS = new Set(['.mp4', '.m4v', '.webm', '.mov', '.ogv']);
const CUSTOM_BG_ANIM_EXTS = new Set(['.gif', '.apng', '.webp']);
function classifyCustomBgKind(ext) {
  if (CUSTOM_BG_VIDEO_EXTS.has(ext)) return 'video';
  if (CUSTOM_BG_ANIM_EXTS.has(ext)) return 'anim';
  return 'image';
}

function resolveCustomBgPath(rawName) {
  const safeName = path.basename(String(rawName || ''));
  if (!safeName || safeName !== rawName || safeName.includes('..') || /[/\\]/.test(safeName)) return null;
  const root = path.resolve(CUSTOM_BG_DIR);
  const full = path.resolve(CUSTOM_BG_DIR, safeName);
  if (!full.startsWith(root + path.sep)) return null;
  return { safeName, full };
}

function readRawBuffer(req, maxBytes = 96 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let failed = false;
    req.on('data', (c) => {
      if (failed) return;
      total += c.length;
      if (total > maxBytes) {
        failed = true;
        reject(new Error('Файл слишком большой (макс. 96 МБ)'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => { if (!failed) resolve(Buffer.concat(chunks)); });
    req.on('error', (e) => { if (!failed) reject(e); });
  });
}

function readUserState() {
  try {
    if (!fs.existsSync(STATE_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeUserState(patch) {
  const cur = readUserState();
  const next = { ...cur, ...patch, updatedAt: Date.now() };
  const tmp = STATE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(tmp, STATE_FILE);
  return next;
}

const APP_CSP = "default-src 'self' http://127.0.0.1:3000 tauri: http://tauri.localhost asset: http://asset.localhost; script-src 'self' 'unsafe-inline' http://127.0.0.1:3000 https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' http://127.0.0.1:3000 https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' http://127.0.0.1:3000 data: blob: https: http:; media-src 'self' http://127.0.0.1:3000 blob: data: https: http:; connect-src 'self' http://127.0.0.1:3000 ws://127.0.0.1:3000 ipc: http://ipc.localhost tauri: http://tauri.localhost; worker-src 'self' blob: http://127.0.0.1:3000;";

const LOCAL_AUDIO_EXT_RE = /\.(mp3|flac|wav|ogg|m4a|aac|opus|webm)$/i;
const AUDIO_MIME_BY_EXT = {
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.opus': 'audio/opus',
  '.webm': 'audio/webm'
};

function safeOfflineKey(trackId) {
  return String(trackId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 90);
}

function getOfflineEntryPath(trackId) {
  const key = safeOfflineKey(trackId);
  if (!key) return null;
  for (const ext of ['.mp3', '.m4a', '.aac', '.webm', '.ogg', '.ts']) {
    const p = path.join(OFFLINE_DIR, key + ext);
    if (fs.existsSync(p)) return { filePath: p, ext, key };
  }
  return null;
}

function readOfflineIndex() {
  const st = readUserState();
  return Array.isArray(st.offlineTracks) ? st.offlineTracks : [];
}

function writeOfflineIndex(list) {
  writeUserState({ offlineTracks: list });
}

function parseLocalFilename(filePath) {
  const base = path.basename(filePath, path.extname(filePath)).trim();
  const m = base.match(/^(.+?)\s*(?:—|–|\s-\s)\s*(.+)$/);
  if (m) return { artist: m[1].trim(), title: m[2].trim() };
  return { artist: 'Локальный файл', title: base };
}

function scanLocalAudioFiles() {
  const st = readUserState();
  const extraFolders = Array.isArray(st.localFolders) ? st.localFolders : [];
  const roots = [LOCAL_DIR, ...extraFolders.filter(f => typeof f === 'string' && f.trim())];
  const seen = new Set();
  const out = [];

  const walk = (dir, depth = 0) => {
    if (depth > 2 || out.length >= 400) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      if (out.length >= 400) break;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full, depth + 1);
      } else if (ent.isFile() && LOCAL_AUDIO_EXT_RE.test(ent.name)) {
        const key = full.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const { artist, title } = parseLocalFilename(full);
        const hash = Buffer.from(full, 'utf8').toString('base64url').slice(0, 36);
        out.push({
          id: `local:${hash}`,
          rawId: hash,
          source: 'local',
          title,
          artist,
          artistId: null,
          artwork: '',
          duration: 0,
          localPath: full
        });
      }
    }
  };

  for (const r of roots) walk(r, 0);
  return { folders: extraFolders, tracks: out };
}

function pipeSafeStream(res, filePath, opts = undefined) {
  const stream = opts ? fs.createReadStream(filePath, opts) : fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) { res.writeHead(404); res.end('Not found'); }
    else if (!res.writableEnded) res.end();
  });
  res.on('close', () => stream.destroy());
  stream.pipe(res);
  return stream;
}

function isAllowedMediaProxyUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    // Block loopback, link-local, and RFC1918 private addresses (anti-SSRF)
    if (
      h === 'localhost' || h === '0.0.0.0' || h === '::1' || h === '[::1]' ||
      /^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) ||
      /^169\.254\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
      /^\[?(?:fe80|fc|fd)/i.test(h)
    ) return false;
    return true;
  } catch {
    return false;
  }
}

function isLocalOriginAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const u = new URL(origin);
    return (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.protocol === 'tauri:');
  } catch {
    return false;
  }
}

function streamDiskFileWithRange(req, res, filePath, contentType) {
  let stat;
  try { stat = fs.statSync(filePath); } catch {
    res.writeHead(404);
    return res.end('Not found');
  }
  const total = stat.size;
  if (total <= 0) {
    res.writeHead(416, { 'Content-Range': 'bytes */0' });
    return res.end();
  }
  const range = req.headers.range;
  if (range) {
    const m = range.match(/bytes=(\d*)-(\d*)/);
    if (!m) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      return res.end();
    }
    let start = m[1] ? parseInt(m[1], 10) : 0;
    let end = m[2] ? parseInt(m[2], 10) : total - 1;
    if (!m[1] && m[2]) {
      // Suffix range bytes=-N
      start = Math.max(0, total - end);
      end = total - 1;
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= total) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      return res.end();
    }
    end = Math.min(total - 1, Math.max(start, end));
    res.writeHead(206, {
      'Content-Type': contentType,
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': (end - start) + 1,
      'Cache-Control': 'public, max-age=86400'
    });
    return pipeSafeStream(res, filePath, { start, end });
  }
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': total,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=86400'
  });
  return pipeSafeStream(res, filePath);
}

function readJsonBody(req, maxBytes = 22 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > maxBytes) {
        req.destroy();
        reject(new Error('Body too large'));
      }
    });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

const PUBLIC_DIR = path.join(rootDir, 'public');
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

  // Helper: detect image extension from magic bytes, mime type, or filename
  const detectCoverExt = (buf, mime = '', fileName = '') => {
      if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return '.png';
      if (buf.length >= 3 && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return '.jpg';
      if (buf.length >= 6 && buf.slice(0, 6).toString('ascii').startsWith('GIF8')) return '.gif';
      if (buf.length >= 12 && buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return '.webp';
      if (buf.length >= 2 && buf[0] === 0x42 && buf[1] === 0x4D) return '.bmp';
      if (buf.length >= 4 && buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00) return '.ico';
      if (buf.length >= 12 && buf.slice(4, 8).toString('ascii') === 'ftyp') {
        const brand = buf.slice(8, 12).toString('ascii').toLowerCase();
        if (brand.includes('avif') || brand.includes('avis')) return '.avif';
        if (brand.includes('heic') || brand.includes('heix') || brand.includes('mif1')) return '.heic';
      }
      const head = buf.slice(0, 256).toString('utf8').trimStart();
      if (head.startsWith('<svg') || head.includes('<svg ')) return '.svg';

      const extMap = {
        'image/png': '.png',
        'image/jpeg': '.jpg',
        'image/jpg': '.jpg',
        'image/pjpeg': '.jpg',
        'image/webp': '.webp',
        'image/gif': '.gif',
        'image/avif': '.avif',
        'image/bmp': '.bmp',
        'image/x-ms-bmp': '.bmp',
        'image/svg+xml': '.svg',
        'image/x-icon': '.ico',
        'image/vnd.microsoft.icon': '.ico'
      };
      const cleanMime = String(mime || '').toLowerCase().split(';')[0].trim();
      if (extMap[cleanMime]) return extMap[cleanMime];

      const fExt = path.extname(String(fileName || '')).toLowerCase();
      if (['.png', '.jpg', '.jpeg', '.jfif', '.webp', '.gif', '.avif', '.bmp', '.svg', '.ico'].includes(fExt)) {
        return (fExt === '.jpeg' || fExt === '.jfif') ? '.jpg' : fExt;
      }
      return null;
  };

  return {
    CACHE_DIR,
    DATA_DIR,
    COVERS_DIR,
    CUSTOM_BG_DIR,
    OFFLINE_DIR,
    LOCAL_DIR,
    LYRICS_TR_DIR,
    STATE_FILE,
    PUBLIC_DIR,
    APP_CSP,
    MIME_TYPES,
    CUSTOM_BG_MIME,
    CUSTOM_BG_EXT_BY_MIME,
    CUSTOM_BG_VIDEO_EXTS,
    CUSTOM_BG_ANIM_EXTS,
    LOCAL_AUDIO_EXT_RE,
    AUDIO_MIME_BY_EXT,
    classifyCustomBgKind,
    resolveCustomBgPath,
    readRawBuffer,
    readJsonBody,
    readUserState,
    writeUserState,
    safeOfflineKey,
    getOfflineEntryPath,
    readOfflineIndex,
    writeOfflineIndex,
    parseLocalFilename,
    scanLocalAudioFiles,
    pipeSafeStream,
    isAllowedMediaProxyUrl,
    isLocalOriginAllowed,
    streamDiskFileWithRange,
    sendJson,
    detectCoverExt
  };
}

module.exports = { createStateStore };
