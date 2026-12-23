// --- Home Feed & Smart Silk Vibe Engine ---
async function loadSmartMixes() {
  if (!homeSmartWrap || !homeSmartMixesRow) return;
  try {
    const res = await fetch('/api/smart-mixes');
    if (!res.ok) return;
    const data = await res.json();
    const mixes = (data.mixes || []).filter(m => m.tracks && m.tracks.length > 0);
    const fresh = Array.isArray(data.freshReleases) ? data.freshReleases : [];
    const becauseShelves = (Array.isArray(data.becauseYouListened) ? data.becauseYouListened : []).filter(s => s?.tracks?.length >= 4);
    const newArtists = Array.isArray(data.newArtists) ? data.newArtists : [];
    homeSmartWrap.classList.toggle('hidden', !mixes.length && !fresh.length && !becauseShelves.length && !newArtists.length);
    const homeSmartMixesHead = document.getElementById('homeSmartMixesHead');
    if (homeSmartMixesHead) homeSmartMixesHead.classList.toggle('hidden', !mixes.length);
    homeSmartMixesRow.classList.toggle('hidden', !mixes.length);

    homeSmartMixesRow.innerHTML = '';
    mixes.forEach(m => {
      const card = document.createElement('div');
      card.className = 'smart-mix-card glass-surface';
      const cov = m.cover ? getCachedImgUrl(m.cover) : '';
      card.innerHTML = `
        <div class="smart-mix-cover">${cov ? `<img src="${cov}" alt="" loading="lazy" />` : '♪'}</div>
        <div class="smart-mix-meta">
          <div class="smart-mix-title"></div>
          <div class="smart-mix-sub"></div>
        </div>
        <div class="card-play-fab" style="position:static;opacity:1;transform:none;width:34px;height:34px;">${PLAY_SVG_14}</div>
      `;
      card.querySelector('.smart-mix-title').textContent = m.title;
      card.querySelector('.smart-mix-sub').textContent = m.subtitle;
      card.addEventListener('click', () => {
        if (!m.tracks.length) return;
        isWaveActive = false;
        queue = [...m.tracks];
        playTrackAt(0);
        showToast(m.title, false, true, 'check');
      });
      homeSmartMixesRow.appendChild(card);
    });

    if (homeFreshWrap && homeFreshRow) {
      homeFreshWrap.classList.toggle('hidden', !fresh.length);
      homeFreshRow.innerHTML = '';
      fresh.forEach(rel => {
        const cov = rel.cover ? getCachedImgUrl(rel.cover) : FALLBACK_IMG;
        const card = document.createElement('div');
        card.className = 'album-card';
        card.innerHTML = `
          <div class="album-art-wrap">
            <img class="art-bloom" src="${cov}" alt="" aria-hidden="true" loading="lazy" />
            <img class="album-art-sharp" src="${cov}" alt="" loading="lazy" />
            <div class="card-play-fab">${PLAY_SVG_14}</div>
          </div>
          <div class="album-title"></div>
          <div class="album-artist"></div>
        `;
        card.querySelector('.album-title').textContent = rel.title;
        card.querySelector('.album-artist').textContent = `${rel.artist}${rel.releaseDate ? ' · ' + rel.releaseDate.slice(5) : ''}`;
        card.addEventListener('click', () => openAlbum(rel.id));
        homeFreshRow.appendChild(card);
      });
    }

    // Wave 2 — "Потому что ты слушал X" (1-2 shelves, auto-hidden when empty)
    if (homeBecauseWrap) {
      homeBecauseWrap.innerHTML = '';
      homeBecauseWrap.classList.toggle('hidden', !becauseShelves.length);
      becauseShelves.forEach((shelf, sIdx) => {
        const rowId = `homeBecauseRow_${sIdx}`;
        const sec = document.createElement('div');
        sec.style.marginTop = '26px';
        sec.innerHTML = `
          <div class="sec-head">
            <h2 class="because-shelf-title"></h2>
            <div class="carousel-nav">
              <button class="car-btn" data-target="${rowId}" data-dir="-1" type="button"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg></button>
              <button class="car-btn" data-target="${rowId}" data-dir="1" type="button"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></button>
            </div>
          </div>
          <div id="${rowId}" class="h-scroll album-carousel"></div>
        `;
        sec.querySelector('.because-shelf-title').textContent = shelf.title || `Потому что ты слушал ${shelf.seedArtist}`;
        const rowEl = sec.querySelector(`#${rowId}`);
        renderAlbumCards(rowEl, shelf.tracks);
        homeBecauseWrap.appendChild(sec);
        if (typeof bindCarouselNavFor === 'function') bindCarouselNavFor(sec);
      });
    }

    // Wave 2 — "Новые для тебя артисты" (graph-close artists not yet liked)
    if (homeNewArtistsWrap && homeNewArtistsRow) {
      homeNewArtistsWrap.classList.toggle('hidden', !newArtists.length);
      if (newArtists.length) renderCircleArtists(homeNewArtistsRow, newArtists);
      else homeNewArtistsRow.innerHTML = '';
    }
  } catch {}
}

async function loadHomeFeed() {
  loadSmartMixes();
  try {
    const res = await fetch('/api/home');
    homeData = await res.json();
    renderCircleArtists(homeArtistsRow, homeData.artists || []);
    renderAlbumCards(homeCardsRow, [...(homeData.trends || []).slice(0, 8), ...(homeData.scPicks || []).slice(0, 6)]);
    renderTracksList(homeTracksList, homeData.trends || []);
  } catch (err) {
    console.error('Home load failed:', err);
  }
}

let isFetchingFlow = false;
let isReweavingTail = false;
const flowPlayedIds = [];
const flowSessionArtists = [];
let silkSeedTrack = null;
let silkSeedPlaylistId = null;
let silkConsecutiveSkips = 0;
const silkSessionLikes = [];
const silkSessionSkips = [];
const silkSessionCompleted = [];
const silkSessionRecentTracks = [];

function recordSessionMoodTrack(track) {
  if (!track || !track.id) return;
  const idx = silkSessionRecentTracks.findIndex(t => t.id === track.id);
  if (idx >= 0) silkSessionRecentTracks.splice(idx, 1);
  silkSessionRecentTracks.unshift({
    id: track.id,
    rawId: track.rawId || '',
    source: track.source || 'spotify',
    title: track.title || '',
    artist: track.artist || '',
    artistId: track.artistId || null,
    artwork: track.artwork || '',
    duration: Number(track.duration || 0)
  });
  if (silkSessionRecentTracks.length > 6) silkSessionRecentTracks.pop();
}

function getSessionMomentumPayload() {
  if (!silkSessionLikes.length && !silkSessionSkips.length && !silkSessionCompleted.length && !silkSessionRecentTracks.length) return null;
  return {
    recentTracks: silkSessionRecentTracks.slice(0, 5),
    likedTracks: silkSessionLikes.slice(0, 5),
    completedTracks: silkSessionCompleted.slice(0, 4),
    skippedIds: silkSessionSkips.slice(0, 12).map(x => x.id),
    skippedArtists: silkSessionSkips.slice(0, 8).map(x => x.artist).filter(Boolean)
  };
}

function syncSilkSeedPill() {
  if (!fwSeedPill || !fwSeedText) return;
  if (silkSeedTrack) {
    fwSeedText.textContent = `по треку «${silkSeedTrack.title}»`;
    fwSeedPill.classList.remove('hidden');
  } else if (silkSeedPlaylistId) {
    const pl = playlists.find(p => p.id === silkSeedPlaylistId);
    if (pl) {
      fwSeedText.textContent = `по плейлисту «${pl.name}»`;
      fwSeedPill.classList.remove('hidden');
    } else {
      silkSeedPlaylistId = null;
      fwSeedPill.classList.add('hidden');
    }
  } else {
    fwSeedPill.classList.add('hidden');
  }
}

function sendTasteSignal(type, track) {
  if (!track || !track.id) return;
  fetch('/api/taste-signal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type, track })
  }).catch(() => {});
}

async function startWave(append = false, opts = {}) {
  if (isFetchingFlow) return;
  const keepCurrentPlaying = Boolean(opts.keepCurrentPlaying && currentTrack);
  isFetchingFlow = true;
  if (!append && !keepCurrentPlaying) showToast('', false, false, 'spin');
  try {
    const excludeIds = [
      ...flowPlayedIds.slice(-60),
      ...((append || keepCurrentPlaying) ? queue.slice(0, Math.max(1, currentIndex + 1)).map(t => t.id) : []),
      ...(append ? queue.map(t => t.id) : [])
    ];
    if (silkSeedTrack?.id) excludeIds.push(silkSeedTrack.id);

    const res = await fetch('/api/web-flow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: settings.flowMode || 'balance',
        mood: settings.flowMood || 'any',
        lang: settings.flowLang || 'any',
        seedTrack: silkSeedTrack,
        seedPlaylistId: silkSeedPlaylistId,
        sessionMomentum: silkSeedTrack ? null : getSessionMomentumPayload(),
        excludeIds,
        sessionArtists: (silkSeedTrack && !append)
          ? (silkSeedTrack.artist ? [silkSeedTrack.artist] : [])
          : flowSessionArtists.slice(-6)
      })
    });
    const data = await res.json();
    if (!data.tracks?.length) throw new Error('Не удалось запустить Silk');
    isWaveActive = true;
    syncSilkSeedPill();

    if (keepCurrentPlaying) {
      const anchor = currentTrack;
      const keepHead = queue.length && currentIndex >= 0 ? queue.slice(0, currentIndex + 1) : [anchor];
      const headIds = new Set(keepHead.map(t => t.id));
      const freshTail = data.tracks.filter(t => !headIds.has(t.id));
      queue = [...keepHead, ...freshTail];
      currentIndex = keepHead.length - 1;
      clearDeck(getStandbyDeck());
      renderQueue();
      syncFlowWebUI();
      scheduleUpcomingPrefetch();
    } else if (append && queue.length) {
      const existing = new Set(queue.map(t => t.id));
      const fresh = data.tracks.filter(t => !existing.has(t.id));
      if (fresh.length) {
        queue.push(...fresh);
        renderQueue();
      }
      syncFlowWebUI();
    } else {
      queue = silkSeedTrack && !data.tracks.some(t => t.id === silkSeedTrack.id)
        ? [silkSeedTrack, ...data.tracks]
        : data.tracks;
      showToast('');
      playTrackAt(0);
    }
  } catch (err) {
    if (!append && !keepCurrentPlaying) showToast(err.message, true);
  } finally {
    isFetchingFlow = false;
    flowWebRefreshBtn?.classList.remove('is-spinning');
  }
}

// Live Session Momentum: silently re-weaves the upcoming queue tail without interrupting audio!
async function reweaveSilkTail(reason = 'momentum') {
  if (!isWaveActive || !currentTrack || isFetchingFlow || isReweavingTail) return;
  isReweavingTail = true;
  try {
    const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
    const nearEnd = dur > 12 && (dur - audio.currentTime) < 8;
    const keepUntil = nearEnd ? Math.min(queue.length - 1, currentIndex + 1) : currentIndex;
    const keepHead = queue.slice(0, Math.max(0, keepUntil + 1));
    const excludeIds = [
      ...flowPlayedIds.slice(-60),
      ...keepHead.map(t => t.id),
      ...silkSessionSkips.slice(0, 16).map(x => x.id)
    ];

    const res = await fetch('/api/web-flow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: settings.flowMode || 'balance',
        mood: settings.flowMood || 'any',
        lang: settings.flowLang || 'any',
        seedTrack: silkSeedTrack,
        seedPlaylistId: silkSeedPlaylistId,
        sessionMomentum: silkSeedTrack ? null : getSessionMomentumPayload(),
        excludeIds,
        sessionArtists: (silkSeedTrack && !append)
          ? (silkSeedTrack.artist ? [silkSeedTrack.artist] : [])
          : flowSessionArtists.slice(-6)
      })
    });
    if (!res.ok || !isWaveActive) return;
    const data = await res.json();
    if (!data.tracks?.length) return;

    const headIds = new Set(keepHead.map(t => t.id));
    const freshTail = data.tracks.filter(t => !headIds.has(t.id));
    if (!freshTail.length) return;

    queue = [...keepHead, ...freshTail];
    if (!nearEnd) clearDeck(getStandbyDeck());
    renderQueue();
    syncFlowWebUI();
    scheduleUpcomingPrefetch();
  } catch {
  } finally {
    isReweavingTail = false;
  }
}

function startSilkFromTrack(track) {
  if (!track || !track.id) return;
  silkSeedTrack = track;
  silkSeedPlaylistId = null;
  silkConsecutiveSkips = 0;
  // Auto-clear conflicting language filter when launching Track Radio on a track of another language
  const hasCyr = /[а-яёА-ЯЁ]/.test(`${track.title || ''} ${track.artist || ''}`);
  if ((hasCyr && settings.flowLang === 'foreign') || (!hasCyr && settings.flowLang === 'ru')) {
    settings.flowLang = 'any';
    saveSettings();
    syncFlowVibeUI();
  }
  syncSilkSeedPill();
  const alreadyPlaying = currentTrack && currentTrack.id === track.id;
  showToast(`Silk по «${track.title}»`, false, true, 'check');
  if (alreadyPlaying) {
    isWaveActive = true;
    queue = [track];
    currentIndex = 0;
    syncFlowWebUI();
    startWave(false, { keepCurrentPlaying: true });
  } else {
    startWave(false);
  }
}

function startSilkFromPlaylist(pl) {
  if (!pl || !pl.tracks?.length) return;
  silkSeedPlaylistId = pl.id;
  silkSeedTrack = null;
  silkConsecutiveSkips = 0;
  syncSilkSeedPill();
  showToast(`Silk по «${pl.name}»`, false, true, 'check');
  startWave(false);
}

// --- Interactive Silk Flow Constellation ---
const flowWeb = (window.FlowWebView && flowWebOverlay && flowWebStage && flowWebCanvas && flowWebNodes)
  ? new window.FlowWebView({
      overlay: flowWebOverlay,
      stage: flowWebStage,
      canvas: flowWebCanvas,
      nodesLayer: flowWebNodes,
      hoverPill: flowWebHoverPill,
      hoverTag: flowWebHoverTag,
      hoverTitle: flowWebHoverTitle,
      hoverArtist: flowWebHoverArtist,
      hoverReason: flowWebHoverReason,
      getAudio: () => audio,
      getArtwork: getTrackArtwork,
      getAccentHex: () => coverAccentHex,
      onSelectIndex: (qIdx) => playTrackAt(qIdx),
      onDismissIndex: (qIdx, track) => {
        if (qIdx <= currentIndex || qIdx >= queue.length) return;
        const [removed] = queue.splice(qIdx, 1);
        if (removed) {
          sendTasteSignal('skip', removed);
          silkSessionSkips.unshift({ id: removed.id, artist: removed.artist });
          if (silkSessionSkips.length > 20) silkSessionSkips.pop();
        }
        const standby = getStandbyDeck();
        if (removed && standby.trackId === removed.id) clearDeck(standby);
        renderQueue();
        if (flowWeb) flowWeb.update(queue, currentIndex);
        scheduleUpcomingPrefetch();
        if (isWaveActive && queue.length - currentIndex <= 16) startWave(true);
      },
      onTogglePlay: () => playBtn.click(),
      onHoverTrack: (track) => prefetchTrack(track),
      onContextTrack: (e, track, onDismiss) => openTrackContextMenu(e, track, { onDismiss }),
      onContextArtist: (e, track) => openArtistContextMenu(e, { name: track.artist, artistId: track.artistId, source: track.source, track })
    })
  : null;

function syncFlowWebUI() {
  const showBtn = Boolean(isWaveActive && currentTrack);
  if (dockFlowWebBtn) {
    dockFlowWebBtn.classList.toggle('is-visible', showBtn);
    dockFlowWebBtn.setAttribute('aria-hidden', showBtn ? 'false' : 'true');
  }
  if (!showBtn && isFlowWebOpen) {
    closeFlowWeb();
    return;
  }
  if (dockFlowWebBtn) dockFlowWebBtn.classList.toggle('active', isFlowWebOpen);
  if (flowWeb && isFlowWebOpen) flowWeb.update(queue, currentIndex);
}

function openFlowWeb() {
  if (!isWaveActive || !currentTrack || !flowWeb) return;
  if (isNowPlayingOpen) closeNowPlaying();
  isFlowWebOpen = true;
  appShell.classList.add('fw-open');
  flowWeb.update(queue, currentIndex);
  flowWeb.open();
  if (dockFlowWebBtn) dockFlowWebBtn.classList.add('active');
  syncBackgroundVisibility();
}

function closeFlowWeb() {
  if (!isFlowWebOpen) return;
  isFlowWebOpen = false;
  appShell.classList.remove('fw-open');
  if (flowWeb) flowWeb.close();
  if (dockFlowWebBtn) dockFlowWebBtn.classList.remove('active');
  syncBackgroundVisibility();
}

dockFlowWebBtn?.addEventListener('click', () => {
  if (isFlowWebOpen) closeFlowWeb();
  else openFlowWeb();
});
flowWebCloseBtn?.addEventListener('click', closeFlowWeb);
flowWebRefreshBtn?.addEventListener('click', () => {
  if (isFetchingFlow) return;
  flowWebRefreshBtn.classList.add('is-spinning');
  startWave(false);
});
if (flowWebModeSeg) {
  flowWebModeSeg.querySelectorAll('.flow-mode-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const nextMode = btn.dataset.mode;
      if (settings.flowMode === nextMode) return;
      settings.flowMode = nextMode;
      saveSettings();
      applySettingsUI();
      if (isWaveActive) {
        flowWebRefreshBtn?.classList.add('is-spinning');
        startWave(false, { keepCurrentPlaying: true });
      }
    });
  });
}

if (flowMoodSeg) {
  flowMoodSeg.querySelectorAll('.fw-chip').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const nextMood = btn.dataset.mood || 'any';
      if (settings.flowMood === nextMood) return;
      settings.flowMood = nextMood;
      saveSettings();
      applySettingsUI();
      if (isWaveActive) {
        flowWebRefreshBtn?.classList.add('is-spinning');
        startWave(false, { keepCurrentPlaying: true });
      }
    });
  });
}

if (flowLangSeg) {
  flowLangSeg.querySelectorAll('.fw-chip').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const nextLang = btn.dataset.lang || 'any';
      if (settings.flowLang === nextLang) return;
      settings.flowLang = nextLang;
      saveSettings();
      applySettingsUI();
      if (isWaveActive) {
        flowWebRefreshBtn?.classList.add('is-spinning');
        startWave(false, { keepCurrentPlaying: true });
      }
    });
  });
}

fwSeedClearBtn?.addEventListener('click', () => {
  silkSeedTrack = null;
  silkSeedPlaylistId = null;
  syncSilkSeedPill();
  if (isWaveActive) {
    flowWebRefreshBtn?.classList.add('is-spinning');
    startWave(false, { keepCurrentPlaying: true });
  }
});

npSilkBtn?.addEventListener('click', () => {
  if (currentTrack) startSilkFromTrack(currentTrack);
});

plSilkBtn?.addEventListener('click', () => {
  const pl = playlists.find(p => p.id === activePlaylistId);
  if (pl && pl.tracks?.length) startSilkFromPlaylist(pl);
});

if (flowModeSeg) {
  flowModeSeg.querySelectorAll('.flow-mode-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const nextMode = btn.dataset.mode;
      if (settings.flowMode === nextMode) return;
      settings.flowMode = nextMode;
      saveSettings();
      applySettingsUI();
      if (isWaveActive) startWave(false);
    });
  });
}

wavePlayBtn.addEventListener('click', () => {
  if (isWaveActive && currentTrack && !silkSeedTrack && !silkSeedPlaylistId) {
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  } else {
    silkSeedTrack = null;
    silkSeedPlaylistId = null;
    silkConsecutiveSkips = 0;
    syncSilkSeedPill();
    startWave(false);
  }
});

function formatCompactCount(n) {
  if (!n) return '';
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(0)}K`;
  return String(n);
}

// --- Renderers ---
function renderCircleArtists(container, artists) {
  container.innerHTML = '';
  artists.forEach((a, idx) => {
    const img = a.avatar ? getCachedImgUrl(a.avatar) : FALLBACK_IMG;
    const prio = idx < 6 ? 'fetchpriority="high"' : 'loading="lazy"';
    const card = document.createElement('div');
    card.className = 'circle-card';
    card.innerHTML = `
      <div class="circle-img-wrap">
        <img class="art-bloom round" src="${img}" alt="" aria-hidden="true" decoding="async" loading="lazy" />
        <img class="circle-img-sharp" src="${img}" alt="" decoding="async" ${prio} />
      </div>
      <div class="circle-name"></div>
      <div class="circle-sub"></div>
    `;
    card.querySelector('.circle-name').textContent = a.name;
    card.querySelector('.circle-sub').textContent = a.followers ? `${formatCompactCount(a.followers)} слушателей` : '';
    card.addEventListener('click', () => openArtist(a.id));
    card.addEventListener('contextmenu', (e) => openArtistContextMenu(e, {
      id: a.id,
      artistId: a.id,
      name: a.name,
      avatar: a.avatar || '',
      followers: a.followers || 0,
      source: a.source || 'spotify'
    }));
    container.appendChild(card);
  });
}

let hoverPrefetchTimer = null;
function bindHoverPrefetch(el, track) {
  if (!el || !track || !track.id) return;
  el.addEventListener('pointerenter', () => {
    if (currentTrack?.id === track.id) return;
    if (hoverPrefetchTimer) clearTimeout(hoverPrefetchTimer);
    hoverPrefetchTimer = setTimeout(() => {
      prefetchTrack(track);
    }, 160);
  });
  el.addEventListener('pointerleave', () => {
    if (hoverPrefetchTimer) { clearTimeout(hoverPrefetchTimer); hoverPrefetchTimer = null; }
  });
}

function renderAlbumCards(container, tracks) {
  container.innerHTML = '';
  tracks.forEach((track, idx) => {
    const img = getTrackArtwork(track);
    const prio = idx < 6 ? 'fetchpriority="high"' : 'loading="lazy"';
    const card = document.createElement('div');
    card.className = 'album-card';
    card.innerHTML = `
      <div class="album-art-wrap">
        <img class="art-bloom" src="${img}" alt="" aria-hidden="true" decoding="async" loading="lazy" />
        <img class="album-art-sharp" src="${img}" alt="" decoding="async" ${prio} />
        <div class="card-play-fab">${PLAY_SVG_14}</div>
      </div>
      <div class="album-title"></div>
      <div class="album-artist"></div>
    `;
    const albTitle = card.querySelector('.album-title');
    albTitle.textContent = track.title;
    bindTrackHoverCard(albTitle, track, { list: tracks, index: idx });
    const albArt = card.querySelector('.album-artist');
    albArt.textContent = track.artist;
    bindHoverPrefetch(card, track);
    card.addEventListener('contextmenu', (e) => {
      if (e.target.closest('.album-artist')) {
        openArtistContextMenu(e, { name: track.artist, artistId: track.artistId, source: track.source, track });
      } else {
        openTrackContextMenu(e, track);
      }
    });
    card.addEventListener('click', () => { isWaveActive = false; queue = tracks; playTrackAt(idx); });
    container.appendChild(card);
  });
}

// --- Fast Delegated Track List Renderer (DocumentFragment + Event Delegation: instant on 400+ track playlists!) ---
const trackListMetaMap = new WeakMap();

function ensureTrackListDelegation(container) {
  if (container.__webDelegated) return;
  container.__webDelegated = true;

  container.addEventListener('click', (e) => {
    const row = e.target.closest('.track-row');
    if (!row || !container.contains(row)) return;
    const meta = trackListMetaMap.get(container);
    if (!meta) return;
    const idx = Number(row.dataset.idx);
    const track = meta.tracks[idx];
    if (!track) return;

    const artistBtn = e.target.closest('.track-artist-btn');
    if (artistBtn) {
      e.stopPropagation();
      hideArtistHoverCard(true);
      if (track.artistId) openArtist(track.artistId);
      else { switchView('search'); searchInput.value = track.artist; performSearch(track.artist); }
      return;
    }
    const rmBtn = e.target.closest('.row-rm-pl');
    if (rmBtn && meta.playlistId) {
      e.stopPropagation();
      removeTrackFromPlaylist(meta.playlistId, idx);
      return;
    }
    const addBtn = e.target.closest('.row-add-pl');
    if (addBtn) {
      e.stopPropagation();
      openAddToPlaylistMenu(track, addBtn);
      return;
    }
    const likeBtn = e.target.closest('.row-like');
    if (likeBtn) {
      e.stopPropagation();
      toggleLike(track, likeBtn);
      return;
    }
    const silkBtn = e.target.closest('.row-silk');
    if (silkBtn) {
      e.stopPropagation();
      startSilkFromTrack(track);
      return;
    }
    const banBtn = e.target.closest('.row-ban');
    if (banBtn) {
      e.stopPropagation();
      toggleTrackBlacklist(track);
      return;
    }
    if (container === searchTracksList || container === searchTopTracks) {
      sendTasteSignal('search_pick', track);
      recordSessionMoodTrack(track);
    }
    isWaveActive = false;
    queue = meta.tracks;
    playTrackAt(idx);
  });

  container.addEventListener('contextmenu', (e) => {
    const row = e.target.closest('.track-row');
    if (!row || !container.contains(row)) return;
    const meta = trackListMetaMap.get(container);
    const track = meta?.tracks?.[Number(row.dataset.idx)];
    if (!track) return;
    if (e.target.closest('.track-artist-btn')) {
      openArtistContextMenu(e, { name: track.artist, artistId: track.artistId, source: track.source, track });
    } else {
      openTrackContextMenu(e, track);
    }
  });

  container.addEventListener('pointerover', (e) => {
    const meta = trackListMetaMap.get(container);
    if (!meta) return;
    const artistBtn = e.target.closest('.track-artist-btn');
    if (artistBtn && container.contains(artistBtn)) {
      const row = artistBtn.closest('.track-row');
      const track = row ? meta.tracks[Number(row.dataset.idx)] : null;
      if (track) {
        clearTimeout(trackHoverShowTimer);
        clearTimeout(artistHoverHideTimer);
        clearTimeout(artistHoverShowTimer);
        artistHoverShowTimer = setTimeout(() => {
          if (!isBlockingOverlayOpen()) showArtistHoverCard(artistBtn, { name: track.artist, artistId: track.artistId, source: track.source, track });
        }, 360);
      }
      return;
    }
    const titleEl = e.target.closest('.track-title');
    if (titleEl && container.contains(titleEl)) {
      const row = titleEl.closest('.track-row');
      const idx = row ? Number(row.dataset.idx) : -1;
      const track = idx >= 0 ? meta.tracks[idx] : null;
      if (track && !isBlockingOverlayOpen()) {
        clearTimeout(artistHoverShowTimer);
        clearTimeout(trackHoverHideTimer);
        clearTimeout(trackHoverShowTimer);
        trackHoverShowTimer = setTimeout(() => {
          if (!isBlockingOverlayOpen()) showTrackHoverCard(titleEl, track, { list: meta.tracks, index: idx });
        }, 360);
      }
    }
    const row = e.target.closest('.track-row');
    if (row && container.contains(row) && !row.contains(e.relatedTarget)) {
      const track = meta.tracks[Number(row.dataset.idx)];
      if (track && currentTrack?.id !== track.id) {
        if (hoverPrefetchTimer) clearTimeout(hoverPrefetchTimer);
        hoverPrefetchTimer = setTimeout(() => prefetchTrack(track), 160);
      }
    }
  });

  container.addEventListener('pointerout', (e) => {
    const artistBtn = e.target.closest('.track-artist-btn');
    if (artistBtn && !artistBtn.contains(e.relatedTarget)) {
      clearTimeout(artistHoverShowTimer);
      hideArtistHoverCard(false);
    }
    const titleEl = e.target.closest('.track-title');
    if (titleEl && !titleEl.contains(e.relatedTarget)) {
      clearTimeout(trackHoverShowTimer);
      hideTrackHoverCard(false);
    }
    const row = e.target.closest('.track-row');
    if (row && !row.contains(e.relatedTarget)) {
      if (hoverPrefetchTimer) { clearTimeout(hoverPrefetchTimer); hoverPrefetchTimer = null; }
    }
  });
}

function renderTracksList(container, tracks, opts = {}) {
  ensureTrackListDelegation(container);
  trackListMetaMap.set(container, { tracks, playlistId: opts.playlistId || null });
  container.innerHTML = '';
  const playlistId = opts.playlistId || null;
  const frag = document.createDocumentFragment();
  const activeId = currentTrack?.id || null;
  const isPlayingNow = !audio.paused;

  for (let idx = 0; idx < tracks.length; idx++) {
    const track = tracks[idx];
    const img = getTrackArtwork(track);
    const row = document.createElement('div');
    const isAct = activeId && activeId === track.id;
    row.className = 'track-row' + (isAct ? ' active' : '') + (isAct && isPlayingNow ? ' is-playing' : '');
    row.dataset.id = track.id;
    row.dataset.idx = String(idx);

    const plActionHtml = playlistId
      ? `<button class="row-rm-pl" type="button">${REMOVE_SVG_13}</button>`
      : `<button class="row-add-pl" type="button">${PLUS_SVG_14}</button>`;

    row.innerHTML = `
      <div class="track-num-cell">
        <span class="track-num-text">${idx + 1}</span>
        <span class="track-num-play">${PLAY_SVG_14}</span>
        <span class="eq-bars"><span></span><span></span><span></span></span>
      </div>
      <div class="track-cover-wrap">
        <img class="track-cover" src="${img}" alt="" decoding="async" ${idx < 8 ? 'fetchpriority="high"' : 'loading="lazy"'} />
      </div>
      <div class="track-info">
        <div class="track-title"></div>
        <button class="track-artist-btn" type="button"></button>
      </div>
      <button class="row-silk" type="button">${SILK_SVG_14}</button>
      <button class="row-ban ${isTrackBlacklisted(track) ? 'is-banned' : ''}" data-id="${track.id}" data-artist="${(track.artist || '').replace(/"/g, '&quot;')}" data-artist-id="${track.artistId || ''}" type="button">${BAN_SVG_14}</button>
      ${plActionHtml}
      <button class="like-btn row-like ${isLiked(track.id) ? 'liked' : ''}" data-id="${track.id}" type="button">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 20.5s-7.5-4.7-7.5-10.2A4.3 4.3 0 0112 7.2a4.3 4.3 0 017.5 3.1c0 5.5-7.5 10.2-7.5 10.2z"/>
        </svg>
      </button>
      <span class="track-source-cell">${sourceIconHtml(track.source)}</span>
      <span class="track-dur">${formatTime(track.duration)}</span>
    `;

    row.querySelector('.track-title').textContent = track.title;
    row.querySelector('.track-artist-btn').textContent = track.artist;
    frag.appendChild(row);
  }
  container.appendChild(frag);
}

