'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

function createToolsManager({ rootDir, ytdlpBin }) {
  let cachedStatus = null;
  let cachedAt = 0;
  let updatePromise = null;

  function resolveYtDlpPath() {
    if (ytdlpBin && fs.existsSync(ytdlpBin)) return ytdlpBin;
    const alt = path.join(rootDir, 'yt-dlp.exe');
    if (fs.existsSync(alt)) return alt;
    return ytdlpBin || path.join(rootDir, 'bin', 'yt-dlp.exe');
  }

  function runBinary(binPath, args, timeoutMs = 8000) {
    return new Promise((resolve) => {
      try {
        execFile(binPath, args, {
          timeout: timeoutMs,
          windowsHide: true,
          maxBuffer: 1024 * 1024
        }, (err, stdout, stderr) => {
          resolve({
            ok: !err,
            code: err && typeof err.code === 'number' ? err.code : 0,
            timedOut: Boolean(err && err.killed),
            stdout: String(stdout || '').trim(),
            stderr: String(stderr || '').trim(),
            error: err ? String(err.message || err) : ''
          });
        });
      } catch (e) {
        resolve({ ok: false, code: -1, timedOut: false, stdout: '', stderr: '', error: String(e.message || e) });
      }
    });
  }

  async function getStatus(force = false) {
    const now = Date.now();
    if (!force && cachedStatus && now - cachedAt < 5 * 60 * 1000) {
      return { ...cachedStatus, updating: Boolean(updatePromise) };
    }

    const binPath = resolveYtDlpPath();
    const installed = fs.existsSync(binPath);
    let sizeBytes = 0;
    let version = '';

    if (installed) {
      try { sizeBytes = fs.statSync(binPath).size || 0; } catch {}
      const r = await runBinary(binPath, ['--version'], 6000);
      if (r.ok && r.stdout) {
        version = r.stdout.split(/\r?\n/)[0].trim();
      }
    }

    cachedStatus = {
      ytdlp: {
        installed,
        version: version || (installed ? 'unknown' : ''),
        sizeBytes,
        path: path.relative(rootDir, binPath).replace(/\\/g, '/')
      },
      nodeVersion: process.version,
      checkedAt: Date.now()
    };
    cachedAt = Date.now();
    return { ...cachedStatus, updating: Boolean(updatePromise) };
  }

  async function updateYtDlp() {
    if (updatePromise) return updatePromise;

    updatePromise = (async () => {
      const binPath = resolveYtDlpPath();
      if (!fs.existsSync(binPath)) {
        return { ok: false, updated: false, message: 'Файл yt-dlp.exe не найден' };
      }

      const before = await getStatus(true);
      const res = await runBinary(binPath, ['-U'], 60000);
      const after = await getStatus(true);
      const combined = `${res.stdout}\n${res.stderr}`.trim();

      if (res.timedOut) {
        return {
          ok: false,
          updated: false,
          version: after.ytdlp.version,
          message: 'Таймаут обновления yt-dlp (проверь сеть)'
        };
      }
      if (!res.ok) {
        return {
          ok: false,
          updated: false,
          version: after.ytdlp.version,
          message: combined ? combined.split(/\r?\n/).slice(-1)[0].slice(0, 140) : 'Не удалось обновить yt-dlp'
        };
      }

      const alreadyLatest = /is up to date/i.test(combined) || (before.ytdlp.version && before.ytdlp.version === after.ytdlp.version);
      return {
        ok: true,
        updated: !alreadyLatest,
        version: after.ytdlp.version,
        message: alreadyLatest
          ? `yt-dlp уже актуален (${after.ytdlp.version || 'OK'})`
          : `yt-dlp обновлён до ${after.ytdlp.version || 'новой версии'}`
      };
    })().finally(() => {
      updatePromise = null;
    });

    return updatePromise;
  }

  return {
    getStatus,
    updateYtDlp
  };
}

module.exports = { createToolsManager };
