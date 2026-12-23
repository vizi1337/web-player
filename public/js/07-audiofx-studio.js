// --- 8-Band Equalizer + Loudness Leveler + Sleep Timer + System Toggles + Profile Backup ---
const EQ_LABELS = ['60', '170', '350', '1K', '3K', '6K', '12K', '16K'];
const eqSliderEls = [];
const eqDbEls = [];

if (eqBandsGrid && window.WEB_EQ_FREQS) {
  eqBandsGrid.innerHTML = '';
  window.WEB_EQ_FREQS.forEach((freq, i) => {
    const col = document.createElement('div');
    col.className = 'eq-band';
    col.innerHTML = `
      <span class="eq-band-db">0dB</span>
      <div class="eq-slider-wrap"><input class="eq-slider" type="range" min="-12" max="12" step="0.5" value="0" /></div>
      <span class="eq-band-freq">${EQ_LABELS[i]}</span>
    `;
    const slider = col.querySelector('.eq-slider');
    const dbEl = col.querySelector('.eq-band-db');
    slider.addEventListener('input', () => {
      const val = Number(slider.value);
      if (!Array.isArray(settings.eqBands) || settings.eqBands.length !== 8) settings.eqBands = [0, 0, 0, 0, 0, 0, 0, 0];
      settings.eqBands[i] = val;
      settings.eqPreset = 'custom';
      dbEl.textContent = `${val > 0 ? '+' : ''}${val}dB`;
      eqPresetsSeg?.querySelectorAll('.eq-preset-btn').forEach(b => b.classList.remove('active'));
      if (audioFx) audioFx.setConfig({ eqEnabled: true, gains: settings.eqBands });
    });
    slider.addEventListener('change', saveSettings);
    eqSliderEls.push(slider);
    eqDbEls.push(dbEl);
    eqBandsGrid.appendChild(col);
  });
}

function syncEqSlidersUI() {
  const bands = Array.isArray(settings.eqBands) && settings.eqBands.length === 8 ? settings.eqBands : [0, 0, 0, 0, 0, 0, 0, 0];
  eqSliderEls.forEach((sl, i) => {
    const v = Number(bands[i] || 0);
    sl.value = String(v);
    if (eqDbEls[i]) eqDbEls[i].textContent = `${v > 0 ? '+' : ''}${v}dB`;
  });
}

settingEqEnabled?.addEventListener('change', () => {
  settings.eqEnabled = settingEqEnabled.checked;
  saveSettings();
  applySettingsUI();
});

settingNormalizeAudio?.addEventListener('change', () => {
  settings.normalizeAudio = settingNormalizeAudio.checked;
  saveSettings();
  applySettingsUI();
});

// --- Stage 1 Studio Audio: Playback Rate (Slowed/Sped-up), Reverb, Crossfeed, Per-Track GainDb, A-B Loop, Start/End Trim ---
function applyPlaybackRate(rate) {
  const r = Math.max(0.75, Math.min(1.25, Number(rate) || 1));
  const keepPitch = Math.abs(r - 1) < 0.005;
  [audioA, audioB].forEach(el => {
    if (!el) return;
    el.playbackRate = r;
    el.defaultPlaybackRate = r;
    if ('preservesPitch' in el) el.preservesPitch = keepPitch;
    if ('mozPreservesPitch' in el) el.mozPreservesPitch = keepPitch;
    if ('webkitPreservesPitch' in el) el.webkitPreservesPitch = keepPitch;
  });
}

settingPlaybackRate?.addEventListener('input', () => {
  const r = Math.round(Number(settingPlaybackRate.value) * 100) / 100;
  settings.playbackRate = r;
  if (settingPlaybackRateVal) settingPlaybackRateVal.textContent = `${r.toFixed(2)}x`;
  updateRangeFill(settingPlaybackRate);
  applyPlaybackRate(r);
});
settingPlaybackRate?.addEventListener('change', saveSettings);
resetRateBtn?.addEventListener('click', () => {
  settings.playbackRate = 1.0;
  saveSettings();
  applySettingsUI();
});

settingReverbEnabled?.addEventListener('change', () => {
  settings.reverbEnabled = settingReverbEnabled.checked;
  saveSettings();
  applySettingsUI();
});
settingCrossfeedEnabled?.addEventListener('change', () => {
  settings.crossfeedEnabled = settingCrossfeedEnabled.checked;
  saveSettings();
  applySettingsUI();
});

function getTrackAdj(trackId) {
  if (!trackId) return { gainDb: 0, trimStart: 0, trimEnd: 0 };
  const a = trackAdjustments[trackId];
  return a ? { gainDb: Number(a.gainDb || 0), trimStart: Number(a.trimStart || 0), trimEnd: Number(a.trimEnd || 0) } : { gainDb: 0, trimStart: 0, trimEnd: 0 };
}

function setTrackAdj(trackId, patch) {
  if (!trackId) return;
  const next = { ...getTrackAdj(trackId), ...patch };
  if (!next.gainDb && !next.trimStart && !next.trimEnd) delete trackAdjustments[trackId];
  else trackAdjustments[trackId] = next;
  persistAllState(true);
  syncTrackAudioAdjustUI();
}

let abEditorMode = 'trim'; // 'trim' | 'ab'
let abDragWhich = null; // 'start' | 'end' | null
let abDragStartSec = 0;
let abDragEndSec = 0;

function getEffectiveTrackDur() {
  if (audio && Number.isFinite(audio.duration) && audio.duration > 0) return audio.duration;
  return Number(currentTrack?.duration || 0);
}

function updateAbTimelinePlayhead() {
  if (!abTlPlayhead || !currentTrack) return;
  const dur = getEffectiveTrackDur();
  if (dur <= 0) {
    abTlPlayhead.style.left = '0%';
    return;
  }
  const cur = Number.isFinite(audio?.currentTime) ? audio.currentTime : 0;
  const pct = Math.max(0, Math.min(100, (cur / dur) * 100));
  abTlPlayhead.style.left = `${pct.toFixed(2)}%`;
}

function renderAbTimelineVisual(startSec, endSec, dur) {
  const safeDur = Math.max(0.01, dur);
  const sPct = Math.max(0, Math.min(100, (startSec / safeDur) * 100));
  const ePct = Math.max(sPct, Math.min(100, (endSec / safeDur) * 100));
  if (abTlCutLeft) abTlCutLeft.style.width = `${sPct.toFixed(2)}%`;
  if (abTlCutRight) abTlCutRight.style.width = `${Math.max(0, 100 - ePct).toFixed(2)}%`;
  if (abTlRange) {
    abTlRange.style.left = `${sPct.toFixed(2)}%`;
    abTlRange.style.width = `${Math.max(0, ePct - sPct).toFixed(2)}%`;
  }
  if (abTlHandleStart) abTlHandleStart.style.left = `${sPct.toFixed(2)}%`;
  if (abTlHandleEnd) abTlHandleEnd.style.left = `${ePct.toFixed(2)}%`;
  if (abStartTime) abStartTime.textContent = formatTime(startSec);
  if (abEndTime) abEndTime.textContent = formatTime(endSec);
  if (abRangeDur) abRangeDur.textContent = dur > 0 ? formatTime(Math.max(0, endSec - startSec)) : '—';
}

function syncTrackAudioAdjustUI() {
  const adj = currentTrack ? getTrackAdj(currentTrack.id) : { gainDb: 0, trimStart: 0, trimEnd: 0 };
  if (trackGainSlider) {
    trackGainSlider.value = String(adj.gainDb || 0);
    if (trackGainVal) trackGainVal.textContent = `${adj.gainDb > 0 ? '+' : ''}${adj.gainDb} dB`;
    updateRangeFill(trackGainSlider);
  }
  if (trackGainDesc) {
    trackGainDesc.textContent = currentTrack
      ? `Для «${currentTrack.title}» (${adj.gainDb > 0 ? '+' : ''}${adj.gainDb} dB)`
      : 'Персональный оффсет −6..+6 dB для текущего трека';
  }
  if (audioFx) audioFx.setConfig({ trackGainDb: adj.gainDb || 0 });

  const dur = getEffectiveTrackDur();
  const abForThis = Boolean(currentTrack && abLoop.trackId === currentTrack.id);
  const hasAb = Boolean(abForThis && (abLoop.a != null || abLoop.b != null));
  const hasTrim = adj.trimStart > 0 || (adj.trimEnd > 0 && (dur <= 0 || adj.trimEnd < dur - 0.5));

  // Mode toggle & Reset button visibility
  abTrimModeSeg?.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === abEditorMode));
  abEditorWrap?.classList.toggle('mode-ab', abEditorMode === 'ab');
  abEditorWrap?.classList.toggle('is-disabled', !currentTrack || dur <= 0);
  const activeHasBounds = abEditorMode === 'ab' ? hasAb : hasTrim;
  abTrimResetBtn?.classList.toggle('hidden', !activeHasBounds);

  // Compute current timeline start/end for active mode (unless user is mid-drag)
  if (!abDragWhich) {
    let sSec = 0;
    let eSec = dur;
    if (dur > 0) {
      if (abEditorMode === 'ab') {
        sSec = (abForThis && abLoop.a != null) ? Math.max(0, Math.min(dur, abLoop.a)) : 0;
        eSec = (abForThis && abLoop.b != null) ? Math.max(sSec, Math.min(dur, abLoop.b)) : dur;
      } else {
        sSec = adj.trimStart > 0 ? Math.max(0, Math.min(dur, adj.trimStart)) : 0;
        eSec = (adj.trimEnd > 0 && adj.trimEnd < dur) ? Math.max(sSec, adj.trimEnd) : dur;
      }
    }
    renderAbTimelineVisual(sSec, eSec, dur);
  }
  updateAbTimelinePlayhead();

  // Dock progress bar overlays (always reflect both A–B loop and Trim simultaneously!)
  if (abLoopRange) {
    if (abForThis && abLoop.a != null && abLoop.b != null && dur > 0 && abLoop.b > abLoop.a) {
      abLoopRange.style.left = `${(abLoop.a / dur) * 100}%`;
      abLoopRange.style.width = `${((abLoop.b - abLoop.a) / dur) * 100}%`;
      abLoopRange.classList.remove('hidden');
    } else {
      abLoopRange.classList.add('hidden');
    }
  }
  if (trimStartZone) {
    if (adj.trimStart > 0 && dur > 0) {
      trimStartZone.style.width = `${Math.min(95, (adj.trimStart / dur) * 100)}%`;
      trimStartZone.classList.remove('hidden');
    } else {
      trimStartZone.classList.add('hidden');
    }
  }
  if (trimEndZone) {
    if (adj.trimEnd > 0 && dur > 0 && adj.trimEnd < dur) {
      trimEndZone.style.width = `${Math.min(95, ((dur - adj.trimEnd) / dur) * 100)}%`;
      trimEndZone.classList.remove('hidden');
    } else {
      trimEndZone.classList.add('hidden');
    }
  }

  if (abTrimDesc) {
    const parts = [];
    if (hasTrim) {
      parts.push(`Обрезка: ${formatTime(adj.trimStart || 0)}–${adj.trimEnd > 0 ? formatTime(adj.trimEnd) : formatTime(dur)}`);
    }
    if (hasAb) {
      parts.push(`Петля A–B: ${abLoop.a != null ? formatTime(abLoop.a) : '0:00'}–${abLoop.b != null ? formatTime(abLoop.b) : formatTime(dur)}`);
    }
    abTrimDesc.textContent = parts.length
      ? parts.join(' · ')
      : (currentTrack ? `Перетащи границы на шкале для «${currentTrack.title}»` : 'Включи трек, чтобы настроить обрезку или петлю');
  }
}

trackGainSlider?.addEventListener('input', () => {
  if (!currentTrack) return;
  const db = Number(trackGainSlider.value);
  if (trackGainVal) trackGainVal.textContent = `${db > 0 ? '+' : ''}${db} dB`;
  updateRangeFill(trackGainSlider);
  if (audioFx) audioFx.setConfig({ trackGainDb: db });
});
trackGainSlider?.addEventListener('change', () => {
  if (!currentTrack) return;
  setTrackAdj(currentTrack.id, { gainDb: Number(trackGainSlider.value) });
});
resetTrackGainBtn?.addEventListener('click', () => {
  if (!currentTrack) return;
  setTrackAdj(currentTrack.id, { gainDb: 0 });
});

abTrimModeSeg?.querySelectorAll('.seg-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    abEditorMode = btn.dataset.val === 'ab' ? 'ab' : 'trim';
    syncTrackAudioAdjustUI();
  });
});

abTrimResetBtn?.addEventListener('click', () => {
  if (!currentTrack) return;
  if (abEditorMode === 'ab') {
    abLoop = { trackId: null, a: null, b: null };
    syncTrackAudioAdjustUI();
    showToast('Петля A–B сброшена', false, true, 'check');
  } else {
    setTrackAdj(currentTrack.id, { trimStart: 0, trimEnd: 0 });
    showToast('Обрезка сброшена', false, true, 'check');
  }
});

function commitAbEditorBounds(startSec, endSec, dur, persist = true) {
  if (!currentTrack || dur <= 0) return;
  const minGap = Math.min(1.0, dur * 0.1);
  const s = Math.max(0, Math.min(dur - minGap, Math.round(startSec * 10) / 10));
  const e = Math.max(s + minGap, Math.min(dur, Math.round(endSec * 10) / 10));

  if (abEditorMode === 'ab') {
    const isFull = s <= 0.3 && e >= dur - 0.4;
    abLoop = isFull ? { trackId: null, a: null, b: null } : { trackId: currentTrack.id, a: s, b: e };
    syncTrackAudioAdjustUI();
  } else {
    const tStart = s <= 0.4 ? 0 : s;
    const tEnd = e >= dur - 0.5 ? 0 : e;
    if (persist) {
      setTrackAdj(currentTrack.id, { trimStart: tStart, trimEnd: tEnd });
    } else {
      trackAdjustments[currentTrack.id] = { ...getTrackAdj(currentTrack.id), trimStart: tStart, trimEnd: tEnd };
      syncTrackAudioAdjustUI();
    }
  }
}

function getCurrentModeBounds(dur) {
  const adj = currentTrack ? getTrackAdj(currentTrack.id) : { trimStart: 0, trimEnd: 0 };
  const abForThis = Boolean(currentTrack && abLoop.trackId === currentTrack.id);
  if (abEditorMode === 'ab') {
    const s = (abForThis && abLoop.a != null) ? abLoop.a : 0;
    const e = (abForThis && abLoop.b != null) ? abLoop.b : dur;
    return { start: Math.max(0, Math.min(dur, s)), end: Math.max(0, Math.min(dur, e)) };
  }
  const s = adj.trimStart > 0 ? adj.trimStart : 0;
  const e = (adj.trimEnd > 0 && adj.trimEnd < dur) ? adj.trimEnd : dur;
  return { start: Math.max(0, Math.min(dur, s)), end: Math.max(0, Math.min(dur, e)) };
}

function secFromAbPointer(e, dur) {
  if (!abTimeline || dur <= 0) return 0;
  const r = abTimeline.getBoundingClientRect();
  if (!r.width) return 0;
  return Math.max(0, Math.min(dur, ((e.clientX - r.left) / r.width) * dur));
}

function bindAbHandleDrag(handleEl, which) {
  if (!handleEl) return;
  handleEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !currentTrack) return;
    const dur = getEffectiveTrackDur();
    if (dur <= 0) return;
    e.preventDefault();
    e.stopPropagation();
    const bounds = getCurrentModeBounds(dur);
    abDragWhich = which;
    abDragStartSec = bounds.start;
    abDragEndSec = bounds.end;
    handleEl.classList.add('is-dragging');
    handleEl.setPointerCapture(e.pointerId);
  });
  handleEl.addEventListener('pointermove', (e) => {
    if (abDragWhich !== which || !currentTrack) return;
    const dur = getEffectiveTrackDur();
    if (dur <= 0) return;
    const minGap = Math.min(1.0, dur * 0.1);
    const sec = secFromAbPointer(e, dur);
    if (which === 'start') {
      abDragStartSec = Math.max(0, Math.min(abDragEndSec - minGap, sec));
    } else {
      abDragEndSec = Math.max(abDragStartSec + minGap, Math.min(dur, sec));
    }
    renderAbTimelineVisual(abDragStartSec, abDragEndSec, dur);
    commitAbEditorBounds(abDragStartSec, abDragEndSec, dur, false);
  });
  const endDrag = (e) => {
    if (abDragWhich !== which) return;
    const dur = getEffectiveTrackDur();
    const finalS = abDragStartSec;
    const finalE = abDragEndSec;
    abDragWhich = null;
    handleEl.classList.remove('is-dragging');
    try { handleEl.releasePointerCapture(e.pointerId); } catch {}
    if (currentTrack && dur > 0) {
      commitAbEditorBounds(finalS, finalE, dur, true);
    }
  };
  handleEl.addEventListener('pointerup', endDrag);
  handleEl.addEventListener('pointercancel', endDrag);
}
bindAbHandleDrag(abTlHandleStart, 'start');
bindAbHandleDrag(abTlHandleEnd, 'end');

abTimeline?.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !currentTrack || e.target.closest('.ab-tl-handle')) return;
  const dur = getEffectiveTrackDur();
  if (dur <= 0) return;
  const targetSec = secFromAbPointer(e, dur);
  audio.currentTime = targetSec;
  updateAbTimelinePlayhead();
});

abSnapStartBtn?.addEventListener('click', () => {
  if (!currentTrack) return;
  const dur = getEffectiveTrackDur();
  if (dur <= 0) return;
  const cur = Math.max(0, audio.currentTime || 0);
  const { end } = getCurrentModeBounds(dur);
  const minGap = Math.min(1.0, dur * 0.1);
  const nextEnd = end <= cur + minGap ? dur : end;
  commitAbEditorBounds(Math.min(cur, dur - minGap), nextEnd, dur, true);
  showToast(abEditorMode === 'ab' ? `Точка A: ${formatTime(cur)}` : `Старт трека: ${formatTime(cur)}`, false, true, 'check');
});

abSnapEndBtn?.addEventListener('click', () => {
  if (!currentTrack) return;
  const dur = getEffectiveTrackDur();
  if (dur <= 0) return;
  const cur = Math.max(0.5, audio.currentTime || 0);
  const { start } = getCurrentModeBounds(dur);
  const minGap = Math.min(1.0, dur * 0.1);
  const nextStart = start >= cur - minGap ? 0 : start;
  commitAbEditorBounds(nextStart, cur, dur, true);
  showToast(abEditorMode === 'ab' ? `Петля A–B: ${formatTime(nextStart)}–${formatTime(cur)}` : `Конец трека: ${formatTime(cur)}`, false, true, 'check');
});

// --- Micro-Fade (120ms) for smooth Pause / Resume / Manual Skip (never touches 0ms gapless!) ---
let microFadeRaf = null;
function stopMicroFade() {
  if (microFadeRaf) { cancelAnimationFrame(microFadeRaf); microFadeRaf = null; }
}

function microFadeVolume(el, fromVol, toVol, durationMs = 120, onDone = null) {
  stopMicroFade();
  if (!el || durationMs <= 0) {
    if (el) el.volume = Math.max(0, Math.min(1, toVol));
    if (onDone) onDone();
    return;
  }
  const t0 = performance.now();
  el.volume = Math.max(0, Math.min(1, fromVol));
  const step = (now) => {
    const p = Math.min(1, (now - t0) / durationMs);
    // Smooth cosine curve
    const eased = 0.5 - 0.5 * Math.cos(p * Math.PI);
    el.volume = Math.max(0, Math.min(1, fromVol + (toVol - fromVol) * eased));
    if (p < 1) microFadeRaf = requestAnimationFrame(step);
    else {
      microFadeRaf = null;
      if (onDone) onDone();
    }
  };
  microFadeRaf = requestAnimationFrame(step);
}

function microFadePause() {
  if (audio.paused) return;
  const target = getEffectiveVolume();
  microFadeVolume(audio, audio.volume, 0, 120, () => {
    audio.pause();
    audio.volume = target;
  });
}

function microFadeResume() {
  if (audioFx) audioFx.resumeIfNeeded();
  const target = getEffectiveVolume();
  audio.volume = 0;
  audio.play().then(() => {
    microFadeVolume(audio, 0, target, 120);
  }).catch(() => {
    audio.volume = target;
  });
}

if (eqPresetsSeg) {
  eqPresetsSeg.querySelectorAll('.eq-preset-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.preset;
      const vals = window.WEB_EQ_PRESETS?.[p];
      if (!vals) return;
      settings.eqPreset = p;
      settings.eqBands = [...vals];
      settings.eqEnabled = true;
      saveSettings();
      applySettingsUI();
    });
  });
}

settingCloseToTray?.addEventListener('change', () => {
  settings.closeToTray = settingCloseToTray.checked;
  saveSettings();
  applySettingsUI();
});
settingDiscordRpc?.addEventListener('change', () => {
  settings.discordRpc = settingDiscordRpc.checked;
  saveSettings();
  applySettingsUI();
  syncDiscordRpc(true);
});
settingAutoSilk?.addEventListener('change', () => {
  settings.autoSilk = settingAutoSilk.checked;
  saveSettings();
});

