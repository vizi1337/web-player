// --- Dual-Deck Gapless + Crossfade Audio Engine (0ms track transitions!) ---
const HLS_CONFIG = {
  enableWorker: true,
  lowLatencyMode: false,
  maxBufferLength: 24,
  backBufferLength: 10,
  startFragPrefetch: true,
  fragLoadingTimeOut: 9000
};

const decks = [
  { el: audioA, hls: null, trackId: null, info: null, ready: false, loadingId: null },
  { el: audioB, hls: null, trackId: null, info: null, ready: false, loadingId: null }
];
let activeDeckIdx = 0;
let crossfadeRaf = null;
let crossfadeOldDeck = null;
let autoTransitionTriggeredId = null;
let playSeq = 0;
let playbackRecoveryCount = 0;
let playbackRecoveryActive = false;
let lastGoodPlayTime = 0;
let stallWatchTimer = null;

function clearStallWatch() {
  if (stallWatchTimer) { clearTimeout(stallWatchTimer); stallWatchTimer = null; }
}

function armStallWatch(expectedSeq, expectedTrackId, baselineTime, delayMs = 4500) {
  clearStallWatch();
  stallWatchTimer = setTimeout(() => {
    stallWatchTimer = null;
    if (expectedSeq !== playSeq || !currentTrack || currentTrack.id !== expectedTrackId) return;
    if (audio.paused || playbackRecoveryActive) return;
    const progressed = Math.abs((audio.currentTime || 0) - baselineTime);
    if (progressed < 0.15) {
      recoverActivePlayback('stalled');
    }
  }, delayMs);
}

async function recoverActivePlayback(reason = 'error') {
  const track = currentTrack;
  const deck = getActiveDeck();
  if (!track || !deck || playbackRecoveryActive) return false;
  if (playbackRecoveryCount >= 2) return false;

  const mySeq = playSeq;
  playbackRecoveryCount += 1;
  playbackRecoveryActive = true;
  clearStallWatch();

  const curSec = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
  const resumeSec = Math.max(curSec, lastGoodPlayTime || 0);
  const failedVia = deck.info?.matchedVia || '';
  const excludeScId = deck.info?.scTrackId || '';
  const safeResume = (resumeSec > 0.8 && (!track.duration || resumeSec < track.duration - 3)) ? resumeSec : 0;

  isLoadingTrack = true;
  syncPlayStateUI();
  clearDeck(deck);
  if (getStandbyDeck().trackId === track.id) clearDeck(getStandbyDeck());

  try {
    await loadTrackOnActiveDeck(track, true, {
      seq: mySeq,
      startAtSec: safeResume,
      autoplay: true,
      failedVia,
      excludeScId
    });
    return true;
  } catch {
    if (mySeq === playSeq && currentTrack?.id === track.id) {
      isLoadingTrack = false;
      syncPlayStateUI();
      showToast(`Не удалось включить «${track.title}»`, true);
    }
    return false;
  } finally {
    if (mySeq === playSeq) playbackRecoveryActive = false;
  }
}

function getActiveDeck() { return decks[activeDeckIdx]; }
function getStandbyDeck() { return decks[1 - activeDeckIdx]; }

function clearDeck(deck) {
  if (!deck) return;
  if (deck.el === audio) stopMicroFade();
  if (deck.hls) { try { deck.hls.destroy(); } catch {} deck.hls = null; }
  deck.el.pause();
  deck.el.removeAttribute('src');
  try { deck.el.load(); } catch {}
  deck.trackId = null;
  deck.info = null;
  deck.ready = false;
  deck.loadingId = null;
}

function stopCrossfade() {
  if (crossfadeRaf) { cancelAnimationFrame(crossfadeRaf); crossfadeRaf = null; }
  if (crossfadeOldDeck) {
    const old = crossfadeOldDeck;
    crossfadeOldDeck = null;
    if (old !== getActiveDeck()) clearDeck(old);
  }
}

let currentDuckMult = 1.0;

function getMasterVolume() {
  const v = Number(volumeBar.value);
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : savedVolume;
}

function getEffectiveVolume() {
  const base = getMasterVolume();
  // When WebAudio AudioFX graph is running, duckGainNode already applies ducking; otherwise apply fallback multiplier here
  const fxHandlingDuck = Boolean(audioFx && audioFx.initialized && audioFx.ctx && audioFx.ctx.state === 'running');
  return fxHandlingDuck ? base : Math.max(0, Math.min(1, base * currentDuckMult));
}

async function fetchStreamInfo(track, useFallback = false, extra = {}) {
  const params = new URLSearchParams({
    id: track.id,
    artist: track.artist,
    title: track.title,
    duration: String(track.duration || 0),
    preview: track.previewUrl || '',
    permalink: track.permalink || ''
  });
  if (track.localPath) params.set('localPath', track.localPath);
  if (useFallback) params.set('fallback', '1');
  if (extra.failedVia) params.set('failedVia', extra.failedVia);
  if (extra.excludeScId) params.set('excludeScId', extra.excludeScId);
  if (swapDisabledIds.includes(track.id)) params.set('noSwap', '1');
  const res = await fetch(`/api/stream-info?${params.toString()}`);
  const info = await res.json();
  if (!res.ok || !info.url) throw new Error(info.error || 'Стрим не найден');
  return info;
}

// Pre-attach and pre-buffer the upcoming track directly inside the standby <audio> + Hls deck!
async function prepareStandbyDeck(track) {
  if (!track || !track.id || crossfadeRaf) return;
  const standby = getStandbyDeck();
  if (standby.trackId === track.id && (standby.ready || standby.loadingId === track.id)) return;

  clearDeck(standby);
  standby.trackId = track.id;
  standby.loadingId = track.id;
  standby.el.volume = 0;

  try {
    const info = await fetchStreamInfo(track, false);
    if (standby.loadingId !== track.id) return;
    standby.info = info;

    if (info.protocol === 'hls' && window.Hls && Hls.isSupported()) {
      const inst = new Hls({ ...HLS_CONFIG, autoStartLoad: true });
      standby.hls = inst;
      inst.loadSource(info.url);
      inst.attachMedia(standby.el);
      const markReady = () => {
        if (standby.trackId === track.id) standby.ready = true;
      };
      inst.on(Hls.Events.FRAG_BUFFERED, markReady);
      inst.on(Hls.Events.MANIFEST_PARSED, markReady);
      inst.on(Hls.Events.ERROR, (_, errData) => {
        if (errData.fatal && standby.trackId === track.id) clearDeck(standby);
      });
    } else {
      standby.el.preload = 'auto';
      standby.el.src = info.url;
      standby.el.addEventListener('canplay', () => {
        if (standby.trackId === track.id) standby.ready = true;
      }, { once: true });
      standby.el.load();
    }
  } catch {
    if (standby.trackId === track.id) clearDeck(standby);
  } finally {
    if (standby.loadingId === track.id) standby.loadingId = null;
  }
}

async function loadTrackOnActiveDeck(track, useFallback = false, opts = {}) {
  const mySeq = opts.seq ?? ++playSeq;
  const startAtSec = Number(opts.startAtSec || 0);
  const autoplay = opts.autoplay !== false;
  const deck = getActiveDeck();
  const info = await fetchStreamInfo(track, useFallback, {
    failedVia: opts.failedVia || '',
    excludeScId: opts.excludeScId || ''
  });
  if (mySeq !== playSeq || currentTrack?.id !== track.id) return;

  deck.trackId = track.id;
  deck.info = info;
  streamBadge.innerHTML = sourceIconHtml(track.source);
  streamBadge.classList.remove('hidden');
  if (swapBadge) swapBadge.classList.toggle('hidden', !info.swapped);
  deck.el.volume = getEffectiveVolume();

  const applySeekOnce = () => {
    if (mySeq !== playSeq || currentTrack?.id !== track.id || startAtSec <= 0.5) return;
    if (Number.isFinite(deck.el.duration) && deck.el.duration > startAtSec + 0.5) {
      deck.el.currentTime = startAtSec;
    } else if (!Number.isFinite(deck.el.duration) || deck.el.duration === 0) {
      deck.el.currentTime = startAtSec;
    }
  };

  if (info.protocol === 'hls' && window.Hls && Hls.isSupported()) {
    if (deck.hls) { try { deck.hls.destroy(); } catch {} deck.hls = null; }
    const inst = new Hls(HLS_CONFIG);
    deck.hls = inst;
    inst.loadSource(info.url);
    inst.attachMedia(deck.el);
    inst.on(Hls.Events.MANIFEST_PARSED, () => {
      if (mySeq !== playSeq || currentTrack?.id !== track.id) return;
      applySeekOnce();
      if (autoplay) deck.el.play().catch(() => {});
      else { isLoadingTrack = false; syncPlayStateUI(); }
    });
    inst.on(Hls.Events.ERROR, (_, errData) => {
      if (errData.fatal && mySeq === playSeq && currentTrack?.id === track.id) {
        if (deck.hls) { try { deck.hls.destroy(); } catch {} deck.hls = null; }
        if (!playbackRecoveryActive && playbackRecoveryCount < 2) {
          recoverActivePlayback('hls-fatal');
        } else {
          isLoadingTrack = false;
          syncPlayStateUI();
          showToast(`Ошибка потока «${track.title}»`, true);
        }
      }
    });
  } else {
    if (deck.hls) { try { deck.hls.destroy(); } catch {} deck.hls = null; }
    if (startAtSec > 0.5) {
      deck.el.addEventListener('loadedmetadata', applySeekOnce, { once: true });
    }
    deck.el.src = info.url;
    if (deck.el.readyState >= 1) applySeekOnce();
    if (autoplay) {
      await deck.el.play();
      if (mySeq === playSeq && startAtSec > 0.5 && deck.el.currentTime < startAtSec - 1) applySeekOnce();
    } else {
      deck.el.load();
      isLoadingTrack = false;
      syncPlayStateUI();
    }
  }
}

// --- Lookahead Prefetch (0ms gapless deck warm + server RAM segment warm) + Taste Learning Signals ---
const prefetchedIds = new Set();
let prefetchTimer = null;
let trackCompletionSentId = null;
let prefetchedSecondForId = null;

function prefetchTrack(track) {
  if (!track || !track.id || prefetchedIds.has(track.id)) return;
  prefetchedIds.add(track.id);
  if (prefetchedIds.size > 50) {
    const first = prefetchedIds.values().next().value;
    prefetchedIds.delete(first);
  }
  const art = getTrackArtwork(track);
  if (art && art !== FALLBACK_IMG) {
    const img = new Image();
    img.decoding = 'async';
    img.src = art;
  }
  fetch('/api/prefetch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ track })
  }).catch(() => {});
}

function getUpcomingTrack() {
  if (!queue.length) return null;
  if (currentIndex < queue.length - 1) return queue[currentIndex + 1];
  return null;
}

function scheduleUpcomingPrefetch() {
  if (prefetchTimer) clearTimeout(prefetchTimer);
  prefetchTimer = setTimeout(() => {
    const next1 = getUpcomingTrack();
    if (next1) {
      prefetchTrack(next1);
      // Warm Standby <audio> deck so Next / Track End starts at 0ms!
      prepareStandbyDeck(next1);
    }
    if (isWaveActive && queue.length - currentIndex <= 15) {
      startWave(true);
    }
  }, 900);
}

function updateTrackChromeUI(track) {
  const art = getTrackArtwork(track);
  playerCover.src = art;
  playerCoverBloom.src = art;
  playerTitle.textContent = track.title;
  playerArtist.textContent = track.artist;
  playerArtist.disabled = false;

  npCover.src = art;
  npCoverBloom.src = art;
  npTitle.textContent = track.title;
  npArtist.textContent = track.artist;
  npSource.innerHTML = sourceIconHtml(track.source);

  if (bgEngine) bgEngine.setArtistText(track.artist, settings.shapeWavesText !== false);
  if (webDeck) {
    webDeck.audio = audio;
    webDeck.setTrack({ ...track, artwork: art }, FALLBACK_IMG);
  }

  const goArtist = () => {
    if (isNowPlayingOpen) closeNowPlaying();
    if (track.artistId) openArtist(track.artistId);
    else { switchView('search'); searchInput.value = track.artist; performSearch(track.artist); }
  };
  playerArtist.onclick = goArtist;
  npArtist.onclick = goArtist;

  if (bgEngine && window.extractCoverPalette) {
    window.extractCoverPalette(art).then(palette => {
      if (!currentTrack || currentTrack.id !== track.id) return;
      applyActiveBackgroundPalette(palette);
    });
  }
}

async function playTrackAt(index, useCrossfade = false, opts = {}) {
  if (index < 0 || index >= queue.length) return;
  const mySeq = ++playSeq;
  playbackRecoveryCount = 0;
  playbackRecoveryActive = false;
  lastGoodPlayTime = 0;
  clearStallWatch();
  stopCrossfade();
  stopMicroFade();
  currentIndex = index;
  const track = queue[index];
  currentTrack = track;
  trackCompletionSentId = null;
  prefetchedSecondForId = null;
  autoTransitionTriggeredId = null;

  if (!flowPlayedIds.includes(track.id)) {
    flowPlayedIds.push(track.id);
    if (flowPlayedIds.length > 80) flowPlayedIds.shift();
  }
  if (track.artist) {
    flowSessionArtists.push(track.artist);
    if (flowSessionArtists.length > 12) flowSessionArtists.shift();
  }
  if (abLoop.trackId !== track.id) abLoop = { trackId: null, a: null, b: null };
  sendTasteSignal('start', track);
  recentlyPlayedList = [track, ...recentlyPlayedList.filter(t => t.id !== track.id)].slice(0, 100);
  syncFlowWebUI();
  syncTrackAudioAdjustUI();
  applyPlaybackRate(settings.playbackRate || 1);
  saveLastSession(true);
  if (audioFx) audioFx.resumeIfNeeded();

  const oldDeck = getActiveDeck();
  const standbyDeck = getStandbyDeck();
  const isStandbyHit = standbyDeck.trackId === track.id && (standbyDeck.ready || standbyDeck.el.readyState >= 2);

  if (isStandbyHit) {
    // 0ms INSTANT GAPLESS HANDOFF TO PRE-BUFFERED STANDBY DECK!
    activeDeckIdx = 1 - activeDeckIdx;
    audio = standbyDeck.el;
    if (webDeck) webDeck.audio = audio;
    isLoadingTrack = false;

    updateTrackChromeUI(track);
    syncLikeIcons();
    renderQueue();
    updateMediaSession(track);
    streamBadge.innerHTML = sourceIconHtml(track.source);
    streamBadge.classList.remove('hidden');
    if (swapBadge) swapBadge.classList.toggle('hidden', !standbyDeck.info?.swapped);
    setProgressVisual(0);
    timeCurrent.textContent = '0:00';
    timeTotal.textContent = formatTime(audio.duration || track.duration || 0);

    const targetVol = getEffectiveVolume();
    const cfSec = useCrossfade ? Number(settings.crossfadeSec || 0) : 0;
    const adjStart = getTrackAdj(track.id).trimStart || 0;
    const startPos = Number(opts.startAtSec || 0) || (adjStart > 0.5 && (audio.duration || track.duration || 0) > adjStart + 2 ? adjStart : 0);

    if (cfSec > 0 && !oldDeck.el.paused) {
      // Smooth equal-power crossfade over cfSec seconds
      crossfadeOldDeck = oldDeck;
      audio.volume = 0;
      audio.currentTime = startPos;
      audio.play().catch(() => {});
      const startVolOld = oldDeck.el.volume;
      const t0 = performance.now();
      const durMs = cfSec * 1000;
      const ramp = (now) => {
        const p = Math.min(1, (now - t0) / durMs);
        const fadeIn = Math.sin(p * Math.PI * 0.5);
        const fadeOut = Math.cos(p * Math.PI * 0.5);
        if (audio === standbyDeck.el) audio.volume = Math.max(0, Math.min(1, getEffectiveVolume() * fadeIn));
        oldDeck.el.volume = Math.max(0, Math.min(1, startVolOld * fadeOut));
        if (p < 1) {
          crossfadeRaf = requestAnimationFrame(ramp);
        } else {
          crossfadeRaf = null;
          crossfadeOldDeck = null;
          clearDeck(oldDeck);
          scheduleUpcomingPrefetch();
        }
      };
      crossfadeRaf = requestAnimationFrame(ramp);
    } else {
      // Pure 0ms gapless cut (zero silence, zero overlap!)
      audio.volume = targetVol;
      audio.currentTime = startPos;
      const playPromise = audio.play();
      clearDeck(oldDeck);
      if (playPromise && playPromise.catch) playPromise.catch(() => {});
      scheduleUpcomingPrefetch();
    }

    syncPlayStateUI();
    syncBackgroundVisibility();
    return;
  }

  // Standard fast load on active deck (benefits from scTrackMetaCache + hover-prefetch RAM segment cache!)
  isLoadingTrack = true;
  clearDeck(oldDeck);
  clearDeck(standbyDeck);
  syncPlayStateUI();
  syncLikeIcons();
  renderQueue();
  updateMediaSession(track);
  updateTrackChromeUI(track);

  streamBadge.classList.add('hidden');
  if (swapBadge) swapBadge.classList.add('hidden');
  setProgressVisual(0);
  timeCurrent.textContent = '0:00';
  timeTotal.textContent = formatTime(track.duration || 0);

  try {
    await loadTrackOnActiveDeck(track, false, { ...opts, seq: mySeq });
  } catch {
    if (mySeq === playSeq && currentTrack?.id === track.id) {
      try {
        await loadTrackOnActiveDeck(track, true, { ...opts, seq: mySeq });
      } catch {
        if (mySeq === playSeq && currentTrack?.id === track.id) {
          isLoadingTrack = false;
          syncPlayStateUI();
          showToast(`Не удалось включить «${track.title}»`, true);
        }
      }
    }
  }
}

function playNext(isManualSkip = false, useCrossfade = false) {
  if (!queue.length) return;
  if (isManualSkip && currentTrack && audio.currentTime > 1.0 && audio.currentTime < 22) {
    sendTasteSignal('skip', currentTrack);
    if (isWaveActive) {
      silkSessionSkips.unshift({ id: currentTrack.id, artist: currentTrack.artist });
      if (silkSessionSkips.length > 20) silkSessionSkips.pop();
      silkConsecutiveSkips += 1;
      if (silkConsecutiveSkips >= 2) {
        silkConsecutiveSkips = 0;
        setTimeout(() => reweaveSilkTail('skips'), 160);
      }
    }
  } else if (!isManualSkip) {
    silkConsecutiveSkips = 0;
  }
  if (isRepeat && !isManualSkip) {
    sendTasteSignal('replay', currentTrack);
    audio.currentTime = 0;
    audio.play().catch(() => {});
    return;
  }
  if (isShuffle && queue.length > 1) {
    let next = currentIndex;
    while (next === currentIndex) next = Math.floor(Math.random() * queue.length);
    playTrackAt(next, false);
    return;
  }
  if (currentIndex < queue.length - 1) {
    playTrackAt(currentIndex + 1, isManualSkip ? false : useCrossfade);
  } else if (isWaveActive) {
    startWave(false);
  } else if (!isManualSkip && settings.autoSilk !== false && currentTrack) {
    // Auto-Silk: seamlessly continue with Silk based on the last played track when a playlist/album ends
    const seed = currentTrack;
    isWaveActive = true;
    silkSeedTrack = seed;
    silkSeedPlaylistId = null;
    syncSilkSeedPill();
    showToast('Auto-Silk подхватил волну', false, true, 'check');
    startWave(true).then(() => {
      if (currentIndex < queue.length - 1) playTrackAt(currentIndex + 1, false);
    });
  }
}

playBtn.addEventListener('click', () => {
  if (!currentTrack) return startWave(false);
  if (!audio.src && !getActiveDeck().hls && currentIndex >= 0) {
    const resumeSec = pendingRestoredTime;
    pendingRestoredTime = 0;
    playTrackAt(currentIndex, false, { startAtSec: resumeSec > 2 ? resumeSec : 0, autoplay: true });
    return;
  }
  if (audio.paused) microFadeResume();
  else microFadePause();
});
prevBtn.addEventListener('click', () => {
  if (audio.currentTime > 3) { audio.currentTime = 0; setProgressVisual(0); }
  else if (currentIndex > 0) playTrackAt(currentIndex - 1, false);
});
nextBtn.addEventListener('click', () => playNext(true, false));

shuffleBtn.addEventListener('click', () => { isShuffle = !isShuffle; shuffleBtn.classList.toggle('active', isShuffle); });
repeatBtn.addEventListener('click', () => { isRepeat = !isRepeat; repeatBtn.classList.toggle('active', isRepeat); });
playerLikeBtn.addEventListener('click', () => toggleLike(currentTrack, playerLikeBtn));

// Bind unified listeners to BOTH Deck A and Deck B (only the active deck updates UI!)
[audioA, audioB].forEach(el => {
  el.addEventListener('loadedmetadata', () => {
    if (el !== audio || !currentTrack) return;
    applyPlaybackRate(settings.playbackRate || 1);
    const adj = getTrackAdj(currentTrack.id);
    if (adj.trimStart > 0.5 && el.duration > adj.trimStart + 2 && el.currentTime < adj.trimStart - 0.5) {
      el.currentTime = adj.trimStart;
    }
    syncTrackAudioAdjustUI();
  });
  el.addEventListener('playing', () => {
    if (el !== audio) return;
    isLoadingTrack = false;
    playbackRecoveryActive = false;
    clearStallWatch();
    if (audioFx) audioFx.resumeIfNeeded();
    applyPlaybackRate(settings.playbackRate || 1);
    syncPlayStateUI();
    syncBackgroundVisibility();
    if (!crossfadeRaf) scheduleUpcomingPrefetch();
    syncTrackAudioAdjustUI();
    syncDiscordRpc(true);
    if (webDeck && currentView === 'web') webDeck._ensureLoop();
  });
  el.addEventListener('waiting', () => {
    if (el !== audio) return;
    if (currentTrack) {
      isLoadingTrack = true;
      syncPlayStateUI();
      if (!el.paused) armStallWatch(playSeq, currentTrack.id, el.currentTime || 0, 4800);
    }
  });
  el.addEventListener('stalled', () => {
    if (el !== audio || !currentTrack || el.paused) return;
    armStallWatch(playSeq, currentTrack.id, el.currentTime || 0, 4200);
  });
  el.addEventListener('error', () => {
    if (el !== audio || !currentTrack) return;
    const deck = getActiveDeck();
    if (deck.trackId !== currentTrack.id) return;
    if (!el.getAttribute('src') && !deck.hls) return;
    if (!playbackRecoveryActive && playbackRecoveryCount < 2) {
      recoverActivePlayback('media-error');
    } else {
      isLoadingTrack = false;
      syncPlayStateUI();
      showToast(`Ошибка потока «${currentTrack.title}»`, true);
    }
  });
  el.addEventListener('pause', () => {
    if (el !== audio) return;
    clearStallWatch();
    isLoadingTrack = false;
    syncPlayStateUI();
    syncBackgroundVisibility();
    syncDiscordRpc(true);
    saveLastSession(true);
  });
  el.addEventListener('seeked', () => {
    if (el !== audio) return;
    syncDiscordRpc(true);
  });
  el.addEventListener('ended', () => {
    if (el !== audio) return;
    clearStallWatch();
    if (autoTransitionTriggeredId === currentTrack?.id) return;
    const deck = getActiveDeck();
    const expDur = Number(currentTrack?.duration || 0);
    const curPos = Number(el.currentTime || 0);
    const adj = currentTrack ? getTrackAdj(currentTrack.id) : {};
    // Guard against broken streams that cut off prematurely at 0.5–8s and fire `ended`
    if (
      currentTrack &&
      expDur >= 35 &&
      curPos < Math.min(12, expDur * 0.22) &&
      !(adj.trimEnd > 1 && curPos >= adj.trimEnd - 1) &&
      deck?.info?.matchedVia !== 'preview' &&
      !playbackRecoveryActive &&
      playbackRecoveryCount < 2
    ) {
      recoverActivePlayback('premature-end');
      return;
    }
    if (sleepPauseAfterTrack) {
      sleepPauseAfterTrack = false;
      setSleepTimer(0);
      showToast('Таймер сна: трек завершён', false, true, 'check');
      return;
    }
    playNext(false, false);
  });
  el.addEventListener('timeupdate', () => {
    if (el !== audio) return;
    if (el.currentTime > lastGoodPlayTime + 0.12 || Math.abs(el.currentTime - lastGoodPlayTime) > 1.5) {
      lastGoodPlayTime = el.currentTime;
      clearStallWatch();
    }
    const dur = audio.duration || currentTrack?.duration || 0;
    if (currentTrack) {
      // A-B Loop enforcement
      if (abLoop.trackId === currentTrack.id && abLoop.a != null && abLoop.b != null && abLoop.b > abLoop.a + 0.4) {
        if (audio.currentTime >= abLoop.b) {
          audio.currentTime = abLoop.a;
          return;
        }
      }
      // Per-track Start/End Trim enforcement
      const adj = getTrackAdj(currentTrack.id);
      if (adj.trimEnd > 1 && dur > adj.trimEnd && audio.currentTime >= adj.trimEnd && autoTransitionTriggeredId !== currentTrack.id) {
        autoTransitionTriggeredId = currentTrack.id;
        playNext(false, Number(settings.crossfadeSec || 0) > 0);
        return;
      }
    }
    if (currentTrack && dur > 25) {
      if (trackCompletionSentId !== currentTrack.id && (audio.currentTime / dur >= 0.75 || audio.currentTime >= 105)) {
        trackCompletionSentId = currentTrack.id;
        sendTasteSignal('complete', currentTrack);
        if (typeof recordSessionMoodTrack === 'function') recordSessionMoodTrack(currentTrack);
        silkConsecutiveSkips = 0;
        if (isWaveActive) {
          silkSessionCompleted.unshift(currentTrack);
          if (silkSessionCompleted.length > 8) silkSessionCompleted.pop();
          if (silkSessionCompleted.length % 2 === 0) reweaveSilkTail('complete');
        }
      }
      if (prefetchedSecondForId !== currentTrack.id && audio.currentTime / dur >= 0.55) {
        prefetchedSecondForId = currentTrack.id;
        const next2 = queue[currentIndex + 2];
        if (next2) prefetchTrack(next2);
      }
      // Gapless / Crossfade trigger right before natural track end!
      if (!isRepeat && !isShuffle && autoTransitionTriggeredId !== currentTrack.id && Number.isFinite(audio.duration) && audio.duration > 12) {
        const remaining = audio.duration - audio.currentTime;
        const nextTrack = getUpcomingTrack();
        const standby = getStandbyDeck();
        const cfSec = Number(settings.crossfadeSec || 0);
        const leadSec = cfSec > 0 ? cfSec : 0.16;
        if (nextTrack && standby.trackId === nextTrack.id && (standby.ready || standby.el.readyState >= 2) && remaining > 0 && remaining <= leadSec) {
          if (sleepPauseAfterTrack) return;
          autoTransitionTriggeredId = currentTrack.id;
          playNext(false, cfSec > 0);
          return;
        }
      }
    }
    saveLastSession(false);
    if (isSeeking || performance.now() < seekLockUntil) return;
    timeCurrent.textContent = formatTime(audio.currentTime);
    timeTotal.textContent = formatTime(dur);
    if (dur > 0) {
      seekBar.max = dur;
      seekBar.value = audio.currentTime;
      if (audio.paused) renderSeekFill(audio.currentTime / dur);
      updateAbTimelinePlayhead();
    }
  });
});

let seekPointerId = null;

function ratioFromSeekEvent(e) {
  const rect = seekWrap.getBoundingClientRect();
  if (!rect.width) return 0;
  return Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
}

seekWrap.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const dur = audio.duration || currentTrack?.duration || 0;
  if (!dur) return;
  e.preventDefault();
  seekPointerId = e.pointerId;
  seekWrap.setPointerCapture(e.pointerId);
  isSeeking = true;
  seekWrap.classList.add('is-seeking');
  const ratio = ratioFromSeekEvent(e);
  seekTargetRatio = ratio;
  seekBar.max = dur;
  seekBar.value = ratio * dur;
  timeCurrent.textContent = formatTime(ratio * dur);
  seekTooltip.textContent = formatTime(ratio * dur);
  seekTooltip.style.left = `${(seekVisualRatio * 100).toFixed(3)}%`;
  seekTooltip.classList.remove('hidden');
  animateSeekToTarget();
});

seekWrap.addEventListener('pointermove', (e) => {
  const dur = audio.duration || currentTrack?.duration || 0;
  if (!dur) return;
  const ratio = ratioFromSeekEvent(e);
  if (isSeeking && seekPointerId === e.pointerId) {
    seekTargetRatio = ratio;
    seekBar.value = ratio * dur;
    timeCurrent.textContent = formatTime(ratio * dur);
    seekTooltip.textContent = formatTime(ratio * dur);
    animateSeekToTarget();
  } else {
    seekTooltip.textContent = formatTime(ratio * dur);
    seekTooltip.style.left = `${(ratio * 100).toFixed(3)}%`;
    seekTooltip.classList.remove('hidden');
  }
});

const finishSeek = (e) => {
  if (!isSeeking || (e && e.pointerId !== undefined && e.pointerId !== seekPointerId)) return;
  const dur = audio.duration || currentTrack?.duration || 0;
  seekPointerId = null;
  isSeeking = false;
  seekWrap.classList.remove('is-seeking');
  seekTooltip.classList.add('hidden');
  if (dur > 0) {
    seekLockUntil = performance.now() + 340;
    audio.currentTime = seekTargetRatio * dur;
    timeCurrent.textContent = formatTime(seekTargetRatio * dur);
    animateSeekToTarget();
  }
};
seekWrap.addEventListener('pointerup', finishSeek);
seekWrap.addEventListener('pointercancel', finishSeek);
seekWrap.addEventListener('pointerleave', () => {
  if (!isSeeking) seekTooltip.classList.add('hidden');
});

function syncVolumeUI() {
  const muted = getMasterVolume() === 0;
  volIcoOn.classList.toggle('hidden', muted);
  volIcoOff.classList.toggle('hidden', !muted);
  updateRangeFill(volumeBar);
}
volumeBar.addEventListener('input', () => {
  stopMicroFade();
  const v = Number(volumeBar.value);
  if (v > 0) savedVolume = v;
  audio.volume = getEffectiveVolume();
  syncVolumeUI();
  persistAllState();
});
muteBtn.addEventListener('click', () => {
  stopMicroFade();
  if (getMasterVolume() > 0) { savedVolume = getMasterVolume(); volumeBar.value = 0; }
  else { volumeBar.value = savedVolume || 0.85; }
  audio.volume = getEffectiveVolume();
  syncVolumeUI();
  persistAllState();
});

// Suppress native browser/WebView2 right-click menus, zoom, ghost dragging & browser shortcuts everywhere
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('dragstart', (e) => {
  if (e.target && (e.target.tagName === 'IMG' || e.target.tagName === 'A' || e.target.tagName === 'SVG')) e.preventDefault();
});

// Block browser Ctrl+wheel zoom
window.addEventListener('wheel', (e) => {
  if (e.ctrlKey || e.metaKey) e.preventDefault();
}, { passive: false, capture: true });

// Global capture-phase interceptor to neutralize all WebView2/browser shortcuts while preserving text inputs & app shortcuts
const BLOCKED_CTRL_CODES = new Set([
  'KeyR', 'KeyT', 'KeyN', 'KeyW', 'KeyF', 'KeyP', 'KeyS', 'KeyU', 'KeyL', 'KeyG', 'KeyJ', 'KeyH',
  'Equal', 'Minus', 'Digit0', 'NumpadAdd', 'NumpadSubtract', 'Numpad0'
]);
const BLOCKED_CTRL_SHIFT_CODES = new Set(['KeyI', 'KeyJ', 'KeyC', 'KeyR', 'KeyN', 'KeyT', 'KeyB', 'KeyE']);
const BLOCKED_FN_CODES = new Set(['F5', 'F7', 'F12']);

window.addEventListener('keydown', (e) => {
  const active = document.activeElement;
  const isEditable = Boolean(active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable));
  const mod = e.ctrlKey || e.metaKey;

  if (BLOCKED_FN_CODES.has(e.code)) {
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  if (e.altKey && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  if (!isEditable && e.code === 'Backspace') {
    e.preventDefault();
    return;
  }
  if (mod && e.shiftKey && BLOCKED_CTRL_SHIFT_CODES.has(e.code)) {
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  if (mod && !e.altKey && BLOCKED_CTRL_CODES.has(e.code)) {
    e.preventDefault();
    e.stopPropagation();
    return;
  }
}, { capture: true });

document.addEventListener('keydown', (e) => {
  const active = document.activeElement;
  const isEditable = Boolean(active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable));
  if (e.code === 'Escape') {
    if (lyricCardModal && !lyricCardModal.classList.contains('hidden')) { closeLyricCardModal(); return; }
    if (wrappedModal && !wrappedModal.classList.contains('hidden')) { closeWrappedModal(); return; }
    if (plCleanModal && !plCleanModal.classList.contains('hidden')) { closePlCleanModal(); return; }
    if (!playlistModal.classList.contains('hidden')) { closeCreatePlaylistModal(); return; }
    if (plMoreMenu && !plMoreMenu.classList.contains('hidden')) { closePlMoreMenu(); return; }
    if (artistHoverCard && !artistHoverCard.classList.contains('hidden')) { hideArtistHoverCard(true); return; }
    if (trackHoverCard && !trackHoverCard.classList.contains('hidden')) { hideTrackHoverCard(true); return; }
    if (trackCtxMenu && !trackCtxMenu.classList.contains('hidden')) { closeTrackContextMenu(); return; }
    if (!addToPlMenu.classList.contains('hidden')) { closeAddToPlMenu(); return; }
    if (isZenMode) { setZenMode(false); return; }
    if (npShaderDock && npShaderDock.classList.contains('is-open')) { setNpShaderOpen(false); return; }
    if (isFlowWebOpen) { closeFlowWeb(); return; }
    if (isNowPlayingOpen) { closeNowPlaying(); return; }
  }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') { e.preventDefault(); switchView('search'); return; }
  if (isEditable) return;
  if (e.code === 'Space') { e.preventDefault(); playBtn.click(); }
  else if (e.code === 'ArrowRight') audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 5);
  else if (e.code === 'ArrowLeft') audio.currentTime = Math.max(0, audio.currentTime - 5);
  else if (e.code === 'KeyM') muteBtn.click();
});

