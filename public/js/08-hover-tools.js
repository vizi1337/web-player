// --- Stage 2+: Artist Mini Card (Hover 360ms + Instant RMB everywhere, cached preview, Like / Blacklist / Silk) ---
const artistPreviewCache = new Map();
let artistHoverShowTimer = null;
let artistHoverHideTimer = null;
let artistHoverSeq = 0;
let artistHoverPinned = false;

function hideArtistHoverCard(immediate = false) {
  clearTimeout(artistHoverShowTimer);
  clearTimeout(artistHoverHideTimer);
  if (!artistHoverCard) return;
  if (immediate) {
    artistHoverPinned = false;
    artistHoverCard.classList.remove('is-open', 'is-pinned');
    artistHoverCard.classList.add('hidden');
    return;
  }
  if (artistHoverPinned) return;
  artistHoverHideTimer = setTimeout(() => {
    if (artistHoverPinned) return;
    artistHoverCard.classList.remove('is-open');
    setTimeout(() => {
      if (!artistHoverCard.classList.contains('is-open')) artistHoverCard.classList.add('hidden');
    }, 170);
  }, 190);
}

if (artistHoverCard) {
  artistHoverCard.addEventListener('pointerenter', () => clearTimeout(artistHoverHideTimer));
  artistHoverCard.addEventListener('pointerleave', () => {
    if (!artistHoverPinned) hideArtistHoverCard(false);
  });
}
viewport?.addEventListener('scroll', () => { hideArtistHoverCard(true); hideTrackHoverCard(true); }, { passive: true });

function renderArtistHoverCardContent(data, info) {
  if (!artistHoverCard) return;
  const img = data.avatar ? getCachedImgUrl(data.avatar) : (info.track ? getTrackArtwork(info.track) : FALLBACK_IMG);
  const subText = data.followers
    ? `${formatCompactCount(data.followers)} слушателей`
    : (data.source === 'soundcloud' ? 'SoundCloud' : 'Spotify');
  const liked = data.id ? isArtistLiked(data.id) : false;
  const banned = isArtistBlacklisted(data);

  const silkSvg16 = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="2.5" x2="12" y2="21.5"/><line x1="3.8" y1="7.25" x2="20.2" y2="16.75"/><line x1="20.2" y1="7.25" x2="3.8" y2="16.75"/><path d="M12 3.6Q15.3 6.3 19.3 7.8Q18.5 12 19.3 16.2Q15.3 17.7 12 20.4Q8.7 17.7 4.7 16.2Q5.5 12 4.7 7.8Q8.7 6.3 12 3.6Z"/><path d="M12 8L15.5 10V14L12 16L8.5 14V10Z"/></svg>';
  const banSvg15 = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><line x1="6.2" y1="6.2" x2="17.8" y2="17.8"/></svg>';

  artistHoverCard.innerHTML = `
    <div class="ahc-top">
      <img class="ahc-avatar" src="${img}" alt="" />
      <div class="ahc-info">
        <div class="ahc-name"></div>
        <div class="ahc-sub">${sourceIconHtml(data.source || info.source || 'spotify')}<span class="ahc-sub-txt"></span></div>
      </div>
    </div>
    <div class="ahc-actions">
      <button class="ahc-btn ahc-silk" type="button" aria-label="Silk">
        ${silkSvg16}
        <span class="ico-tip">Silk</span>
      </button>
      <button class="ahc-btn ahc-like ${liked ? 'is-liked' : ''}" type="button" aria-label="В любимое">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="${liked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 20.5s-7.5-4.7-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 3.1c0 5.5-7.5 10.2-7.5 10.2z"/>
        </svg>
        <span class="ico-tip">${liked ? 'Убрать из любимого' : 'В любимое'}</span>
      </button>
      <button class="ahc-btn ahc-ban ${banned ? 'is-banned' : ''}" type="button" aria-label="Чёрный список">
        ${banSvg15}
        <span class="ico-tip">${banned ? 'Убрать из ЧС' : 'В ЧС'}</span>
      </button>
    </div>
  `;
  artistHoverCard.querySelector('.ahc-name').textContent = data.name || info.name;
  artistHoverCard.querySelector('.ahc-sub-txt').textContent = subText;

  artistHoverCard.querySelector('.ahc-top').addEventListener('click', () => {
    hideArtistHoverCard(true);
    if (isNowPlayingOpen) closeNowPlaying();
    if (isFlowWebOpen) closeFlowWeb();
    if (data.id) openArtist(data.id);
    else { switchView('search'); searchInput.value = data.name || info.name; performSearch(data.name || info.name); }
  });
  artistHoverCard.querySelector('.ahc-silk').addEventListener('click', (e) => {
    e.stopPropagation();
    hideArtistHoverCard(true);
    if (info.track) startSilkFromTrack(info.track);
    else if (data.id) {
      fetch(`/api/artist?id=${encodeURIComponent(data.id)}`).then(r => r.json()).then(d => {
        if (d.tracks?.[0]) startSilkFromTrack(d.tracks[0]);
      }).catch(() => {});
    }
  });
  const likeB = artistHoverCard.querySelector('.ahc-like');
  likeB.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!data.id) return;
    toggleLikeArtist(data, likeB);
    const nowLiked = isArtistLiked(data.id);
    likeB.classList.toggle('is-liked', nowLiked);
    const svgEl = likeB.querySelector('svg');
    if (svgEl) svgEl.setAttribute('fill', nowLiked ? 'currentColor' : 'none');
    const tip = likeB.querySelector('.ico-tip');
    if (tip) tip.textContent = nowLiked ? 'Убрать из любимого' : 'В любимое';
  });
  const banB = artistHoverCard.querySelector('.ahc-ban');
  banB.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleArtistBlacklist(data);
    const nowBanned = isArtistBlacklisted(data);
    banB.classList.toggle('is-banned', nowBanned);
    const tip = banB.querySelector('.ico-tip');
    if (tip) tip.textContent = nowBanned ? 'Убрать из ЧС' : 'В ЧС';
  });
}

function positionArtistHoverCard(anchorEl, opts = {}) {
  if (!artistHoverCard) return;
  artistHoverCard.classList.remove('hidden');
  const cw = artistHoverCard.offsetWidth || 266;
  const ch = artistHoverCard.offsetHeight || 118;
  let left = 12;
  let top = 40;
  if (typeof opts.x === 'number' && typeof opts.y === 'number') {
    left = Math.min(window.innerWidth - cw - 12, Math.max(12, opts.x));
    top = Math.min(window.innerHeight - ch - 12, Math.max(12, opts.y));
  } else if (anchorEl) {
    const rect = anchorEl.getBoundingClientRect();
    left = Math.min(window.innerWidth - cw - 12, Math.max(12, rect.left));
    top = rect.bottom + 8;
    if (top + ch > window.innerHeight - 16) top = Math.max(40, rect.top - ch - 8);
  }
  artistHoverCard.style.left = `${left}px`;
  artistHoverCard.style.top = `${top}px`;
  requestAnimationFrame(() => artistHoverCard.classList.add('is-open'));
}

function isBlockingOverlayOpen() {
  return Boolean(
    (trackCtxMenu && !trackCtxMenu.classList.contains('hidden')) ||
    (addToPlMenu && !addToPlMenu.classList.contains('hidden')) ||
    (plMoreMenu && !plMoreMenu.classList.contains('hidden')) ||
    (playlistModal && !playlistModal.classList.contains('hidden')) ||
    (plCleanModal && !plCleanModal.classList.contains('hidden')) ||
    (wrappedModal && !wrappedModal.classList.contains('hidden')) ||
    (lyricCardModal && !lyricCardModal.classList.contains('hidden'))
  );
}

async function showArtistHoverCard(anchorEl, info, opts = {}) {
  const pinned = Boolean(opts.pinned);
  if (!artistHoverCard || (!anchorEl && !pinned) || !info?.name) return;
  if (!pinned && isBlockingOverlayOpen()) return;
  hideTrackHoverCard(true);
  if (pinned) {
    closeTrackContextMenu();
    closeAddToPlMenu();
    closePlMoreMenu();
  }
  artistHoverPinned = pinned;
  artistHoverCard.classList.toggle('is-pinned', pinned);
  const seq = ++artistHoverSeq;
  const aid = info.artistId || info.id || '';
  const key = aid || `name:${info.name.toLowerCase()}`;
  let data = artistPreviewCache.get(key);

  if (!data && pinned) {
    // Instant optimistic card on RMB while preview fetches in background
    const seed = {
      id: aid,
      name: info.name,
      avatar: info.avatar || '',
      followers: info.followers || 0,
      source: info.source || 'spotify'
    };
    renderArtistHoverCardContent(seed, info);
    positionArtistHoverCard(anchorEl, opts);
  }

  let didFetch = false;
  if (!data) {
    didFetch = true;
    try {
      const params = new URLSearchParams();
      if (aid) params.set('id', aid);
      params.set('name', info.name);
      const r = await fetch(`/api/artist-preview?${params.toString()}`);
      if (r.ok) {
        const j = await r.json();
        data = j.artist || { id: aid, name: info.name, avatar: info.avatar || '', followers: info.followers || 0, source: info.source || 'spotify' };
      }
    } catch {}
    if (!data) data = { id: aid, name: info.name, avatar: info.avatar || '', followers: info.followers || 0, source: info.source || 'spotify' };
    artistPreviewCache.set(key, data);
    if (artistPreviewCache.size > 80) artistPreviewCache.delete(artistPreviewCache.keys().next().value);
  }
  if (seq !== artistHoverSeq) return;
  if (didFetch && pinned && artistHoverCard.classList.contains('hidden')) return;

  renderArtistHoverCardContent(data, info);
  positionArtistHoverCard(anchorEl, opts);
}

function openArtistContextMenu(e, info) {
  if (!artistHoverCard || !info?.name) return;
  e.preventDefault();
  e.stopPropagation();
  clearTimeout(artistHoverShowTimer);
  clearTimeout(artistHoverHideTimer);
  showArtistHoverCard(null, info, { x: e.clientX, y: e.clientY, pinned: true });
}

function bindArtistHoverCard(el, info) {
  if (!el || !info?.name || !artistHoverCard) return;
  el.addEventListener('pointerenter', () => {
    if (artistHoverPinned) return;
    clearTimeout(artistHoverHideTimer);
    clearTimeout(artistHoverShowTimer);
    artistHoverShowTimer = setTimeout(() => {
      if (!isBlockingOverlayOpen()) showArtistHoverCard(el, info);
    }, 360);
  });
  el.addEventListener('pointerleave', () => {
    clearTimeout(artistHoverShowTimer);
    if (!artistHoverPinned) hideArtistHoverCard(false);
  });
  el.addEventListener('contextmenu', (e) => openArtistContextMenu(e, info));
}

// Wire instant RMB (+ hover on artist names) across bottom dock, Now Playing, WEB Studio & Artist Hero
function getCurrentArtistInfo() {
  if (!currentTrack || !currentTrack.artist) return null;
  return { name: currentTrack.artist, artistId: currentTrack.artistId, source: currentTrack.source, track: currentTrack };
}
function bindDynamicArtistSurface(el) {
  if (!el) return;
  el.addEventListener('contextmenu', (e) => {
    const info = getCurrentArtistInfo();
    if (info) openArtistContextMenu(e, info);
  });
  el.addEventListener('pointerenter', () => {
    if (artistHoverPinned || isBlockingOverlayOpen()) return;
    const info = getCurrentArtistInfo();
    if (!info) return;
    clearTimeout(artistHoverHideTimer);
    clearTimeout(artistHoverShowTimer);
    artistHoverShowTimer = setTimeout(() => {
      if (!isBlockingOverlayOpen()) showArtistHoverCard(el, info);
    }, 360);
  });
  el.addEventListener('pointerleave', () => {
    clearTimeout(artistHoverShowTimer);
    if (!artistHoverPinned) hideArtistHoverCard(false);
  });
}
function bindDynamicTrackSurface(el) {
  if (!el) return;
  el.addEventListener('contextmenu', (e) => {
    if (currentTrack) openTrackContextMenu(e, currentTrack);
  });
}

// --- Track Hover Mini-Card (mutually exclusive with #artistHoverCard) ---
let trackHoverShowTimer = null;
let trackHoverHideTimer = null;
let trackHoverCurrentId = null;

function hideTrackHoverCard(immediate = false) {
  clearTimeout(trackHoverShowTimer);
  clearTimeout(trackHoverHideTimer);
  if (!trackHoverCard) return;
  if (immediate) {
    trackHoverCurrentId = null;
    trackHoverCard.classList.remove('is-open');
    trackHoverCard.classList.add('hidden');
    return;
  }
  trackHoverHideTimer = setTimeout(() => {
    trackHoverCard.classList.remove('is-open');
    setTimeout(() => {
      if (!trackHoverCard.classList.contains('is-open')) {
        trackHoverCard.classList.add('hidden');
        trackHoverCurrentId = null;
      }
    }, 170);
  }, 190);
}

if (trackHoverCard) {
  trackHoverCard.addEventListener('pointerenter', () => clearTimeout(trackHoverHideTimer));
  trackHoverCard.addEventListener('pointerleave', () => hideTrackHoverCard(false));
}

function positionTrackHoverCard(anchorEl) {
  if (!trackHoverCard || !anchorEl) return;
  trackHoverCard.classList.remove('hidden');
  const cw = trackHoverCard.offsetWidth || 288;
  const ch = trackHoverCard.offsetHeight || 126;
  const rect = anchorEl.getBoundingClientRect();
  const left = Math.min(window.innerWidth - cw - 12, Math.max(12, rect.left));
  let top = rect.bottom + 8;
  if (top + ch > window.innerHeight - 16) top = Math.max(40, rect.top - ch - 8);
  trackHoverCard.style.left = `${left}px`;
  trackHoverCard.style.top = `${top}px`;
  requestAnimationFrame(() => trackHoverCard.classList.add('is-open'));
}

function showTrackHoverCard(anchorEl, track, opts = {}) {
  if (!trackHoverCard || !anchorEl || !track || !track.title) return;
  if (artistHoverPinned || isBlockingOverlayOpen()) return;
  hideArtistHoverCard(true);
  trackHoverCurrentId = track.id || track.title;

  const img = getTrackArtwork(track);
  const liked = isLiked(track.id);
  const offline = isTrackOffline(track.id);
  const isCurrent = Boolean(currentTrack && currentTrack.id === track.id);
  const isPlayingThis = isCurrent && !audio.paused;
  const durStr = track.duration ? formatTime(track.duration) : '';
  const playCount = Number(track.playCount || track.playbackCount || 0);

  const pills = [];
  if (offline) pills.push('<span class="thc-status-pill is-offline">Офлайн</span>');
  if (liked) pills.push('<span class="thc-status-pill is-liked">В любимом</span>');
  if (playCount > 0) pills.push(`<span class="thc-status-pill">${formatCompactCount(playCount)}</span>`);

  const playIcon = isPlayingThis
    ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4.4" height="15" rx="1.6"/><rect x="13.6" y="4.5" width="4.4" height="15" rx="1.6"/></svg>'
    : '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" style="margin-left:1px;"><path d="M9.8 5.25C8.35 4.41 6.5 5.46 6.5 7.14v9.72c0 1.68 1.85 2.73 3.3 1.89l8.42-4.86c1.45-.84 1.45-2.94 0-3.78L9.8 5.25z"/></svg>';
  const silkSvg16 = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="2.5" x2="12" y2="21.5"/><line x1="3.8" y1="7.25" x2="20.2" y2="16.75"/><line x1="20.2" y1="7.25" x2="3.8" y2="16.75"/><path d="M12 3.6Q15.3 6.3 19.3 7.8Q18.5 12 19.3 16.2Q15.3 17.7 12 20.4Q8.7 17.7 4.7 16.2Q5.5 12 4.7 7.8Q8.7 6.3 12 3.6Z"/><path d="M12 8L15.5 10V14L12 16L8.5 14V10Z"/></svg>';

  trackHoverCard.innerHTML = `
    <div class="ahc-top thc-top">
      <img class="thc-cover" src="${img}" alt="" />
      <div class="ahc-info">
        <div class="ahc-name thc-title"></div>
        <div class="ahc-sub thc-artist-row">${sourceIconHtml(track.source || 'spotify')}<span class="thc-artist-txt"></span></div>
        <div class="thc-meta-line">
          ${durStr ? `<span class="thc-dur">${durStr}</span>` : ''}
          ${pills.join('')}
        </div>
      </div>
    </div>
    <div class="thc-actions">
      <button class="ahc-btn thc-btn-play" type="button" aria-label="${isPlayingThis ? 'Пауза' : 'Играть'}">
        ${playIcon}
        <span class="ico-tip">${isPlayingThis ? 'Пауза' : 'Играть'}</span>
      </button>
      <button class="ahc-btn ahc-like ${liked ? 'is-liked' : ''}" type="button" aria-label="В любимое">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="${liked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 20.5s-7.5-4.7-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 3.1c0 5.5-7.5 10.2-7.5 10.2z"/>
        </svg>
        <span class="ico-tip">${liked ? 'Убрать из любимого' : 'В любимое'}</span>
      </button>
      <button class="ahc-btn thc-queue" type="button" aria-label="В очередь">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
          <line x1="4" y1="7" x2="14" y2="7"/><line x1="4" y1="12" x2="14" y2="12"/><line x1="4" y1="17" x2="10" y2="17"/>
          <line x1="18" y1="13" x2="18" y2="19"/><line x1="15" y1="16" x2="21" y2="16"/>
        </svg>
        <span class="ico-tip">В очередь</span>
      </button>
      <button class="ahc-btn thc-silk" type="button" aria-label="Silk">
        ${silkSvg16}
        <span class="ico-tip">Silk</span>
      </button>
    </div>
  `;

  trackHoverCard.querySelector('.thc-title').textContent = track.title;
  trackHoverCard.querySelector('.thc-artist-txt').textContent = track.artist || '';

  const playOrToggle = (e) => {
    e.stopPropagation();
    hideTrackHoverCard(true);
    if (isCurrent) {
      if (audio.paused) microFadeResume();
      else microFadePause();
      return;
    }
    if (Array.isArray(opts.list) && typeof opts.index === 'number' && opts.index >= 0) {
      isWaveActive = false;
      queue = opts.list;
      playTrackAt(opts.index);
    } else {
      isWaveActive = false;
      queue = [track];
      playTrackAt(0);
    }
  };
  trackHoverCard.querySelector('.thc-btn-play').addEventListener('click', playOrToggle);
  trackHoverCard.querySelector('.thc-top').addEventListener('click', (e) => {
    e.stopPropagation();
    hideTrackHoverCard(true);
    if (track.artistId) {
      if (isNowPlayingOpen) closeNowPlaying();
      if (isFlowWebOpen) closeFlowWeb();
      openArtist(track.artistId);
    } else {
      playOrToggle(e);
    }
  });

  const likeB = trackHoverCard.querySelector('.ahc-like');
  likeB.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleLike(track, likeB);
    const nowLiked = isLiked(track.id);
    likeB.classList.toggle('is-liked', nowLiked);
    const svgEl = likeB.querySelector('svg');
    if (svgEl) svgEl.setAttribute('fill', nowLiked ? 'currentColor' : 'none');
    const tip = likeB.querySelector('.ico-tip');
    if (tip) tip.textContent = nowLiked ? 'Убрать из любимого' : 'В любимое';
  });

  trackHoverCard.querySelector('.thc-queue').addEventListener('click', (e) => {
    e.stopPropagation();
    hideTrackHoverCard(true);
    addToQueueEnd(track);
  });

  trackHoverCard.querySelector('.thc-silk').addEventListener('click', (e) => {
    e.stopPropagation();
    hideTrackHoverCard(true);
    startSilkFromTrack(track);
  });

  positionTrackHoverCard(anchorEl);
}

function bindTrackHoverCard(el, trackOrGetter, opts = {}) {
  if (!el || !trackHoverCard) return;
  el.addEventListener('pointerenter', () => {
    if (artistHoverPinned || isBlockingOverlayOpen()) return;
    const track = typeof trackOrGetter === 'function' ? trackOrGetter() : trackOrGetter;
    if (!track || !track.title) return;
    clearTimeout(artistHoverShowTimer);
    clearTimeout(trackHoverHideTimer);
    clearTimeout(trackHoverShowTimer);
    trackHoverShowTimer = setTimeout(() => {
      if (artistHoverPinned || isBlockingOverlayOpen()) return;
      const fresh = typeof trackOrGetter === 'function' ? trackOrGetter() : trackOrGetter;
      if (fresh && fresh.title) showTrackHoverCard(el, fresh, opts);
    }, 360);
  });
  el.addEventListener('pointerleave', () => {
    clearTimeout(trackHoverShowTimer);
    hideTrackHoverCard(false);
  });
}

bindDynamicArtistSurface(playerArtist);
bindDynamicArtistSurface(npArtist);
bindDynamicArtistSurface(document.getElementById('deckArtist'));
bindDynamicTrackSurface(coverExpandBtn);
bindDynamicTrackSurface(playerTitle);
bindDynamicTrackSurface(npArtWrap);
bindDynamicTrackSurface(npTitle);
bindDynamicTrackSurface(document.getElementById('deckTitle'));
bindDynamicTrackSurface(document.getElementById('vinylStage'));
bindTrackHoverCard(playerTitle, () => currentTrack);
bindTrackHoverCard(npTitle, () => currentTrack);
bindTrackHoverCard(document.getElementById('deckTitle'), () => currentTrack);
[artistName, artistAvatar].forEach(el => {
  el?.addEventListener('contextmenu', (e) => {
    if (currentArtistObj) openArtistContextMenu(e, currentArtistObj);
  });
});
settingDiscordClientId?.addEventListener('change', () => {
  settings.discordClientId = settingDiscordClientId.value.trim();
  saveSettings();
  syncDiscordRpc(true);
});
settingRestoreSession?.addEventListener('change', () => {
  settings.restoreSession = settingRestoreSession.checked;
  saveSettings();
});

exportProfileBtn?.addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = '/api/profile/export';
  a.download = 'web-profile-backup.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  showToast('Профиль сохранён', false, true, 'check');
});

// --- Cache & Storage Stats + yt-dlp Tool Status / Update ---
const cacheStatsDesc = document.getElementById('cacheStatsDesc');
const clearTempCacheBtn = document.getElementById('clearTempCacheBtn');
const ytdlpStatusDesc = document.getElementById('ytdlpStatusDesc');
const updateYtDlpBtn = document.getElementById('updateYtDlpBtn');
const appUpdateDesc = document.getElementById('appUpdateDesc');
const checkUpdateBtn = document.getElementById('checkUpdateBtn');
const installUpdateBtn = document.getElementById('installUpdateBtn');
let updatePollTimer = null;

function formatBytesMb(bytes) {
  const b = Math.max(0, Number(bytes || 0));
  if (b < 1024 * 1024) return `${Math.max(0, Math.round(b / 1024))} КБ`;
  return `${(b / (1024 * 1024)).toFixed(1)} МБ`;
}

function renderCacheStatsDesc(stats) {
  if (!cacheStatsDesc || !stats) return;
  const parts = [`Временный кэш: ${formatBytesMb(stats.temp?.bytes)}`];
  if (stats.offline?.bytes > 0) parts.push(`Офлайн: ${formatBytesMb(stats.offline.bytes)}`);
  if (stats.customBg?.bytes > 0) parts.push(`Фоны: ${formatBytesMb(stats.customBg.bytes)}`);
  if (stats.covers?.bytes > 0) parts.push(`Обложки: ${formatBytesMb(stats.covers.bytes)}`);
  cacheStatsDesc.textContent = parts.join(' · ');
}

async function refreshStorageAndToolsUI(forceTools = false) {
  if (cacheStatsDesc) {
    fetch('/api/cache/stats')
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d) renderCacheStatsDesc(d); })
      .catch(() => {});
  }
  if (ytdlpStatusDesc) {
    fetch(`/api/tools/status${forceTools ? '?force=1' : ''}`)
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        if (!d?.ytdlp) return;
        ytdlpStatusDesc.textContent = d.ytdlp.installed
          ? `yt-dlp ${d.ytdlp.version || 'установлен'} · Node ${d.nodeVersion || ''}`.trim()
          : 'yt-dlp.exe не найден в bin/';
      })
      .catch(() => {});
  }
  refreshAppUpdateUI(forceTools, false);
}

function renderAppUpdateInfo(d) {
  if (!appUpdateDesc || !d) return;
  const cur = d.currentVersion || '0.3.0';
  if (!d.configured) {
    appUpdateDesc.textContent = `WEB v${cur} · канал обновлений не привязан`;
    installUpdateBtn?.classList.add('hidden');
    return;
  }
  if (d.error) {
    appUpdateDesc.textContent = `WEB v${cur} · не удалось проверить обновления`;
    installUpdateBtn?.classList.toggle('hidden', !d.hasUpdate);
    return;
  }
  if (d.hasUpdate) {
    const sizeTxt = d.assetSize ? ` (${formatBytesMb(d.assetSize)})` : '';
    appUpdateDesc.textContent = `Доступна WEB v${d.latestVersion}${sizeTxt} · текущая v${cur}`;
    installUpdateBtn?.classList.remove('hidden');
  } else {
    appUpdateDesc.textContent = `WEB v${cur} · установлена последняя версия`;
    installUpdateBtn?.classList.add('hidden');
  }
}

async function refreshAppUpdateUI(force = false, showFeedback = false) {
  try {
    const res = await fetch(`/api/updater/check${force ? '?force=1' : ''}`);
    if (!res.ok) return null;
    const d = await res.json();
    renderAppUpdateInfo(d);
    if (showFeedback) {
      if (!d.configured) showToast('Канал GitHub Releases ещё не привязан', false, true, 'check');
      else if (d.error) showToast('Не удалось проверить обновления', true);
      else if (d.hasUpdate) showToast(`Доступна WEB v${d.latestVersion}`, false, true, 'check');
      else showToast(`WEB v${d.currentVersion} — актуальная версия`, false, true, 'check');
    }
    return d;
  } catch {
    if (showFeedback) showToast('Ошибка проверки обновлений', true);
    return null;
  }
}

checkUpdateBtn?.addEventListener('click', async () => {
  if (checkUpdateBtn.disabled) return;
  checkUpdateBtn.disabled = true;
  if (appUpdateDesc) appUpdateDesc.textContent = 'Проверка релизов GitHub...';
  try {
    await refreshAppUpdateUI(true, true);
  } finally {
    checkUpdateBtn.disabled = false;
  }
});

installUpdateBtn?.addEventListener('click', async () => {
  if (installUpdateBtn.disabled) return;
  installUpdateBtn.disabled = true;
  if (checkUpdateBtn) checkUpdateBtn.disabled = true;
  showToast('Скачиваем обновление WEB...', false, false, 'spin');

  clearInterval(updatePollTimer);
  updatePollTimer = setInterval(async () => {
    try {
      const r = await fetch('/api/updater/status');
      if (!r.ok) return;
      const st = await r.json();
      if (st.status === 'downloading' && appUpdateDesc) {
        appUpdateDesc.textContent = `Скачивание обновления: ${st.progressPct || 0}%...`;
      } else if (st.status === 'launching' && appUpdateDesc) {
        appUpdateDesc.textContent = 'Запуск установщика WEB...';
      }
    } catch {}
  }, 450);

  try {
    const res = await fetch('/api/updater/install', { method: 'POST' });
    const d = await res.json();
    clearInterval(updatePollTimer);
    updatePollTimer = null;
    if (d.ok) {
      showToast(d.message || 'Обновление запущено', false, true, 'check');
      if (appUpdateDesc && d.message) appUpdateDesc.textContent = d.message;
    } else {
      showToast(d.error || 'Не удалось установить обновление', true);
      refreshAppUpdateUI(false, false);
    }
  } catch (err) {
    clearInterval(updatePollTimer);
    updatePollTimer = null;
    showToast(err.message || 'Ошибка установки обновления', true);
  } finally {
    installUpdateBtn.disabled = false;
    if (checkUpdateBtn) checkUpdateBtn.disabled = false;
  }
});

// Quiet background update check 7s after startup
setTimeout(() => {
  refreshAppUpdateUI(false, false).then(d => {
    if (d?.configured && d.hasUpdate && d.latestVersion) {
      showToast(`Доступно обновление WEB v${d.latestVersion} (Настройки)`, false, true, 'check');
    }
  });
}, 7000);

clearTempCacheBtn?.addEventListener('click', async () => {
  clearTempCacheBtn.disabled = true;
  try {
    const res = await fetch('/api/cache/clear', { method: 'POST' });
    const d = await res.json();
    if (!res.ok) throw new Error(d.error || 'Не удалось очистить кэш');
    if (d.stats) renderCacheStatsDesc(d.stats);
    showToast(d.freedBytes > 0 ? `Очищено ${formatBytesMb(d.freedBytes)}` : 'Временный кэш уже пуст', false, true, 'check');
  } catch (err) {
    showToast(err.message || 'Ошибка очистки кэша', true);
  } finally {
    clearTempCacheBtn.disabled = false;
  }
});

updateYtDlpBtn?.addEventListener('click', async () => {
  if (updateYtDlpBtn.disabled) return;
  updateYtDlpBtn.disabled = true;
  showToast('Обновление yt-dlp...', false, false, 'spin');
  try {
    const res = await fetch('/api/tools/update-ytdlp', { method: 'POST' });
    const d = await res.json();
    if (d.ok) {
      showToast(d.message || 'yt-dlp обновлён', false, true, 'check');
      refreshStorageAndToolsUI(true);
    } else {
      showToast(d.message || 'Не удалось обновить yt-dlp', true);
    }
  } catch (err) {
    showToast(err.message || 'Ошибка обновления yt-dlp', true);
  } finally {
    updateYtDlpBtn.disabled = false;
  }
});

importProfileBtn?.addEventListener('click', () => {
  if (profileFileInput) { profileFileInput.value = ''; profileFileInput.click(); }
});
profileFileInput?.addEventListener('change', async () => {
  const file = profileFileInput.files?.[0];
  if (!file) return;
  try {
    const txt = await file.text();
    const parsed = JSON.parse(txt);
    const res = await fetch('/api/profile/import', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parsed)
    });
    if (!res.ok) throw new Error('Неверный файл профиля');
    await hydrateStateFromDisk();
    loadHomeFeed();
    showToast('Профиль восстановлен', false, true, 'check');
  } catch (err) {
    showToast(err.message || 'Ошибка импорта профиля', true);
  }
});

// Sleep Timer (countdown minutes OR -1 = pause at end of current track)
let sleepTimerEndAt = 0;
let sleepPauseAfterTrack = false;
let sleepTimerInterval = null;

function setSleepTimer(minutes) {
  clearInterval(sleepTimerInterval);
  sleepTimerInterval = null;
  sleepTimerEndAt = 0;
  sleepPauseAfterTrack = false;

  sleepTimerSeg?.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', Number(b.dataset.min) === minutes));

  if (minutes === -1) {
    sleepPauseAfterTrack = true;
    if (sleepTimerDesc) sleepTimerDesc.textContent = 'Пауза сразу после завершения текущего трека';
    showToast('Таймер: до конца трека', false, true, 'check');
    return;
  }
  if (minutes > 0) {
    sleepTimerEndAt = Date.now() + minutes * 60 * 1000;
    const tick = () => {
      const rem = Math.max(0, Math.ceil((sleepTimerEndAt - Date.now()) / 1000));
      if (rem <= 0) {
        audio.pause();
        setSleepTimer(0);
        showToast('Таймер сна: пауза', false, true, 'check');
        return;
      }
      const m = Math.floor(rem / 60);
      const s = rem % 60;
      if (sleepTimerDesc) sleepTimerDesc.textContent = `Пауза через ${m}:${s < 10 ? '0' : ''}${s}`;
    };
    tick();
    sleepTimerInterval = setInterval(tick, 1000);
    showToast(`Таймер сна: ${minutes} мин`, false, true, 'check');
    return;
  }
  if (sleepTimerDesc) sleepTimerDesc.textContent = 'Автоматическая пауза через выбранное время';
}

if (sleepTimerSeg) {
  sleepTimerSeg.querySelectorAll('.seg-btn').forEach(btn => {
    btn.addEventListener('click', () => setSleepTimer(Number(btn.dataset.min || 0)));
  });
}

// --- Discord Rich Presence Live Sync ---
let lastRpcSentAt = 0;
function syncDiscordRpc(force = false) {
  const now = Date.now();
  if (!force && now - lastRpcSentAt < 1800) return;
  lastRpcSentAt = now;
  fetch('/api/discord-rpc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      enabled: settings.discordRpc !== false,
      clientId: settings.discordClientId || '',
      playing: !audio.paused && Boolean(currentTrack),
      track: currentTrack || null,
      positionSec: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
      durationSec: Number.isFinite(audio.duration) ? audio.duration : (currentTrack?.duration || 0)
    })
  })
    .then(r => r.json())
    .then(st => {
      if (!discordRpcDesc) return;
      if (settings.discordRpc === false) {
        discordRpcDesc.textContent = 'Отключено';
      } else if (st.connected) {
        discordRpcDesc.textContent = 'Подключено к Discord';
      } else if (st.status === 'error' && st.error) {
        discordRpcDesc.textContent = `Ошибка: ${st.error}`;
      } else if (st.status === 'no_discord') {
        discordRpcDesc.textContent = 'Ожидание запуска Discord на ПК';
      } else {
        discordRpcDesc.textContent = 'Показывать текущий трек, обложку и таймер в Discord';
      }
    })
    .catch(() => {});
}

// --- Last Session Persistence & Seamless Restore ---
let lastSessionSaveAt = 0;
let pendingRestoredTime = 0;
function saveLastSession(force = false) {
  if (settings.restoreSession === false || !currentTrack || !queue.length) return;
  const now = Date.now();
  if (!force && now - lastSessionSaveAt < 3500) return;
  lastSessionSaveAt = now;
  try {
    localStorage.setItem('web_last_session', JSON.stringify({
      queue: queue.slice(0, 60),
      currentIndex,
      currentTime: Number.isFinite(audio.currentTime) ? Math.floor(audio.currentTime) : 0,
      isWaveActive
    }));
  } catch {}
}

function restoreLastSession() {
  if (settings.restoreSession === false || currentTrack) return;
  try {
    const raw = JSON.parse(localStorage.getItem('web_last_session') || 'null');
    if (!raw || !Array.isArray(raw.queue) || !raw.queue.length) return;
    const idx = Math.max(0, Math.min(raw.queue.length - 1, Number(raw.currentIndex || 0)));
    const tr = raw.queue[idx];
    if (!tr || !tr.id) return;
    queue = raw.queue;
    currentIndex = idx;
    currentTrack = tr;
    isWaveActive = Boolean(raw.isWaveActive);
    pendingRestoredTime = Math.max(0, Number(raw.currentTime || 0));
    updateTrackChromeUI(tr);
    syncLikeIcons();
    renderQueue();
    syncFlowWebUI();
    const dur = tr.duration || 0;
    timeCurrent.textContent = formatTime(pendingRestoredTime);
    timeTotal.textContent = formatTime(dur);
    if (dur > 0) setProgressVisual(pendingRestoredTime / dur);
  } catch {}
}

window.addEventListener('beforeunload', () => saveLastSession(true));

// --- Global Windows Media Hotkeys + Tauri System Tray Dispatch ---
window.__webMediaAction = (act) => {
  if (act === 'toggle') playBtn.click();
  else if (act === 'next') playNext(true, false);
  else if (act === 'prev') prevBtn.click();
  else if (act === 'pause') audio.pause();
};

queueBtn.addEventListener('click', () => {
  queueDrawer.classList.toggle('hidden');
  queueBtn.classList.toggle('active', !queueDrawer.classList.contains('hidden'));
  renderQueue();
});
queueClose.addEventListener('click', () => {
  queueDrawer.classList.add('hidden');
  queueBtn.classList.remove('active');
});

