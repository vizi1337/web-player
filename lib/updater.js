'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

function parseSemver(v) {
  const clean = String(v || '').trim().replace(/^v/i, '').split('-')[0];
  const parts = clean.split('.').map(n => parseInt(n, 10));
  if (parts.length < 2 || parts.some(n => !Number.isFinite(n) || n < 0)) return null;
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

function sanitizeRepoSlug(raw) {
  const s = String(raw || '').trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(s)) return '';
  return s;
}

function createUpdater({ rootDir, net, readUserState }) {
  const pkgPath = path.join(rootDir, 'package.json');
  let lastCheck = null;
  let checkedAt = 0;
  let installPromise = null;

  const state = {
    status: 'idle', // idle | checking | available | up_to_date | downloading | launching | error
    progressPct: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    error: ''
  };

  function readPackageMeta() {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      return {
        version: String(pkg.version || '0.3.0').trim(),
        repo: sanitizeRepoSlug(pkg.webUpdater?.repo || '')
      };
    } catch {
      return { version: '0.3.0', repo: '' };
    }
  }

  function getCurrentVersion() {
    return readPackageMeta().version;
  }

  function getConfiguredRepo() {
    const envRepo = sanitizeRepoSlug(process.env.WEB_UPDATE_REPO || '');
    if (envRepo) return envRepo;
    try {
      const st = typeof readUserState === 'function' ? readUserState() : null;
      const userRepo = sanitizeRepoSlug(st?.settings?.updateRepo || '');
      if (userRepo) return userRepo;
    } catch {}
    return readPackageMeta().repo;
  }

  async function fetchGithub(url, opts = {}) {
    const headers = {
      'User-Agent': `WEB-Music-Player/${getCurrentVersion()}`,
      ...(opts.headers || {})
    };
    const timeoutMs = opts.timeoutMs || 15000;
    try {
      if (net && typeof net.netFetch === 'function') {
        return await net.netFetch(url, { headers, timeoutMs });
      }
    } catch {}
    return await fetch(url, {
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs)
    });
  }

  function pickReleaseAsset(assets = []) {
    if (!Array.isArray(assets) || !assets.length) return null;
    const valid = assets.filter(a => a && a.name && a.browser_download_url);
    const setupExe = valid.find(a => /^web[-_.]?setup.*\.exe$/i.test(a.name));
    if (setupExe) return { asset: setupExe, isInstaller: true };
    const anyExe = valid.find(a => /\.exe$/i.test(a.name));
    if (anyExe) return { asset: anyExe, isInstaller: true };
    const portableZip = valid.find(a => /portable.*\.zip$/i.test(a.name)) || valid.find(a => /\.zip$/i.test(a.name));
    if (portableZip) return { asset: portableZip, isInstaller: false };
    return null;
  }

  async function checkForUpdate(force = false) {
    const now = Date.now();
    const currentVersion = getCurrentVersion();
    const repo = getConfiguredRepo();

    if (!repo) {
      lastCheck = {
        configured: false,
        repo: '',
        currentVersion,
        latestVersion: currentVersion,
        hasUpdate: false,
        isInstaller: false,
        assetName: '',
        assetSize: 0,
        downloadUrl: '',
        releaseUrl: '',
        releaseNotes: '',
        publishedAt: '',
        checkedAt: now
      };
      checkedAt = now;
      state.status = 'idle';
      state.error = '';
      return lastCheck;
    }

    if (!force && lastCheck && lastCheck.repo === repo && now - checkedAt < 60 * 60 * 1000) {
      return lastCheck;
    }

    if (!installPromise) {
      state.status = 'checking';
      state.error = '';
    }

    try {
      const apiUrl = `https://api.github.com/repos/${repo}/releases/latest`;
      const res = await fetchGithub(apiUrl, {
        headers: { 'Accept': 'application/vnd.github+json' },
        timeoutMs: 12000
      });

      if (res.status === 404) {
        lastCheck = {
          configured: true,
          repo,
          currentVersion,
          latestVersion: currentVersion,
          hasUpdate: false,
          isInstaller: false,
          assetName: '',
          assetSize: 0,
          downloadUrl: '',
          releaseUrl: `https://github.com/${repo}/releases`,
          releaseNotes: '',
          publishedAt: '',
          checkedAt: Date.now()
        };
        checkedAt = Date.now();
        if (!installPromise) state.status = 'up_to_date';
        return lastCheck;
      }

      if (!res.ok) {
        throw new Error(`GitHub API HTTP ${res.status}`);
      }

      const rel = await res.json();
      const tagName = String(rel.tag_name || rel.name || '').trim();
      const latestVersion = tagName.replace(/^v/i, '') || currentVersion;
      const picked = pickReleaseAsset(rel.assets);
      const hasUpdate = compareSemver(latestVersion, currentVersion) > 0;

      lastCheck = {
        configured: true,
        repo,
        currentVersion,
        latestVersion,
        hasUpdate,
        isInstaller: Boolean(picked?.isInstaller),
        assetName: picked?.asset?.name || '',
        assetSize: Number(picked?.asset?.size || 0),
        downloadUrl: picked?.asset?.browser_download_url || '',
        releaseUrl: String(rel.html_url || `https://github.com/${repo}/releases`),
        releaseNotes: String(rel.body || '').slice(0, 1800),
        publishedAt: String(rel.published_at || ''),
        checkedAt: Date.now()
      };
      checkedAt = Date.now();
      if (!installPromise) {
        state.status = hasUpdate ? 'available' : 'up_to_date';
        state.error = '';
      }
      return lastCheck;
    } catch (err) {
      const msg = String(err?.message || err || 'Ошибка проверки обновлений');
      if (!installPromise) {
        state.status = 'error';
        state.error = msg;
      }
      return {
        configured: true,
        repo,
        currentVersion,
        latestVersion: lastCheck?.latestVersion || currentVersion,
        hasUpdate: Boolean(lastCheck?.hasUpdate),
        error: msg,
        checkedAt: Date.now()
      };
    }
  }

  async function downloadAndInstallUpdate() {
    if (installPromise) return installPromise;

    installPromise = (async () => {
      const info = await checkForUpdate(true);
      if (!info.configured) {
        return { ok: false, error: 'Репозиторий обновлений ещё не привязан' };
      }
      if (!info.hasUpdate) {
        return { ok: true, alreadyLatest: true, version: info.currentVersion, message: `Установлена актуальная версия WEB v${info.currentVersion}` };
      }
      if (!info.downloadUrl || !info.assetName) {
        return { ok: false, error: 'В релизе не найден файл для Windows', releaseUrl: info.releaseUrl };
      }

      const safeName = path.basename(info.assetName).replace(/[^a-zA-Z0-9._-]/g, '_');
      const updateDir = path.join(os.tmpdir(), 'WEB-Update');
      fs.mkdirSync(updateDir, { recursive: true });
      const destPath = path.join(updateDir, safeName);
      const partPath = `${destPath}.part`;

      state.status = 'downloading';
      state.progressPct = 0;
      state.downloadedBytes = 0;
      state.totalBytes = info.assetSize || 0;
      state.error = '';

      let outStream = null;
      try {
        const res = await fetchGithub(info.downloadUrl, { timeoutMs: 180000 });
        if (!res.ok || !res.body) {
          throw new Error(`Ошибка загрузки файла (HTTP ${res.status})`);
        }
        const hdrLen = Number(res.headers.get('content-length') || 0);
        if (hdrLen > 0) state.totalBytes = hdrLen;

        outStream = fs.createWriteStream(partPath);
        const reader = res.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength) {
            const chunk = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
            if (!outStream.write(chunk)) {
              await new Promise(resolve => outStream.once('drain', resolve));
            }
            state.downloadedBytes += chunk.length;
            if (state.totalBytes > 0) {
              state.progressPct = Math.min(99, Math.round((state.downloadedBytes / state.totalBytes) * 100));
            }
          }
        }
        await new Promise((resolve, reject) => {
          outStream.on('error', reject);
          outStream.end(resolve);
        });
        outStream = null;

        // Verify downloaded binary header and minimum sane size
        const stat = fs.statSync(partPath);
        if (stat.size < 500 * 1024) {
          throw new Error('Скачанный файл повреждён или неполный');
        }
        const hdr = Buffer.alloc(2);
        const fd = fs.openSync(partPath, 'r');
        try { fs.readSync(fd, hdr, 0, 2, 0); } finally { fs.closeSync(fd); }

        if (info.isInstaller && (hdr[0] !== 0x4d || hdr[1] !== 0x5a)) {
          throw new Error('Скачанный установщик не является корректным Windows PE (.exe)');
        }
        if (!info.isInstaller && /\.zip$/i.test(safeName) && (hdr[0] !== 0x50 || hdr[1] !== 0x4b)) {
          throw new Error('Скачанный архив не является корректным ZIP');
        }

        if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
        fs.renameSync(partPath, destPath);
        state.progressPct = 100;
        state.status = 'launching';

        if (info.isInstaller && process.platform === 'win32') {
          const child = spawn(destPath, [], {
            detached: true,
            stdio: 'ignore',
            windowsHide: false
          });
          child.unref();
          return {
            ok: true,
            launched: true,
            mode: 'installer',
            version: info.latestVersion,
            filePath: destPath,
            message: `Запущен установщик WEB v${info.latestVersion}`
          };
        }

        if (process.platform === 'win32') {
          const exp = spawn('explorer.exe', [`/select,${destPath}`], {
            detached: true,
            stdio: 'ignore'
          });
          exp.unref();
        }
        return {
          ok: true,
          launched: true,
          mode: 'portable',
          version: info.latestVersion,
          filePath: destPath,
          message: `Архив WEB v${info.latestVersion} скачан`
        };
      } catch (err) {
        if (outStream) { try { outStream.destroy(); } catch {} }
        try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch {}
        const msg = String(err?.message || err || 'Ошибка установки обновления');
        state.status = 'error';
        state.error = msg;
        return { ok: false, error: msg };
      }
    })().finally(() => {
      installPromise = null;
    });

    return installPromise;
  }

  function getState() {
    return {
      ...state,
      busy: Boolean(installPromise),
      currentVersion: getCurrentVersion(),
      repo: getConfiguredRepo(),
      lastCheck
    };
  }

  return {
    getCurrentVersion,
    getConfiguredRepo,
    checkForUpdate,
    downloadAndInstallUpdate,
    getState,
    compareSemver
  };
}

module.exports = { createUpdater, compareSemver };
