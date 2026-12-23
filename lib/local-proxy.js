// Built-in Userland Local Proxy (DoH + TLS ClientHello Fragmentation)
// Zero external mirrors, zero admin privileges, zero kernel drivers.
// Works natively with Node netFetch AND bin/yt-dlp.exe (--proxy http://127.0.0.1:<port>).

const http = require('http');
const https = require('https');
const net = require('net');
const tls = require('tls');
const dns = require('dns');
const zlib = require('zlib');
const { Readable } = require('stream');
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
  'dzcdn.net'
];

// Fast DoH endpoints (tried in order; pure HTTPS JSON)
const DOH_ENDPOINTS = [
  (host) => `https://1.1.1.1/dns-query?name=${encodeURIComponent(host)}&type=A`,
  (host) => `https://dns.adguard-dns.com/resolve?name=${encodeURIComponent(host)}&type=A`,
  (host) => `https://dns.google/resolve?name=${encodeURIComponent(host)}&type=A`
];

function shouldSplitHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return DPI_SPLIT_HOSTS.some(s => h === s || h.endsWith('.' + s));
}

// Split a single TLS Handshake ClientHello record (0x16 0x03 0x0X len payload...) into
// TWO RFC-valid TLS Handshake records right across the SNI hostname (ByeDPI/Zapret tlsrec technique).
// Zero kernel drivers, zero admin privileges, accepted natively by Google/Cloudflare/CloudFront TLS stacks.
function splitTlsRecordAtSni(buf, hostname, threePart = false) {
  if (!buf || buf.length < 16 || buf[0] !== 0x16 || buf[1] !== 0x03) return [buf];
  const recLen = buf.readUInt16BE(3);
  if (5 + recLen > buf.length || recLen < 12) return [buf];

  // Locate SNI hostname bytes inside the ClientHello payload and split right through the middle
  let payloadSplitPos = 5;
  if (hostname) {
    const sniIdx = buf.indexOf(Buffer.from(hostname.toLowerCase(), 'ascii'), 5);
    if (sniIdx > 5 && sniIdx < 5 + recLen - 2) {
      payloadSplitPos = (sniIdx - 5) + Math.max(1, Math.floor(hostname.length / 2));
    }
  }
  if (payloadSplitPos <= 0 || payloadSplitPos >= recLen) payloadSplitPos = Math.min(5, recLen - 1);

  const verHi = buf[1];
  const verLo = buf[2];
  const payload = buf.subarray(5, 5 + recLen);
  const tail = buf.subarray(5 + recLen);

  // 3-record split [1, sniMid] for strict DPI targets (e.g. youtube.com / googlevideo.com),
  // 2-record split [sniMid] for SoundCloud / Deezer
  const cuts = (threePart && payloadSplitPos > 2)
    ? [0, 1, payloadSplitPos, recLen]
    : [0, payloadSplitPos, recLen];

  const recs = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const seg = payload.subarray(cuts[i], cuts[i + 1]);
    if (!seg.length) continue;
    const isLast = i === cuts.length - 2;
    const rec = Buffer.allocUnsafe(5 + seg.length + (isLast ? tail.length : 0));
    rec[0] = 0x16; rec[1] = verHi; rec[2] = verLo;
    rec.writeUInt16BE(seg.length, 3);
    seg.copy(rec, 5);
    if (isLast && tail.length) tail.copy(rec, 5 + seg.length);
    recs.push(rec);
  }
  return recs.length ? recs : [buf];
}

function isStrictGoogleHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return h.includes('youtube.com') || h.includes('googlevideo.com') || h.includes('youtu.be');
}

function createLocalDpiProxy() {
  const dnsCache = new Map(); // hostname -> { ip, expiresAt }

  async function resolveDoH(hostname) {
    if (!hostname || net.isIP(hostname)) return hostname;
    const key = hostname.toLowerCase();
    const cached = dnsCache.get(key);
    if (cached && Date.now() < cached.expiresAt) return cached.ip;

    // Race all DoH resolvers in parallel (fastest wins in ~150-400ms instead of sequential timeouts!)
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
      setTimeout(step, gapMs);
    };
    step();
  }

  // Write first TLS ClientHello as 2 or 3 RFC-valid TLS records split across SNI in separate TCP segments (TCP_NODELAY)
  function writeWithDpiSplit(upstream, chunk, hostname, enableSplit, cb) {
    const strict = isStrictGoogleHost(hostname);
    const parts = enableSplit ? splitTlsRecordAtSni(chunk, hostname, strict) : [chunk];
    if (parts.length > 1) {
      sendPartsSequentially((b, done) => upstream.write(b, done), upstream, parts, strict ? 12 : 2, cb);
    } else {
      upstream.write(chunk, cb);
    }
  }

  // Wrap a raw TCP socket so the first outgoing TLS ClientHello write is record-split across SNI
  function connectTlsWithSplit({ host, port, ip, enableSplit, timeoutMs }) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (fn, v) => { if (!settled) { settled = true; clearTimeout(timer); fn(v); } };
      const timer = setTimeout(() => {
        try { rawSocket.destroy(); } catch {}
        done(reject, new Error('Local DPI TLS timeout'));
      }, timeoutMs);

      const rawSocket = net.connect({ host: ip, port });
      rawSocket.setNoDelay(true);

      rawSocket.once('error', (err) => done(reject, err));
      rawSocket.once('connect', () => {
        if (enableSplit) {
          const origWrite = rawSocket.write.bind(rawSocket);
          let splitDone = false;
          const strict = isStrictGoogleHost(host);
          rawSocket.write = function (chunk, encoding, callback) {
            if (!splitDone && Buffer.isBuffer(chunk) && chunk.length > 16 && chunk[0] === 0x16 && chunk[1] === 0x03) {
              splitDone = true;
              const cb = typeof encoding === 'function' ? encoding : callback;
              const parts = splitTlsRecordAtSni(chunk, host, strict);
              if (parts.length > 1) {
                sendPartsSequentially(origWrite, rawSocket, parts, strict ? 12 : 2, cb);
                return true;
              }
            }
            return origWrite(chunk, encoding, callback);
          };
        }

        const tlsSock = tls.connect({
          socket: rawSocket,
          servername: host,
          ALPNProtocols: ['http/1.1'],
          rejectUnauthorized: true
        });
        tlsSock.setNoDelay(true);
        tlsSock.once('secureConnect', () => done(resolve, tlsSock));
        tlsSock.once('error', (err) => done(reject, err));
      });
    });
  }

  // Fetch-compatible HTTPS/HTTP request over DoH + TLS ClientHello fragmentation (supports redirects & streaming!)
  async function fetchViaLocalDpi(targetUrl, opts = {}, redirectDepth = 0) {
    if (redirectDepth > 5) throw new Error('Too many redirects');
    const u = new URL(targetUrl);
    const isHttps = u.protocol === 'https:';
    const port = Number(u.port || (isHttps ? 443 : 80));
    const timeoutMs = opts.timeoutMs || 8000;
    const ip = await resolveDoH(u.hostname);
    const enableSplit = isHttps && shouldSplitHost(u.hostname);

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

    const socket = isHttps
      ? await connectTlsWithSplit({ host: u.hostname, port, ip, enableSplit, timeoutMs })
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

    const response = await new Promise((resolve, reject) => {
      let settled = false;
      const done = (fn, v) => { if (!settled) { settled = true; clearTimeout(timer); fn(v); } };
      const timer = setTimeout(() => {
        try { socket.destroy(); } catch {}
        done(reject, new Error('Local DPI HTTP timeout'));
      }, timeoutMs);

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

    if (response._redirect) {
      return fetchViaLocalDpi(response._redirect, opts, redirectDepth + 1);
    }
    return response;
  }

  // --- Local Loopback HTTP CONNECT Proxy Server (127.0.0.1:0) for yt-dlp & local tools ---
  let listenPort = 0;

  const proxyServer = http.createServer((req, res) => {
    // Plain HTTP proxy request fallback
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
        const split = shouldSplitHost(host);
        let firstSent = false;

        const handleFirstOrPipe = (chunk) => {
          if (!firstSent) {
            firstSent = true;
            writeWithDpiSplit(upstream, chunk, host, split, () => {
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

  return {
    ready: readyPromise,
    getPort: () => listenPort,
    getProxyUrl: () => (listenPort ? `http://127.0.0.1:${listenPort}` : ''),
    resolveDoH,
    fetchViaLocalDpi,
    close: () => { try { proxyServer.close(); } catch {} }
  };
}

module.exports = { createLocalDpiProxy };
