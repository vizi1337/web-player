'use strict';

// Taste Metadata & External Similarity Graph (Zero Required API Keys)
// Sources:
//   1. Deezer /track/:id & /album/:id — real BPM, gain, genre_id -> genre tags (no key)
//   2. MusicBrainz + ListenBrainz Labs — artist tags & session-based similar artists (no key)
//   3. Optional Last.fm API (settings.lastfmApiKey) — track.getTopTags, track.getSimilar, artist.getSimilar
// All external results are cached in RAM + disk (cache/taste-meta/) with tight timeouts so Silk stays fast.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MB_UA = 'WEB-Player/0.3.0 (desktop-music-player)';
const CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days
const NEG_TTL_MS = 1000 * 60 * 60 * 12;       // 12 hours for misses

const DEEZER_GENRES = {
  132: { name: 'pop', tags: ['pop'] },
  116: { name: 'rap', tags: ['rap', 'hip-hop'] },
  152: { name: 'rock', tags: ['rock'] },
  85: { name: 'alternative', tags: ['alternative', 'indie'] },
  106: { name: 'electro', tags: ['electronic', 'electro'] },
  113: { name: 'dance', tags: ['dance', 'electronic'] },
  165: { name: 'r&b', tags: ['rnb', 'soul'] },
  464: { name: 'metal', tags: ['metal', 'rock', 'hard'] },
  98: { name: 'classical', tags: ['classical', 'ambient', 'calm'] },
  129: { name: 'jazz', tags: ['jazz', 'chill'] },
  466: { name: 'folk', tags: ['folk', 'acoustic', 'indie'] },
  169: { name: 'soul', tags: ['soul', 'funk'] },
  144: { name: 'reggae', tags: ['reggae', 'chill'] },
  197: { name: 'latin', tags: ['latin'] },
  153: { name: 'blues', tags: ['blues'] },
  173: { name: 'soundtrack', tags: ['soundtrack', 'ambient'] },
  12: { name: 'arabic', tags: ['world'] },
  2: { name: 'african', tags: ['afrobeats'] },
  16: { name: 'asian', tags: ['asian', 'jpop', 'kpop'] }
};

function createTasteMeta({ cacheDir, net, readUserState, textMatch }) {
  const metaDir = path.join(cacheDir, 'taste-meta');
  try { fs.mkdirSync(metaDir, { recursive: true }); } catch {}

  const memCache = new Map();
  const inflight = new Map();

  function keyHash(ns, rawKey) {
    const clean = textMatch.normalizeText(String(rawKey || '')) || String(rawKey || '').trim().toLowerCase();
    return `${ns}_${crypto.createHash('sha1').update(`${ns}:${clean}`).digest('hex').slice(0, 16)}`;
  }

  function readCache(ns, rawKey) {
    const hk = keyHash(ns, rawKey);
    const now = Date.now();
    const mem = memCache.get(hk);
    if (mem) {
      const ttl = mem._miss ? NEG_TTL_MS : CACHE_TTL_MS;
      if (now - mem._ts < ttl) return mem.data;
      memCache.delete(hk);
    }
    const fp = path.join(metaDir, `${hk}.json`);
    try {
      if (!fs.existsSync(fp)) return undefined;
      const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
      const ttl = parsed._miss ? NEG_TTL_MS : CACHE_TTL_MS;
      if (now - (parsed._ts || 0) < ttl) {
        memCache.set(hk, parsed);
        if (memCache.size > 900) {
          const first = memCache.keys().next().value;
          memCache.delete(first);
        }
        return parsed.data;
      }
    } catch {}
    return undefined;
  }

  function writeCache(ns, rawKey, data, isMiss = false) {
    const hk = keyHash(ns, rawKey);
    const entry = { _ts: Date.now(), _miss: Boolean(isMiss), data };
    memCache.set(hk, entry);
    if (memCache.size > 900) {
      const first = memCache.keys().next().value;
      memCache.delete(first);
    }
    const fp = path.join(metaDir, `${hk}.json`);
    try {
      fs.writeFileSync(fp, JSON.stringify(entry), 'utf8');
    } catch {}
  }

  function getLastFmKey() {
    try {
      const k = String(readUserState?.()?.settings?.lastfmApiKey || '').trim();
      return /^[a-f0-9]{16,64}$/i.test(k) ? k : '';
    } catch {
      return '';
    }
  }

  async function fetchJsonSafe(url, { timeoutMs = 2400, headers = {} } = {}) {
    try {
      const r = await net.netFetch(url, {
        timeoutMs,
        headers: { Accept: 'application/json', ...headers }
      });
      if (!r || !r.ok) return null;
      return await r.json();
    } catch {
      return null;
    }
  }

  function dedupeTags(list) {
    const out = [];
    const seen = new Set();
    for (const raw of (list || [])) {
      const t = String(raw || '').trim().toLowerCase();
      if (!t || t.length < 2 || t.length > 32) continue;
      if (/^(seen live|favorites?|my music|awesome|good|music|songs?|tracks?|albums?|spotify|soundcloud)$/i.test(t)) continue;
      if (!seen.has(t)) {
        seen.add(t);
        out.push(t);
      }
      if (out.length >= 10) break;
    }
    return out;
  }

  // --- 1. Deezer Track Metadata (real BPM, gain, genre) ---
  async function fetchDeezerTrackMeta(dzTrackId) {
    const rawId = String(dzTrackId || '').replace(/^dz:/, '').trim();
    if (!/^\d+$/.test(rawId)) return null;

    const cached = readCache('dztrack', rawId);
    if (cached !== undefined) return cached;

    const inflightKey = `dztrack:${rawId}`;
    if (inflight.has(inflightKey)) return inflight.get(inflightKey);

    const p = (async () => {
      try {
        const d = await fetchJsonSafe(`https://api.deezer.com/track/${encodeURIComponent(rawId)}`, { timeoutMs: 2200 });
        if (!d || d.error || !d.id) {
          writeCache('dztrack', rawId, null, true);
          return null;
        }
        const bpm = Number(d.bpm || 0);
        const gain = Number.isFinite(Number(d.gain)) ? Number(d.gain) : null;
        let genreId = Number(d.album?.genre_id || 0);
        let genre = '';
        let tags = [];

        if (!genreId && d.album?.id) {
          const albCached = readCache('dzalb', String(d.album.id));
          if (albCached !== undefined && albCached) {
            genreId = albCached.genreId || 0;
            genre = albCached.genre || '';
            tags = albCached.tags || [];
          } else {
            const alb = await fetchJsonSafe(`https://api.deezer.com/album/${encodeURIComponent(d.album.id)}`, { timeoutMs: 1800 });
            if (alb && !alb.error) {
              genreId = Number(alb.genre_id || 0);
              const albGenres = (alb.genres?.data || []).map(g => String(g.name || '').toLowerCase()).filter(Boolean);
              genre = albGenres[0] || DEEZER_GENRES[genreId]?.name || '';
              tags = dedupeTags([...albGenres, ...(DEEZER_GENRES[genreId]?.tags || [])]);
              writeCache('dzalb', String(d.album.id), { genreId, genre, tags });
            }
          }
        }
        if (!tags.length && genreId && DEEZER_GENRES[genreId]) {
          genre = DEEZER_GENRES[genreId].name;
          tags = [...DEEZER_GENRES[genreId].tags];
        }

        const out = {
          bpm: (bpm >= 45 && bpm <= 240) ? Math.round(bpm) : 0,
          gain,
          genreId: genreId || 0,
          genre,
          tags: dedupeTags(tags)
        };
        writeCache('dztrack', rawId, out, false);
        return out;
      } finally {
        inflight.delete(inflightKey);
      }
    })();

    inflight.set(inflightKey, p);
    return p;
  }

  // --- 2. Optional Last.fm Track Top Tags ---
  async function fetchLastFmTrackTags(artist, title) {
    const apiKey = getLastFmKey();
    if (!apiKey || !artist || !title) return [];
    const ck = `${artist}::${title}`;
    const cached = readCache('lfm_ttags', ck);
    if (cached !== undefined) return cached || [];

    const url = `https://ws.audioscrobbler.com/2.0/?method=track.getTopTags&artist=${encodeURIComponent(artist)}&track=${encodeURIComponent(title)}&autocorrect=1&api_key=${encodeURIComponent(apiKey)}&format=json`;
    const d = await fetchJsonSafe(url, { timeoutMs: 2200 });
    const rawTags = Array.isArray(d?.toptags?.tag) ? d.toptags.tag : [];
    const tags = dedupeTags(rawTags.slice(0, 8).map(t => t?.name));
    writeCache('lfm_ttags', ck, tags, tags.length === 0);
    return tags;
  }

  // --- 3. Optional Last.fm Track Similar ---
  async function getSimilarTracksExternal(artist, title) {
    const apiKey = getLastFmKey();
    if (!apiKey || !artist || !title) return [];
    const ck = `${artist}::${title}`;
    const cached = readCache('lfm_tsim', ck);
    if (cached !== undefined) return cached || [];

    const url = `https://ws.audioscrobbler.com/2.0/?method=track.getSimilar&artist=${encodeURIComponent(artist)}&track=${encodeURIComponent(title)}&autocorrect=1&limit=14&api_key=${encodeURIComponent(apiKey)}&format=json`;
    const d = await fetchJsonSafe(url, { timeoutMs: 2400 });
    const list = Array.isArray(d?.similartracks?.track) ? d.similartracks.track : [];
    const out = list
      .filter(t => t && t.name && t.artist?.name)
      .slice(0, 12)
      .map(t => ({
        title: String(t.name),
        artist: String(t.artist.name),
        match: Number(t.match || 0.5)
      }));
    writeCache('lfm_tsim', ck, out, out.length === 0);
    return out;
  }

  // --- 4. MusicBrainz + ListenBrainz + Optional Last.fm Artist Tags & Similar Artists ---
  async function getArtistGraphExternal(artistName) {
    const clean = String(artistName || '').split(/[,&]|\bfeat\.?\b|\bft\.?\b/i)[0].trim();
    if (!clean || clean.length < 2) return { tags: [], similar: [] };

    const apiKey = getLastFmKey();
    const cacheKey = apiKey ? `${clean}::lfm` : clean;
    const cached = readCache('artist_ext', cacheKey);
    if (cached !== undefined) return cached || { tags: [], similar: [] };

    const inflightKey = `artist_ext:${cacheKey.toLowerCase()}`;
    if (inflight.has(inflightKey)) return inflight.get(inflightKey);

    const p = (async () => {
      try {
        const tagsAcc = [];
        const simMap = new Map();
        const addSim = (name, score, via) => {
          const n = String(name || '').trim();
          const k = textMatch.normalizeText(n);
          if (!k || k === textMatch.normalizeText(clean)) return;
          const prev = simMap.get(k);
          if (!prev || score > prev.score) {
            simMap.set(k, { name: n, score: Number(score || 0.5), via });
          } else if (prev) {
            prev.score = Math.min(1.5, prev.score + 0.15);
          }
        };

        const tasks = [];

        // A. MusicBrainz artist tags + MBID -> ListenBrainz Labs Similar Artists (ZERO API KEY!)
        tasks.push((async () => {
          const mbUrl = `https://musicbrainz.org/ws/2/artist?query=${encodeURIComponent(`artist:"${clean}"`)}&limit=3&fmt=json`;
          const mb = await fetchJsonSafe(mbUrl, { timeoutMs: 2400, headers: { 'User-Agent': MB_UA } });
          const artists = Array.isArray(mb?.artists) ? mb.artists : [];
          if (!artists.length) return;
          const cleanNorm = textMatch.normalizeText(clean);
          const best = artists.find(a => textMatch.normalizeText(a.name) === cleanNorm)
            || artists.find(a => Number(a.score || 0) >= 85)
            || artists[0];
          if (!best || !best.id) return;

          if (Array.isArray(best.tags)) {
            best.tags
              .sort((a, b) => Number(b.count || 0) - Number(a.count || 0))
              .slice(0, 8)
              .forEach(t => tagsAcc.push(t.name));
          }

          const lbUrl = `https://labs.api.listenbrainz.org/similar-artists/json?artist_mbids=${encodeURIComponent(best.id)}&algorithm=session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_true_skip_30`;
          const lb = await fetchJsonSafe(lbUrl, { timeoutMs: 2400, headers: { 'User-Agent': MB_UA } });
          if (Array.isArray(lb)) {
            lb.slice(0, 14).forEach((item, idx) => {
              const nm = item?.name || item?.artist_name;
              if (nm) addSim(nm, Math.max(0.3, 1 - idx * 0.05), 'listenbrainz');
            });
          }
        })());

        // B. Optional Last.fm artist.getSimilar + artist.getTopTags (if user entered key)
        if (apiKey) {
          tasks.push((async () => {
            const [simRes, tagRes] = await Promise.all([
              fetchJsonSafe(`https://ws.audioscrobbler.com/2.0/?method=artist.getSimilar&artist=${encodeURIComponent(clean)}&autocorrect=1&limit=14&api_key=${encodeURIComponent(apiKey)}&format=json`, { timeoutMs: 2200 }),
              fetchJsonSafe(`https://ws.audioscrobbler.com/2.0/?method=artist.getTopTags&artist=${encodeURIComponent(clean)}&autocorrect=1&api_key=${encodeURIComponent(apiKey)}&format=json`, { timeoutMs: 2200 })
            ]);
            const sims = Array.isArray(simRes?.similarartists?.artist) ? simRes.similarartists.artist : [];
            sims.slice(0, 12).forEach(a => {
              if (a?.name) addSim(a.name, Number(a.match || 0.6), 'lastfm');
            });
            const tgs = Array.isArray(tagRes?.toptags?.tag) ? tagRes.toptags.tag : [];
            tgs.slice(0, 8).forEach(t => tagsAcc.push(t?.name));
          })());
        }

        await Promise.allSettled(tasks);
        const out = {
          tags: dedupeTags(tagsAcc),
          similar: [...simMap.values()].sort((a, b) => b.score - a.score).slice(0, 14)
        };
        writeCache('artist_ext', cacheKey, out, out.tags.length === 0 && out.similar.length === 0);
        return out;
      } finally {
        inflight.delete(inflightKey);
      }
    })();

    inflight.set(inflightKey, p);
    return p;
  }

  // Fast non-blocking peek (RAM + disk cache only)
  function getCachedTrackMeta(track) {
    if (!track) return null;
    const out = { bpm: Number(track.bpm || 0), gain: null, genre: '', tags: [] };
    if (String(track.id || '').startsWith('dz:') || /^\d+$/.test(String(track.rawId || ''))) {
      const dzId = String(track.id || '').startsWith('dz:') ? String(track.id).slice(3) : String(track.rawId);
      const dz = readCache('dztrack', dzId);
      if (dz) {
        if (dz.bpm) out.bpm = dz.bpm;
        if (dz.gain != null) out.gain = dz.gain;
        if (dz.genre) out.genre = dz.genre;
        if (Array.isArray(dz.tags)) out.tags.push(...dz.tags);
      }
    }
    if (track.artist) {
      const apiKey = getLastFmKey();
      const cleanArtist = String(track.artist).split(/[,&]|\bfeat\.?\b|\bft\.?\b/i)[0].trim();
      const art = readCache('artist_ext', apiKey ? `${cleanArtist}::lfm` : cleanArtist) || readCache('artist_ext', cleanArtist);
      if (art?.tags?.length) out.tags.push(...art.tags);
    }
    out.tags = dedupeTags(out.tags);
    return (out.bpm || out.tags.length || out.genre) ? out : null;
  }

  // Full enrichment for a single track (Deezer + optional Last.fm track tags)
  async function enrichTrackMeta(track) {
    if (!track) return null;
    const out = { bpm: Number(track.bpm || 0), gain: null, genre: '', tags: [] };
    const jobs = [];
    if (String(track.id || '').startsWith('dz:')) {
      jobs.push(fetchDeezerTrackMeta(String(track.id).slice(3)).then(dz => {
        if (!dz) return;
        if (dz.bpm) out.bpm = dz.bpm;
        if (dz.gain != null) out.gain = dz.gain;
        if (dz.genre) out.genre = dz.genre;
        if (dz.tags?.length) out.tags.push(...dz.tags);
      }));
    }
    if (getLastFmKey() && track.artist && track.title) {
      jobs.push(fetchLastFmTrackTags(track.artist, track.title).then(tags => {
        if (tags?.length) out.tags.push(...tags);
      }));
    }
    await Promise.allSettled(jobs);
    out.tags = dedupeTags(out.tags);
    return out;
  }

  // Bounded parallel batch enrichment with strict time budget
  async function enrichTracksBatch(tracks, { limit = 12, timeoutMs = 2000 } = {}) {
    const list = (Array.isArray(tracks) ? tracks : [])
      .filter(t => t && (String(t.id || '').startsWith('dz:') || getLastFmKey()))
      .slice(0, limit);
    if (!list.length) return new Map();

    const map = new Map();
    const runAll = Promise.allSettled(list.map(async t => {
      const m = await enrichTrackMeta(t);
      if (m) map.set(t.id, m);
    }));
    await Promise.race([
      runAll,
      new Promise(resolve => setTimeout(resolve, timeoutMs))
    ]);
    return map;
  }

  return {
    getLastFmKey,
    fetchDeezerTrackMeta,
    getArtistGraphExternal,
    getSimilarTracksExternal,
    getCachedTrackMeta,
    enrichTrackMeta,
    enrichTracksBatch
  };
}

module.exports = { createTasteMeta };
