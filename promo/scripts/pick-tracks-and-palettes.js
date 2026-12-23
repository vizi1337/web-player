'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const PROMO = 'c:\\Users\\vgshi\\Desktop\\player\\promo';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const raw = JSON.parse(fs.readFileSync(path.join(PROMO, 'assets', 'fetch-raw.json'), 'utf8'));

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

(async () => {
  // Re-download candidate covers directly (Deezer CDN is fast & direct)
  const candDir = path.join(PROMO, 'assets', 'cand-covers');
  fs.mkdirSync(candDir, { recursive: true });
  const candsOk = [];
  for (let i = 0; i < raw.candidates.length; i++) {
    const c = raw.candidates[i];
    const out = path.join(candDir, `cand-${i}.jpg`);
    if (!fs.existsSync(out)) {
      try {
        const r = await fetch(c.artwork, { signal: AbortSignal.timeout(10000) });
        if (r.ok) {
          const buf = Buffer.from(await r.arrayBuffer());
          if (buf.length > 1000) fs.writeFileSync(out, buf);
        }
      } catch {}
    }
    if (fs.existsSync(out)) candsOk.push({ ...c, localPath: out, candIdx: i });
  }

  // Local HTTP server serving both a same-origin HTML host page AND cover JPEGs with CORS headers!
  const srv = http.createServer((req, res) => {
    const clean = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '');
    if (!clean || clean === 'index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<!doctype html><html><body>OK</body></html>');
    }
    const full = path.join(PROMO, clean);
    if (!full.startsWith(PROMO) || !fs.existsSync(full)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Access-Control-Allow-Origin': '*' });
    fs.createReadStream(full).pipe(res);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;

  const cdpPort = 9251;
  const profile = path.join(PROMO, '.tmp-palette-cdp2');
  fs.mkdirSync(profile, { recursive: true });
  const edge = spawn(EDGE, [
    '--headless=new',
    '--disable-gpu-sandbox',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${profile}`,
    `${base}/index.html`
  ], { stdio: 'ignore' });

  let ws;
  try {
    let target = null;
    for (let i = 0; i < 40; i++) {
      await sleep(200);
      try {
        const list = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
        target = list.find(t => t.type === 'page' && t.url && t.url.startsWith(base));
        if (target) break;
      } catch {}
    }
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0;
    const pending = new Map();
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const { resolve, reject } = pending.get(m.id);
        pending.delete(m.id);
        m.error ? reject(new Error(m.error.message)) : resolve(m.result);
      }
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
    await send('Runtime.enable');
    await sleep(1200);

    const imgList = [
      ...raw.eight.map((t, i) => ({ kind: 'eight', idx: i, url: `${base}/${t.coverFile}` })),
      ...candsOk.map((c, i) => ({ kind: 'cand', idx: i, url: `${base}/assets/cand-covers/cand-${c.candIdx}.jpg` }))
    ];

    const evalRes = await send('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const list = ${JSON.stringify(imgList)};
        function rgbToHsv(r, g, b) {
          r /= 255; g /= 255; b /= 255;
          const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
          let h = 0;
          if (d !== 0) {
            if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
            else if (mx === g) h = ((b - r) / d + 2) / 6;
            else h = ((r - g) / d + 4) / 6;
          }
          return { h: h * 360, s: mx === 0 ? 0 : d / mx, v: mx };
        }
        function extract(url) {
          return new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
              const c = document.createElement('canvas');
              c.width = 48; c.height = 48;
              const ctx = c.getContext('2d');
              ctx.drawImage(img, 0, 0, 48, 48);
              const d = ctx.getImageData(0, 0, 48, 48).data;
              const buckets = new Map();
              let rSum = 0, gSum = 0, bSum = 0, cnt = 0;
              for (let i = 0; i < d.length; i += 4) {
                const r = d[i], g = d[i+1], b = d[i+2];
                rSum += r; gSum += g; bSum += b; cnt++;
                const qKey = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
                const hsv = rgbToHsv(r, g, b);
                const weight = (0.25 + hsv.s * 3.0) * (0.2 + hsv.v * 0.9);
                const cur = buckets.get(qKey) || { r: 0, g: 0, b: 0, w: 0, n: 0 };
                cur.r += r; cur.g += g; cur.b += b; cur.w += weight; cur.n++;
                buckets.set(qKey, cur);
              }
              const sorted = [...buckets.values()].sort((a, b) => b.w - a.w);
              const picked = [];
              for (const b of sorted) {
                const rgb = [Math.round(b.r / b.n), Math.round(b.g / b.n), Math.round(b.b / b.n)];
                if (picked.every(p => Math.hypot(p[0]-rgb[0], p[1]-rgb[1], p[2]-rgb[2]) > 50)) {
                  picked.push(rgb);
                }
                if (picked.length >= 3) break;
              }
              const avg = [Math.round(rSum/cnt), Math.round(gSum/cnt), Math.round(bSum/cnt)];
              while (picked.length < 3) {
                const baseCol = picked[0] || avg;
                picked.push(baseCol.map(v => Math.min(255, Math.round(v * (picked.length === 1 ? 1.25 : 0.45)))));
              }
              const byLum = [...picked].sort((a, b) => (a[0]*0.299+a[1]*0.587+a[2]*0.114) - (b[0]*0.299+b[1]*0.587+b[2]*0.114));
              const c1 = byLum[0].map(v => Math.max(8, Math.round(v * 0.45)));
              const c2 = byLum[1];
              const c3 = byLum[2];
              const h2 = rgbToHsv(c2[0], c2[1], c2[2]);
              const h3 = rgbToHsv(c3[0], c3[1], c3[2]);
              const vivid = h3.s >= h2.s ? h3 : h2;
              resolve({ ok: true, palette: [c1, c2, c3], domHue: Math.round(vivid.h), domSat: Number(vivid.s.toFixed(2)), domVal: Number(vivid.v.toFixed(2)) });
            };
            img.onerror = () => resolve({ ok: false, palette: [[20,20,30],[90,110,160],[210,140,180]], domHue: 220, domSat: 0.3, domVal: 0.5 });
            img.src = url;
          });
        }
        const out = [];
        for (const item of list) out.push({ ...item, ...(await extract(item.url)) });
        return out;
      })()`
    });

    const analyzed = evalRes.result.value;
    const eightRes = analyzed.filter(x => x.kind === 'eight');
    const candRes = analyzed.filter(x => x.kind === 'cand');

    console.log('=== 8 USER TRACKS REAL PALETTES ===');
    const eightTracks = raw.eight.map((t, i) => {
      const a = eightRes[i];
      console.log(`  [${i+1}] ${t.artist} — ${t.title} | ok=${a.ok} hue=${a.domHue} sat=${a.domSat} val=${a.domVal} pal=${JSON.stringify(a.palette)}`);
      return { ...t, ...a };
    });

    const remaining = candRes.map((a, i) => ({ ...candsOk[i], ...a }));
    console.log('\n=== CANDIDATES WITH REAL COLOR ===');
    remaining.forEach((c, i) => {
      console.log(`  cand[${i}] ${c.artist} — ${c.title} | hue=${c.domHue} sat=${c.domSat} val=${c.domVal} pal=${JSON.stringify(c.palette)}`);
    });

    const hueDist = (h1, h2) => {
      const d = Math.abs(h1 - h2) % 360;
      return d > 180 ? 360 - d : d;
    };

    // Pick 4 genuinely vivid contrasting tracks targeting icy blue (~210), neon lime/yellow (~65), deep emerald/teal (~155), fiery red (~5)
    const chosenCands = [];
    const targetHues = [210, 65, 155, 5];
    for (const targetH of targetHues) {
      let best = null;
      let bestScore = -999;
      for (const c of remaining) {
        if (!c.ok || chosenCands.includes(c)) continue;
        const nearTarget = 1 - hueDist(c.domHue, targetH) / 180;
        const minChosenDist = chosenCands.length ? Math.min(...chosenCands.map(x => hueDist(x.domHue, c.domHue))) / 180 : 1;
        const score = c.domSat * 2.8 + nearTarget * 1.9 + minChosenDist * 1.4 + (c.domVal > 0.35 ? 0.5 : -0.3);
        if (score > bestScore) { bestScore = score; best = c; }
      }
      if (best) chosenCands.push(best);
    }

    console.log('\n=== 4 PICKED CONTRASTING TRACKS ===');
    const extraFour = chosenCands.map((c, idx) => {
      const num = 9 + idx;
      const file = `track-${String(num).padStart(2, '0')}.jpg`;
      fs.copyFileSync(c.localPath, path.join(PROMO, 'assets', 'covers', file));
      console.log(`  [${num}] ${c.artist} — ${c.title} | hue=${c.domHue} sat=${c.domSat} pal=${JSON.stringify(c.palette)}`);
      return {
        index: num,
        artist: c.artist,
        title: c.title,
        duration: c.duration || 180,
        artwork: c.artwork,
        coverFile: `assets/covers/${file}`,
        source: c.source || 'spotify',
        palette: c.palette,
        domHue: c.domHue,
        domSat: c.domSat,
        domVal: c.domVal
      };
    });

    fs.rmSync(candDir, { recursive: true, force: true });

    // Match all 12 WebGL2 shaders thoughtfully to the 12 tracks
    const SHADERS = [
      { id: 'grainient',     label: 'Grainient' },
      { id: 'aurora',        label: 'Aurora' },
      { id: 'dither',        label: 'Dither' },
      { id: 'heatwave',      label: 'Heatwave' },
      { id: 'microslats',    label: 'Micro Slats' },
      { id: 'shapewaves',    label: 'Shape Waves' },
      { id: 'iridescence',   label: 'Iridescence' },
      { id: 'ascii',         label: 'Gradient ASCII' },
      { id: 'crt',           label: 'CRT Warp' },
      { id: 'pixel-blast',   label: 'Pixel Blast' },
      { id: 'letter-glitch', label: 'Letter Glitch' },
      { id: 'side-rays',     label: 'Side Rays' }
    ];

    const allTwelve = [...eightTracks, ...extraFour].map((t, i) => ({
      index: i + 1,
      artist: t.artist,
      title: t.title,
      duration: t.duration || 180,
      coverFile: t.coverFile,
      source: t.source || 'spotify',
      palette: t.palette,
      domHue: t.domHue,
      domSat: t.domSat,
      shader: SHADERS[i].id,
      shaderLabel: SHADERS[i].label
    }));

    fs.writeFileSync(path.join(PROMO, 'assets', 'tracks.json'), JSON.stringify({
      bgTrack: raw.bgTrack,
      bgAudioRaw: raw.bgAudioPath,
      bgAudioLoop: 'assets/audio/bg-loop-64s.m4a',
      tracks: allTwelve
    }, null, 2), 'utf8');
    console.log('\nWrote REAL palette promo/assets/tracks.json!');
  } finally {
    try { ws && ws.close(); } catch {}
    try { edge.kill(); } catch {}
    srv.close();
    await sleep(300);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  }
})();
