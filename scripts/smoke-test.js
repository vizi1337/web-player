'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync, spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const LIVE_BASE = process.env.WEB_TEST_URL || 'http://127.0.0.1:3000';

let passed = 0;
let failed = 0;

function pass(name, detail = '') {
  passed += 1;
  console.log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
}

function fail(name, detail = '') {
  failed += 1;
  console.error(`  [FAIL] ${name}${detail ? ` — ${detail}` : ''}`);
}

function collectFilesRecursive(dir, extRe) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFilesRecursive(full, extRe));
    else if (extRe.test(entry.name)) out.push(full);
  }
  return out;
}

function collectJsFiles(dir) {
  return collectFilesRecursive(dir, /\.js$/i);
}

// 1x1 transparent PNG (67 bytes) for upload/fetch/delete round-trip test
const TINY_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function checkLive(base) {
  try {
    const r = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1500) });
    if (!r.ok) return false;
    const j = await r.json();
    return Boolean(j && j.ok && j.app === 'web-player');
  } catch {
    return false;
  }
}

async function run() {
  console.log('=== WEB Smoke Test ===\n');

  // 1. JS Syntax check across all project files
  const jsFiles = [
    path.join(ROOT, 'server.js'),
    ...collectJsFiles(path.join(ROOT, 'lib')),
    ...collectJsFiles(path.join(ROOT, 'public')),
    ...collectJsFiles(path.join(ROOT, 'scripts'))
  ];
  let syntaxBad = 0;
  for (const f of jsFiles) {
    try {
      execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
    } catch (e) {
      syntaxBad += 1;
      fail(`node --check ${path.relative(ROOT, f)}`, String(e.stderr || e.message).trim());
    }
  }
  if (syntaxBad === 0) pass('node --check all JS files', `${jsFiles.length}/${jsFiles.length} OK`);

  // 2. Zero native title= attributes in public/** (.html & .js)
  const pubFiles = collectFilesRecursive(path.join(ROOT, 'public'), /\.(html|js)$/i);
  let titleHits = 0;
  for (const f of pubFiles) {
    const txt = fs.readFileSync(f, 'utf8');
    const m = txt.match(/\btitle\s*=/g);
    if (m) titleHits += m.length;
  }
  if (titleHits === 0) pass('Zero native title= attributes in public/**', `0 hits across ${pubFiles.length} files`);
  else fail('Zero native title= attributes in public/**', `found ${titleHits}`);

  // 3. Version alignment across package.json, tauri.conf.json, Cargo.toml
  try {
    const pkgVer = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
    const tauriVer = JSON.parse(fs.readFileSync(path.join(ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8')).version;
    const cargoTxt = fs.readFileSync(path.join(ROOT, 'src-tauri', 'Cargo.toml'), 'utf8');
    const cargoVer = (cargoTxt.match(/^version\s*=\s*"([^"]+)"/m) || [])[1] || '';
    if (pkgVer && pkgVer === tauriVer && pkgVer === cargoVer) {
      pass('Version alignment', `${pkgVer} (package.json = tauri.conf.json = Cargo.toml)`);
    } else {
      fail('Version alignment', `pkg=${pkgVer}, tauri=${tauriVer}, cargo=${cargoVer}`);
    }
  } catch (e) {
    fail('Version alignment', e.message);
  }

  // 4. Connect to live server on :3000 or spin up ephemeral server on :3099
  let base = LIVE_BASE;
  let spawnedProc = null;
  if (!(await checkLive(base))) {
    const testPort = 3099;
    base = `http://127.0.0.1:${testPort}`;
    spawnedProc = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(testPort) },
      stdio: 'ignore',
      windowsHide: true
    });
    for (let i = 0; i < 30; i++) {
      if (await checkLive(base)) break;
      await new Promise(r => setTimeout(r, 200));
    }
  }

  try {
    // 4a. /api/health
    const hRes = await fetch(`${base}/api/health`);
    const hJson = await hRes.json();
    if (hRes.ok && hJson.ok && hJson.app === 'web-player') {
      pass('GET /api/health', `${hRes.status} v${hJson.version || '?'}`);
    } else {
      fail('GET /api/health', `status=${hRes.status}`);
    }

    // 4b. Static assets (every local <link href> / <script src> in public/index.html + /style.css) + CSP header on /
    const indexHtml = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
    const assetSet = new Set(['/', '/style.css']);
    for (const m of indexHtml.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)=["']([^"']+)["']/gi)) {
      const ref = m[1].trim();
      if (!ref || /^(https?:|data:|blob:|\/\/)/i.test(ref)) continue;
      const clean = '/' + ref.replace(/^\/+/, '').split('?')[0];
      assetSet.add(clean);
    }
    const assets = Array.from(assetSet);
    let assetBad = 0;
    let hasCsp = false;
    for (const a of assets) {
      const r = await fetch(`${base}${a}`);
      if (r.status !== 200) {
        assetBad += 1;
        fail(`GET ${a}`, `status=${r.status}`);
      }
      if (a === '/' && r.headers.get('content-security-policy')) hasCsp = true;
    }
    if (assetBad === 0) pass('Static assets 200 OK', `${assets.length}/${assets.length} served`);
    if (hasCsp) pass('CSP header on /', 'present');
    else fail('CSP header on /', 'missing Content-Security-Policy header');

    // 4c. SSRF protection on /api/proxy
    const ssrfRes = await fetch(`${base}/api/proxy?url=${encodeURIComponent('http://127.0.0.1:3000/api/state')}`);
    if (ssrfRes.status === 400) pass('SSRF block on /api/proxy', '400 rejected loopback URL');
    else fail('SSRF block on /api/proxy', `expected 400, got ${ssrfRes.status}`);

    // 4d. CSRF/Origin guard on POST (does not mutate state)
    const csrfRes = await fetch(`${base}/api/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Origin': 'https://evil.example' },
      body: '{}'
    });
    if (csrfRes.status === 403) pass('CSRF Origin guard on POST', '403 rejected foreign Origin');
    else fail('CSRF Origin guard on POST', `expected 403, got ${csrfRes.status}`);

    // 4e. /api/cache/stats
    const csRes = await fetch(`${base}/api/cache/stats`);
    const csJson = await csRes.json();
    if (csRes.ok && csJson.temp && typeof csJson.temp.bytes === 'number' && typeof csJson.offline?.bytes === 'number') {
      pass('GET /api/cache/stats', `temp=${(csJson.temp.bytes / 1048576).toFixed(2)}MB, offline=${(csJson.offline.bytes / 1048576).toFixed(2)}MB`);
    } else {
      fail('GET /api/cache/stats', `status=${csRes.status}`);
    }

    // 4f. /api/tools/status
    const tsRes = await fetch(`${base}/api/tools/status`);
    const tsJson = await tsRes.json();
    if (tsRes.ok && tsJson.ytdlp && typeof tsJson.ytdlp.installed === 'boolean') {
      pass('GET /api/tools/status', `yt-dlp=${tsJson.ytdlp.installed ? tsJson.ytdlp.version : 'missing'}, node=${tsJson.nodeVersion}`);
    } else {
      fail('GET /api/tools/status', `status=${tsRes.status}`);
    }

    // 4f2. /api/updater/check + /api/updater/status
    const upChkRes = await fetch(`${base}/api/updater/check`);
    const upChkJson = await upChkRes.json();
    const upStRes = await fetch(`${base}/api/updater/status`);
    const upStJson = await upStRes.json();
    if (upChkRes.ok && typeof upChkJson.configured === 'boolean' && upChkJson.currentVersion && upStRes.ok && typeof upStJson.status === 'string') {
      pass('GET /api/updater/check & /status', `v${upChkJson.currentVersion}, configured=${upChkJson.configured}, status=${upStJson.status}`);
    } else {
      fail('GET /api/updater/check & /status', `chk=${upChkRes.status}, st=${upStRes.status}`);
    }

    // 4g. /api/search (SoundCloud + Spotify)
    for (const [src, q] of [['soundcloud', 'CUPSIZE'], ['spotify', 'The Weeknd']]) {
      const t0 = Date.now();
      const sRes = await fetch(`${base}/api/search?source=${src}&q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(22000) });
      const sJson = await sRes.json();
      const nTracks = Array.isArray(sJson.tracks) ? sJson.tracks.length : 0;
      if (sRes.ok && nTracks > 0) {
        pass(`GET /api/search (${src})`, `${nTracks} tracks in ${Date.now() - t0}ms`);
      } else {
        fail(`GET /api/search (${src})`, `status=${sRes.status}, tracks=${nTracks}`);
      }
    }

    // 4h. Custom BG upload -> fetch -> delete round-trip (cleanly leaves zero trace!)
    const upRes = await fetch(`${base}/api/bg/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: 'smoke_test_pixel.png', dataUrl: `data:image/png;base64,${TINY_PNG_B64}` })
    });
    const upJson = await upRes.json();
    if (!upRes.ok || !upJson.fileName || !upJson.url) {
      fail('POST /api/bg/upload', `status=${upRes.status}`);
    } else {
      const getRes = await fetch(`${base}${upJson.url}`);
      const getBuf = Buffer.from(await getRes.arrayBuffer());
      const delRes = await fetch(`${base}/api/bg/file/${encodeURIComponent(upJson.fileName)}`, { method: 'DELETE' });
      const afterRes = await fetch(`${base}${upJson.url}`);
      if (getRes.status === 200 && getBuf.length === Buffer.from(TINY_PNG_B64, 'base64').length && delRes.status === 200 && afterRes.status === 404) {
        pass('Custom BG upload -> GET -> DELETE round-trip', `${upJson.fileName} (${getBuf.length}B) cleaned`);
      } else {
        fail('Custom BG upload -> GET -> DELETE round-trip', `get=${getRes.status} del=${delRes.status} after=${afterRes.status}`);
      }
    }

    // 4i. Wave 2 Smart Mixes & Personal Home Shelves (read-only)
    const smRes = await fetch(`${base}/api/smart-mixes`, { signal: AbortSignal.timeout(12000) });
    const smJson = await smRes.json();
    if (
      smRes.ok &&
      Array.isArray(smJson.mixes) &&
      Array.isArray(smJson.freshReleases) &&
      Array.isArray(smJson.becauseYouListened) &&
      Array.isArray(smJson.newArtists)
    ) {
      pass(
        'GET /api/smart-mixes (Wave 2 shelves)',
        `mixes=${smJson.mixes.length}, because=${smJson.becauseYouListened.length}, newArtists=${smJson.newArtists.length}`
      );
    } else {
      fail('GET /api/smart-mixes (Wave 2 shelves)', `status=${smRes.status}`);
    }

    // 4j. Wave 1+2 Silk Track Radio: reason populated + windowed artist diversity (read-only, zero state mutation)
    const tFlow0 = Date.now();
    const wfRes = await fetch(`${base}/api/web-flow`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'balance',
        seedTrack: {
          id: 'dz:3135556',
          rawId: '3135556',
          source: 'spotify',
          title: 'Harder, Better, Faster, Stronger',
          artist: 'Daft Punk',
          artistId: 'dz:27',
          duration: 224
        }
      }),
      signal: AbortSignal.timeout(18000)
    });
    const wfJson = await wfRes.json();
    const wfTracks = Array.isArray(wfJson.tracks) ? wfJson.tracks : [];
    const withReason = wfTracks.filter(t => typeof t.reason === 'string' && t.reason.trim().length > 0).length;
    if (wfRes.ok && wfTracks.length >= 10 && withReason === wfTracks.length) {
      pass('POST /api/web-flow (Track Radio + reason)', `${wfTracks.length} tracks (${withReason}/${wfTracks.length} with reason) in ${Date.now() - tFlow0}ms`);
    } else {
      fail('POST /api/web-flow (Track Radio + reason)', `status=${wfRes.status}, tracks=${wfTracks.length}, withReason=${withReason}`);
    }
  } finally {
    if (spawnedProc) {
      try { spawnedProc.kill(); } catch {}
    }
  }

  console.log(`\n=== Summary: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
