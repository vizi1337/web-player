'use strict';

// Offline Zero-VPN Diagnostic Suite for WEB
// Runs strictly in pure mode='local' (NO Relay, NO mutation of data/user-state.json).
// Writes full diagnostic log to cache/no-vpn-report.txt so VANTA can read it after VPN is turned back on.

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const REPORT_PATH = path.join(ROOT, 'cache', 'no-vpn-report.txt');

const { createStateStore } = require('../lib/state-store');
const textMatch = require('../lib/text-match');
const { createNetworkLayer } = require('../lib/network');
const { createCacheManager } = require('../lib/cache-manager');
const { createYoutube } = require('../lib/youtube');
const { createSoundCloud } = require('../lib/soundcloud');
const { createLyrics } = require('../lib/lyrics');
const { createTasteMeta } = require('../lib/taste-meta');
const { createCatalog } = require('../lib/catalog');
const { createStreamResolver } = require('../lib/stream-resolver');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const YTDLP_BIN = path.join(ROOT, 'bin', 'yt-dlp.exe');

const lines = [];
function log(msg = '') {
  console.log(msg);
  lines.push(msg);
}

function detectVpnAdapters() {
  const ifaces = os.networkInterfaces();
  const suspects = [];
  for (const [name, addrs] of Object.entries(ifaces)) {
    const up = (addrs || []).some(a => !a.internal && a.family === 'IPv4');
    if (up && /tun|tap|vpn|wg|wireguard|sing|xray|nekoray|amnezia/i.test(name)) {
      suspects.push(name);
    }
  }
  return suspects;
}

async function testDohEndpoints() {
  log('\n--- 1. Direct IPv4 DoH Endpoints (resolving soundcloud.com) ---');
  const endpoints = [
    ['Cloudflare 1.1.1.1', 'https://1.1.1.1/dns-query?name=soundcloud.com&type=A'],
    ['Google 8.8.8.8', 'https://8.8.8.8/resolve?name=soundcloud.com&type=A'],
    ['AdGuard 94.140.14.14', 'https://94.140.14.14/resolve?name=soundcloud.com&type=A'],
    ['AdGuard Domain', 'https://dns.adguard-dns.com/resolve?name=soundcloud.com&type=A']
  ];
  for (const [label, url] of endpoints) {
    const t0 = Date.now();
    try {
      const r = await fetch(url, {
        headers: { 'Accept': 'application/dns-json', 'User-Agent': UA },
        signal: AbortSignal.timeout(3500)
      });
      const d = await r.json();
      const ip = (d.Answer || []).find(a => a.type === 1)?.data || 'none';
      log(`  [OK]   ${label.padEnd(22)} HTTP ${r.status} | ip=${ip} | ${Date.now() - t0}ms`);
    } catch (e) {
      log(`  [FAIL] ${label.padEnd(22)} ${e.message} | ${Date.now() - t0}ms`);
    }
  }
}

async function main() {
  fs.mkdirSync(path.join(ROOT, 'cache'), { recursive: true });
  log(`=== WEB Zero-VPN Diagnostic (${new Date().toISOString()}) ===`);

  const vpnList = detectVpnAdapters();
  if (vpnList.length) {
    log(`  [WARN] Active VPN-like adapters detected: ${vpnList.join(', ')}`);
  } else {
    log('  [OK]   No active VPN/TUN adapters detected (real ISP test!)');
  }

  // Pure local-only state override (NEVER touches data/user-state.json!)
  const stateStore = createStateStore({ rootDir: ROOT });
  const forcedLocalReadState = () => ({
    liked: [],
    likedArtists: [],
    playlists: [],
    history: [],
    blacklist: { artists: [], tracks: [] },
    settings: {
      network: { mode: 'local', relayUrl: '', proxyUrl: '' }
    }
  });

  const net = createNetworkLayer({
    cacheDir: stateStore.CACHE_DIR,
    readUserState: forcedLocalReadState
  });

  await testDohEndpoints();

  log('\n--- 2. Local DPI Proxy Direct Host Checks (mode=local, zero Relay) ---');
  const hosts = [
    ['SoundCloud Web', 'https://soundcloud.com'],
    ['SoundCloud CDN', 'https://i1.sndcdn.com/avatars-000000000000-000000-t500x500.jpg'],
    ['Deezer API', 'https://api.deezer.com/search/track?q=The%20Weeknd&limit=3'],
    ['Spotify oEmbed', 'https://open.spotify.com/oembed?url=https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b'],
    ['YouTube 204', 'https://www.youtube.com/generate_204'],
    ['YouTube Music', 'https://music.youtube.com/'],
    ['LRCLIB', 'https://lrclib.net/api/search?q=The+Weeknd+Blinding+Lights'],
    ['GitHub API', 'https://api.github.com/zen']
  ];

  for (const [label, url] of hosts) {
    const t0 = Date.now();
    try {
      const r = await net.localProxy.fetchViaLocalDpi(url, { timeoutMs: 8000 });
      log(`  [OK]   ${label.padEnd(18)} HTTP ${r.status} | ${Date.now() - t0}ms`);
    } catch (e) {
      log(`  [FAIL] ${label.padEnd(18)} ${e.message} | ${Date.now() - t0}ms`);
    }
  }
  log(`  Learned DPI strategies: ${JSON.stringify(net.localProxy.getStrategies())}`);

  log('\n--- 3. Live Network Health Probe (probeNetworkStatus) ---');
  const probe = await net.probeNetworkStatus(true);
  log(`  Mode: ${probe.mode} | Loopback proxy: 127.0.0.1:${probe.localProxyPort}`);
  log(`  SC=${probe.soundcloud.ok}(${probe.soundcloud.ms}ms) | Spotify=${probe.spotify.ok}(${probe.spotify.ms}ms) | YT=${probe.youtube.ok}(${probe.youtube.ms}ms)`);
  log(`  Strategies after probe: ${JSON.stringify(probe.dpiStrategies)}`);

  // Instantiate full media stack with forced local mode
  const cacheManager = createCacheManager({
    cacheDir: stateStore.CACHE_DIR,
    offlineDir: stateStore.OFFLINE_DIR,
    customBgDir: stateStore.CUSTOM_BG_DIR,
    coversDir: stateStore.COVERS_DIR
  });
  const youtube = createYoutube({ net, ytdlpBin: YTDLP_BIN, cacheDir: stateStore.CACHE_DIR, cacheManager, textMatch });
  const soundcloud = createSoundCloud({ net, textMatch, cacheDir: stateStore.CACHE_DIR });
  const lyrics = createLyrics({ net, lyricsTrDir: stateStore.LYRICS_TR_DIR, textMatch, ua: UA });
  const tasteMeta = createTasteMeta({ cacheDir: stateStore.CACHE_DIR, net, readUserState: forcedLocalReadState, textMatch });
  const catalog = createCatalog({
    net, youtube, soundcloud, stateStore: { ...stateStore, readUserState: forcedLocalReadState },
    textMatch, tasteMeta, vibeEngine: { getAffinityScore: () => 0 }
  });
  const streamResolver = createStreamResolver({
    net, soundcloud, youtube, catalog,
    stateStore: { ...stateStore, readUserState: forcedLocalReadState },
    ua: UA
  });

  async function verifyPlayableStream(label, track) {
    const t0 = Date.now();
    try {
      const info = await streamResolver.resolveTrackStream({
        id: track.id,
        artist: track.artist || '',
        title: track.title || '',
        duration: Number(track.duration || 0),
        preview: track.previewUrl || '',
        permalink: track.permalink || ''
      });
      if (!info || !info.url) {
        log(`  [FAIL] ${label} stream resolve: null (${Date.now() - t0}ms)`);
        return;
      }
      log(`  [OK]   ${label} resolved via=${info.matchedVia} proto=${info.protocol} snip=${Boolean(info.isSnip)} (${Date.now() - t0}ms)`);

      // Actually fetch real audio/HLS bytes!
      const t1 = Date.now();
      if (info.url.startsWith('/api/cached-audio?file=')) {
        const fname = decodeURIComponent(info.url.split('file=')[1]);
        const fpath = path.join(stateStore.CACHE_DIR, fname);
        const sz = fs.existsSync(fpath) ? fs.statSync(fpath).size : 0;
        log(`  [${sz > 16384 ? 'OK' : 'FAIL'}]   ${label} cached file ${fname}: ${(sz / 1024).toFixed(1)} KB`);
      } else if (info.url.startsWith('/api/hls?url=')) {
        const m3uUrl = decodeURIComponent(info.url.split('url=')[1]);
        const m3uRes = await net.netFetch(m3uUrl, { timeoutMs: 10000 });
        const txt = await m3uRes.text();
        const segLine = txt.split(/\r?\n/).find(l => /^https?:\/\//i.test(l.trim()));
        if (!segLine) {
          log(`  [FAIL] ${label} HLS playlist had no segment URL (HTTP ${m3uRes.status})`);
          return;
        }
        const segRes = await net.netFetch(segLine.trim(), { timeoutMs: 10000 });
        const segBuf = Buffer.from(await segRes.arrayBuffer());
        log(`  [${segRes.ok && segBuf.length > 4096 ? 'OK' : 'FAIL'}]   ${label} HLS segment HTTP ${segRes.status}: ${(segBuf.length / 1024).toFixed(1)} KB in ${Date.now() - t1}ms`);
      } else if (info.url.startsWith('/api/proxy?url=')) {
        const rawUrl = decodeURIComponent(info.url.split('url=')[1]);
        const audRes = await net.netFetch(rawUrl, { headers: { Range: 'bytes=0-65535' }, timeoutMs: 10000 });
        const audBuf = Buffer.from(await audRes.arrayBuffer());
        log(`  [${(audRes.status === 200 || audRes.status === 206) && audBuf.length > 4096 ? 'OK' : 'FAIL'}]   ${label} progressive audio HTTP ${audRes.status}: ${(audBuf.length / 1024).toFixed(1)} KB in ${Date.now() - t1}ms`);
      }
    } catch (e) {
      log(`  [FAIL] ${label} playback error: ${e.message} (${Date.now() - t0}ms)`);
    }
  }

  log('\n--- 4. End-to-End Search + Real Audio Playback (Zero-VPN Local Mode) ---');
  // 4a. Real SoundCloud search + full stream (NOT preview!)
  try {
    const t0 = Date.now();
    const scRaw = await soundcloud.scFetchJson('https://api-v2.soundcloud.com/search/tracks?q=CUPSIZE&limit=10');
    const scTracks = (scRaw.collection || []).filter(t => t && t.title && soundcloud.isPlayableUnencryptedScTrack(t)).map(soundcloud.normalizeScTrack);
    log(`  [${scTracks.length ? 'OK' : 'FAIL'}]   SC search "CUPSIZE": ${scTracks.length} playable tracks (${Date.now() - t0}ms)`);
    if (scTracks[0]) {
      await verifyPlayableStream('SoundCloud Track', scTracks[0]);
      if (scTracks[0].artwork) {
        const tc = Date.now();
        try {
          const img = await net.prefetchImageToDisk(scTracks[0].artwork);
          const sz = img?.buf?.length || (img?.filePath && fs.existsSync(img.filePath) ? fs.statSync(img.filePath).size : 0);
          log(`  [${sz > 1000 ? 'OK' : 'FAIL'}]   SC Cover (/api/img pipeline): ${(sz / 1024).toFixed(1)} KB (${Date.now() - tc}ms)`);
        } catch (ce) {
          log(`  [FAIL] SC Cover error (${scTracks[0].artwork}): ${ce.message} (${Date.now() - tc}ms)`);
        }
      }
    }
  } catch (e) {
    log(`  [FAIL] SC search error: ${e.message}`);
  }

  // 4b. Spotify/Deezer search + full stream resolution
  try {
    const t0 = Date.now();
    const sp = await catalog.searchCatalog('The Weeknd Blinding Lights');
    log(`  [${sp.tracks?.length ? 'OK' : 'FAIL'}]   Spotify search "Blinding Lights": ${sp.tracks?.length || 0} tracks, ${sp.artists?.length || 0} artists (${Date.now() - t0}ms)`);
    if (sp.tracks?.[0]) {
      await verifyPlayableStream('Spotify Track #1', sp.tracks[0]);
      if (sp.tracks[0].artwork) {
        const tc = Date.now();
        const cr = await net.netFetch(sp.tracks[0].artwork, { timeoutMs: 8000 });
        const cb = Buffer.from(await cr.arrayBuffer());
        log(`  [${cr.ok && cb.length > 1000 ? 'OK' : 'FAIL'}]   Spotify Cover HTTP ${cr.status}: ${(cb.length / 1024).toFixed(1)} KB (${Date.now() - tc}ms)`);
      }
    }
  } catch (e) {
    log(`  [FAIL] Spotify search error: ${e.message}`);
  }

  // 4c. Lyrics
  try {
    const t0 = Date.now();
    const lyr = await lyrics.fetchSyncedLyrics('The Weeknd', 'Blinding Lights', 200);
    const raw = String(lyr?.syncedLyrics || lyr?.plainLyrics || '').trim();
    const cnt = raw ? raw.split(/\r?\n/).filter(Boolean).length : 0;
    log(`  [${cnt > 0 ? 'OK' : 'FAIL'}]   Lyrics "Blinding Lights": ${cnt} lines, synced=${Boolean(lyr?.syncedLyrics)}, src=${lyr?.source || 'none'} (${Date.now() - t0}ms)`);
  } catch (e) {
    log(`  [FAIL] Lyrics error: ${e.message}`);
  }

  // 4d. Final learned strategies
  log(`\n--- 5. Final Learned DPI Strategies ---`);
  log(`  ${JSON.stringify(net.localProxy.getStrategies())}`);
  log('\n=== DIAGNOSTIC COMPLETE ===');

  fs.writeFileSync(REPORT_PATH, lines.join('\n') + '\n', 'utf8');
  log(`Report saved to: ${REPORT_PATH}`);
  process.exit(0);
}

main().catch((err) => {
  log(`[FATAL] ${err.stack || err.message || err}`);
  try { fs.writeFileSync(REPORT_PATH, lines.join('\n') + '\n', 'utf8'); } catch {}
  process.exit(1);
});
