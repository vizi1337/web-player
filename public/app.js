// --- Stage 3: Live Lyrics Russian Translation Toggle ---
let lyricsTrEnabled = false;
webLyricsTrBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  lyricsTrEnabled = !lyricsTrEnabled;
  webLyricsTrBtn.classList.toggle('active', lyricsTrEnabled);
  if (webDeck) webDeck.setTranslationEnabled(lyricsTrEnabled);
  showToast(lyricsTrEnabled ? 'Перевод текста включён' : 'Перевод скрыт', false, true, 'check');
});

// --- Stage 3: Safe Clean Swap 1-Click Revert (returns to original SoundCloud at same timestamp) ---
swapBadge?.addEventListener('click', async () => {
  if (!currentTrack || !currentTrack.id) return;
  const t = currentTrack;
  const pos = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
  const wasPaused = audio.paused;
  if (!swapDisabledIds.includes(t.id)) {
    swapDisabledIds.push(t.id);
    if (swapDisabledIds.length > 300) swapDisabledIds.shift();
    persistAllState(true);
  }
  swapBadge.classList.add('hidden');
  showToast('Возвращаем оригинал SoundCloud...', false, false, 'spin');
  try {
    await loadTrackOnActiveDeck(t, false, { startAtSec: pos > 1 ? pos : 0, autoplay: !wasPaused });
    showToast('Воспроизводится оригинал SC', false, true, 'check');
  } catch {
    showToast('Не удалось загрузить оригинал SC', true);
  }
});

// --- Stage 3: Playlist Duplicate & Reupload Audit Modal ---
let pendingAuditPlId = null;
let pendingAuditData = null;

function closePlCleanModal() {
  plCleanModal?.classList.add('hidden');
  pendingAuditPlId = null;
  pendingAuditData = null;
}

plCleanCloseBtn?.addEventListener('click', closePlCleanModal);
plCleanModal?.addEventListener('click', (e) => { if (e.target === plCleanModal) closePlCleanModal(); });

async function runPlaylistAudit() {
  const pl = playlists.find(p => p.id === activePlaylistId);
  if (!pl || !pl.tracks?.length) return showToast('Плейлист пуст', true);
  showToast('Анализируем дубликаты и резаливы...', false, false, 'spin');
  try {
    const res = await fetch('/api/playlist/audit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tracks: pl.tracks })
    });
    const data = await res.json();
    showToast('');
    const dups = Array.isArray(data.duplicates) ? data.duplicates : [];
    const upgs = Array.isArray(data.upgrades) ? data.upgrades : [];
    if (!dups.length && !upgs.length) {
      showToast('Плейлист чист — дублей и резаливов не найдено', false, true, 'check');
      return;
    }
    pendingAuditPlId = pl.id;
    pendingAuditData = { dups, upgs };
    plCleanBody.innerHTML = '';

    if (dups.length) {
      const h = document.createElement('div');
      h.className = 'audit-sec-title';
      h.textContent = `Дубликаты к удалению (${dups.length})`;
      plCleanBody.appendChild(h);
      dups.forEach((d, i) => {
        const row = document.createElement('label');
        row.className = 'audit-row';
        row.innerHTML = `
          <input type="checkbox" checked data-audit-dup="${i}" />
          <div class="audit-row-text">
            <div class="audit-row-title"></div>
            <div class="audit-row-sub"></div>
          </div>
          <span class="audit-tag">Дубликат</span>
        `;
        row.querySelector('.audit-row-title').textContent = d.track?.title || 'Трек';
        row.querySelector('.audit-row-sub').textContent = `${d.track?.artist || ''} · позиция #${d.index + 1}`;
        plCleanBody.appendChild(row);
      });
    }

    if (upgs.length) {
      const h = document.createElement('div');
      h.className = 'audit-sec-title';
      h.textContent = `Замена SC-резаливов на студийный оригинал (${upgs.length})`;
      plCleanBody.appendChild(h);
      upgs.forEach((u, i) => {
        const row = document.createElement('label');
        row.className = 'audit-row';
        row.innerHTML = `
          <input type="checkbox" checked data-audit-upg="${i}" />
          <div class="audit-row-text">
            <div class="audit-row-title"></div>
            <div class="audit-row-sub"></div>
          </div>
          <span class="audit-tag">Studio</span>
        `;
        row.querySelector('.audit-row-title').textContent = `${u.original?.title} → ${u.replacement?.title}`;
        row.querySelector('.audit-row-sub').textContent = `${u.original?.artist} → ${u.replacement?.artist} (${formatTime(u.replacement?.duration)})`;
        plCleanBody.appendChild(row);
      });
    }

    plCleanModal.classList.remove('hidden');
  } catch {
    showToast('Ошибка проверки плейлиста', true);
  }
}

plCleanApplyBtn?.addEventListener('click', () => {
  const pl = playlists.find(p => p.id === pendingAuditPlId);
  if (!pl || !pendingAuditData) return closePlCleanModal();
  const checkedDups = new Set(
    [...plCleanBody.querySelectorAll('input[data-audit-dup]:checked')]
      .map(el => pendingAuditData.dups[Number(el.dataset.auditDup)]?.index)
      .filter(n => Number.isInteger(n))
  );
  const checkedUpgs = new Map();
  [...plCleanBody.querySelectorAll('input[data-audit-upg]:checked')].forEach(el => {
    const u = pendingAuditData.upgs[Number(el.dataset.auditUpg)];
    if (u && Number.isInteger(u.index) && u.replacement) checkedUpgs.set(u.index, u.replacement);
  });

  const nextTracks = [];
  pl.tracks.forEach((t, idx) => {
    if (checkedDups.has(idx)) return;
    nextTracks.push(checkedUpgs.has(idx) ? checkedUpgs.get(idx) : t);
  });
  pl.tracks = nextTracks;
  persistAllState(true);
  renderRailPlaylists();
  if (currentView === 'playlist' && activePlaylistId === pl.id) renderActivePlaylist();
  if (currentView === 'collection') renderCollection();
  closePlCleanModal();
  showToast(`Удалено дублей: ${checkedDups.size}, заменено: ${checkedUpgs.size}`, false, true, 'check');
});

// --- Stage 4: WEB Wrapped Stats Modal (Week / Month / Year) ---
let currentWrappedRange = 'month';

function closeWrappedModal() {
  wrappedModal?.classList.add('hidden');
}

async function renderWrappedModal(range = currentWrappedRange) {
  currentWrappedRange = range;
  wrappedRangeSeg?.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b.dataset.range === range));
  if (!wrappedBody) return;
  wrappedBody.innerHTML = '<div class="search-empty"><p class="search-hint">Собираем статистику...</p></div>';
  try {
    const res = await fetch(`/api/wrapped?range=${encodeURIComponent(range)}`);
    const d = await res.json();
    const rangeName = range === 'week' ? 'за последние 7 дней' : (range === 'year' ? 'за последний год' : 'за последние 30 дней');
    if (wrappedSub) wrappedSub.textContent = `Активность ${rangeName}`;

    const hrs = Math.floor((d.totalMinutes || 0) / 60);
    const mins = (d.totalMinutes || 0) % 60;
    const timeLabel = hrs > 0 ? `${hrs} ч ${mins} м` : `${mins} мин`;
    const skippedLabel = d.mostSkippedArtist ? `${d.mostSkippedArtist.name} (${d.mostSkippedArtist.count})` : '—';

    const maxH = Math.max(1, ...(d.hourBuckets || [1]));
    const barsHtml = (d.hourBuckets || new Array(24).fill(0)).map((cnt, h) => {
      const pct = Math.max(6, Math.round((cnt / maxH) * 100));
      return `<span class="wrapped-hbar ${h === d.favoriteHour && cnt > 0 ? 'is-peak' : ''}" style="height:${pct}%"></span>`;
    }).join('');

    const tracksHtml = (d.topTracks || []).length
      ? d.topTracks.map((t, i) => `
          <div class="wrapped-list-item">
            <span class="wrapped-rank">${i + 1}</span>
            <img class="wrapped-thumb" src="${t.artwork ? getCachedImgUrl(t.artwork) : FALLBACK_IMG}" alt="" />
            <div class="wrapped-item-meta">
              <div class="wrapped-item-title">${String(t.title || '').replace(/</g, '&lt;')}</div>
              <div class="wrapped-item-sub">${String(t.artist || '').replace(/</g, '&lt;')}</div>
            </div>
            <span class="wrapped-count">${t.count}×</span>
          </div>
        `).join('')
      : '<div class="modal-sub">Пока мало прослушиваний за этот период</div>';

    const artistsHtml = (d.topArtists || []).length
      ? d.topArtists.map((a, i) => `
          <div class="wrapped-list-item">
            <span class="wrapped-rank">${i + 1}</span>
            <img class="wrapped-thumb round" src="${a.artwork ? getCachedImgUrl(a.artwork) : FALLBACK_IMG}" alt="" />
            <div class="wrapped-item-meta">
              <div class="wrapped-item-title">${String(a.name || '').replace(/</g, '&lt;')}</div>
              <div class="wrapped-item-sub">Артист</div>
            </div>
            <span class="wrapped-count">${a.count}×</span>
          </div>
        `).join('')
      : '<div class="modal-sub">Пока нет топ-артистов за этот период</div>';

    wrappedBody.innerHTML = `
      <div class="wrapped-kpis">
        <div class="wrapped-kpi"><div class="wrapped-kpi-val">${timeLabel}</div><div class="wrapped-kpi-lbl">Время с музыкой</div></div>
        <div class="wrapped-kpi"><div class="wrapped-kpi-val">${d.playsCount || 0}</div><div class="wrapped-kpi-lbl">Прослушиваний</div></div>
        <div class="wrapped-kpi"><div class="wrapped-kpi-val">${d.favoriteHourLabel || '—'}</div><div class="wrapped-kpi-lbl">Пиковый час</div></div>
        <div class="wrapped-kpi"><div class="wrapped-kpi-val" style="font-size:15px;">${skippedLabel.replace(/</g, '&lt;')}</div><div class="wrapped-kpi-lbl">Чаще всех в скип</div></div>
      </div>
      <div>
        <div class="audit-sec-title">Активность по часам (00:00 → 23:00)</div>
        <div class="wrapped-hours-bars">${barsHtml}</div>
      </div>
      <div class="wrapped-cols">
        <div class="wrapped-col-box">
          <div class="audit-sec-title">Топ треков</div>
          ${tracksHtml}
        </div>
        <div class="wrapped-col-box">
          <div class="audit-sec-title">Топ артистов</div>
          ${artistsHtml}
        </div>
      </div>
    `;
  } catch {
    wrappedBody.innerHTML = '<div class="search-empty"><p class="search-hint">Не удалось загрузить статистику</p></div>';
  }
}

wrappedOpenBtn?.addEventListener('click', () => {
  wrappedModal?.classList.remove('hidden');
  renderWrappedModal(currentWrappedRange);
});
wrappedCloseBtn?.addEventListener('click', closeWrappedModal);
wrappedModal?.addEventListener('click', (e) => { if (e.target === wrappedModal) closeWrappedModal(); });
wrappedRangeSeg?.querySelectorAll('.seg-btn').forEach(btn => {
  btn.addEventListener('click', () => renderWrappedModal(btn.dataset.range || 'month'));
});

// --- Stage 4: Friend Sharing (Compact WEBPL1 Code + .webpl File Export/Import + Canvas PNG Lyric Card) ---
async function shareActivePlaylistCode() {
  const pl = playlists.find(p => p.id === activePlaylistId);
  if (!pl || !pl.tracks?.length) return showToast('Плейлист пуст', true);
  try {
    const res = await fetch('/api/playlist/encode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playlist: pl })
    });
    const d = await res.json();
    if (!res.ok || !d.code) throw new Error('Ошибка генерации кода');
    await navigator.clipboard.writeText(d.code);
    showToast('Код плейлиста скопирован в буфер', false, true, 'check');
  } catch {
    showToast('Не удалось скопировать код', true);
  }
}

async function exportActivePlaylistWebpl() {
  const pl = playlists.find(p => p.id === activePlaylistId);
  if (!pl) return;
  let coverDataUrl = null;
  if (pl.customCover) {
    try {
      const r = await fetch(pl.customCover);
      const blob = await r.blob();
      coverDataUrl = await new Promise((resolve) => {
        const rd = new FileReader();
        rd.onload = () => resolve(String(rd.result || ''));
        rd.onerror = () => resolve(null);
        rd.readAsDataURL(blob);
      });
    } catch {}
  }
  const payload = {
    format: 'webpl',
    version: 1,
    exportedAt: Date.now(),
    name: pl.name,
    coverDataUrl,
    tracks: pl.tracks || []
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const safeName = (pl.name || 'playlist').replace(/[<>:"/\\|?*]+/g, '_').slice(0, 40);
  a.download = `${safeName}.webpl`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  showToast(`Сохранён ${safeName}.webpl`, false, true, 'check');
}

plImportWebplBtn?.addEventListener('click', () => {
  if (plImportWebplInput) { plImportWebplInput.value = ''; plImportWebplInput.click(); }
});
plImportWebplInput?.addEventListener('change', async () => {
  const file = plImportWebplInput.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    if (!Array.isArray(data.tracks)) throw new Error('Некорректный .webpl файл');
    let uploadedCover = null;
    if (data.coverDataUrl && data.coverDataUrl.startsWith('data:image/')) {
      try {
        const cr = await fetch('/api/upload-cover', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dataUrl: data.coverDataUrl, fileName: 'cover.png' })
        });
        const cj = await cr.json();
        if (cr.ok && cj.url) uploadedCover = cj.url;
      } catch {}
    }
    const pl = {
      id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: String(data.name || file.name.replace(/\.webpl$/i, '') || 'Плейлист').trim().slice(0, 60),
      createdAt: Date.now(),
      customCover: uploadedCover,
      tracks: data.tracks
    };
    playlists.unshift(pl);
    persistAllState(true);
    renderRailPlaylists();
    if (currentView === 'collection') renderCollection();
    closeCreatePlaylistModal();
    showToast(`Импортирован «${pl.name}» · ${pl.tracks.length}`, false, true, 'check');
    openPlaylist(pl.id);
  } catch (err) {
    showToast(err.message || 'Ошибка чтения .webpl', true);
  }
});

// Canvas PNG Lyric Card Generator (1080x1350 editorial card)
let lcPickedIndices = [];
let lcSnapshot = null;

function closeLyricCardModal() {
  lyricCardModal?.classList.add('hidden');
}

function wrapCanvasText(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

async function renderLyricCardCanvas() {
  if (!lyricCardCanvas || !currentTrack) return;
  const ctx = lyricCardCanvas.getContext('2d');
  const W = lyricCardCanvas.width;
  const H = lyricCardCanvas.height;

  // Background gradient tinted by cover accent
  const [r, g, b] = parseHexToRgb(coverAccentHex);
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, `rgb(${Math.round(r * 0.24 + 14)}, ${Math.round(g * 0.24 + 14)}, ${Math.round(b * 0.24 + 18)})`);
  bgGrad.addColorStop(0.55, `rgb(${Math.round(r * 0.12 + 10)}, ${Math.round(g * 0.12 + 10)}, ${Math.round(b * 0.12 + 13)})`);
  bgGrad.addColorStop(1, '#09090c');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Soft radial ambient glow
  const rad = ctx.createRadialGradient(W * 0.25, H * 0.2, 40, W * 0.25, H * 0.2, W * 0.85);
  rad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.28)`);
  rad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, W, H);

  // Load cover art
  const artUrl = getTrackArtwork(currentTrack);
  let img = null;
  try {
    img = await new Promise((resolve) => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = artUrl;
    });
  } catch {}

  // Top Header: rounded cover + track title + artist
  const pad = 88;
  const covSize = 156;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(pad, pad, covSize, covSize, 24);
  ctx.clip();
  if (img) ctx.drawImage(img, pad, pad, covSize, covSize);
  else { ctx.fillStyle = '#1f1f24'; ctx.fillRect(pad, pad, covSize, covSize); }
  ctx.restore();

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 44px "Inter", "Segoe UI", sans-serif';
  ctx.fillText(String(currentTrack.title || '').slice(0, 28), pad + covSize + 36, pad + 68);
  ctx.fillStyle = 'rgba(255,255,255,0.62)';
  ctx.font = '500 32px "Inter", "Segoe UI", sans-serif';
  ctx.fillText(String(currentTrack.artist || '').slice(0, 34), pad + covSize + 36, pad + 118);

  // Selected lyric lines
  const chosen = lcPickedIndices
    .sort((a, b2) => a - b2)
    .map(i => lcSnapshot?.lines?.[i]?.text)
    .filter(Boolean);
  const quoteLines = chosen.length ? chosen : [currentTrack.title || 'WEB'];

  ctx.fillStyle = '#ffffff';
  const fontSize = quoteLines.length >= 4 ? 54 : (quoteLines.length === 3 ? 62 : 70);
  ctx.font = `700 ${fontSize}px "Inter", "Segoe UI", sans-serif`;
  const maxTextW = W - pad * 2;
  const wrapped = [];
  quoteLines.forEach(ql => {
    wrapCanvasText(ctx, ql, maxTextW).forEach(wl => wrapped.push(wl));
    wrapped.push('');
  });
  while (wrapped.length && !wrapped[wrapped.length - 1]) wrapped.pop();

  const lineH = Math.round(fontSize * 1.28);
  const blockH = wrapped.length * lineH;
  let y = Math.max(pad + covSize + 120, Math.round((H - blockH) * 0.52));
  for (const wl of wrapped) {
    if (!wl) { y += Math.round(lineH * 0.35); continue; }
    ctx.fillText(wl, pad, y);
    y += lineH;
  }

  // Minimalist WEB watermark bottom-left
  ctx.fillStyle = 'rgba(255,255,255,0.42)';
  ctx.font = '600 28px "Inter", "Segoe UI", sans-serif';
  ctx.fillText('WEB', pad, H - 72);
}

function openLyricCardModal() {
  if (!currentTrack || !lyricCardModal) return showToast('Включи трек для карточки', true);
  lcSnapshot = webDeck ? webDeck.getLyricsSnapshot() : { track: currentTrack, lines: [], activeIdx: -1 };
  const lines = lcSnapshot.lines || [];
  const startIdx = lcSnapshot.activeIdx >= 0 ? lcSnapshot.activeIdx : 0;
  lcPickedIndices = lines.length ? [startIdx, ...(lines[startIdx + 1] ? [startIdx + 1] : [])] : [];

  if (lcLinesList) {
    lcLinesList.innerHTML = '';
    if (!lines.length) {
      lcLinesList.innerHTML = '<div class="modal-sub">Для трека нет текста — на карточке будет название и обложка.</div>';
    } else {
      lines.forEach((l, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'lc-line-opt' + (lcPickedIndices.includes(i) ? ' is-picked' : '');
        b.textContent = l.text;
        b.addEventListener('click', () => {
          const pos = lcPickedIndices.indexOf(i);
          if (pos >= 0) lcPickedIndices.splice(pos, 1);
          else {
            if (lcPickedIndices.length >= 4) lcPickedIndices.shift();
            lcPickedIndices.push(i);
          }
          lcLinesList.querySelectorAll('.lc-line-opt').forEach((el, idx) => el.classList.toggle('is-picked', lcPickedIndices.includes(idx)));
          renderLyricCardCanvas();
        });
        lcLinesList.appendChild(b);
      });
    }
  }
  lyricCardModal.classList.remove('hidden');
  renderLyricCardCanvas();
}

webShareCardBtn?.addEventListener('click', (e) => { e.stopPropagation(); openLyricCardModal(); });
lyricCardCloseBtn?.addEventListener('click', closeLyricCardModal);
lyricCardModal?.addEventListener('click', (e) => { if (e.target === lyricCardModal) closeLyricCardModal(); });

lcCopyBtn?.addEventListener('click', () => {
  if (!lyricCardCanvas) return;
  lyricCardCanvas.toBlob(async (blob) => {
    if (!blob) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      showToast('Карточка PNG скопирована', false, true, 'check');
    } catch {
      showToast('Копирование PNG не поддержано — скачай файл', true);
    }
  }, 'image/png');
});

lcDownloadBtn?.addEventListener('click', () => {
  if (!lyricCardCanvas || !currentTrack) return;
  const a = document.createElement('a');
  a.href = lyricCardCanvas.toDataURL('image/png');
  const safe = (currentTrack.title || 'lyric-card').replace(/[<>:"/\\|?*]+/g, '_').slice(0, 36);
  a.download = `WEB_${safe}.png`;
  a.click();
  showToast('Карточка PNG сохранена', false, true, 'check');
});

// --- Stage 5 Hook: Windows WASAPI Auto-Duck Receiver & Settings Controls ---
window.__webAutoDuck = (mult) => {
  const m = Math.max(0.15, Math.min(1, Number(mult) || 1));
  currentDuckMult = m;
  const handledByFx = audioFx ? audioFx.setDuckMultiplier(m, m < 0.99 ? 0.06 : 0.24) : false;
  if (!handledByFx && audio && !crossfadeRaf && !microFadeRaf) {
    audio.volume = getEffectiveVolume();
  }
};

function syncAutoDuckToNative() {
  if (!tauriInvoke) return;
  tauriInvoke('set_auto_duck', {
    enabled: Boolean(settings.autoDuckEnabled),
    depth: Math.max(0.2, Math.min(0.8, Number(settings.autoDuckDepth ?? 0.55))),
    threshold: Math.max(0.01, Math.min(0.15, Number(settings.autoDuckThreshold ?? 0.035))),
    includeBrowsers: Boolean(settings.autoDuckBrowsers)
  }).catch(() => {});
}

settingAutoDuckEnabled?.addEventListener('change', () => {
  settings.autoDuckEnabled = settingAutoDuckEnabled.checked;
  if (settings.autoDuckEnabled && audioFx) {
    // Initialize WebAudio graph inside an explicit user click gesture so WebView2 never leaves AudioContext suspended
    audioFx.ensureInit();
    audioFx.resumeIfNeeded();
  } else {
    currentDuckMult = 1.0;
    if (audio && !crossfadeRaf && !microFadeRaf) audio.volume = getEffectiveVolume();
  }
  saveSettings();
  applySettingsUI();
});
settingAutoDuckBrowsers?.addEventListener('change', () => {
  settings.autoDuckBrowsers = settingAutoDuckBrowsers.checked;
  saveSettings();
  syncAutoDuckToNative();
});
settingAutoDuckDepth?.addEventListener('input', () => {
  const v = Math.round(Number(settingAutoDuckDepth.value) * 100) / 100;
  settings.autoDuckDepth = v;
  if (settingAutoDuckDepthVal) settingAutoDuckDepthVal.textContent = `${Math.round(v * 100)}%`;
  updateRangeFill(settingAutoDuckDepth);
  syncAutoDuckToNative();
});
settingAutoDuckDepth?.addEventListener('change', saveSettings);
settingAutoDuckThreshold?.addEventListener('input', () => {
  const v = Math.round(Number(settingAutoDuckThreshold.value) * 1000) / 1000;
  settings.autoDuckThreshold = v;
  if (settingAutoDuckThresholdVal) settingAutoDuckThresholdVal.textContent = `${(v * 100).toFixed(1)}%`;
  updateRangeFill(settingAutoDuckThreshold);
  syncAutoDuckToNative();
});
settingAutoDuckThreshold?.addEventListener('change', saveSettings);

// --- Cinematic One-Time Startup Splash Intro (~2.05s) ---
function runStartupSplash() {
  const overlay = document.getElementById('splashOverlay');
  if (!overlay) return;

  if (sessionStorage.getItem('web_splash_played') === '1') {
    overlay.remove();
    return;
  }
  sessionStorage.setItem('web_splash_played', '1');

  const svg = document.getElementById('splashWebSvg');
  const outer = document.getElementById('splashWebOuter');
  const core = document.getElementById('splashWebCore');
  const targetPaths = document.getElementById('logoWebPaths');

  appShell.classList.add('splash-active');

  const spokes = [...svg.querySelectorAll('.sw-spoke')];
  const r1 = [...svg.querySelectorAll('.sw-r1')];
  const r2 = [...svg.querySelectorAll('.sw-r2')];
  const r3 = [...svg.querySelectorAll('.sw-r3')];
  const allPaths = [...spokes, ...r1, ...r2, ...r3];

  allPaths.forEach(p => {
    const len = p.getTotalLength();
    p.dataset.len = String(len);
    p.style.strokeDasharray = `${len}`;
    p.style.strokeDashoffset = `${len}`;
  });

  svg.getBoundingClientRect();

  setTimeout(() => {
    spokes.forEach((p, i) => {
      const delay = (i % 4) * 24;
      p.style.transition = `stroke-dashoffset 430ms cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms`;
      p.style.strokeDashoffset = '0';
    });
  }, 70);

  const weaveRing = (ringPaths, delayMs) => {
    setTimeout(() => {
      ringPaths.forEach((p, i) => {
        p.style.transition = `stroke-dashoffset 360ms cubic-bezier(0.22, 1, 0.36, 1) ${i * 22}ms`;
        p.style.strokeDashoffset = '0';
      });
    }, delayMs);
  };
  weaveRing(r1, 230);
  weaveRing(r2, 360);
  weaveRing(r3, 490);

  setTimeout(() => {
    outer.querySelectorAll('path').forEach((p) => {
      const len = p.dataset.len || '40';
      p.style.transition = 'stroke-dashoffset 390ms cubic-bezier(0.4, 0, 0.2, 1)';
      p.style.strokeDashoffset = len;
    });
    outer.classList.add('is-trimmed');
  }, 910);

  setTimeout(() => {
    if (core && targetPaths) {
      const svgRect = svg.getBoundingClientRect();
      const ox = svgRect.left + svgRect.width / 2;
      const oy = svgRect.top + svgRect.height / 2;
      const src = core.getBoundingClientRect();
      const dst = targetPaths.getBoundingClientRect();
      if (src.width > 0 && dst.width > 0) {
        const s = dst.width / src.width;
        const scx = src.left + src.width / 2;
        const scy = src.top + src.height / 2;
        const dcx = dst.left + dst.width / 2;
        const dcy = dst.top + dst.height / 2;
        const dx = dcx - (ox + (scx - ox) * s);
        const dy = dcy - (oy + (scy - oy) * s);
        svg.classList.add('is-flying');
        svg.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${s})`;
      }
    }
    overlay.classList.add('is-revealing');
    appShell.classList.add('splash-reveal');
  }, 1260);

  setTimeout(() => {
    appShell.classList.remove('splash-active', 'splash-reveal');
    requestAnimationFrame(updateRailPill);
    if (atmosphereEngine) atmosphereEngine.refreshLayout();
    overlay.style.pointerEvents = 'none';
    overlay.remove();
  }, 2050);
}

// Boot
runStartupSplash();
audio.volume = Number(volumeBar.value);
updateRangeFill(volumeBar);
applySettingsUI();
renderRecentSearches();
renderRailPlaylists();
if (webDeck) webDeck.setTrack(null, FALLBACK_IMG);
requestAnimationFrame(updateRailPill);
hydrateStateFromDisk();
loadHomeFeed();

