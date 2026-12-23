// Smart Silk Recommendation Engine ("Silk" v4)
// Full-stack music recommendation engine with ZERO API keys:
// 1. Track Radio ("Silk по этому треку") & Playlist Radio ("Silk по плейлисту")
// 2. Live Session Momentum (tail re-weaving on consecutive skips, likes, and full listens)
// 3. 7-day temporal playHistory cooldown + Album Deep Cuts + Community Playlist Co-Occurrence
// 4. Mood (calm/energy/sad/night) & Language (ru/foreign/any) filters + Energy/BPM curve smoothing
// 5. Coherent Playlist Taste Clusters + Hard Blacklist (Artists & Tracks) + Anti-Junk & Reuploader Shield

function createVibeEngine({
  readUserState,
  writeUserState,
  normalizeText,
  scFetchJson,
  normalizeScTrack,
  isPlayableUnencryptedScTrack,
  netFetch,
  searchCatalog,
  getYt,
  tasteMeta = null
}) {
  const artistKey = (name) => normalizeText(String(name || '').split(/[,&]|\bfeat\.?\b|\bft\.?\b/i)[0]);

  const JUNK_RE = /\b(tik\s*tok|tiktok|sped\s*up|speed\s*up|super\s*slowed|slowed\s*\+?\s*reverb|slowed|nightcore|8d\s*audio|bass\s*boosted|dj\s+rere|super\s*exp|keep\s*mati|jedag\s*jedug|type\s*beat|free\s*beat|karaoke|8-bit|ringtone|mashup|megamix|full\s*album|караоке|минус|минусовка|рингтон)\b/i;
  const NON_MUSIC_CHAPTER_RE = /(?:^|[\s\-–—:|(\[#.,/])(часть|глава|эпизод|выпуск|серия|том|книга|лекция|история|рассказ|chapter|episode|part|vol\.?|ep\.?)\s*#?\s*\d+/i;
  const NON_MUSIC_WORD_RE = /(?:^|[^a-zа-яё0-9])(аудиокниг[аиуе]?|подкаст[аыуе]?|интервью|озвучк[аиуе]?|пересказ|фанфик|аудиоспектакль|аудиосказк[аиуе]?|радиошоу|стендап|асмр|asmr|audiobook|podcast|interview|storytime|audiostory|spoken\s*word|narration|read\s*aloud|monologue|монолог|реакция|разбор|лекция|аудиорассказ)(?:$|[^a-zа-яё0-9])/i;
  const SC_NON_MUSIC_GENRE_RE = /\b(audiobooks?|podcasts?|storytelling|news|politics|religion|comedy|speech|spoken|business|learning|science|sports|technology|аудиокниг|подкаст|озвучк)\b/i;
  const LIVE_SNIPPET_RE = /\b(live\s+\d|концерт|сниппет|snippet|отрывок|демо|demo\s*ver)\b/i;
  const DECOR_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}✧❀꒰ᐢ꒱˚⋆༘♡♥★☆♪♫]/gu;

  const CALM_RE = /\b(acoustic|акустик|chill|lofi|lo-fi|ambient|dream|soft|piano|пианино|тихо|тишин|спокой|облак|утро|сон|колыбель|rain|дожд|slow|unplugged|interlude|outro)\b/i;
  const ENERGY_RE = /\b(phonk|фонк|rage|hyper|rave|рейв|club|клуб|punk|панк|rock|рок|trap|трэп|drill|дрилл|hard|bass|party|туса|движ|быстр|огонь|взрыв|dance|танц|drive|драйв|superfresh|panic|attack|speed)\b/i;
  const SAD_RE = /\b(sad|cry|lonely|alone|pain|hurt|broken|tears|dead|die|miss|груст|боль|слез|слёз|один|одинок|пусто|устал|умира|смерт|прощай|потеря|разбит|тоск|депресс|плач|ненавиж|не\s+я|холод|распят|упаду)\b/i;
  const NIGHT_RE = /\b(night|midnight|dark|moon|shadow|ghost|neon|noir|dream|sleep|insomnia|ноч|полноч|темн|тёмн|лун|тень|фантом|подъезд|фонар|звезд|звёзд|неон|туман|вечер|клуб|вклубе|овердоз)\b/i;

  const DAY_MS = 1000 * 60 * 60 * 24;

  function splitArtistKeys(rawName) {
    return String(rawName || '')
      .split(/[,&×x\/]|\bfeat\.?\b|\bft\.?\b|\bпри\s+уч\.?\b/i)
      .map(part => normalizeText(part))
      .filter(k => k && k.length >= 2);
  }

  function cleanTitleForSig(title) {
    return normalizeText(
      String(title || '')
        .replace(/[\(\[\{][^)\]\}]*(unreleased|official|audio|video|lyric|remaster|explicit|bonus|demo|live|version|ver\.|edit|remix|prod\.?|feat\.?|ft\.?|slowed|sped\s*up|nightcore|reverb)[^)\]\}]*[\)\]\}]/gi, '')
        .replace(/\|\s*(unreleased|official|audio|leak|demo).*$/i, '')
        .replace(/\b(unreleased|official audio|official video|lyrics?|remastered|sped\s*up|slowed|nightcore)\b/gi, '')
    );
  }

  function cleanTitleForQuery(title) {
    return String(title || '')
      .replace(/[\(\[\{][^)\]\}]*(unreleased|official|audio|video|lyric|remaster|explicit|bonus|demo|live|version|ver\.|edit|remix|prod\.?|feat\.?|ft\.?|slowed|sped\s*up|nightcore|reverb)[^)\]\}]*[\)\]\}]/gi, ' ')
      .replace(/\|\s*(unreleased|official|audio|leak|demo).*$/i, ' ')
      .replace(/\b(unreleased|official audio|official video|lyrics?|remastered|sped\s*up|slowed|nightcore)\b/gi, ' ')
      .replace(/#[a-zа-яё0-9_]+/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function extractRealArtistAndTitle(track) {
    const rawArtist = String(track?.artist || '').trim();
    const rawTitle = String(track?.title || '').trim();
    const sepMatch = rawTitle.match(/^([^—–\-|]{2,42}?)\s*(?:—|–|\s-\s)\s*(.+)$/);
    if (sepMatch) {
      const left = sepMatch[1].trim().replace(/^@/, '');
      const right = sepMatch[2].trim();
      const leftNorm = artistKey(left);
      const artNorm = artistKey(rawArtist);
      const isBadLeft = !leftNorm || leftNorm.length < 2 || /^(track|song|demo|leak|unreleased|prod|beat|mix)$/i.test(leftNorm);
      if (!isBadLeft && right.length >= 2) {
        const isReupload = track?.source === 'soundcloud' && artNorm !== leftNorm && !artNorm.includes(leftNorm) && !leftNorm.includes(artNorm);
        return { artist: left, title: right, isReupload };
      }
    }
    return { artist: rawArtist, title: rawTitle, isReupload: false };
  }

  function isLikelyReuploaderHandle(name) {
    const s = String(name || '').trim();
    if (!s || s.length <= 2) return true;
    if (s.startsWith('@')) return true;
    const decors = s.match(DECOR_RE);
    if (decors && decors.length >= 2) return true;
    if (/\b(archives?|архив|reupload|leaks?|сливы?|музыка|music\s*hub|tiktok|sounds?|radio\s*fm)\b/i.test(s)) return true;
    return false;
  }

  function isJunkTrack(track, rawScObj = null) {
    if (!track || !track.id || !track.title || !track.artist) return true;
    if (track.isSnip) return true;
    const dur = Number(track.duration || 0);
    if (dur > 0 && (dur < 45 || dur > 720)) return true;

    const combined = `${track.title} ${track.artist}`;
    if (JUNK_RE.test(combined)) return true;
    if (NON_MUSIC_CHAPTER_RE.test(track.title) || NON_MUSIC_WORD_RE.test(combined)) return true;
    if (/#[a-zа-я0-9_]{2,}/i.test(track.title)) return true;

    const decors = combined.match(DECOR_RE);
    if (decors && decors.length >= 3) return true;

    if (rawScObj) {
      const scMeta = `${rawScObj.genre || ''} ${rawScObj.tag_list || ''}`;
      if (SC_NON_MUSIC_GENRE_RE.test(scMeta)) return true;
      const plays = Number(rawScObj.playback_count || 0);
      const likes = Number(rawScObj.likes_count || rawScObj.favoritings_count || 0);
      if (dur > 540 && plays < 15000) return true;
      if (plays > 0 && plays < 2200 && likes < 65) return true;
    }
    return false;
  }

  function baseTitleKey(title) {
    return normalizeText(
      String(title || '')
        .replace(NON_MUSIC_CHAPTER_RE, ' ')
        .replace(/[\(\[\{][^)\]\}]*[\)\]\}]/g, ' ')
        .replace(/\|.*$/g, ' ')
        .replace(/^\s*\d+[\s.\-–—:]+/, '')
        .replace(/\b(часть|глава|эпизод|выпуск|серия|part|chapter|episode|ep|vol)\s*#?\s*\d+\b/gi, ' ')
        .replace(/#[a-zа-яё0-9_]+/gi, ' ')
    );
  }

  function artworkDedupKey(url) {
    const raw = String(url || '').trim();
    if (!raw || raw.startsWith('data:')) return '';
    return raw
      .split('?')[0]
      .replace(/-(?:large|t500x500|t300x300|t200x200|crop|badge|mini)\.(jpg|jpeg|png|webp)$/i, '')
      .replace(/=w\d+-h\d+[^/]*$/i, '')
      .toLowerCase();
  }

  function canonicalTrackSig(track) {
    const ext = extractRealArtistAndTitle(track);
    const a = artistKey(ext.artist);
    const t = cleanTitleForSig(ext.title);
    if (!t) return '';
    return `${a}::${t}`;
  }

  function hasCyrillic(s) {
    return /[а-яёА-ЯЁ]/.test(String(s || ''));
  }

  function getTrackTagsAndBpm(track, rawScObj = null, metaOverride = null) {
    const meta = metaOverride || tasteMeta?.getCachedTrackMeta?.(track) || null;
    const bpm = Number(meta?.bpm || track?.bpm || 0);
    const tags = [];
    if (Array.isArray(meta?.tags)) tags.push(...meta.tags);
    if (meta?.genre) tags.push(meta.genre);
    if (Array.isArray(track?.tags)) tags.push(...track.tags);
    if (rawScObj) {
      if (rawScObj.genre) tags.push(String(rawScObj.genre).toLowerCase());
      const scTags = String(rawScObj.tag_list || '').replace(/"/g, ' ').toLowerCase().split(/\s+/).filter(w => w.length >= 3).slice(0, 6);
      tags.push(...scTags);
    }
    return { bpm, tags: [...new Set(tags.filter(Boolean))] };
  }

  function estimateTrackEnergy(track, bpmHint = 0, tagsHint = []) {
    const tagStr = Array.isArray(tagsHint) ? tagsHint.join(' ') : String(tagsHint || '');
    const text = `${track?.title || ''} ${track?.artist || ''} ${tagStr}`;
    let energy = 0.54;
    if (bpmHint >= 55 && bpmHint <= 220) {
      energy = Math.max(0.14, Math.min(0.95, (bpmHint - 66) / 96));
    } else {
      const dur = Number(track?.duration || 0);
      // Short punchy tracks (<2:20) skew slightly higher-tempo; longer atmospheric tracks (>4:00) skew calmer
      if (dur > 0 && dur < 140) energy += 0.10;
      else if (dur > 245) energy -= 0.12;
    }
    if (/\b(ambient|classical|lofi|lo-fi|acoustic|folk|ballad|downtempo|shoegaze|dream\s*pop|slowcore)\b/i.test(tagStr)) energy = Math.max(0.14, energy - 0.18);
    if (/\b(metal|punk|hardcore|drum\s*and\s*bass|dnb|techno|rave|phonk|hyperpop|hardstyle|industrial|trap|drill|grunge|post-punk|post\s*punk)\b/i.test(tagStr)) energy = Math.min(0.95, energy + 0.16);
    if (ENERGY_RE.test(text)) energy = Math.min(0.96, energy + 0.20);
    if (CALM_RE.test(text)) energy = Math.max(0.12, energy - 0.24);
    if (SAD_RE.test(text)) energy = Math.max(0.18, energy - 0.12);
    if (NIGHT_RE.test(text)) energy = Math.max(0.24, Math.min(0.72, energy - 0.05));
    return +energy.toFixed(3);
  }

  function scoreMoodFit(track, mood, energy, tagsHint = []) {
    if (!mood || mood === 'any') return 0;
    const tagStr = Array.isArray(tagsHint) ? tagsHint.join(' ') : String(tagsHint || '');
    const text = `${track?.title || ''} ${track?.artist || ''} ${tagStr}`;
    if (mood === 'calm') {
      let s = (0.55 - energy) * 44;
      if (CALM_RE.test(text) || /\b(ambient|acoustic|folk|jazz|chill|downtempo|lofi|classical|dream\s*pop)\b/i.test(tagStr)) s += 26;
      if (ENERGY_RE.test(text) || /\b(metal|punk|hardcore|rave|phonk|hardstyle)\b/i.test(tagStr)) s -= 28;
      return s;
    }
    if (mood === 'energy') {
      let s = (energy - 0.48) * 48;
      if (ENERGY_RE.test(text) || /\b(rock|punk|metal|dance|electronic|rave|phonk|trap|drill|hyperpop|dnb|techno)\b/i.test(tagStr)) s += 28;
      if (CALM_RE.test(text) || /\b(ambient|classical|lullaby|acoustic)\b/i.test(tagStr)) s -= 26;
      return s;
    }
    if (mood === 'sad') {
      let s = (0.58 - energy) * 24;
      if (SAD_RE.test(text) || /\b(sad|emo|slowcore|post-punk|post\s*punk|darkwave|depressive|melanchol|shoegaze)\b/i.test(tagStr)) s += 30;
      if (NIGHT_RE.test(text)) s += 10;
      if (ENERGY_RE.test(text) || /\b(party|dance|happy)\b/i.test(tagStr)) s -= 20;
      return s;
    }
    if (mood === 'night') {
      let s = (1 - Math.abs(energy - 0.45) * 2) * 18;
      if (NIGHT_RE.test(text) || /\b(darkwave|post-punk|post\s*punk|synthwave|witch\s*house|ambient|electronic|trip-hop|shoegaze|cloud\s*rap|rnb)\b/i.test(tagStr)) s += 28;
      if (CALM_RE.test(text) || SAD_RE.test(text)) s += 10;
      return s;
    }
    return 0;
  }

  function buildBlacklistMatcher(st) {
    const bl = (st && st.blacklist && typeof st.blacklist === 'object') ? st.blacklist : {};
    const tracks = Array.isArray(bl.tracks) ? bl.tracks : [];
    const artists = Array.isArray(bl.artists) ? bl.artists : [];

    const trackIds = new Set();
    const trackSigs = new Set();
    for (const t of tracks) {
      if (!t) continue;
      if (t.id) trackIds.add(String(t.id));
      const sig = t.sig || canonicalTrackSig(t);
      if (sig) trackSigs.add(sig);
    }

    const artistIds = new Set();
    const artistKeys = new Set();
    for (const a of artists) {
      if (!a) continue;
      if (a.id) artistIds.add(String(a.id));
      const k = a.key || artistKey(a.name);
      if (k) artistKeys.add(k);
      for (const p of splitArtistKeys(a.name)) artistKeys.add(p);
    }

    const isArtistBlocked = (name, id = null) => {
      if (id && artistIds.has(String(id))) return true;
      const k = artistKey(name);
      if (k && artistKeys.has(k)) return true;
      for (const p of splitArtistKeys(name)) {
        if (artistKeys.has(p)) return true;
      }
      return false;
    };

    const isTrackBlocked = (track) => {
      if (!track) return false;
      if (track.id && trackIds.has(String(track.id))) return true;
      const sig = canonicalTrackSig(track);
      if (sig && trackSigs.has(sig)) return true;
      if (isArtistBlocked(track.artist, track.artistId)) return true;
      const ext = extractRealArtistAndTitle(track);
      if (ext.artist && isArtistBlocked(ext.artist, null)) return true;
      return false;
    };

    return { trackIds, trackSigs, artistIds, artistKeys, isArtistBlocked, isTrackBlocked };
  }

  const scPlayable = (t) => (typeof isPlayableUnencryptedScTrack === 'function'
    ? isPlayableUnencryptedScTrack(t)
    : (t && t.policy !== 'SNIP' && (t.media?.transcodings || []).some(tr => !(tr.format?.protocol || '').includes('encrypted'))));

  function upgradeThumb(url) {
    if (!url) return '';
    return String(url).replace(/=w\d+-h\d+[^&]*/i, '=w544-h544-l90-rj');
  }

  function weightedSample(items, count) {
    const pool = items.map(x => ({ ...x, w: Math.max(0.1, Number(x.weight || 1)) }));
    const out = [];
    while (pool.length && out.length < count) {
      const total = pool.reduce((s, x) => s + x.w, 0);
      let r = Math.random() * total;
      let idx = 0;
      for (let i = 0; i < pool.length; i++) {
        r -= pool[i].w;
        if (r <= 0) { idx = i; break; }
      }
      out.push(pool.splice(idx, 1)[0]);
    }
    return out;
  }

  function recordTasteSignal({ type, track }) {
    if (!track || !track.id) return;
    const st = readUserState();
    const ts = st.tasteSignals || { recentPlayed: [], skips: [], artistAffinity: {}, playHistory: {}, listenLog: [] };
    const recentPlayed = Array.isArray(ts.recentPlayed) ? [...ts.recentPlayed] : [];
    const skips = Array.isArray(ts.skips) ? [...ts.skips] : [];
    const artistAffinity = (ts.artistAffinity && typeof ts.artistAffinity === 'object') ? { ...ts.artistAffinity } : {};
    const playHistory = (ts.playHistory && typeof ts.playHistory === 'object') ? { ...ts.playHistory } : {};
    const listenLog = Array.isArray(ts.listenLog) ? [...ts.listenLog] : [];

    const recentMoodTracks = Array.isArray(ts.recentMoodTracks) ? [...ts.recentMoodTracks] : [];
    const ext = extractRealArtistAndTitle(track);
    const aKey = artistKey(ext.artist || track.artist);
    const sig = canonicalTrackSig(track);
    const now = Date.now();

    const pushMoodTrack = (kind) => {
      const cleaned = recentMoodTracks.filter(x => x && x.id !== track.id);
      cleaned.unshift({
        id: track.id,
        rawId: track.rawId || '',
        source: track.source || 'soundcloud',
        title: track.title || '',
        artist: ext.artist || track.artist || '',
        artistId: track.artistId || null,
        artwork: track.artwork || '',
        duration: Number(track.duration || 0),
        kind,
        at: now
      });
      ts.recentMoodTracks = cleaned.slice(0, 16);
    };

    if (type === 'start' || type === 'complete' || type === 'replay') {
      const prev = recentPlayed.find(x => x.id === track.id);
      const filtered = recentPlayed.filter(x => x.id !== track.id);
      filtered.unshift({
        id: track.id,
        rawId: track.rawId || '',
        source: track.source || 'soundcloud',
        title: track.title || '',
        artist: track.artist || '',
        artistId: track.artistId || null,
        artwork: track.artwork || '',
        duration: Number(track.duration || 0),
        at: now,
        completed: Boolean(prev?.completed) || type === 'complete' || type === 'replay'
      });
      ts.recentPlayed = filtered.slice(0, 120);

      // Append compact listen event for WEB Wrapped (Week / Month / Year) & Time-of-day Mixes
      if (type === 'start' || type === 'replay') {
        const lastEv = listenLog[0];
        if (!lastEv || lastEv.id !== track.id || (now - (lastEv.at || 0)) > 15000) {
          listenLog.unshift({
            id: track.id,
            title: track.title || '',
            artist: ext.artist || track.artist || '',
            artwork: track.artwork || '',
            dur: Number(track.duration || 0),
            at: now,
            t: type === 'replay' ? 'r' : 's'
          });
        }
      } else if (type === 'complete' && listenLog[0] && listenLog[0].id === track.id) {
        listenLog[0].c = 1;
      }
      ts.listenLog = listenLog.filter(ev => ev && (now - (ev.at || 0)) < DAY_MS * 370).slice(0, 2500);

      // Update 7-day temporal cooldown map
      if (sig) {
        const curH = playHistory[sig] || { lastAt: 0, count: 0, completedCount: 0 };
        playHistory[sig] = {
          lastAt: now,
          count: curH.count + (type === 'start' ? 1 : 0),
          completedCount: curH.completedCount + (type === 'complete' || type === 'replay' ? 1 : 0)
        };
      }

      if (type === 'complete' || type === 'replay') {
        pushMoodTrack(type);
      }
    } else if (type === 'playlist_add' || type === 'search_pick') {
      pushMoodTrack(type);
    }

    if (aKey && !isLikelyReuploaderHandle(ext.artist || track.artist)) {
      const cur = Number(artistAffinity[aKey] || 0);
      if (type === 'complete') artistAffinity[aKey] = Math.min(14, +(cur + 1.4).toFixed(2));
      else if (type === 'replay') artistAffinity[aKey] = Math.min(14, +(cur + 2.2).toFixed(2));
      else if (type === 'playlist_add') artistAffinity[aKey] = Math.min(14, +(cur + 2.4).toFixed(2));
      else if (type === 'search_pick') artistAffinity[aKey] = Math.min(14, +(cur + 0.8).toFixed(2));
      else if (type === 'skip') {
        const recentSameArtistSkips = skips.filter(s => artistKey(s.artist) === aKey && (now - (s.at || 0)) < 1000 * 60 * 15).length;
        const delta = recentSameArtistSkips >= 1 ? 1.8 : 0.55;
        artistAffinity[aKey] = Math.max(-10, +(cur - delta).toFixed(2));
      }
    }

    if (type === 'skip') {
      const filteredSkips = skips.filter(x => x.id !== track.id);
      filteredSkips.unshift({ id: track.id, sig, artist: ext.artist || track.artist || '', at: now });
      ts.skips = filteredSkips.slice(0, 80);
    }

    // Prune playHistory > 30 days & cap at 420 entries
    const phEntries = Object.entries(playHistory)
      .filter(([, v]) => v && (now - (v.lastAt || 0)) < DAY_MS * 30)
      .sort((a, b) => (b[1].lastAt || 0) - (a[1].lastAt || 0))
      .slice(0, 420);
    ts.playHistory = Object.fromEntries(phEntries);

    const affEntries = Object.entries(artistAffinity)
      .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
      .slice(0, 160);
    ts.artistAffinity = Object.fromEntries(affEntries);

    writeUserState({ tasteSignals: ts });
  }

  // Fast 20-minute TTL RAM cache for Deezer & YTM graph lookups (keeps re-weaving <800ms!)
  const graphCache = new Map();
  async function cachedGraph(key, ttlMs, fn) {
    const hit = graphCache.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.val;
    const val = await fn();
    if (val != null) {
      graphCache.set(key, { val, at: Date.now() });
      if (graphCache.size > 320) {
        const oldest = graphCache.keys().next().value;
        if (oldest) graphCache.delete(oldest);
      }
    }
    return val;
  }

  async function fetchDzJson(url) {
    return cachedGraph(`dz:${url}`, 1000 * 60 * 20, async () => {
      try {
        const r = await netFetch(url, { timeoutMs: 3600 });
        if (!r.ok) return null;
        return await r.json();
      } catch {
        return null;
      }
    });
  }

  function normDzTrack(t, fallbackArtist = null, fallbackCover = '') {
    return {
      id: `dz:${t.id}`,
      rawId: String(t.id),
      source: 'spotify',
      title: t.title || 'Untitled',
      artist: t.artist?.name || fallbackArtist?.name || 'Unknown',
      artistId: t.artist?.id ? `dz:${t.artist.id}` : (fallbackArtist?.id ? `dz:${fallbackArtist.id}` : null),
      artwork: t.album?.cover_big || t.album?.cover_medium || fallbackCover || t.artist?.picture_medium || fallbackArtist?.picture_medium || '',
      duration: t.duration || 0,
      bpm: Number(t.bpm || 0),
      previewUrl: t.preview || ''
    };
  }

  function normDzArtist(a) {
    return {
      id: `dz:${a.id}`,
      rawId: String(a.id),
      source: 'spotify',
      name: a.name,
      avatar: a.picture_big || a.picture_medium || '',
      followers: Number(a.nb_fan || 0)
    };
  }

  async function resolveDzArtist(artistName) {
    const clean = String(artistName || '').split(/[,&]|\bfeat\.?\b|\bft\.?\b/i)[0].trim();
    const key = artistKey(clean);
    if (!key || key.length < 2) return null;
    return cachedGraph(`dz-art:${key}`, 1000 * 60 * 60, async () => {
      const d = await fetchDzJson(`https://api.deezer.com/search/artist?q=${encodeURIComponent(clean)}&limit=5`);
      const exact = (d?.data || []).find(a => artistKey(a.name) === key);
      return exact ? normDzArtist(exact) : null;
    });
  }

  // Deep Cuts fetcher: pulls real non-top album tracks from an artist's studio albums!
  async function fetchDzArtistDeepCuts(dzId, fallbackArtist = null) {
    if (!dzId) return [];
    return cachedGraph(`dz-deep:${dzId}`, 1000 * 60 * 30, async () => {
      const albRes = await fetchDzJson(`https://api.deezer.com/artist/${encodeURIComponent(dzId)}/albums?limit=8`);
      const albums = (albRes?.data || [])
        .filter(a => a && a.id && a.record_type !== 'compile')
        .sort((a, b) => (a.record_type === 'album' ? -1 : 1) - (b.record_type === 'album' ? -1 : 1))
        .slice(0, 2);
      if (!albums.length) return [];
      const out = [];
      await Promise.allSettled(albums.map(async (alb) => {
        const cover = alb.cover_big || alb.cover_medium || '';
        const tr = await fetchDzJson(`https://api.deezer.com/album/${encodeURIComponent(alb.id)}/tracks?limit=16`);
        (tr?.data || []).forEach(t => out.push(normDzTrack(t, fallbackArtist, cover)));
      }));
      return out;
    });
  }

  // Community Playlist Co-Occurrence Miner (verifies playlist actually contains the seed artist so random soup never enters!)
  async function fetchDzCoOccurrenceTracks(seedArtistName, moodKeyword = '') {
    const seedKey = artistKey(seedArtistName);
    const q = [seedArtistName, moodKeyword].filter(Boolean).join(' ').trim();
    if (!seedKey || !q || q.length < 3) return [];
    return cachedGraph(`dz-cooc:${q.toLowerCase()}`, 1000 * 60 * 25, async () => {
      const plRes = await fetchDzJson(`https://api.deezer.com/search/playlist?q=${encodeURIComponent(q)}&limit=5`);
      const pls = (plRes?.data || []).filter(p => p && p.id && Number(p.nb_tracks || 0) >= 10 && Number(p.nb_tracks || 0) <= 220).slice(0, 3);
      if (!pls.length) return [];
      const out = [];
      await Promise.allSettled(pls.map(async (pl) => {
        const td = await fetchDzJson(`https://api.deezer.com/playlist/${encodeURIComponent(pl.id)}/tracks?limit=35`);
        const rows = td?.data || [];
        // Strict relevance gate: only trust this playlist if the seed artist actually appears inside it!
        const containsSeed = rows.some(t => artistKey(t?.artist?.name) === seedKey);
        if (!containsSeed) return;
        rows.forEach(t => out.push(normDzTrack(t)));
      }));
      return out;
    });
  }

  async function resolveDzTrackMeta(trackTitle, artistHint = '') {
    const cleanT = cleanTitleForQuery(trackTitle);
    const cleanA = isLikelyReuploaderHandle(artistHint) ? '' : String(artistHint || '').split(/[,&]|\bfeat\.?\b|\bft\.?\b/i)[0].trim();
    const q = [cleanA, cleanT].filter(Boolean).join(' ').trim();
    if (!q || q.length < 2) return null;
    return cachedGraph(`dz-tr:${q.toLowerCase()}`, 1000 * 60 * 40, async () => {
      const d = await fetchDzJson(`https://api.deezer.com/search/track?q=${encodeURIComponent(q)}&limit=6`);
      const rows = d?.data || [];
      const targetTitleKey = cleanTitleForSig(cleanT);
      const targetArtKey = artistKey(cleanA);
      let best = null;
      let bestScore = 0;
      for (const t of rows) {
        const tSig = cleanTitleForSig(t.title);
        const aSig = artistKey(t.artist?.name);
        let sc = 0;
        if (targetTitleKey && tSig === targetTitleKey) sc += 5;
        else if (targetTitleKey && (tSig.includes(targetTitleKey) || targetTitleKey.includes(tSig))) sc += 3;
        if (targetArtKey && aSig === targetArtKey) sc += 5;
        else if (targetArtKey && (aSig.includes(targetArtKey) || targetArtKey.includes(aSig))) sc += 2;
        if (sc > bestScore) { bestScore = sc; best = t; }
      }
      if (!best || bestScore < (targetArtKey ? 5 : 3)) return null;
      return best.artist ? normDzArtist(best.artist) : null;
    });
  }

  async function findYtmSeedVideoId(artistName, trackTitle = '') {
    if (typeof getYt !== 'function') return null;
    const cleanT = cleanTitleForQuery(trackTitle);
    const cleanA = isLikelyReuploaderHandle(artistName) ? '' : String(artistName || '').split(/[,&]|\bfeat\.?\b|\bft\.?\b/i)[0].trim();
    const q = cleanT ? [cleanA, cleanT].filter(Boolean).join(' ').trim() : cleanA;
    if (!q || q.length < 2) return null;
    return cachedGraph(`yt-vid2:${q.toLowerCase()}`, 1000 * 60 * 30, async () => {
      try {
        const yt = await getYt();
        const res = await yt.music.search(q, { type: 'song' });
        const items = res?.contents?.[0]?.contents || res?.songs?.contents || [];
        const targetArt = artistKey(cleanA);
        const targetTitleTokens = cleanTitleForSig(cleanT).split(' ').filter(w => w.length >= 2);

        let bestVid = null;
        let bestScore = 0;
        for (const item of items.slice(0, 7)) {
          const vid = item?.id || item?.video_id;
          if (!vid) continue;
          const itemTitle = cleanTitleForSig(item?.title?.text || (typeof item?.title === 'string' ? item.title : ''));
          const itemArtists = (item?.artists || []).map(a => artistKey(a.name)).filter(Boolean);
          if (!itemArtists.length && item?.author?.name) itemArtists.push(artistKey(item.author.name));

          let sc = 0;
          let artMatched = false;
          if (targetArt) {
            if (itemArtists.some(ak => ak === targetArt || ak.includes(targetArt) || targetArt.includes(ak))) {
              sc += 6;
              artMatched = true;
            }
          }
          if (targetTitleTokens.length) {
            const matchedToks = targetTitleTokens.filter(tok => itemTitle.includes(tok)).length;
            const ratio = matchedToks / targetTitleTokens.length;
            if (ratio >= 0.99) sc += 6;
            else if (ratio >= 0.5) sc += 3.5 * ratio;
          } else if (artMatched) {
            sc += 4;
          }
          if (sc > bestScore) { bestScore = sc; bestVid = String(vid); }
        }
        // Strict validation: never accept a random unrelated YTM hit that would poison Track Radio!
        const minRequired = (targetArt && targetTitleTokens.length) ? 6 : 4;
        return bestScore >= minRequired ? bestVid : null;
      } catch {
        return null;
      }
    });
  }

  async function fetchYtmUpNext(videoId) {
    if (!videoId || typeof getYt !== 'function') return [];
    return cachedGraph(`yt-up:${videoId}`, 1000 * 60 * 20, async () => {
      try {
        const yt = await getYt();
        const upNext = await yt.music.getUpNext(videoId, true);
        const items = upNext?.contents || [];
        const out = [];
        for (const item of items.slice(0, 26)) {
          const vid = item?.video_id || item?.id;
          const title = item?.title?.text || (typeof item?.title === 'string' ? item.title : '');
          if (!vid || !title || vid === videoId) continue;
          const artistStr = (item?.artists || []).map(a => a.name).filter(Boolean).join(', ')
            || item?.author?.name || '';
          if (!artistStr) continue;
          const firstArt = item?.artists?.[0];
          const thumbs = item?.thumbnail || item?.thumbnails || [];
          const thumb = upgradeThumb(thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || '');
          const dur = item?.duration?.seconds || item?.length?.seconds || 0;
          const norm = {
            id: `yt:${vid}`,
            rawId: String(vid),
            source: 'spotify',
            title,
            artist: artistStr,
            artistId: firstArt?.channel_id ? `ytm:${firstArt.channel_id}` : null,
            artwork: thumb,
            duration: dur,
            previewUrl: ''
          };
          if (!isJunkTrack(norm)) out.push(norm);
        }
        return out;
      } catch {
        return [];
      }
    });
  }

  // Expanded SoundCloud Playlist Co-Occurrence for RU Underground & Niche Artists
  // Tracks/artists appearing together across multiple human SC playlists form a strong tie.
  async function fetchScCoOccurrenceTracks({ scTrackId = '', artistName = '' } = {}) {
    const key = scTrackId ? `sc-co:t:${scTrackId}` : `sc-co:a:${artistKey(artistName)}`;
    if (!scTrackId && !artistKey(artistName)) return [];
    return cachedGraph(key, 1000 * 60 * 25, async () => {
      try {
        const plList = [];
        const seenPl = new Set();
        const pushPls = (arr) => {
          for (const p of (arr || [])) {
            if (!p || !p.id || seenPl.has(p.id)) continue;
            const tc = Number(p.track_count || 0);
            if (tc < 4 || tc > 180) continue;
            seenPl.add(p.id);
            plList.push(p);
          }
        };

        const jobs = [];
        if (scTrackId) {
          jobs.push(
            scFetchJson(`https://api-v2.soundcloud.com/tracks/${encodeURIComponent(scTrackId)}/playlists_without_albums?limit=8`)
              .then(d => pushPls(d?.collection))
              .catch(() => {})
          );
        }
        if (artistName) {
          jobs.push(
            scFetchJson(`https://api-v2.soundcloud.com/search/playlists_without_albums?q=${encodeURIComponent(artistName)}&limit=8`)
              .then(d => pushPls(d?.collection))
              .catch(() => {})
          );
        }
        await Promise.allSettled(jobs);

        const targetPls = plList.slice(0, 5);
        if (!targetPls.length) return [];

        const trackFreq = new Map();
        const artistFreq = new Map();
        const fullLists = await Promise.allSettled(
          targetPls.map(pl => scFetchJson(`https://api-v2.soundcloud.com/playlists/${encodeURIComponent(pl.id)}`).catch(() => null))
        );

        for (const res of fullLists) {
          const full = res.status === 'fulfilled' ? res.value : null;
          const tracks = Array.isArray(full?.tracks) ? full.tracks : [];
          const seenInThisPlTrack = new Set();
          const seenInThisPlArtist = new Set();
          for (const raw of tracks.slice(0, 36)) {
            if (!raw || !raw.title || !scPlayable(raw)) continue;
            const norm = normalizeScTrack(raw);
            if (isJunkTrack(norm, raw)) continue;
            const sig = canonicalTrackSig(norm);
            if (!sig || seenInThisPlTrack.has(sig)) continue;
            seenInThisPlTrack.add(sig);
            const ak = artistKey(extractRealArtistAndTitle(norm).artist);
            if (ak && !seenInThisPlArtist.has(ak)) {
              seenInThisPlArtist.add(ak);
              artistFreq.set(ak, (artistFreq.get(ak) || 0) + 1);
            }
            const prev = trackFreq.get(sig);
            if (prev) {
              prev.coCount += 1;
            } else {
              trackFreq.set(sig, { track: norm, rawScObj: raw, coCount: 1, artistKey: ak });
            }
          }
        }

        return [...trackFreq.values()]
          .map(item => ({
            ...item,
            artistCoCount: artistFreq.get(item.artistKey) || 1
          }))
          .sort((a, b) => (b.coCount * 3 + b.artistCoCount) - (a.coCount * 3 + a.artistCoCount))
          .slice(0, 32);
      } catch {
        return [];
      }
    });
  }

  // Coherent Playlist Cluster Selector: prevents mixing clashing playlists into soup
  function selectCoherentPlaylistTracks(playlists, seedPlaylistId, primaryCyrillicPref) {
    if (seedPlaylistId) {
      const target = playlists.find(p => p.id === seedPlaylistId);
      return target ? (target.tracks || []).slice(0, 25) : [];
    }
    const nonEmpty = playlists.filter(p => Array.isArray(p.tracks) && p.tracks.length >= 2);
    if (!nonEmpty.length) return [];
    // Compute script affinity for each playlist and pick playlists that align with primary cluster
    const scored = nonEmpty.map(pl => {
      const trs = pl.tracks.slice(0, 20);
      const cyrRatio = trs.filter(t => hasCyrillic(t.title) || hasCyrillic(t.artist)).length / Math.max(1, trs.length);
      const aligned = primaryCyrillicPref ? cyrRatio >= 0.3 : cyrRatio <= 0.65;
      return { pl, aligned, score: (aligned ? 2 : 0.4) + Math.min(1, trs.length / 20) };
    }).sort((a, b) => b.score - a.score);

    const picked = scored.filter(x => x.aligned).slice(0, 2);
    const use = picked.length ? picked : [scored[0]];
    return use.flatMap(x => x.pl.tracks.slice(0, 14));
  }

  function buildCleanTasteProfile(st, opts = {}) {
    const bl = buildBlacklistMatcher(st);
    const likedTracks = (Array.isArray(st.likedTracks) ? st.likedTracks : []).filter(t => !bl.isTrackBlocked(t));
    const likedArtists = (Array.isArray(st.likedArtists) ? st.likedArtists : []).filter(a => !bl.isArtistBlocked(a.name, a.id));
    const playlists = Array.isArray(st.playlists) ? st.playlists : [];
    const recentSearches = Array.isArray(st.recentSearches) ? st.recentSearches : [];
    const ts = st.tasteSignals || {};
    const recentPlayed = Array.isArray(ts.recentPlayed) ? ts.recentPlayed : [];
    const skips = Array.isArray(ts.skips) ? ts.skips : [];
    const artistAffinity = (ts.artistAffinity && typeof ts.artistAffinity === 'object') ? ts.artistAffinity : {};
    const playHistory = (ts.playHistory && typeof ts.playHistory === 'object') ? ts.playHistory : {};

    const momentum = opts.sessionMomentum || {};
    const now = Date.now();
    const SKIP_WINDOW_MS = 1000 * 60 * 15; // 15 min window for artist cooldown

    // Smarter Skip Logic:
    // 1 single skip ONLY penalizes that exact track (id/sig).
    // Artist cooldown activates ONLY after 2+ skips for that artist within 15 min OR 2 consecutive skips!
    const recent15mSkips = skips.filter(s => s && (now - (s.at || 0)) < SKIP_WINDOW_MS);
    const skipCountsByArtist = new Map();
    for (const s of recent15mSkips) {
      const ak = artistKey(s.artist);
      if (ak) skipCountsByArtist.set(ak, (skipCountsByArtist.get(ak) || 0) + 1);
    }
    const sessionSkipArr = Array.isArray(momentum.skippedArtists) ? momentum.skippedArtists.map(artistKey).filter(Boolean) : [];
    for (const ak of sessionSkipArr) {
      skipCountsByArtist.set(ak, (skipCountsByArtist.get(ak) || 0) + 1);
    }

    const recentSkipArtists = new Set();
    for (const [ak, cnt] of skipCountsByArtist.entries()) {
      if (cnt >= 2) recentSkipArtists.add(ak);
    }
    // Check 2 consecutive skips at head of skips log (even if spaced > 15m)
    if (skips.length >= 2) {
      const a0 = artistKey(skips[0]?.artist);
      const a1 = artistKey(skips[1]?.artist);
      if (a0 && a0 === a1 && (now - (skips[0]?.at || 0)) < 1000 * 60 * 90) {
        recentSkipArtists.add(a0);
      }
    }

    const skippedTrackIds = new Set([
      ...skips.filter(s => s && (now - (s.at || 0)) < DAY_MS * 2).slice(0, 45).map(s => s.id),
      ...(Array.isArray(momentum.skippedIds) ? momentum.skippedIds : [])
    ]);
    const skippedTrackSigs = new Set([
      ...skips.filter(s => s && (now - (s.at || 0)) < DAY_MS * 2).slice(0, 45).map(s => s.sig).filter(Boolean)
    ]);
    const likedTrackIds = new Set(likedTracks.map(t => t.id));

    // Wave 2 — Session Context ("vibe right now"): last 3-5 picked / completed / liked tracks
    const recentMoodTracks = (Array.isArray(ts.recentMoodTracks) ? ts.recentMoodTracks : [])
      .filter(x => x && (now - (x.at || 0)) < 1000 * 60 * 90 && !bl.isTrackBlocked(x));
    const sessionTrackPool = [];
    const seenSessIds = new Set();
    const pushSessTrack = (t) => {
      if (!t || !t.id || seenSessIds.has(t.id) || skippedTrackIds.has(t.id) || bl.isTrackBlocked(t)) return;
      seenSessIds.add(t.id);
      sessionTrackPool.push(t);
    };
    (Array.isArray(momentum.recentTracks) ? momentum.recentTracks : []).slice(0, 5).forEach(pushSessTrack);
    (Array.isArray(momentum.likedTracks) ? momentum.likedTracks : []).slice(0, 3).forEach(pushSessTrack);
    (Array.isArray(momentum.completedTracks) ? momentum.completedTracks : []).slice(0, 4).forEach(pushSessTrack);
    recentMoodTracks.slice(0, 5).forEach(pushSessTrack);

    const sessionTracks = sessionTrackPool.slice(0, 5);
    const sessionTags = new Set();
    const sessionArtistKeys = new Set();
    let sessEnergySum = 0;
    let sessCyrCount = 0;
    for (const stTrack of sessionTracks) {
      const { bpm, tags } = getTrackTagsAndBpm(stTrack);
      sessEnergySum += estimateTrackEnergy(stTrack, bpm, tags);
      tags.forEach(tg => sessionTags.add(tg));
      const ext = extractRealArtistAndTitle(stTrack);
      const ak = artistKey(ext.artist);
      if (ak) sessionArtistKeys.add(ak);
      if (hasCyrillic(ext.title) || hasCyrillic(ext.artist)) sessCyrCount++;
    }
    const sessionContext = {
      active: sessionTracks.length >= 2,
      tracks: sessionTracks,
      targetEnergy: sessionTracks.length ? +(sessEnergySum / sessionTracks.length).toFixed(3) : 0.52,
      tags: sessionTags,
      artistKeys: sessionArtistKeys,
      cyrRatio: sessionTracks.length ? (sessCyrCount / sessionTracks.length) : null
    };

    const artistSeedsMap = new Map();
    const addArtistSeed = ({ id, name, source, weight, avatar = '', followers = 0 }) => {
      const cleanName = String(name || '').split(/[,&]|\bfeat\.?\b|\bft\.?\b/i)[0].trim();
      const aKey = artistKey(cleanName);
      if (!aKey || isLikelyReuploaderHandle(cleanName)) return;
      if (bl.isArtistBlocked(cleanName, id)) return;
      if (recentSkipArtists.has(aKey)) weight *= 0.18;
      if (artistAffinity[aKey] && artistAffinity[aKey] < -2) weight *= 0.25;

      const [prefix, rawId] = String(id || '').split(':');
      const prev = artistSeedsMap.get(aKey);
      if (prev) {
        prev.weight = Math.max(prev.weight, weight) + weight * 0.25;
        if (prefix === 'dz' && rawId) prev.dzId = rawId;
        if (prefix === 'sc' && rawId) prev.scId = rawId;
        if (!prev.avatar && avatar) prev.avatar = avatar;
        if (followers > prev.followers) prev.followers = followers;
      } else {
        artistSeedsMap.set(aKey, {
          aKey,
          id: id || null,
          dzId: prefix === 'dz' ? rawId : null,
          scId: prefix === 'sc' ? rawId : null,
          name: cleanName,
          source: source || 'spotify',
          weight,
          avatar,
          followers
        });
      }
    };

    const trackSeeds = [];
    const seenTrackIds = new Set();
    const addTrackSeed = (t, weight, { forceSeed = false } = {}) => {
      if (!t || !t.id || seenTrackIds.has(t.id)) return;
      if (!forceSeed) {
        if (skippedTrackIds.has(t.id)) return;
        if (bl.isTrackBlocked(t)) return;
        if (isJunkTrack(t)) return;
      }
      const ext = extractRealArtistAndTitle(t);
      const cleanT = cleanTitleForQuery(ext.title) || ext.title;
      seenTrackIds.add(t.id);
      trackSeeds.push({ track: t, realArtist: ext.artist, realTitle: cleanT, isReupload: ext.isReupload, weight });

      if (ext.isReupload) {
        addArtistSeed({ id: null, name: ext.artist, source: 'spotify', weight: weight * 0.95 });
      } else if (!isLikelyReuploaderHandle(t.artist)) {
        addArtistSeed({ id: t.artistId, name: t.artist, source: t.source, weight: weight * 0.85 });
      }
    };

    // Estimate baseline script preference first so playlist cluster selection aligns cleanly
    const baseSamples = [
      ...likedArtists.slice(0, 6).map(a => a.name),
      ...likedTracks.slice(0, 8).map(t => `${t.title} ${t.artist}`)
    ];
    const baseCyrPref = baseSamples.length > 0 && (baseSamples.filter(hasCyrillic).length / baseSamples.length) >= 0.35;

    // Mode A: Dedicated Track Radio ("Silk по этому треку") — NEVER drop the user's chosen seed track!
    if (opts.seedTrack && opts.seedTrack.id) {
      addTrackSeed(opts.seedTrack, 10.0, { forceSeed: true });
    }
    // Mode B: Dedicated Playlist Radio ("Silk по плейлисту")
    else if (opts.seedPlaylistId) {
      const plTracks = selectCoherentPlaylistTracks(playlists, opts.seedPlaylistId, baseCyrPref);
      plTracks.forEach((t, i) => addTrackSeed(t, 4.0 * Math.max(0.6, 1.2 - i * 0.03)));
    }
    // Mode C: Full Personal Profile (Session Context steers active vibe; global likes act as soft background bonus)
    else {
      const hasSession = sessionContext.active;
      const globalMult = hasSession ? 0.62 : 1.0;

      // Active session tracks ("vibe right now") lead the corridor!
      sessionContext.tracks.slice(0, 5).forEach((t, idx) => {
        addTrackSeed(t, 6.2 * Math.max(0.68, 1.15 - idx * 0.08));
      });
      (Array.isArray(momentum.likedTracks) ? momentum.likedTracks : []).slice(0, 4).forEach(t => {
        addTrackSeed(t, 5.8);
      });
      (Array.isArray(momentum.completedTracks) ? momentum.completedTracks : []).slice(0, 3).forEach(t => {
        addTrackSeed(t, 4.6);
      });

      likedArtists.forEach((a, idx) => {
        addArtistSeed({
          id: a.id,
          name: a.name,
          source: a.source,
          weight: 4.5 * globalMult * Math.max(0.65, 1.3 - idx * 0.05),
          avatar: a.avatar || '',
          followers: Number(a.followers || 0)
        });
      });

      likedTracks.forEach((t, idx) => {
        addTrackSeed(t, 3.6 * globalMult * Math.max(0.55, 1.35 - idx * 0.03));
      });

      const coherentPlTracks = selectCoherentPlaylistTracks(playlists, null, baseCyrPref);
      coherentPlTracks.forEach(t => addTrackSeed(t, 2.2 * globalMult));

      recentPlayed
        .filter(r => r.completed === true && !skippedTrackIds.has(r.id) && !bl.isTrackBlocked(r))
        .slice(0, 14)
        .forEach((r, idx) => {
          addTrackSeed(r, 2.5 * Math.max(0.55, 1.2 - idx * 0.04));
        });
    }

    const artistSeeds = [...artistSeedsMap.values()].sort((a, b) => b.weight - a.weight);

    let cyrCount = 0;
    let totalSamples = 0;
    for (const a of artistSeeds.slice(0, 8)) {
      if (hasCyrillic(a.name)) cyrCount++;
      totalSamples++;
    }
    for (const { realTitle, realArtist } of trackSeeds.slice(0, 12)) {
      if (hasCyrillic(realTitle) || hasCyrillic(realArtist)) cyrCount++;
      totalSamples++;
    }
    let prefersCyrillicScene = totalSamples > 0 && (cyrCount / totalSamples) >= 0.35;
    // Session Context language override: if user is clearly in a foreign or RU streak right now (3+ tracks), follow their current evening mood!
    if (!opts.seedTrack && !opts.seedPlaylistId && sessionContext.tracks.length >= 3 && sessionContext.cyrRatio !== null) {
      if (sessionContext.cyrRatio >= 0.65) prefersCyrillicScene = true;
      else if (sessionContext.cyrRatio <= 0.15) prefersCyrillicScene = false;
    }

    const likedArtistKeys = new Set(artistSeeds.map(a => a.aKey));
    const meaningfulSearches = recentSearches
      .map(q => String(q || '').trim())
      .filter(q => q.length >= 4 && !/^https?:\/\//i.test(q));

    return {
      bl,
      likedTracks,
      likedArtists,
      likedTrackIds,
      likedArtistKeys,
      artistSeeds,
      trackSeeds,
      recentPlayed,
      playHistory,
      skippedTrackIds,
      skippedTrackSigs,
      recentSkipArtists,
      artistAffinity,
      prefersCyrillicScene,
      sessionContext,
      meaningfulSearches
    };
  }

  const MOOD_QUERY_HINTS = {
    calm: 'chill acoustic indie',
    energy: 'phonk rave punk drive',
    sad: 'sad грустная инди',
    night: 'ночной вайб night atmospheric'
  };

  async function generateWebFlow({
    mode = 'balance',
    mood = 'any',
    lang = 'any',
    seedTrack = null,
    seedPlaylistId = null,
    sessionMomentum = null,
    excludeIds = [],
    sessionArtists = []
  } = {}) {
    const safeMode = ['familiar', 'balance', 'discover'].includes(mode) ? mode : 'balance';
    const safeMood = ['any', 'calm', 'energy', 'sad', 'night'].includes(mood) ? mood : 'any';
    const safeLang = ['any', 'ru', 'foreign'].includes(lang) ? lang : 'any';

    const st = readUserState();
    const profile = buildCleanTasteProfile(st, { seedTrack, seedPlaylistId, sessionMomentum });
    const now = Date.now();

    const excludedSet = new Set([
      ...(Array.isArray(excludeIds) ? excludeIds : []),
      ...profile.skippedTrackIds
    ]);
    const excludedSigs = new Set([...(profile.skippedTrackSigs || [])]);
    if (seedTrack?.id) {
      excludedSet.add(seedTrack.id);
      const sSig = canonicalTrackSig(seedTrack);
      if (sSig) excludedSigs.add(sSig);
    }

    const recentPlayedIds = new Set(profile.recentPlayed.slice(0, 18).map(x => x.id));

    // Enrich seed track / active session tracks first (fast cached or <= 1200ms) so we have real BPM & genre tags!
    const seedTagsSet = new Set([...(profile.sessionContext?.tags || [])]);
    let seedMeta = null;
    if (tasteMeta) {
      const preEnrichList = [];
      if (seedTrack?.id) preEnrichList.push(seedTrack);
      else if (profile.sessionContext?.tracks?.length) preEnrichList.push(...profile.sessionContext.tracks.slice(0, 4));
      if (preEnrichList.length) {
        const enrichedSeedMap = await tasteMeta.enrichTracksBatch(preEnrichList, { limit: 4, timeoutMs: 1200 }).catch(() => new Map());
        if (seedTrack?.id && enrichedSeedMap.has(seedTrack.id)) {
          seedMeta = enrichedSeedMap.get(seedTrack.id);
          (seedMeta.tags || []).forEach(tg => seedTagsSet.add(tg));
        } else {
          for (const m of enrichedSeedMap.values()) {
            (m.tags || []).forEach(tg => seedTagsSet.add(tg));
          }
        }
      }
    }

    // Track which Latin-named artists belong to the Russian scene (e.g. CUPSIZE, FORTUNA 812, ooes, Lida)
    const ruSceneArtistKeys = new Set();
    for (const { realArtist, realTitle } of profile.trackSeeds) {
      if (hasCyrillic(realTitle) || hasCyrillic(realArtist)) {
        const ak = artistKey(realArtist);
        if (ak) ruSceneArtistKeys.add(ak);
      }
    }

    const isTrackRadio = Boolean(seedTrack && seedTrack.id);
    const seedExt = isTrackRadio ? extractRealArtistAndTitle(seedTrack) : null;
    const seedArtistK = seedExt ? artistKey(seedExt.artist) : '';
    const shortArtistLabel = (name) => {
      const s = String(name || '').split(/[,&]|\bfeat\.?\b|\bft\.?\b/i)[0].trim();
      return s.length > 20 ? `${s.slice(0, 19).trim()}…` : s;
    };
    let trackRadioCyrillic = isTrackRadio && (hasCyrillic(seedExt.title) || hasCyrillic(seedExt.artist));
    let seedDirectTotal = 0;
    let seedDirectCyr = 0;

    const candidates = new Map();
    const ring2ArtistKeys = new Set();

    const addCandidate = (track, ring, baseScore, {
      rawScObj = null,
      isDeepCut = false,
      isRuCluster = false,
      isDirectSeedNeighbor = false,
      reason = '',
      reasonPrio = 1
    } = {}) => {
      if (isJunkTrack(track, rawScObj)) return;
      if (profile.bl.isTrackBlocked(track)) return;
      if (excludedSet.has(track.id)) return;

      const sig = canonicalTrackSig(track);
      if (!sig || excludedSigs.has(sig)) return;

      const ext = extractRealArtistAndTitle(track);
      const aKey = artistKey(ext.artist);
      if (profile.recentSkipArtists.has(aKey)) return;

      const hasCyr = hasCyrillic(track.title) || hasCyrillic(track.artist);
      if (hasCyr && aKey) ruSceneArtistKeys.add(aKey);
      if (isTrackRadio && isDirectSeedNeighbor) {
        seedDirectTotal++;
        if (hasCyr) seedDirectCyr++;
        if (seedDirectTotal >= 4 && (seedDirectCyr / seedDirectTotal) >= 0.35) {
          trackRadioCyrillic = true;
        }
      }
      const inRuScene = hasCyr || isRuCluster || ruSceneArtistKeys.has(aKey);
      const wantRuScene = isTrackRadio ? trackRadioCyrillic : profile.prefersCyrillicScene;

      // Language filter enforcement
      if (safeLang === 'ru' && !inRuScene) return;
      if (safeLang === 'foreign' && (hasCyr || inRuScene)) return;

      // In Track Radio for pure foreign seeds (e.g. Radiohead, Daft Punk), block accidental Cyrillic drift unless user chose RU
      if (isTrackRadio && safeLang === 'any' && !trackRadioCyrillic && hasCyr && !isDirectSeedNeighbor) {
        return;
      }

      // 7-day temporal cooldown from playHistory!
      const hist = profile.playHistory[sig];
      const ageMs = hist?.lastAt ? (now - hist.lastAt) : Infinity;
      if (safeMode === 'discover' && (profile.likedTrackIds.has(track.id) || recentPlayedIds.has(track.id) || ageMs < DAY_MS * 3)) {
        return;
      }

      // Scene coherence guard for 2-hop outer ring (applies to Track Radio too so 2-hop never drifts off-scene!)
      if (ring === 3 && safeLang !== 'foreign' && wantRuScene) {
        if (!inRuScene && !ring2ArtistKeys.has(aKey) && !profile.likedArtistKeys.has(aKey)) return;
      }
      if (ring <= 2 && aKey) ring2ArtistKeys.add(aKey);

      const { bpm, tags } = getTrackTagsAndBpm(track, rawScObj);
      const energy = estimateTrackEnergy(track, bpm, tags);
      let score = baseScore;
      let finalReason = reason;
      let finalReasonPrio = reasonPrio;

      // Temporal cooldown penalties vs freshness bonus
      if (ageMs < DAY_MS) score -= 46;
      else if (ageMs < DAY_MS * 4) score -= 24;
      else if (ageMs < DAY_MS * 7) score -= 11;
      else score += 9; // Fresh unplayed track bonus!

      if (isDeepCut) score += (safeMode === 'discover' ? 16 : 9);

      // Genre / tag overlap bonus with seed or active session tags!
      if (seedTagsSet.size && tags.length) {
        const shared = tags.filter(tg => seedTagsSet.has(tg)).length;
        if (shared > 0) {
          score += Math.min(18, shared * 7);
          if (!finalReason || finalReasonPrio < 2) {
            finalReason = 'общий жанр';
            finalReasonPrio = 2;
          }
        }
      }

      // In Track Radio, stay loyal to the seed track instead of biasing toward unrelated global likes!
      if (isTrackRadio) {
        if (seedArtistK && aKey === seedArtistK) score += 6;
        if (recentPlayedIds.has(track.id)) score -= 14;
      } else {
        // Wave 2 — Session Context corridor ("vibe right now"): steer energy smoothly toward recent 3-5 tracks
        if (profile.sessionContext?.active) {
          const eDiff = Math.abs(energy - profile.sessionContext.targetEnergy);
          if (eDiff <= 0.16) {
            score += 11;
            if (!finalReason || finalReasonPrio < 2) {
              finalReason = 'под текущий вайб';
              finalReasonPrio = 2;
            }
          } else if (eDiff > 0.38) {
            score -= 10;
          }
          if (profile.sessionContext.artistKeys.has(aKey)) score += 7;
        }

        const globalScale = profile.sessionContext?.active ? 0.65 : 1.0;
        if (profile.artistAffinity[aKey]) score += profile.artistAffinity[aKey] * 4.2 * globalScale;
        if (profile.likedTrackIds.has(track.id)) {
          const isForgottenLike = ageMs > DAY_MS * 14;
          score += (safeMode === 'familiar' ? (isForgottenLike ? 20 : 14) : -22);
          if (safeMode === 'familiar' && isForgottenLike) {
            finalReason = 'забытый лайк';
            finalReasonPrio = 4;
          }
        } else if (recentPlayedIds.has(track.id)) {
          score -= 18;
        } else if (profile.likedArtistKeys.has(aKey)) {
          score += (safeMode === 'familiar' ? 24 : safeMode === 'balance' ? 8 : -14) * globalScale;
          if (!finalReason) {
            finalReason = 'знакомый артист';
            finalReasonPrio = 1;
          }
        }
      }

      // Mood score (using real BPM + genre tags!)
      score += scoreMoodFit(track, safeMood, energy, tags);

      // Language / scene coherence boost & drift penalty
      if (safeLang === 'ru' && hasCyr) score += 16;
      else if (safeLang === 'any' && wantRuScene) {
        if (inRuScene) score += (isTrackRadio ? 14 : 10);
        else if (isTrackRadio && !isDirectSeedNeighbor) score -= 18;
      }

      // Studio quality vs live/reupload
      if (ext.isReupload || isLikelyReuploaderHandle(track.artist)) score -= 26;
      if (LIVE_SNIPPET_RE.test(track.title)) score -= 32;
      if (track.source === 'spotify') score += 8;

      if (!finalReason) {
        finalReason = ring === 3 ? 'свежее открытие' : (isTrackRadio && seedExt?.artist ? `похоже на ${shortArtistLabel(seedExt.artist)}` : 'под текущий вайб');
      }

      const prev = candidates.get(sig);
      if (prev) {
        prev.hits += 1;
        prev.score = Math.max(prev.score, score) + (isTrackRadio ? 34 : 28);
        if (ring < prev.ring) prev.ring = ring;
        if (finalReason && finalReasonPrio > (prev.reasonPrio || 0)) {
          prev.reason = finalReason;
          prev.reasonPrio = finalReasonPrio;
        }
        if (tags.length) prev.tags = [...new Set([...(prev.tags || []), ...tags])];
        if (bpm && !prev.bpm) prev.bpm = bpm;
        if (prev.track.source === 'soundcloud' && track.source === 'spotify') prev.track = track;
      } else {
        candidates.set(sig, {
          track,
          ring,
          score: score + Math.random() * (isTrackRadio ? 4.5 : 9),
          energy,
          bpm,
          tags,
          reason: finalReason,
          reasonPrio: finalReasonPrio,
          hits: 1
        });
      }
    };

    const chosenArtists = weightedSample(profile.artistSeeds, isTrackRadio ? 2 : 4);
    const chosenTracks = isTrackRadio
      ? profile.trackSeeds.slice(0, 1)
      : weightedSample(profile.trackSeeds, 4);

    // If Track Radio was triggered on a SoundCloud reupload under an uploader handle, recover real artist via Deezer Track Search!
    if (isTrackRadio && !chosenArtists.length && chosenTracks[0]) {
      const recovered = await resolveDzTrackMeta(chosenTracks[0].realTitle, chosenTracks[0].realArtist);
      if (recovered && !profile.bl.isArtistBlocked(recovered.name, recovered.id)) {
        chosenArtists.push({
          aKey: artistKey(recovered.name),
          id: recovered.id,
          dzId: recovered.rawId,
          scId: null,
          name: recovered.name,
          source: 'spotify',
          weight: 9.0,
          avatar: recovered.avatar || '',
          followers: recovered.followers || 0
        });
        chosenTracks[0].realArtist = recovered.name;
      }
    }
    const ring2Seeds = [];

    if (!chosenArtists.length && !chosenTracks.length) {
      const fbQ = safeLang === 'ru'
        ? (MOOD_QUERY_HINTS[safeMood] || 'русский инди рок альтернатива')
        : (MOOD_QUERY_HINTS[safeMood] || profile.meaningfulSearches[0] || 'indie alternative electronic');
      const [chartRes, catRes] = await Promise.all([
        safeLang === 'ru' ? Promise.resolve(null) : fetchDzJson('https://api.deezer.com/chart/0/tracks?limit=25'),
        searchCatalog(fbQ).catch(() => ({ tracks: [] }))
      ]);
      (chartRes?.data || []).forEach(t => addCandidate(normDzTrack(t), 2, 58));
      (catRes?.tracks || []).forEach((t, i) => addCandidate(t, 2, 72 - i));
    } else {
      const tasks = [];

      // 1. Official Deezer Artist Graph + Album Deep Cuts + Community Co-Occurrence!
      for (const a of chosenArtists) {
        tasks.push((async () => {
          const dzArtist = a.dzId ? { id: `dz:${a.dzId}`, rawId: a.dzId, name: a.name } : await resolveDzArtist(a.name);
          const dzId = dzArtist?.rawId;
          if (!dzId) return;

          const [topRes, radioRes, relRes, deepCuts] = await Promise.all([
            fetchDzJson(`https://api.deezer.com/artist/${encodeURIComponent(dzId)}/top?limit=16`),
            fetchDzJson(`https://api.deezer.com/artist/${encodeURIComponent(dzId)}/radio?limit=30`),
            fetchDzJson(`https://api.deezer.com/artist/${encodeURIComponent(dzId)}/related?limit=14`),
            fetchDzArtistDeepCuts(dzId, dzArtist)
          ]);

          const topIds = new Set((topRes?.data || []).map(t => `dz:${t.id}`));
          const seedIsRu = hasCyrillic(a.name) || ruSceneArtistKeys.has(a.aKey);
          const seedLbl = shortArtistLabel(a.name);

          // Ring 1: Artist Top + Album Deep Cuts!
          (topRes?.data || []).forEach((t, i) => {
            addCandidate(normDzTrack(t), 1, 80 - i * 0.9, { isRuCluster: seedIsRu, isDirectSeedNeighbor: isTrackRadio, reason: `знакомый артист`, reasonPrio: 2 });
          });
          deepCuts.forEach((t, i) => {
            if (!topIds.has(t.id)) {
              addCandidate(t, 1, 79 - i * 0.5, { isDeepCut: true, isRuCluster: seedIsRu, isDirectSeedNeighbor: isTrackRadio, reason: `альбомный трек ${seedLbl}`, reasonPrio: 3 });
            }
          });

          // Ring 2A: Artist Radio
          (radioRes?.data || []).forEach((t, i) => {
            addCandidate(normDzTrack(t), 2, (isTrackRadio ? 88 : 90) - i * 0.65, { isRuCluster: seedIsRu, isDirectSeedNeighbor: isTrackRadio, reason: `похоже на ${seedLbl}`, reasonPrio: 3 });
          });

          // Ring 2B: Top 6 Related Artists (Top + Deep Cuts of #1 related!)
          const relArtists = (relRes?.data || [])
            .filter(ra => !profile.recentSkipArtists.has(artistKey(ra.name)) && !profile.bl.isArtistBlocked(ra.name, `dz:${ra.id}`))
            .slice(0, 6);
          for (const ra of relArtists) {
            if (seedIsRu) ruSceneArtistKeys.add(artistKey(ra.name));
            if (!profile.likedArtistKeys.has(artistKey(ra.name))) {
              ring2Seeds.push({ kind: 'dz-artist', rawId: String(ra.id), isRu: seedIsRu, seedName: seedLbl });
            }
          }
          await Promise.allSettled(relArtists.map((ra, rIdx) => (async () => {
            const td = await fetchDzJson(`https://api.deezer.com/artist/${encodeURIComponent(ra.id)}/top?limit=8`);
            (td?.data || []).forEach((t, i) => addCandidate(normDzTrack(t, ra), 2, (isTrackRadio ? 85 : 88) - rIdx * 1.4 - i * 1.2, { isRuCluster: seedIsRu, isDirectSeedNeighbor: isTrackRadio, reason: `похоже на ${seedLbl}`, reasonPrio: 3 }));
            if (rIdx < 2) {
              const relDeep = await fetchDzArtistDeepCuts(String(ra.id), ra);
              relDeep.slice(0, 6).forEach((t, i) => addCandidate(t, 2, (isTrackRadio ? 81 : 83) - i, { isDeepCut: true, isRuCluster: seedIsRu, isDirectSeedNeighbor: isTrackRadio, reason: `похоже на ${seedLbl}`, reasonPrio: 3 }));
            }
          })()));
        })());
      }

      // 2. Community Playlist Co-Occurrence (Deezer + Expanded SoundCloud Co-Occurrence for RU underground!)
      if (!isTrackRadio && chosenArtists[0]) {
        const moodHint = safeMood !== 'any' ? (MOOD_QUERY_HINTS[safeMood] || '') : '';
        const seedIsRu = hasCyrillic(chosenArtists[0].name) || ruSceneArtistKeys.has(chosenArtists[0].aKey);
        tasks.push(
          fetchDzCoOccurrenceTracks(chosenArtists[0].name, moodHint).then(list => {
            list.forEach((t, i) => addCandidate(t, 2, 85 - i * 0.5, { isDeepCut: true, isRuCluster: seedIsRu, reason: 'из похожих плейлистов', reasonPrio: 4 }));
          }).catch(() => {})
        );
        // SoundCloud playlist co-occurrence for top seed artist (huge boost for RU underground / niche scenes!)
        tasks.push(
          fetchScCoOccurrenceTracks({ artistName: chosenArtists[0].name }).then(items => {
            items.slice(0, 18).forEach((it, i) => {
              const coBoost = it.coCount >= 2 ? 14 : (it.artistCoCount >= 2 ? 7 : 0);
              addCandidate(it.track, 2, 82 + coBoost - i * 0.6, {
                rawScObj: it.rawScObj,
                isRuCluster: seedIsRu,
                reason: 'из похожих плейлистов',
                reasonPrio: it.coCount >= 2 ? 5 : 3
              });
            });
          }).catch(() => {})
        );
      }

      // 2B. External Similarity Graph: ListenBrainz Labs + Optional Last.fm (zero key required; Last.fm activates if key is set)
      if (tasteMeta && chosenArtists[0]) {
        for (const seedArt of chosenArtists.slice(0, isTrackRadio ? 1 : 2)) {
          tasks.push((async () => {
            const graph = await tasteMeta.getArtistGraphExternal(seedArt.name);
            if (!graph) return;
            (graph.tags || []).slice(0, 5).forEach(tg => seedTagsSet.add(tg));
            const simList = (graph.similar || [])
              .filter(sa => !profile.recentSkipArtists.has(artistKey(sa.name)) && !profile.bl.isArtistBlocked(sa.name, null))
              .slice(0, 4);
            const seedIsRu = hasCyrillic(seedArt.name) || ruSceneArtistKeys.has(seedArt.aKey);
            const seedLbl = shortArtistLabel(seedArt.name);
            await Promise.allSettled(simList.map(async (sa, idx) => {
              const dzA = await resolveDzArtist(sa.name);
              if (dzA?.rawId) {
                const td = await fetchDzJson(`https://api.deezer.com/artist/${encodeURIComponent(dzA.rawId)}/top?limit=5`);
                (td?.data || []).forEach((t, i) => {
                  addCandidate(normDzTrack(t, dzA), 2, (isTrackRadio ? 87 : 86) - idx * 1.5 - i * 1.2, {
                    isRuCluster: seedIsRu,
                    isDirectSeedNeighbor: isTrackRadio,
                    reason: `похоже на ${seedLbl}`,
                    reasonPrio: 4
                  });
                });
              }
            }));
          })());
        }
        // Optional Last.fm track.getSimilar when user provided a key & Track Radio is active
        if (isTrackRadio && seedExt?.artist && seedExt?.title && tasteMeta.getLastFmKey()) {
          tasks.push((async () => {
            const simTracks = await tasteMeta.getSimilarTracksExternal(seedExt.artist, seedExt.title);
            const seedLbl = shortArtistLabel(seedExt.artist);
            await Promise.allSettled(simTracks.slice(0, 5).map(async (stItem, idx) => {
              const r = await fetchDzJson(`https://api.deezer.com/search/track?q=${encodeURIComponent(`${stItem.artist} ${stItem.title}`)}&limit=3`);
              const best = (r?.data || [])[0];
              if (best) {
                addCandidate(normDzTrack(best), 2, 95 - idx * 1.5, {
                  isRuCluster: trackRadioCyrillic,
                  isDirectSeedNeighbor: true,
                  reason: `похоже на ${seedLbl}`,
                  reasonPrio: 4
                });
              }
            }));
          })());
        }
      }

      // 3. YouTube Music Up-Next Radio (laser-accurate track-level radio!)
      const ytmQueries = [];
      for (const { track, realArtist, realTitle } of chosenTracks.slice(0, 2)) {
        if (String(track.id).startsWith('yt:')) ytmQueries.push({ videoId: track.rawId, artist: realArtist, isRu: hasCyrillic(realTitle) || hasCyrillic(realArtist) });
        else if (realTitle || realArtist) ytmQueries.push({ artist: realArtist, title: realTitle, isRu: hasCyrillic(realTitle) || hasCyrillic(realArtist) });
      }
      if (!ytmQueries.length && chosenArtists[0]) {
        ytmQueries.push({ artist: chosenArtists[0].name, title: '', isRu: hasCyrillic(chosenArtists[0].name) });
      }
      for (const qObj of ytmQueries.slice(0, 2)) {
        tasks.push((async () => {
          const vid = qObj.videoId || await findYtmSeedVideoId(qObj.artist, qObj.title);
          if (!vid) return;
          const upList = await fetchYtmUpNext(vid);
          const seedLbl = shortArtistLabel(qObj.artist || chosenArtists[0]?.name || '');
          upList.forEach((t, idx) => {
            if (qObj.isRu) ruSceneArtistKeys.add(artistKey(t.artist));
            addCandidate(t, 2, (isTrackRadio ? 104 : 92) - idx * 0.85, {
              isRuCluster: qObj.isRu,
              isDirectSeedNeighbor: isTrackRadio,
              reason: seedLbl ? `похоже на ${seedLbl}` : 'под текущий вайб',
              reasonPrio: 4
            });
            if (idx < 3 && !profile.likedArtistKeys.has(artistKey(t.artist))) {
              ring2Seeds.push({ kind: 'yt-track', rawId: t.rawId, isRu: qObj.isRu, seedName: seedLbl });
            }
          });
        })());
      }

      // 4. Official SoundCloud Tracks / Related & Multi-Playlist Co-Occurrence (quality-gated!)
      for (const a of chosenArtists.filter(x => x.scId).slice(0, 2)) {
        tasks.push(
          scFetchJson(`https://api-v2.soundcloud.com/users/${encodeURIComponent(a.scId)}/tracks?limit=16`)
            .then(d => {
              (d?.collection || []).filter(scPlayable).forEach((raw, i) => {
                addCandidate(normalizeScTrack(raw), 1, 77 - i * 0.9, { rawScObj: raw, isRuCluster: hasCyrillic(a.name) || ruSceneArtistKeys.has(a.aKey), isDirectSeedNeighbor: isTrackRadio, reason: 'знакомый артист', reasonPrio: 2 });
              });
            }).catch(() => {})
        );
      }
      let seedScGenreTags = '';
      if (seedTrack && String(seedTrack.id).startsWith('sc:') && seedTrack.rawId) {
        const seedLbl = shortArtistLabel(seedExt?.artist || seedTrack.artist);
        // 4A. Direct SC related tracks (strictly filtered against audiobooks/chapters/non-music!)
        tasks.push(
          scFetchJson(`https://api-v2.soundcloud.com/tracks/${encodeURIComponent(seedTrack.rawId)}/related?limit=28`)
            .then(d => {
              (d?.collection || []).filter(scPlayable).forEach((raw, idx) => {
                addCandidate(normalizeScTrack(raw), 2, 96 - idx * 0.9, { rawScObj: raw, isRuCluster: trackRadioCyrillic, isDirectSeedNeighbor: true, reason: seedLbl ? `похоже на ${seedLbl}` : 'под текущий вайб', reasonPrio: 4 });
              });
            }).catch(() => {})
        );
        // 4B. SC track metadata (genre + tags)
        tasks.push(
          scFetchJson(`https://api-v2.soundcloud.com/tracks/${encodeURIComponent(seedTrack.rawId)}`)
            .then(meta => {
              if (!meta) return;
              const g = String(meta.genre || '').trim();
              const tags = String(meta.tag_list || '').replace(/"/g, ' ').trim();
              const tagTokens = `${g} ${tags}`
                .split(/\s+/)
                .filter(w => w.length >= 3 && !SC_NON_MUSIC_GENRE_RE.test(w) && !/^(music|song|track|new|audio|soundcloud)$/i.test(w));
              tagTokens.slice(0, 5).forEach(tg => seedTagsSet.add(tg.toLowerCase()));
              const cleanTags = tagTokens.slice(0, 3).join(' ');
              if (cleanTags) seedScGenreTags = cleanTags;
            }).catch(() => {})
        );
        // 4C. Expanded SC Multi-Playlist Co-Occurrence (tracks appearing in 2+ human playlists get major tie boost!)
        tasks.push(
          fetchScCoOccurrenceTracks({ scTrackId: seedTrack.rawId, artistName: seedExt?.artist || '' })
            .then(items => {
              items.forEach((it, i) => {
                const coBoost = it.coCount >= 2 ? 15 : (it.artistCoCount >= 2 ? 7 : 0);
                addCandidate(it.track, 2, 88 + coBoost - i * 0.65, {
                  rawScObj: it.rawScObj,
                  isRuCluster: trackRadioCyrillic,
                  isDirectSeedNeighbor: true,
                  reason: 'из похожих плейлистов',
                  reasonPrio: it.coCount >= 2 ? 5 : 4
                });
              });
            }).catch(() => {})
        );
      }

      await Promise.allSettled(tasks);

      // 5. Ring 3: 2-Hop Outer Discovery
      if (ring2Seeds.length) {
        const hop2 = ring2Seeds.sort(() => Math.random() - 0.5).slice(0, 3);
        await Promise.allSettled(hop2.map(seed => {
          if (seed.kind === 'yt-track') {
            return fetchYtmUpNext(seed.rawId)
              .then(list => list.slice(0, 10).forEach((t, i) => addCandidate(t, 3, 82 - i, { isRuCluster: seed.isRu, reason: 'свежее открытие', reasonPrio: 2 })))
              .catch(() => {});
          }
          if (seed.kind === 'dz-artist') {
            return fetchDzJson(`https://api.deezer.com/artist/${encodeURIComponent(seed.rawId)}/related?limit=5`)
              .then(async rel => {
                const outerList = (rel?.data || [])
                  .filter(ra => !profile.likedArtistKeys.has(artistKey(ra.name)) && !profile.recentSkipArtists.has(artistKey(ra.name)) && !profile.bl.isArtistBlocked(ra.name, `dz:${ra.id}`))
                  .slice(0, 2);
                await Promise.allSettled(outerList.map(outer =>
                  fetchDzJson(`https://api.deezer.com/artist/${encodeURIComponent(outer.id)}/top?limit=7`)
                    .then(td => (td?.data || []).forEach((t, i) => addCandidate(normDzTrack(t, outer), 3, 80 - i * 1.1, { isRuCluster: seed.isRu, reason: seed.seedName ? `свежее · как ${seed.seedName}` : 'свежее открытие', reasonPrio: 2 })))
                    .catch(() => {})
                ));
              }).catch(() => {});
          }
          return Promise.resolve();
        }));
      }

      // 6. Smart Scene Enrichment for Unofficial / Sparse SC Seeds (never search by generic track title!)
      const uniqueCandArtists = new Set([...candidates.values()].map(c => artistKey(extractRealArtistAndTitle(c.track).artist)).filter(Boolean));
      if (isTrackRadio && (candidates.size < 14 || uniqueCandArtists.size < 7)) {
        const enrichTasks = [];
        // 6A. If the SC track had clean musical genre/tags, pull clean musical tracks in that genre + scene!
        if (seedScGenreTags) {
          const gq = trackRadioCyrillic && !hasCyrillic(seedScGenreTags) ? `${seedScGenreTags} русский` : seedScGenreTags;
          enrichTasks.push(
            searchCatalog(gq).then(cat => {
              (cat?.tracks || []).slice(0, 18).forEach((t, i) => addCandidate(t, 3, 76 - i * 0.8, { isRuCluster: trackRadioCyrillic, reason: 'общий жанр', reasonPrio: 3 }));
            }).catch(() => {})
          );
        }
        // 6B. Supplement from user's own scene-matched taste graph (Deezer radio of liked artists in same language/scene)
        const sceneLiked = (profile.likedArtists || [])
          .filter(a => !profile.bl.isArtistBlocked(a.name, a.id))
          .slice(0, 3);
        for (const la of sceneLiked) {
          enrichTasks.push((async () => {
            const dzA = String(la.id || '').startsWith('dz:') ? { rawId: String(la.id).slice(3), name: la.name } : await resolveDzArtist(la.name);
            if (!dzA?.rawId) return;
            const rd = await fetchDzJson(`https://api.deezer.com/artist/${encodeURIComponent(dzA.rawId)}/radio?limit=16`);
            (rd?.data || []).forEach((t, i) => addCandidate(normDzTrack(t), 3, 74 - i * 0.7, { isRuCluster: trackRadioCyrillic, reason: `похоже на ${shortArtistLabel(la.name)}`, reasonPrio: 2 }));
          })());
        }
        await Promise.allSettled(enrichTasks);
      }
    }

    // Safety net if strict mood+lang filter narrowed the pool below 12 tracks (NEVER search by raw amateur uploader/title!)
    if (candidates.size < 12) {
      const wantRu = safeLang === 'ru' || (safeLang === 'any' && (isTrackRadio ? trackRadioCyrillic : profile.prefersCyrillicScene));
      const fbSeed = safeLang === 'foreign'
        ? (MOOD_QUERY_HINTS[safeMood] ? `indie alternative ${MOOD_QUERY_HINTS[safeMood].replace(/[а-яёА-ЯЁ]+/g, '').trim()}` : 'indie rock post punk alternative electronic')
        : (wantRu ? 'русский инди пост панк альтернатива' : (chosenArtists[0]?.name || 'indie rock alternative'));
      const moodKw = safeLang === 'foreign' ? '' : (safeMood !== 'any' ? (MOOD_QUERY_HINTS[safeMood] || '') : '');
      const catFb = await searchCatalog(`${fbSeed} ${moodKw}`.trim()).catch(() => ({ tracks: [] }));
      (catFb.tracks || []).forEach((t, i) => addCandidate(t, 2, 68 - i, { isRuCluster: wantRu, reason: 'под текущий вайб', reasonPrio: 1 }));
    }

    // Wave 1 — Real BPM + Genre Enrichment on Top Candidates (bounded <= 1400ms, disk-cached!)
    if (tasteMeta && candidates.size > 0) {
      const topForMeta = [...candidates.values()]
        .sort((a, b) => b.score - a.score)
        .slice(0, 14);
      const enrichedMap = await tasteMeta.enrichTracksBatch(
        topForMeta.map(c => c.track),
        { limit: 12, timeoutMs: 1400 }
      ).catch(() => new Map());

      for (const c of topForMeta) {
        const m = enrichedMap.get(c.track.id);
        if (!m) continue;
        const oldMood = scoreMoodFit(c.track, safeMood, c.energy, c.tags || []);
        const mergedTags = [...new Set([...(c.tags || []), ...(m.tags || [])])];
        const newBpm = m.bpm || c.bpm || 0;
        const newEnergy = estimateTrackEnergy(c.track, newBpm, mergedTags);
        const newMood = scoreMoodFit(c.track, safeMood, newEnergy, mergedTags);
        c.bpm = newBpm;
        c.tags = mergedTags;
        c.energy = newEnergy;
        c.score += (newMood - oldMood);
        if (seedTagsSet.size && mergedTags.length) {
          const shared = mergedTags.filter(tg => seedTagsSet.has(tg)).length;
          if (shared > 0) {
            c.score += Math.min(12, shared * 4);
            if (!c.reason || (c.reasonPrio || 0) < 2) {
              c.reason = 'общий жанр';
              c.reasonPrio = 2;
            }
          }
        }
        if (newBpm) c.track = { ...c.track, bpm: newBpm };
      }
    }

    // --- ENERGY/BPM CURVE-SMOOTHED, ANTI-DUPLICATE & ARTIST-SPACED SEQUENCING ---
    const buckets = { 1: [], 2: [], 3: [] };
    for (const c of candidates.values()) buckets[c.ring].push(c);
    buckets[1].sort((a, b) => b.score - a.score);
    buckets[2].sort((a, b) => b.score - a.score);
    buckets[3].sort((a, b) => b.score - a.score);

    const TARGET = 22;
    const pattern = isTrackRadio
      ? [2, 2, 1, 2, 2, 2, 3, 1]
      : safeMode === 'familiar'
        ? [1, 2, 1, 2, 2, 1, 3, 2]
        : safeMode === 'discover'
          ? [2, 3, 2, 3, 3, 2, 3, 2]
          : [2, 2, 1, 2, 3, 2, 3, 2];

    // Windowed diversity: max 1 track per artist inside a rolling window of 5-6 consecutive tracks!
    const ARTIST_WINDOW = 5;
    const recentArtistWindow = (Array.isArray(sessionArtists) ? sessionArtists.slice(-ARTIST_WINDOW) : []).map(artistKey);
    const artistCounts = new Map();
    const chosen = [];
    const usedIds = new Set();
    const usedBaseTitles = new Set();
    const usedArtworks = new Set();
    if (seedTrack?.title) {
      const seedBt = baseTitleKey(extractRealArtistAndTitle(seedTrack).title);
      if (seedBt && seedBt.length >= 3) usedBaseTitles.add(seedBt);
    }
    let prevEnergy = seedTrack
      ? estimateTrackEnergy(seedTrack, seedMeta?.bpm || Number(seedTrack.bpm || 0), seedMeta?.tags || [])
      : (profile.sessionContext?.active && safeMood === 'any'
        ? profile.sessionContext.targetEnergy
        : (safeMood === 'calm' ? 0.34 : safeMood === 'energy' ? 0.74 : 0.52));

    const canAcceptCandidate = (c, { strictArtistCap = true, strictArtwork = true, strictWindow = true } = {}) => {
      if (!c || usedIds.has(c.track.id)) return false;
      const ext = extractRealArtistAndTitle(c.track);
      const ak = artistKey(ext.artist);
      const bt = baseTitleKey(ext.title);
      // HARD anti-duplicate: never put two tracks with the same normalized base title in one queue!
      if (bt && bt.length >= 3 && usedBaseTitles.has(bt)) return false;
      const artK = artworkDedupKey(c.track.artwork);
      // In Track Radio, avoid multiple tracks sharing the exact same artwork URL (reupload packs / series!)
      if (strictArtwork && isTrackRadio && artK && usedArtworks.has(artK)) return false;
      if (strictWindow && ak && recentArtistWindow.includes(ak)) return false;
      if (strictArtistCap && ak) {
        const isUnofficial = c.track.source === 'soundcloud' && (ext.isReupload || isLikelyReuploaderHandle(c.track.artist));
        const maxPerArtist = isUnofficial ? 1 : (isTrackRadio ? 2 : (safeMode === 'familiar' ? 3 : 2));
        if ((artistCounts.get(ak) || 0) >= maxPerArtist) return false;
      }
      return true;
    };

    const pickFromBucket = (ring, { allowRelaxWindow = false } = {}) => {
      const list = buckets[ring];
      if (!list.length) return null;
      let bestIdx = -1;
      let bestVal = -Infinity;
      const inspectMax = Math.min(list.length, 32);
      for (let i = 0; i < inspectMax; i++) {
        const c = list[i];
        if (!canAcceptCandidate(c, { strictArtistCap: true, strictArtwork: true, strictWindow: true })) continue;
        const energyJumpPenalty = Math.abs((c.energy ?? 0.52) - prevEnergy) * 26;
        const val = c.score - energyJumpPenalty;
        if (val > bestVal) { bestVal = val; bestIdx = i; }
      }
      // Relax artwork first while keeping strict 5-track artist window!
      if (bestIdx === -1) {
        bestIdx = list.findIndex(c => canAcceptCandidate(c, { strictArtistCap: true, strictArtwork: false, strictWindow: true }));
      }
      // Only relax rolling window after ALL rings have been exhausted strictly!
      if (bestIdx === -1 && allowRelaxWindow) {
        bestIdx = list.findIndex(c => canAcceptCandidate(c, { strictArtistCap: true, strictArtwork: false, strictWindow: false }));
      }
      if (bestIdx === -1) return null;

      const [item] = list.splice(bestIdx, 1);
      const ext = extractRealArtistAndTitle(item.track);
      const ak = artistKey(ext.artist);
      const bt = baseTitleKey(ext.title);
      const artK = artworkDedupKey(item.track.artwork);
      usedIds.add(item.track.id);
      if (bt && bt.length >= 3) usedBaseTitles.add(bt);
      if (artK) usedArtworks.add(artK);
      if (ak) {
        artistCounts.set(ak, (artistCounts.get(ak) || 0) + 1);
        recentArtistWindow.push(ak);
        if (recentArtistWindow.length > ARTIST_WINDOW) recentArtistWindow.shift();
      }
      prevEnergy = item.energy ?? prevEnergy;
      return {
        ...item.track,
        reason: item.reason || 'под текущий вайб',
        ...(item.bpm ? { bpm: item.bpm } : {})
      };
    };

    for (let slot = 0; slot < TARGET; slot++) {
      const wantRing = pattern[slot % pattern.length];
      let picked = pickFromBucket(wantRing, { allowRelaxWindow: false });
      if (!picked) {
        for (const fallbackRing of [2, 3, 1]) {
          if (fallbackRing === wantRing) continue;
          picked = pickFromBucket(fallbackRing, { allowRelaxWindow: false });
          if (picked) break;
        }
      }
      if (!picked) {
        for (const fallbackRing of [wantRing, 2, 3, 1]) {
          picked = pickFromBucket(fallbackRing, { allowRelaxWindow: true });
          if (picked) break;
        }
      }
      if (!picked) break;
      chosen.push(picked);
    }

    return {
      mode: safeMode,
      mood: safeMood,
      lang: safeLang,
      tracks: chosen,
      seeds: chosenArtists.map(a => a.name).filter(Boolean).slice(0, 3)
    };
  }

  // Personalized Home Feed ("Главная")
  async function generateHomeRecommendations() {
    const st = readUserState();
    const profile = buildCleanTasteProfile(st);

    if (!profile.artistSeeds.length && !profile.trackSeeds.length) {
      const [chartRes, scRes] = await Promise.all([
        fetchDzJson('https://api.deezer.com/chart/0?limit=20'),
        scFetchJson('https://api-v2.soundcloud.com/search/tracks?q=indie+rock+electronic+alternative&limit=18').catch(() => ({ collection: [] }))
      ]);
      const chartTracks = (chartRes?.tracks?.data || []).map(t => normDzTrack(t)).filter(t => !isJunkTrack(t) && !profile.bl.isTrackBlocked(t));
      const chartArtists = (chartRes?.artists?.data || []).map(normDzArtist).filter(a => !profile.bl.isArtistBlocked(a.name, a.id));
      const scTracks = (scRes?.collection || []).filter(scPlayable).map(normalizeScTrack).filter(t => !isJunkTrack(t) && !profile.bl.isTrackBlocked(t));
      return { personalized: false, artists: chartArtists, trends: chartTracks, scPicks: scTracks };
    }

    const artistsMap = new Map();
    const addArtist = (a, priority = 0) => {
      if (!a || !a.name || !a.avatar) return;
      const ak = artistKey(a.name);
      if (!ak || isLikelyReuploaderHandle(a.name) || profile.recentSkipArtists.has(ak) || profile.bl.isArtistBlocked(a.name, a.id)) return;
      const prev = artistsMap.get(ak);
      if (!prev || priority > prev._prio) artistsMap.set(ak, { ...a, _prio: priority });
    };

    for (const a of profile.likedArtists.slice(0, 4)) addArtist(a, 100);

    const topSeeds = profile.artistSeeds.slice(0, 4);
    const scPicksMap = new Map();
    const tracksMap = new Map();
    const now = Date.now();

    const addHomeTrack = (targetMap, t, score, rawScObj = null) => {
      if (isJunkTrack(t, rawScObj)) return;
      if (profile.bl.isTrackBlocked(t)) return;
      if (profile.skippedTrackIds.has(t.id)) return;
      if (LIVE_SNIPPET_RE.test(t.title)) score -= 28;
      if (profile.prefersCyrillicScene && (hasCyrillic(t.title) || hasCyrillic(t.artist))) score += 10;
      const sig = canonicalTrackSig(t);
      if (!sig) return;
      const hist = profile.playHistory[sig];
      if (hist?.lastAt && (now - hist.lastAt) < DAY_MS * 2) score -= 18;
      const prev = targetMap.get(sig);
      if (!prev || score > prev.score) targetMap.set(sig, { track: t, score });
    };

    const tasks = topSeeds.map((seed, sIdx) => (async () => {
      const dzArtist = seed.dzId ? { rawId: seed.dzId, name: seed.name } : await resolveDzArtist(seed.name);
      if (dzArtist?.rawId) {
        const [relRes, radioRes, topRes] = await Promise.all([
          fetchDzJson(`https://api.deezer.com/artist/${encodeURIComponent(dzArtist.rawId)}/related?limit=16`),
          fetchDzJson(`https://api.deezer.com/artist/${encodeURIComponent(dzArtist.rawId)}/radio?limit=24`),
          fetchDzJson(`https://api.deezer.com/artist/${encodeURIComponent(dzArtist.rawId)}/top?limit=10`)
        ]);

        const relList = (relRes?.data || []).map(normDzArtist);
        relList.forEach((ra, i) => addArtist(ra, 85 - sIdx * 6 - i * 1.5));

        (radioRes?.data || []).forEach((t, i) => addHomeTrack(tracksMap, normDzTrack(t), 92 - sIdx * 4 - i * 0.8));
        (topRes?.data || []).slice(0, 4).forEach((t, i) => addHomeTrack(tracksMap, normDzTrack(t), 80 - i * 2));

        await Promise.allSettled(relList.slice(0, 4).map((ra, rIdx) =>
          fetchDzJson(`https://api.deezer.com/artist/${encodeURIComponent(ra.rawId)}/top?limit=4`)
            .then(td => (td?.data || []).forEach((t, i) => addHomeTrack(tracksMap, normDzTrack(t, ra), 88 - rIdx * 2 - i * 2)))
            .catch(() => {})
        ));
      }

      if (sIdx < 2) {
        const scRes = await scFetchJson(`https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(seed.name)}&limit=14`).catch(() => ({ collection: [] }));
        (scRes?.collection || []).filter(scPlayable).forEach((raw, i) => {
          addHomeTrack(scPicksMap, normalizeScTrack(raw), 84 - i, raw);
        });
      }
    })());

    if (topSeeds[0]) {
      tasks.push((async () => {
        const vid = await findYtmSeedVideoId(topSeeds[0].name, profile.trackSeeds[0]?.realTitle || '');
        if (!vid) return;
        const upList = await fetchYtmUpNext(vid);
        upList.slice(0, 14).forEach((t, i) => addHomeTrack(tracksMap, t, 94 - i * 0.9));
      })());
    }

    await Promise.allSettled(tasks);

    const artists = [...artistsMap.values()]
      .sort((a, b) => b._prio - a._prio)
      .slice(0, 16)
      .map(({ _prio, ...rest }) => rest);

    const spaceTracks = (map, limit) => {
      const sorted = [...map.values()].sort((a, b) => b.score - a.score);
      const out = [];
      const counts = new Map();
      for (const { track } of sorted) {
        const ak = artistKey(extractRealArtistAndTitle(track).artist);
        if ((counts.get(ak) || 0) >= 2) continue;
        counts.set(ak, (counts.get(ak) || 0) + 1);
        out.push(track);
        if (out.length >= limit) break;
      }
      return out;
    };

    return {
      personalized: true,
      artists,
      trends: spaceTracks(tracksMap, 18),
      scPicks: spaceTracks(scPicksMap, 10)
    };
  }

  return {
    recordTasteSignal,
    generateWebFlow,
    generateHomeRecommendations,
    buildCleanTasteProfile,
    buildBlacklistMatcher,
    fetchDzJson,
    resolveDzArtist,
    normDzTrack,
    normDzArtist,
    artistKey,
    extractRealArtistAndTitle,
    isJunkTrack
  };
}

module.exports = { createVibeEngine };
