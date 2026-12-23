'use strict';

const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { spawn } = require('child_process');

function createStreamResolver({ net, soundcloud, youtube, catalog, stateStore, ua }) {
  const UA = ua;
  const {
    OFFLINE_DIR,
    safeOfflineKey,
    getOfflineEntryPath,
    readOfflineIndex,
    writeOfflineIndex
  } = stateStore;
  const {
    scFetchJson,
    cacheScTrackMeta,
    getCachedScTrackMeta,
    resolveScStreamFromTrackObj,
    resolveScByQuery
  } = soundcloud;
  const {
    getYt,
    downloadUrlViaYtDlp,
    downloadYtAudioCached,
    resolveYouTubeDirectStream,
    resolveYouTubeAudio
  } = youtube;
  const { findCleanStudioAnalog } = catalog;

// --- Stream cache (20 min TTL) ---
const streamCache = new Map();
function getCachedStream(key) {
  const entry = streamCache.get(key);
  if (entry && Date.now() - entry.at < 1000 * 60 * 20) return entry.value;
  streamCache.delete(key);
  return null;
}
function setCachedStream(key, value) {
  if (streamCache.size > 200) {
    const oldest = streamCache.keys().next().value;
    streamCache.delete(oldest);
  }
  streamCache.set(key, { value, at: Date.now() });
}

// --- Hot RAM LRU Cache for Rewritten HLS Manifests & First Audio Segments (40MB cap, <1ms hits) ---
const hlsRamCache = new Map(); // rawM3u8Url -> { rewritten, warmUrls, at }
const segRamCache = new Map(); // cacheKey -> { buf, status, headers, at }
let segRamBytes = 0;
const SEG_RAM_MAX_BYTES = 40 * 1024 * 1024;

function putSegRam(key, entry) {
  if (!entry?.buf || entry.buf.length > 2.5 * 1024 * 1024) return;
  const prev = segRamCache.get(key);
  if (prev) { segRamBytes -= prev.buf.length; segRamCache.delete(key); }
  segRamCache.set(key, entry);
  segRamBytes += entry.buf.length;
  while (segRamBytes > SEG_RAM_MAX_BYTES && segRamCache.size > 1) {
    const oldestKey = segRamCache.keys().next().value;
    const old = segRamCache.get(oldestKey);
    if (old) segRamBytes -= old.buf.length;
    segRamCache.delete(oldestKey);
  }
}

function getSegRam(key) {
  const hit = segRamCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > 1000 * 60 * 12) {
    segRamBytes -= hit.buf.length;
    segRamCache.delete(key);
    return null;
  }
  segRamCache.delete(key);
  segRamCache.set(key, hit);
  return hit;
}

async function fetchAndRewriteHls(target) {
  const cached = hlsRamCache.get(target);
  if (cached && Date.now() - cached.at < 1000 * 60 * 10) return cached;

  const upstream = await net.netFetch(target, { timeoutMs: 7000 });
  if (!upstream.ok) return { errorStatus: upstream.status };
  const m3u8 = await upstream.text();
  const base = new URL(target);
  const warmUrls = [];

  const rewritten = m3u8.split('\n').map(line => {
    const trimmed = line.trim();
    if (!trimmed) return line;
    if (trimmed.startsWith('#')) {
      return line.replace(/URI="([^"]+)"/g, (full, u) => {
        if (u.startsWith('data:')) return full;
        const abs = new URL(u, base).toString();
        if (warmUrls.length < 4) warmUrls.push(abs);
        return `URI="/api/proxy?url=${encodeURIComponent(abs)}"`;
      });
    }
    const abs = new URL(trimmed, base).toString();
    if (warmUrls.length < 4) warmUrls.push(abs);
    return `/api/proxy?url=${encodeURIComponent(abs)}`;
  }).join('\n');

  const entry = { rewritten, warmUrls, at: Date.now() };
  if (hlsRamCache.size > 120) hlsRamCache.delete(hlsRamCache.keys().next().value);
  hlsRamCache.set(target, entry);
  return entry;
}

async function warmProxySegment(target, rangeHeader = '') {
  const isGoogleVideo = /googlevideo\.com/i.test(target);
  const isIosGv = isGoogleVideo && /[?&]c=IOS\b/i.test(target);
  const headers = {
    'User-Agent': isIosGv
      ? 'com.google.ios.youtube/19.29.1 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X;)'
      : UA
  };
  let effectiveRange = rangeHeader || '';
  if (isGoogleVideo && !effectiveRange) {
    const clenMatch = target.match(/[?&]clen=(\d+)/);
    const totalBytes = clenMatch ? Number(clenMatch[1]) : 0;
    const end = totalBytes > 0 ? Math.min(1048575, totalBytes - 1) : 1048575;
    effectiveRange = `bytes=0-${end}`;
  }
  if (effectiveRange) headers['Range'] = effectiveRange;

  const cacheKey = `${target}::${effectiveRange}`;
  if (getSegRam(cacheKey)) return;

  try {
    const upstream = await net.netFetch(target, { headers, timeoutMs: 9000 });
    if (!upstream.ok && upstream.status !== 206) return;
    const buf = upstream._rawBuffer ? upstream._rawBuffer : Buffer.from(await upstream.arrayBuffer());
    if (!buf.length || buf.length > 2.5 * 1024 * 1024) return;
    const outHeaders = {
      'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=3600',
      'Content-Length': String(buf.length)
    };
    if (upstream.headers.get('content-range')) outHeaders['Content-Range'] = upstream.headers.get('content-range');
    putSegRam(cacheKey, { buf, status: upstream.status, headers: outHeaders, at: Date.now() });
  } catch {}
}

async function warmResolvedStream(info) {
  if (!info || !info.url) return;
  try {
    if (info.protocol === 'hls' && info.url.startsWith('/api/hls?url=')) {
      const m3u8Url = decodeURIComponent(info.url.slice('/api/hls?url='.length));
      const hlsData = await fetchAndRewriteHls(m3u8Url);
      if (hlsData?.warmUrls?.length) {
        // Warm init.mp4 + first 2 audio segments in parallel so playback starts in <5ms!
        await Promise.allSettled(hlsData.warmUrls.slice(0, 3).map(u => warmProxySegment(u)));
      }
    } else if (info.url.startsWith('/api/proxy?url=')) {
      const rawUrl = decodeURIComponent(info.url.slice('/api/proxy?url='.length));
      await warmProxySegment(rawUrl, '');
    }
  } catch {}
}

// Shared deduplicated stream resolver (used by both /api/stream-info and background /api/prefetch!)
const inFlightStreamResolves = new Map();

async function resolveTrackStream({ id, artist, title, duration = 0, preview = '', permalink = '', forceFallback = false, noSwap = false, failedVia = '', excludeScId = '' }) {
  const prevPrimary = getCachedStream(id) || getCachedStream(`${id}::raw`);
  const prevVia = failedVia || prevPrimary?.matchedVia || '';
  const prevScId = excludeScId || prevPrimary?.scTrackId || '';

  if (forceFallback) {
    // Always purge stale/broken cache entries on explicit recovery!
    streamCache.delete(id);
    streamCache.delete(`${id}::raw`);
    streamCache.delete(`${id}::fb`);
  }

  const cacheKey = `${id}${forceFallback ? `::fb:${prevVia || 'any'}` : ''}${noSwap ? '::raw' : ''}`;
  if (!forceFallback) {
    const cached = getCachedStream(cacheKey);
    if (cached) return cached;
  }
  if (inFlightStreamResolves.has(cacheKey)) return inFlightStreamResolves.get(cacheKey);

  const task = (async () => {
    const [prefix, rawId] = String(id || '').split(':');
    const relayActive = net.isRelayMode();
    const ytAvailable = net.isYoutubeAvailable();
    let result = null;

    if (prefix === 'sc') {
      // Safe Clean Swap: only when YouTube is actually reachable and outside Relay mode
      if (ytAvailable && !relayActive && !forceFallback && !noSwap && artist && title && duration >= 40) {
        try {
          const studioMeta = await findCleanStudioAnalog({ artist, title, duration });
          if (studioMeta) {
            const studioStream = await resolveYouTubeAudio(studioMeta.artist, studioMeta.title, studioMeta.duration).catch(() => null);
            if (studioStream && studioStream.url && !studioStream.isSnip) {
              result = {
                ...studioStream,
                swapped: true,
                swapLabel: 'Studio',
                swapTrack: studioMeta,
                originalScId: id
              };
            }
          }
        } catch {}
      }

      let trackObj = null;
      if (!result && !forceFallback) {
        try {
          // Fast path: reuse transcodings captured during search/artist/flow (-400ms!)
          trackObj = getCachedScTrackMeta(rawId);
          if (trackObj) result = await resolveScStreamFromTrackObj(trackObj);
          if (!result) {
            trackObj = await scFetchJson(`https://api-v2.soundcloud.com/tracks/${encodeURIComponent(rawId)}`);
            cacheScTrackMeta(trackObj);
            result = await resolveScStreamFromTrackObj(trackObj);
          }
        } catch {}
      }

      // If SC upload is DRM-encrypted (cbcs/cenc), SNIP, or failed mid-play, find an unencrypted SC sibling upload!
      if (!result && (artist || title)) {
        result = await resolveScByQuery(artist, title, duration, prevScId || rawId).catch(() => null);
      }

      if (!result && !relayActive) {
        const scUrl = permalink || trackObj?.permalink_url || '';
        if (scUrl && trackObj?.policy !== 'SNIP') {
          const scCached = await downloadUrlViaYtDlp(`sc_${rawId}`, scUrl);
          if (scCached) {
            result = {
              url: `/api/cached-audio?file=${encodeURIComponent(scCached)}`,
              protocol: 'progressive',
              matchedVia: 'soundcloud-cached',
              isSnip: false
            };
          }
        }
      }

      if (!result && ytAvailable && (artist || title)) {
        result = await resolveYouTubeAudio(artist, title, duration, { skipDirect: forceFallback && !relayActive });
      }
    } else {
      // Spotify / Deezer / YTM track:
      // In Relay mode OR when ISP blocks YouTube (ytAvailable=false), SoundCloud HLS/progressive streams
      // are fast, CDN-signed, and work end-to-end without VPN!
      const relayYtCool = relayActive && youtube.isRelayCooldownActive();
      const canUseYt = ytAvailable && !relayYtCool;
      const failedWasYt = /studio-direct|studio-ios|youtube/i.test(prevVia);
      const failedWasSc = /soundcloud/i.test(prevVia);

      if (forceFallback) {
        if (failedWasYt) {
          // YouTube direct stream died -> immediately switch to SoundCloud, then local yt-dlp cache (non-relay)
          result = await resolveScByQuery(artist, title, duration, prevScId).catch(() => null);
          if (!result && canUseYt && !relayActive) {
            if (prefix === 'yt' && rawId) {
              const cachedFile = await downloadYtAudioCached(rawId);
              if (cachedFile) {
                result = { url: `/api/cached-audio?file=${encodeURIComponent(cachedFile)}`, protocol: 'progressive', matchedVia: 'studio', isSnip: false };
              }
            }
            if (!result) result = await resolveYouTubeAudio(artist, title, duration, { skipDirect: true });
          }
        } else if (failedWasSc) {
          // SoundCloud upload died -> try another SC upload excluding previous ID, then YouTube if available
          result = await resolveScByQuery(artist, title, duration, prevScId).catch(() => null);
          if (!result && canUseYt) {
            if (prefix === 'yt' && rawId && !relayActive) {
              const cachedFile = await downloadYtAudioCached(rawId);
              if (cachedFile) {
                result = { url: `/api/cached-audio?file=${encodeURIComponent(cachedFile)}`, protocol: 'progressive', matchedVia: 'studio', isSnip: false };
              }
            }
            if (!result) result = await resolveYouTubeAudio(artist, title, duration, { skipDirect: !relayActive });
          }
        } else {
          // Unknown primary failure -> try SoundCloud first, then yt-dlp/YouTube if available
          result = await resolveScByQuery(artist, title, duration, prevScId).catch(() => null);
          if (!result && canUseYt) {
            result = await resolveYouTubeAudio(artist, title, duration, { skipDirect: !relayActive });
          }
        }
      } else {
        const preferScFirst = relayActive || !canUseYt;

        if (preferScFirst) {
          result = await resolveScByQuery(artist, title, duration).catch(() => null);
          if (!result && canUseYt) {
            if (prefix === 'yt' && rawId) {
              try { result = await resolveYouTubeDirectStream(await getYt(), rawId); } catch {}
            }
            if (!result) result = await resolveYouTubeAudio(artist, title, duration);
          }
        } else {
          if (prefix === 'yt' && rawId) {
            try { result = await resolveYouTubeDirectStream(await getYt(), rawId); } catch {}
            if (!result && !relayActive) {
              const cachedFile = await downloadYtAudioCached(rawId);
              if (cachedFile) {
                result = { url: `/api/cached-audio?file=${encodeURIComponent(cachedFile)}`, protocol: 'progressive', matchedVia: 'studio', isSnip: false };
              }
            }
          }
          if (!result) result = await resolveYouTubeAudio(artist, title, duration);
          if (!result) result = await resolveScByQuery(artist, title, duration).catch(() => null);
        }
      }

      if (!result && preview) {
        result = {
          url: `/api/proxy?url=${encodeURIComponent(preview)}`,
          protocol: 'progressive',
          matchedVia: 'preview',
          isSnip: true
        };
      }
    }

    if (result) {
      setCachedStream(cacheKey, result);
      if (forceFallback && !result.isSnip) {
        // Promote recovered healthy stream as primary cache so future plays & prefetches start clean immediately!
        setCachedStream(id, result);
      }
    }
    return result;
  })().finally(() => {
    inFlightStreamResolves.delete(cacheKey);
  });

  inFlightStreamResolves.set(cacheKey, task);
  return task;
}

async function saveTrackOffline(track) {
  if (!track || !track.id) throw new Error('Некорректный трек');
  const existing = getOfflineEntryPath(track.id);
  if (existing) {
    return { ok: true, id: track.id, cached: true };
  }
  const info = await resolveTrackStream({
    id: track.id,
    artist: track.artist || '',
    title: track.title || '',
    duration: Number(track.duration || 0),
    preview: track.previewUrl || '',
    permalink: track.permalink || ''
  });
  if (!info || !info.url) throw new Error('Поток не найден');

  const key = safeOfflineKey(track.id);
  let targetExt = '.mp3';
  const chunks = [];

  if (info.protocol === 'hls' && info.url.startsWith('/api/hls?url=')) {
    const rawM3u = decodeURIComponent(info.url.slice('/api/hls?url='.length));
    const m3uRes = await net.netFetch(rawM3u, { headers: { 'User-Agent': UA }, timeoutMs: 8000 });
    if (!m3uRes.ok) throw new Error('Ошибка загрузки HLS');
    const text = await m3uRes.text();
    const lines = text.split(/\r?\n/);
    const segUrls = [];
    let isFmp4 = false;
    for (const line of lines) {
      const tr = line.trim();
      if (tr.startsWith('#EXT-X-MAP:')) {
        const m = tr.match(/URI="([^"]+)"/);
        if (m) {
          isFmp4 = true;
          segUrls.push(new URL(m[1], rawM3u).toString());
        }
      } else if (tr && !tr.startsWith('#')) {
        segUrls.push(new URL(tr, rawM3u).toString());
      }
    }
    if (!segUrls.length) throw new Error('Пустой HLS манифест');
    targetExt = isFmp4 ? '.m4a' : '.mp3';
    // Download segments sequentially in parallel batches of 6
    for (let i = 0; i < segUrls.length; i += 6) {
      const batch = segUrls.slice(i, i + 6);
      const bufs = await Promise.all(batch.map(async (u) => {
        const sr = await net.netFetch(u, { headers: { 'User-Agent': UA }, timeoutMs: 12000 });
        if (!sr.ok) throw new Error(`HTTP ${sr.status}`);
        return Buffer.from(await sr.arrayBuffer());
      }));
      chunks.push(...bufs);
    }
  } else {
    const rawUrl = info.url.startsWith('/api/proxy?url=')
      ? decodeURIComponent(info.url.slice('/api/proxy?url='.length))
      : info.url;
    const isIos = /googlevideo\.com/i.test(rawUrl) && /[?&]c=IOS\b/i.test(rawUrl);
    const r = await net.netFetch(rawUrl, {
      headers: { 'User-Agent': isIos ? 'com.google.ios.youtube/19.29.1 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X;)' : UA },
      timeoutMs: 25000
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('webm')) targetExt = '.webm';
    else if (ct.includes('mp4') || ct.includes('m4a')) targetExt = '.m4a';
    else if (ct.includes('ogg')) targetExt = '.ogg';
    chunks.push(Buffer.from(await r.arrayBuffer()));
  }

  const fullBuf = Buffer.concat(chunks);
  if (fullBuf.length < 4096) throw new Error('Файл слишком маленький');

  const outPath = path.join(OFFLINE_DIR, key + targetExt);
  fs.writeFileSync(outPath, fullBuf);

  // If ffmpeg is present on PATH and we concatenated fMP4 HLS segments, remux with +faststart for clean seeking
  if (info.protocol === 'hls' && targetExt === '.m4a') {
    await new Promise((resolve) => {
      const fixedPath = outPath + '.fixed.m4a';
      const ff = spawn('ffmpeg', ['-y', '-i', outPath, '-c', 'copy', '-movflags', '+faststart', fixedPath], { windowsHide: true });
      ff.on('error', () => resolve());
      ff.on('close', (code) => {
        if (code === 0 && fs.existsSync(fixedPath) && fs.statSync(fixedPath).size > 4096) {
          try { fs.renameSync(fixedPath, outPath); } catch {}
        } else {
          try { if (fs.existsSync(fixedPath)) fs.unlinkSync(fixedPath); } catch {}
        }
        resolve();
      });
    });
  }
  if (track.artwork) net.prefetchImageToDisk(track.artwork).catch(() => {});

  const list = readOfflineIndex().filter(t => t.id !== track.id);
  list.unshift({
    id: track.id,
    rawId: track.rawId || '',
    source: track.source || 'spotify',
    title: track.title || '',
    artist: track.artist || '',
    artistId: track.artistId || null,
    artwork: track.artwork || '',
    duration: Number(track.duration || 0),
    sizeBytes: fullBuf.length,
    savedAt: Date.now()
  });
  writeOfflineIndex(list);
  return { ok: true, id: track.id, sizeBytes: fullBuf.length };
}

  function clearStreamCache() {
    streamCache.clear();
  }

  return {
    streamCache,
    getCachedStream,
    setCachedStream,
    clearStreamCache,
    putSegRam,
    getSegRam,
    fetchAndRewriteHls,
    warmProxySegment,
    warmResolvedStream,
    resolveTrackStream,
    saveTrackOffline
  };
}

module.exports = { createStreamResolver };
