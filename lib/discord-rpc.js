// Zero-Dependency Native Discord Rich Presence over Windows Named Pipes (\\.\pipe\discord-ipc-0..9)
// Supports process.env.DISCORD_CLIENT_ID and dynamic user-configured clientId from Settings.
// Exposes live connection/handshake status and gracefully no-ops when Discord desktop is closed.

const net = require('net');
const crypto = require('crypto');

const FALLBACK_CLIENT_ID = process.env.DISCORD_CLIENT_ID || '1324501887354556447';

function encodeFrame(op, payload) {
  const data = Buffer.from(JSON.stringify(payload), 'utf8');
  const header = Buffer.alloc(8);
  header.writeInt32LE(op, 0);
  header.writeInt32LE(data.length, 4);
  return Buffer.concat([header, data]);
}

function createDiscordRpc({ clientId = FALLBACK_CLIENT_ID } = {}) {
  let activeClientId = String(clientId || FALLBACK_CLIENT_ID).trim() || FALLBACK_CLIENT_ID;
  let socket = null;
  let ready = false;
  let connecting = false;
  let enabled = true;
  let status = 'idle'; // idle | connecting | connected | error | no_discord
  let lastError = '';
  let lastPayload = null;
  let recvBuf = Buffer.alloc(0);

  function cleanupSocket(nextStatus = 'idle', errMsg = '') {
    ready = false;
    connecting = false;
    recvBuf = Buffer.alloc(0);
    status = nextStatus;
    if (errMsg) lastError = errMsg;
    if (socket) {
      try { socket.destroy(); } catch {}
      socket = null;
    }
  }

  function tryConnect(pipeIdx = 0) {
    if (!enabled || ready || connecting) return;
    if (!activeClientId || !/^\d{15,22}$/.test(activeClientId)) {
      cleanupSocket('error', 'Неверный Discord Client ID');
      return;
    }
    if (pipeIdx > 9) {
      connecting = false;
      status = 'no_discord';
      lastError = 'Discord не запущен';
      return;
    }
    connecting = true;
    status = 'connecting';
    const pipePath = process.platform === 'win32'
      ? `\\\\?\\pipe\\discord-ipc-${pipeIdx}`
      : `${process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || '/tmp'}/discord-ipc-${pipeIdx}`;

    const s = net.createConnection(pipePath);
    let settled = false;

    const failNext = () => {
      if (settled) return;
      settled = true;
      try { s.destroy(); } catch {}
      connecting = false;
      tryConnect(pipeIdx + 1);
    };

    const timer = setTimeout(failNext, 450);

    s.once('error', () => {
      clearTimeout(timer);
      failNext();
    });

    s.once('connect', () => {
      clearTimeout(timer);
      if (settled || !enabled) { try { s.destroy(); } catch {} connecting = false; return; }
      settled = true;
      socket = s;
      recvBuf = Buffer.alloc(0);

      const readyTimer = setTimeout(() => {
        if (socket === s && !ready) {
          cleanupSocket('error', 'Таймаут ответа Discord IPC');
        }
      }, 3500);

      s.on('data', (chunk) => {
        if (socket !== s) return;
        recvBuf = Buffer.concat([recvBuf, chunk]);
        while (recvBuf.length >= 8) {
          const op = recvBuf.readInt32LE(0);
          const len = recvBuf.readInt32LE(4);
          if (len < 0 || len > 1024 * 1024) { clearTimeout(readyTimer); cleanupSocket('error', 'Ошибка протокола IPC'); return; }
          if (recvBuf.length < 8 + len) break;
          const bodyStr = recvBuf.subarray(8, 8 + len).toString('utf8');
          recvBuf = recvBuf.subarray(8 + len);
          try {
            const msg = JSON.parse(bodyStr);
            if (op === 1 && msg.evt === 'READY') {
              clearTimeout(readyTimer);
              ready = true;
              connecting = false;
              status = 'connected';
              lastError = '';
              if (lastPayload) sendActivity(lastPayload);
            } else if (op === 2 || msg.evt === 'ERROR') {
              clearTimeout(readyTimer);
              const reason = msg.message || msg.data?.message || 'Handshake отклонён (проверь Client ID)';
              cleanupSocket('error', reason);
            }
          } catch {}
        }
      });

      s.on('close', () => {
        clearTimeout(readyTimer);
        if (socket !== s) return;
        if (status !== 'error') cleanupSocket('idle');
      });
      s.on('error', () => {
        clearTimeout(readyTimer);
        if (socket !== s) return;
        if (status !== 'error') cleanupSocket('no_discord', 'Соединение с Discord прервано');
      });

      try {
        s.write(encodeFrame(0, { v: 1, client_id: activeClientId }));
      } catch {
        clearTimeout(readyTimer);
        cleanupSocket('error', 'Ошибка записи handshake');
      }
    });
  }

  function sendActivity(state) {
    if (!socket || !ready) return;
    const nonce = crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
    let activity = null;

    if (enabled && state && state.playing && state.track && state.track.title) {
      const title = String(state.track.title).slice(0, 120);
      const artist = String(state.track.artist || 'WEB').slice(0, 120);
      const art = typeof state.track.artwork === 'string' && /^https?:\/\//i.test(state.track.artwork)
        ? state.track.artwork
        : undefined;

      const pos = Math.max(0, Number(state.positionSec || 0));
      const dur = Math.max(0, Number(state.durationSec || state.track.duration || 0));
      const nowSec = Math.floor(Date.now() / 1000);
      const timestamps = dur > 5
        ? { start: nowSec - Math.floor(pos), end: nowSec + Math.max(1, Math.floor(dur - pos)) }
        : { start: nowSec - Math.floor(pos) };

      activity = {
        type: 2, // Listening
        details: title.length < 2 ? `${title} ` : title,
        state: artist.length < 2 ? `${artist} ` : artist,
        timestamps,
        assets: art ? { large_image: art, large_text: 'WEB' } : { large_text: 'WEB' },
        instance: false
      };
    }

    try {
      socket.write(encodeFrame(1, {
        cmd: 'SET_ACTIVITY',
        args: { pid: process.pid, activity },
        nonce
      }));
    } catch {
      cleanupSocket('no_discord');
    }
  }

  function update(payload = {}) {
    if (typeof payload.enabled === 'boolean') enabled = payload.enabled;
    const nextId = typeof payload.clientId === 'string' && payload.clientId.trim()
      ? payload.clientId.trim()
      : (process.env.DISCORD_CLIENT_ID || FALLBACK_CLIENT_ID);

    if (nextId !== activeClientId) {
      activeClientId = nextId;
      cleanupSocket('idle', '');
    }

    lastPayload = payload;
    if (!enabled) {
      if (ready) sendActivity(null);
      cleanupSocket('idle', '');
      return;
    }
    if (!ready) {
      if (!connecting) tryConnect(0);
      return;
    }
    sendActivity(payload);
  }

  function clear() {
    lastPayload = null;
    if (ready) sendActivity(null);
  }

  function getStatus() {
    return { connected: ready, status, error: lastError, clientId: activeClientId };
  }

  return { update, clear, isConnected: () => ready, getStatus };
}

module.exports = { createDiscordRpc };
