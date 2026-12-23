// --- App State ---
let currentView = 'home';
let previousView = 'home';
let currentColTab = 'tracks';
let currentSource = 'soundcloud';
let isWaveActive = false;
let isNowPlayingOpen = false;
let isFlowWebOpen = false;
let isZenMode = false;
let isRailPlaylistsOpen = false;
let currentArtistObj = null;
let activePlaylistId = null;

let hls = null;
let queue = [];
let currentIndex = -1;
let currentTrack = null;
let isShuffle = false;
let isRepeat = false;
let isSeeking = false;
let isLoadingTrack = false;
let homeData = null;

// --- Helpers: Floating Zero-Shift Icon-Enhanced HUD Toast ---
const TOAST_ICONS = {
  check: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
  trash: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 7h15"/><path d="M9.5 7V5a1.5 1.5 0 011.5-1.5h2A1.5 1.5 0 0114.5 5v2"/><path d="M6.8 7l.8 11.4a2 2 0 002 1.85h4.8a2 2 0 002-1.85L17.2 7"/></svg>',
  reset: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 10.5A7.5 7.5 0 116.7 17.3"/><path d="M4.5 5.5v5h5"/></svg>',
  image: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.4"/><path d="M4.5 17l4.8-4.8a1.4 1.4 0 012 0l3.2 3.2 1.8-1.8a1.4 1.4 0 012 0l2.2 2.2"/></svg>',
  ban: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><line x1="6.2" y1="6.2" x2="17.8" y2="17.8"/></svg>',
  spin: '<span class="toast-spin"></span>'
};

let toastTimer = null;
function showToast(msg, isError = false, autoHide = true, icon = '') {
  clearTimeout(toastTimer);
  if (!msg && !icon) {
    toast.classList.remove('show');
    return;
  }
  const icoHtml = icon && TOAST_ICONS[icon] ? TOAST_ICONS[icon] : '';
  toastIco.innerHTML = icoHtml;
  toastIco.classList.toggle('hidden', !icoHtml);
  toastText.textContent = msg || '';
  toastText.classList.toggle('hidden', !msg);
  toast.classList.toggle('icon-only', Boolean(icoHtml && !msg));
  toast.classList.toggle('error', isError);
  toast.classList.add('show');
  if (autoHide) toastTimer = setTimeout(() => toast.classList.remove('show'), 2100);
}

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function formatDurationSummary(tracks) {
  const totalSec = tracks.reduce((sum, t) => sum + (Number(t.duration) || 0), 0);
  if (totalSec < 60) return '';
  const mins = Math.round(totalSec / 60);
  if (mins < 60) return `${mins} мин`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} ч ${m} мин` : `${h} ч`;
}

// --- Silky 60/120fps Direct-Pointer RAF-Damped Sliders (zero step jitter, zero CSS transition stutter) ---
const fluidSliderState = new WeakMap();

function ensureFluidState(wrap, input) {
  let st = fluidSliderState.get(input);
  if (!st) {
    const min = Number(input.min || 0);
    const max = Number(input.max || 100);
    const val = Number(input.value || 0);
    const initPct = max > min ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
    st = {
      wrap,
      fill: wrap.querySelector('.fluid-fill'),
      thumb: wrap.querySelector('.fluid-thumb'),
      targetPct: initPct,
      visualPct: initPct,
      rafId: null,
      lastTs: 0
    };
    fluidSliderState.set(input, st);
    if (st.fill) st.fill.style.width = `${initPct.toFixed(3)}%`;
    if (st.thumb) st.thumb.style.left = `${initPct.toFixed(3)}%`;
  }
  return st;
}

function animateFluidSlider(st, immediate = false) {
  if (immediate) {
    st.visualPct = st.targetPct;
    if (st.fill) st.fill.style.width = `${st.visualPct.toFixed(3)}%`;
    if (st.thumb) st.thumb.style.left = `${st.visualPct.toFixed(3)}%`;
    return;
  }
  if (st.rafId) return;
  st.lastTs = performance.now();
  const step = (now) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - st.lastTs) / 1000));
    st.lastTs = now;
    const alpha = 1 - Math.exp(-32 * dt);
    st.visualPct += (st.targetPct - st.visualPct) * alpha;
    if (Math.abs(st.targetPct - st.visualPct) < 0.03) {
      st.visualPct = st.targetPct;
      if (st.fill) st.fill.style.width = `${st.visualPct.toFixed(3)}%`;
      if (st.thumb) st.thumb.style.left = `${st.visualPct.toFixed(3)}%`;
      st.rafId = null;
      return;
    }
    if (st.fill) st.fill.style.width = `${st.visualPct.toFixed(3)}%`;
    if (st.thumb) st.thumb.style.left = `${st.visualPct.toFixed(3)}%`;
    st.rafId = requestAnimationFrame(step);
  };
  st.rafId = requestAnimationFrame(step);
}

function updateRangeFill(input, immediate = false) {
  if (!input) return;
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  const val = Number(input.value || 0);
  const pct = max > min ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
  const wrap = input.closest('.fluid-slider');
  if (wrap) {
    const st = ensureFluidState(wrap, input);
    st.targetPct = pct;
    animateFluidSlider(st, immediate);
  } else {
    input.style.background = `linear-gradient(to right, #ffffff ${pct}%, rgba(255,255,255,0.18) ${pct}%)`;
  }
}

document.querySelectorAll('.fluid-slider').forEach(slider => {
  const inp = slider.querySelector('.fluid-input');
  if (!inp) return;
  const st = ensureFluidState(slider, inp);
  let activePid = null;

  const applyFromClientX = (clientX) => {
    const rect = slider.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const min = Number(inp.min || 0);
    const max = Number(inp.max || 100);
    const val = min + ratio * (max - min);
    st.targetPct = ratio * 100;
    animateFluidSlider(st, false);
    inp.value = String(val);
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  };

  slider.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    activePid = e.pointerId;
    slider.setPointerCapture(e.pointerId);
    slider.classList.add('is-dragging');
    applyFromClientX(e.clientX);
  });

  slider.addEventListener('pointermove', (e) => {
    if (activePid !== e.pointerId) return;
    applyFromClientX(e.clientX);
  });

  const finish = (e) => {
    if (activePid === null || (e && e.pointerId !== undefined && e.pointerId !== activePid)) return;
    activePid = null;
    slider.classList.remove('is-dragging');
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  };
  slider.addEventListener('pointerup', finish);
  slider.addEventListener('pointercancel', finish);
});

// Smooth 60/120fps progress bar loop + fluid RAF-damped seeking (zero snaps, zero stutter)
let progressRaf = null;
let seekVisualRatio = 0;
let seekTargetRatio = 0;
let seekSmoothRaf = null;
let seekSmoothLastTs = 0;
let seekLockUntil = 0;

function renderSeekFill(ratio) {
  const r = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  seekVisualRatio = r;
  seekFill.style.width = `${(r * 100).toFixed(3)}%`;
}

function setProgressVisual(ratio) {
  const r = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  seekTargetRatio = r;
  if (seekSmoothRaf) { cancelAnimationFrame(seekSmoothRaf); seekSmoothRaf = null; }
  renderSeekFill(r);
}

function animateSeekToTarget() {
  if (seekSmoothRaf) return;
  seekSmoothLastTs = performance.now();
  const tick = (now) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - seekSmoothLastTs) / 1000));
    seekSmoothLastTs = now;
    const alpha = 1 - Math.exp(-34 * dt);
    const next = seekVisualRatio + (seekTargetRatio - seekVisualRatio) * alpha;
    if (Math.abs(seekTargetRatio - next) < 0.0004) {
      renderSeekFill(seekTargetRatio);
      if (isSeeking) seekTooltip.style.left = `${(seekVisualRatio * 100).toFixed(3)}%`;
      seekSmoothRaf = null;
      return;
    }
    renderSeekFill(next);
    if (isSeeking) seekTooltip.style.left = `${(seekVisualRatio * 100).toFixed(3)}%`;
    seekSmoothRaf = requestAnimationFrame(tick);
  };
  seekSmoothRaf = requestAnimationFrame(tick);
}

function startProgressLoop() {
  if (progressRaf) return;
  const tick = () => {
    if (audio.paused || audio.ended || document.hidden || !currentTrack) {
      progressRaf = null;
      return;
    }
    if (!isSeeking && performance.now() > seekLockUntil) {
      const dur = audio.duration || currentTrack?.duration || 0;
      if (dur > 0) renderSeekFill(audio.currentTime / dur);
    }
    progressRaf = requestAnimationFrame(tick);
  };
  progressRaf = requestAnimationFrame(tick);
}

function syncPlayStateUI() {
  const playing = !audio.paused && Boolean(currentTrack) && !isLoadingTrack;
  appShell.classList.toggle('is-playing', playing);
  playSpinner.classList.toggle('hidden', !isLoadingTrack);
  playIco.classList.toggle('hidden', isLoadingTrack || playing);
  pauseIco.classList.toggle('hidden', isLoadingTrack || !playing);
  wavePlayIcon.innerHTML = (playing && isWaveActive) ? PAUSE_SVG_26 : PLAY_SVG_26;
  npArtWrap.classList.toggle('playing', playing);

  if (playing) startProgressLoop();

  document.querySelectorAll('.track-row').forEach(el => {
    const isAct = currentTrack && el.dataset.id === currentTrack.id;
    el.classList.toggle('active', Boolean(isAct));
    el.classList.toggle('is-playing', Boolean(isAct && playing));
  });
}

// --- O(1) Lookup Sets for Likes & Blacklist (eliminates O(N*M) scans on 400+ track playlists) ---
let likedTrackIdSet = new Set();
let likedArtistIdSet = new Set();
let bannedTrackIdSet = new Set();
let bannedArtistIdSet = new Set();
let bannedArtistKeySet = new Set();

function normBlKey(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitBlArtistKeys(rawName) {
  return String(rawName || '')
    .split(/[,&×x\/]|\bfeat\.?\b|\bft\.?\b/i)
    .map(normBlKey)
    .filter(k => k.length >= 2);
}

function rebuildLookupSets() {
  likedTrackIdSet = new Set(likedTracks.map(t => t?.id).filter(Boolean));
  likedArtistIdSet = new Set(likedArtists.map(a => a?.id).filter(Boolean));
  bannedTrackIdSet = new Set((blacklist.tracks || []).map(t => t?.id).filter(Boolean));
  bannedArtistIdSet = new Set();
  bannedArtistKeySet = new Set();
  for (const a of (blacklist.artists || [])) {
    if (!a) continue;
    if (a.id) bannedArtistIdSet.add(a.id);
    if (a.key) bannedArtistKeySet.add(a.key);
    if (a.name) {
      const nk = normBlKey(a.name);
      if (nk) bannedArtistKeySet.add(nk);
      for (const k of splitBlArtistKeys(a.name)) bannedArtistKeySet.add(k);
    }
  }
}
rebuildLookupSets();

// --- Track & Artist Likes ---
function isLiked(trackId) { return likedTrackIdSet.has(trackId); }
function isArtistLiked(artistId) { return likedArtistIdSet.has(artistId); }

function triggerHeartPop(btn) {
  if (!btn) return;
  btn.classList.remove('pop');
  void btn.offsetWidth;
  btn.classList.add('pop');
}

function toggleLike(track, sourceBtn = null) {
  if (!track) return;
  const idx = likedTracks.findIndex(t => t.id === track.id);
  const adding = idx < 0;
  if (!adding) {
    likedTracks.splice(idx, 1);
  } else {
    likedTracks.unshift(track);
    triggerHeartPop(sourceBtn);
    if (isWaveActive) {
      silkSessionLikes.unshift(track);
      if (silkSessionLikes.length > 8) silkSessionLikes.pop();
      reweaveSilkTail('like');
    }
  }
  rebuildLookupSets();
  persistAllState(true);
  // Targeted O(1) DOM update for this track ID instead of scanning every row!
  const nowLiked = adding;
  if (currentTrack?.id === track.id) {
    playerLikeBtn.classList.toggle('liked', nowLiked);
    npLikeBtn.classList.toggle('liked', nowLiked);
  }
  document.querySelectorAll('.row-like').forEach(btn => {
    if (btn.dataset.id === track.id) btn.classList.toggle('liked', nowLiked);
  });
  if (currentView === 'collection' && currentColTab === 'tracks') {
    const removingRow = (!nowLiked && likedTracksList)
      ? likedTracksList.querySelector(`.track-row[data-id="${CSS.escape(track.id)}"]`)
      : null;
    if (removingRow) {
      removingRow.style.maxHeight = `${removingRow.offsetHeight || 58}px`;
      void removingRow.offsetHeight;
      removingRow.classList.add('is-removing');
      setTimeout(() => {
        if (currentView === 'collection' && currentColTab === 'tracks') renderCollection({ animate: false });
      }, 260);
    } else {
      renderCollection({ animate: false });
    }
  }
}

function toggleLikeArtist(artist, sourceBtn = null) {
  if (!artist?.id) return;
  const idx = likedArtists.findIndex(a => a.id === artist.id);
  const adding = idx < 0;
  if (!adding) {
    likedArtists.splice(idx, 1);
  } else {
    likedArtists.unshift({
      id: artist.id,
      name: artist.name,
      avatar: artist.avatar || '',
      followers: artist.followers || 0,
      source: artist.source || 'soundcloud'
    });
    triggerHeartPop(sourceBtn);
  }
  rebuildLookupSets();
  persistAllState(true);
  if (currentArtistObj?.id === artist.id) artistLikeBtn.classList.toggle('liked', adding);
  if (currentView === 'collection' && currentColTab === 'artists') renderCollection();
}

function syncLikeIcons() {
  rebuildLookupSets();
  const liked = currentTrack ? isLiked(currentTrack.id) : false;
  playerLikeBtn.classList.toggle('liked', liked);
  npLikeBtn.classList.toggle('liked', liked);
  if (currentArtistObj) artistLikeBtn.classList.toggle('liked', isArtistLiked(currentArtistObj.id));
  document.querySelectorAll('.row-like').forEach(btn => btn.classList.toggle('liked', likedTrackIdSet.has(btn.dataset.id)));
  syncBanIcons();
}

artistLikeBtn.addEventListener('click', () => {
  if (currentArtistObj) toggleLikeArtist(currentArtistObj, artistLikeBtn);
});

// --- Blacklist Engine (Artists & Tracks — excluded from Silk, Home & active queue) ---
function isArtistBlacklisted(artistObjOrName, artistId = null) {
  if (!bannedArtistIdSet.size && !bannedArtistKeySet.size) return false;
  const id = typeof artistObjOrName === 'object' ? artistObjOrName?.id : artistId;
  if (id && bannedArtistIdSet.has(id)) return true;
  const name = typeof artistObjOrName === 'object' ? artistObjOrName?.name : artistObjOrName;
  if (!name) return false;
  const keys = splitBlArtistKeys(name);
  for (let i = 0; i < keys.length; i++) {
    if (bannedArtistKeySet.has(keys[i])) return true;
  }
  return false;
}

function isTrackBlacklisted(track) {
  if (!track) return false;
  if (bannedTrackIdSet.has(track.id)) return true;
  return isArtistBlacklisted(track.artist, track.artistId);
}

function syncBanIcons() {
  rebuildLookupSets();
  const curBanned = Boolean(currentTrack && isTrackBlacklisted(currentTrack));
  if (npBanBtn) npBanBtn.classList.toggle('is-banned', curBanned);
  if (playerBanBtn) playerBanBtn.classList.toggle('is-banned', curBanned);
  if (artistBanBtn && currentArtistObj) {
    artistBanBtn.classList.toggle('is-banned', isArtistBlacklisted(currentArtistObj));
  }
  document.querySelectorAll('.row-ban').forEach(btn => {
    const tid = btn.dataset.id;
    const tart = btn.dataset.artist || '';
    const tartId = btn.dataset.artistId || '';
    const banned = bannedTrackIdSet.has(tid) || isArtistBlacklisted(tart, tartId);
    btn.classList.toggle('is-banned', banned);
  });
}

function purgeBlacklistedFromQueue() {
  if (!queue.length) return;
  const currentWasBanned = currentTrack && isTrackBlacklisted(currentTrack);
  const nextQueue = [];
  let newCurIdx = -1;
  queue.forEach((t, idx) => {
    if (isTrackBlacklisted(t)) return;
    if (idx === currentIndex) newCurIdx = nextQueue.length;
    nextQueue.push(t);
  });

  const changed = nextQueue.length !== queue.length;
  if (!changed) return;

  const standby = getStandbyDeck();
  if (standby.trackId && !nextQueue.some(t => t.id === standby.trackId)) clearDeck(standby);

  queue = nextQueue;
  if (currentWasBanned) {
    if (queue.length) {
      const targetIdx = Math.min(Math.max(0, currentIndex), queue.length - 1);
      playTrackAt(targetIdx);
    } else {
      currentIndex = -1;
      audio.pause();
      if (isWaveActive) startWave(false);
    }
  } else {
    currentIndex = newCurIdx;
    renderQueue();
    syncFlowWebUI();
    scheduleUpcomingPrefetch();
  }
  if (isWaveActive && queue.length - Math.max(0, currentIndex) <= 15) startWave(true);
}

function toggleTrackBlacklist(track) {
  if (!track || !track.id) return;
  const idx = blacklist.tracks.findIndex(t => t.id === track.id);
  if (idx >= 0) {
    blacklist.tracks.splice(idx, 1);
    showToast(`«${track.title}» возвращён`, false, true, 'check');
  } else {
    blacklist.tracks.unshift({
      id: track.id,
      title: track.title || '',
      artist: track.artist || '',
      artistId: track.artistId || null,
      artwork: track.artwork || '',
      source: track.source || 'spotify',
      at: Date.now()
    });
    // Also remove from likedTracks so taste signals don't conflict
    const lkIdx = likedTracks.findIndex(t => t.id === track.id);
    if (lkIdx >= 0) likedTracks.splice(lkIdx, 1);
    sendTasteSignal('skip', track);
    showToast(`«${track.title}» в чёрном списке`, false, true, 'ban');
  }
  persistAllState(true);
  syncLikeIcons();
  renderBlacklistSettings();
  purgeBlacklistedFromQueue();
  setTimeout(() => loadHomeFeed(), 180);
}

function toggleArtistBlacklist(artist) {
  if (!artist || !artist.name) return;
  const key = normBlKey(artist.name);
  const idx = blacklist.artists.findIndex(a => (artist.id && a.id === artist.id) || (a.key && a.key === key));
  if (idx >= 0) {
    blacklist.artists.splice(idx, 1);
    showToast(`«${artist.name}» возвращён`, false, true, 'check');
  } else {
    blacklist.artists.unshift({
      id: artist.id || null,
      name: artist.name,
      key,
      avatar: artist.avatar || '',
      source: artist.source || 'spotify',
      at: Date.now()
    });
    const lkIdx = likedArtists.findIndex(a => (artist.id && a.id === artist.id) || normBlKey(a.name) === key);
    if (lkIdx >= 0) likedArtists.splice(lkIdx, 1);
    showToast(`«${artist.name}» в чёрном списке`, false, true, 'ban');
  }
  persistAllState(true);
  syncLikeIcons();
  renderBlacklistSettings();
  purgeBlacklistedFromQueue();
  setTimeout(() => loadHomeFeed(), 180);
}

let blClearArmed = false;
let blClearTimer = null;

function renderBlacklistSettings() {
  if (!blList || !blEmpty) return;
  if (blTabSeg) {
    blTabSeg.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b.dataset.blTab === currentBlTab));
  }
  const items = currentBlTab === 'artists' ? blacklist.artists : blacklist.tracks;
  if (blSummaryDesc) {
    const total = blacklist.artists.length + blacklist.tracks.length;
    blSummaryDesc.textContent = total
      ? `Артистов: ${blacklist.artists.length} · Треков: ${blacklist.tracks.length}`
      : 'Заблокированные артисты и треки не включаются в Silk и рекомендациях';
  }
  blClearBtn?.classList.toggle('hidden', !items.length);
  blEmpty.classList.toggle('hidden', items.length > 0);
  blList.innerHTML = '';

  items.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'bl-item';
    const isArtist = currentBlTab === 'artists';
    const imgUrl = isArtist
      ? (item.avatar ? getCachedImgUrl(item.avatar) : FALLBACK_IMG)
      : (item.artwork ? getCachedImgUrl(item.artwork) : FALLBACK_IMG);
    row.innerHTML = `
      <img class="bl-thumb ${isArtist ? 'round' : ''}" src="${imgUrl}" alt="" decoding="async" loading="lazy" />
      <div class="bl-meta">
        <div class="bl-title"></div>
        <div class="bl-sub"></div>
      </div>
      <button class="bl-remove" type="button">${REMOVE_SVG_13}</button>
    `;
    row.querySelector('.bl-title').textContent = isArtist ? item.name : item.title;
    row.querySelector('.bl-sub').textContent = isArtist ? 'Артист заблокирован' : (item.artist || 'Трек заблокирован');
    row.querySelector('.bl-remove').addEventListener('click', () => {
      if (isArtist) blacklist.artists.splice(idx, 1);
      else blacklist.tracks.splice(idx, 1);
      persistAllState(true);
      syncBanIcons();
      renderBlacklistSettings();
      showToast('Убрано из чёрного списка', false, true, 'check');
      setTimeout(() => loadHomeFeed(), 180);
    });
    blList.appendChild(row);
  });
}

if (blTabSeg) {
  blTabSeg.querySelectorAll('.seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      currentBlTab = btn.dataset.blTab === 'tracks' ? 'tracks' : 'artists';
      blClearArmed = false;
      blClearBtn?.classList.remove('armed');
      renderBlacklistSettings();
    });
  });
}
blClearBtn?.addEventListener('click', () => {
  const isArt = currentBlTab === 'artists';
  const list = isArt ? blacklist.artists : blacklist.tracks;
  if (!list.length) return;
  if (!blClearArmed) {
    blClearArmed = true;
    blClearBtn.classList.add('armed');
    showToast('Повторно для очистки списка', true, true, 'trash');
    clearTimeout(blClearTimer);
    blClearTimer = setTimeout(() => { blClearArmed = false; blClearBtn.classList.remove('armed'); }, 3200);
    return;
  }
  if (isArt) blacklist.artists = [];
  else blacklist.tracks = [];
  blClearArmed = false;
  blClearBtn.classList.remove('armed');
  persistAllState(true);
  syncBanIcons();
  renderBlacklistSettings();
  showToast('Чёрный список очищен', false, true, 'check');
  setTimeout(() => loadHomeFeed(), 180);
});

artistBanBtn?.addEventListener('click', () => {
  if (currentArtistObj) toggleArtistBlacklist(currentArtistObj);
});
npBanBtn?.addEventListener('click', () => {
  if (currentTrack) toggleTrackBlacklist(currentTrack);
});
playerBanBtn?.addEventListener('click', () => {
  if (currentTrack) toggleTrackBlacklist(currentTrack);
});

