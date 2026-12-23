'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = 'c:\\Users\\vgshi\\Desktop\\player';
const PROMO = path.join(ROOT, 'promo');
const COVERS_DIR = path.join(PROMO, 'assets', 'covers');
const AUDIO_DIR = path.join(PROMO, 'assets', 'audio');
fs.mkdirSync(COVERS_DIR, { recursive: true });
fs.mkdirSync(AUDIO_DIR, { recursive: true });

const BG_AUDIO_URL = 'https://open.spotify.com/track/0lDGR1RbAWumzMutg4WU7A';

const EIGHT_URLS = [
  'https://open.spotify.com/track/1xHvHsMNgHEyi9Hjm2Igof',
  'https://open.spotify.com/track/3KWkhxyO43TdLVMX0rYwWy',
  'https://open.spotify.com/track/2GqzE0IXc3rq37AOdcrrvx',
  'https://open.spotify.com/track/7vlu745oX8YZIvQTZQBYQs',
  'https://open.spotify.com/track/2lUr6MKGG4hSN24yfgQcH1',
  'https://open.spotify.com/track/3P6OprHik8gK3RA5PvBu15',
  'https://open.spotify.com/track/1UkuiWFHyn9kAgVG996Eiu',
  'https://open.spotify.com/track/4IR09tbvIYUqDuB1paqfG6'
];

// Candidate RU alt / indie / hyperpop / underground queries to pick 4 vivid contrasting covers
const EXTRA_QUERIES = [
  'kai angel',
  '9mice',
  'три дня дождя',
  'кишлак',
  'pyrokinesis',
  'sqwore',
  'madk1d',
  'где фантом',
  'полматери',
  'lida',
  'heronwater',
  'мукка',
  'буерак',
  'перемотка',
  'CMH'
];

async function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function checkHealth(base) {
  try {
    const r = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch { return false; }
}

async function resolveSpotifyTrack(base, url) {
  // 1. Local server Spotify embed parser via /api/search
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(`${base}/api/search?source=spotify&q=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(12000) });
      if (r.ok) {
        const d = await r.json();
        const t = d.tracks?.[0];
        if (t && t.title) return { ...t, spotifyUrl: url };
      }
    } catch {}
    await sleep(600);
  }
  // 2. Fallback: Spotify oEmbed directly
  try {
    const r = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(8000) });
    if (r.ok) {
      const d = await r.json();
      if (d && d.title) {
        return {
          id: 'sp:' + url.split('/').pop(),
          source: 'spotify',
          title: d.title,
          artist: d.author_name || '',
          artwork: d.thumbnail_url || '',
          duration: 180,
          spotifyUrl: url
        };
      }
    }
  } catch {}
  throw new Error(`Failed to resolve Spotify URL: ${url}`);
}

async function downloadCover(base, artworkUrl, outPath) {
  if (!artworkUrl) return false;
  const targets = [
    `${base}/api/img?url=${encodeURIComponent(artworkUrl)}`,
    artworkUrl
  ];
  for (const u of targets) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(12000) });
      if (!r.ok) continue;
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 1000) {
        fs.writeFileSync(outPath, buf);
        return true;
      }
    } catch {}
  }
  return false;
}

async function downloadStreamAudio(base, track) {
  const qs = new URLSearchParams({
    id: track.id || 'sp:0lDGR1RbAWumzMutg4WU7A',
    artist: track.artist || '',
    title: track.title || '',
    duration: String(track.duration || 0),
    preview: track.previewUrl || ''
  });
  const r = await fetch(`${base}/api/stream-info?${qs}`, { signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error(`/api/stream-info failed: ${r.status}`);
  const info = await r.json();
  console.log('BG AUDIO STREAM INFO:', JSON.stringify(info).slice(0, 200));

  if (info.protocol === 'hls' && info.url.startsWith('/api/hls?url=')) {
    const m3uRes = await fetch(`${base}${info.url}`, { signal: AbortSignal.timeout(12000) });
    const m3uText = await m3uRes.text();
    const segUrls = [];
    let isFmp4 = false;
    for (const line of m3uText.split(/\r?\n/)) {
      const tr = line.trim();
      if (tr.startsWith('#EXT-X-MAP:')) {
        const m = tr.match(/URI="([^"]+)"/);
        if (m) { isFmp4 = true; segUrls.push(m[1]); }
      } else if (tr && !tr.startsWith('#')) {
        segUrls.push(tr);
      }
    }
    const ext = isFmp4 ? '.m4a' : '.mp3';
    const outPath = path.join(AUDIO_DIR, 'bg-raw' + ext);
    const chunks = [];
    // Only need first ~40s (~10-12 segments) so download first 16 segments (plenty for 00:00->00:35)
    for (const u of segUrls.slice(0, 18)) {
      const full = u.startsWith('http') ? u : `${base}${u}`;
      const sr = await fetch(full, { signal: AbortSignal.timeout(15000) });
      if (!sr.ok) throw new Error(`HLS seg HTTP ${sr.status}`);
      chunks.push(Buffer.from(await sr.arrayBuffer()));
    }
    const buf = Buffer.concat(chunks);
    fs.writeFileSync(outPath, buf);
    console.log(`Saved HLS audio (${buf.length} bytes) -> ${outPath}`);
    return outPath;
  } else {
    const full = info.url.startsWith('http') ? info.url : `${base}${info.url}`;
    const sr = await fetch(full, { signal: AbortSignal.timeout(30000) });
    if (!sr.ok) throw new Error(`Stream HTTP ${sr.status}`);
    const ct = (sr.headers.get('content-type') || '').toLowerCase();
    const ext = ct.includes('webm') ? '.webm' : (ct.includes('mp4') || ct.includes('m4a')) ? '.m4a' : ct.includes('ogg') ? '.ogg' : '.mp3';
    const outPath = path.join(AUDIO_DIR, 'bg-raw' + ext);
    const buf = Buffer.from(await sr.arrayBuffer());
    fs.writeFileSync(outPath, buf);
    console.log(`Saved progressive audio (${buf.length} bytes) -> ${outPath}`);
    return outPath;
  }
}

(async () => {
  const port = 3098;
  const base = `http://127.0.0.1:${port}`;
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port) },
    stdio: 'ignore',
    windowsHide: true
  });

  try {
    for (let i = 0; i < 40; i++) {
      if (await checkHealth(base)) break;
      await sleep(250);
    }
    if (!(await checkHealth(base))) throw new Error('Ephemeral server failed to boot');

    console.log('1. Resolving background track (день рождения)...');
    const bgTrack = await resolveSpotifyTrack(base, BG_AUDIO_URL);
    console.log('  BG TRACK:', bgTrack.artist, '-', bgTrack.title, `(${bgTrack.duration}s)`);
    const bgAudioPath = await downloadStreamAudio(base, bgTrack);

    console.log('\n2. Resolving 8 user-provided Spotify tracks...');
    const eight = [];
    for (let i = 0; i < EIGHT_URLS.length; i++) {
      const t = await resolveSpotifyTrack(base, EIGHT_URLS[i]);
      // If artist was missing from oEmbed, enrich via /api/search
      if (!t.artist || !t.artwork) {
        const sr = await fetch(`${base}/api/search?source=spotify&q=${encodeURIComponent(t.title)}`, { signal: AbortSignal.timeout(10000) }).then(r => r.json()).catch(() => ({}));
        const hit = sr.tracks?.[0];
        if (hit) {
          if (!t.artist) t.artist = hit.artist;
          if (!t.artwork) t.artwork = hit.artwork;
          if (!t.duration) t.duration = hit.duration;
        }
      }
      eight.push(t);
      console.log(`  [${i + 1}] ${t.artist} — ${t.title} (${t.artwork ? 'cover OK' : 'NO COVER'})`);
    }

    console.log('\n3. Gathering candidate extra tracks in same RU alt/indie/hyperpop/underground vibe...');
    const usedKeys = new Set(eight.map(t => `${(t.artist || '').toLowerCase()}::${(t.title || '').toLowerCase()}`));
    const usedArtists = new Set(eight.map(t => (t.artist || '').toLowerCase()));
    const candidates = [];
    for (const q of EXTRA_QUERIES) {
      try {
        const sr = await fetch(`${base}/api/search?source=spotify&q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(9000) }).then(r => r.json());
        for (const t of (sr.tracks || []).slice(0, 4)) {
          if (!t.artwork || !t.title || !t.artist) continue;
          const k = `${t.artist.toLowerCase()}::${t.title.toLowerCase()}`;
          if (usedKeys.has(k)) continue;
          usedKeys.add(k);
          candidates.push(t);
        }
      } catch {}
    }
    console.log(`  Collected ${candidates.length} candidates`);

    // Download 8 covers first
    const allEightMeta = [];
    for (let i = 0; i < eight.length; i++) {
      const t = eight[i];
      const file = `track-${String(i + 1).padStart(2, '0')}.jpg`;
      await downloadCover(base, t.artwork, path.join(COVERS_DIR, file));
      allEightMeta.push({
        index: i + 1,
        artist: t.artist,
        title: t.title,
        duration: t.duration || 180,
        artwork: t.artwork,
        coverFile: `assets/covers/${file}`,
        source: 'spotify',
        spotifyUrl: t.spotifyUrl
      });
    }

    // Download top 24 candidate covers into temp so we can analyze their actual RGB/hue/vividness in headless Edge or Node!
    const candDir = path.join(PROMO, 'assets', 'cand-covers');
    fs.mkdirSync(candDir, { recursive: true });
    const pickedCands = [];
    const seenArt = new Set();
    for (const c of candidates) {
      if (pickedCands.length >= 24) break;
      const aLow = c.artist.toLowerCase();
      if (usedArtists.has(aLow) || seenArt.has(aLow)) continue;
      const f = path.join(candDir, `cand-${pickedCands.length}.jpg`);
      if (await downloadCover(base, c.artwork, f)) {
        seenArt.add(aLow);
        pickedCands.push({ ...c, localPath: f });
      }
    }

    fs.writeFileSync(path.join(PROMO, 'assets', 'fetch-raw.json'), JSON.stringify({
      bgTrack,
      bgAudioPath,
      eight: allEightMeta,
      candidates: pickedCands
    }, null, 2), 'utf8');
    console.log(`\nSaved fetch-raw.json with ${allEightMeta.length} user tracks + ${pickedCands.length} color candidates.`);
  } finally {
    try { srv.kill(); } catch {}
  }
})().catch((e) => {
  console.error('[FETCH ERROR]', e);
  process.exit(1);
});
