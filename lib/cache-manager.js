'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const MB = 1024 * 1024;

function createCacheManager({
  cacheDir,
  offlineDir,
  customBgDir,
  coversDir,
  limits = {}
}) {
  const imgCacheDir = path.join(cacheDir, 'img');
  const lyricsTrDir = path.join(cacheDir, 'lyrics-tr');

  const caps = {
    audioBytes: limits.audioBytes ?? 500 * MB,
    imgBytes: limits.imgBytes ?? 150 * MB,
    lyricsBytes: limits.lyricsBytes ?? 20 * MB
  };

  let pruneInFlight = null;
  let lastPruneAt = 0;
  let scheduledTimer = null;

  async function scanDirFiles(dir, { recursive = false, filesOnly = true } = {}) {
    const out = [];
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return out;
    }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (recursive) {
          const nested = await scanDirFiles(full, { recursive: true, filesOnly });
          for (const item of nested) out.push(item);
        }
        continue;
      }
      if (!ent.isFile() && filesOnly) continue;
      try {
        const st = await fsp.stat(full);
        out.push({ path: full, size: st.size || 0, mtimeMs: st.mtimeMs || 0 });
      } catch {}
    }
    return out;
  }

  async function sumDir(dir, recursive = false) {
    const files = await scanDirFiles(dir, { recursive });
    let bytes = 0;
    for (const f of files) bytes += f.size;
    return { bytes, files: files.length };
  }

  async function pruneBucket(dir, maxBytes) {
    const files = await scanDirFiles(dir, { recursive: false });
    let total = 0;
    for (const f of files) total += f.size;
    if (total <= maxBytes) return { removedFiles: 0, freedBytes: 0, remainingBytes: total };

    // Evict oldest modified files first (LRU by mtime) down to 85% of cap to avoid thrashing
    files.sort((a, b) => a.mtimeMs - b.mtimeMs);
    const targetBytes = Math.floor(maxBytes * 0.85);
    let removedFiles = 0;
    let freedBytes = 0;

    for (const f of files) {
      if (total <= targetBytes) break;
      try {
        await fsp.unlink(f.path);
        total -= f.size;
        freedBytes += f.size;
        removedFiles += 1;
      } catch {}
    }
    return { removedFiles, freedBytes, remainingBytes: Math.max(0, total) };
  }

  async function pruneNow() {
    if (pruneInFlight) return pruneInFlight;
    pruneInFlight = (async () => {
      try {
        const [audio, img, lyrics] = await Promise.all([
          pruneBucket(cacheDir, caps.audioBytes),
          pruneBucket(imgCacheDir, caps.imgBytes),
          pruneBucket(lyricsTrDir, caps.lyricsBytes)
        ]);
        lastPruneAt = Date.now();
        return {
          removedFiles: audio.removedFiles + img.removedFiles + lyrics.removedFiles,
          freedBytes: audio.freedBytes + img.freedBytes + lyrics.freedBytes,
          buckets: { audio, img, lyrics }
        };
      } finally {
        pruneInFlight = null;
      }
    })();
    return pruneInFlight;
  }

  function schedulePrune(delayMs = 15000) {
    if (Date.now() - lastPruneAt < 5 * 60 * 1000) return;
    if (scheduledTimer) return;
    scheduledTimer = setTimeout(() => {
      scheduledTimer = null;
      pruneNow().catch(() => {});
    }, delayMs);
    if (scheduledTimer.unref) scheduledTimer.unref();
  }

  async function getStats() {
    const [audio, img, lyrics, offline, customBg, covers] = await Promise.all([
      sumDir(cacheDir, false),
      sumDir(imgCacheDir, false),
      sumDir(lyricsTrDir, false),
      offlineDir ? sumDir(offlineDir, true) : Promise.resolve({ bytes: 0, files: 0 }),
      customBgDir ? sumDir(customBgDir, false) : Promise.resolve({ bytes: 0, files: 0 }),
      coversDir ? sumDir(coversDir, false) : Promise.resolve({ bytes: 0, files: 0 })
    ]);

    const tempBytes = audio.bytes + img.bytes + lyrics.bytes;
    const tempFiles = audio.files + img.files + lyrics.files;
    return {
      temp: {
        bytes: tempBytes,
        files: tempFiles,
        audioBytes: audio.bytes,
        imgBytes: img.bytes,
        lyricsBytes: lyrics.bytes,
        limits: caps
      },
      offline,
      customBg,
      covers,
      totalBytes: tempBytes + offline.bytes + customBg.bytes + covers.bytes
    };
  }

  async function clearTempCache() {
    // Strictly wipes ONLY temporary cache/ files; never touches data/* (user state, offline, covers, custom backgrounds, local)
    const buckets = [cacheDir, imgCacheDir, lyricsTrDir];
    let freedBytes = 0;
    let freedFiles = 0;

    for (const dir of buckets) {
      const files = await scanDirFiles(dir, { recursive: false });
      for (const f of files) {
        try {
          await fsp.unlink(f.path);
          freedBytes += f.size;
          freedFiles += 1;
        } catch {}
      }
    }

    const stats = await getStats();
    return { ok: true, freedBytes, freedFiles, stats };
  }

  // Delayed non-blocking startup prune + gentle background periodic check
  const bootTimer = setTimeout(() => { pruneNow().catch(() => {}); }, 8000);
  if (bootTimer.unref) bootTimer.unref();

  const periodicTimer = setInterval(() => { pruneNow().catch(() => {}); }, 30 * 60 * 1000);
  if (periodicTimer.unref) periodicTimer.unref();

  return {
    getStats,
    clearTempCache,
    pruneNow,
    schedulePrune
  };
}

module.exports = { createCacheManager };
