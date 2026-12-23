'use strict';

const fs = require('fs');
const path = require('path');

function createSoundCloud({ net, textMatch, cacheDir = '' }) {
  const { normalizeText, scoreCandidate, parseArtistTitleForAudio } = textMatch;

// --- SoundCloud client_id scraper + RAM & disk cache (24h disk TTL for instant Zero-VPN startup) ---
let scClientId = null;
let scClientIdAt = 0;
const cidCacheFile = cacheDir ? path.join(cacheDir, 'sc-client-id.json') : '';

function readCachedCidFromDisk() {
  if (!cidCacheFile) return null;
  try {
    if (!fs.existsSync(cidCacheFile)) return null;
    const d = JSON.parse(fs.readFileSync(cidCacheFile, 'utf8'));
    if (d && /^[a-zA-Z0-9]{32}$/.test(d.id) && Date.now() - Number(d.at || 0) < 1000 * 60 * 60 * 24) {
      return d;
    }
  } catch {}
  return null;
}

function saveCachedCidToDisk(id) {
  if (!cidCacheFile || !id) return;
  try {
    fs.writeFileSync(cidCacheFile, JSON.stringify({ id, at: Date.now() }), 'utf8');
  } catch {}
}

async function getScClientId(forceRefresh = false) {
  if (!forceRefresh && scClientId && Date.now() - scClientIdAt < 1000 * 60 * 60 * 6) {
    return scClientId;
  }
  if (!forceRefresh && !scClientId) {
    const disk = readCachedCidFromDisk();
    if (disk) {
      scClientId = disk.id;
      scClientIdAt = disk.at;
      return scClientId;
    }
  }

  const pages = ['https://soundcloud.com', 'https://m.soundcloud.com'];
  for (const pageUrl of pages) {
    try {
      const html = await (await net.netFetch(pageUrl, { timeoutMs: 4500 })).text();
      const scripts = [
        ...html.matchAll(/https:\/\/(?:a-v2|m)\.sndcdn\.com\/(?:assets|_next\/static\/chunks)\/[^"'\s]+\.js/g)
      ].map(m => m[0]);
      for (const src of scripts.reverse().slice(0, 8)) {
        try {
          const js = await (await net.netFetch(src, { timeoutMs: 4500 })).text();
          const match = js.match(/client_id["']?\s*[:=]\s*["']([a-zA-Z0-9]{32})["']/);
          if (match) {
            scClientId = match[1];
            scClientIdAt = Date.now();
            saveCachedCidToDisk(scClientId);
            return scClientId;
          }
        } catch {}
      }
    } catch {}
  }

  // Day-1 Zero-VPN resilience: if ISP hard-drops soundcloud.com homepage while api-v2.soundcloud.com works,
  // verify a known public web client_id against api-v2 before failing.
  const PUBLIC_FALLBACK_IDS = ['wWpjnJprPZHR7iMxKjkXiVEcOEGPrC6t'];
  for (const cand of PUBLIC_FALLBACK_IDS) {
    if (forceRefresh && cand === scClientId) continue;
    try {
      const r = await net.netFetch(`https://api-v2.soundcloud.com/search/tracks?q=a&limit=1&client_id=${cand}`, { timeoutMs: 4000 });
      if (r.ok) {
        scClientId = cand;
        scClientIdAt = Date.now();
        saveCachedCidToDisk(scClientId);
        return scClientId;
      }
    } catch {}
  }
  throw new Error('Failed to scrape SoundCloud client_id');
}

async function scFetchJson(endpoint) {
  let cid = await getScClientId();
  const buildUrl = (c) => `${endpoint}${endpoint.includes('?') ? '&' : '?'}client_id=${c}`;
  let res = await net.netFetch(buildUrl(cid), { timeoutMs: 4500 });
  if (res.status === 401 || res.status === 403) {
    cid = await getScClientId(true);
    res = await net.netFetch(buildUrl(cid), { timeoutMs: 4500 });
  }
  if (!res.ok) throw new Error(`SoundCloud HTTP ${res.status}`);
  return res.json();
}

function normalizeScArtwork(url) {
  if (!url) return '';
  return url.replace('-large.', '-t500x500.');
}

// RAM cache of full SoundCloud track objects (transcodings + track_authorization) captured during search/artist/flow
// so clicking a track skips the redundant GET /tracks/{id} round-trip (-400ms latency!).
const scTrackMetaCache = new Map();
function cacheScTrackMeta(t) {
  if (!t || !t.id || !t.media?.transcodings?.length) return;
  const key = String(t.id);
  if (scTrackMetaCache.has(key)) scTrackMetaCache.delete(key);
  scTrackMetaCache.set(key, { track: t, at: Date.now() });
  while (scTrackMetaCache.size > 600) {
    scTrackMetaCache.delete(scTrackMetaCache.keys().next().value);
  }
}
function getCachedScTrackMeta(rawId) {
  const hit = scTrackMetaCache.get(String(rawId));
  if (hit && Date.now() - hit.at < 1000 * 60 * 15) return hit.track;
  scTrackMetaCache.delete(String(rawId));
  return null;
}

function normalizeScTrack(t) {
  cacheScTrackMeta(t);
  return {
    id: `sc:${t.id}`,
    rawId: String(t.id),
    source: 'soundcloud',
    title: t.title || 'Untitled',
    artist: t.user?.username || 'Unknown',
    artistId: t.user?.id ? `sc:${t.user.id}` : null,
    artwork: normalizeScArtwork(t.artwork_url || t.user?.avatar_url),
    duration: Math.round((t.full_duration || t.duration || 0) / 1000),
    isSnip: t.policy === 'SNIP',
    permalink: t.permalink_url || ''
  };
}

function normalizeScUser(u) {
  return {
    id: `sc:${u.id}`,
    rawId: String(u.id),
    source: 'soundcloud',
    name: u.username || u.full_name || 'Unknown',
    avatar: normalizeScArtwork(u.avatar_url),
    followers: u.followers_count || 0,
    trackCount: u.track_count || 0,
    permalink: u.permalink_url || ''
  };
}

// Batch-hydrate stub SoundCloud playlist track objects ({ id } without title/media) in chunks of 50!
async function hydrateScPlaylistTracks(rawTracks = []) {
  if (!Array.isArray(rawTracks) || !rawTracks.length) return [];
  const fullById = new Map();
  const missingIds = [];

  for (const t of rawTracks) {
    if (!t || !t.id) continue;
    if (t.title && t.user) fullById.set(String(t.id), t);
    else missingIds.push(String(t.id));
  }

  if (missingIds.length) {
    const chunks = [];
    for (let i = 0; i < missingIds.length; i += 50) {
      chunks.push(missingIds.slice(i, i + 50));
    }
    const fetched = await Promise.allSettled(
      chunks.map(ids => scFetchJson(`https://api-v2.soundcloud.com/tracks?ids=${ids.join(',')}`))
    );
    for (const res of fetched) {
      if (res.status === 'fulfilled' && Array.isArray(res.value)) {
        for (const t of res.value) {
          if (t && t.id && t.title) fullById.set(String(t.id), t);
        }
      }
    }
  }

  const ordered = [];
  for (const t of rawTracks) {
    const full = t?.id ? fullById.get(String(t.id)) : null;
    if (full && full.title) ordered.push(normalizeScTrack(full));
  }
  return ordered;
}

async function resolveScStreamFromTrackObj(trackObj) {
  if (!trackObj || trackObj.policy === 'SNIP') return null;
  const cid = await getScClientId();
  const transcodings = (trackObj.media?.transcodings || []).filter(tr => {
    const proto = (tr.format?.protocol || '').toLowerCase();
    const mime = (tr.format?.mime_type || '').toLowerCase();
    const preset = (tr.preset || '').toLowerCase();
    if (proto.includes('encrypted')) return false;
    // hls.js MSE cannot decode Ogg/Opus segments cleanly (causes silent playback in WebView2!)
    if (proto.includes('hls') && (mime.includes('ogg') || preset.includes('opus'))) return false;
    return true;
  });
  const auth = trackObj.track_authorization || '';

  const sorted = [...transcodings].sort((a, b) => {
    const score = (tr) => {
      const proto = tr.format?.protocol || '';
      const mime = tr.format?.mime_type || '';
      const preset = tr.preset || '';
      if (proto === 'progressive' && mime === 'audio/mpeg') return 110;
      if (proto === 'progressive') return 100;
      if (mime === 'audio/mpeg') return 92;
      if (preset === 'aac_160k') return 88;
      if (mime.includes('audio/mp4')) return 82;
      if (preset === 'abr_sq') return 10;
      return 50;
    };
    return score(b) - score(a);
  });

  for (const tr of sorted) {
    const sep = tr.url.includes('?') ? '&' : '?';
    const url = `${tr.url}${sep}client_id=${cid}${auth ? `&track_authorization=${encodeURIComponent(auth)}` : ''}`;
    try {
      const res = await net.netFetch(url, { timeoutMs: 4500 });
      if (!res.ok) continue;
      const data = await res.json();
      if (data.url && !data.url.includes('/cenc/') && !data.url.includes('/cbcs/')) {
        const rawProto = tr.format?.protocol || '';
        const isHls = rawProto.includes('hls') || data.url.includes('.m3u8');
        return {
          url: isHls ? `/api/hls?url=${encodeURIComponent(data.url)}` : `/api/proxy?url=${encodeURIComponent(data.url)}`,
          protocol: isHls ? 'hls' : 'progressive',
          matchedVia: 'soundcloud',
          scTrackId: String(trackObj.id || ''),
          isSnip: false
        };
      }
    } catch {}
  }
  return null;
}

const UNWANTED_VARIANT_RE = /\b(?:remix|slowed|reverb|sped\s*up|speed\s*up|nightcore\w*|daycore|8d|bass\s*boost\w*|instrumental|karaoke|cover|live|acoustic|mashup|edit|bootleg|flip|hoodtrap)\b/i;

function isPlayableUnencryptedScTrack(t) {
  if (!t || t.policy === 'SNIP') return false;
  return (t.media?.transcodings || []).some(tr => {
    const p = (tr.format?.protocol || '').toLowerCase();
    const m = (tr.format?.mime_type || '').toLowerCase();
    const pr = (tr.preset || '').toLowerCase();
    return !p.includes('encrypted') && !(p.includes('hls') && (m.includes('ogg') || pr.includes('opus')));
  });
}

async function resolveScByQuery(artist, title, targetDurSec = 0, excludeRawId = '') {
  const parsed = parseArtistTitleForAudio(artist, title);
  const reqArtist = parsed.artist || artist || '';
  const reqTitle = parsed.title || title || '';
  const reqWantsVariant = UNWANTED_VARIANT_RE.test(String(title || ''));

  const scoreScPool = (list, titleOnly = false) => {
    return (list || [])
      .filter(t => String(t.id) !== String(excludeRawId) && isPlayableUnencryptedScTrack(t))
      .map(t => {
        const candTitle = t.title || '';
        const candArtist = t.user?.username || '';
        const candDurSec = Math.round((t.duration || 0) / 1000);
        let score = scoreCandidate({
          candTitle,
          candArtist,
          candDurSec,
          reqTitle,
          reqArtist: titleOnly ? '' : reqArtist,
          reqDurSec: targetDurSec
        });
        if (!reqWantsVariant && UNWANTED_VARIANT_RE.test(candTitle)) score -= 55;
        // Exact title + duration lock for reposted tracks (e.g. vers1zee - Компромат 2:48 -> CUPSIZE - Компромат 2:48)
        if (titleOnly && targetDurSec > 30 && candDurSec > 30) {
          const diff = Math.abs(candDurSec - targetDurSec);
          if (diff <= 3) score += 35;
          else if (diff <= 6) score += 18;
          else if (diff > 18) score -= 45;
        }
        return { t, score };
      })
      .filter(x => x.score >= (titleOnly ? 62 : 48))
      .sort((a, b) => b.score - a.score);
  };

  // Pass 1: Artist + Title
  const q1 = `${reqArtist} ${reqTitle}`.trim();
  if (q1) {
    try {
      const d1 = await scFetchJson(`https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(q1)}&limit=18`);
      const scored1 = scoreScPool(d1.collection, false);
      for (const { t } of scored1.slice(0, 3)) {
        const stream = await resolveScStreamFromTrackObj(t);
        if (stream) return { ...stream, matchedTitle: t.title };
      }
    } catch {}
  }

  // Pass 2: Title-only + strict duration match (catches SoundCloud fan-reposters whose handle != real artist!)
  if (reqTitle.length >= 3 && normalizeText(reqTitle) !== normalizeText(q1)) {
    try {
      const d2 = await scFetchJson(`https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(reqTitle)}&limit=18`);
      const scored2 = scoreScPool(d2.collection, true);
      for (const { t } of scored2.slice(0, 3)) {
        const stream = await resolveScStreamFromTrackObj(t);
        if (stream) return { ...stream, matchedTitle: t.title };
      }
    } catch {}
  }

  return null;
}

  return {
    getScClientId,
    scFetchJson,
    normalizeScArtwork,
    cacheScTrackMeta,
    getCachedScTrackMeta,
    normalizeScTrack,
    normalizeScUser,
    hydrateScPlaylistTracks,
    resolveScStreamFromTrackObj,
    isPlayableUnencryptedScTrack,
    resolveScByQuery
  };
}

module.exports = { createSoundCloud };
