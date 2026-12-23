'use strict';

const { URL } = require('url');

function createCatalog({ net, youtube, soundcloud, stateStore, textMatch, tasteMeta = null, vibeEngine = null }) {
  const { getYt } = youtube;
  const {
    scFetchJson,
    normalizeScArtwork,
    normalizeScTrack,
    normalizeScUser,
    hydrateScPlaylistTracks
  } = soundcloud;
  const { readUserState } = stateStore;
  const { normalizeText, tokenOverlap, parseArtistTitleForAudio } = textMatch;

async function importPlaylistFromUrl(rawUrl) {
  const input = String(rawUrl || '').trim();
  if (!input) throw new Error('Вставь ссылку на плейлист Spotify или SoundCloud');

  // 1. Spotify Playlist / Album (zero API keys, works over Cloudflare Relay!)
  const spRef = parseSpotifyUrl(input);
  if (spRef) {
    if (spRef.type !== 'playlist' && spRef.type !== 'album' && spRef.type !== 'artist') {
      throw new Error('Нужна ссылка на плейлист или альбом Spotify');
    }
    const entity = await fetchSpotifyEmbed(spRef.type, spRef.id);
    const norm = normalizeSpotifyEntity(spRef.type, entity);
    if (!norm.tracks?.length) throw new Error('В этом плейлисте Spotify нет доступных треков');
    if (spRef.type === 'playlist' || spRef.type === 'artist') {
      await hydrateSpotifyTrackCovers(norm.tracks, norm.cover || '');
    }
    const cover = norm.cover || norm.tracks.find(t => t.artwork)?.artwork || '';
    net.warmCovers([cover, ...norm.tracks.map(t => t.artwork)], 24);
    return {
      source: 'spotify',
      name: norm.title || 'Spotify Плейлист',
      cover,
      tracks: norm.tracks
    };
  }

  // 2. SoundCloud Playlist / Set / Likes / Shortlink (on.soundcloud.com)
  if (/^https?:\/\/(?:[\w-]+\.)?soundcloud\.com\//i.test(input)) {
    let targetUrl = input;
    // Resolve on.soundcloud.com mobile shortlinks to canonical soundcloud.com URL
    if (/^https?:\/\/on\.soundcloud\.com\//i.test(targetUrl)) {
      try {
        const r = await net.netFetch(targetUrl, { timeoutMs: 6000 });
        if (r.url && /soundcloud\.com\//i.test(r.url) && !/on\.soundcloud\.com/i.test(r.url)) {
          targetUrl = r.url;
        } else {
          const html = await r.text();
          const m = html.match(/https:\/\/soundcloud\.com\/[a-zA-Z0-9_/-]+/);
          if (m) targetUrl = m[0];
        }
      } catch {}
    }

    const resolved = await scFetchJson(`https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(targetUrl)}`);
    if (resolved?.kind === 'playlist' || resolved?.kind === 'system-playlist') {
      const tracks = await hydrateScPlaylistTracks(resolved.tracks || []);
      if (!tracks.length) throw new Error('В этом плейлисте SoundCloud нет доступных треков');
      const cover = normalizeScArtwork(resolved.artwork_url || tracks[0]?.artwork || '');
      net.warmCovers([cover, ...tracks.map(t => t.artwork)], 16);
      return {
        source: 'soundcloud',
        name: resolved.title || 'SoundCloud Плейлист',
        cover,
        tracks
      };
    }
    if (resolved?.kind === 'user') {
      // Allow importing a SoundCloud artist's tracks or likes directly as a playlist!
      const isLikes = /\/likes\/?(\?.*)?$/i.test(targetUrl);
      const endpoint = isLikes
        ? `https://api-v2.soundcloud.com/users/${resolved.id}/track_likes?limit=80`
        : `https://api-v2.soundcloud.com/users/${resolved.id}/tracks?limit=80`;
      const data = await scFetchJson(endpoint);
      const rawItems = (data.collection || []).map(x => (isLikes ? x.track : x)).filter(Boolean);
      const tracks = await hydrateScPlaylistTracks(rawItems);
      if (!tracks.length) throw new Error('Не найдено треков по этой ссылке SoundCloud');
      const cover = normalizeScArtwork(resolved.avatar_url || tracks[0]?.artwork || '');
      net.warmCovers([cover, ...tracks.map(t => t.artwork)], 16);
      return {
        source: 'soundcloud',
        name: isLikes ? `${resolved.username} · Лайки` : resolved.username,
        cover,
        tracks
      };
    }
    throw new Error('Ссылка ведёт не на плейлист SoundCloud');
  }

  throw new Error('Поддерживаются ссылки Spotify и SoundCloud');
}

// --- Spotify embed parser (no API keys) ---
function parseSpotifyUrl(input) {
  const m = input.match(/open\.spotify\.com\/(?:intl-[a-z]+\/)?(track|artist|album|playlist)\/([a-zA-Z0-9]+)/);
  if (m) return { type: m[1], id: m[2] };
  const uri = input.match(/spotify:(track|artist|album|playlist):([a-zA-Z0-9]+)/);
  if (uri) return { type: uri[1], id: uri[2] };
  return null;
}

async function fetchSpotifyEmbed(type, id) {
  const res = await net.netFetch(`https://open.spotify.com/embed/${type}/${id}`, { timeoutMs: 5000 });
  if (!res.ok) throw new Error(`Spotify embed HTTP ${res.status}`);
  const html = await res.text();
  const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!match) throw new Error('Spotify embed data not found');
  const nextData = JSON.parse(match[1]);
  const entity = nextData?.props?.pageProps?.state?.data?.entity;
  if (!entity) throw new Error('Spotify entity missing');
  return entity;
}

function getSpotifyImage(entity) {
  const candidates = [
    ...(Array.isArray(entity?.visualIdentity?.image) ? entity.visualIdentity.image : []),
    ...(Array.isArray(entity?.coverArt?.sources) ? entity.coverArt.sources : []),
    ...(Array.isArray(entity?.images) ? entity.images : [])
  ].filter(img => img && typeof img.url === 'string' && /^https?:\/\//i.test(img.url));
  if (!candidates.length) return '';
  candidates.sort((a, b) => Number(b.maxWidth || b.width || 0) - Number(a.maxWidth || a.width || 0));
  return candidates[0].url;
}

// Fast bounded-concurrency per-track cover hydration for Spotify playlists (oEmbed -> Deezer fallback -> playlist cover)
const spotifyTrackCoverCache = new Map();

function putTrackCoverCache(key, url) {
  if (!key || !url) return;
  if (spotifyTrackCoverCache.size > 1500) {
    spotifyTrackCoverCache.delete(spotifyTrackCoverCache.keys().next().value);
  }
  spotifyTrackCoverCache.set(key, url);
}

async function resolveIndividualTrackCover(track, fallbackCover = '') {
  if (!track) return fallbackCover;
  const rawId = String(track.rawId || String(track.id || '').replace(/^sp:/, '')).trim();
  const isSpotifyTrackId = /^[a-zA-Z0-9]{22}$/.test(rawId);
  const cacheKey = isSpotifyTrackId
    ? `sp:${rawId}`
    : `q:${normalizeText(track.artist || '')}::${normalizeText(track.title || '')}`;

  if (spotifyTrackCoverCache.has(cacheKey)) {
    return spotifyTrackCoverCache.get(cacheKey);
  }

  // 1. Primary: Spotify oEmbed gives exact native hi-res track thumbnail without API keys
  if (isSpotifyTrackId) {
    try {
      const r = await net.netFetch(
        `https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/track/${rawId}`)}`,
        { timeoutMs: 3600 }
      );
      if (r.ok) {
        const d = await r.json();
        const thumb = typeof d?.thumbnail_url === 'string' ? d.thumbnail_url.trim() : '';
        if (/^https?:\/\//i.test(thumb)) {
          putTrackCoverCache(cacheKey, thumb);
          return thumb;
        }
      }
    } catch {}
  }

  // 2. Fallback: Deezer track search by artist + title
  const parsed = parseArtistTitleForAudio(track.artist || '', track.title || '');
  const q = `${parsed.artist || track.artist || ''} ${parsed.title || track.title || ''}`.trim();
  if (q.length >= 2) {
    try {
      const r = await net.netFetch(
        `https://api.deezer.com/search/track?q=${encodeURIComponent(q)}&limit=3`,
        { timeoutMs: 3200 }
      );
      if (r.ok) {
        const d = await r.json();
        const list = Array.isArray(d?.data) ? d.data : [];
        const match = list.find(t => tokenOverlap(parsed.title || track.title || '', t.title || '') >= 0.45) || list[0];
        const cov = match?.album?.cover_big || match?.album?.cover_medium || match?.artist?.picture_big || '';
        if (/^https?:\/\//i.test(cov)) {
          putTrackCoverCache(cacheKey, cov);
          return cov;
        }
      }
    } catch {}
  }

  return fallbackCover || track.artwork || '';
}

async function hydrateSpotifyTrackCovers(tracks = [], fallbackCover = '', opts = {}) {
  if (!Array.isArray(tracks) || !tracks.length) return tracks;
  const concurrency = Math.max(1, Math.min(8, Number(opts.concurrency || 6)));
  const maxTracks = Math.min(tracks.length, Number(opts.maxTracks || 100));
  const deadline = Date.now() + Number(opts.budgetMs || 14000);
  let cursor = 0;

  const worker = async () => {
    while (cursor < maxTracks && Date.now() < deadline) {
      const i = cursor++;
      const t = tracks[i];
      if (!t) continue;
      // Skip if track already has a distinct non-playlist cover (unless force=true)
      if (!opts.force && t.artwork && fallbackCover && t.artwork !== fallbackCover) continue;
      const art = await resolveIndividualTrackCover(t, fallbackCover).catch(() => fallbackCover);
      if (art) t.artwork = art;
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, maxTracks) }, worker));
  return tracks;
}

function normalizeSpotifyEntity(type, entity) {
  const cover = getSpotifyImage(entity);
  if (type === 'track') {
    const primaryArtist = entity.artists?.[0];
    const artistNames = (entity.artists || []).map(a => a.name).join(', ') || 'Unknown';
    return {
      kind: 'track',
      title: entity.name,
      cover,
      tracks: [{
        id: `sp:${entity.id}`,
        rawId: entity.id,
        source: 'spotify',
        title: entity.name,
        artist: artistNames,
        artistId: primaryArtist?.uri ? `sp:${primaryArtist.uri.split(':').pop()}` : null,
        artwork: cover,
        duration: Math.round((entity.duration || 0) / 1000),
        previewUrl: entity.audioPreview?.url || ''
      }]
    };
  }

  const tracks = (entity.trackList || []).map((t, idx) => {
    const tid = t.uri ? t.uri.split(':').pop() : `${entity.id}_${idx}`;
    return {
      id: `sp:${tid}`,
      rawId: tid,
      source: 'spotify',
      title: t.title || 'Untitled',
      artist: t.subtitle || (type === 'artist' ? entity.name : 'Unknown'),
      artistId: type === 'artist' ? `sp:${entity.id}` : null,
      artwork: cover,
      duration: Math.round((t.duration || 0) / 1000),
      previewUrl: t.audioPreview?.url || ''
    };
  });

  return {
    kind: type,
    title: entity.name || entity.title || 'Spotify',
    cover,
    artist: type === 'artist' ? {
      id: `sp:${entity.id}`,
      rawId: entity.id,
      source: 'spotify',
      name: entity.name,
      avatar: cover
    } : null,
    tracks
  };
}

function upgradeYtmThumb(url) {
  if (!url) return '';
  return String(url).replace(/=w\d+-h\d+[^&]*/i, '=w544-h544-l90-rj');
}

function parseYtmSubs(str) {
  const m = String(str || '').match(/([\d.]+)\s*([KMB])?/i);
  if (!m) return 5000;
  const num = parseFloat(m[1]) || 0;
  const mul = m[2]?.toUpperCase() === 'M' ? 1e6 : m[2]?.toUpperCase() === 'K' ? 1e3 : m[2]?.toUpperCase() === 'B' ? 1e9 : 1;
  return Math.round(num * mul);
}

// --- Open Catalog Search (Spotify tab: Deezer + YouTube Music merged when YT is reachable) ---
async function searchCatalog(query) {
  const ytEnabled = typeof net.isYoutubeAvailable === 'function' ? net.isYoutubeAvailable() : true;
  const ytmPromise = ytEnabled
    ? Promise.race([
        getYt().then(async (yt) => {
          const [songsRes, artistsRes] = await Promise.all([
            yt.music.search(query, { type: 'song' }).catch(() => null),
            yt.music.search(query, { type: 'artist' }).catch(() => null)
          ]);
          return { songsRes, artistsRes };
        }).catch(() => ({ songsRes: null, artistsRes: null })),
        new Promise(resolve => setTimeout(() => resolve({ songsRes: null, artistsRes: null }), 4500))
      ])
    : Promise.resolve({ songsRes: null, artistsRes: null });

  const [tracksRes, artistsRes, ytm] = await Promise.all([
    net.netFetch(`https://api.deezer.com/search/track?q=${encodeURIComponent(query)}&limit=20`, { timeoutMs: 4500 }).then(r => r.json()).catch(() => ({ data: [] })),
    net.netFetch(`https://api.deezer.com/search/artist?q=${encodeURIComponent(query)}&limit=10`, { timeoutMs: 4500 }).then(r => r.json()).catch(() => ({ data: [] })),
    ytmPromise
  ]);

  const dzTracks = (tracksRes.data || []).map(t => ({
    id: `dz:${t.id}`,
    rawId: String(t.id),
    source: 'spotify',
    title: t.title,
    artist: t.artist?.name || 'Unknown',
    artistId: t.artist?.id ? `dz:${t.artist.id}` : null,
    artwork: t.album?.cover_big || t.album?.cover_medium || t.artist?.picture_medium || '',
    duration: t.duration || 0,
    previewUrl: t.preview || ''
  }));

  const ytmTracks = (ytm.songsRes?.songs?.contents || []).slice(0, 18)
    .filter(s => s?.id && s?.title)
    .map(s => {
      const firstArtist = s.artists?.[0];
      const artistStr = (s.artists || []).map(a => a.name).filter(Boolean).join(', ') || 'Unknown';
      const thumb = upgradeYtmThumb(s.thumbnails?.[s.thumbnails.length - 1]?.url || s.thumbnails?.[0]?.url || '');
      return {
        id: `yt:${s.id}`,
        rawId: String(s.id),
        source: 'spotify',
        title: s.title,
        artist: artistStr,
        artistId: firstArtist?.channel_id ? `ytm:${firstArtist.channel_id}` : null,
        artwork: thumb,
        duration: s.duration?.seconds || 0,
        previewUrl: ''
      };
    });

  // Merge Deezer + YTM tracks with clean deduplication (artist + title)
  const seenTracks = new Set();
  const tracks = [];
  for (const t of [...dzTracks, ...ytmTracks]) {
    const sig = `${normalizeText(t.artist)}::${normalizeText(t.title)}`;
    if (!sig || seenTracks.has(sig)) continue;
    seenTracks.add(sig);
    tracks.push(t);
    if (tracks.length >= 28) break;
  }

  const rawDzArtists = (artistsRes.data || []).map(a => ({
    id: `dz:${a.id}`,
    rawId: String(a.id),
    source: 'spotify',
    name: a.name,
    avatar: a.picture_big || a.picture_medium || '',
    followers: a.nb_fan || 0
  }));
  const filteredDzArtists = rawDzArtists.filter(a => a.followers >= 1000);
  const cleanDzArtists = (filteredDzArtists.length
    ? filteredDzArtists
    : rawDzArtists.filter(a => a.followers >= 200 || normalizeText(a.name) === normalizeText(query)));

  const ytmArtists = (ytm.artistsRes?.artists?.contents || []).slice(0, 8)
    .filter(a => a?.id && a?.name)
    .map(a => ({
      id: `ytm:${a.id}`,
      rawId: String(a.id),
      source: 'spotify',
      name: a.name,
      avatar: upgradeYtmThumb(a.thumbnails?.[a.thumbnails.length - 1]?.url || a.thumbnails?.[0]?.url || ''),
      followers: parseYtmSubs(a.subscribers)
    }));

  const seenArtists = new Set();
  const artists = [];
  for (const a of [...cleanDzArtists, ...ytmArtists]) {
    const k = normalizeText(a.name);
    if (!k || seenArtists.has(k)) continue;
    seenArtists.add(k);
    artists.push(a);
    if (artists.length >= 10) break;
  }

  return { tracks, artists };
}

async function getYtmArtist(channelId) {
  const yt = await getYt();
  const a = await yt.music.getArtist(channelId);
  const name = a?.header?.title?.text || 'Artist';
  const thumbs = a?.header?.thumbnail?.contents || a?.header?.foreground_thumbnail?.contents || [];
  const avatar = upgradeYtmThumb(thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || '');
  const tracks = [];
  for (const sec of (a?.sections || [])) {
    for (const item of (sec?.contents || [])) {
      if (!item?.id || !item?.title) continue;
      const artistStr = (item.artists || []).map(x => x.name).filter(Boolean).join(', ') || name;
      const tThumbs = item.thumbnails || item.thumbnail?.contents || [];
      tracks.push({
        id: `yt:${item.id}`,
        rawId: String(item.id),
        source: 'spotify',
        title: item.title,
        artist: artistStr,
        artistId: `ytm:${channelId}`,
        artwork: upgradeYtmThumb(tThumbs[tThumbs.length - 1]?.url || tThumbs[0]?.url || avatar),
        duration: item.duration?.seconds || 0,
        previewUrl: ''
      });
    }
  }
  return {
    artist: {
      id: `ytm:${channelId}`,
      rawId: String(channelId),
      source: 'spotify',
      name,
      avatar,
      followers: parseYtmSubs(a?.header?.subscription_button?.subscribe_accessibility_label || '')
    },
    tracks: tracks.slice(0, 35)
  };
}

async function getCatalogArtist(dzArtistId) {
  const [artist, top, albumsRes] = await Promise.all([
    net.netFetch(`https://api.deezer.com/artist/${encodeURIComponent(dzArtistId)}`, { timeoutMs: 5000 }).then(r => r.json()),
    net.netFetch(`https://api.deezer.com/artist/${encodeURIComponent(dzArtistId)}/top?limit=40`, { timeoutMs: 5000 }).then(r => r.json()),
    net.netFetch(`https://api.deezer.com/artist/${encodeURIComponent(dzArtistId)}/albums?limit=32`, { timeoutMs: 5000 }).then(r => r.json()).catch(() => ({ data: [] }))
  ]);

  const seenAlb = new Set();
  const albums = (albumsRes.data || [])
    .filter(a => {
      if (!a || !a.id || !a.title) return false;
      const key = `${a.title.toLowerCase()}::${a.record_type || ''}`;
      if (seenAlb.has(key)) return false;
      seenAlb.add(key);
      return true;
    })
    .sort((a, b) => String(b.release_date || '').localeCompare(String(a.release_date || '')))
    .map(a => ({
      id: `dzalb:${a.id}`,
      rawId: String(a.id),
      source: 'spotify',
      title: a.title,
      cover: a.cover_big || a.cover_medium || '',
      year: String(a.release_date || '').slice(0, 4),
      type: a.record_type || 'album'
    }));

  return {
    artist: {
      id: `dz:${artist.id}`,
      rawId: String(artist.id),
      source: 'spotify',
      name: artist.name,
      avatar: artist.picture_big || artist.picture_medium || '',
      followers: artist.nb_fan || 0
    },
    tracks: (top.data || []).map(t => ({
      id: `dz:${t.id}`,
      rawId: String(t.id),
      source: 'spotify',
      title: t.title,
      artist: t.artist?.name || artist.name,
      artistId: `dz:${artist.id}`,
      artwork: t.album?.cover_big || t.album?.cover_medium || artist.picture_medium || '',
      duration: t.duration || 0,
      previewUrl: t.preview || ''
    })),
    albums
  };
}

async function getAlbumDetails(albumId) {
  const [prefix, rawId] = String(albumId || '').split(':');
  if (!rawId) return null;

  if (prefix === 'dzalb') {
    const alb = await net.netFetch(`https://api.deezer.com/album/${encodeURIComponent(rawId)}`, { timeoutMs: 5000 }).then(r => r.json());
    if (!alb || alb.error) return null;
    const cover = alb.cover_big || alb.cover_medium || '';
    const tracks = (alb.tracks?.data || []).map(t => ({
      id: `dz:${t.id}`,
      rawId: String(t.id),
      source: 'spotify',
      title: t.title,
      artist: t.artist?.name || alb.artist?.name || 'Unknown',
      artistId: t.artist?.id ? `dz:${t.artist.id}` : (alb.artist?.id ? `dz:${alb.artist.id}` : null),
      artwork: cover,
      duration: t.duration || 0,
      previewUrl: t.preview || ''
    }));
    return {
      album: {
        id: `dzalb:${alb.id}`,
        title: alb.title,
        artist: alb.artist?.name || '',
        artistId: alb.artist?.id ? `dz:${alb.artist.id}` : null,
        cover,
        year: String(alb.release_date || '').slice(0, 4),
        type: alb.record_type || 'album'
      },
      tracks
    };
  }

  if (prefix === 'scpl') {
    const pl = await scFetchJson(`https://api-v2.soundcloud.com/playlists/${encodeURIComponent(rawId)}`);
    if (!pl || !pl.id) return null;
    const tracks = await hydrateScPlaylistTracks(pl.tracks || []);
    const cover = normalizeScArtwork(pl.artwork_url || tracks[0]?.artwork || '');
    return {
      album: {
        id: `scpl:${pl.id}`,
        title: pl.title || 'Альбом',
        artist: pl.user?.username || '',
        artistId: pl.user?.id ? `sc:${pl.user.id}` : null,
        cover,
        year: String(pl.release_date || pl.created_at || '').slice(0, 4),
        type: pl.is_album ? 'album' : 'ep'
      },
      tracks
    };
  }

  return null;
}

async function getRelatedArtists(artistId, artistName) {
  const [prefix, rawId] = (artistId || '').split(':');

  // 1. SoundCloud related artists
  if (prefix === 'sc' && rawId) {
    try {
      const [user, rel] = await Promise.all([
        scFetchJson(`https://api-v2.soundcloud.com/users/${encodeURIComponent(rawId)}`),
        scFetchJson(`https://api-v2.soundcloud.com/users/${encodeURIComponent(rawId)}/relatedartists?limit=10`).catch(() => ({ collection: [] }))
      ]);
      let related = (rel.collection || []).map(normalizeScUser);
      if (related.length < 4) {
        const extra = await scFetchJson(`https://api-v2.soundcloud.com/search/users?q=${encodeURIComponent(user.username || artistName || 'electronic')}&limit=10`).catch(() => ({ collection: [] }));
        const seen = new Set([`sc:${user.id}`, ...related.map(r => r.id)]);
        for (const u of (extra.collection || [])) {
          const nu = normalizeScUser(u);
          if (!seen.has(nu.id)) { seen.add(nu.id); related.push(nu); }
        }
      }
      return { center: normalizeScUser(user), related: related.slice(0, 9) };
    } catch {}
  }

  // 2. Deezer / Spotify catalog related artists
  let dzId = prefix === 'dz' ? rawId : null;
  if (!dzId && artistName) {
    const search = await fetch(`https://api.deezer.com/search/artist?q=${encodeURIComponent(artistName)}&limit=1`).then(r => r.json()).catch(() => ({}));
    dzId = search.data?.[0]?.id ? String(search.data[0].id) : null;
  }
  if (!dzId) {
    const chart = await fetch('https://api.deezer.com/chart/0/artists?limit=10').then(r => r.json()).catch(() => ({}));
    const list = (chart.data || []).map(a => ({
      id: `dz:${a.id}`, rawId: String(a.id), source: 'spotify', name: a.name, avatar: a.picture_big || a.picture_medium || '', followers: a.nb_fan || 0
    }));
    return { center: list[0] || { id: 'dz:27', name: 'Daft Punk', avatar: '', source: 'spotify' }, related: list.slice(1, 10) };
  }

  const [centerRaw, relRaw] = await Promise.all([
    fetch(`https://api.deezer.com/artist/${encodeURIComponent(dzId)}`).then(r => r.json()),
    fetch(`https://api.deezer.com/artist/${encodeURIComponent(dzId)}/related?limit=10`).then(r => r.json()).catch(() => ({ data: [] }))
  ]);

  const center = {
    id: `dz:${centerRaw.id}`,
    rawId: String(centerRaw.id),
    source: 'spotify',
    name: centerRaw.name || artistName || 'Artist',
    avatar: centerRaw.picture_big || centerRaw.picture_medium || '',
    followers: centerRaw.nb_fan || 0
  };
  const related = (relRaw.data || []).slice(0, 9).map(a => ({
    id: `dz:${a.id}`,
    rawId: String(a.id),
    source: 'spotify',
    name: a.name,
    avatar: a.picture_big || a.picture_medium || '',
    followers: a.nb_fan || 0
  }));

  return { center, related };
}

// --- Home & Wave ---
async function getHomeFeed() {
  const [chartRes, scRes] = await Promise.all([
    fetch('https://api.deezer.com/chart/0?limit=20').then(r => r.json()).catch(() => ({})),
    scFetchJson('https://api-v2.soundcloud.com/search/tracks?q=electronic+synthwave+lofi+indie&limit=18').catch(() => ({ collection: [] }))
  ]);

  const chartTracks = (chartRes.tracks?.data || []).map(t => ({
    id: `dz:${t.id}`,
    rawId: String(t.id),
    source: 'spotify',
    title: t.title,
    artist: t.artist?.name || 'Unknown',
    artistId: t.artist?.id ? `dz:${t.artist.id}` : null,
    artwork: t.album?.cover_big || t.album?.cover_medium || t.artist?.picture_medium || '',
    duration: t.duration || 0,
    previewUrl: t.preview || ''
  }));

  const chartArtists = (chartRes.artists?.data || []).map(a => ({
    id: `dz:${a.id}`,
    rawId: String(a.id),
    source: 'spotify',
    name: a.name,
    avatar: a.picture_big || a.picture_medium || '',
    followers: a.nb_fan || 0
  }));

  const scTracks = (scRes.collection || [])
    .filter(t => t.policy !== 'SNIP' && (t.media?.transcodings || []).some(tr => !(tr.format?.protocol || '').includes('encrypted')))
    .map(normalizeScTrack);

  return { trends: chartTracks, artists: chartArtists, scPicks: scTracks };
}

const WAVE_QUERIES = {
  all: ['indie electronic', 'synthwave', 'alternative r&b', 'lofi chill', 'electronic pop'],
  soundcloud: ['deep house', 'phonk', 'ambient electronic', 'uk garage', 'synthwave'],
  spotify: ['indie pop', 'synthpop', 'alternative rock', 'chill r&b', 'electronic'],
  chill: ['lofi chill beats', 'ambient electronic', 'downtempo', 'dream pop'],
  energy: ['phonk drift', 'drum and bass', 'melodic techno', 'hyperpop', 'trap']
};

async function getWaveTracks(mood = 'all') {
  const pool = WAVE_QUERIES[mood] || WAVE_QUERIES.all;
  const q = pool[Math.floor(Math.random() * pool.length)];

  if (mood === 'spotify') {
    const res = await searchCatalog(q);
    return res.tracks.sort(() => Math.random() - 0.5);
  }

  const [scData, dzData] = await Promise.all([
    scFetchJson(`https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(q)}&limit=18`).catch(() => ({ collection: [] })),
    mood === 'soundcloud' ? Promise.resolve({ tracks: [] }) : searchCatalog(q).catch(() => ({ tracks: [] }))
  ]);

  const scTracks = (scData.collection || [])
    .filter(t => t.policy !== 'SNIP' && (t.media?.transcodings || []).some(tr => !(tr.format?.protocol || '').includes('encrypted')))
    .map(normalizeScTrack);

  return [...scTracks, ...(dzData.tracks || []).slice(0, 12)].sort(() => Math.random() - 0.5);
}

// --- Stage 3: Safe Clean Swap (strict SC -> studio analog ONLY when non-live/remix/unreleased + ±4s exact match) ---
const UNSAFE_SWAP_RE = /\b(live|лайв|концерт|unreleased|анрелиз|слив|leak|remix|ремикс|slowed|sped\s*up|speed\s*up|nightcore|daycore|cover|кавер|demo|демо|acoustic|акустик|mashup|мешап|мэшап|freestyle|фристайл|bootleg|edit|vip|version|версия|reverb|bass\s*boost|8d|instrumental|минус|karaoke|snippet|сниппет|type\s*beat|beat)\b/i;
const cleanSwapMetaCache = new Map();

async function findCleanStudioAnalog({ artist, title, duration }) {
  const rawTitle = String(title || '').trim();
  const rawArtist = String(artist || '').trim();
  const dur = Number(duration || 0);
  if (!rawTitle || dur < 40 || dur > 600) return null;
  if (UNSAFE_SWAP_RE.test(rawTitle) || UNSAFE_SWAP_RE.test(rawArtist)) return null;

  const parsed = parseArtistTitleForAudio(rawArtist, rawTitle);
  const reqArtist = parsed.artist;
  const reqTitle = parsed.title || rawTitle;
  if (!reqArtist || !reqTitle) return null;
  if (UNSAFE_SWAP_RE.test(reqTitle)) return null;

  const normReqA = normalizeText(reqArtist);
  const normReqT = normalizeText(reqTitle);
  if (normReqT.length < 2 || normReqA.length < 2) return null;

  const cacheKey = `${normReqA}::${normReqT}::${Math.round(dur)}`;
  if (cleanSwapMetaCache.has(cacheKey)) return cleanSwapMetaCache.get(cacheKey);

  let found = null;
  try {
    const q = `${reqArtist} ${reqTitle}`.trim();
    const r = await net.netFetch(`https://api.deezer.com/search/track?q=${encodeURIComponent(q)}&limit=8`, { timeoutMs: 3200 });
    if (r.ok) {
      const d = await r.json();
      for (const t of (d?.data || [])) {
        if (!t?.id || !t.title || !t.artist?.name) continue;
        if (UNSAFE_SWAP_RE.test(t.title)) continue;
        const cDur = Number(t.duration || 0);
        if (!cDur || Math.abs(cDur - dur) > 4) continue;
        const cA = normalizeText(t.artist.name);
        const cT = normalizeText(t.title.replace(/\s*[\(\[](?:feat\.?|ft\.?|explicit|remaster\w*)[^\)\]]*[\)\]]/gi, ''));
        const titleExact = cT === normReqT || (cT.length >= 4 && tokenOverlap(normReqT, cT) >= 0.9);
        const artistExact = cA === normReqA || cA.includes(normReqA) || normReqA.includes(cA) || tokenOverlap(normReqA, cA) >= 0.75;
        if (titleExact && artistExact) {
          found = {
            id: `dz:${t.id}`,
            rawId: String(t.id),
            source: 'spotify',
            title: t.title,
            artist: t.artist.name,
            artistId: t.artist?.id ? `dz:${t.artist.id}` : null,
            artwork: t.album?.cover_big || t.album?.cover_medium || t.artist?.picture_medium || '',
            duration: cDur,
            previewUrl: t.preview || ''
          };
          break;
        }
      }
    }
  } catch {}

  if (cleanSwapMetaCache.size > 400) cleanSwapMetaCache.delete(cleanSwapMetaCache.keys().next().value);
  cleanSwapMetaCache.set(cacheKey, found);
  return found;
}

// --- Stage 3 + Wave 2: Smart Auto-Mixes, Fresh Releases & Personal Home Shelves ---
async function buildSmartMixes() {
  const st = readUserState();
  const bl = vibeEngine?.buildBlacklistMatcher ? vibeEngine.buildBlacklistMatcher(st) : { isTrackBlocked: () => false, isArtistBlocked: () => false };
  const likedTracks = (Array.isArray(st.likedTracks) ? st.likedTracks : []).filter(t => !bl.isTrackBlocked(t));
  const likedArtists = (Array.isArray(st.likedArtists) ? st.likedArtists : []).filter(a => !bl.isArtistBlocked(a.name, a.id));
  const ts = st.tasteSignals || {};
  const recentPlayed = Array.isArray(ts.recentPlayed) ? ts.recentPlayed : [];
  const listenLog = Array.isArray(ts.listenLog) ? ts.listenLog : [];
  const now = Date.now();
  const DAY = 86400000;
  const hasHistory = likedTracks.length > 0 || likedArtists.length > 0 || recentPlayed.length > 0 || listenLog.length > 0;

  if (!hasHistory) {
    return { freshReleases: [], mixes: [], becauseYouListened: [], newArtists: [] };
  }

  // Build unified lookup for full track metadata
  const trackById = new Map();
  for (const t of likedTracks) trackById.set(t.id, t);
  for (const pl of (Array.isArray(st.playlists) ? st.playlists : [])) {
    for (const t of (pl.tracks || [])) if (t?.id && !trackById.has(t.id) && !bl.isTrackBlocked(t)) trackById.set(t.id, t);
  }
  for (const r of recentPlayed) if (r?.id && !trackById.has(r.id) && !bl.isTrackBlocked(r)) trackById.set(r.id, r);

  // 1. Fresh Releases (albums/singles released in last 30 days across liked/top artists)
  const freshReleases = await net.swrGet('smart:fresh-releases:v1', 1000 * 60 * 30, async () => {
    const artistPool = [];
    const seenA = new Set();
    for (const a of likedArtists) {
      if (!a?.name) continue;
      const k = normalizeText(a.name);
      if (k && !seenA.has(k)) { seenA.add(k); artistPool.push({ id: a.id, name: a.name }); }
    }
    for (const t of likedTracks.slice(0, 25)) {
      if (!t?.artist) continue;
      const k = normalizeText(t.artist.split(/[,&]|\bfeat\.?\b|\bft\.?\b/i)[0]);
      if (k && !seenA.has(k)) { seenA.add(k); artistPool.push({ id: t.artistId || '', name: t.artist.split(/[,&]|\bfeat\.?\b|\bft\.?\b/i)[0].trim() }); }
    }
    const items = [];
    const cutoff = now - DAY * 30;
    const checks = artistPool.slice(0, 10).map(async (art) => {
      try {
        let dzId = art.id && String(art.id).startsWith('dz:') ? String(art.id).slice(3) : null;
        if (!dzId) {
          const sr = await net.netFetch(`https://api.deezer.com/search/artist?q=${encodeURIComponent(art.name)}&limit=3`, { timeoutMs: 3200 }).then(r => r.json()).catch(() => null);
          const m = (sr?.data || []).find(x => normalizeText(x.name) === normalizeText(art.name));
          if (m?.id) dzId = String(m.id);
        }
        if (!dzId) return;
        const albs = await net.netFetch(`https://api.deezer.com/artist/${encodeURIComponent(dzId)}/albums?limit=6`, { timeoutMs: 3500 }).then(r => r.json()).catch(() => null);
        for (const alb of (albs?.data || [])) {
          const tsRel = Date.parse(alb.release_date || '');
          if (Number.isFinite(tsRel) && tsRel >= cutoff && tsRel <= now + DAY * 2) {
            items.push({
              id: `dzalb:${alb.id}`,
              title: alb.title,
              artist: art.name,
              artistId: `dz:${dzId}`,
              cover: alb.cover_big || alb.cover_medium || '',
              releaseDate: alb.release_date || '',
              type: alb.record_type || 'single',
              ts: tsRel
            });
          }
        }
      } catch {}
    });
    await Promise.allSettled(checks);
    items.sort((a, b) => b.ts - a.ts);
    return items.slice(0, 12);
  }) || [];

  // 2. Forgotten Likes (liked tracks not played in >7 days or oldest likes)
  const forgotten = [];
  for (const t of [...likedTracks].reverse()) {
    const rec = recentPlayed.find(r => r.id === t.id);
    const lastAt = rec?.at || 0;
    if (!lastAt || (now - lastAt) > DAY * 7) forgotten.push(t);
  }
  const forgottenMix = forgotten.length >= 4 ? forgotten.slice(0, 24) : [...likedTracks].reverse().slice(0, 20);

  // 3. Time-of-Day Mix ("Сейчас по времени": утро / день / вечер / ночь based on real listenLog hours!)
  const curHr = new Date().getHours();
  const timeBucket = (curHr >= 5 && curHr < 11)
    ? { id: 'mix_time_morning', title: 'Утренний вайб', sub: '05:00–11:00 по твоей истории', match: h => h >= 5 && h < 11 }
    : (curHr >= 11 && curHr < 17)
      ? { id: 'mix_time_day', title: 'Дневной поток', sub: '11:00–17:00 по твоей истории', match: h => h >= 11 && h < 17 }
      : (curHr >= 17 && curHr < 22)
        ? { id: 'mix_time_evening', title: 'Вечерний микс', sub: '17:00–22:00 по твоей истории', match: h => h >= 17 && h < 22 }
        : { id: 'mix_time_night', title: 'Ночной микс', sub: '22:00–05:00 по твоей истории', match: h => h >= 22 || h < 5 };

  const timeMap = new Map();
  const collectTimeEv = (ev) => {
    if (!ev?.id || !ev.at) return;
    if (!timeBucket.match(new Date(ev.at).getHours())) return;
    const full = trackById.get(ev.id) || ev;
    if (full?.title && !bl.isTrackBlocked(full)) timeMap.set(ev.id, full);
  };
  listenLog.forEach(collectTimeEv);
  recentPlayed.forEach(collectTimeEv);
  const timeMix = [...timeMap.values()].slice(0, 24);

  // 4. Night Mix (tracks played between 21:00 and 05:00 + calm/night liked tracks)
  const nightMap = new Map();
  const checkNightEv = (ev) => {
    if (!ev?.id || !ev.at) return;
    const hr = new Date(ev.at).getHours();
    if (hr >= 21 || hr < 5) {
      const full = trackById.get(ev.id) || ev;
      if (full?.title && !bl.isTrackBlocked(full)) nightMap.set(ev.id, full);
    }
  };
  listenLog.forEach(checkNightEv);
  recentPlayed.forEach(checkNightEv);
  const NIGHT_CALM_RE = /\b(night|ноч\w*|midnight|moon|лун\w*|sleep|dream|сон|сны|rain|дожд\w*|slow|chill|lofi|lo-fi|ambient|dark|тень|тиш\w*|sad|груст\w*|alone|один\w*|star|звезд\w*|cloud|облак\w*|ocean|море|evening|вечер)\b/i;
  for (const t of likedTracks) {
    if (nightMap.size >= 24) break;
    if (NIGHT_CALM_RE.test(`${t.title || ''} ${t.artist || ''}`) || Number(t.duration || 0) >= 210) {
      nightMap.set(t.id, t);
    }
  }
  const nightMix = [...nightMap.values()].slice(0, 24);

  const mixes = [];
  if (timeMix.length >= 3) {
    mixes.push({
      id: timeBucket.id,
      title: timeBucket.title,
      subtitle: `${timeMix.length} треков · ${timeBucket.sub}`,
      cover: timeMix[0]?.artwork || '',
      tracks: timeMix
    });
  }
  if (forgottenMix.length) {
    mixes.push({
      id: 'mix_forgotten',
      title: 'Забытые лайки',
      subtitle: `${forgottenMix.length} треков, давно не звучали`,
      cover: forgottenMix[0]?.artwork || '',
      tracks: forgottenMix
    });
  }
  if (nightMix.length && timeBucket.id !== 'mix_time_night') {
    mixes.push({
      id: 'mix_night',
      title: 'Ночной микс',
      subtitle: `${nightMix.length} треков для 21:00–05:00`,
      cover: nightMix[0]?.artwork || '',
      tracks: nightMix
    });
  }

  // 5. Wave 2 — Personal Shelves: "Потому что ты слушал X" (1-2 shelves) & "Новые для тебя артисты"
  let becauseYouListened = [];
  let newArtists = [];
  if (vibeEngine?.resolveDzArtist && vibeEngine?.fetchDzJson) {
    const tasteSig = [
      likedArtists.slice(0, 5).map(a => a.id || a.name).join(','),
      recentPlayed.slice(0, 6).map(r => r.artist).join(','),
      likedTracks.slice(0, 5).map(t => t.id).join(',')
    ].join('|');

    const shelvesData = await net.swrGet(`smart:personal-shelves:v1:${tasteSig}`, 1000 * 60 * 20, async () => {
      // Rank top seed artists from recent replayed/completed tracks + liked artists
      const seedScores = new Map();
      const bumpSeed = (name, id, pts) => {
        const clean = String(name || '').split(/[,&]|\bfeat\.?\b|\bft\.?\b/i)[0].trim();
        const k = vibeEngine.artistKey(clean);
        if (!k || clean.length < 2 || bl.isArtistBlocked(clean, id)) return;
        const prev = seedScores.get(k);
        if (prev) {
          prev.score += pts;
          if (!prev.id && id) prev.id = id;
        } else {
          seedScores.set(k, { key: k, name: clean, id: id || null, score: pts });
        }
      };
      recentPlayed.filter(r => r.completed).slice(0, 12).forEach((r, i) => {
        const ext = vibeEngine.extractRealArtistAndTitle(r);
        bumpSeed(ext.artist, r.artistId, 5.0 - i * 0.25);
      });
      likedArtists.slice(0, 8).forEach((a, i) => bumpSeed(a.name, a.id, 4.2 - i * 0.25));
      likedTracks.slice(0, 10).forEach((t, i) => {
        const ext = vibeEngine.extractRealArtistAndTitle(t);
        bumpSeed(ext.artist, t.artistId, 2.4 - i * 0.12);
      });

      const rankedSeeds = [...seedScores.values()].sort((a, b) => b.score - a.score).slice(0, 4);
      const likedArtKeys = new Set(likedArtists.map(a => vibeEngine.artistKey(a.name)).filter(Boolean));
      const likedTrackSet = new Set(likedTracks.map(t => t.id));
      const shelves = [];
      const newArtMap = new Map();

      await Promise.allSettled(rankedSeeds.map(async (seed, idx) => {
        const dzA = (seed.id && String(seed.id).startsWith('dz:'))
          ? { rawId: String(seed.id).slice(3), name: seed.name }
          : await vibeEngine.resolveDzArtist(seed.name);
        if (!dzA?.rawId) return;

        const [relRes, radioRes] = await Promise.all([
          vibeEngine.fetchDzJson(`https://api.deezer.com/artist/${encodeURIComponent(dzA.rawId)}/related?limit=12`),
          idx < 2 ? vibeEngine.fetchDzJson(`https://api.deezer.com/artist/${encodeURIComponent(dzA.rawId)}/radio?limit=18`) : Promise.resolve(null)
        ]);

        // Collect graph-close new artists NOT in likedArtists & NOT in blacklist
        for (const ra of (relRes?.data || [])) {
          const normA = vibeEngine.normDzArtist(ra);
          const rk = vibeEngine.artistKey(normA.name);
          if (!rk || !normA.avatar || likedArtKeys.has(rk) || rk === seed.key || bl.isArtistBlocked(normA.name, normA.id)) continue;
          const prev = newArtMap.get(rk);
          if (prev) prev._score += 2;
          else newArtMap.set(rk, { ...normA, reason: `как ${seed.name}`, _score: 5 - idx });
        }

        // Build up to 2 "Потому что ты слушал X" shelves
        if (idx < 2 && radioRes?.data?.length) {
          const shelfTracks = [];
          const seenArt = new Map();
          for (const rawT of radioRes.data) {
            const nt = vibeEngine.normDzTrack(rawT);
            if (vibeEngine.isJunkTrack(nt) || bl.isTrackBlocked(nt)) continue;
            if (likedTrackSet.has(nt.id)) continue;
            const ak = vibeEngine.artistKey(nt.artist);
            if (ak === seed.key) continue;
            if ((seenArt.get(ak) || 0) >= 2) continue;
            seenArt.set(ak, (seenArt.get(ak) || 0) + 1);
            shelfTracks.push({ ...nt, reason: `похоже на ${seed.name}` });
            if (shelfTracks.length >= 10) break;
          }
          if (shelfTracks.length >= 4) {
            shelves.push({
              id: `because_${dzA.rawId}`,
              seedArtist: seed.name,
              seedArtistId: `dz:${dzA.rawId}`,
              title: `Потому что ты слушал ${seed.name}`,
              tracks: shelfTracks,
              _order: idx
            });
          }
        }
      }));

      shelves.sort((a, b) => a._order - b._order);
      const cleanShelves = shelves.slice(0, 2).map(({ _order, ...rest }) => rest);
      const cleanNewArtists = [...newArtMap.values()]
        .sort((a, b) => b._score - a._score)
        .slice(0, 12)
        .map(({ _score, ...rest }) => rest);

      return { becauseYouListened: cleanShelves, newArtists: cleanNewArtists };
    });

    if (shelvesData) {
      becauseYouListened = shelvesData.becauseYouListened || [];
      newArtists = shelvesData.newArtists || [];
      net.warmCovers([
        ...newArtists.map(a => a.avatar),
        ...becauseYouListened.flatMap(s => s.tracks.map(t => t.artwork))
      ], 18);
    }
  }

  return {
    freshReleases,
    mixes,
    becauseYouListened,
    newArtists
  };
}

// --- Stage 4: WEB Wrapped Stats (Week / Month / Year) ---
function buildWrappedStats(range = 'month') {
  const st = readUserState();
  const ts = st.tasteSignals || {};
  const now = Date.now();
  const DAY = 86400000;
  const days = range === 'week' ? 7 : (range === 'year' ? 365 : 30);
  const since = now - DAY * days;

  let events = Array.isArray(ts.listenLog) ? ts.listenLog.filter(e => e && (e.at || 0) >= since) : [];
  // Graceful backfill from recentPlayed if listenLog is still warming up
  if (events.length < 3 && Array.isArray(ts.recentPlayed) && ts.recentPlayed.length) {
    const existingIds = new Set(events.map(e => `${e.id}:${Math.floor((e.at || 0) / 60000)}`));
    for (const r of ts.recentPlayed) {
      if (!r?.id || (r.at || 0) < since) continue;
      const k = `${r.id}:${Math.floor((r.at || 0) / 60000)}`;
      if (!existingIds.has(k)) {
        events.push({
          id: r.id,
          title: r.title || '',
          artist: r.artist || '',
          artwork: r.artwork || '',
          dur: Number(r.duration || 180),
          at: r.at || now
        });
      }
    }
  }

  const trackMap = new Map();
  const artistMap = new Map();
  const hourBuckets = new Array(24).fill(0);
  let totalSec = 0;

  // Lookup artwork fallback from likedTracks / playlists
  const artLookup = new Map();
  for (const t of (Array.isArray(st.likedTracks) ? st.likedTracks : [])) {
    if (t?.id && t.artwork) artLookup.set(t.id, t.artwork);
  }
  for (const pl of (Array.isArray(st.playlists) ? st.playlists : [])) {
    for (const t of (pl.tracks || [])) {
      if (t?.id && t.artwork && !artLookup.has(t.id)) artLookup.set(t.id, t.artwork);
    }
  }

  for (const ev of events) {
    const dur = Math.max(30, Math.min(600, Number(ev.dur || 185)));
    totalSec += ev.c ? dur : Math.round(dur * 0.72);
    const hr = new Date(ev.at || now).getHours();
    if (hr >= 0 && hr < 24) hourBuckets[hr] += 1;

    const tk = ev.id || `${ev.artist}::${ev.title}`;
    const curT = trackMap.get(tk) || {
      id: ev.id,
      title: ev.title || 'Без названия',
      artist: ev.artist || 'Неизвестен',
      artwork: ev.artwork || artLookup.get(ev.id) || '',
      count: 0
    };
    curT.count += 1;
    if (!curT.artwork && (ev.artwork || artLookup.get(ev.id))) curT.artwork = ev.artwork || artLookup.get(ev.id);
    trackMap.set(tk, curT);

    const aName = String(ev.artist || '').split(/[,&]|\bfeat\.?\b|\bft\.?\b/i)[0].trim();
    const ak = normalizeText(aName);
    if (ak) {
      const curA = artistMap.get(ak) || { name: aName, count: 0, artwork: curT.artwork || '' };
      curA.count += 1;
      if (!curA.artwork && curT.artwork) curA.artwork = curT.artwork;
      artistMap.set(ak, curA);
    }
  }

  // Favorite hour
  let favHour = -1;
  let favHourCount = 0;
  for (let h = 0; h < 24; h++) {
    if (hourBuckets[h] > favHourCount) { favHourCount = hourBuckets[h]; favHour = h; }
  }
  const favHourLabel = favHour >= 0
    ? `${String(favHour).padStart(2, '0')}:00–${String((favHour + 1) % 24).padStart(2, '0')}:00`
    : '—';

  // Most skipped artist in range
  const skips = Array.isArray(ts.skips) ? ts.skips.filter(s => s && (s.at || 0) >= since && s.artist) : [];
  const skipCounts = new Map();
  for (const s of skips) {
    const aName = String(s.artist).split(/[,&]|\bfeat\.?\b|\bft\.?\b/i)[0].trim();
    const ak = normalizeText(aName);
    if (!ak) continue;
    const cur = skipCounts.get(ak) || { name: aName, count: 0 };
    cur.count += 1;
    skipCounts.set(ak, cur);
  }
  const mostSkipped = [...skipCounts.values()].sort((a, b) => b.count - a.count)[0] || null;

  return {
    range,
    playsCount: events.length,
    totalMinutes: Math.round(totalSec / 60),
    favoriteHour: favHour,
    favoriteHourLabel: favHourLabel,
    hourBuckets,
    topTracks: [...trackMap.values()].sort((a, b) => b.count - a.count).slice(0, 5),
    topArtists: [...artistMap.values()].sort((a, b) => b.count - a.count).slice(0, 5),
    mostSkippedArtist: mostSkipped
  };
}

  return {
    parseSpotifyUrl,
    fetchSpotifyEmbed,
    getSpotifyImage,
    normalizeSpotifyEntity,
    hydrateSpotifyTrackCovers,
    importPlaylistFromUrl,
    searchCatalog,
    getYtmArtist,
    getCatalogArtist,
    getAlbumDetails,
    getRelatedArtists,
    getHomeFeed,
    getWaveTracks,
    findCleanStudioAnalog,
    buildSmartMixes,
    buildWrappedStats
  };
}

module.exports = { createCatalog };
