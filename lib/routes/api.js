'use strict';

const fs = require('fs');
const path = require('path');
const { URL } = require('url');

function createApiRouter({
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
  ua
}) {
  const UA = ua;
  const {
    CACHE_DIR,
    COVERS_DIR,
    CUSTOM_BG_DIR,
    LOCAL_DIR,
    CUSTOM_BG_MIME,
    CUSTOM_BG_EXT_BY_MIME,
    LOCAL_AUDIO_EXT_RE,
    AUDIO_MIME_BY_EXT,
    classifyCustomBgKind,
    resolveCustomBgPath,
    readRawBuffer,
    readJsonBody,
    readUserState,
    writeUserState,
    getOfflineEntryPath,
    readOfflineIndex,
    writeOfflineIndex,
    scanLocalAudioFiles,
    pipeSafeStream,
    isAllowedMediaProxyUrl,
    streamDiskFileWithRange,
    sendJson,
    detectCoverExt
  } = stateStore;

  const {
    scFetchJson,
    normalizeScArtwork,
    normalizeScTrack,
    normalizeScUser,
    hydrateScPlaylistTracks
  } = soundcloud;

  const {
    parseSpotifyUrl,
    fetchSpotifyEmbed,
    normalizeSpotifyEntity,
    hydrateSpotifyTrackCovers,
    importPlaylistFromUrl,
    searchCatalog,
    getYtmArtist,
    getCatalogArtist,
    getAlbumDetails,
    getRelatedArtists,
    findCleanStudioAnalog,
    buildSmartMixes,
    buildWrappedStats
  } = catalog;

  const { fetchSyncedLyrics, translateLyricsLinesToRu } = lyrics;

  const {
    streamCache,
    putSegRam,
    getSegRam,
    fetchAndRewriteHls,
    warmResolvedStream,
    resolveTrackStream,
    saveTrackOffline
  } = streamResolver;

  const { normalizeText, tokenOverlap, parseArtistTitleForAudio } = textMatch;

  return async function handleApiRequest(req, res, parsedUrl, pathname) {
    if (pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        app: 'web-player',
        version: updater ? updater.getCurrentVersion() : '0.3.0'
      });
    }

    if (pathname === '/api/cache/stats') {
      return sendJson(res, 200, await cacheManager.getStats());
    }

    if (pathname === '/api/cache/clear' && req.method === 'POST') {
      const result = await cacheManager.clearTempCache();
      streamCache.clear();
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/tools/status') {
      const force = parsedUrl.searchParams.get('force') === '1';
      return sendJson(res, 200, await toolsManager.getStatus(force));
    }

    if (pathname === '/api/tools/update-ytdlp' && req.method === 'POST') {
      const result = await toolsManager.updateYtDlp();
      return sendJson(res, result.ok ? 200 : 502, result);
    }

    if (pathname === '/api/updater/check') {
      const force = parsedUrl.searchParams.get('force') === '1';
      return sendJson(res, 200, await updater.checkForUpdate(force));
    }

    if (pathname === '/api/updater/status') {
      return sendJson(res, 200, updater.getState());
    }

    if (pathname === '/api/updater/install' && req.method === 'POST') {
      const result = await updater.downloadAndInstallUpdate();
      return sendJson(res, result.ok ? 200 : 502, result);
    }

    if (pathname === '/api/state') {
      if (req.method === 'POST') {
        const body = await readJsonBody(req);
        const saved = writeUserState(body);
        return sendJson(res, 200, saved);
      }
      return sendJson(res, 200, readUserState());
    }

    // Upload custom cover image via base64 dataUrl (file picker / HTML5 drop / paste)
    if (pathname === '/api/upload-cover' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const dataUrl = String(body.dataUrl || '');
      const fileName = String(body.fileName || '');
      const m = dataUrl.match(/^data:([^,]*);base64,([\s\S]+)$/);
      if (!m) return sendJson(res, 400, { error: 'Неподдерживаемый формат изображения' });
      const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
      if (!buf.length) return sendJson(res, 400, { error: 'Пустой файл' });
      if (buf.length > 18 * 1024 * 1024) return sendJson(res, 413, { error: 'Файл слишком большой' });
      const ext = detectCoverExt(buf, m[1], fileName);
      if (!ext) return sendJson(res, 400, { error: 'Нужен файл изображения' });
      const file = `cov_${Date.now()}_${Math.random().toString(36).slice(2, 7)}${ext}`;
      fs.writeFileSync(path.join(COVERS_DIR, file), buf);
      return sendJson(res, 200, { url: `/api/covers/${file}` });
    }

    // Upload custom cover image directly from local OS file path (native Tauri drag-and-drop)
    if (pathname === '/api/upload-cover-path' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const filePath = String(body.filePath || '').trim();
      if (!filePath || !fs.existsSync(filePath)) {
        return sendJson(res, 404, { error: 'Файл не найден' });
      }
      const stat = fs.statSync(filePath);
      if (!stat.isFile()) return sendJson(res, 400, { error: 'Нужен файл изображения' });
      if (stat.size > 18 * 1024 * 1024) return sendJson(res, 413, { error: 'Файл слишком большой' });
      const buf = fs.readFileSync(filePath);
      const ext = detectCoverExt(buf, '', filePath);
      if (!ext) return sendJson(res, 400, { error: 'Нужен файл изображения' });
      const file = `cov_${Date.now()}_${Math.random().toString(36).slice(2, 7)}${ext}`;
      fs.writeFileSync(path.join(COVERS_DIR, file), buf);
      return sendJson(res, 200, { url: `/api/covers/${file}` });
    }

    if (pathname.startsWith('/api/covers/')) {
      const file = path.basename(pathname.slice('/api/covers/'.length));
      const fullPath = path.join(COVERS_DIR, file);
      if (!file || !fullPath.startsWith(COVERS_DIR) || !fs.existsSync(fullPath)) {
        res.writeHead(404);
        return res.end('Cover not found');
      }
      const ext = path.extname(file).toLowerCase();
      const ctMap = {
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.webp': 'image/webp',
        '.gif': 'image/gif',
        '.avif': 'image/avif',
        '.bmp': 'image/bmp',
        '.svg': 'image/svg+xml',
        '.ico': 'image/x-icon'
      };
      res.writeHead(200, {
        'Content-Type': ctMap[ext] || 'application/octet-stream',
        'Cache-Control': 'public, max-age=31536000',
        'Access-Control-Allow-Origin': '*',
        'Vary': 'Origin'
      });
      return pipeSafeStream(res, fullPath);
    }

    // Custom Background Studio disk storage (PNG/APNG/JPG/WebP/GIF/MP4/M4V/WebM/MOV/OGV in data/custom-backgrounds/)
    if (pathname === '/api/bg/upload' && req.method === 'POST') {
      try {
        const ctHeader = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
        let buf = null;
        let ext = '';
        if (ctHeader === 'application/json') {
          const body = await readJsonBody(req, 96 * 1024 * 1024);
          const m = String(body.dataUrl || '').match(/^data:([^;]+);base64,(.+)$/i);
          if (!m) return sendJson(res, 400, { error: 'Некорректный формат файла' });
          const mime = m[1].toLowerCase();
          const fnExt = path.extname(String(body.filename || '')).toLowerCase();
          ext = (fnExt === '.apng' && mime === 'image/png') ? '.apng' : (CUSTOM_BG_EXT_BY_MIME[mime] || fnExt);
          buf = Buffer.from(m[2], 'base64');
        } else {
          const rawFn = decodeURIComponent(String(req.headers['x-filename'] || ''));
          const fnExt = path.extname(rawFn).toLowerCase();
          ext = (fnExt === '.apng' && ctHeader === 'image/png') ? '.apng' : (CUSTOM_BG_EXT_BY_MIME[ctHeader] || fnExt);
          buf = await readRawBuffer(req, 96 * 1024 * 1024);
        }
        if (ext === '.jpeg') ext = '.jpg';
        if (!CUSTOM_BG_MIME[ext] || !buf || !buf.length) {
          return sendJson(res, 400, { error: 'Поддерживаются PNG, APNG, JPG, WebP, GIF, MP4, WebM, MOV, M4V, OGV' });
        }
        const rand = Math.random().toString(36).slice(2, 8);
        const fileName = `bg_${Date.now()}_${rand}${ext}`;
        const fullPath = path.join(CUSTOM_BG_DIR, fileName);
        fs.writeFileSync(fullPath, buf);
        const kind = classifyCustomBgKind(ext);
        return sendJson(res, 200, {
          ok: true,
          fileName,
          url: `/api/bg/file/${encodeURIComponent(fileName)}`,
          kind,
          mime: CUSTOM_BG_MIME[ext],
          size: buf.length
        });
      } catch (err) {
        return sendJson(res, 400, { error: err.message || 'Ошибка загрузки фона' });
      }
    }

    if (pathname.startsWith('/api/bg/file/') && req.method === 'GET') {
      const rawName = decodeURIComponent(pathname.slice('/api/bg/file/'.length));
      const resolved = resolveCustomBgPath(rawName);
      if (!resolved || !fs.existsSync(resolved.full)) {
        res.writeHead(404);
        return res.end('Not found');
      }
      const ext = path.extname(resolved.safeName).toLowerCase();
      const mime = CUSTOM_BG_MIME[ext] || 'application/octet-stream';
      const stat = fs.statSync(resolved.full);
      const total = stat.size;
      const range = req.headers.range;
      if (range) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
        if (!m) {
          res.writeHead(416, { 'Content-Range': `bytes */${total}` });
          return res.end();
        }
        const start = m[1] === '' ? Math.max(0, total - Number(m[2] || 0)) : Number(m[1]);
        const end = m[2] === '' ? total - 1 : Math.min(total - 1, Number(m[2]));
        if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
          res.writeHead(416, { 'Content-Range': `bytes */${total}` });
          return res.end();
        }
        res.writeHead(206, {
          'Content-Type': mime,
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': (end - start) + 1,
          'Cache-Control': 'public, max-age=31536000, immutable',
          'Access-Control-Allow-Origin': '*',
          'Vary': 'Origin'
        });
        return pipeSafeStream(res, resolved.full, { start, end });
      }
      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': total,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Access-Control-Allow-Origin': '*',
        'Vary': 'Origin'
      });
      return pipeSafeStream(res, resolved.full);
    }

    if ((pathname.startsWith('/api/bg/file/') && req.method === 'DELETE') || (pathname === '/api/bg/delete' && req.method === 'POST')) {
      try {
        let rawName = '';
        if (req.method === 'DELETE') rawName = decodeURIComponent(pathname.slice('/api/bg/file/'.length));
        else {
          const body = await readJsonBody(req);
          rawName = String(body.fileName || '').replace(/^\/api\/bg\/file\//, '');
        }
        const resolved = resolveCustomBgPath(rawName);
        if (resolved && fs.existsSync(resolved.full)) {
          fs.unlinkSync(resolved.full);
          return sendJson(res, 200, { ok: true, deleted: resolved.safeName });
        }
        return sendJson(res, 200, { ok: true, deleted: null });
      } catch (err) {
        return sendJson(res, 500, { error: err.message });
      }
    }

    if (pathname === '/api/bg/list' && req.method === 'GET') {
      try {
        const files = fs.readdirSync(CUSTOM_BG_DIR)
          .filter(f => Boolean(CUSTOM_BG_MIME[path.extname(f).toLowerCase()]))
          .map(f => {
            const ext = path.extname(f).toLowerCase();
            const st = fs.statSync(path.join(CUSTOM_BG_DIR, f));
            return {
              fileName: f,
              url: `/api/bg/file/${encodeURIComponent(f)}`,
              kind: classifyCustomBgKind(ext),
              size: st.size,
              at: st.mtimeMs
            };
          })
          .sort((a, b) => b.at - a.at);
        return sendJson(res, 200, { files });
      } catch {
        return sendJson(res, 200, { files: [] });
      }
    }

    // Persistent disk cover image cache (sub-2ms repeat loads + Relay/Zero-VPN support)
    if (pathname === '/api/img') {
      const target = parsedUrl.searchParams.get('url') || '';
      return net.serveCachedImage(req, res, target);
    }

    // Live network & local proxy/relay status
    if (pathname === '/api/network-status') {
      const refresh = parsedUrl.searchParams.get('refresh') === '1';
      if (refresh) {
        youtube.resetYt();
        youtube.resetRelayCooldown();
        streamCache.clear();
      }
      const st = refresh ? await net.probeNetworkStatus(true) : net.getPublicNetworkStatus();
      return sendJson(res, 200, st);
    }

    // Smart Spiderweb Vibe Engine ("Паутина")
    if (pathname === '/api/web-flow' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const flow = await vibeEngine.generateWebFlow({
        mode: body.mode || 'balance',
        mood: body.mood || 'any',
        lang: body.lang || 'any',
        seedTrack: body.seedTrack && body.seedTrack.id ? body.seedTrack : null,
        seedPlaylistId: body.seedPlaylistId || null,
        sessionMomentum: body.sessionMomentum && typeof body.sessionMomentum === 'object' ? body.sessionMomentum : null,
        excludeIds: Array.isArray(body.excludeIds) ? body.excludeIds : [],
        sessionArtists: Array.isArray(body.sessionArtists) ? body.sessionArtists : []
      });
      net.warmCovers((flow.tracks || []).map(t => t.artwork), 18);
      if (flow.tracks?.[0]) {
        const first = flow.tracks[0];
        resolveTrackStream({
          id: first.id, artist: first.artist, title: first.title,
          duration: first.duration || 0, preview: first.previewUrl || '', permalink: first.permalink || ''
        }).then(warmResolvedStream).catch(() => {});
      }
      return sendJson(res, 200, flow);
    }

    // Silent taste learning signals (full listen / replay / early skip)
    if (pathname === '/api/taste-signal' && req.method === 'POST') {
      const body = await readJsonBody(req);
      vibeEngine.recordTasteSignal({ type: body.type, track: body.track });
      return sendJson(res, 200, { ok: true });
    }

    // Background lookahead prefetch (stream-info + HLS manifest + first audio segments + cover + synced lyrics!)
    if (pathname === '/api/prefetch' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const track = body.track;
      if (track && track.id) {
        Promise.allSettled([
          resolveTrackStream({
            id: track.id,
            artist: track.artist || '',
            title: track.title || '',
            duration: Number(track.duration || 0),
            preview: track.previewUrl || '',
            permalink: track.permalink || ''
          }).then(warmResolvedStream),
          track.artwork ? net.prefetchImageToDisk(track.artwork) : Promise.resolve(),
          (track.artist && track.title) ? fetchSyncedLyrics(track.artist, track.title, Number(track.duration || 0)) : Promise.resolve()
        ]).catch(() => {});
      }
      return sendJson(res, 202, { ok: true });
    }

    // Import full playlist/album from Spotify or SoundCloud URL (zero API keys, full batch hydration!)
    if (pathname === '/api/import-playlist' && req.method === 'POST') {
      const body = await readJsonBody(req);
      try {
        const imported = await importPlaylistFromUrl(body.url);
        return sendJson(res, 200, imported);
      } catch (err) {
        return sendJson(res, 400, { error: err?.message || 'Не удалось импортировать плейлист' });
      }
    }

    // Background cover hydration for existing playlists whose tracks lack individual artwork
    if (pathname === '/api/playlist/hydrate-covers' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const tracks = Array.isArray(body.tracks) ? body.tracks.slice(0, 80) : [];
      const fallback = typeof body.fallbackCover === 'string' ? body.fallbackCover : '';
      if (!tracks.length) return sendJson(res, 200, { covers: {} });
      const work = tracks.map(t => ({
        id: String(t.id || ''),
        rawId: String(t.rawId || ''),
        artist: String(t.artist || ''),
        title: String(t.title || ''),
        artwork: ''
      }));
      await hydrateSpotifyTrackCovers(work, fallback, { force: true, maxTracks: 60, budgetMs: 10000 });
      const covers = {};
      const urls = [];
      for (const w of work) {
        if (w.id && w.artwork && w.artwork !== fallback) {
          covers[w.id] = w.artwork;
          urls.push(w.artwork);
        }
      }
      if (urls.length) net.warmCovers(urls, 20);
      return sendJson(res, 200, { covers });
    }

    if (pathname === '/api/home') {
      const st = readUserState();
      const bl = st.blacklist || {};
      const tasteKey = [
        (st.likedArtists || []).slice(0, 6).map(a => a.id).join(','),
        (st.likedTracks || []).slice(0, 6).map(t => t.id).join(','),
        (st.playlists || []).length,
        (bl.artists || []).map(a => a.key || a.id).join(','),
        (bl.tracks || []).map(t => t.id).join(',')
      ].join('|');
      const data = await net.swrGet(`home_feed:${tasteKey}`, 1000 * 60 * 10, () => vibeEngine.generateHomeRecommendations());
      net.warmCovers([
        ...(data.artists || []).map(a => a.avatar),
        ...(data.trends || []).map(t => t.artwork),
        ...(data.scPicks || []).map(t => t.artwork)
      ], 22);
      return sendJson(res, 200, data);
    }

    if (pathname === '/api/wave') {
      const mode = parsedUrl.searchParams.get('mode') || 'balance';
      return sendJson(res, 200, await vibeEngine.generateWebFlow({ mode }));
    }

    if (pathname === '/api/search') {
      const q = (parsedUrl.searchParams.get('q') || '').trim();
      const source = parsedUrl.searchParams.get('source') || 'soundcloud';
      if (!q) return sendJson(res, 200, { tracks: [], artists: [] });

      const spRef = parseSpotifyUrl(q);
      if (spRef) {
        const entity = await fetchSpotifyEmbed(spRef.type, spRef.id);
        const norm = normalizeSpotifyEntity(spRef.type, entity);
        if (spRef.type === 'playlist' || spRef.type === 'artist') {
          await hydrateSpotifyTrackCovers(norm.tracks, norm.cover || '', { maxTracks: 40, budgetMs: 8000 });
        }
        const cover = norm.cover || norm.tracks.find(t => t.artwork)?.artwork || '';
        net.warmCovers([cover, ...norm.tracks.map(t => t.artwork)], 20);
        return sendJson(res, 200, {
          resolvedUrl: true,
          kind: norm.kind,
          title: norm.title,
          cover,
          artists: norm.artist ? [norm.artist] : [],
          tracks: norm.tracks
        });
      }

      if (/^https?:\/\/(m\.|on\.)?soundcloud\.com\//i.test(q)) {
        const resolved = await scFetchJson(`https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(q)}`);
        if (resolved.kind === 'track') {
          return sendJson(res, 200, { resolvedUrl: true, kind: 'track', tracks: [normalizeScTrack(resolved)], artists: [] });
        }
        if (resolved.kind === 'user') {
          const userTracks = await scFetchJson(`https://api-v2.soundcloud.com/users/${resolved.id}/tracks?limit=30`);
          return sendJson(res, 200, {
            resolvedUrl: true,
            kind: 'artist',
            artists: [normalizeScUser(resolved)],
            tracks: (userTracks.collection || []).map(normalizeScTrack)
          });
        }
        if (resolved.kind === 'playlist') {
          const tracks = await hydrateScPlaylistTracks(resolved.tracks || []);
          return sendJson(res, 200, {
            resolvedUrl: true,
            kind: 'playlist',
            title: resolved.title,
            tracks,
            artists: []
          });
        }
      }

      if (source === 'spotify') {
        const data = await net.swrGet(`search:sp:${q.toLowerCase()}`, 1000 * 60 * 5, () => searchCatalog(q));
        net.warmCovers([...(data.artists || []).map(a => a.avatar), ...(data.tracks || []).map(t => t.artwork)], 18);
        return sendJson(res, 200, data);
      }

      const data = await net.swrGet(`search:sc:${q.toLowerCase()}`, 1000 * 60 * 5, async () => {
        try {
          const [tracksData, usersData] = await Promise.all([
            scFetchJson(`https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(q)}&limit=25`),
            scFetchJson(`https://api-v2.soundcloud.com/search/users?q=${encodeURIComponent(q)}&limit=20`)
          ]);

          const allUsers = (usersData.collection || []).map(normalizeScUser);
          const realUsers = allUsers.filter(u => u.followers >= 1000 && u.trackCount >= 1);
          const artists = (realUsers.length ? realUsers : allUsers.filter(u => u.followers >= 200 && u.trackCount >= 1))
            .sort((a, b) => b.followers - a.followers)
            .slice(0, 12);

          return {
            tracks: (tracksData.collection || []).map(normalizeScTrack),
            artists
          };
        } catch {
          // Graceful Zero-VPN fallback when SoundCloud is blocked without Relay
          return searchCatalog(q);
        }
      });

      net.warmCovers([...(data.artists || []).map(a => a.avatar), ...(data.tracks || []).map(t => t.artwork)], 18);
      return sendJson(res, 200, data);
    }

    if (pathname === '/api/lyrics') {
      const artist = parsedUrl.searchParams.get('artist') || '';
      const title = parsedUrl.searchParams.get('title') || '';
      const duration = Number(parsedUrl.searchParams.get('duration') || 0);
      return sendJson(res, 200, await fetchSyncedLyrics(artist, title, duration));
    }

    // Serve locally cached full-length audio with exact HTTP 206 Range seeking
    if (pathname === '/api/cached-audio') {
      const file = path.basename(parsedUrl.searchParams.get('file') || '');
      const fullPath = path.join(CACHE_DIR, file);
      if (!file || !fullPath.startsWith(CACHE_DIR) || !fs.existsSync(fullPath)) {
        res.writeHead(404);
        return res.end('Audio cache miss');
      }
      const ext = path.extname(file).toLowerCase();
      const ct = ext === '.webm' ? 'audio/webm'
        : ext === '.m4a' ? 'audio/mp4'
        : ext === '.mp3' ? 'audio/mpeg'
        : ext === '.ogg' || ext === '.opus' ? 'audio/ogg'
        : 'application/octet-stream';
      return streamDiskFileWithRange(req, res, fullPath, ct);
    }

    if (pathname === '/api/related') {
      const id = parsedUrl.searchParams.get('id') || '';
      const name = parsedUrl.searchParams.get('name') || '';
      const data = await net.swrGet(`rel:${id}:${name}`, 1000 * 60 * 30, () => getRelatedArtists(id, name));
      return sendJson(res, 200, data);
    }

    // Discord Rich Presence live activity updates (supports custom Client ID & status reporting)
    if (pathname === '/api/discord-rpc' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const st = readUserState();
      const clientId = body.clientId || st.settings?.discordClientId || '';
      discordRpc.update({ ...(body || {}), clientId });
      return sendJson(res, 200, { ok: true, ...discordRpc.getStatus() });
    }

    // Profile JSON Backup Export / Import
    if (pathname === '/api/profile/export') {
      const st = readUserState();
      const payload = JSON.stringify({
        app: 'WEB',
        version: 1,
        exportedAt: new Date().toISOString(),
        data: {
          settings: st.settings || {},
          likedTracks: st.likedTracks || [],
          likedArtists: st.likedArtists || [],
          playlists: st.playlists || [],
          blacklist: st.blacklist || { tracks: [], artists: [] },
          recentSearches: st.recentSearches || [],
          tasteSignals: st.tasteSignals || {},
          localFolders: st.localFolders || []
        }
      }, null, 2);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="web-profile-backup.json"'
      });
      return res.end(payload);
    }

    if (pathname === '/api/profile/import' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const src = (body && body.data && typeof body.data === 'object') ? body.data : body;
      if (!src || typeof src !== 'object') return sendJson(res, 400, { error: 'Некорректный JSON профиля' });
      const patch = {};
      if (src.settings && typeof src.settings === 'object') patch.settings = src.settings;
      if (Array.isArray(src.likedTracks)) patch.likedTracks = src.likedTracks;
      if (Array.isArray(src.likedArtists)) patch.likedArtists = src.likedArtists;
      if (Array.isArray(src.playlists)) patch.playlists = src.playlists;
      if (src.blacklist && typeof src.blacklist === 'object') patch.blacklist = src.blacklist;
      if (Array.isArray(src.recentSearches)) patch.recentSearches = src.recentSearches;
      if (src.tasteSignals && typeof src.tasteSignals === 'object') patch.tasteSignals = src.tasteSignals;
      if (Array.isArray(src.localFolders)) patch.localFolders = src.localFolders;
      const saved = writeUserState(patch);
      return sendJson(res, 200, { ok: true, state: saved });
    }

    // Offline Track Cache (download once -> 0ms offline playback)
    if (pathname === '/api/offline/list') {
      const list = readOfflineIndex().filter(t => Boolean(getOfflineEntryPath(t.id)));
      return sendJson(res, 200, { tracks: list });
    }

    if (pathname === '/api/offline/save' && req.method === 'POST') {
      const body = await readJsonBody(req);
      try {
        const saved = await saveTrackOffline(body.track);
        return sendJson(res, 200, saved);
      } catch (err) {
        return sendJson(res, 400, { error: err?.message || 'Не удалось сохранить офлайн' });
      }
    }

    if (pathname === '/api/offline/remove' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const id = String(body.id || '');
      const entry = getOfflineEntryPath(id);
      if (entry) { try { fs.unlinkSync(entry.filePath); } catch {} }
      const list = readOfflineIndex().filter(t => t.id !== id);
      writeOfflineIndex(list);
      return sendJson(res, 200, { ok: true });
    }

    if (pathname.startsWith('/api/offline/file/')) {
      const id = decodeURIComponent(pathname.slice('/api/offline/file/'.length));
      const entry = getOfflineEntryPath(id);
      if (!entry) { res.writeHead(404); return res.end('Not found'); }
      const mime = AUDIO_MIME_BY_EXT[entry.ext] || 'audio/mpeg';
      return streamDiskFileWithRange(req, res, entry.filePath, mime);
    }

    // Local Audio Library (MP3 / FLAC / WAV / OGG / M4A)
    if (pathname === '/api/local/list') {
      return sendJson(res, 200, scanLocalAudioFiles());
    }

    if (pathname === '/api/local/add-folder' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const folderPath = String(body.folderPath || '').trim().replace(/^["']|["']$/g, '');
      if (!folderPath || !fs.existsSync(folderPath) || !fs.statSync(folderPath).isDirectory()) {
        return sendJson(res, 400, { error: 'Папка не найдена' });
      }
      const st = readUserState();
      const folders = Array.isArray(st.localFolders) ? [...st.localFolders] : [];
      if (!folders.some(f => f.toLowerCase() === folderPath.toLowerCase())) folders.push(folderPath);
      writeUserState({ localFolders: folders });
      return sendJson(res, 200, scanLocalAudioFiles());
    }

    if (pathname === '/api/local/remove-folder' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const folderPath = String(body.folderPath || '').trim();
      const st = readUserState();
      const folders = (Array.isArray(st.localFolders) ? st.localFolders : []).filter(f => f !== folderPath);
      writeUserState({ localFolders: folders });
      return sendJson(res, 200, scanLocalAudioFiles());
    }

    if (pathname === '/api/local/upload' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const name = path.basename(String(body.name || 'track.mp3')).replace(/[<>:"/\\|?*]/g, '_');
      if (!LOCAL_AUDIO_EXT_RE.test(name)) return sendJson(res, 400, { error: 'Поддерживаются MP3, FLAC, WAV, OGG, M4A' });
      const b64 = String(body.dataBase64 || '').replace(/^data:[^;]+;base64,/, '');
      const buf = Buffer.from(b64, 'base64');
      if (!buf.length) return sendJson(res, 400, { error: 'Пустой файл' });
      fs.writeFileSync(path.join(LOCAL_DIR, name), buf);
      return sendJson(res, 200, scanLocalAudioFiles());
    }

    if (pathname === '/api/local/stream') {
      const reqPath = parsedUrl.searchParams.get('path') || '';
      const resolved = path.resolve(reqPath);
      const rLow = resolved.toLowerCase();
      const st = readUserState();
      const allowedRoots = [LOCAL_DIR, ...(Array.isArray(st.localFolders) ? st.localFolders : [])].map(r => path.resolve(r).toLowerCase());
      const isAllowed = allowedRoots.some(root => {
        const prefix = root.endsWith(path.sep) ? root : (root + path.sep);
        return rLow === root || rLow.startsWith(prefix);
      });
      if (!isAllowed || !LOCAL_AUDIO_EXT_RE.test(resolved)) {
        res.writeHead(403);
        return res.end('Forbidden');
      }
      const ext = path.extname(resolved).toLowerCase();
      return streamDiskFileWithRange(req, res, resolved, AUDIO_MIME_BY_EXT[ext] || 'audio/mpeg');
    }

    // Stage 3: Russian translation for Live Lyrics
    if (pathname === '/api/lyrics/translate' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const lines = Array.isArray(body.lines) ? body.lines.slice(0, 260) : [];
      const key = String(body.key || '');
      if (!lines.length) return sendJson(res, 200, { translations: [] });
      const translations = await translateLyricsLinesToRu(lines, key);
      return sendJson(res, 200, { translations });
    }

    // Stage 3: Search by Lyrics Line (lrclib -> resolved catalog tracks)
    if (pathname === '/api/search-lyrics') {
      const q = (parsedUrl.searchParams.get('q') || '').trim();
      if (q.length < 3) return sendJson(res, 200, { tracks: [] });
      const tracks = await net.swrGet(`search-lyrics:${normalizeText(q)}`, 1000 * 60 * 15, async () => {
        const r = await net.netFetch(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, {
          headers: { 'User-Agent': 'WEB-Player/3.0' },
          timeoutMs: 5500
        }).catch(() => null);
        if (!r || !r.ok) return [];
        const list = await r.json().catch(() => []);
        if (!Array.isArray(list) || !list.length) return [];

        const seenSig = new Set();
        const picked = [];
        for (const item of list) {
          const a = String(item.artistName || '').trim();
          const t = String(item.trackName || '').trim();
          const sig = `${normalizeText(a)}::${normalizeText(t)}`;
          if (!a || !t || seenSig.has(sig)) continue;
          seenSig.add(sig);
          picked.push({ artist: a, title: t, duration: Number(item.duration || 0) });
          if (picked.length >= 10) break;
        }

        const resolved = [];
        await Promise.allSettled(picked.map(async (p, idx) => {
          try {
            const dz = await net.netFetch(`https://api.deezer.com/search/track?q=${encodeURIComponent(`${p.artist} ${p.title}`)}&limit=3`, { timeoutMs: 3500 })
              .then(x => x.json()).catch(() => null);
            const m = (dz?.data || []).find(t => tokenOverlap(p.title, t.title || '') >= 0.5) || dz?.data?.[0];
            if (m && m.id) {
              resolved[idx] = {
                id: `dz:${m.id}`,
                rawId: String(m.id),
                source: 'spotify',
                title: m.title,
                artist: m.artist?.name || p.artist,
                artistId: m.artist?.id ? `dz:${m.artist.id}` : null,
                artwork: m.album?.cover_big || m.album?.cover_medium || m.artist?.picture_medium || '',
                duration: m.duration || p.duration || 0,
                previewUrl: m.preview || ''
              };
            }
          } catch {}
        }));
        return resolved.filter(Boolean);
      });
      net.warmCovers((tracks || []).map(t => t.artwork), 10);
      return sendJson(res, 200, { tracks: tracks || [] });
    }

    // Stage 3: Playlist Duplicate & Reupload Audit
    if (pathname === '/api/playlist/audit' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const tracks = Array.isArray(body.tracks) ? body.tracks.slice(0, 500) : [];
      const seen = new Map();
      const duplicates = [];
      const scCandidates = [];

      // Deduplicate keeping studio (non-sc) track over sc duplicate regardless of order
      tracks.forEach((t, idx) => {
        if (!t) return;
        const parsed = parseArtistTitleForAudio(t.artist || '', t.title || '');
        const sig = `${normalizeText(parsed.artist)}::${normalizeText(parsed.title || t.title)}`;
        if (!sig || sig === '::') return;
        const isSc = String(t.id || '').startsWith('sc:');
        if (seen.has(sig)) {
          const prevIdx = seen.get(sig);
          const prevTrack = tracks[prevIdx];
          const prevIsSc = String(prevTrack?.id || '').startsWith('sc:');
          if (prevIsSc && !isSc) {
            // Keep newer studio track and mark earlier SC copy as duplicate
            seen.set(sig, idx);
            duplicates.push({ index: prevIdx, keepIndex: idx, track: prevTrack, reason: 'Дубликат (SC)' });
          } else {
            duplicates.push({ index: idx, keepIndex: prevIdx, track: t, reason: 'Дубликат' });
          }
        } else {
          seen.set(sig, idx);
        }
      });

      const dupSet = new Set(duplicates.map(d => d.index));
      tracks.forEach((t, idx) => {
        if (!t || dupSet.has(idx)) return;
        if (String(t.id || '').startsWith('sc:')) scCandidates.push({ index: idx, track: t });
      });

      // Check up to 18 SoundCloud tracks in parallel for clean studio upgrades
      const upgrades = [];
      await Promise.allSettled(scCandidates.slice(0, 18).map(async (item) => {
        const analog = await findCleanStudioAnalog({
          artist: item.track.artist,
          title: item.track.title,
          duration: item.track.duration
        }).catch(() => null);
        if (analog) {
          upgrades.push({ index: item.index, original: item.track, replacement: analog });
        }
      }));
      upgrades.sort((a, b) => a.index - b.index);
      return sendJson(res, 200, { duplicates, upgrades });
    }

    // Stage 3: Smart Auto-Mixes & Fresh Releases
    if (pathname === '/api/smart-mixes') {
      const data = await buildSmartMixes();
      return sendJson(res, 200, data);
    }

    // Stage 4: WEB Wrapped Stats (week | month | year)
    if (pathname === '/api/wrapped') {
      const range = parsedUrl.searchParams.get('range') || 'month';
      const validRange = range === 'week' || range === 'year' ? range : 'month';
      return sendJson(res, 200, buildWrappedStats(validRange));
    }

    // Stage 4: Compact Friend Playlist Share Code Encode / Decode (WEBPL1:...)
    if (pathname === '/api/playlist/encode' && req.method === 'POST') {
      const zlib = require('zlib');
      const body = await readJsonBody(req);
      const pl = body.playlist;
      if (!pl || !Array.isArray(pl.tracks)) return sendJson(res, 400, { error: 'Invalid playlist' });
      const compact = {
        v: 1,
        n: String(pl.name || 'Плейлист').slice(0, 60),
        t: pl.tracks.slice(0, 180).map(t => [
          t.id || '',
          t.source || 'spotify',
          (t.title || '').slice(0, 80),
          (t.artist || '').slice(0, 60),
          t.artistId || '',
          t.artwork || '',
          Number(t.duration || 0)
        ])
      };
      const gz = zlib.deflateRawSync(Buffer.from(JSON.stringify(compact), 'utf8'));
      return sendJson(res, 200, { code: 'WEBPL1:' + gz.toString('base64url') });
    }

    if (pathname === '/api/playlist/decode' && req.method === 'POST') {
      const zlib = require('zlib');
      const body = await readJsonBody(req);
      const raw = String(body.code || '').trim();
      if (!raw.startsWith('WEBPL1:')) return sendJson(res, 400, { error: 'Неверный формат кода плейлиста' });
      try {
        const buf = Buffer.from(raw.slice(7), 'base64url');
        if (buf.length > 512 * 1024) return sendJson(res, 413, { error: 'Код плейлиста слишком большой' });
        const json = JSON.parse(zlib.inflateRawSync(buf, { maxOutputLength: 2 * 1024 * 1024 }).toString('utf8'));
        const tracks = (Array.isArray(json.t) ? json.t : []).map(arr => ({
          id: String(arr[0] || ''),
          rawId: String(arr[0] || '').split(':')[1] || '',
          source: String(arr[1] || 'spotify'),
          title: String(arr[2] || 'Трек'),
          artist: String(arr[3] || 'Артист'),
          artistId: arr[4] || null,
          artwork: String(arr[5] || ''),
          duration: Number(arr[6] || 0)
        })).filter(t => t.id && t.title);
        return sendJson(res, 200, { name: String(json.n || 'Плейлист друга'), tracks });
      } catch {
        return sendJson(res, 400, { error: 'Повреждённый код плейлиста' });
      }
    }

    // Album / EP Tracklist
    if (pathname === '/api/album') {
      const id = parsedUrl.searchParams.get('id') || '';
      const data = await net.swrGet(`album:${id}`, 1000 * 60 * 30, () => getAlbumDetails(id));
      if (!data) return sendJson(res, 404, { error: 'Альбом не найден' });
      net.warmCovers([data.album?.cover, ...(data.tracks || []).map(t => t.artwork)], 16);
      return sendJson(res, 200, data);
    }

    // Cross-platform Artist lookup (SoundCloud <-> Official Deezer/Spotify) & fast Artist Mini Preview
    if (pathname === '/api/artist-alt') {
      const name = (parsedUrl.searchParams.get('name') || '').trim();
      const from = (parsedUrl.searchParams.get('from') || '').trim().toLowerCase();
      const cleanQuery = name.split(/[,&]|(?:\s+(?:feat\.?|ft\.?)\s+)/i)[0].trim();
      const normKey = normalizeText(cleanQuery);
      if (!normKey) return sendJson(res, 200, { alt: null });

      const alt = await net.swrGet(`artist-alt:v3:${from}:${normKey}`, 1000 * 60 * 30, async () => {
        if (from === 'soundcloud') {
          const d = await net.netFetch(`https://api.deezer.com/search/artist?q=${encodeURIComponent(cleanQuery)}&limit=10`, { timeoutMs: 4500 }).then(r => r.json()).catch(() => null);
          const list = d?.data || [];
          const match = list.find(a => normalizeText(a.name) === normKey)
            || list.find(a => normalizeText(a.name).replace(/\s+/g, '') === normKey.replace(/\s+/g, ''));
          if (!match) return null;
          return {
            id: `dz:${match.id}`,
            source: 'spotify',
            name: match.name,
            avatar: match.picture_big || match.picture_medium || '',
            followers: Number(match.nb_fan || 0)
          };
        } else {
          const sc = await scFetchJson(`https://api-v2.soundcloud.com/search/users?q=${encodeURIComponent(cleanQuery)}&limit=20`).catch(() => null);
          const normCompact = normKey.replace(/\s+/g, '');
          const candidates = (sc?.collection || []).filter(u => {
            const un = normalizeText(u.username || '');
            const fn = normalizeText(u.full_name || '');
            const pm = normalizeText(u.permalink || '').replace(/\s+/g, '');
            return un === normKey || fn === normKey || un.replace(/\s+/g, '') === normCompact || pm === normCompact;
          });
          candidates.sort((a, b) => Number(b.followers_count || 0) - Number(a.followers_count || 0));
          const best = candidates[0];
          if (!best || Number(best.followers_count || 0) < 150) return null;
          return normalizeScUser(best);
        }
      });
      return sendJson(res, 200, { alt: alt || null });
    }

    if (pathname === '/api/artist-preview') {
      const id = (parsedUrl.searchParams.get('id') || '').trim();
      const name = (parsedUrl.searchParams.get('name') || '').trim();
      const key = id || normalizeText(name);
      if (!key) return sendJson(res, 200, { artist: null });

      const artist = await net.swrGet(`artist-prev:${key}`, 1000 * 60 * 30, async () => {
        const [prefix, rawId] = id.split(':');
        if (prefix === 'dz' && rawId) {
          const a = await net.netFetch(`https://api.deezer.com/artist/${encodeURIComponent(rawId)}`, { timeoutMs: 3500 }).then(r => r.json()).catch(() => null);
          if (a && a.id) return { id: `dz:${a.id}`, source: 'spotify', name: a.name, avatar: a.picture_big || a.picture_medium || '', followers: Number(a.nb_fan || 0) };
        }
        if (prefix === 'sc' && rawId) {
          const u = await scFetchJson(`https://api-v2.soundcloud.com/users/${encodeURIComponent(rawId)}`).catch(() => null);
          if (u && u.id) return normalizeScUser(u);
        }
        if (name) {
          const cleanName = name.split(/[,&]|\bfeat\.?\b|\bft\.?\b/i)[0].trim();
          const normKey = normalizeText(cleanName);
          const d = await net.netFetch(`https://api.deezer.com/search/artist?q=${encodeURIComponent(cleanName)}&limit=5`, { timeoutMs: 3500 }).then(r => r.json()).catch(() => null);
          const m = (d?.data || []).find(a => normalizeText(a.name) === normKey) || d?.data?.[0];
          if (m && m.id) return { id: `dz:${m.id}`, source: 'spotify', name: m.name, avatar: m.picture_big || m.picture_medium || '', followers: Number(m.nb_fan || 0) };
        }
        return null;
      });
      return sendJson(res, 200, { artist: artist || null });
    }

    if (pathname === '/api/artist') {
      const id = parsedUrl.searchParams.get('id') || '';
      const [prefix, rawId] = id.split(':');
      if (!rawId) return sendJson(res, 400, { error: 'Invalid artist id' });

      const data = await net.swrGet(`artist:v2:${id}`, 1000 * 60 * 20, async () => {
        if (prefix === 'sc') {
          const [user, tracksData, albumsData] = await Promise.all([
            scFetchJson(`https://api-v2.soundcloud.com/users/${encodeURIComponent(rawId)}`),
            scFetchJson(`https://api-v2.soundcloud.com/users/${encodeURIComponent(rawId)}/tracks?limit=40`),
            scFetchJson(`https://api-v2.soundcloud.com/users/${encodeURIComponent(rawId)}/albums?limit=16`).catch(() => ({ collection: [] }))
          ]);
          const albums = (albumsData.collection || []).map(p => ({
            id: `scpl:${p.id}`,
            rawId: String(p.id),
            source: 'soundcloud',
            title: p.title || 'Альбом',
            cover: normalizeScArtwork(p.artwork_url || p.tracks?.[0]?.artwork_url || ''),
            year: String(p.release_date || p.created_at || '').slice(0, 4),
            type: p.is_album ? 'album' : 'ep'
          }));
          return { artist: normalizeScUser(user), tracks: (tracksData.collection || []).map(normalizeScTrack), albums };
        }
        if (prefix === 'sp') {
          const entity = await fetchSpotifyEmbed('artist', rawId);
          const norm = normalizeSpotifyEntity('artist', entity);
          return { artist: norm.artist, tracks: norm.tracks, albums: [] };
        }
        if (prefix === 'dz') {
          return getCatalogArtist(rawId);
        }
        if (prefix === 'ytm') {
          const r = await getYtmArtist(rawId);
          return r ? { ...r, albums: [] } : null;
        }
        return null;
      });
      if (!data) return sendJson(res, 400, { error: 'Unsupported artist prefix' });
      net.warmCovers([data.artist?.avatar, ...(data.tracks || []).map(t => t.artwork), ...(data.albums || []).map(a => a.cover)], 20);
      return sendJson(res, 200, data);
    }

    // Bulletproof multi-source audio resolver (0ms offline & local hit -> cached stream -> SoundCloud/YouTube/Relay)
    if (pathname === '/api/stream-info') {
      const reqId = parsedUrl.searchParams.get('id') || '';
      const localPathParam = parsedUrl.searchParams.get('localPath') || '';
      if (reqId.startsWith('local:') && localPathParam) {
        return sendJson(res, 200, {
          url: `/api/local/stream?path=${encodeURIComponent(localPathParam)}`,
          protocol: 'progressive',
          source: 'local',
          offline: true
        });
      }
      const offlineHit = getOfflineEntryPath(reqId);
      if (offlineHit) {
        return sendJson(res, 200, {
          url: `/api/offline/file/${encodeURIComponent(reqId)}`,
          protocol: 'progressive',
          source: 'offline',
          offline: true
        });
      }
      const result = await resolveTrackStream({
        id: reqId,
        artist: parsedUrl.searchParams.get('artist') || '',
        title: parsedUrl.searchParams.get('title') || '',
        duration: Number(parsedUrl.searchParams.get('duration') || 0),
        preview: parsedUrl.searchParams.get('preview') || '',
        permalink: parsedUrl.searchParams.get('permalink') || '',
        forceFallback: parsedUrl.searchParams.get('fallback') === '1',
        noSwap: parsedUrl.searchParams.get('noSwap') === '1',
        failedVia: parsedUrl.searchParams.get('failedVia') || '',
        excludeScId: parsedUrl.searchParams.get('excludeScId') || ''
      });

      if (!result) return sendJson(res, 404, { error: 'Аудиопоток не найден' });
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/hls') {
      const target = parsedUrl.searchParams.get('url');
      if (!target || !isAllowedMediaProxyUrl(target)) return sendJson(res, 400, { error: 'Invalid url' });
      const hlsData = await fetchAndRewriteHls(target);
      if (hlsData.errorStatus) {
        res.writeHead(hlsData.errorStatus);
        return res.end('Upstream HLS error');
      }
      res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' });
      return res.end(hlsData.rewritten);
    }

    if (pathname === '/api/proxy') {
      const target = parsedUrl.searchParams.get('url');
      if (!target || !isAllowedMediaProxyUrl(target)) return sendJson(res, 400, { error: 'Invalid url' });

      const isGoogleVideo = /googlevideo\.com/i.test(target);
      const isIosGv = isGoogleVideo && /[?&]c=IOS\b/i.test(target);
      const isVrGv = isGoogleVideo && /[?&]c=ANDROID_VR\b/i.test(target);
      const headers = {
        'User-Agent': isIosGv
          ? 'com.google.ios.youtube/19.29.1 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X;)'
          : isVrGv
            ? 'com.google.android.apps.youtube.vr.oculus/1.56.21 (Linux; U; Android 12; en_US; Quest 3; Build/SQ3A.220605.009.A1) gzip'
            : UA
      };

      // googlevideo.com rejects open-ended "bytes=0-" with 403! Bound it to 1MB chunks capped at clen-1.
      let rangeHeader = req.headers.range || '';
      let effectiveRange = '';
      if (isGoogleVideo) {
        const clenMatch = target.match(/[?&]clen=(\d+)/);
        const totalBytes = clenMatch ? Number(clenMatch[1]) : 0;
        const m = rangeHeader.match(/bytes=(\d+)-(\d*)/);
        const start = m ? Number(m[1]) : 0;
        let end = m && m[2] ? Number(m[2]) : start + 1048575;
        if (totalBytes > 0) end = Math.min(end, totalBytes - 1);
        effectiveRange = `bytes=${start}-${end}`;
        headers['Range'] = effectiveRange;
      } else if (rangeHeader) {
        effectiveRange = rangeHeader;
        headers['Range'] = effectiveRange;
      }

      // Instant <1ms RAM hit for prefetched HLS init/audio segments & progressive head chunks!
      const ramKey = `${target}::${effectiveRange}`;
      const ramHit = getSegRam(ramKey);
      if (ramHit) {
        res.writeHead(ramHit.status, ramHit.headers);
        return res.end(ramHit.buf);
      }

      const controller = new AbortController();
      req.on('close', () => controller.abort());

      const upstream = await net.netFetch(target, { headers, signal: controller.signal, streamBody: true, timeoutMs: 15000 });
      const outHeaders = {
        'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream',
        'Accept-Ranges': 'bytes',
        'Cache-Control': (upstream.status === 200 || upstream.status === 206) ? 'public, max-age=3600' : 'no-store'
      };
      if (upstream.headers.get('content-length')) outHeaders['Content-Length'] = upstream.headers.get('content-length');
      if (upstream.headers.get('content-range')) outHeaders['Content-Range'] = upstream.headers.get('content-range');

      res.writeHead(upstream.status, outHeaders);
      if (!upstream.body) return res.end();
      const reader = upstream.body.getReader();
      const clNum = Number(upstream.headers.get('content-length') || 0);
      const shouldCache = (upstream.status === 200 || upstream.status === 206) && clNum > 0 && clNum <= 2 * 1024 * 1024;
      const teeChunks = shouldCache ? [] : null;
      let completed = false;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) { completed = true; break; }
          if (res.writableEnded) break;
          const chunk = Buffer.from(value);
          if (teeChunks) teeChunks.push(chunk);
          res.write(chunk);
        }
        if (completed && teeChunks && teeChunks.length) {
          putSegRam(ramKey, { buf: Buffer.concat(teeChunks), status: upstream.status, headers: outHeaders, at: Date.now() });
        }
      } catch {
        // client aborted seek/skip
      } finally {
        if (!res.writableEnded) res.end();
      }
      return;
    }

    return false;
  };
}

module.exports = { createApiRouter };
