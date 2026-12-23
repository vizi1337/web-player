'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { Innertube } = require('youtubei.js');

function createYoutube({ net, ytdlpBin, cacheDir, cacheManager, textMatch }) {
  const YTDLP_BIN = ytdlpBin;
  const CACHE_DIR = cacheDir;
  const { normalizeText, scoreCandidate, parseArtistTitleForAudio } = textMatch;

// --- YouTube Music / Innertube singleton routed through active network transport (Local DPI / Relay / Direct) ---
let ytPromise = null;
function getYt() {
  if (!ytPromise) {
    ytPromise = Innertube.create({
      generate_session_locally: true,
      fetch: async (input, init = {}) => {
        const isReq = input && typeof input === 'object' && typeof input.url === 'string';
        const url = typeof input === 'string' ? input : (input?.url || String(input));
        const method = init.method || (isReq ? input.method : 'GET') || 'GET';
        const headers = {};
        const copyHeaders = (h) => {
          if (!h) return;
          if (typeof h.forEach === 'function') h.forEach((v, k) => { headers[k] = v; });
          else Object.assign(headers, h);
        };
        if (isReq) copyHeaders(input.headers);
        copyHeaders(init.headers);

        let body = init.body;
        if (body == null && isReq && method !== 'GET' && method !== 'HEAD') {
          try { body = await input.clone().text(); } catch {}
        }
        const r = await net.netFetch(url, { method, headers, body, timeoutMs: 9000 });
        if (r instanceof Response) return r;
        const buf = r._rawBuffer || Buffer.from(await r.arrayBuffer());
        const outHeaders = new Headers();
        if (r.headers && typeof r.headers.forEach === 'function') {
          r.headers.forEach((v, k) => {
            if (!['content-encoding', 'content-length', 'transfer-encoding'].includes(k.toLowerCase())) {
              outHeaders.set(k, v);
            }
          });
        }
        return new Response(buf, { status: r.status, headers: outHeaders });
      }
    }).catch(err => {
      ytPromise = null;
      throw err;
    });
  }
  return ytPromise;
}

const inFlightDownloads = new Map();

function findCachedAudioFile(videoId) {
  const safeId = videoId.replace(/[^a-zA-Z0-9_-]/g, '');
  for (const ext of ['webm', 'm4a', 'opus', 'mp3', 'ogg']) {
    const file = `${safeId}.${ext}`;
    const full = path.join(CACHE_DIR, file);
    if (fs.existsSync(full) && fs.statSync(full).size > 16384) {
      return file;
    }
  }
  return null;
}

function pruneAudioCache(maxFiles = 40) {
  try {
    const files = fs.readdirSync(CACHE_DIR)
      .filter(f => /\.(webm|m4a|opus|mp3|ogg)$/i.test(f))
      .map(f => ({ f, mtime: fs.statSync(path.join(CACHE_DIR, f)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
    for (const old of files.slice(maxFiles)) {
      fs.unlinkSync(path.join(CACHE_DIR, old.f));
    }
  } catch {}
}

function downloadUrlViaYtDlp(cacheKey, targetUrl) {
  const safeId = String(cacheKey || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (!safeId) return Promise.resolve(null);
  const existing = findCachedAudioFile(safeId);
  if (existing) return Promise.resolve(existing);
  if (inFlightDownloads.has(safeId)) return inFlightDownloads.get(safeId);

  const p = new Promise((resolve) => {
    if (!fs.existsSync(YTDLP_BIN)) return resolve(null);
    const outTpl = path.join(CACHE_DIR, `${safeId}.%(ext)s`);
    const args = [
      '--no-playlist',
      '--no-part',
      '--js-runtimes', 'node',
      ...net.getYtDlpExtraArgs(),
      '-f', 'bestaudio[ext=webm]/bestaudio[ext=m4a]/bestaudio[ext=mp3]/bestaudio',
      '-o', outTpl,
      targetUrl
    ];
    const proc = spawn(YTDLP_BIN, args, { windowsHide: true });
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      inFlightDownloads.delete(safeId);
      const found = findCachedAudioFile(safeId);
      if (found) {
        pruneAudioCache(50);
        cacheManager.schedulePrune();
      }
      resolve(found);
    };
    const timer = setTimeout(() => { try { proc.kill(); } catch {} finish(); }, 28000);
    proc.on('close', () => { clearTimeout(timer); finish(); });
    proc.on('error', () => { clearTimeout(timer); finish(); });
  });

  inFlightDownloads.set(safeId, p);
  return p;
}

function downloadYtAudioCached(videoId) {
  const safeId = videoId.replace(/[^a-zA-Z0-9_-]/g, '');
  return downloadUrlViaYtDlp(safeId, `https://www.youtube.com/watch?v=${safeId}`);
}

let ytRelayCooldownUntil = 0;

async function resolveYouTubeDirectStream(yt, videoId) {
  if (net.isRelayMode() && Date.now() < ytRelayCooldownUntil) return null;
  let sawBotBlock = false;
  for (const client of ['ANDROID_VR', 'IOS']) {
    try {
      const info = await yt.getBasicInfo(videoId, { client });
      if (info?.playability_status?.status === 'LOGIN_REQUIRED') {
        sawBotBlock = true;
        continue;
      }
      const fmts = (info?.streaming_data?.adaptive_formats || [])
        .filter(f => (f.mime_type || '').startsWith('audio/'))
        .sort((a, b) => {
          const aMp4 = (a.mime_type || '').includes('audio/mp4') ? 1 : 0;
          const bMp4 = (b.mime_type || '').includes('audio/mp4') ? 1 : 0;
          if (aMp4 !== bMp4) return bMp4 - aMp4;
          return Number(b.bitrate || 0) - Number(a.bitrate || 0);
        });
      for (const f of fmts) {
        let u = f.url || '';
        if (!u && typeof f.decipher === 'function') {
          try { u = f.decipher(yt.session.player); } catch {}
        }
        if (u && /^https?:\/\//i.test(u)) {
          return {
            url: `/api/proxy?url=${encodeURIComponent(u)}`,
            protocol: 'progressive',
            matchedVia: client === 'ANDROID_VR' ? 'studio-direct' : 'studio-ios',
            isSnip: false
          };
        }
      }
    } catch {}
  }
  if (sawBotBlock && net.isRelayMode()) {
    ytRelayCooldownUntil = Date.now() + 90_000;
  }
  return null;
}

async function resolveYouTubeAudio(artist, title, targetDurSec = 0, opts = {}) {
  if (net.isRelayMode() && Date.now() < ytRelayCooldownUntil) return null;
  const skipDirect = Boolean(opts.skipDirect);
  const parsed = parseArtistTitleForAudio(artist, title);
  const reqArtist = parsed.artist;
  const cleanTitle = parsed.title || String(title || '').trim();
  const query = `${reqArtist} ${cleanTitle}`.trim();
  const candidates = [];

  try {
    const yt = await getYt();
    // Stage 1: YouTube Music official songs
    try {
      const musicSearch = await yt.music.search(query, { type: 'song' });
      for (const s of (musicSearch.songs?.contents || []).slice(0, 7)) {
        if (!s?.id) continue;
        const candArtist = (s.artists || []).map(a => a.name).join(' ');
        const candDurSec = s.duration?.seconds || 0;
        const score = scoreCandidate({
          candTitle: s.title || '',
          candArtist,
          candDurSec,
          reqTitle: cleanTitle,
          reqArtist,
          reqDurSec: targetDurSec
        });
        if (score >= 45) {
          candidates.push({ id: s.id, title: s.title || cleanTitle, score: score + 18 });
        }
      }
    } catch {}

    // Stage 2: Regular YouTube if YTM had no strong match
    const bestYtm = candidates.sort((a, b) => b.score - a.score)[0];
    if (!bestYtm || bestYtm.score < 150) {
      try {
        const vidSearch = await yt.search(`${reqArtist} - ${cleanTitle}`, { type: 'video' });
        for (const v of (vidSearch.videos || []).slice(0, 7)) {
          if (!v?.id) continue;
          const vTitle = v.title?.text || '';
          const vAuthor = v.author?.name || '';
          const vDur = v.duration?.seconds || 0;
          const score = scoreCandidate({
            candTitle: vTitle,
            candArtist: vAuthor,
            candDurSec: vDur,
            reqTitle: cleanTitle,
            reqArtist,
            reqDurSec: targetDurSec
          });
          if (score >= 45) {
            candidates.push({ id: v.id, title: vTitle, score });
          }
        }
      } catch {}
    }
  } catch {}

  // Deduplicate & try top 3 scored candidates:
  // 1) Instant direct Innertube audio/mp4 stream (sub-second start, 100% works through Cloudflare Worker Relay!)
  // 2) yt-dlp local cache fallback (when not in Relay mode)
  const seen = new Set();
  const relayActive = net.isRelayMode();
  candidates.sort((a, b) => b.score - a.score);
  let ytInst = null;
  try { ytInst = await getYt(); } catch {}

  for (const c of candidates) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    if (seen.size > 3) break;

    if (ytInst && !skipDirect) {
      const direct = await resolveYouTubeDirectStream(ytInst, c.id);
      if (direct) return { ...direct, matchedTitle: c.title };
    }

    if (!relayActive) {
      const cachedFile = await downloadYtAudioCached(c.id);
      if (cachedFile) {
        return {
          url: `/api/cached-audio?file=${encodeURIComponent(cachedFile)}`,
          protocol: 'progressive',
          matchedVia: 'studio',
          matchedTitle: c.title,
          isSnip: false
        };
      }
    }
  }

  // Stage 3: Bulletproof yt-dlp direct search fallback (non-Relay mode)
  if (query.length >= 3 && !relayActive) {
    const hash = Buffer.from(normalizeText(query)).toString('base64url').slice(0, 28);
    const cachedFile = await downloadUrlViaYtDlp(`yts_${hash}`, `ytsearch1:${query} audio`);
    if (cachedFile) {
      return {
        url: `/api/cached-audio?file=${encodeURIComponent(cachedFile)}`,
        protocol: 'progressive',
        matchedVia: 'studio-search',
        matchedTitle: cleanTitle,
        isSnip: false
      };
    }
  }

  return null;
}

  function resetYt() {
    ytPromise = null;
  }

  function resetRelayCooldown() {
    ytRelayCooldownUntil = 0;
  }

  function isRelayCooldownActive() {
    return Date.now() < ytRelayCooldownUntil;
  }

  return {
    getYt,
    resetYt,
    resetRelayCooldown,
    isRelayCooldownActive,
    findCachedAudioFile,
    pruneAudioCache,
    downloadUrlViaYtDlp,
    downloadYtAudioCached,
    resolveYouTubeDirectStream,
    resolveYouTubeAudio
  };
}

module.exports = { createYoutube };
