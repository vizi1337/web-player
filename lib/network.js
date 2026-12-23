const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const { URL } = require('url');
const { createLocalDpiProxy } = require('./local-proxy');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// Domains routed through local DPI-split proxy or optional Relay
const TARGET_HOSTS = [
  'soundcloud.com',
  'sndcdn.com',
  'soundcloud.cloud',
  'youtube.com',
  'youtu.be',
  'googlevideo.com',
  'ytimg.com',
  'ggpht.com',
  'spotify.com',
  'scdn.co',
  'deezer.com',
  'dzcdn.net',
  'lrclib.net',
  'musixmatch.com',
  'music.163.com'
];

function isTargetHost(targetUrl) {
  try {
    const host = new URL(targetUrl).hostname.toLowerCase();
    return TARGET_HOSTS.some(h => host === h || host.endsWith('.' + h));
  } catch {
    return false;
  }
}

function createNetworkLayer({ cacheDir, readUserState }) {
  const imgCacheDir = path.join(cacheDir, 'img');
  fs.mkdirSync(imgCacheDir, { recursive: true });

  // Built-in local DoH + TLS ClientHello split proxy (127.0.0.1:<port>)
  const localProxy = createLocalDpiProxy();

  // SWR API response cache
  const swrStore = new Map();
  async function swrGet(key, ttlMs, fetcher) {
    const now = Date.now();
    const hit = swrStore.get(key);
    if (hit && now - hit.at < ttlMs) return hit.value;
    if (hit && now - hit.at < ttlMs * 3 && !hit.refreshing) {
      hit.refreshing = true;
      Promise.resolve().then(fetcher).then(val => {
        if (val) swrStore.set(key, { value: val, at: Date.now(), refreshing: false });
        else hit.refreshing = false;
      }).catch(() => { hit.refreshing = false; });
      return hit.value;
    }
    const val = await fetcher();
    if (val != null) {
      if (swrStore.size > 300) {
        const oldest = swrStore.keys().next().value;
        swrStore.delete(oldest);
      }
      swrStore.set(key, { value: val, at: Date.now(), refreshing: false });
    }
    return val;
  }

  function readBundledRelayUrl() {
    try {
      const p = path.join(path.dirname(cacheDir), 'relay.txt');
      if (!fs.existsSync(p)) return '';
      const line = fs.readFileSync(p, 'utf8').split(/\r?\n/).map(s => s.trim()).find(s => /^https?:\/\//i.test(s));
      return line ? line.replace(/\/+$/, '') : '';
    } catch {
      return '';
    }
  }

  function getNetConfig() {
    const st = readUserState();
    const net = st?.settings?.network || {};
    const bundledRelay = readBundledRelayUrl();
    const savedRelay = String(net.relayUrl || '').trim().replace(/\/+$/, '');
    const relayUrl = savedRelay || bundledRelay;
    // Public default is ALWAYS built-in Zero-VPN Local DPI proxy (never auto-hijacks into Relay unless user explicitly picked Relay!)
    const rawMode = net.mode || 'local';
    const mode = ['local', 'direct', 'relay', 'proxy'].includes(rawMode) ? rawMode : 'local';
    return {
      mode: (mode === 'relay' && !relayUrl) ? 'local' : mode,
      relayUrl,
      proxyUrl: String(net.proxyUrl || '').trim()
    };
  }

  function combineSignals(s1, s2) {
    if (typeof AbortSignal.any === 'function') return AbortSignal.any([s1, s2]);
    const c = new AbortController();
    const abort = () => c.abort();
    s1.addEventListener('abort', abort, { once: true });
    s2.addEventListener('abort', abort, { once: true });
    return c.signal;
  }

  // Raw external HTTP proxy request helper (for explicit mode === 'proxy')
  function fetchViaExternalProxy(targetUrl, proxyUrlStr, opts = {}) {
    return new Promise((resolve, reject) => {
      const timeoutMs = opts.timeoutMs || 8000;
      const pUrl = new URL(proxyUrlStr);
      const tUrl = new URL(targetUrl);
      const headers = { 'User-Agent': UA, ...(opts.headers || {}) };
      const auth = pUrl.username
        ? 'Basic ' + Buffer.from(`${decodeURIComponent(pUrl.username)}:${decodeURIComponent(pUrl.password || '')}`).toString('base64')
        : null;

      let settled = false;
      let activeProxyReq = null;
      let activeInnerReq = null;
      let activeSocket = null;
      const cleanup = () => {
        try { if (activeInnerReq) activeInnerReq.destroy(); } catch {}
        try { if (activeProxyReq) activeProxyReq.destroy(); } catch {}
        try { if (activeSocket && !activeSocket.destroyed) activeSocket.destroy(); } catch {}
      };
      const done = (fn, v, isErr = false) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          if (isErr) cleanup();
          fn(v);
        }
      };
      const timer = setTimeout(() => done(reject, new Error('Proxy timeout'), true), timeoutMs);

      const connectHeaders = { Host: `${tUrl.hostname}:${tUrl.port || (tUrl.protocol === 'https:' ? 443 : 80)}` };
      if (auth) connectHeaders['Proxy-Authorization'] = auth;

      const proxyReq = http.request({
        host: pUrl.hostname,
        port: Number(pUrl.port || 8080),
        method: 'CONNECT',
        path: connectHeaders.Host,
        headers: connectHeaders
      });
      activeProxyReq = proxyReq;

      proxyReq.on('connect', (res, socket) => {
        activeSocket = socket;
        if (settled) { try { socket.destroy(); } catch {} return; }
        if (res.statusCode !== 200) {
          return done(reject, new Error(`Proxy CONNECT HTTP ${res.statusCode}`), true);
        }
        const transport = tUrl.protocol === 'https:' ? https : http;
        const innerReq = transport.request({
          host: tUrl.hostname,
          port: Number(tUrl.port || (tUrl.protocol === 'https:' ? 443 : 80)),
          path: tUrl.pathname + tUrl.search,
          method: opts.method || 'GET',
          headers,
          socket,
          agent: false,
          servername: tUrl.hostname
        }, (innerRes) => {
          const chunks = [];
          innerRes.on('data', c => chunks.push(c));
          innerRes.on('end', () => {
            const buf = Buffer.concat(chunks);
            const hdrs = new Headers();
            for (const [k, v] of Object.entries(innerRes.headers)) {
              if (v != null) hdrs.set(k, Array.isArray(v) ? v.join(', ') : String(v));
            }
            done(resolve, {
              ok: innerRes.statusCode >= 200 && innerRes.statusCode < 300,
              status: innerRes.statusCode || 500,
              headers: hdrs,
              arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
              text: async () => buf.toString('utf8'),
              json: async () => JSON.parse(buf.toString('utf8')),
              body: null,
              _rawBuffer: buf
            });
          });
          innerRes.on('error', e => done(reject, e, true));
        });
        activeInnerReq = innerReq;
        innerReq.on('error', e => done(reject, e, true));
        if (opts.body) innerReq.write(opts.body);
        innerReq.end();
      });

      proxyReq.on('error', e => done(reject, e, true));
      proxyReq.end();
    });
  }

  // Unified network fetch: Local DoH+TLS-Split Proxy (default) | Direct | Relay | External Proxy
  async function netFetch(targetUrl, opts = {}) {
    const cfg = getNetConfig();
    const timeoutMs = opts.timeoutMs || 8000;
    const headers = { 'User-Agent': UA, ...(opts.headers || {}) };

    // 1. Built-in Local DoH + TLS ClientHello Split Proxy (zero external mirrors!)
    if (cfg.mode === 'local' && isTargetHost(targetUrl)) {
      try {
        return await localProxy.fetchViaLocalDpi(targetUrl, { ...opts, headers, timeoutMs });
      } catch {
        // Fallback to direct if TLS-split fails on a non-DPI network edge
      }
    }

    // 2. Cloudflare Worker Relay mode (with automatic DoH+TLS-split fallback if ISP filters workers.dev)
    if (cfg.mode === 'relay' && cfg.relayUrl && isTargetHost(targetUrl)) {
      const proxiedUrl = `${cfg.relayUrl}/?url=${encodeURIComponent(targetUrl)}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const signal = opts.signal ? combineSignals(opts.signal, controller.signal) : controller.signal;
      try {
        const res = await fetch(proxiedUrl, { method: opts.method || 'GET', headers, body: opts.body, signal });
        clearTimeout(timer);
        return res;
      } catch (err) {
        clearTimeout(timer);
        if (opts.signal?.aborted) throw err;
        return localProxy.fetchViaLocalDpi(proxiedUrl, { ...opts, headers, timeoutMs });
      }
    }

    // 3. Optional External HTTP Proxy mode
    if (cfg.mode === 'proxy' && cfg.proxyUrl && /^https?:\/\//i.test(cfg.proxyUrl) && !opts.streamBody) {
      return fetchViaExternalProxy(targetUrl, cfg.proxyUrl, { ...opts, headers, timeoutMs });
    }

    // 4. Direct fetch with hard timeout
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const signal = opts.signal ? combineSignals(opts.signal, controller.signal) : controller.signal;
    try {
      const res = await fetch(targetUrl, { method: opts.method || 'GET', headers, body: opts.body, signal });
      clearTimeout(timer);
      return res;
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
  }

  // --- Live Network Health Probe (ONLY SoundCloud, Deezer/Spotify, YouTube + Local Proxy) ---
  const status = {
    checkedAt: 0,
    soundcloud: { ok: true, ms: 0 },
    spotify: { ok: true, ms: 0 },
    youtube: { ok: true, ms: 0 },
    relay: { configured: false, ok: false, ms: 0 }
  };

  async function probeViaActiveTransport(url, timeoutMs = 3500, acceptStatuses = [200, 204, 401, 403]) {
    const t0 = Date.now();
    try {
      const r = await netFetch(url, { timeoutMs });
      return { ok: acceptStatuses.includes(r.status), status: r.status, ms: Date.now() - t0 };
    } catch {
      return { ok: false, status: 0, ms: Date.now() - t0 };
    }
  }

  let probePromise = null;
  async function probeNetworkStatus(force = false) {
    if (!force && status.checkedAt && Date.now() - status.checkedAt < 1000 * 60 * 5) {
      return getPublicNetworkStatus();
    }
    if (probePromise) return probePromise;

    probePromise = (async () => {
      await localProxy.ready;
      const cfg = getNetConfig();
      const [sc, dz, yt] = await Promise.all([
        probeViaActiveTransport('https://api-v2.soundcloud.com', 3500, [200, 401, 403, 404]),
        probeViaActiveTransport('https://api.deezer.com/chart/0?limit=1', 3500, [200]),
        probeViaActiveTransport('https://www.youtube.com/generate_204', 3500, [200, 204])
      ]);

      status.soundcloud = { ok: sc.ok, ms: sc.ms };
      status.spotify = { ok: dz.ok, ms: dz.ms };
      status.youtube = { ok: yt.ok, ms: yt.ms };

      if (cfg.relayUrl) {
        const t0 = Date.now();
        try {
          const c = new AbortController();
          const to = setTimeout(() => c.abort(), 3000);
          const r = await fetch(`${cfg.relayUrl}/?ping=1`, { signal: c.signal });
          clearTimeout(to);
          status.relay = { configured: true, ok: [200, 204, 400].includes(r.status), ms: Date.now() - t0 };
        } catch {
          try {
            const r2 = await localProxy.fetchViaLocalDpi(`${cfg.relayUrl}/?ping=1`, { timeoutMs: 3200 });
            status.relay = { configured: true, ok: [200, 204, 400].includes(r2.status), ms: Date.now() - t0 };
          } catch {
            status.relay = { configured: true, ok: false, ms: Date.now() - t0 };
          }
        }
      } else {
        status.relay = { configured: false, ok: false, ms: 0 };
      }

      status.checkedAt = Date.now();
      return getPublicNetworkStatus();
    })().finally(() => {
      probePromise = null;
    });

    return probePromise;
  }

  function getPublicNetworkStatus() {
    const cfg = getNetConfig();
    return {
      mode: cfg.mode,
      localProxyPort: localProxy.getPort(),
      dpiStrategies: localProxy.getStrategies(),
      relayUrl: cfg.relayUrl,
      proxyUrl: cfg.proxyUrl,
      soundcloud: status.soundcloud,
      spotify: status.spotify,
      youtube: status.youtube,
      relay: status.relay,
      checkedAt: status.checkedAt
    };
  }

  // --- Hot RAM LRU (250 covers / <1ms) + Persistent Disk LRU (800 covers) Cover Image Cache ---
  const imgRamCache = new Map(); // hash -> { buf, ct }
  const IMG_RAM_MAX = 250;
  const imgInFlight = new Map();
  let imgPruneCounter = 0;

  function putImgRam(hash, buf, ct) {
    if (!buf || buf.length > 512 * 1024) return;
    if (imgRamCache.has(hash)) imgRamCache.delete(hash);
    imgRamCache.set(hash, { buf, ct });
    while (imgRamCache.size > IMG_RAM_MAX) {
      const oldest = imgRamCache.keys().next().value;
      imgRamCache.delete(oldest);
    }
  }

  function getImgRam(hash) {
    const hit = imgRamCache.get(hash);
    if (!hit) return null;
    imgRamCache.delete(hash);
    imgRamCache.set(hash, hit);
    return hit;
  }

  function pruneImageCache(maxFiles = 800) {
    try {
      const files = fs.readdirSync(imgCacheDir)
        .map(name => {
          const full = path.join(imgCacheDir, name);
          return { full, mtime: fs.statSync(full).mtimeMs };
        })
        .sort((a, b) => a.mtime - b.mtime);
      while (files.length > maxFiles) {
        const old = files.shift();
        try { fs.unlinkSync(old.full); } catch {}
      }
    } catch {}
  }

  function findCachedImg(hash) {
    for (const ext of ['.jpg', '.png', '.webp', '.avif', '.gif']) {
      const p = path.join(imgCacheDir, hash + ext);
      if (fs.existsSync(p)) return { filePath: p, ext };
    }
    return null;
  }

  const EXT_CT = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.avif': 'image/avif',
    '.gif': 'image/gif'
  };

  let scImgDirectBlockedUntil = 0;

  async function fetchCoverWithFallback(targetUrl) {
    const isSndcdn = /(?:^|\.)sndcdn\.com$/i.test((() => { try { return new URL(targetUrl).hostname; } catch { return ''; } })());
    const skipDirect = isSndcdn && getNetConfig().mode === 'local' && Date.now() < scImgDirectBlockedUntil;

    if (!skipDirect) {
      try {
        const res = await netFetch(targetUrl, { timeoutMs: isSndcdn ? 3500 : 5500 });
        if (res.ok) return res;
      } catch {
        if (isSndcdn && getNetConfig().mode === 'local') {
          scImgDirectBlockedUntil = Date.now() + 10 * 60 * 1000;
        }
      }
    }

    // Fallback for ISP-dropped cover CDNs (e.g. i1.sndcdn.com in Zero-VPN mode): public image proxy CDNs
    const cleanNoProto = targetUrl.replace(/^https?:\/\//i, '');
    const fallbacks = [
      `https://wsrv.nl/?url=${encodeURIComponent(targetUrl)}&n=-1`,
      `https://i0.wp.com/${cleanNoProto}`
    ];
    for (const fbUrl of fallbacks) {
      try {
        const r = await netFetch(fbUrl, { timeoutMs: 5000 });
        if (r.ok) return r;
      } catch {}
    }
    return null;
  }

  async function prefetchImageToDisk(targetUrl) {
    if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) return null;
    const hash = crypto.createHash('sha1').update(targetUrl).digest('hex').slice(0, 24);
    const ramHit = getImgRam(hash);
    if (ramHit) return ramHit;
    const existing = findCachedImg(hash);
    if (existing) {
      try {
        const buf = fs.readFileSync(existing.filePath);
        const ct = EXT_CT[existing.ext] || 'image/jpeg';
        putImgRam(hash, buf, ct);
        return { buf, ct, filePath: existing.filePath, ext: existing.ext };
      } catch {
        return existing;
      }
    }
    if (imgInFlight.has(hash)) return imgInFlight.get(hash);

    const task = (async () => {
      try {
        const res = await fetchCoverWithFallback(targetUrl);
        if (!res || !res.ok) return null;
        const ctRaw = (res.headers.get('content-type') || '').toLowerCase();
        const buf = res._rawBuffer ? res._rawBuffer : Buffer.from(await res.arrayBuffer());
        if (!buf.length || buf.length > 8 * 1024 * 1024) return null;
        let ext = '.jpg';
        if (ctRaw.includes('png') || (buf[0] === 0x89 && buf[1] === 0x50)) ext = '.png';
        else if (ctRaw.includes('webp') || (buf.length > 12 && buf.slice(8, 12).toString('ascii') === 'WEBP')) ext = '.webp';
        else if (ctRaw.includes('gif')) ext = '.gif';
        else if (ctRaw.includes('avif')) ext = '.avif';
        const ct = EXT_CT[ext] || 'image/jpeg';
        const filePath = path.join(imgCacheDir, hash + ext);
        fs.writeFileSync(filePath, buf);
        putImgRam(hash, buf, ct);
        if (++imgPruneCounter % 25 === 0) pruneImageCache(800);
        return { buf, ct, filePath, ext };
      } catch {
        return null;
      } finally {
        imgInFlight.delete(hash);
      }
    })();

    imgInFlight.set(hash, task);
    return task;
  }

  // Batch parallel cover pre-warmer (concurrency 8) triggered as soon as search/home/artist/flow returns JSON!
  function warmCovers(urls, limit = 16) {
    const clean = [...new Set((urls || []).filter(u => typeof u === 'string' && /^https?:\/\//i.test(u)))].slice(0, limit);
    if (!clean.length) return;
    let idx = 0;
    const worker = async () => {
      while (idx < clean.length) {
        const u = clean[idx++];
        await prefetchImageToDisk(u).catch(() => {});
      }
    };
    const concurrency = Math.min(8, clean.length);
    for (let i = 0; i < concurrency; i++) worker();
  }

  async function serveCachedImage(req, res, targetUrl) {
    if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
      res.writeHead(400);
      return res.end('Invalid image url');
    }
    const hash = crypto.createHash('sha1').update(targetUrl).digest('hex').slice(0, 24);
    const etag = `"img-${hash}"`;
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, {
        'ETag': etag,
        'Access-Control-Allow-Origin': '*',
        'Vary': 'Origin'
      });
      return res.end();
    }

    const ramHit = getImgRam(hash);
    if (ramHit) {
      res.writeHead(200, {
        'Content-Type': ramHit.ct,
        'Content-Length': ramHit.buf.length,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'ETag': etag,
        'Access-Control-Allow-Origin': '*',
        'Vary': 'Origin'
      });
      return res.end(ramHit.buf);
    }

    const cached = await prefetchImageToDisk(targetUrl);
    if (!cached) {
      res.writeHead(404);
      return res.end('Image unavailable');
    }
    if (cached.buf) {
      res.writeHead(200, {
        'Content-Type': cached.ct || EXT_CT[cached.ext] || 'image/jpeg',
        'Content-Length': cached.buf.length,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'ETag': etag,
        'Access-Control-Allow-Origin': '*',
        'Vary': 'Origin'
      });
      return res.end(cached.buf);
    }
    res.writeHead(200, {
      'Content-Type': EXT_CT[cached.ext] || 'image/jpeg',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'ETag': etag,
      'Access-Control-Allow-Origin': '*',
      'Vary': 'Origin'
    });
    const stream = fs.createReadStream(cached.filePath);
    stream.on('error', () => { if (!res.writableEnded) res.end(); });
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  }

  // Pass our local DoH + TLS-split loopback proxy (or explicit external proxy) directly to yt-dlp!
  function getYtDlpExtraArgs() {
    const cfg = getNetConfig();
    if (cfg.mode === 'proxy' && cfg.proxyUrl) {
      return ['--proxy', cfg.proxyUrl];
    }
    if (cfg.mode === 'local') {
      const localUrl = localProxy.getProxyUrl();
      if (localUrl) return ['--proxy', localUrl];
    }
    return [];
  }

  // Kick off non-blocking startup probe right away
  probeNetworkStatus().catch(() => {});

  return {
    netFetch,
    swrGet,
    probeNetworkStatus,
    getPublicNetworkStatus,
    getNetConfig,
    isRelayMode: () => { const c = getNetConfig(); return c.mode === 'relay' && Boolean(c.relayUrl); },
    isYoutubeAvailable: () => (!status.checkedAt || status.youtube.ok),
    isSoundCloudAvailable: () => (!status.checkedAt || status.soundcloud.ok),
    prefetchImageToDisk,
    warmCovers,
    serveCachedImage,
    getYtDlpExtraArgs,
    localProxy
  };
}

module.exports = { createNetworkLayer };
