// --- Playlists Engine + Left Rail Collapsible Dock ---
function getPlaylistCovers(pl) {
  if (pl.customCover) return [pl.customCover];
  const imgs = [];
  for (const t of (pl.tracks || [])) {
    const art = getTrackArtwork(t);
    if (art && art !== FALLBACK_IMG && !imgs.includes(art)) imgs.push(art);
    if (imgs.length >= 4) break;
  }
  return imgs;
}

function buildPlaylistArtHtml(pl, isRail = false) {
  const covers = getPlaylistCovers(pl);
  if (covers.length >= 4) {
    const cls = isRail ? 'rail-pl-mosaic' : 'pl-mosaic';
    return `<div class="${cls}">${covers.slice(0, 4).map(u => `<img src="${u}" alt="" loading="lazy" />`).join('')}</div>`;
  }
  if (covers.length >= 1) {
    return `<img src="${covers[0]}" alt="" loading="lazy" />`;
  }
  const letter = (pl.name || 'P').trim().charAt(0).toUpperCase();
  return isRail
    ? `<span class="rail-pl-letter">${letter}</span>`
    : `<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`;
}

function createPlaylist(name, initialTrack = null) {
  const trimmed = (name || '').trim();
  if (!trimmed) return null;
  const pl = {
    id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: trimmed,
    createdAt: Date.now(),
    tracks: initialTrack ? [initialTrack] : []
  };
  playlists.unshift(pl);
  persistAllState(true);
  renderRailPlaylists();
  if (currentView === 'collection') renderCollection();
  showToast(initialTrack ? `«${trimmed}»` : `«${trimmed}»`, false, true, 'check');
  return pl;
}

function toggleTrackInPlaylist(plId, track) {
  const pl = playlists.find(p => p.id === plId);
  if (!pl || !track) return false;
  const idx = pl.tracks.findIndex(t => t.id === track.id);
  let added = false;
  if (idx >= 0) {
    pl.tracks.splice(idx, 1);
    showToast(`«${pl.name}»`, false, true, 'trash');
  } else {
    pl.tracks.push(track);
    added = true;
    if (typeof sendTasteSignal === 'function') sendTasteSignal('playlist_add', track);
    if (typeof recordSessionMoodTrack === 'function') recordSessionMoodTrack(track);
    showToast(`«${pl.name}»`, false, true, 'check');
  }
  persistAllState(true);
  renderRailPlaylists();
  if (currentView === 'collection') renderCollection();
  if (currentView === 'playlist' && activePlaylistId === pl.id) renderActivePlaylist();
  return added;
}

function removeTrackFromPlaylist(plId, trackIndex) {
  const pl = playlists.find(p => p.id === plId);
  if (!pl) return;
  pl.tracks.splice(trackIndex, 1);
  persistAllState(true);
  renderRailPlaylists();
  if (currentView === 'playlist' && activePlaylistId === pl.id) renderActivePlaylist();
  if (currentView === 'collection') renderCollection();
}

function getOrderedPlaylists() {
  const pinned = [];
  const rest = [];
  for (const pl of playlists) {
    if (pl.pinned) pinned.push(pl);
    else rest.push(pl);
  }
  pinned.sort((a, b) => (b.pinnedAt || 0) - (a.pinnedAt || 0));
  return [...pinned, ...rest];
}

function togglePinPlaylist(plId) {
  const pl = playlists.find(p => p.id === plId);
  if (!pl) return;
  if (pl.pinned) {
    pl.pinned = false;
    delete pl.pinnedAt;
    showToast(`Откреплён: «${pl.name}»`, false, true, 'check');
  } else {
    const pinnedList = playlists.filter(p => p.pinned);
    if (pinnedList.length >= 3) {
      pinnedList.sort((a, b) => (a.pinnedAt || 0) - (b.pinnedAt || 0));
      pinnedList[0].pinned = false;
      delete pinnedList[0].pinnedAt;
    }
    pl.pinned = true;
    pl.pinnedAt = Date.now();
    showToast(`Закреплён: «${pl.name}»`, false, true, 'check');
  }
  persistAllState(true);
  renderRailPlaylists();
  if (currentView === 'playlist' && activePlaylistId === pl.id) renderActivePlaylist();
  if (currentView === 'collection') renderCollection();
}

function makeRailPlTile(pl, staggerIdx = 0) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'rail-pl-tile' + (currentView === 'playlist' && activePlaylistId === pl.id ? ' active' : '') + (pl.pinned ? ' is-pinned' : '');
  btn.dataset.plId = pl.id;
  btn.style.setProperty('--stagger', `${Math.min(staggerIdx * 28, 220)}ms`);
  btn.innerHTML = buildPlaylistArtHtml(pl, true);
  btn.addEventListener('click', () => openPlaylist(pl.id));
  btn.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    togglePinPlaylist(pl.id);
  });
  return btn;
}

function renderRailPlaylists() {
  railPlPrimary.innerHTML = '';
  railPlList.innerHTML = '';

  const ordered = getOrderedPlaylists();
  if (!ordered.length) {
    isRailPlaylistsOpen = false;
    railPlaylistsWrap.classList.remove('is-open');
    railPlChevron.classList.add('hidden');
    railPlPlus.classList.remove('hidden');
    requestAnimationFrame(updateRailPill);
  requestAnimationFrame(syncAllCarouselNavs);
    return;
  }

  railPlChevron.classList.remove('hidden');
  railPlPlus.classList.add('hidden');

  // Show pinned playlists (up to 3) or 1 primary playlist directly below Heart, remaining inside collapsible drawer
  const pinnedCount = ordered.filter(p => p.pinned).length;
  const primaryCount = Math.max(1, Math.min(3, pinnedCount));
  ordered.slice(0, primaryCount).forEach((pl, i) => {
    railPlPrimary.appendChild(makeRailPlTile(pl, i));
  });
  ordered.slice(primaryCount).forEach((pl, i) => {
    railPlList.appendChild(makeRailPlTile(pl, i));
  });

  railPlaylistsWrap.classList.toggle('is-open', isRailPlaylistsOpen);
  requestAnimationFrame(updateRailPill);
  requestAnimationFrame(syncAllCarouselNavs);
}

railPlToggle.addEventListener('click', () => {
  if (!playlists.length) {
    openCreatePlaylistModal();
    return;
  }
  isRailPlaylistsOpen = !isRailPlaylistsOpen;
  railPlaylistsWrap.classList.toggle('is-open', isRailPlaylistsOpen);
  requestAnimationFrame(updateRailPill);
  requestAnimationFrame(syncAllCarouselNavs);
  setTimeout(updateRailPill, 430);
});

railPlAddBtn.addEventListener('click', () => openCreatePlaylistModal());

// Create / Import Playlist Modal
const LINK_ICO_15 = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 007.54.54l2.83-2.83a5 5 0 00-7.07-7.07L11.7 5.2"/><path d="M14 11a5 5 0 00-7.54-.54L3.63 13.3a5 5 0 007.07 7.07l1.6-1.6"/></svg>';
const DEFAULT_IMPORT_HINT = 'Публичный плейлист или альбом Spotify / SoundCloud';

let pendingModalTrack = null;
let playlistModalMode = 'create';
let isImportingPlaylist = false;

function updateImportBrandIcon(rawUrl) {
  if (!plImportBrandIco) return;
  const u = (rawUrl || '').trim().toLowerCase();
  plImportBrandIco.classList.remove('is-spotify', 'is-soundcloud');
  if (u.includes('spotify.com') || u.startsWith('spotify:')) {
    plImportBrandIco.innerHTML = SPOTIFY_ICO;
    plImportBrandIco.classList.add('is-spotify');
  } else if (u.includes('soundcloud.com') || u.includes('snd.sc')) {
    plImportBrandIco.innerHTML = SOUNDCLOUD_ICO;
    plImportBrandIco.classList.add('is-soundcloud');
  } else {
    plImportBrandIco.innerHTML = LINK_ICO_15;
  }
}

function setPlaylistModalMode(mode) {
  playlistModalMode = mode === 'import' ? 'import' : 'create';
  if (plModalTabs) {
    plModalTabs.querySelectorAll('.seg-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.plMode === playlistModalMode);
    });
  }
  plModalPaneCreate?.classList.toggle('hidden', playlistModalMode !== 'create');
  plModalPaneImport?.classList.toggle('hidden', playlistModalMode !== 'import');
  if (plImportHint) {
    plImportHint.textContent = DEFAULT_IMPORT_HINT;
    plImportHint.style.color = '';
  }
  setTimeout(() => {
    if (playlistModalMode === 'import') playlistImportUrl?.focus();
    else playlistNameInput?.focus();
  }, 24);
}

function setPlaylistModalLoading(loading) {
  isImportingPlaylist = loading;
  plModalSubmitBtn?.classList.toggle('is-loading', loading);
  plModalSubmitIco?.classList.toggle('hidden', loading);
  plModalSpinner?.classList.toggle('hidden', !loading);
  if (playlistImportUrl) playlistImportUrl.disabled = loading;
  if (plImportHint && loading) {
    plImportHint.textContent = 'Загружаем треки и обложки...';
    plImportHint.style.color = '';
  }
}

function openCreatePlaylistModal(trackToAdd = null, initialTab = 'create') {
  closeAddToPlMenu();
  pendingModalTrack = trackToAdd;
  playlistNameInput.value = '';
  if (playlistImportUrl) playlistImportUrl.value = '';
  updateImportBrandIcon('');
  setPlaylistModalLoading(false);
  playlistModal.classList.remove('hidden');
  setPlaylistModalMode(trackToAdd ? 'create' : initialTab);
}

function closeCreatePlaylistModal() {
  if (isImportingPlaylist) return;
  playlistModal.classList.add('hidden');
  pendingModalTrack = null;
}

if (plModalTabs) {
  plModalTabs.querySelectorAll('.seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (isImportingPlaylist) return;
      setPlaylistModalMode(btn.dataset.plMode);
    });
  });
}
playlistImportUrl?.addEventListener('input', () => {
  updateImportBrandIcon(playlistImportUrl.value);
  if (plImportHint) {
    plImportHint.textContent = DEFAULT_IMPORT_HINT;
    plImportHint.style.color = '';
  }
});

playlistModalCancel.addEventListener('click', closeCreatePlaylistModal);
playlistModal.addEventListener('click', (e) => {
  if (e.target === playlistModal) closeCreatePlaylistModal();
});

playlistModalForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (isImportingPlaylist) return;

  if (playlistModalMode === 'import') {
    const url = (playlistImportUrl?.value || '').trim();
    if (!url) return;
    setPlaylistModalLoading(true);
    try {
      const isCode = url.startsWith('WEBPL1:');
      const res = await fetch(isCode ? '/api/playlist/decode' : '/api/import-playlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isCode ? { code: url } : { url })
      });
      const data = await res.json();
      if (!res.ok || !data.tracks?.length) {
        throw new Error(data.error || 'Не удалось импортировать плейлист');
      }
      const pl = {
        id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: (data.name || data.title || 'Импортированный плейлист').trim().slice(0, 60),
        createdAt: Date.now(),
        customCover: data.cover ? getCachedImgUrl(data.cover) : null,
        tracks: data.tracks
      };
      playlists.unshift(pl);
      persistAllState(true);
      renderRailPlaylists();
      if (currentView === 'collection') renderCollection();
      setPlaylistModalLoading(false);
      closeCreatePlaylistModal();
      showToast(`«${pl.name}» · ${pl.tracks.length}`, false, true, 'check');
      openPlaylist(pl.id);
    } catch (err) {
      setPlaylistModalLoading(false);
      if (plImportHint) {
        plImportHint.textContent = err.message || 'Ошибка импорта';
        plImportHint.style.color = '#ff8596';
      }
      showToast(err.message || 'Ошибка импорта', true);
    }
    return;
  }

  const name = playlistNameInput.value.trim();
  if (!name) return;
  const pl = createPlaylist(name, pendingModalTrack);
  const hadTrack = Boolean(pendingModalTrack);
  closeCreatePlaylistModal();
  if (pl && !hadTrack) openPlaylist(pl.id);
});

// Add-to-Playlist Frosted Popover
let popoverOpenForBtn = null;
function closeAddToPlMenu() {
  addToPlMenu.classList.add('hidden');
  popoverOpenForBtn = null;
}

function openAddToPlaylistMenu(track, anchorBtn, anchorPos = null) {
  if (!track || (!anchorBtn && !anchorPos)) return;
  hideArtistHoverCard(true);
  hideTrackHoverCard(true);
  if (anchorBtn && popoverOpenForBtn === anchorBtn && !addToPlMenu.classList.contains('hidden')) {
    closeAddToPlMenu();
    return;
  }
  popoverOpenForBtn = anchorBtn || null;
  addToPlMenu.innerHTML = '';

  if (playlists.length) {
    for (const pl of playlists) {
      const inPl = pl.tracks.some(t => t.id === track.id);
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'pl-pop-item' + (inPl ? ' in-pl' : '');
      const cov = getPlaylistCovers(pl)[0];
      item.innerHTML = `
        <span class="pl-pop-thumb">${cov ? `<img src="${cov}" alt="" />` : '♪'}</span>
        <span class="pl-pop-name"></span>
        ${CHECK_SVG_14}
      `;
      item.querySelector('.pl-pop-name').textContent = pl.name;
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        const nowIn = toggleTrackInPlaylist(pl.id, track);
        item.classList.toggle('in-pl', nowIn);
      });
      addToPlMenu.appendChild(item);
    }
    const sep = document.createElement('div');
    sep.className = 'pl-pop-sep';
    addToPlMenu.appendChild(sep);
  }

  const newBtn = document.createElement('button');
  newBtn.type = 'button';
  newBtn.className = 'pl-pop-item pl-pop-new';
  newBtn.innerHTML = `<span class="pl-pop-thumb">${PLUS_SVG_14}</span><span class="pl-pop-name">Новый плейлист</span>`;
  newBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    openCreatePlaylistModal(track);
  });
  addToPlMenu.appendChild(newBtn);

  addToPlMenu.classList.remove('hidden');
  const rect = anchorBtn ? anchorBtn.getBoundingClientRect() : { left: anchorPos.x, right: anchorPos.x, top: anchorPos.y, bottom: anchorPos.y };
  const menuW = 224;
  const menuH = Math.min(290, addToPlMenu.offsetHeight || 160);
  let left = anchorBtn ? (rect.right - menuW) : rect.left;
  if (left < 76) left = rect.left;
  if (left + menuW > window.innerWidth - 12) left = window.innerWidth - menuW - 12;
  let top = rect.bottom + 8;
  if (top + menuH > window.innerHeight - 16) top = rect.top - menuH - 8;
  addToPlMenu.style.left = `${Math.max(12, left)}px`;
  addToPlMenu.style.top = `${Math.max(42, top)}px`;
}

function closePlMoreMenu() {
  plMoreMenu?.classList.add('hidden');
}

document.addEventListener('click', (e) => {
  if (!addToPlMenu.classList.contains('hidden') && !addToPlMenu.contains(e.target) && e.target !== popoverOpenForBtn && !popoverOpenForBtn?.contains(e.target)) {
    closeAddToPlMenu();
  }
  if (plMoreMenu && !plMoreMenu.classList.contains('hidden') && !plMoreMenu.contains(e.target) && e.target !== plMoreBtn && !plMoreBtn?.contains(e.target)) {
    closePlMoreMenu();
  }
});

playerAddPlBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (currentTrack) openAddToPlaylistMenu(currentTrack, playerAddPlBtn);
});
npAddPlBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (currentTrack) openAddToPlaylistMenu(currentTrack, npAddPlBtn);
});

// Playlist Detail View
let deleteArmTimer = null;
let deleteArmed = false;
const hydratedPlaylistIds = new Set();

async function maybeHydratePlaylistCovers(pl) {
  if (!pl || !pl.id || !Array.isArray(pl.tracks) || !pl.tracks.length || hydratedPlaylistIds.has(pl.id)) return;
  // Detect missing covers OR >= 4 Spotify tracks duplicating the exact same playlist cover
  const artCounts = new Map();
  for (const t of pl.tracks) {
    if (t.artwork) artCounts.set(t.artwork, (artCounts.get(t.artwork) || 0) + 1);
  }
  let sharedArt = '';
  for (const [u, cnt] of artCounts.entries()) {
    if (cnt >= 4 && cnt >= Math.ceil(pl.tracks.length * 0.5)) { sharedArt = u; break; }
  }
  const needy = pl.tracks.filter(t => !t.artwork || (sharedArt && t.artwork === sharedArt && String(t.id || '').startsWith('sp:')));
  if (!needy.length) return;

  hydratedPlaylistIds.add(pl.id);
  try {
    const res = await fetch('/api/playlist/hydrate-covers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tracks: needy.slice(0, 60), fallbackCover: sharedArt || pl.cover || '' })
    });
    if (!res.ok) return;
    const data = await res.json();
    const covers = data?.covers || {};
    let changed = false;
    for (const t of pl.tracks) {
      if (covers[t.id] && covers[t.id] !== t.artwork) {
        t.artwork = covers[t.id];
        changed = true;
      }
    }
    if (!pl.cover) {
      const firstCov = pl.tracks.find(t => t.artwork)?.artwork || '';
      if (firstCov) { pl.cover = firstCov; changed = true; }
    }
    if (changed) {
      persistAllState(true);
      if (currentView === 'playlist' && activePlaylistId === pl.id) renderActivePlaylist();
      renderRailPlaylists();
      if (currentView === 'collection') renderCollection();
    }
  } catch {}
}

function openPlaylist(plId) {
  const pl = playlists.find(p => p.id === plId);
  if (!pl) return;
  activePlaylistId = plId;
  deleteArmed = false;
  closePlMoreMenu();
  switchView('playlist');
  renderActivePlaylist();
  renderRailPlaylists();
  maybeHydratePlaylistCovers(pl);
}

function renderActivePlaylist() {
  const pl = playlists.find(p => p.id === activePlaylistId);
  if (!pl) { switchView('collection'); return; }

  const covers = getPlaylistCovers(pl);
  const bloomImg = covers[0] ? `<img class="art-bloom" src="${covers[0]}" alt="" aria-hidden="true" />` : '';
  const dropOverlay = `<div class="cover-drop-overlay" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="3.5"/><circle cx="9" cy="10" r="1.5"/><path d="M4.5 17l4.8-4.8a1.4 1.4 0 012 0l3.2 3.2 1.8-1.8a1.4 1.4 0 012 0l2.2 2.2"/></svg></div>`;
  plCoverWrap.innerHTML = `${bloomImg}<div class="pl-hero-cover">${buildPlaylistArtHtml(pl, false)}</div>${dropOverlay}`;

  plTitle.textContent = pl.name;
  plTitle.classList.remove('hidden');
  plTitleInput.classList.add('hidden');

  const durStr = formatDurationSummary(pl.tracks);
  plMeta.textContent = durStr ? `${pl.tracks.length} треков · ${durStr}` : `${pl.tracks.length} треков`;

  playlistEmpty.classList.toggle('hidden', pl.tracks.length > 0);
  renderTracksList(playlistTracksList, pl.tracks, { playlistId: pl.id });
}

function startPlaylistRename() {
  const pl = playlists.find(p => p.id === activePlaylistId);
  if (!pl) return;
  plTitleInput.value = pl.name;
  plTitle.classList.add('hidden');
  plTitleInput.classList.remove('hidden');
  plTitleInput.focus();
  plTitleInput.select();
}

function commitPlaylistRename() {
  const pl = playlists.find(p => p.id === activePlaylistId);
  if (!pl) return;
  const next = plTitleInput.value.trim();
  if (next && next !== pl.name) {
    pl.name = next;
    persistAllState(true);
    renderRailPlaylists();
    if (currentView === 'collection') renderCollection();
  }
  plTitle.textContent = pl.name;
  plTitle.classList.remove('hidden');
  plTitleInput.classList.add('hidden');
}

plTitle.addEventListener('click', startPlaylistRename);
plTitleInput.addEventListener('blur', commitPlaylistRename);
plTitleInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); commitPlaylistRename(); }
  else if (e.key === 'Escape') { plTitle.classList.remove('hidden'); plTitleInput.classList.add('hidden'); }
});

plPlayAll.addEventListener('click', () => {
  const pl = playlists.find(p => p.id === activePlaylistId);
  if (pl?.tracks.length) { isWaveActive = false; queue = [...pl.tracks]; playTrackAt(0); }
});
plShuffleBtn.addEventListener('click', () => {
  const pl = playlists.find(p => p.id === activePlaylistId);
  if (pl?.tracks.length) {
    isWaveActive = false;
    queue = [...pl.tracks].sort(() => Math.random() - 0.5);
    playTrackAt(0);
  }
});

function deleteActivePlaylistConfirm() {
  const idx = playlists.findIndex(p => p.id === activePlaylistId);
  if (idx < 0) return;
  if (!deleteArmed) {
    deleteArmed = true;
    showToast('Нажми «Удалить» ещё раз для подтверждения', true, true, 'trash');
    clearTimeout(deleteArmTimer);
    deleteArmTimer = setTimeout(() => { deleteArmed = false; }, 4000);
    return;
  }
  const removed = playlists.splice(idx, 1)[0];
  deleteArmed = false;
  activePlaylistId = null;
  persistAllState(true);
  renderRailPlaylists();
  showToast(`Удалён «${removed.name}»`, false, true, 'trash');
  switchView('collection');
}

plMoreBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!plMoreMenu || !activePlaylistId) return;
  if (!plMoreMenu.classList.contains('hidden')) { closePlMoreMenu(); return; }
  const pl = playlists.find(p => p.id === activePlaylistId);
  if (!pl) return;
  hideArtistHoverCard(true);
  closeAddToPlMenu();
  closeTrackContextMenu();

  const items = [
    { label: pl.pinned ? 'Открепить из панели' : 'Закрепить в панели', fn: () => togglePinPlaylist(pl.id) },
    { label: 'Проверить дубли и резаливы', fn: () => runPlaylistAudit() },
    { sep: true },
    { label: 'Скопировать код WEBPL1', fn: () => shareActivePlaylistCode() },
    { label: 'Экспорт в файл .webpl', fn: () => exportActivePlaylistWebpl() },
    { label: 'Переименовать', fn: () => startPlaylistRename() },
    { sep: true },
    { label: deleteArmed ? 'Точно удалить плейлист' : 'Удалить плейлист', danger: true, fn: () => deleteActivePlaylistConfirm() }
  ];

  plMoreMenu.innerHTML = '';
  for (const it of items) {
    if (it.sep) {
      const sep = document.createElement('div');
      sep.className = 'pl-pop-sep';
      plMoreMenu.appendChild(sep);
      continue;
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pl-pop-item' + (it.danger ? ' danger' : '');
    b.textContent = it.label;
    b.addEventListener('click', () => { closePlMoreMenu(); it.fn(); });
    plMoreMenu.appendChild(b);
  }
  plMoreMenu.classList.remove('hidden');
  const r = plMoreBtn.getBoundingClientRect();
  const mw = 224;
  const mh = plMoreMenu.offsetHeight || 250;
  const left = Math.min(window.innerWidth - mw - 12, Math.max(12, r.left));
  const top = (r.bottom + 8 + mh > window.innerHeight - 12) ? Math.max(40, r.top - mh - 8) : (r.bottom + 8);
  plMoreMenu.style.left = `${left}px`;
  plMoreMenu.style.top = `${top}px`;
});

plBackBtn.addEventListener('click', () => switchView('collection'));

// --- Media Session ---
function updateMediaSession(track) {
  if (!('mediaSession' in navigator) || !track) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: track.title,
    artist: track.artist,
    artwork: track.artwork ? [{ src: track.artwork, sizes: '512x512', type: 'image/jpeg' }] : []
  });
  navigator.mediaSession.setActionHandler('play', () => audio.play().catch(() => {}));
  navigator.mediaSession.setActionHandler('pause', () => audio.pause());
  navigator.mediaSession.setActionHandler('previoustrack', () => prevBtn.click());
  navigator.mediaSession.setActionHandler('nexttrack', () => playNext());
}

// --- Now Playing + WEB Lyrics Auto-Hide Zen Eye ---
function setZenMode(enabled) {
  isZenMode = Boolean(enabled);
  appShell.classList.toggle('zen-mode', isZenMode);
  if (atmosphereEngine) {
    atmosphereEngine.refreshLayout();
    setTimeout(() => atmosphereEngine.refreshLayout(), 450);
  }
  npZenBtn.classList.toggle('active', isZenMode);
  zenEyeOpen.classList.toggle('hidden', isZenMode);
  zenEyeClosed.classList.toggle('hidden', !isZenMode);
  if (webZenBtn) {
    webZenBtn.classList.toggle('active', isZenMode);
    webZenEyeOpen.classList.toggle('hidden', isZenMode);
    webZenEyeClosed.classList.toggle('hidden', !isZenMode);
  }
}

function openNowPlaying() {
  if (!currentTrack) return;
  if (isFlowWebOpen) closeFlowWeb();
  isNowPlayingOpen = true;
  nowPlayingOverlay.classList.remove('hidden');
  appShell.classList.add('np-open');
  syncBackgroundVisibility();
}

const npShaderDock = document.getElementById('npShaderDock');
const npShaderToggleBtn = document.getElementById('npShaderToggleBtn');

function setNpShaderOpen(open) {
  if (!npShaderDock) return;
  npShaderDock.classList.toggle('is-open', Boolean(open));
}

npShaderToggleBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  setNpShaderOpen(!npShaderDock?.classList.contains('is-open'));
});

function closeNowPlaying() {
  if (isZenMode) setZenMode(false);
  setNpShaderOpen(false);
  isNowPlayingOpen = false;
  nowPlayingOverlay.classList.add('hidden');
  appShell.classList.remove('np-open');
  syncBackgroundVisibility();
}

coverExpandBtn.addEventListener('click', () => isNowPlayingOpen ? closeNowPlaying() : openNowPlaying());
npCloseBtn.addEventListener('click', closeNowPlaying);
npZenBtn.addEventListener('click', (e) => { e.stopPropagation(); setZenMode(!isZenMode); });
if (webZenBtn) {
  webZenBtn.addEventListener('click', (e) => { e.stopPropagation(); setZenMode(!isZenMode); });
}
nowPlayingOverlay.addEventListener('click', (e) => {
  if (isZenMode && e.target === nowPlayingOverlay) setZenMode(false);
});
npLikeBtn.addEventListener('click', () => toggleLike(currentTrack, npLikeBtn));

// --- Minimalist Universal Drag-and-Drop (Native Tauri + HTML5 + Click + Paste) Custom Cover Art ---
const SUPPORTED_IMG_RE = /\.(png|jpe?g|webp|gif|avif|bmp|svg|ico|jfif|heic|heif)$/i;
let pendingCoverTarget = null; // 'track' | 'playlist'

function applyUploadedCoverUrl(url, targetKind) {
  if (!url) return;
  if (targetKind === 'playlist' && activePlaylistId) {
    const pl = playlists.find(p => p.id === activePlaylistId);
    if (pl) {
      pl.customCover = url;
      persistAllState(true);
      renderActivePlaylist();
      renderRailPlaylists();
      if (currentView === 'collection') renderCollection();
      showToast('', false, true, 'image');
      return;
    }
  }
  if (targetKind === 'track' && currentTrack) {
    customCovers[currentTrack.id] = url;
    persistAllState(true);
    applyCurrentTrackArtwork(url);
    renderQueue();
    renderRailPlaylists();
    if (currentView === 'collection') renderCollection();
    if (currentView === 'playlist' && activePlaylistId) renderActivePlaylist();
    showToast('', false, true, 'image');
    return;
  }
  showToast('');
}

async function uploadAndApplyCover(file, targetKind) {
  if (!file) return;
  const okType = (file.type && file.type.startsWith('image/')) || SUPPORTED_IMG_RE.test(file.name || '') || !file.type;
  if (!okType) {
    showToast('Нужен файл изображения', true, true, 'image');
    return;
  }

  showToast('', false, false, 'spin');
  try {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

    const res = await fetch('/api/upload-cover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl, fileName: file.name || '' })
    });
    const data = await res.json();
    if (!res.ok || !data.url) throw new Error(data.error || 'Ошибка загрузки');
    applyUploadedCoverUrl(data.url, targetKind);
  } catch (err) {
    showToast(err?.message || 'Не удалось поставить обложку', true, true, 'image');
  }
}

async function uploadAndApplyCoverPath(filePath, targetKind) {
  if (!filePath) return;
  showToast('', false, false, 'spin');
  try {
    const res = await fetch('/api/upload-cover-path', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filePath })
    });
    const data = await res.json();
    if (!res.ok || !data.url) throw new Error(data.error || 'Ошибка загрузки');
    applyUploadedCoverUrl(data.url, targetKind);
  } catch (err) {
    showToast(err?.message || 'Не удалось поставить обложку', true, true, 'image');
  }
}

function resetCustomCover(targetKind) {
  if (targetKind === 'playlist' && activePlaylistId) {
    const pl = playlists.find(p => p.id === activePlaylistId);
    if (pl && pl.customCover) {
      delete pl.customCover;
      persistAllState(true);
      renderActivePlaylist();
      renderRailPlaylists();
      if (currentView === 'collection') renderCollection();
      showToast('', false, true, 'reset');
    }
  } else if (targetKind === 'track' && currentTrack && customCovers[currentTrack.id]) {
    delete customCovers[currentTrack.id];
    persistAllState(true);
    applyCurrentTrackArtwork(getTrackArtwork(currentTrack));
    renderQueue();
    renderRailPlaylists();
    if (currentView === 'collection') renderCollection();
    if (currentView === 'playlist' && activePlaylistId) renderActivePlaylist();
    showToast('', false, true, 'reset');
  }
}

function applyCurrentTrackArtwork(artUrl) {
  const art = artUrl || FALLBACK_IMG;
  playerCover.src = art;
  playerCoverBloom.src = art;
  npCover.src = art;
  npCoverBloom.src = art;
  if (webDeck && currentTrack) {
    webDeck.vinylLabel.src = art;
    webDeck.vinylBloom.src = art;
  }
  if (bgEngine && window.extractCoverPalette && art !== FALLBACK_IMG) {
    window.extractCoverPalette(art).then(palette => {
      applyActiveBackgroundPalette(palette);
    });
  }
}

function getCoverDropZones() {
  return [
    { el: npArtWrap, kind: 'track', active: () => isNowPlayingOpen && Boolean(currentTrack) },
    { el: plCoverWrap, kind: 'playlist', active: () => currentView === 'playlist' && Boolean(activePlaylistId) },
    { el: vinylStage, kind: 'track', active: () => currentView === 'web' && Boolean(currentTrack) },
    { el: coverExpandBtn, kind: 'track', active: () => Boolean(currentTrack) }
  ];
}

function hitTestCoverZone(pos) {
  if (!pos) return null;
  const dpr = window.devicePixelRatio || 1;
  const candidates = [
    { x: pos.x / dpr, y: pos.y / dpr },
    { x: pos.x, y: pos.y }
  ];
  const pad = 16;
  const zones = getCoverDropZones();
  for (const pt of candidates) {
    for (const z of zones) {
      if (!z.el || !z.active()) continue;
      const r = z.el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && pt.x >= r.left - pad && pt.x <= r.right + pad && pt.y >= r.top - pad && pt.y <= r.bottom + pad) {
        return z;
      }
    }
  }
  return null;
}

function clearCoverDragHighlights() {
  getCoverDropZones().forEach(z => z.el && z.el.classList.remove('is-dragover'));
}

// 1. Native Tauri v2 OS Drag-and-Drop (100% reliable from Windows Explorer / Desktop / Downloads)
(function initTauriNativeDragDrop() {
  const updateHover = (pos) => {
    clearCoverDragHighlights();
    const hit = hitTestCoverZone(pos);
    if (hit && hit.el) hit.el.classList.add('is-dragover');
  };

  const handleDrop = (paths, pos) => {
    clearCoverDragHighlights();
    if (!Array.isArray(paths) || !paths.length) return;
    const hit = hitTestCoverZone(pos);
    if (hit) uploadAndApplyCoverPath(paths[0], hit.kind);
  };

  const getWebview = window.__TAURI__?.webview?.getCurrentWebview;
  if (typeof getWebview === 'function') {
    try {
      const wv = getWebview();
      if (wv && typeof wv.onDragDropEvent === 'function') {
        wv.onDragDropEvent((ev) => {
          const p = ev?.payload;
          if (!p) return;
          if (p.type === 'enter' || p.type === 'over') updateHover(p.position);
          else if (p.type === 'leave') clearCoverDragHighlights();
          else if (p.type === 'drop') handleDrop(p.paths, p.position);
        }).catch(() => {});
        return;
      }
    } catch {}
  }

  const tauriEvent = window.__TAURI__?.event;
  if (!tauriEvent?.listen) return;
  tauriEvent.listen('tauri://drag-enter', (ev) => updateHover(ev?.payload?.position)).catch(() => {});
  tauriEvent.listen('tauri://drag-over', (ev) => updateHover(ev?.payload?.position)).catch(() => {});
  tauriEvent.listen('tauri://drag-leave', () => clearCoverDragHighlights()).catch(() => {});
  tauriEvent.listen('tauri://drag-drop', (ev) => handleDrop(ev?.payload?.paths, ev?.payload?.position)).catch(() => {});
})();

// 2. HTML5 Drag-and-Drop + Click File Picker + Right-Click Reset
function bindCoverDropZone(el, targetKind, allowClick = true) {
  if (!el) return;
  let dragDepth = 0;

  el.addEventListener('dragenter', (e) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepth++;
    el.classList.add('is-dragover');
  });
  el.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });
  el.addEventListener('dragleave', (e) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) el.classList.remove('is-dragover');
  });
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepth = 0;
    el.classList.remove('is-dragover');
    let file = e.dataTransfer?.files?.[0];
    if (!file && e.dataTransfer?.items?.length) {
      for (const item of e.dataTransfer.items) {
        if (item.kind === 'file') { file = item.getAsFile(); if (file) break; }
      }
    }
    if (file) uploadAndApplyCover(file, targetKind);
  });

  if (allowClick) {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      if (targetKind === 'track' && !currentTrack) return;
      if (targetKind === 'playlist' && !activePlaylistId) return;
      pendingCoverTarget = targetKind;
      coverFileInput.value = '';
      coverFileInput.click();
    });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      resetCustomCover(targetKind);
    });
  }
}

coverFileInput.addEventListener('change', () => {
  const file = coverFileInput.files?.[0];
  if (file && pendingCoverTarget) uploadAndApplyCover(file, pendingCoverTarget);
  pendingCoverTarget = null;
});

// 3. Clipboard Image Paste (Ctrl+V) when viewing Now Playing or a Playlist
window.addEventListener('paste', (e) => {
  if (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')) return;
  const items = e.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.type && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (!file) continue;
      if (isNowPlayingOpen && currentTrack) { e.preventDefault(); uploadAndApplyCover(file, 'track'); return; }
      if (currentView === 'playlist' && activePlaylistId) { e.preventDefault(); uploadAndApplyCover(file, 'playlist'); return; }
      if (currentView === 'web' && currentTrack) { e.preventDefault(); uploadAndApplyCover(file, 'track'); return; }
    }
  }
});

// Prevent accidental full-window navigation when dropping image outside cover box
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

bindCoverDropZone(npArtWrap, 'track', true);
bindCoverDropZone(plCoverWrap, 'playlist', true);
bindCoverDropZone(vinylStage, 'track', false);
bindCoverDropZone(coverExpandBtn, 'track', false);

// --- WEB Interactive Vinyl Record Deck + Live Synced Lyrics ---
const webDeck = window.WebDeckView
  ? new window.WebDeckView({
      vinylEl: document.getElementById('vinylStage'),
      vinylDisc: document.getElementById('vinylDisc'),
      vinylLabel: document.getElementById('vinylLabel'),
      vinylBloom: document.getElementById('vinylBloom'),
      deckTitle: document.getElementById('deckTitle'),
      deckArtist: document.getElementById('deckArtist'),
      scrubHint: document.getElementById('vinylScrubHint'),
      lyricsBox: document.getElementById('lyricsBox'),
      audio,
      onTogglePlay: () => playBtn.click(),
      onTranslationState: (hasLyrics) => {
        if (lyricsToolsBar) lyricsToolsBar.classList.toggle('hidden', !hasLyrics);
      },
      onArtistClick: (track) => {
        if (!track) return;
        if (track.artistId) openArtist(track.artistId);
        else { switchView('search'); searchInput.value = track.artist; performSearch(track.artist); }
      }
    })
  : null;

// --- Sliding Rail Active Pill (ResizeObserver-locked so it NEVER desyncs on dock/frame change!) ---
function updateRailPill() {
  const activeEl = railEl.querySelector('.rail-btn.active, .rail-logo.active');
  if (!activeEl) {
    railPill.classList.remove('ready');
    return;
  }
  const railRect = railEl.getBoundingClientRect();
  const btnRect = activeEl.getBoundingClientRect();
  const y = btnRect.top - railRect.top;
  railPill.style.transform = `translateY(${y}px)`;
  railPill.classList.add('ready');
}

const railRo = new ResizeObserver(() => requestAnimationFrame(updateRailPill));
railRo.observe(railEl);
if (railBottomEl) railRo.observe(railBottomEl);
if (railPlaylistsWrap) railRo.observe(railPlaylistsWrap);
if (workspaceEl) {
  workspaceEl.addEventListener('transitionend', (e) => {
    if (e.propertyName === 'padding-bottom' || e.propertyName === 'padding') updateRailPill();
  });
}
window.addEventListener('resize', updateRailPill);

// --- Navigation ---
function switchView(name) {
  closeAddToPlMenu();
  closeTrackContextMenu();
  if (isZenMode && name !== 'web') setZenMode(false);
  if (isNowPlayingOpen) closeNowPlaying();
  if (isFlowWebOpen) closeFlowWeb();
  if (name !== 'artist' && name !== 'playlist' && name !== 'album') previousView = name;
  currentView = name;
  Object.entries(views).forEach(([k, el]) => el.classList.toggle('hidden', k !== name));
  railBtns.forEach(b => b.classList.toggle('active', b.dataset.view === name));
  logoBtn.classList.toggle('active', name === 'web');
  viewport.classList.toggle('no-scroll', name === 'web');
  viewport.scrollTop = 0;

  // Update active state on left-rail playlist tiles
  railPlaylistsWrap.querySelectorAll('.rail-pl-tile').forEach(t => {
    t.classList.toggle('active', name === 'playlist' && t.dataset.plId === activePlaylistId);
  });

  requestAnimationFrame(updateRailPill);
  requestAnimationFrame(syncAllCarouselNavs);

  if (webDeck) {
    webDeck.setActive(name === 'web');
    if (name === 'web') webDeck.setTrack(currentTrack ? { ...currentTrack, artwork: getTrackArtwork(currentTrack) } : null, FALLBACK_IMG);
  }
  if (name === 'collection') renderCollection();
  if (name === 'settings') {
    if (typeof refreshStorageAndToolsUI === 'function') refreshStorageAndToolsUI();
  }
  if (name === 'search') setTimeout(() => searchInput.focus(), 40);
}

railBtns.forEach(btn => btn.addEventListener('click', () => switchView(btn.dataset.view)));
logoBtn.addEventListener('click', () => switchView(currentView === 'web' ? 'home' : 'web'));
artistBackBtn.addEventListener('click', () => switchView(previousView));

function syncCarouselNavState(rowEl) {
  if (!rowEl || !rowEl.id) return;
  const maxScroll = Math.max(0, rowEl.scrollWidth - rowEl.clientWidth);
  const atStart = maxScroll <= 4 || rowEl.scrollLeft <= 2;
  const atEnd = maxScroll <= 4 || rowEl.scrollLeft >= maxScroll - 2;
  document.querySelectorAll(`.car-btn[data-target="${rowEl.id}"]`).forEach(btn => {
    const dir = Number(btn.dataset.dir);
    const edge = dir < 0 ? atStart : atEnd;
    btn.classList.toggle('is-edge', edge);
    btn.setAttribute('aria-disabled', edge ? 'true' : 'false');
  });
}

function bindCarouselNavFor(root = document) {
  const seenRows = new Set();
  root.querySelectorAll('.car-btn').forEach(btn => {
    if (!btn.dataset.carBtnBound) {
      btn.dataset.carBtnBound = '1';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (btn.classList.contains('is-edge')) return;
        const el = document.getElementById(btn.dataset.target);
        if (!el) return;
        const step = Math.max(360, Math.round(el.clientWidth * 0.72));
        el.scrollBy({ left: Number(btn.dataset.dir) * step, behavior: 'smooth' });
      });
    }
    const rowEl = document.getElementById(btn.dataset.target);
    if (rowEl && !seenRows.has(rowEl)) {
      seenRows.add(rowEl);
      if (!rowEl.dataset.carRowBound) {
        rowEl.dataset.carRowBound = '1';
        rowEl.addEventListener('scroll', () => syncCarouselNavState(rowEl), { passive: true });
        if (typeof MutationObserver === 'function') {
          const mo = new MutationObserver(() => requestAnimationFrame(() => syncCarouselNavState(rowEl)));
          mo.observe(rowEl, { childList: true });
        }
      }
      requestAnimationFrame(() => syncCarouselNavState(rowEl));
    }
  });
}

function syncAllCarouselNavs() {
  document.querySelectorAll('.h-scroll[id]').forEach(rowEl => syncCarouselNavState(rowEl));
}

bindCarouselNavFor(document);
window.addEventListener('resize', () => requestAnimationFrame(syncAllCarouselNavs), { passive: true });

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    if (!audio.paused && currentTrack) startProgressLoop();
  }
});

