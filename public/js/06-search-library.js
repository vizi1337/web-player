// --- Search ---
function addRecentSearch(q) {
  if (!q || /^https?:\/\//i.test(q)) return;
  recentSearches = [q, ...recentSearches.filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, 6);
  persistAllState();
  renderRecentSearches();
}

function renderRecentSearches() {
  recentChips.innerHTML = '';
  recentSearchesWrap.classList.toggle('hidden', !recentSearches.length);
  for (const q of recentSearches) {
    const btn = document.createElement('button');
    btn.className = 'q-chip glass-surface';
    btn.type = 'button';
    btn.textContent = q;
    btn.addEventListener('click', () => {
      searchInput.value = q;
      searchClear.classList.remove('hidden');
      performSearch(q);
    });
    recentChips.appendChild(btn);
  }
}

srcBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    currentSource = btn.dataset.source;
    srcBtns.forEach(b => b.classList.toggle('active', b === btn));
    if (searchInput.value.trim()) performSearch(searchInput.value.trim());
  });
});

let searchDebounce = null;
searchInput.addEventListener('input', () => {
  const val = searchInput.value.trim();
  searchClear.classList.toggle('hidden', !val);

  const isSpUrl = /open\.spotify\.com\/|spotify:/i.test(val);
  const isScUrl = /soundcloud\.com\//i.test(val);
  urlDetectBadge.classList.toggle('hidden', !(isSpUrl || isScUrl));
  if (isSpUrl) urlDetectBadge.innerHTML = SPOTIFY_ICO;
  else if (isScUrl) urlDetectBadge.innerHTML = SOUNDCLOUD_ICO;

  clearTimeout(searchDebounce);
  if (!val) {
    searchTopSplit.classList.add('hidden');
    searchArtistsWrap.classList.add('hidden');
    searchTracksWrap.classList.add('hidden');
    searchEmpty.classList.remove('hidden');
    return;
  }
  searchDebounce = setTimeout(() => performSearch(val), isSpUrl || isScUrl ? 120 : 420);
});

searchClear.addEventListener('click', () => {
  searchInput.value = '';
  searchClear.classList.add('hidden');
  urlDetectBadge.classList.add('hidden');
  searchTopSplit.classList.add('hidden');
  searchArtistsWrap.classList.add('hidden');
  searchTracksWrap.classList.add('hidden');
  searchEmpty.classList.remove('hidden');
  searchInput.focus();
});

document.querySelectorAll('.q-chip[data-q]').forEach(chip => {
  chip.addEventListener('click', () => {
    currentSource = chip.dataset.src;
    srcBtns.forEach(b => b.classList.toggle('active', b.dataset.source === currentSource));
    searchInput.value = chip.dataset.q;
    searchClear.classList.remove('hidden');
    performSearch(chip.dataset.q);
  });
});

searchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  clearTimeout(searchDebounce);
  const q = searchInput.value.trim();
  if (q) performSearch(q);
});

let searchSeq = 0;
async function performSearch(query) {
  const seq = ++searchSeq;
  showToast('', false, false, 'spin');
  searchEmpty.classList.add('hidden');

  try {
    if (currentSource === 'lyrics') {
      const res = await fetch(`/api/search-lyrics?q=${encodeURIComponent(query)}`);
      const data = await res.json();
      if (seq !== searchSeq) return;
      addRecentSearch(query);
      const tracks = data.tracks || [];
      searchTopSplit.classList.add('hidden');
      searchArtistsWrap.classList.add('hidden');
      searchTracksWrap.classList.toggle('hidden', !tracks.length);
      searchTracksTitle.textContent = tracks.length ? `Найдено по строчке (${tracks.length})` : 'По строчке ничего не найдено';
      if (tracks.length) renderTracksList(searchTracksList, tracks);
      showToast(tracks.length ? '' : 'Ничего не найдено по тексту');
      return;
    }

    const res = await fetch(`/api/search?q=${encodeURIComponent(query)}&source=${encodeURIComponent(currentSource)}`);
    const data = await res.json();
    if (seq !== searchSeq) return;
    if (!res.ok) throw new Error(data.error || 'Ошибка поиска');

    addRecentSearch(query);
    const artists = data.artists || [];
    const tracks = data.tracks || [];

    if (!data.resolvedUrl && (artists.length || tracks.length)) {
      searchTopSplit.classList.remove('hidden');
      const topArtist = artists[0];
      const topTrack = tracks[0];
      if (topArtist && topArtist.name.toLowerCase().includes(query.toLowerCase().split(' ')[0])) {
        topResultCard.innerHTML = `
          <img class="top-result-img round" src="${topArtist.avatar ? getCachedImgUrl(topArtist.avatar) : FALLBACK_IMG}" alt="" />
          <div class="top-result-title"></div>
          <div class="top-result-sub" style="display:flex;align-items:center;gap:6px;">${sourceIconHtml(topArtist.source)}<span>Артист</span></div>
          <div class="top-result-fab">${PLAY_SVG_14}</div>
        `;
        topResultCard.querySelector('.top-result-title').textContent = topArtist.name;
        topResultCard.onclick = () => openArtist(topArtist.id);
        topResultCard.oncontextmenu = (e) => openArtistContextMenu(e, {
          id: topArtist.id,
          artistId: topArtist.id,
          name: topArtist.name,
          avatar: topArtist.avatar || '',
          followers: topArtist.followers || 0,
          source: topArtist.source || 'spotify'
        });
      } else if (topTrack) {
        topResultCard.innerHTML = `
          <img class="top-result-img square" src="${getTrackArtwork(topTrack)}" alt="" />
          <div class="top-result-title"></div>
          <div class="top-result-sub" style="display:flex;align-items:center;gap:6px;">${sourceIconHtml(topTrack.source)}<span class="top-track-artist"></span></div>
          <div class="top-result-fab">${PLAY_SVG_14}</div>
        `;
        const topTitleEl = topResultCard.querySelector('.top-result-title');
        topTitleEl.textContent = topTrack.title;
        bindTrackHoverCard(topTitleEl, topTrack, { list: tracks, index: 0 });
        const topArtEl = topResultCard.querySelector('.top-track-artist');
        topArtEl.textContent = topTrack.artist;
        bindArtistHoverCard(topArtEl, { name: topTrack.artist, artistId: topTrack.artistId, source: topTrack.source, track: topTrack });
        topResultCard.onclick = () => {
          isWaveActive = false;
          queue = tracks;
          if (typeof sendTasteSignal === 'function') sendTasteSignal('search_pick', topTrack);
          if (typeof recordSessionMoodTrack === 'function') recordSessionMoodTrack(topTrack);
          playTrackAt(0);
        };
        topResultCard.oncontextmenu = (e) => {
          if (e.target.closest('.top-track-artist')) {
            openArtistContextMenu(e, { name: topTrack.artist, artistId: topTrack.artistId, source: topTrack.source, track: topTrack });
          } else {
            openTrackContextMenu(e, topTrack);
          }
        };
      }
      renderTracksList(searchTopTracks, tracks.slice(0, 4));
    } else {
      searchTopSplit.classList.add('hidden');
    }

    searchArtistsWrap.classList.toggle('hidden', !artists.length);
    if (artists.length) renderCircleArtists(searchArtistsRow, artists);

    const restTracks = data.resolvedUrl ? tracks : tracks.slice(4);
    searchTracksWrap.classList.toggle('hidden', !restTracks.length);
    searchTracksTitle.textContent = data.title ? `${data.title} (${tracks.length})` : 'Все треки';
    if (restTracks.length) renderTracksList(searchTracksList, restTracks);

    showToast(artists.length || tracks.length ? '' : 'Ничего не найдено');
  } catch (err) {
    if (seq === searchSeq) showToast(err.message, true);
  }
}

// --- Collection (Tracks + Liked Artists + Playlists) ---
const colTabsWrap = document.getElementById('colTabs');
const colTabsPill = document.getElementById('colTabsPill');

function updateColTabsPill(instant = false) {
  if (!colTabsWrap || !colTabsPill) return;
  const activeBtn = colTabsWrap.querySelector('.seg-btn.active');
  if (!activeBtn || activeBtn.offsetWidth === 0) return;
  if (instant) colTabsPill.style.transition = 'none';
  colTabsPill.style.width = `${activeBtn.offsetWidth}px`;
  colTabsPill.style.transform = `translate3d(${activeBtn.offsetLeft}px, 0, 0)`;
  colTabsPill.classList.add('is-ready');
  if (instant) {
    void colTabsPill.offsetWidth;
    colTabsPill.style.transition = '';
  }
}

if (typeof ResizeObserver === 'function' && colTabsWrap) {
  new ResizeObserver(() => updateColTabsPill(true)).observe(colTabsWrap);
}

function applyCollectionStagger(container, selector, maxItems = 18, stepMs = 18) {
  if (!container) return;
  const nodes = container.querySelectorAll(selector);
  const limit = Math.min(nodes.length, maxItems);
  for (let i = 0; i < limit; i++) {
    nodes[i].style.setProperty('--col-delay', `${i * stepMs}ms`);
    nodes[i].classList.add('col-stagger');
  }
}

colTabs.forEach(btn => {
  btn.addEventListener('click', () => {
    currentColTab = btn.dataset.colTab;
    colTabs.forEach(b => b.classList.toggle('active', b === btn));
    Object.entries(colPanes).forEach(([k, el]) => el.classList.toggle('hidden', k !== currentColTab));
    updateColTabsPill(false);
    renderCollection({ animate: true });
  });
});

colFilterInput.addEventListener('input', () => {
  if (currentView === 'collection' && currentColTab === 'tracks') renderCollection({ animate: false });
});

const COL_TAB_TITLES = {
  tracks: 'Любимое',
  artists: 'Артисты',
  playlists: 'Плейлисты',
  history: 'История',
  offline: 'Офлайн',
  local: 'Локальные файлы'
};

function renderCollection(opts = {}) {
  const animate = opts.animate !== false;
  if (colHeroTitle) colHeroTitle.textContent = COL_TAB_TITLES[currentColTab] || 'Любимое';
  const parts = [`${likedTracks.length} треков`];
  if (likedArtists.length) parts.push(`${likedArtists.length} арт.`);
  if (playlists.length) parts.push(`${playlists.length} плейл.`);
  colMeta.textContent = parts.join(' · ');

  colPlayAll.classList.toggle('hidden', !(currentColTab === 'tracks' && likedTracks.length > 0));
  requestAnimationFrame(() => updateColTabsPill(false));

  // 4. Recently Played History pane
  if (historyTracksList && historyEmpty) {
    historyEmpty.classList.toggle('hidden', recentlyPlayedList.length > 0);
    if (currentColTab === 'history') {
      renderTracksList(historyTracksList, recentlyPlayedList);
      if (animate) applyCollectionStagger(historyTracksList, '.track-row', 18, 16);
    }
  }

  // 5. Offline Tracks pane
  if (offlineTracksList && offlineEmpty && currentColTab === 'offline') {
    Promise.resolve(refreshOfflineTracks()).then(() => {
      if (animate) applyCollectionStagger(offlineTracksList, '.track-row', 18, 16);
    }).catch(() => {});
  }

  // 6. Local Audio Library pane
  if (localTracksList && localEmpty && currentColTab === 'local') {
    Promise.resolve(refreshLocalLibrary()).then(() => {
      if (animate) applyCollectionStagger(localTracksList, '.track-row', 18, 16);
    }).catch(() => {});
  }

  // 1. Tracks pane
  colFilterWrap.classList.toggle('hidden', likedTracks.length < 5);
  const f = (colFilterInput.value || '').trim().toLowerCase();
  const visibleTracks = f
    ? likedTracks.filter(t => (t.title || '').toLowerCase().includes(f) || (t.artist || '').toLowerCase().includes(f))
    : likedTracks;
  likedEmpty.classList.toggle('hidden', visibleTracks.length > 0);
  renderTracksList(likedTracksList, visibleTracks);
  if (animate && currentColTab === 'tracks') {
    applyCollectionStagger(likedTracksList, '.track-row', 18, 16);
  }

  // 2. Liked Artists pane
  likedArtistsEmpty.classList.toggle('hidden', likedArtists.length > 0);
  renderCircleArtists(likedArtistsGrid, likedArtists);
  if (animate && currentColTab === 'artists') {
    applyCollectionStagger(likedArtistsGrid, '.circle-card', 18, 22);
  }

  // 3. Playlists pane
  playlistsGrid.innerHTML = '';

  const newCard = document.createElement('div');
  newCard.className = 'pl-card pl-card-new';
  newCard.innerHTML = `
    <div class="pl-card-art-wrap">
      <div class="pl-card-art">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
          <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
        </svg>
      </div>
    </div>
    <div class="album-title">Новый плейлист</div>
    <div class="album-artist">Создать</div>
  `;
  newCard.addEventListener('click', () => openCreatePlaylistModal(null, 'create'));
  playlistsGrid.appendChild(newCard);

  const importCard = document.createElement('div');
  importCard.className = 'pl-card pl-card-import';
  importCard.innerHTML = `
    <div class="pl-card-art-wrap">
      <div class="pl-card-art">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 3v12"/><polyline points="7 10 12 15 17 10"/>
          <path d="M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2"/>
        </svg>
      </div>
    </div>
    <div class="album-title">Импорт</div>
    <div class="album-artist">Spotify · SoundCloud</div>
  `;
  importCard.addEventListener('click', () => openCreatePlaylistModal(null, 'import'));
  playlistsGrid.appendChild(importCard);

  for (const pl of getOrderedPlaylists()) {
    const covers = getPlaylistCovers(pl);
    const bloom = covers[0] ? `<img class="art-bloom" src="${covers[0]}" alt="" aria-hidden="true" loading="lazy" />` : '';
    const card = document.createElement('div');
    card.className = 'pl-card' + (pl.pinned ? ' is-pinned' : '');
    card.innerHTML = `
      <div class="pl-card-art-wrap">
        ${bloom}
        <div class="pl-card-art">${buildPlaylistArtHtml(pl, false)}</div>
        <div class="card-play-fab">${PLAY_SVG_14}</div>
      </div>
      <div class="album-title"></div>
      <div class="album-artist"></div>
    `;
    card.querySelector('.album-title').textContent = pl.name;
    card.querySelector('.album-artist').textContent = `${pl.tracks.length} треков${pl.pinned ? ' · Закреплён' : ''}`;
    card.querySelector('.card-play-fab').addEventListener('click', (e) => {
      e.stopPropagation();
      if (pl.tracks.length) { isWaveActive = false; queue = [...pl.tracks]; playTrackAt(0); }
    });
    card.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); togglePinPlaylist(pl.id); });
    card.addEventListener('click', () => openPlaylist(pl.id));
    playlistsGrid.appendChild(card);
  }
  if (animate && currentColTab === 'playlists') {
    applyCollectionStagger(playlistsGrid, '.pl-card', 18, 22);
  }
}

colPlayAll.addEventListener('click', () => {
  if (likedTracks.length) { isWaveActive = false; queue = [...likedTracks]; playTrackAt(0); }
});

// --- Artist View ---
async function openArtist(artistId) {
  if (!artistId) return;
  showToast('', false, false, 'spin');
  try {
    const res = await fetch(`/api/artist?id=${encodeURIComponent(artistId)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Ошибка загрузки артиста');
    showToast('');
    switchView('artist');

    const a = data.artist;
    currentArtistObj = a;
    const aImg = a.avatar ? getCachedImgUrl(a.avatar) : FALLBACK_IMG;
    artistAvatar.src = aImg;
    artistAvatarBloom.src = aImg;
    artistName.textContent = a.name;
    artistBadge.innerHTML = `${sourceIconHtml(a.source)}<span>Артист</span>`;
    artistStats.textContent = a.followers
      ? `${a.followers.toLocaleString('ru-RU')} слушателей · ${data.tracks.length} треков`
      : `${data.tracks.length} треков`;
    artistLikeBtn.classList.toggle('liked', isArtistLiked(a.id));
    artistBanBtn?.classList.toggle('is-banned', isArtistBlacklisted(a));
    if (artistAltBtn) {
      artistAltBtn.classList.add('hidden');
      artistAltBtn.onclick = null;
      const fromSrc = a.source === 'soundcloud' ? 'soundcloud' : 'spotify';
      fetch(`/api/artist-alt?name=${encodeURIComponent(a.name)}&from=${encodeURIComponent(fromSrc)}`)
        .then(r => r.ok ? r.json() : null)
        .then(altData => {
          if (!altData?.alt || currentArtistObj?.id !== a.id) return;
          const alt = altData.alt;
          const targetLabel = alt.source === 'soundcloud' ? 'SoundCloud' : 'Spotify';
          artistAltBtn.innerHTML = `${sourceIconHtml(alt.source)}<span>${targetLabel}</span>`;
          artistAltBtn.onclick = () => openArtist(alt.id);
          artistAltBtn.classList.remove('hidden');
        })
        .catch(() => {});
    }

    renderTracksList(artistTracksList, data.tracks || []);
    artistPlayAll.onclick = () => {
      if (data.tracks?.length) { isWaveActive = false; queue = data.tracks; playTrackAt(0); }
    };

    // Artist Discography ("Альбомы и синглы")
    if (artistAlbumsWrap && artistAlbumsRow) {
      const albums = Array.isArray(data.albums) ? data.albums : [];
      artistAlbumsWrap.classList.toggle('hidden', !albums.length);
      artistAlbumsRow.innerHTML = '';
      albums.forEach((alb) => {
        const cover = alb.cover ? getCachedImgUrl(alb.cover) : FALLBACK_IMG;
        const card = document.createElement('div');
        card.className = 'album-card';
        const typeLabel = alb.type === 'single' ? 'Сингл' : (alb.type === 'ep' ? 'EP' : 'Альбом');
        card.innerHTML = `
          <div class="album-art-wrap">
            <img class="art-bloom" src="${cover}" alt="" aria-hidden="true" decoding="async" loading="lazy" />
            <img class="album-art-sharp" src="${cover}" alt="" decoding="async" loading="lazy" />
            <div class="card-play-fab">${PLAY_SVG_14}</div>
          </div>
          <div class="album-title"></div>
          <div class="album-year-sub"></div>
        `;
        card.querySelector('.album-title').textContent = alb.title;
        card.querySelector('.album-year-sub').textContent = alb.year ? `${alb.year} · ${typeLabel}` : typeLabel;
        card.addEventListener('click', () => openAlbum(alb.id));
        artistAlbumsRow.appendChild(card);
      });
    }
  } catch (err) {
    showToast(err.message, true);
  }
}

async function openAlbum(albumId) {
  if (!albumId) return;
  showToast('', false, false, 'spin');
  try {
    const res = await fetch(`/api/album?id=${encodeURIComponent(albumId)}`);
    const data = await res.json();
    if (!res.ok || !data.album) throw new Error(data.error || 'Альбом не найден');
    showToast('');
    switchView('album');

    const alb = data.album;
    const cov = alb.cover ? getCachedImgUrl(alb.cover) : FALLBACK_IMG;
    albumCover.src = cov;
    albumCoverBloom.src = cov;
    albumTitle.textContent = alb.title;
    albumBadge.innerHTML = `<span>${alb.type === 'single' ? 'Сингл' : (alb.type === 'ep' ? 'EP' : 'Альбом')}</span>`;
    const metaParts = [alb.artist, alb.year, `${(data.tracks || []).length} треков`].filter(Boolean);
    albumMeta.textContent = metaParts.join(' · ');

    renderTracksList(albumTracksList, data.tracks || []);
    albumPlayAll.onclick = () => {
      if (data.tracks?.length) { isWaveActive = false; queue = [...data.tracks]; playTrackAt(0); }
    };
    albumShuffleBtn.onclick = () => {
      if (data.tracks?.length) {
        isWaveActive = false;
        queue = [...data.tracks].sort(() => Math.random() - 0.5);
        playTrackAt(0);
      }
    };
  } catch (err) {
    showToast(err.message, true);
  }
}
albumBackBtn?.addEventListener('click', () => switchView(currentArtistObj ? 'artist' : (previousView || 'home')));

// --- Pro Queue (Deferred when hidden + DocumentFragment + Drag-and-Drop Reorder) ---
let queueDragFromIdx = null;
queueList?.addEventListener('scroll', () => { hideArtistHoverCard(true); hideTrackHoverCard(true); }, { passive: true });

function renderQueue() {
  if (flowWeb && isFlowWebOpen) flowWeb.update(queue, currentIndex);
  if (!queueDrawer || queueDrawer.classList.contains('hidden')) return;
  queueList.innerHTML = '';
  const frag = document.createDocumentFragment();
  // Render a generous window around currentIndex so 400+ track queues stay instant
  const winStart = Math.max(0, currentIndex - 30);
  const winEnd = Math.min(queue.length, Math.max(currentIndex + 90, 120));

  for (let idx = winStart; idx < winEnd; idx++) {
    const t = queue[idx];
    if (!t) continue;
    const item = document.createElement('div');
    item.className = 'queue-item' + (idx === currentIndex ? ' active' : '');
    item.draggable = true;
    item.innerHTML = `
      <img src="${getTrackArtwork(t)}" alt="" loading="lazy" decoding="async" />
      <div class="queue-item-meta">
        <div class="queue-item-title"></div>
        <div class="queue-item-artist"></div>
      </div>
      <button class="queue-item-rm" type="button">${REMOVE_SVG_13}</button>
    `;
    const qTitleEl = item.querySelector('.queue-item-title');
    qTitleEl.textContent = t.title;
    bindTrackHoverCard(qTitleEl, t, { list: queue, index: idx });
    const qArtEl = item.querySelector('.queue-item-artist');
    qArtEl.textContent = t.artist;
    bindArtistHoverCard(qArtEl, { name: t.artist, artistId: t.artistId, source: t.source, track: t });
    item.querySelector('.queue-item-rm').addEventListener('click', (e) => {
      e.stopPropagation();
      if (idx === currentIndex) {
        queue.splice(idx, 1);
        if (queue.length) playTrackAt(Math.min(idx, queue.length - 1));
        else { currentIndex = -1; audio.pause(); renderQueue(); }
      } else {
        const [removed] = queue.splice(idx, 1);
        if (idx < currentIndex) currentIndex -= 1;
        if (removed && getStandbyDeck().trackId === removed.id) clearDeck(getStandbyDeck());
        renderQueue();
        scheduleUpcomingPrefetch();
      }
    });
    item.addEventListener('dragstart', (e) => {
      queueDragFromIdx = idx;
      item.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
    });
    item.addEventListener('dragend', () => {
      queueDragFromIdx = null;
      item.classList.remove('dragging');
      queueList.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
    });
    item.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (queueDragFromIdx !== null && queueDragFromIdx !== idx) item.classList.add('drag-over');
    });
    item.addEventListener('dragleave', () => item.classList.remove('drag-over'));
    item.addEventListener('drop', (e) => {
      e.preventDefault();
      item.classList.remove('drag-over');
      if (queueDragFromIdx === null || queueDragFromIdx === idx) return;
      const from = queueDragFromIdx;
      const [moved] = queue.splice(from, 1);
      const target = from < idx ? idx - 1 : idx;
      queue.splice(target, 0, moved);
      if (currentIndex === from) currentIndex = target;
      else if (from < currentIndex && target >= currentIndex) currentIndex -= 1;
      else if (from > currentIndex && target <= currentIndex) currentIndex += 1;
      clearDeck(getStandbyDeck());
      renderQueue();
      scheduleUpcomingPrefetch();
    });
    item.addEventListener('click', () => playTrackAt(idx));
    item.addEventListener('contextmenu', (e) => {
      if (e.target.closest('.queue-item-artist')) return;
      openTrackContextMenu(e, t);
    });
    frag.appendChild(item);
  }
  queueList.appendChild(frag);
}

queueClearBtn?.addEventListener('click', () => {
  if (!queue.length) return;
  if (currentTrack && currentIndex >= 0) {
    queue = [currentTrack];
    currentIndex = 0;
  } else {
    queue = [];
    currentIndex = -1;
  }
  clearDeck(getStandbyDeck());
  renderQueue();
  syncFlowWebUI();
  showToast('Очередь очищена', false, true, 'check');
});

function playNextInQueue(track) {
  if (!track || !track.id) return;
  if (!queue.length || currentIndex < 0) {
    isWaveActive = false;
    queue = [track];
    playTrackAt(0);
    return;
  }
  const insertAt = currentIndex + 1;
  queue.splice(insertAt, 0, track);
  clearDeck(getStandbyDeck());
  renderQueue();
  scheduleUpcomingPrefetch();
  showToast('Играет следующим', false, true, 'check');
}

function addToQueueEnd(track) {
  if (!track || !track.id) return;
  if (!queue.length || currentIndex < 0) {
    isWaveActive = false;
    queue = [track];
    playTrackAt(0);
    return;
  }
  queue.push(track);
  renderQueue();
  scheduleUpcomingPrefetch();
  showToast('Добавлено в очередь', false, true, 'check');
}

// --- Track Right-Click Context Menu (Play Next, Add to Queue, Silk, Offline, Playlist, Blacklist) ---
function closeTrackContextMenu() {
  trackCtxMenu?.classList.add('hidden');
}

function isTrackOffline(trackId) {
  return offlineTracksListData.some(t => t.id === trackId);
}

async function toggleOfflineTrack(track) {
  if (!track || !track.id) return;
  if (isTrackOffline(track.id)) {
    await fetch('/api/offline/remove', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: track.id })
    }).catch(() => {});
    offlineTracksListData = offlineTracksListData.filter(t => t.id !== track.id);
    if (currentView === 'collection' && currentColTab === 'offline') refreshOfflineTracks();
    showToast('Удалено из офлайна', false, true, 'trash');
    return;
  }
  showToast('Сохраняем офлайн...', false, false, 'spin');
  try {
    const res = await fetch('/api/offline/save', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ track })
    });
    const d = await res.json();
    if (!res.ok) throw new Error(d.error || 'Ошибка сохранения');
    await refreshOfflineTracks();
    showToast(`«${track.title}» сохранён офлайн`, false, true, 'check');
  } catch (err) {
    showToast(err.message || 'Ошибка офлайн-кэша', true);
  }
}

const CTX_ICONS = {
  playNext: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 4 16 12 6 20 6 4"/><line x1="19" y1="5" x2="19" y2="19"/></svg>',
  queueAdd: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="7" x2="14" y2="7"/><line x1="4" y1="12" x2="14" y2="12"/><line x1="4" y1="17" x2="10" y2="17"/><line x1="18" y1="13" x2="18" y2="19"/><line x1="15" y1="16" x2="21" y2="16"/></svg>',
  dismiss: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>',
  offline: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><polyline points="7.5 11.5 12 16 16.5 11.5"/><path d="M5 19.5h14"/></svg>',
  offlineOk: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="8.5 12.2 11 14.7 15.8 9.8"/></svg>',
  playlist: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3.5"/><line x1="12" y1="8.5" x2="12" y2="15.5"/><line x1="8.5" y1="12" x2="15.5" y2="12"/></svg>',
  banTrack: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="6.3" y1="6.3" x2="17.7" y2="17.7"/></svg>',
  banArtist: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="8" r="3.5"/><path d="M3.5 19.5a6.5 6.5 0 0 1 11.2-4.4"/><line x1="16" y1="15" x2="21" y2="20"/><line x1="21" y1="15" x2="16" y2="20"/></svg>'
};

function openTrackContextMenu(e, track, opts = {}) {
  if (!trackCtxMenu || !track) return;
  e.preventDefault();
  e.stopPropagation();
  hideArtistHoverCard(true);
  hideTrackHoverCard(true);
  closeAddToPlMenu();
  closePlMoreMenu();

  const cached = isTrackOffline(track.id);
  const trackBanned = bannedTrackIdSet.has(track.id);
  const artistBanned = Boolean(track.artist && isArtistBlacklisted(track.artist, track.artistId));
  const clickPos = { x: e.clientX, y: e.clientY };

  const actions = [
    { label: 'Играть следующим', icon: CTX_ICONS.playNext, fn: () => playNextInQueue(track) },
    { label: 'Добавить в очередь', icon: CTX_ICONS.queueAdd, fn: () => addToQueueEnd(track) }
  ];
  if (typeof opts.onDismiss === 'function') {
    actions.push({ label: 'Убрать из волны', icon: CTX_ICONS.dismiss, fn: () => opts.onDismiss() });
  }
  actions.push(
    { sep: true },
    { label: 'Silk по этому треку', icon: SILK_SVG_14, fn: () => startSilkFromTrack(track) },
    { label: cached ? 'Удалить из офлайна' : 'Сохранить офлайн', icon: cached ? CTX_ICONS.offlineOk : CTX_ICONS.offline, active: cached, fn: () => toggleOfflineTrack(track) },
    { label: 'Добавить в плейлист', icon: CTX_ICONS.playlist, fn: () => openAddToPlaylistMenu(track, null, clickPos) },
    { sep: true },
    { label: trackBanned ? 'Убрать трек из ЧС' : 'В ЧС трек', icon: CTX_ICONS.banTrack, danger: !trackBanned, active: trackBanned, fn: () => toggleTrackBlacklist(track) }
  );
  if (track.artist) {
    actions.push({
      label: artistBanned ? 'Убрать артиста из ЧС' : 'В ЧС артиста',
      icon: CTX_ICONS.banArtist,
      danger: !artistBanned,
      active: artistBanned,
      fn: () => toggleArtistBlacklist({ id: track.artistId || '', name: track.artist, source: track.source || 'spotify', avatar: '' })
    });
  }

  trackCtxMenu.innerHTML = '';

  // Compact track info header
  const head = document.createElement('div');
  head.className = 'tcm-head';
  const durStr = track.duration ? formatTime(track.duration) : '';
  head.innerHTML = `
    <img class="tcm-cover" src="${getTrackArtwork(track)}" alt="" />
    <div class="tcm-meta">
      <div class="tcm-title"></div>
      <div class="tcm-sub">
        ${sourceIconHtml(track.source)}
        <button type="button" class="tcm-artist-link"></button>
        ${durStr ? `<span class="tcm-dot">·</span><span class="tcm-dur">${durStr}</span>` : ''}
        ${cached ? '<span class="tcm-offline-dot"></span>' : ''}
      </div>
    </div>
  `;
  head.querySelector('.tcm-title').textContent = track.title || 'Без названия';
  const artBtn = head.querySelector('.tcm-artist-link');
  artBtn.textContent = track.artist || '';
  artBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    closeTrackContextMenu();
    if (track.artist) {
      showArtistHoverCard(null, { name: track.artist, artistId: track.artistId, source: track.source, track }, { x: clickPos.x, y: clickPos.y, pinned: true });
    }
  });
  trackCtxMenu.appendChild(head);

  const headSep = document.createElement('div');
  headSep.className = 'pl-pop-sep';
  trackCtxMenu.appendChild(headSep);

  for (const act of actions) {
    if (act.sep) {
      const sep = document.createElement('div');
      sep.className = 'pl-pop-sep';
      trackCtxMenu.appendChild(sep);
      continue;
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pl-pop-item' + (act.danger ? ' danger' : '') + (act.active ? ' is-active' : '');
    btn.innerHTML = `<span class="tcm-ico">${act.icon || ''}</span><span class="pl-pop-name"></span>`;
    btn.querySelector('.pl-pop-name').textContent = act.label;
    btn.addEventListener('click', () => {
      closeTrackContextMenu();
      act.fn();
    });
    trackCtxMenu.appendChild(btn);
  }

  trackCtxMenu.classList.remove('hidden');
  const mw = trackCtxMenu.offsetWidth || 248;
  const mh = trackCtxMenu.offsetHeight || 340;
  const left = Math.min(window.innerWidth - mw - 12, Math.max(12, e.clientX));
  const top = Math.min(window.innerHeight - mh - 12, Math.max(12, e.clientY));
  trackCtxMenu.style.left = `${left}px`;
  trackCtxMenu.style.top = `${top}px`;
}

document.addEventListener('click', (e) => {
  if (trackCtxMenu && !trackCtxMenu.classList.contains('hidden') && !trackCtxMenu.contains(e.target)) {
    closeTrackContextMenu();
  }
  if (artistHoverCard && !artistHoverCard.classList.contains('hidden') && !artistHoverCard.contains(e.target)) {
    hideArtistHoverCard(true);
  }
  if (trackHoverCard && !trackHoverCard.classList.contains('hidden') && !trackHoverCard.contains(e.target)) {
    hideTrackHoverCard(true);
  }
  if (npShaderDock && npShaderDock.classList.contains('is-open') && !npShaderDock.contains(e.target)) {
    setNpShaderOpen(false);
  }
});

// --- Offline & Local Audio Library ---
async function refreshOfflineTracks() {
  try {
    const res = await fetch('/api/offline/list');
    const d = await res.json();
    offlineTracksListData = Array.isArray(d.tracks) ? d.tracks : [];
    if (offlineTracksList && offlineEmpty) {
      offlineEmpty.classList.toggle('hidden', offlineTracksListData.length > 0);
      renderTracksList(offlineTracksList, offlineTracksListData);
    }
  } catch {}
}

async function refreshLocalLibrary() {
  try {
    const res = await fetch('/api/local/list');
    const d = await res.json();
    localTracksData = Array.isArray(d.tracks) ? d.tracks : [];
    localFoldersData = Array.isArray(d.folders) ? d.folders : [];
    if (localFoldersChips) {
      localFoldersChips.innerHTML = '';
      for (const fp of localFoldersData) {
        const chip = document.createElement('span');
        chip.className = 'local-folder-chip';
        chip.innerHTML = `<span></span><button type="button">${REMOVE_SVG_13}</button>`;
        chip.querySelector('span').textContent = fp;
        chip.querySelector('button').addEventListener('click', async () => {
          await fetch('/api/local/remove-folder', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ folderPath: fp })
          }).catch(() => {});
          refreshLocalLibrary();
        });
        localFoldersChips.appendChild(chip);
      }
    }
    if (localTracksList && localEmpty) {
      localEmpty.classList.toggle('hidden', localTracksData.length > 0);
      renderTracksList(localTracksList, localTracksData);
    }
  } catch {}
}

localAddFolderBtn?.addEventListener('click', async () => {
  const folderPath = (localFolderInput?.value || '').trim();
  if (!folderPath) return;
  try {
    const res = await fetch('/api/local/add-folder', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folderPath })
    });
    const d = await res.json();
    if (!res.ok) throw new Error(d.error || 'Папка не найдена');
    localFolderInput.value = '';
    showToast(`Найдено треков: ${(d.tracks || []).length}`, false, true, 'check');
    refreshLocalLibrary();
  } catch (err) {
    showToast(err.message, true);
  }
});

localUploadBtn?.addEventListener('click', () => {
  if (localAudioInput) { localAudioInput.value = ''; localAudioInput.click(); }
});
localAudioInput?.addEventListener('change', async () => {
  const files = Array.from(localAudioInput.files || []);
  if (!files.length) return;
  showToast('Загружаем аудио...', false, false, 'spin');
  try {
    for (const file of files) {
      const b64 = await new Promise((resolve, reject) => {
        const rd = new FileReader();
        rd.onload = () => resolve(String(rd.result || ''));
        rd.onerror = reject;
        rd.readAsDataURL(file);
      });
      await fetch('/api/local/upload', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: file.name, dataBase64: b64 })
      });
    }
    showToast(`Добавлено файлов: ${files.length}`, false, true, 'check');
    refreshLocalLibrary();
  } catch {
    showToast('Ошибка загрузки аудио', true);
  }
});

