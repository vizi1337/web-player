// Built-in Userland Zero-VPN Local Proxy (Direct IPv4 DoH + Self-Tuning Multi-Strategy DPI Bypass)
// Zero external mirrors, zero admin privileges, zero kernel drivers, zero Relay required.
// Works natively with Node netFetch AND bin/yt-dlp.exe (--proxy http://127.0.0.1:<port>).

const http = require('http');
const https = require('https');
const net = require('net');
const tls = require('tls');
const dns = require('dns');
const zlib = require('zlib');
const { Readable, Duplex } = require('stream');
const { URL } = require('url');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// Hosts whose TLS ClientHello benefits from userland SNI packet fragmentation
const DPI_SPLIT_HOSTS = [
  'workers.dev',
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
  'music.163.com',
  'musicbrainz.org',
  'listenbrainz.org',
  'github.com',
  'githubusercontent.com'
];

// Direct IPv4 DoH endpoints first (bypass poisoned/throttled ISP DNS completely!),
// followed by domain fallback. All raced in parallel via Promise.any.
const DOH_ENDPOINTS = [
  (host) => `https://1.1.1.1/dns-query?name=${encodeURIComponent(host)}&type=A`,
  (host) => `https://8.8.8.8/resolve?name=${encodeURIComponent(host)}&type=A`,
  (host) => `https://94.140.14.14/resolve?name=${encodeURIComponent(host)}&type=A`,
  (host) => `https://dns.adguard-dns.com/resolve?name=${encodeURIComponent(host)}&type=A`
];

function shouldSplitHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return DPI_SPLIT_HOSTS.some(s => h === s || h.endsWith('.' + s));
}

function getHostFamily(hostname) {
  const h = String(hostname || '').toLowerCase();
  if (h.includes('youtube.com') || h.includes('googlevideo.com') || h.includes('youtu.be') || h.includes('ytimg.com')) return 'google';
  if (h.includes('soundcloud.') || h.includes('sndcdn.com')) return 'soundcloud';
  if (h.includes('spotify.com') || h.includes('scdn.co')) return 'spotify';
  if (h.includes('deezer.com') || h.includes('dzcdn.net')) return 'deezer';
  if (h.includes('lrclib.net') || h.includes('musixmatch.com')) return 'lyrics';
  return 'other';
}

const FAMILY_LADDERS = {
  google: ['tcp-chunks', 'tcp-1byte', 'tlsrec-3part', 'tlsrec-micro', 'direct'],
  soundcloud: ['tcp-chunks', 'tcp-1byte', 'tlsrec-sni', 'tlsrec-micro', 'direct'],
  spotify: ['tcp-chunks', 'tcp-1byte', 'tlsrec-sni', 'direct'],
  deezer: ['direct', 'tcp-chunks', 'tlsrec-sni'],
  lyrics: ['tcp-chunks', 'tcp-1byte', 'tlsrec-sni', 'direct'],
  other: ['tcp-chunks', 'tlsrec-sni', 'direct']
};

function findSniBounds(buf, hostname) {
  if (!buf || buf.length < 16 || buf[0] !== 0x16 || buf[1] !== 0x03) return null;
  const recLen = buf.readUInt16BE(3);
  if (5 + recLen > buf.length || recLen < 12) return null;
  let start = 5;
  let mid = Math.min(5, recLen - 1);
  let end = Math.min(recLen, 10);
  if (hostname) {
    const idx = buf.indexOf(Buffer.from(hostname.toLowerCase(), 'ascii'), 5);
    if (idx > 5 && idx < 5 + recLen - 2) {
      start = idx - 5;
      mid = start + Math.max(1, Math.floor(hostname.length / 2));
      end = Math.min(recLen, start + hostname.length);
    }
  }
  return { recLen, start, mid, end };
}

function buildTlsRecords(buf, cuts) {
  const recLen = buf.readUInt16BE(3);
  const verHi = buf[1];
  const verLo = buf[2];
  const payload = buf.subarray(5, 5 + recLen);
  const tail = buf.subarray(5 + recLen);

  const uniq = [...new Set(cuts.filter(c => c >= 0 && c <= recLen))].sort((a, b) => a - b);
  if (uniq[0] !== 0) uniq.unshift(0);
  if (uniq[uniq.length - 1] !== recLen) uniq.push(recLen);

  const recs = [];
  for (let i = 0; i < uniq.length - 1; i++) {
    const seg = payload.subarray(uniq[i], uniq[i + 1]);
    if (!seg.length) continue;
    const isLast = i === uniq.length - 2;
    const rec = Buffer.allocUnsafe(5 + seg.length + (isLast ? tail.length : 0));
    rec[0] = 0x16; rec[1] = verHi; rec[2] = verLo;
    rec.writeUInt16BE(seg.length, 3);
    seg.copy(rec, 5);
    if (isLast && tail.length) tail.copy(rec, 5 + seg.length);
    recs.push(rec);
  }
  return recs.length ? recs : [buf];
}

// Segment a TLS ClientHello according to one of the 5 userland DPI strategies
function fragmentClientHello(buf, hostname, strategy) {
  if (!buf || buf.length < 16 || strategy === 'direct') return { parts: [buf], gapMs: 0 };
  const info = findSniBounds(buf, hostname);
  if (!info) return { parts: [buf], gapMs: 0 };

  if (strategy === 'tlsrec-sni') {
    return {
      parts: buildTlsRecords(buf, [0, info.mid, info.recLen]),
      gapMs: 2
    };
  }
  if (strategy === 'tlsrec-3part') {
    return {
      parts: buildTlsRecords(buf, [0, 1, info.mid, info.recLen]),
      gapMs: 10
    };
  }
  if (strategy === 'tlsrec-micro') {
    const q1 = info.start + Math.max(1, Math.floor((info.mid - info.start) / 2));
    const q3 = info.mid + Math.max(1, Math.floor((info.end - info.mid) / 2));
    return {
      parts: buildTlsRecords(buf, [0, 1, Math.max(2, info.start), q1, info.mid, q3, info.recLen]),
      gapMs: 6
    };
  }
  if (strategy === 'tlsrec-ultra') {
    // Classic compact ClientHello + 2-byte TLS record slicing across the entire SNI hostname
    const cuts = [0, 1, 2];
    const s = Math.max(3, info.start);
    const e = Math.min(info.recLen, info.end + 1);
    for (let pos = s; pos < e; pos += 2) cuts.push(pos);
    cuts.push(e, info.recLen);
    return {
      parts: buildTlsRecords(buf, cuts),
      gapMs: 5
    };
  }
  if (strategy === 'tcp-chunks') {
    // Raw TCP segmentation without changing TLS record framing (cuts right through SNI!)
    const rawMid = Math.min(buf.length - 1, 5 + info.mid);
    const cuts = [...new Set([0, 1, 3, Math.max(6, 5 + info.start), rawMid, buf.length])].sort((a, b) => a - b);
    const parts = [];
    for (let i = 0; i < cuts.length - 1; i++) {
      const slice = buf.subarray(cuts[i], cuts[i + 1]);
      if (slice.length) parts.push(slice);
    }
    return { parts: parts.length ? parts : [buf], gapMs: 7 };
  }
  if (strategy === 'tcp-1byte') {
    // Pure SpoofDPI/ByeDPI 1-byte ClientHello TCP split (byte 1 + byte 2 + 2-byte SNI slices, untouched TLS framing)
    const cuts = [0, 1, 2, Math.max(6, 5 + info.start)];
    const s = Math.max(6, 5 + info.start);
    const e = Math.min(buf.length - 1, 5 + info.end + 1);
    for (let pos = s + 2; pos < e; pos += 2) cuts.push(pos);
    cuts.push(e, buf.length);
    const uniq = [...new Set(cuts.filter(c => c >= 0 && c <= buf.length))].sort((a, b) => a - b);
    const parts = [];
    for (let i = 0; i < uniq.length - 1; i++) {
      const slice = buf.subarray(uniq[i], uniq[i + 1]);
      if (slice.length) parts.push(slice);
    }
    return { parts: parts.length ? parts : [buf], gapMs: 5 };
  }
  return { parts: [buf], gapMs: 0 };
}

function createLocalDpiProxy() {
  const dnsCache = new Map(); // hostname -> { ip, expiresAt }
  const learnedStrategy = new Map(); // hostFamily -> strategyName

  function getActiveStrategy(hostname) {
    if (!shouldSplitHost(hostname)) return 'direct';
    const fam = getHostFamily(hostname);
    return learnedStrategy.get(fam) || FAMILY_LADDERS[fam][0];
  }

  function getStrategyLadder(hostname) {
    if (!shouldSplitHost(hostname)) return ['direct'];
    const fam = getHostFamily(hostname);
    const ladder = FAMILY_LADDERS[fam] || FAMILY_LADDERS.other;
    const pinned = learnedStrategy.get(fam);
    if (!pinned || pinned === ladder[0]) return ladder;
    return [pinned, ...ladder.filter(s => s !== pinned)];
  }

  async function resolveDoH(hostname) {
    if (!hostname || net.isIP(hostname)) return hostname;
    const key = hostname.toLowerCase();
    const cached = dnsCache.get(key);
    if (cached && Date.now() < cached.expiresAt) return cached.ip;

    // Race all direct-IPv4 DoH resolvers in parallel (fastest wins in ~120-350ms, immune to ISP DNS poisoning!)
    try {
      const winner = await Promise.any(DOH_ENDPOINTS.map(async (buildUrl) => {
        const c = new AbortController();
        const t = setTimeout(() => c.abort(), 2200);
        try {
          const r = await fetch(buildUrl(key), {
            headers: { 'Accept': 'application/dns-json', 'User-Agent': UA },
            signal: c.signal
          });
          clearTimeout(t);
          if (!r.ok) throw new Error('DoH HTTP ' + r.status);
          const d = await r.json();
          const ans = (d.Answer || []).find(a => a.type === 1 && a.data && net.isIP(a.data) === 4);
          if (!ans) throw new Error('No A record');
          return ans;
        } catch (err) {
          clearTimeout(t);
          throw err;
        }
      }));
      const ttlMs = Math.max(60_000, Math.min(600_000, Number(winner.TTL || 180) * 1000));
      dnsCache.set(key, { ip: winner.data, expiresAt: Date.now() + ttlMs });
      return winner.data;
    } catch {}

    // Fallback to OS DNS lookup if all DoH endpoints are unreachable
    return new Promise((resolve) => {
      dns.lookup(key, { family: 4 }, (err, address) => {
        if (!err && address) {
          dnsCache.set(key, { ip: address, expiresAt: Date.now() + 120_000 });
          resolve(address);
        } else {
          resolve(hostname);
        }
      });
    });
  }

  function sendPartsSequentially(writeFn, sock, parts, gapMs, cb) {
    let i = 0;
    const step = () => {
      if (sock.destroyed) { if (cb) cb(); return; }
      if (i >= parts.length - 1) return writeFn(parts[i], cb);
      writeFn(parts[i++]);
      if (gapMs > 0) setTimeout(step, gapMs);
      else setImmediate(step);
    };
    step();
  }

  function writeWithStrategy(upstream, chunk, hostname, strategy, cb) {
    const { parts, gapMs } = fragmentClientHello(chunk, hostname, strategy);
    if (parts.length > 1) {
      sendPartsSequentially((b, done) => upstream.write(b, done), upstream, parts, gapMs, cb);
    } else {
      upstream.write(chunk, cb);
    }
  }

  // Single TLS handshake attempt with a specific DPI strategy.
  // CRITICAL: Node's tls.connect({ socket: rawSocket }) hooks rawSocket._handle directly in C++
  // and bypasses JS rawSocket.write() completely! Wrapping rawSocket in a JS Duplex shim (no _handle)
  // forces OpenSSL's ClientHello through our real wire-level TLS-record / TCP-chunk fragmenter.
  function connectTlsOnce({ host, port, ip, strategy, timeoutMs }) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (fn, v) => { if (!settled) { settled = true; clearTimeout(timer); fn(v); } };
      const timer = setTimeout(() => {
        try { rawSocket.destroy(); } catch {}
        done(reject, new Error(`Local DPI TLS timeout (${strategy})`));
      }, timeoutMs);

      const rawSocket = net.connect({ host: ip, port });
      rawSocket.setNoDelay(true);

      rawSocket.once('error', (err) => done(reject, err));
      rawSocket.once('connect', () => {
        let transportSock = rawSocket;

        if (strategy !== 'direct') {
          let splitDone = false;
          const shim = new Duplex({
            read() {},
            write(chunk, enc, cb) {
              if (!splitDone && Buffer.isBuffer(chunk) && chunk.length > 16 && chunk[0] === 0x16 && chunk[1] === 0x03) {
                splitDone = true;
                const { parts, gapMs } = fragmentClientHello(chunk, host, strategy);
                if (parts.length > 1) {
                  sendPartsSequentially((b, donePart) => rawSocket.write(b, donePart), rawSocket, parts, gapMs, cb);
                  return;
                }
              }
              if (rawSocket.destroyed) return cb(new Error('Underlying TCP socket closed'));
              rawSocket.write(chunk, enc, cb);
            },
            final(cb) {
              if (!rawSocket.destroyed) rawSocket.end(cb);
              else cb();
            },
            destroy(err, cb) {
              try { rawSocket.destroy(); } catch {}
              cb(err);
            }
          });

          rawSocket.on('data', (chunk) => {
            if (!shim.destroyed) shim.push(chunk);
          });
          rawSocket.on('end', () => {
            if (!shim.destroyed) shim.push(null);
          });
          rawSocket.on('error', (err) => {
            if (!shim.destroyed) shim.destroy(err);
          });
          rawSocket.on('close', () => {
            if (!shim.destroyed) shim.destroy();
          });
          transportSock = shim;
        }

        const tlsOpts = {
          socket: transportSock,
          servername: host,
          ALPNProtocols: ['http/1.1'],
          rejectUnauthorized: true
        };
        // Classic compact X25519/P-256 ClientHello (~512B instead of 1610B PQ ML-KEM) avoids middlebox MTU/fragment resets
        if (strategy === 'tlsrec-ultra' || strategy === 'tlsrec-micro') {
          tlsOpts.ecdhCurve = 'X25519:P-256:P-384';
        }
        const tlsSock = tls.connect(tlsOpts);
        tlsSock.once('secureConnect', () => done(resolve, { sock: tlsSock, strategy }));
        tlsSock.once('error', (err) => {
          try { rawSocket.destroy(); } catch {}
          done(reject, err);
        });
      });
    });
  }

  // Adaptive TLS connector: tries active learned strategy first, automatically climbs ladder within total timeoutMs budget
  async function connectTlsAdaptive({ host, port, ip, timeoutMs, excludeStrategies = null }) {
    const ladder = getStrategyLadder(host).filter(s => !excludeStrategies || !excludeStrategies.has(s));
    const fam = getHostFamily(host);
    const maxAttempts = Math.min(ladder.length, 4);
    const deadline = Date.now() + Math.max(1800, timeoutMs);
    let lastErr = null;

    for (let i = 0; i < maxAttempts; i++) {
      const remaining = deadline - Date.now();
      if (remaining < 450) break;
      const strat = ladder[i];
      const attemptTimeout = i === 0
        ? Math.min(remaining, Math.max(1600, Math.round(timeoutMs * 0.45)))
        : Math.min(remaining, 1800);
      try {
        const res = await connectTlsOnce({ host, port, ip, strategy: strat, timeoutMs: attemptTimeout });
        if (shouldSplitHost(host)) learnedStrategy.set(fam, strat);
        return res;
      } catch (err) {
        lastErr = err;
        if (shouldSplitHost(host) && learnedStrategy.get(fam) === strat) {
          learnedStrategy.delete(fam);
        }
      }
    }
    throw lastErr || new Error('All local DPI strategies failed');
  }

  // Fetch-compatible HTTPS/HTTP request over DoH + Adaptive DPI bypass (supports redirects & streaming!)
  async function fetchViaLocalDpi(targetUrl, opts = {}, redirectDepth = 0, triedStrategies = null, overallDeadline = 0) {
    if (redirectDepth > 5) throw new Error('Too many redirects');
    const u = new URL(targetUrl);
    const isHttps = u.protocol === 'https:';
    const port = Number(u.port || (isHttps ? 443 : 80));
    const timeoutMs = opts.timeoutMs || 8000;
    const deadline = overallDeadline || (Date.now() + timeoutMs + 600);
    const leftMs = Math.max(800, deadline - Date.now());
    const ip = await resolveDoH(u.hostname);

    const headers = {
      'Host': u.host,
      'User-Agent': UA,
      'Accept': '*/*',
      'Accept-Encoding': opts.streamBody ? 'identity' : 'gzip, deflate, br',
      'Connection': 'close',
      ...(opts.headers || {})
    };
    if (opts.body && !headers['Content-Length']) {
      headers['Content-Length'] = String(Buffer.byteLength(opts.body));
    }

    let usedStrategy = 'direct';
    const socket = isHttps
      ? await connectTlsAdaptive({ host: u.hostname, port, ip, timeoutMs: Math.min(timeoutMs, leftMs), excludeStrategies: triedStrategies })
          .then(r => { usedStrategy = r.strategy; return r.sock; })
      : await new Promise((res, rej) => {
          const s = net.connect({ host: ip, port }, () => res(s));
          s.setNoDelay(true);
          s.once('error', rej);
        });

    if (opts.signal) {
      const onAbort = () => { try { socket.destroy(); } catch {} };
      if (opts.signal.aborted) { onAbort(); throw new Error('Aborted'); }
      opts.signal.addEventListener('abort', onAbort, { once: true });
    }

    let response;
    try {
      const httpLeftMs = Math.max(900, deadline - Date.now());
      response = await new Promise((resolve, reject) => {
        let settled = false;
        const done = (fn, v) => { if (!settled) { settled = true; clearTimeout(timer); fn(v); } };
        const timer = setTimeout(() => {
          try { socket.destroy(); } catch {}
          done(reject, new Error('Local DPI HTTP timeout'));
        }, Math.min(timeoutMs, httpLeftMs));

        const transport = isHttps ? https : http;
        const req = transport.request({
          host: u.hostname,
          port,
          path: u.pathname + u.search,
          method: opts.method || 'GET',
          headers,
          createConnection: () => socket,
          agent: false
        }, (res) => {
          clearTimeout(timer);
          const status = res.statusCode || 500;
          const hdrs = new Headers();
          for (const [k, v] of Object.entries(res.headers)) {
            if (v != null) hdrs.set(k, Array.isArray(v) ? v.join(', ') : String(v));
          }

          // Follow 301/302/303/307/308 redirects automatically
          if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
            res.resume();
            const nextUrl = new URL(res.headers.location, targetUrl).toString();
            return done(resolve, { _redirect: nextUrl });
          }

          if (opts.streamBody) {
            const webStream = Readable.toWeb(res);
            return done(resolve, {
              ok: status >= 200 && status < 300,
              status,
              headers: hdrs,
              body: webStream
            });
          }

          const enc = (res.headers['content-encoding'] || '').toLowerCase().trim();
          let bodyStream = res;
          if (enc === 'gzip') bodyStream = res.pipe(zlib.createGunzip());
          else if (enc === 'br') bodyStream = res.pipe(zlib.createBrotliDecompress());
          else if (enc === 'deflate') bodyStream = res.pipe(zlib.createInflate());

          const chunks = [];
          bodyStream.on('data', c => chunks.push(c));
          bodyStream.on('end', () => {
            const buf = Buffer.concat(chunks);
            done(resolve, {
              ok: status >= 200 && status < 300,
              status,
              headers: hdrs,
              body: null,
              _rawBuffer: buf,
              arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
              text: async () => buf.toString('utf8'),
              json: async () => JSON.parse(buf.toString('utf8'))
            });
          });
          bodyStream.on('error', e => done(reject, e));
        });

        req.on('error', e => done(reject, e));
        if (opts.body) req.write(opts.body);
        req.end();
      });
    } catch (httpErr) {
      // If DPI let TLS connect but killed the HTTP request right after, drop that strategy and try next within budget
      const remainForRetry = deadline - Date.now();
      if (isHttps && shouldSplitHost(u.hostname) && remainForRetry > 1000 && (!triedStrategies || triedStrategies.size < 2)) {
        const fam = getHostFamily(u.hostname);
        if (learnedStrategy.get(fam) === usedStrategy) learnedStrategy.delete(fam);
        const nextTried = new Set(triedStrategies || []);
        nextTried.add(usedStrategy);
        return fetchViaLocalDpi(targetUrl, { ...opts, timeoutMs: Math.min(timeoutMs, remainForRetry) }, redirectDepth, nextTried, deadline);
      }
      throw httpErr;
    }

    if (response._redirect) {
      return fetchViaLocalDpi(response._redirect, opts, redirectDepth + 1, null, deadline);
    }
    return response;
  }

  // --- Local Loopback HTTP CONNECT Proxy Server (127.0.0.1:0) for yt-dlp & local tools ---
  let listenPort = 0;

  const proxyServer = http.createServer((req, res) => {
    try {
      const target = new URL(req.url);
      resolveDoH(target.hostname).then(ip => {
        const up = http.request({
          host: ip,
          port: Number(target.port || 80),
          path: target.pathname + target.search,
          method: req.method,
          headers: { ...req.headers, host: target.host }
        }, (upRes) => {
          res.writeHead(upRes.statusCode || 502, upRes.headers);
          upRes.pipe(res);
        });
        up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
        req.pipe(up);
      }).catch(() => { res.writeHead(502); res.end(); });
    } catch {
      res.writeHead(400);
      res.end();
    }
  });

  proxyServer.on('connect', async (req, clientSocket, head) => {
    const [rawHost, rawPort] = String(req.url || '').split(':');
    const host = rawHost || '';
    const port = Number(rawPort || 443);
    if (!host) { clientSocket.destroy(); return; }

    let upstream = null;
    try {
      const ip = await resolveDoH(host);
      upstream = net.connect({ host: ip, port });
      upstream.setNoDelay(true);
      clientSocket.setNoDelay(true);

      const cleanup = () => {
        try { if (upstream && !upstream.destroyed) upstream.destroy(); } catch {}
        try { if (!clientSocket.destroyed) clientSocket.destroy(); } catch {}
      };
      upstream.on('error', cleanup);
      clientSocket.on('error', cleanup);
      upstream.on('close', cleanup);
      clientSocket.on('close', cleanup);

      upstream.once('connect', () => {
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        const strategy = getActiveStrategy(host);
        let firstSent = false;

        const handleFirstOrPipe = (chunk) => {
          if (!firstSent) {
            firstSent = true;
            writeWithStrategy(upstream, chunk, host, strategy, () => {
              if (!clientSocket.destroyed && !upstream.destroyed) {
                clientSocket.pipe(upstream);
              }
            });
          } else if (!upstream.destroyed) {
            upstream.write(chunk);
          }
        };

        upstream.pipe(clientSocket);

        if (head && head.length) {
          handleFirstOrPipe(head);
        } else {
          clientSocket.once('data', handleFirstOrPipe);
        }
      });
    } catch {
      try { clientSocket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n'); } catch {}
      try { clientSocket.destroy(); } catch {}
      try { if (upstream) upstream.destroy(); } catch {}
    }
  });

  const readyPromise = new Promise((resolve) => {
    proxyServer.listen(0, '127.0.0.1', () => {
      const addr = proxyServer.address();
      listenPort = (addr && typeof addr === 'object') ? addr.port : 0;
      resolve(listenPort);
    });
  });

  function getStrategies() {
    const out = {};
    for (const [k, v] of learnedStrategy.entries()) out[k] = v;
    return out;
  }

  return {
    ready: readyPromise,
    getPort: () => listenPort,
    getProxyUrl: () => (listenPort ? `http://127.0.0.1:${listenPort}` : ''),
    getStrategies,
    resolveDoH,
    fetchViaLocalDpi,
    close: () => { try { proxyServer.close(); } catch {} }
  };
}

module.exports = { createLocalDpiProxy };
