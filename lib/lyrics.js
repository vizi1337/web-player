'use strict';

const fs = require('fs');
const path = require('path');
const { URL } = require('url');

function createLyrics({ net, lyricsTrDir, textMatch, ua }) {
  const LYRICS_TR_DIR = lyricsTrDir;
  const UA = ua;
  const { normalizeText, tokenOverlap } = textMatch;

// --- Multi-Source Live Synced Lyrics (LRCLIB + Musixmatch + NetEase + Lyrics.ovh, strict anti-mismatch) ---
const lyricsCache = new Map();
let mxmToken = null;
let mxmTokenAt = 0;

const MASHUP_RE = /\b(?:mashup|мешап|мэшап|vs\.?)\b/i;
const SPEED_MOD_RE = /nightcor\w*|sped\s*up|speed\s*up|slowed|reverb|daycore|8d\s*audio|bass\s*boost/i;

function cleanLyricsQuery(artist, title) {
  const rawTitle = String(title || '');
  const isMashup = MASHUP_RE.test(rawTitle);
  const isSpeedModified = SPEED_MOD_RE.test(rawTitle);

  let t = rawTitle
    .replace(/\s*[\(\[]\s*(?:feat\.?|ft\.?|with|prod\.?|official|video|audio|lyric\w*|visualizer|slowed\w*|reverb\w*|sped\s*up|speed\s*up|nightcor\w*|daycore\w*|remix\w*|edit\w*|version|hq|hd|explicit|clean|bass\s*boost\w*|cut|full|snippet|leak|demo)[^\)\]]*[\)\]]/gi, '')
    .replace(/\s*[\(\[]\s*[^\)\]]{1,36}\s*[\)\]]\s*$/g, '')
    .replace(/\s*(?:feat\.?|ft\.?)\s+.+$/i, '')
    .replace(/\s*\|.*$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  let a = String(artist || '').split(/[,&]|\bfeat\.?\b|\bft\.?\b/i)[0].replace(/[^\p{L}\p{N}\s.'-]/gu, '').trim();

  // SoundCloud uploads often format title as "Artist - Title" under a repost/fan uploader
  const dash = t.match(/^(.{2,42}?)\s+[-–—]\s+(.{2,})$/);
  const alt = dash ? { artist: dash[1].trim(), title: dash[2].trim() } : null;

  return { artist: a, title: t, alt, isMashup, isSpeedModified };
}

function isLyricsMatchValid(candArtist, candTitle, reqArtist, reqTitle) {
  const normReqT = normalizeText(reqTitle);
  const normCandT = normalizeText(candTitle);
  const titleSim = tokenOverlap(reqTitle, candTitle);
  const exactTitle = normReqT && normCandT && (normCandT === normReqT || normCandT.includes(normReqT));
  if (!exactTitle && titleSim < 0.62) return false;

  const normReqA = normalizeText(reqArtist);
  const normCandA = normalizeText(candArtist);
  if (!normReqA) return exactTitle || titleSim >= 0.8;

  const artistSim = tokenOverlap(reqArtist, candArtist);
  const artistSub = normCandA.includes(normReqA) || normReqA.includes(normCandA) || normCandT.includes(normReqA);
  // Allow fan-channel uploader names like "c'ccups1ze" only if exact title + rough artist similarity OR exact artist match
  if (artistSim >= 0.45 || artistSub) return true;
  if (exactTitle && normReqT.length >= 6) {
    // Check 4+ char common stem between uploader/artist (e.g. "c'ccups1ze" vs "cupsize")
    const letters = (s) => s.replace(/[^a-zа-я0-9]/gi, '').toLowerCase();
    const la = letters(reqArtist), ca = letters(candArtist);
    if (la.length >= 4 && ca.length >= 4 && (la.includes(ca.slice(0, 4)) || ca.includes(la.slice(0, 4)))) return true;
  }
  return false;
}

function scoreLyricsCandidate(cand, reqArtist, reqTitle, reqDur, isSpeedModified = false) {
  if (!isLyricsMatchValid(cand.artistName || '', cand.trackName || '', reqArtist, reqTitle)) return -1;
  const titleSim = tokenOverlap(reqTitle, cand.trackName || '');
  const artistSim = tokenOverlap(reqArtist, cand.artistName || '');
  let score = titleSim * 60 + artistSim * 40;
  if (cand.syncedLyrics && /\[\d+:\d+/.test(cand.syncedLyrics)) score += 45;
  else if (cand.plainLyrics) score += 10;

  if (!isSpeedModified && reqDur > 0 && cand.duration > 0) {
    const diff = Math.abs(cand.duration - reqDur);
    if (diff <= 4) score += 22;
    else if (diff <= 12) score += 8;
    else if (diff > 35) score -= 35;
  }
  return score;
}

async function fetchFromLrcLib(artist, title, durationSec, isSpeedModified = false) {
  let plainFallback = null;

  // 1a. Exact endpoint (skip duration pin when nightcore/slowed)
  try {
    const params = new URLSearchParams({ artist_name: artist, track_name: title });
    if (durationSec > 0 && !isSpeedModified) params.set('duration', String(Math.round(durationSec)));
    const r = await net.netFetch(`https://lrclib.net/api/get?${params.toString()}`, { headers: { 'User-Agent': 'WEB-Player/3.0' }, timeoutMs: 4500 });
    if (r.ok) {
      const d = await r.json();
      if (isLyricsMatchValid(d.artistName || artist, d.trackName || title, artist, title)) {
        if (d.syncedLyrics) return { syncedLyrics: d.syncedLyrics, plainLyrics: d.plainLyrics || '', instrumental: Boolean(d.instrumental), source: 'lrclib' };
        if (d.plainLyrics || d.instrumental) plainFallback = { syncedLyrics: '', plainLyrics: d.plainLyrics || '', instrumental: Boolean(d.instrumental), source: 'lrclib' };
      }
    }
  } catch {}

  // 1b. Search endpoint (combined + track_name)
  const urls = [
    `https://lrclib.net/api/search?q=${encodeURIComponent(`${artist} ${title}`.trim())}`,
    `https://lrclib.net/api/search?track_name=${encodeURIComponent(title)}`
  ];
  for (const url of urls) {
    try {
      const r = await net.netFetch(url, { headers: { 'User-Agent': 'WEB-Player/3.0' }, timeoutMs: 4500 });
      if (!r.ok) continue;
      const list = await r.json();
      if (!Array.isArray(list) || !list.length) continue;

      const ranked = list
        .map(x => ({ x, s: scoreLyricsCandidate(x, artist, title, durationSec, isSpeedModified) }))
        .filter(o => o.s >= 55)
        .sort((a, b) => b.s - a.s);

      const bestSynced = ranked.find(o => o.x.syncedLyrics && /\[\d+:\d+/.test(o.x.syncedLyrics));
      if (bestSynced) {
        return {
          syncedLyrics: bestSynced.x.syncedLyrics,
          plainLyrics: bestSynced.x.plainLyrics || '',
          instrumental: Boolean(bestSynced.x.instrumental),
          source: 'lrclib'
        };
      }
      if (!plainFallback && ranked[0]?.x?.plainLyrics) {
        plainFallback = {
          syncedLyrics: '',
          plainLyrics: ranked[0].x.plainLyrics,
          instrumental: Boolean(ranked[0].x.instrumental),
          source: 'lrclib'
        };
      }
    } catch {}
  }

  return plainFallback;
}

async function getMxmToken(force = false) {
  if (!force && mxmToken && Date.now() - mxmTokenAt < 1000 * 60 * 25) return mxmToken;
  const r = await fetch('https://apic-desktop.musixmatch.com/ws/1.1/token.get?app_id=web-desktop-app-v1.0', {
    headers: { 'User-Agent': UA, Cookie: 'x-mxm-token-guid=' }
  });
  const d = await r.json();
  const tok = d?.message?.body?.user_token;
  if (tok && tok !== 'UpgradeOnlyUpgradeOnlyUpgradeOnlyUpgradeOnly') {
    mxmToken = tok;
    mxmTokenAt = Date.now();
    return tok;
  }
  return null;
}

async function fetchFromMusixmatch(artist, title, durationSec, isSpeedModified = false) {
  try {
    let tok = await getMxmToken();
    if (!tok) return null;

    const queryMxm = async (tkn) => {
      const params = new URLSearchParams({
        format: 'json',
        namespace: 'lyrics_richsynched',
        subtitle_format: 'lrc',
        app_id: 'web-desktop-app-v1.0',
        q_artist: artist,
        q_track: title,
        usertoken: tkn
      });
      if (durationSec > 0 && !isSpeedModified) params.set('f_subtitle_length', String(Math.round(durationSec)));
      const r = await fetch(`https://apic-desktop.musixmatch.com/ws/1.1/macro.subtitles.get?${params.toString()}`, {
        headers: { 'User-Agent': UA, Cookie: 'x-mxm-token-guid=' }
      });
      return r.json();
    };

    let data = await queryMxm(tok);
    if (data?.message?.header?.status_code === 401) {
      tok = await getMxmToken(true);
      if (!tok) return null;
      data = await queryMxm(tok);
    }

    const calls = data?.message?.body?.macro_calls;
    if (!calls) return null;

    const track = calls['matcher.track.get']?.message?.body?.track;
    if (track && !isLyricsMatchValid(track.artist_name || '', track.track_name || '', artist, title)) {
      return null;
    }
    const isInst = Boolean(track?.instrumental);

    let syncedLyrics = calls['track.subtitles.get']?.message?.body?.subtitle_list?.[0]?.subtitle?.subtitle_body || '';
    let richLyrics = null;
    const richRaw = calls['track.richsync.get']?.message?.body?.richsync?.richsync_body;
    if (richRaw) {
      try {
        const richArr = JSON.parse(richRaw);
        if (Array.isArray(richArr) && richArr.length) {
          richLyrics = richArr.map(item => {
            const ts = Number(item.ts || 0);
            const te = Number(item.te || (ts + 2.5));
            const rawWords = Array.isArray(item.l) ? item.l : [];
            const words = rawWords.map(w => ({
              text: String(w.c || ''),
              time: +(ts + Number(w.o || 0)).toFixed(3)
            })).filter(w => w.text.length > 0);
            return { time: ts, end: te, text: String(item.x || ''), words };
          }).filter(l => l.text.trim().length > 0);
          if (!syncedLyrics && richLyrics.length) {
            syncedLyrics = richLyrics.map(item => {
              const m = Math.floor(item.time / 60);
              const s = (item.time % 60).toFixed(2).padStart(5, '0');
              return `[${String(m).padStart(2, '0')}:${s}] ${item.text}`;
            }).join('\n');
          }
        }
      } catch {}
    }

    const plainLyrics = (calls['track.lyrics.get']?.message?.body?.lyrics?.lyrics_body || '')
      .replace(/\*{5,}[\s\S]*$/m, '')
      .trim();

    if (syncedLyrics || plainLyrics || isInst) {
      return { syncedLyrics, plainLyrics, richLyrics: (richLyrics && richLyrics.length) ? richLyrics : null, instrumental: isInst, source: 'musixmatch' };
    }
  } catch {}
  return null;
}

async function fetchFromNetease(artist, title) {
  try {
    const r = await net.netFetch(`https://music.163.com/api/search/get/web?type=1&limit=5&s=${encodeURIComponent(`${artist} ${title}`.trim())}`, {
      headers: { 'User-Agent': UA, Referer: 'https://music.163.com/' },
      timeoutMs: 4500
    });
    const d = await r.json();
    const songs = d?.result?.songs || [];
    const hit = songs.find(s => isLyricsMatchValid(s.artists?.[0]?.name || '', s.name || '', artist, title));
    if (!hit) return null;

    const lr = await net.netFetch(`https://music.163.com/api/song/lyric?id=${hit.id}&lv=1&tv=-1`, {
      headers: { 'User-Agent': UA, Referer: 'https://music.163.com/' },
      timeoutMs: 4500
    });
    const ld = await lr.json();
    const lrc = ld?.lrc?.lyric || '';
    if (lrc && /\[\d+:\d+/.test(lrc)) {
      return { syncedLyrics: lrc, plainLyrics: '', instrumental: false, source: 'netease' };
    }
  } catch {}
  return null;
}

async function fetchFromLyricsOvh(artist, title) {
  if (!artist || !title) return null;
  try {
    const r = await net.netFetch(`https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`, {
      headers: { 'User-Agent': UA },
      timeoutMs: 4500
    });
    if (!r.ok) return null;
    const d = await r.json();
    if (d.lyrics && d.lyrics.trim().length > 20) {
      return { syncedLyrics: '', plainLyrics: d.lyrics.trim(), instrumental: false, source: 'lyrics.ovh' };
    }
  } catch {}
  return null;
}

const GENERIC_TITLES = new Set(['intro', 'outro', 'skit', 'interlude', 'demo', 'test', 'snippet', 'untitled', 'track', 'beat', 'интро', 'аутро', 'скит']);

async function fetchRepostLyricsByTitle(title, durationSec = 0, isSpeedModified = false) {
  const normReq = normalizeText(title);
  if (!normReq || normReq.length < 3 || GENERIC_TITLES.has(normReq)) return null;

  try {
    const r = await net.netFetch(`https://lrclib.net/api/search?track_name=${encodeURIComponent(title)}`, {
      headers: { 'User-Agent': 'WEB-Player/3.0' },
      timeoutMs: 4500
    });
    if (!r.ok) return null;
    const list = await r.json();
    if (!Array.isArray(list) || !list.length) return null;

    const exact = list.filter(x => {
      const nt = normalizeText(x.trackName || '');
      if (nt !== normReq) return false;
      if (durationSec > 0 && x.duration > 0) {
        if (isSpeedModified) {
          // Nightcore / slowed can be 0.65x to 1.45x of original duration
          const ratio = durationSec / x.duration;
          return ratio >= 0.6 && ratio <= 1.45;
        }
        return Math.abs(x.duration - durationSec) <= 14;
      }
      return true;
    });

    if (!exact.length) return null;
    exact.sort((a, b) => {
      const sa = (a.syncedLyrics ? 100 : 0) - (durationSec > 0 ? Math.abs((a.duration || 0) - durationSec) : 0);
      const sb = (b.syncedLyrics ? 100 : 0) - (durationSec > 0 ? Math.abs((b.duration || 0) - durationSec) : 0);
      return sb - sa;
    });
    const best = exact[0];
    if (best && (best.syncedLyrics || best.plainLyrics)) {
      return {
        syncedLyrics: best.syncedLyrics || '',
        plainLyrics: best.plainLyrics || '',
        instrumental: Boolean(best.instrumental),
        source: 'lrclib-repost'
      };
    }
  } catch {}
  return null;
}

async function discoverOfficialArtistViaDeezer(title, durationSec = 0, isSpeedModified = false) {
  const normReq = normalizeText(title);
  if (!normReq || normReq.length < 3 || GENERIC_TITLES.has(normReq)) return null;
  try {
    const r = await net.netFetch(`https://api.deezer.com/search/track?q=${encodeURIComponent(`track:"${title}"`)}&limit=6`, { timeoutMs: 4000 }).then(x => x.json());
    const hit = (r.data || []).find(t => {
      if (normalizeText(t.title || '') !== normReq) return false;
      if (durationSec > 0 && t.duration > 0) {
        if (isSpeedModified) {
          const ratio = durationSec / t.duration;
          return ratio >= 0.6 && ratio <= 1.45;
        }
        return Math.abs(t.duration - durationSec) <= 12;
      }
      return true;
    });
    return hit?.artist?.name || null;
  } catch {
    return null;
  }
}

async function fetchSyncedLyrics(artist, title, durationSec = 0) {
  const cacheKey = `${normalizeText(artist)}::${normalizeText(title)}::${Math.round(durationSec / 5)}`;
  if (lyricsCache.has(cacheKey)) return lyricsCache.get(cacheKey);

  const q = cleanLyricsQuery(artist, title);
  const finish = (res) => {
    if (lyricsCache.size > 300) lyricsCache.delete(lyricsCache.keys().next().value);
    lyricsCache.set(cacheKey, res);
    return res;
  };

  if (q.isMashup) {
    return finish({ syncedLyrics: '', plainLyrics: '', instrumental: false, source: 'mashup' });
  }

  // Pass 1: Strict Artist + Title across LRCLIB -> Musixmatch -> NetEase -> Lyrics.ovh
  const pairs = q.alt ? [q.alt, { artist: q.artist, title: q.title }] : [{ artist: q.artist, title: q.title }];
  let plainBest = null;

  for (const p of pairs) {
    if (!p.title) continue;

    // Prefer Musixmatch word-by-word richsync first if available, else LRCLIB
    const [mxmRes, lrcRes] = await Promise.all([
      fetchFromMusixmatch(p.artist, p.title, durationSec, q.isSpeedModified).catch(() => null),
      fetchFromLrcLib(p.artist, p.title, durationSec, q.isSpeedModified).catch(() => null)
    ]);
    if (mxmRes?.richLyrics?.length) return finish(mxmRes);
    if (lrcRes?.syncedLyrics) return finish(lrcRes);
    if (mxmRes?.syncedLyrics) return finish(mxmRes);
    if (!plainBest && lrcRes?.plainLyrics) plainBest = lrcRes;
    if (!plainBest && mxmRes?.plainLyrics) plainBest = mxmRes;

    const neRes = await fetchFromNetease(p.artist, p.title);
    if (neRes?.syncedLyrics) return finish(neRes);

    if (!plainBest) {
      const ovhRes = await fetchFromLyricsOvh(p.artist, p.title);
      if (ovhRes?.plainLyrics) plainBest = ovhRes;
    }
  }

  // Pass 2: Smart SoundCloud Repost Resolver (exact title + duration match when uploader uses a random handle)
  const coreTitle = q.alt?.title || q.title;
  if (coreTitle) {
    const repostRes = await fetchRepostLyricsByTitle(coreTitle, durationSec, q.isSpeedModified);
    if (repostRes?.syncedLyrics) return finish(repostRes);
    if (!plainBest && repostRes?.plainLyrics) plainBest = repostRes;

    // Pass 3: Discover official artist via Deezer catalog and fetch synced lyrics
    const realArtist = await discoverOfficialArtistViaDeezer(coreTitle, durationSec, q.isSpeedModified);
    if (realArtist && normalizeText(realArtist) !== normalizeText(q.artist)) {
      const lrc2 = await fetchFromLrcLib(realArtist, coreTitle, durationSec, q.isSpeedModified);
      if (lrc2?.syncedLyrics) return finish(lrc2);
      if (!plainBest && lrc2?.plainLyrics) plainBest = lrc2;

      const mxm2 = await fetchFromMusixmatch(realArtist, coreTitle, durationSec, q.isSpeedModified);
      if (mxm2?.syncedLyrics) return finish(mxm2);
      if (!plainBest && mxm2?.plainLyrics) plainBest = mxm2;
    }
  }

  return finish(plainBest || { syncedLyrics: '', plainLyrics: '', instrumental: false, source: 'none' });
}

// --- Stage 3: Lyrics Translation (cached RAM + disk) ---
const lyricsTrRam = new Map();
const CYRILLIC_RE = /[а-яёА-ЯЁ]/;

async function translateLyricsLinesToRu(lines, key) {
  const safeKey = String(key || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  if (safeKey && lyricsTrRam.has(safeKey)) {
    const cachedRam = lyricsTrRam.get(safeKey);
    if (Array.isArray(cachedRam) && cachedRam.length === lines.length) return cachedRam;
  }
  const diskPath = safeKey ? path.join(LYRICS_TR_DIR, `${safeKey}.json`) : '';
  if (diskPath && fs.existsSync(diskPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(diskPath, 'utf8'));
      if (Array.isArray(parsed) && parsed.length === lines.length) {
        lyricsTrRam.set(safeKey, parsed);
        return parsed;
      }
    } catch {}
  }

  const out = new Array(lines.length).fill('');
  const needIdx = [];
  for (let i = 0; i < lines.length; i++) {
    const s = String(lines[i] || '').trim();
    if (!s || s.length < 2) continue;
    // Skip lines that are already predominantly Cyrillic
    const cyrCount = (s.match(/[а-яёА-ЯЁ]/g) || []).length;
    const latCount = (s.match(/[a-zA-Z]/g) || []).length;
    if (cyrCount >= 3 && cyrCount >= latCount) continue;
    needIdx.push(i);
  }

  // Batch translate ~22 lines per request using newline delimiters; guard against line-count drift
  const BATCH = 22;
  for (let b = 0; b < needIdx.length; b += BATCH) {
    const slice = needIdx.slice(b, b + BATCH);
    const payload = slice.map(i => String(lines[i] || '').replace(/\r?\n/g, ' ').trim()).join('\n');
    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=ru&dt=t&q=${encodeURIComponent(payload)}`;
      const r = await net.netFetch(url, { timeoutMs: 6500 });
      if (!r.ok) continue;
      const data = await r.json();
      const joined = Array.isArray(data?.[0]) ? data[0].map(seg => String(seg?.[0] || '')).join('') : '';
      const translatedLines = joined.split('\n');
      if (translatedLines.length === slice.length) {
        for (let k = 0; k < slice.length; k++) {
          const tr = String(translatedLines[k] || '').trim();
          const orig = String(lines[slice[k]] || '').trim();
          if (tr && tr.toLowerCase() !== orig.toLowerCase()) out[slice[k]] = tr;
        }
      } else {
        // Fallback: translate each line individually if Google Translate merged/split newlines so lines never shift
        await Promise.allSettled(slice.map(async (lineIdx) => {
          const orig = String(lines[lineIdx] || '').replace(/\r?\n/g, ' ').trim();
          if (!orig) return;
          const u1 = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=ru&dt=t&q=${encodeURIComponent(orig)}`;
          const r1 = await net.netFetch(u1, { timeoutMs: 4500 });
          if (!r1.ok) return;
          const d1 = await r1.json();
          const tr = (Array.isArray(d1?.[0]) ? d1[0].map(seg => String(seg?.[0] || '')).join('') : '').replace(/\r?\n/g, ' ').trim();
          if (tr && tr.toLowerCase() !== orig.toLowerCase()) out[lineIdx] = tr;
        }));
      }
    } catch {}
  }

  if (safeKey) {
    if (lyricsTrRam.size > 160) lyricsTrRam.delete(lyricsTrRam.keys().next().value);
    lyricsTrRam.set(safeKey, out);
    try { fs.writeFileSync(diskPath, JSON.stringify(out), 'utf8'); } catch {}
  }
  return out;
}

  return {
    cleanLyricsQuery,
    isLyricsMatchValid,
    scoreLyricsCandidate,
    fetchSyncedLyrics,
    translateLyricsLinesToRu
  };
}

module.exports = { createLyrics };
