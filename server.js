'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const { createStateStore } = require('./lib/state-store');
const textMatch = require('./lib/text-match');
const { createNetworkLayer } = require('./lib/network');
const { createVibeEngine } = require('./lib/vibe-engine');
const { createDiscordRpc } = require('./lib/discord-rpc');
const { createCacheManager } = require('./lib/cache-manager');
const { createToolsManager } = require('./lib/tools-manager');
const { createUpdater } = require('./lib/updater');
const { createYoutube } = require('./lib/youtube');
const { createLyrics } = require('./lib/lyrics');
const { createSoundCloud } = require('./lib/soundcloud');
const { createTasteMeta } = require('./lib/taste-meta');
const { createCatalog } = require('./lib/catalog');
const { createStreamResolver } = require('./lib/stream-resolver');
const { createApiRouter } = require('./lib/routes/api');

const PORT = process.env.PORT || 3000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const YTDLP_BIN = path.join(__dirname, 'bin', 'yt-dlp.exe');

// --- Core Stores & Managers ---
const stateStore = createStateStore({ rootDir: __dirname });
const net = createNetworkLayer({ cacheDir: stateStore.CACHE_DIR, readUserState: stateStore.readUserState });
const discordRpc = createDiscordRpc({ clientId: stateStore.readUserState().settings?.discordClientId });
const cacheManager = createCacheManager({
  cacheDir: stateStore.CACHE_DIR,
  offlineDir: stateStore.OFFLINE_DIR,
  customBgDir: stateStore.CUSTOM_BG_DIR,
  coversDir: stateStore.COVERS_DIR
});
const toolsManager = createToolsManager({ rootDir: __dirname, ytdlpBin: YTDLP_BIN });
const updater = createUpdater({ rootDir: __dirname, net, readUserState: stateStore.readUserState });

// --- Media & Catalog Subsystems ---
const youtube = createYoutube({
  net,
  ytdlpBin: YTDLP_BIN,
  cacheDir: stateStore.CACHE_DIR,
  cacheManager,
  textMatch
});
const lyrics = createLyrics({
  net,
  lyricsTrDir: stateStore.LYRICS_TR_DIR,
  textMatch,
  ua: UA
});
const soundcloud = createSoundCloud({ net, textMatch, cacheDir: stateStore.CACHE_DIR });
const tasteMeta = createTasteMeta({
  cacheDir: stateStore.CACHE_DIR,
  net,
  readUserState: stateStore.readUserState,
  textMatch
});
const vibeEngine = createVibeEngine({
  readUserState: stateStore.readUserState,
  writeUserState: stateStore.writeUserState,
  normalizeText: textMatch.normalizeText,
  scFetchJson: soundcloud.scFetchJson,
  normalizeScTrack: soundcloud.normalizeScTrack,
  isPlayableUnencryptedScTrack: soundcloud.isPlayableUnencryptedScTrack,
  netFetch: net.netFetch,
  searchCatalog: (...args) => catalog.searchCatalog(...args),
  getYt: youtube.getYt,
  tasteMeta
});
const catalog = createCatalog({ net, youtube, soundcloud, stateStore, textMatch, tasteMeta, vibeEngine });
const streamResolver = createStreamResolver({
  net,
  soundcloud,
  youtube,
  catalog,
  stateStore,
  ua: UA
});

const handleApiRequest = createApiRouter({
  stateStore,
  net,
  discordRpc,
  cacheManager,
  toolsManager,
  updater,
  vibeEngine,
  youtube,
  soundcloud,
  catalog,
  lyrics,
  streamResolver,
  textMatch,
  ua: UA
});

// --- HTTP Server & Static File Serving ---
const server = http.createServer(async (req, res) => {
  try {
    const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
    const pathname = parsedUrl.pathname;

    if (req.method === 'POST' && !stateStore.isLocalOriginAllowed(req)) {
      return stateStore.sendJson(res, 403, { error: 'Forbidden origin' });
    }

    if (pathname.startsWith('/api/')) {
      const handled = await handleApiRequest(req, res, parsedUrl, pathname);
      if (handled !== false) return;
    }

    const filePath = path.join(stateStore.PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);
    if (!filePath.startsWith(stateStore.PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404);
      return res.end('Not found');
    }
    const ext = path.extname(filePath);
    const outHdrs = { 'Content-Type': stateStore.MIME_TYPES[ext] || 'application/octet-stream' };
    if (ext === '.html') {
      outHdrs['Content-Security-Policy'] = stateStore.APP_CSP;
    }
    res.writeHead(200, outHdrs);
    stateStore.pipeSafeStream(res, filePath);
  } catch (err) {
    if (err.name === 'AbortError') {
      if (req.destroyed || res.writableEnded) return;
      if (!res.headersSent) stateStore.sendJson(res, 504, { error: 'Upstream timeout' });
      else res.end();
      return;
    }
    console.error('[server error]', err.message || err);
    if (!res.headersSent) stateStore.sendJson(res, 500, { error: err.message || 'Internal error' });
    else if (!res.writableEnded) res.end();
  }
});

function startServer(port = PORT) {
  return new Promise((resolve, reject) => {
    const onErr = (err) => reject(err);
    server.once('error', onErr);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', onErr);
      const actualPort = server.address().port;
      console.log(`Player running at http://127.0.0.1:${actualPort}`);
      resolve({ server, port: actualPort });
    });
  });
}

if (require.main === module) {
  startServer(PORT);
}

module.exports = { startServer };
