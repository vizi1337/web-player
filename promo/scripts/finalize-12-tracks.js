'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const PROMO = 'c:\\Users\\vgshi\\Desktop\\player\\promo';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const raw = JSON.parse(fs.readFileSync(path.join(PROMO, 'assets', 'fetch-raw.json'), 'utf8'));
const cur = JSON.parse(fs.readFileSync(path.join(PROMO, 'assets', 'tracks.json'), 'utf8'));
const greenCands = JSON.parse(fs.readFileSync(path.join(PROMO, 'assets', 'green-cands.json'), 'utf8'));

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

(async () => {
  // Download first 20 unique green candidates
  const tmpDir = path.join(PROMO, 'assets', 'tmp-green');
  fs.mkdirSync(tmpDir, { recursive: true });
  const dl = [];
  const seen = new Set();
  for (const c of greenCands) {
    if (dl.length >= 22) break;
    const k = c.artwork;
    if (seen.has(k)) continue;
    seen.add(k);
    const f = path.join(tmpDir, `g-${dl.length}.jpg`);
    try {
      const r = await fetch(c.artwork, { signal: AbortSignal.timeout(8000) });
      if (r.ok) {
        const b = Buffer.from(await r.arrayBuffer());
        if (b.length > 1000) { fs.writeFileSync(f, b); dl.push({ ...c, file: `assets/tmp-green/g-${dl.length}.jpg`, full: f }); }
      }
    } catch {}
  }

  // Also grab Sqwore, Heronwater, Три дня дождя from raw.candidates so we have exact covers for 9, 10, 11
  const findCand = (substr) => raw.candidates.find(c => `${c.artist} ${c.title}`.toLowerCase().includes(substr.toLowerCase()));
  const extraBase = [
    findCand('sqwore'),
    findCand('heronwater'),
    findCand('три дня дождя')
  ].filter(Boolean);
  for (let i = 0; i < extraBase.length; i++) {
    const out = path.join(PROMO, 'assets', 'covers', `track-${String(9 + i).padStart(2, '0')}.jpg`);
    const r = await fetch(extraBase[i].artwork, { signal: AbortSignal.timeout(10000) });
    if (r.ok) fs.writeFileSync(out, Buffer.from(await r.arrayBuffer()));
  }

  // Analyze green candidates in headless Edge
  const srv = http.createServer((req, res) => {
    const clean = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '');
    if (!clean || clean === 'index.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!doctype html><html><body>OK</body></html>'); }
    const full = path.join(PROMO, clean);
    if (!full.startsWith(PROMO) || !fs.existsSync(full)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Access-Control-Allow-Origin': '*' });
    fs.createReadStream(full).pipe(res);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const cdpPort = 9253;
  const profile = path.join(PROMO, '.tmp-green-cdp');
  fs.mkdirSync(profile, { recursive: true });
  const edge = spawn(EDGE, ['--headless=new', '--disable-gpu-sandbox', `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`, `${base}/index.html`], { stdio: 'ignore' });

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
    await sleep(1000);

    const urls = dl.map((d, i) => ({ idx: i, url: `${base}/${d.file}` }));
    const res = await send('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const list = ${JSON.stringify(urls)};
        function rgbToHsv(r,g,b){r/=255;g/=255;b/=255;const mx=Math.max(r,g,b),mn=Math.min(r,g,b),d=mx-mn;let h=0;if(d){if(mx===r)h=((g-b)/d+(g<b?6:0))/6;else if(mx===g)h=((b-r)/d+2)/6;else h=((r-g)/d+4)/6;}return{h:h*360,s:mx?d/mx:0,v:mx};}
        function extract(url){return new Promise(resolve=>{const img=new Image();img.onload=()=>{const c=document.createElement('canvas');c.width=48;c.height=48;const ctx=c.getContext('2d');ctx.drawImage(img,0,0,48,48);const d=ctx.getImageData(0,0,48,48).data;const buckets=new Map();for(let i=0;i<d.length;i+=4){const r=d[i],g=d[i+1],b=d[i+2];const q=((r>>4)<<8)|((g>>4)<<4)|(b>>4);const hsv=rgbToHsv(r,g,b);const w=(0.25+hsv.s*3)*(0.2+hsv.v*0.9);const cur=buckets.get(q)||{r:0,g:0,b:0,w:0,n:0};cur.r+=r;cur.g+=g;cur.b+=b;cur.w+=w;cur.n++;buckets.set(q,cur);}const sorted=[...buckets.values()].sort((a,b)=>b.w-a.w);const p=[];for(const b of sorted){const rgb=[Math.round(b.r/b.n),Math.round(b.g/b.n),Math.round(b.b/b.n)];if(p.every(x=>Math.hypot(x[0]-rgb[0],x[1]-rgb[1],x[2]-rgb[2])>50))p.push(rgb);if(p.length>=3)break;}while(p.length<3)p.push(p[0]||[30,120,70]);const byL=[...p].sort((a,b)=>(a[0]*0.3+a[1]*0.6+a[2]*0.1)-(b[0]*0.3+b[1]*0.6+b[2]*0.1));const c1=byL[0].map(v=>Math.max(8,Math.round(v*0.45))),c2=byL[1],c3=byL[2];const h2=rgbToHsv(...c2),h3=rgbToHsv(...c3);const viv=h3.s>=h2.s?h3:h2;resolve({palette:[c1,c2,c3],domHue:Math.round(viv.h),domSat:Number(viv.s.toFixed(2)),domVal:Number(viv.v.toFixed(2))});};img.onerror=()=>resolve({palette:[[10,40,25],[30,180,110],[140,240,160]],domHue:150,domSat:0.1,domVal:0.2});img.src=url;});}
        const out=[];for(const it of list)out.push({...it,...(await extract(it.url))});return out;
      })()`
    });

    const scored = res.result.value.map((a, i) => {
      const c = dl[i];
      const d130 = Math.min(Math.abs(a.domHue - 125), 360 - Math.abs(a.domHue - 125));
      const score = a.domSat * 2.5 + (1 - d130 / 180) * 2.2 + (a.domVal > 0.35 ? 0.5 : 0);
      return { ...c, ...a, score };
    }).sort((a, b) => b.score - a.score);

    const bestGreen = scored[0];
    console.log('BEST GREEN/EMERALD #12:', bestGreen.artist, '—', bestGreen.title, `hue=${bestGreen.domHue} sat=${bestGreen.domSat} pal=${JSON.stringify(bestGreen.palette)}`);
    fs.copyFileSync(bestGreen.full, path.join(PROMO, 'assets', 'covers', 'track-12.jpg'));

    // Build final curated 12 tracks -> 12 shaders
    const eight = cur.tracks.slice(0, 8);
    const t9 = { index: 9, artist: extraBase[0].artist, title: extraBase[0].title, duration: extraBase[0].duration || 160, coverFile: 'assets/covers/track-09.jpg', source: 'spotify', palette: [[9,46,75],[41,152,197],[59,197,216]], domHue: 197, domSat: 0.79 };
    const t10 = { index: 10, artist: extraBase[1].artist, title: extraBase[1].title, duration: extraBase[1].duration || 160, coverFile: 'assets/covers/track-10.jpg', source: 'spotify', palette: [[8,8,8],[249,52,27],[215,153,105]], domHue: 7, domSat: 0.89 };
    const t11 = { index: 11, artist: extraBase[2].artist, title: extraBase[2].title, duration: extraBase[2].duration || 180, coverFile: 'assets/covers/track-11.jpg', source: 'spotify', palette: [[8,8,8],[90,13,14],[139,27,23]], domHue: 359, domSat: 0.86 };
    const t12 = { index: 12, artist: bestGreen.artist, title: bestGreen.title, duration: bestGreen.duration || 170, coverFile: 'assets/covers/track-12.jpg', source: 'spotify', palette: bestGreen.palette, domHue: bestGreen.domHue, domSat: bestGreen.domSat };

    // Thoughtful shader pairing so every single shader shines on its cover palette!
    const ordered = [
      { ...eight[0], shader: 'grainient',     shaderLabel: 'Grainient' },       // dontneedaglory — Компромат (lilac/violet)
      { ...eight[4], shader: 'aurora',        shaderLabel: 'Aurora' },          // ONDA ANDAR — suomi mania (electric cyan)
      { ...eight[5], shader: 'heatwave',      shaderLabel: 'Heatwave' },        // AQUAKEY — No Trust (peach/gold)
      { ...eight[1], shader: 'dither',        shaderLabel: 'Dither' },          // Автоспорт — Пятый день недели (sage/charcoal)
      { ...eight[2], shader: 'iridescence',   shaderLabel: 'Iridescence' },     // Poshlaya Molly — Ханнамонтана (crimson/mint)
      { ...eight[3], shader: 'microslats',    shaderLabel: 'Micro Slats' },     // ONDA ANDAR — cachalot (terracotta/obsidian)
      { ...t9,       shader: 'shapewaves',    shaderLabel: 'Shape Waves' },     // Sqwore — Звезда упала (ice cyan)
      { ...t10,      shader: 'pixel-blast',   shaderLabel: 'Pixel Blast' },     // Heronwater — Зависим (fiery orange-red)
      { ...eight[6], shader: 'side-rays',     shaderLabel: 'Side Rays' },       // benjamingotbenz — ¥$£ Luv (deep cobalt)
      { ...t12,      shader: 'ascii',         shaderLabel: 'Gradient ASCII' },  // Vivid green/lime RU alt track!
      { ...eight[7], shader: 'crt',           shaderLabel: 'CRT Warp' },        // benjamingotbenz, AQUAKEY — 2007 summer (warm sepia)
      { ...t11,      shader: 'letter-glitch', shaderLabel: 'Letter Glitch' }    // Три дня дождя — Я и одиночество (deep crimson)
    ].map((t, i) => ({ ...t, order: i + 1 }));

    fs.writeFileSync(path.join(PROMO, 'assets', 'tracks.json'), JSON.stringify({
      bgTrack: cur.bgTrack,
      bgAudioLoop: 'assets/audio/bg-loop-64s.m4a',
      tracks: ordered
    }, null, 2), 'utf8');

    console.log('\n=== FINAL 12 TRACKS -> 12 WEBGL2 SHADERS ===');
    ordered.forEach(t => console.log(`  ${String(t.order).padStart(2,'0')}. [${t.shaderLabel}] ${t.artist} — ${t.title} | ${t.coverFile} | pal=${JSON.stringify(t.palette)}`));

    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(path.join(PROMO, 'assets', 'green-cands.json'), { force: true });
    fs.rmSync(path.join(PROMO, 'assets', 'fetch-raw.json'), { force: true });
  } finally {
    try { ws && ws.close(); } catch {}
    try { edge.kill(); } catch {}
    srv.close();
    await sleep(300);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  }
})();
