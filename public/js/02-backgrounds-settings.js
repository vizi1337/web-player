// --- Reactive WebGL2 Background + Custom Background Studio ---
const bgCanvas = document.getElementById('bgCanvas');
const bgEngine = window.BackgroundEngine ? new window.BackgroundEngine(bgCanvas) : null;
if (bgEngine) {
  if (audioFx) bgEngine.setBeatProvider(() => audioFx.getBeatEnergy());
  if (bgEngine.setMediaErrorHandler) bgEngine.setMediaErrorHandler((msg) => showToast(msg, true));
  if (bgEngine.setLumaChangeHandler) bgEngine.setLumaChangeHandler(() => updateAdaptiveContrast());
}

const atmosphereEngine = window.AtmosphereEngine
  ? new window.AtmosphereEngine(document.getElementById('atmosphereCanvas'), {
      stageEl: document.getElementById('stageEl'),
      dockEl: document.getElementById('playerDock')
    })
  : null;
if (atmosphereEngine) window.__webAtmosphere = atmosphereEngine;

let activeBgPaletteRamp = null;
let lastComputedOnDarkCanvas = false;

function computeHexLuminance(hex) {
  const [r, g, b] = parseHexToRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function syncAtmosphere() {
  if (!atmosphereEngine) return;
  const atmo = { ...DEFAULT_SETTINGS.atmosphere, ...(settings.atmosphere || {}) };
  const isPlaying = !audio.paused && Boolean(currentTrack);
  const active = atmo.mode !== 'off' && (!atmo.onlyWhenPlaying || isPlaying);
  const theme = (settings.theme === 'milk' || settings.theme === 'light') ? settings.theme : 'dark';
  atmosphereEngine.setConfig({
    mode: atmo.mode,
    density: Number(atmo.density ?? 0.58),
    wind: Number(atmo.wind ?? 0.18),
    interact: atmo.interact !== false,
    theme,
    onDarkCanvas: lastComputedOnDarkCanvas,
    active
  });
}

function updateAdaptiveContrast() {
  const isPlaying = !audio.paused && Boolean(currentTrack);
  const effectiveMode = settings.bgMode === 'off'
    ? 'off'
    : (settings.bgKind === 'custom' ? 'custom' : (settings.bgMode === 'custom' ? lastShaderBgMode : settings.bgMode));
  const shouldShow = effectiveMode !== 'off' && (!settings.onlyWhenPlaying || isPlaying || isNowPlayingOpen || isFlowWebOpen);
  const theme = (settings.theme === 'milk' || settings.theme === 'light') ? settings.theme : 'dark';
  const isLightTheme = theme === 'milk' || theme === 'light';

  let luma = 0;
  if (shouldShow) {
    const intensity = Math.max(0.1, Math.min(1, Number(settings.intensity ?? 0.6)));
    if (effectiveMode === 'custom') {
      const cbg = { ...DEFAULT_SETTINGS.customBg, ...(settings.customBg || {}) };
      const mediaLuma = bgEngine?.getCustomMediaLuma ? bgEngine.getCustomMediaLuma() : 0.42;
      const dim = Math.max(0, Math.min(0.95, Number(cbg.dim ?? 0.3)));
      const str = Math.max(0, Math.min(1, Number(cbg.strength ?? 0.68)));
      const filter = normCbgFilter(cbg.filter);
      const patternBoost = (filter === 'halftone-reveal' || filter === 'dither-veil')
        ? (0.14 * str * (0.35 + mediaLuma * 0.65))
        : 0;
      luma = Math.max(0, Math.min(1, (mediaLuma * (1 - dim * 0.84) + patternBoost) * (0.45 + intensity * 0.55)));
    } else {
      const ramp = (Array.isArray(activeBgPaletteRamp) && activeBgPaletteRamp.length >= 5)
        ? activeBgPaletteRamp
        : (lastCoverPalette || window.DEFAULT_BG_PALETTE || ['#141418', '#1f1f26', '#2e2e38', '#484856', '#727284']);
      const l2 = computeHexLuminance(ramp[2]);
      const l3 = computeHexLuminance(ramp[3]);
      const l4 = computeHexLuminance(ramp[4]);
      const shaderPeak = l2 * 0.28 + l3 * 0.42 + l4 * 0.30;
      const modeScale = (effectiveMode === 'shape-waves' || effectiveMode === 'dither' || effectiveMode === 'heatwave') ? 1.05 : 0.85;
      luma = Math.max(0, Math.min(1, shaderPeak * intensity * modeScale));
    }
  }

  // On light/milk themes with an active dark shader/custom background, flip stage foreground cleanly to crisp white
  const onDarkCanvas = isLightTheme && shouldShow && luma < 0.62;
  lastComputedOnDarkCanvas = onDarkCanvas;
  appShell?.classList.toggle('bg-dark-canvas', onDarkCanvas);

  // Smooth curve: dark (<0.20) stays ultra-clean/weightless; bright/busy (>0.24) ramps seamless veil & dual-layer glyph shadow
  const t = shouldShow ? Math.max(0, Math.min(1, (luma - 0.18) / 0.52)) : 0;
  const scrimAlpha = Number((t * 0.54).toFixed(3));
  const s1 = Number((0.20 + t * 0.56).toFixed(3));
  const s2 = Number((0.18 + t * 0.52).toFixed(3));
  const i1 = Number((0.16 + t * 0.50).toFixed(3));
  const i2 = Number((0.10 + t * 0.36).toFixed(3));

  const root = document.documentElement.style;
  root.setProperty('--bg-luma', luma.toFixed(3));
  root.setProperty('--scrim-alpha', String(scrimAlpha));
  if (isLightTheme && !onDarkCanvas && !shouldShow) {
    root.setProperty('--text-shadow-soft', 'none');
    root.setProperty('--icon-shadow-soft', 'none');
  } else {
    root.setProperty('--text-shadow-soft', `0 1px 2px rgba(0, 0, 0, ${s1}), 0 4px 20px rgba(0, 0, 0, ${s2})`);
    root.setProperty('--icon-shadow-soft', `drop-shadow(0 1px 2px rgba(0, 0, 0, ${i1})) drop-shadow(0 2px 10px rgba(0, 0, 0, ${i2}))`);
  }
  appShell?.classList.toggle('bg-bright', shouldShow && luma >= 0.30);
  syncAtmosphere();
}

function applyActiveBackgroundPalette(newCoverPalette = null) {
  if (Array.isArray(newCoverPalette) && newCoverPalette.length >= 5) {
    lastCoverPalette = newCoverPalette;
  }
  const useCustom = settings.bgPaletteSource === 'custom';
  const rawList = useCustom
    ? (window.buildRampFromColors ? window.buildRampFromColors(settings.customPalette) : settings.customPalette)
    : (lastCoverPalette || window.DEFAULT_BG_PALETTE);
  activeBgPaletteRamp = rawList;
  if (bgEngine && rawList && rawList.length >= 5) {
    bgEngine.setColors(rawList);
    coverAccentHex = rawList[3] || '#ffffff';
    applyAccentColor();
  }
  updateAdaptiveContrast();
}

function syncBackgroundVisibility() {
  const isPlaying = !audio.paused && Boolean(currentTrack);
  const effectiveMode = settings.bgMode === 'off'
    ? 'off'
    : (settings.bgKind === 'custom' ? 'custom' : (settings.bgMode === 'custom' ? lastShaderBgMode : settings.bgMode));
  const shouldShow = effectiveMode !== 'off' && (!settings.onlyWhenPlaying || isPlaying || isNowPlayingOpen || isFlowWebOpen);
  document.documentElement.style.setProperty('--bg-alpha', String(settings.intensity));
  appShell.classList.toggle('bg-visible', shouldShow);
  if (bgEngine) {
    const cbg = { ...DEFAULT_SETTINGS.customBg, ...(settings.customBg || {}) };
    bgEngine.setCustomConfig({
      filter: cbg.filter,
      strength: cbg.strength,
      blur: cbg.blur,
      dim: cbg.dim,
      grain: cbg.grain,
      tint: cbg.tint,
      parallax: cbg.parallax !== false,
      beatPulse: Boolean(cbg.beatPulse)
    });
    if (effectiveMode === 'custom') {
      bgEngine.setCustomMedia({ url: cbg.url || '', kind: cbg.kind || '' });
    }
    bgEngine.setMode(effectiveMode);
    bgEngine.setSpeed(settings.bgSpeed);
    bgEngine.setActive(shouldShow);
  }
  updateAdaptiveContrast();
}

let accentAnimRaf = null;
let currentAccentRgb = [255, 255, 255];

function parseHexToRgb(hex) {
  const clean = String(hex || '#ffffff').replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean.padEnd(6, 'f').slice(0, 6);
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return [255, 255, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(rgb) {
  return '#' + rgb.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

function applyAccentColor(immediate = false) {
  const target = parseHexToRgb(coverAccentHex);
  if (accentAnimRaf) { cancelAnimationFrame(accentAnimRaf); accentAnimRaf = null; }
  if (immediate || (currentAccentRgb[0] === target[0] && currentAccentRgb[1] === target[1] && currentAccentRgb[2] === target[2])) {
    currentAccentRgb = target;
    document.documentElement.style.setProperty('--accent', rgbToHex(target));
    return;
  }
  const from = [...currentAccentRgb];
  const t0 = performance.now();
  const dur = 1200;
  const tick = (now) => {
    const p = Math.min(1, (now - t0) / dur);
    const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    currentAccentRgb = [
      from[0] + (target[0] - from[0]) * e,
      from[1] + (target[1] - from[1]) * e,
      from[2] + (target[2] - from[2]) * e
    ];
    document.documentElement.style.setProperty('--accent', rgbToHex(currentAccentRgb));
    if (p < 1) accentAnimRaf = requestAnimationFrame(tick);
    else { accentAnimRaf = null; currentAccentRgb = target; }
  };
  accentAnimRaf = requestAnimationFrame(tick);
}

function applySettingsUI() {
  const isOff = settings.bgMode === 'off';
  const bgKind = settings.bgKind === 'custom' || settings.bgMode === 'custom' ? 'custom' : 'shaders';
  settingBgEnabled.checked = !isOff;
  shaderPickerWrap.classList.toggle('is-disabled', isOff);
  shaderPickerWrap.classList.toggle('hidden', bgKind === 'custom');
  const customBgStudioWrap = document.getElementById('customBgStudioWrap');
  if (customBgStudioWrap) {
    customBgStudioWrap.classList.toggle('hidden', bgKind !== 'custom');
    customBgStudioWrap.classList.toggle('is-disabled', isOff);
  }
  const bgKindSegEl = document.getElementById('bgKindSeg');
  if (bgKindSegEl) {
    bgKindSegEl.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === bgKind));
  }
  bgBehaviorGroup.classList.toggle('is-disabled', isOff);

  shaderTiles.forEach(c => c.classList.toggle('active', bgKind === 'shaders' && c.dataset.bg === settings.bgMode));
  npShaderBtns.forEach(b => b.classList.toggle('active', b.dataset.bg === settings.bgMode));

  shapeTextRow.classList.toggle('hidden', bgKind === 'custom' || settings.bgMode !== 'shapewaves');
  const showShapeText = settings.shapeWavesText !== false;
  shapeTextSeg.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', (b.dataset.val === 'true') === showShapeText));

  // Sync Custom Background Studio controls + Palette Editor + Presets Gallery
  if (typeof syncCustomBgStudioUI === 'function') syncCustomBgStudioUI();

  settingOnlyPlaying.checked = settings.onlyWhenPlaying;
  settingIntensity.value = settings.intensity;
  settingIntensityVal.textContent = `${Math.round(settings.intensity * 100)}%`;
  updateRangeFill(settingIntensity);

  bgSpeedSeg.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', Number(b.dataset.val) === Number(settings.bgSpeed)));

  const fPos = settings.framePos || 'top-left';
  appShell.classList.remove('frame-top-left', 'frame-left', 'frame-none', 'frame-all');
  appShell.classList.add(`frame-${fPos}`);
  frameOpts.forEach(o => o.classList.toggle('active', o.dataset.frame === fPos));

  const activeTheme = (settings.theme === 'milk' || settings.theme === 'light') ? settings.theme : 'dark';
  document.documentElement.dataset.theme = activeTheme;
  const themeSegEl = document.getElementById('themeSeg');
  if (themeSegEl) {
    themeSegEl.querySelectorAll('.theme-swatch-btn').forEach(b => b.classList.toggle('active', b.dataset.val === activeTheme));
  }

  const atmo = { ...DEFAULT_SETTINGS.atmosphere, ...(settings.atmosphere || {}) };
  settings.atmosphere = atmo;
  const atmoModeSegEl = document.getElementById('atmoModeSeg');
  if (atmoModeSegEl) {
    atmoModeSegEl.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === atmo.mode));
  }
  const atmoWrapEl = document.getElementById('atmoControlsWrap');
  if (atmoWrapEl) atmoWrapEl.classList.toggle('hidden', atmo.mode === 'off');
  const atmoDensInp = document.getElementById('settingAtmoDensity');
  const atmoDensVal = document.getElementById('settingAtmoDensityVal');
  if (atmoDensInp) {
    atmoDensInp.value = String(atmo.density ?? 0.58);
    if (atmoDensVal) atmoDensVal.textContent = `${Math.round(Number(atmo.density ?? 0.58) * 100)}%`;
    updateRangeFill(atmoDensInp);
  }
  const atmoWindInp = document.getElementById('settingAtmoWind');
  const atmoWindVal = document.getElementById('settingAtmoWindVal');
  if (atmoWindInp) {
    const wv = Number(atmo.wind ?? 0.18);
    atmoWindInp.value = String(wv);
    if (atmoWindVal) atmoWindVal.textContent = `${wv > 0 ? '+' : ''}${Math.round(wv * 100)}%`;
    updateRangeFill(atmoWindInp);
  }
  const atmoInteractEl = document.getElementById('settingAtmoInteract');
  if (atmoInteractEl) atmoInteractEl.checked = atmo.interact !== false;
  const atmoOnlyPlayEl = document.getElementById('settingAtmoOnlyPlaying');
  if (atmoOnlyPlayEl) atmoOnlyPlayEl.checked = Boolean(atmo.onlyWhenPlaying);

  appShell.classList.toggle('dock-full', settings.dockStyle === 'full');
  dockStyleSeg.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === settings.dockStyle));
  if (atmosphereEngine) setTimeout(() => atmosphereEngine.refreshLayout(), 60);

  const side = settings.deckSide === 'right' ? 'right' : 'left';
  webDeckLayout.classList.toggle('deck-right', side === 'right');
  deckSideSeg.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === side));

  const dStyle = settings.deckStyle === 'cover' ? 'cover' : 'vinyl';
  webDeckLayout.classList.toggle('deck-style-cover', dStyle === 'cover');
  const deckStyleSegEl = document.getElementById('deckStyleSeg');
  if (deckStyleSegEl) {
    deckStyleSegEl.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === dStyle));
  }

  const lyrCol = settings.lyricsColor === 'cover' ? 'cover' : 'white';
  appShell.classList.toggle('lyrics-cover', lyrCol === 'cover');
  lyricsColorSeg.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === lyrCol));

  appShell.classList.remove('rad-sharp', 'rad-medium', 'rad-soft');
  appShell.classList.add(`rad-${settings.radius || 'medium'}`);
  radiusSeg.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === settings.radius));

  document.documentElement.style.setProperty('--glass-blur', `${settings.blur}px`);
  settingBlur.value = settings.blur;
  settingBlurVal.textContent = `${settings.blur}px`;
  updateRangeFill(settingBlur);

  const cf = Number(settings.crossfadeSec || 0);
  if (crossfadeSeg) {
    crossfadeSeg.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', Number(b.dataset.val) === cf));
  }

  const fm = settings.flowMode || 'balance';
  if (flowModeSeg) {
    flowModeSeg.querySelectorAll('.flow-mode-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === fm));
  }
  if (flowWebModeSeg) {
    flowWebModeSeg.querySelectorAll('.flow-mode-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === fm));
  }
  const fMood = settings.flowMood || 'any';
  if (flowMoodSeg) {
    flowMoodSeg.querySelectorAll('.fw-chip').forEach(b => b.classList.toggle('active', b.dataset.mood === fMood));
  }
  const fLang = settings.flowLang || 'any';
  if (flowLangSeg) {
    flowLangSeg.querySelectorAll('.fw-chip').forEach(b => b.classList.toggle('active', b.dataset.lang === fLang));
  }
  if (settingCloseToTray) settingCloseToTray.checked = settings.closeToTray !== false;
  if (settingDiscordRpc) settingDiscordRpc.checked = settings.discordRpc !== false;
  if (discordClientIdRow) discordClientIdRow.classList.toggle('hidden', settings.discordRpc === false);
  if (settingDiscordClientId && document.activeElement !== settingDiscordClientId) {
    settingDiscordClientId.value = settings.discordClientId || '';
  }
  if (settingLastfmApiKey && document.activeElement !== settingLastfmApiKey) {
    settingLastfmApiKey.value = settings.lastfmApiKey || '';
  }
  if (settingRestoreSession) settingRestoreSession.checked = settings.restoreSession !== false;
  if (settingAutoSilk) settingAutoSilk.checked = settings.autoSilk !== false;
  if (tauriInvoke) tauriInvoke('set_close_to_tray', { enabled: settings.closeToTray !== false }).catch(() => {});

  if (settingEqEnabled) settingEqEnabled.checked = Boolean(settings.eqEnabled);
  if (eqPanelWrap) eqPanelWrap.classList.toggle('is-disabled', !settings.eqEnabled);
  if (settingNormalizeAudio) settingNormalizeAudio.checked = Boolean(settings.normalizeAudio);
  const pRate = Math.max(0.75, Math.min(1.25, Number(settings.playbackRate || 1)));
  if (settingPlaybackRate) {
    settingPlaybackRate.value = String(pRate);
    if (settingPlaybackRateVal) settingPlaybackRateVal.textContent = `${pRate.toFixed(2)}x`;
    updateRangeFill(settingPlaybackRate);
  }
  applyPlaybackRate(pRate);
  if (settingReverbEnabled) settingReverbEnabled.checked = Boolean(settings.reverbEnabled);
  if (settingCrossfeedEnabled) settingCrossfeedEnabled.checked = Boolean(settings.crossfeedEnabled);

  const adEn = Boolean(settings.autoDuckEnabled);
  const adBr = Boolean(settings.autoDuckBrowsers);
  const adDepth = Math.max(0.2, Math.min(0.8, Number(settings.autoDuckDepth ?? 0.55)));
  const adThr = Math.max(0.01, Math.min(0.15, Number(settings.autoDuckThreshold ?? 0.035)));
  if (settingAutoDuckEnabled) settingAutoDuckEnabled.checked = adEn;
  if (autoDuckControls) autoDuckControls.classList.toggle('hidden', !adEn);
  if (settingAutoDuckBrowsers) settingAutoDuckBrowsers.checked = adBr;
  if (settingAutoDuckDepth) {
    settingAutoDuckDepth.value = String(adDepth);
    if (settingAutoDuckDepthVal) settingAutoDuckDepthVal.textContent = `${Math.round(adDepth * 100)}%`;
    updateRangeFill(settingAutoDuckDepth);
  }
  if (settingAutoDuckThreshold) {
    settingAutoDuckThreshold.value = String(adThr);
    if (settingAutoDuckThresholdVal) settingAutoDuckThresholdVal.textContent = `${(adThr * 100).toFixed(1)}%`;
    updateRangeFill(settingAutoDuckThreshold);
  }
  if (tauriInvoke) {
    tauriInvoke('set_auto_duck', {
      enabled: adEn,
      depth: adDepth,
      threshold: adThr,
      includeBrowsers: adBr
    }).catch(() => {});
  }
  if (!adEn && audioFx) audioFx.setDuckMultiplier(1.0, 0.15);

  if (eqPresetsSeg) {
    eqPresetsSeg.querySelectorAll('.eq-preset-btn').forEach(b => b.classList.toggle('active', b.dataset.preset === (settings.eqPreset || 'flat')));
  }
  syncEqSlidersUI();
  syncTrackAudioAdjustUI();
  if (audioFx) {
    const curAdj = currentTrack ? (trackAdjustments[currentTrack.id] || {}) : {};
    audioFx.setConfig({
      eqEnabled: Boolean(settings.eqEnabled),
      normalizeEnabled: Boolean(settings.normalizeAudio),
      reverbEnabled: Boolean(settings.reverbEnabled),
      crossfeedEnabled: Boolean(settings.crossfeedEnabled),
      trackGainDb: Number(curAdj.gainDb || 0),
      gains: Array.isArray(settings.eqBands) ? settings.eqBands : [0, 0, 0, 0, 0, 0, 0, 0],
      allowInit: userHasInteracted
    });
  }
  const netCfg = settings.network || { mode: 'local', relayUrl: '', proxyUrl: '' };
  const activeNetMode = netCfg.mode === 'auto' ? 'local' : (netCfg.mode || 'local');
  if (netModeSeg) {
    netModeSeg.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === activeNetMode));
    netRelayRow?.classList.toggle('hidden', activeNetMode !== 'relay');
    netProxyRow?.classList.toggle('hidden', activeNetMode !== 'proxy');
    if (netRelayInput && document.activeElement !== netRelayInput) netRelayInput.value = netCfg.relayUrl || '';
    if (netProxyInput && document.activeElement !== netProxyInput) netProxyInput.value = netCfg.proxyUrl || '';
  }

  applyActiveBackgroundPalette();
  if (bgEngine) bgEngine.setArtistText(currentTrack?.artist || 'WEB', showShapeText);
  syncBackgroundVisibility();

  // Keep #railPill locked to gear / active button across frame & dock layout transitions!
  requestAnimationFrame(updateRailPill);
  setTimeout(updateRailPill, 440);
}

let lastActiveBgMode = settings.bgMode !== 'off' ? settings.bgMode : 'grainient';
let lastShaderBgMode = (settings.bgMode && settings.bgMode !== 'off' && settings.bgMode !== 'custom') ? settings.bgMode : 'grainient';
function setBgMode(mode) {
  if (mode !== 'off') {
    lastActiveBgMode = mode;
    if (mode === 'custom') settings.bgKind = 'custom';
    else {
      settings.bgKind = 'shaders';
      lastShaderBgMode = mode;
    }
  }
  settings.bgMode = mode;
  saveSettings();
  applySettingsUI();
}

// --- Custom Background Studio, Custom Palettes & .webbg Presets ---
const bgKindSeg = document.getElementById('bgKindSeg');
const customBgDropZone = document.getElementById('customBgDropZone');
const customBgPreviewImg = document.getElementById('customBgPreviewImg');
const customBgPreviewVid = document.getElementById('customBgPreviewVid');
const customBgPlaceholderIco = document.getElementById('customBgPlaceholderIco');
const customBgFileLabel = document.getElementById('customBgFileLabel');
const customBgPickBtn = document.getElementById('customBgPickBtn');
const customBgClearBtn = document.getElementById('customBgClearBtn');
const customBgFileInput = document.getElementById('customBgFileInput');
const customBgFilterSeg = document.getElementById('customBgFilterSeg');
const settingCustomStrength = document.getElementById('settingCustomStrength');
const settingCustomStrengthVal = document.getElementById('settingCustomStrengthVal');
const settingCustomBlur = document.getElementById('settingCustomBlur');
const settingCustomBlurVal = document.getElementById('settingCustomBlurVal');
const settingCustomDim = document.getElementById('settingCustomDim');
const settingCustomDimVal = document.getElementById('settingCustomDimVal');
const settingCustomGrain = document.getElementById('settingCustomGrain');
const settingCustomGrainVal = document.getElementById('settingCustomGrainVal');
const settingCustomTint = document.getElementById('settingCustomTint');
const settingCustomTintVal = document.getElementById('settingCustomTintVal');
const settingCustomParallax = document.getElementById('settingCustomParallax');
const settingCustomBeat = document.getElementById('settingCustomBeat');
const bgPaletteSourceSeg = document.getElementById('bgPaletteSourceSeg');
const customPaletteEditor = document.getElementById('customPaletteEditor');
const bgPalettePresetsRow = document.getElementById('bgPalettePresetsRow');
const bgPaletteSwatches = document.getElementById('bgPaletteSwatches');
const bgPaletteAddColorBtn = document.getElementById('bgPaletteAddColorBtn');
const bgPresetSaveBtn = document.getElementById('bgPresetSaveBtn');
const bgPresetCopyCodeBtn = document.getElementById('bgPresetCopyCodeBtn');
const bgPresetExportBtn = document.getElementById('bgPresetExportBtn');
const bgPresetImportBtn = document.getElementById('bgPresetImportBtn');
const bgPresetImportInput = document.getElementById('bgPresetImportInput');
const bgPresetCodeRow = document.getElementById('bgPresetCodeRow');
const bgPresetCodeInput = document.getElementById('bgPresetCodeInput');
const bgPresetApplyCodeBtn = document.getElementById('bgPresetApplyCodeBtn');
const bgPresetPickFileBtn = document.getElementById('bgPresetPickFileBtn');
const bgPresetsGallery = document.getElementById('bgPresetsGallery');

function isBgFileReferenced(fileName) {
  if (!fileName) return false;
  if (settings.customBg?.fileName === fileName) return true;
  return (settings.bgPresets || []).some(p => p?.customBg?.fileName === fileName);
}

async function cleanupOrphanBgFile(fileName) {
  if (!fileName || isBgFileReferenced(fileName)) return;
  try {
    await fetch(`/api/bg/file/${encodeURIComponent(fileName)}`, { method: 'DELETE' });
  } catch {}
}

async function uploadCustomBgFile(file) {
  if (!file) return;
  const okExt = /\.(png|apng|jpe?g|webp|gif|mp4|m4v|webm|mov|ogv)$/i.test(file.name || '');
  const okMime = /^(image\/(png|apng|jpeg|webp|gif)|video\/(mp4|x-m4v|webm|quicktime|ogg))$/i.test(file.type || '');
  if (!okExt && !okMime) {
    showToast('Поддерживаются PNG, APNG, JPG, WebP, GIF, MP4, WebM, MOV', true);
    return;
  }
  showToast('Загружаем фон...', false, false, 'spin');
  try {
    const res = await fetch('/api/bg/upload', {
      method: 'POST',
      headers: {
        'Content-Type': file.type || 'application/octet-stream',
        'X-Filename': encodeURIComponent(file.name || 'custom.png')
      },
      body: file
    });
    const d = await res.json();
    if (!res.ok || !d.url) throw new Error(d.error || 'Ошибка загрузки');
    const prevFile = settings.customBg?.fileName || '';
    settings.customBg = {
      ...DEFAULT_SETTINGS.customBg,
      ...(settings.customBg || {}),
      fileName: d.fileName,
      url: d.url,
      kind: d.kind,
      label: file.name || d.fileName
    };
    settings.bgKind = 'custom';
    settings.bgMode = 'custom';
    lastActiveBgMode = 'custom';
    persistAllState(true);
    applySettingsUI();
    if (prevFile && prevFile !== d.fileName) cleanupOrphanBgFile(prevFile);
    showToast('Фон загружен', false, true, 'image');
  } catch (err) {
    showToast(err.message || 'Ошибка загрузки фона', true);
  }
}

/* ── Custom Matte HSV/HEX Color Picker (Singleton Floating Popover) ── */
const webColorPickerState = {
  el: null,
  svEl: null,
  svThumb: null,
  hueEl: null,
  hueThumb: null,
  swatchEl: null,
  hexInp: null,
  eyeBtn: null,
  h: 0,
  s: 1,
  v: 1,
  isOpen: false,
  anchorEl: null,
  onLive: null,
  onCommit: null,
  hideTimer: null,
  dragMode: null
};

function cpClamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function cpNormalizeHex(raw) {
  let s = String(raw || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(s)) {
    s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  }
  if (!/^[0-9a-f]{6}$/i.test(s)) return null;
  return '#' + s.toLowerCase();
}

function cpHexToRgb(hex) {
  const norm = cpNormalizeHex(hex) || '#ffffff';
  return {
    r: parseInt(norm.slice(1, 3), 16),
    g: parseInt(norm.slice(3, 5), 16),
    b: parseInt(norm.slice(5, 7), 16)
  };
}

function cpRgbToHex(r, g, b) {
  const toHex = (x) => cpClamp(Math.round(x), 0, 255).toString(16).padStart(2, '0');
  return '#' + toHex(r) + toHex(g) + toHex(b);
}

function cpRgbToHsv(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d > 1e-6) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

function cpHsvToRgb(h, s, v) {
  const hh = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = v - c;
  let rn = 0; let gn = 0; let bn = 0;
  if (hh < 60) { rn = c; gn = x; }
  else if (hh < 120) { rn = x; gn = c; }
  else if (hh < 180) { gn = c; bn = x; }
  else if (hh < 240) { gn = x; bn = c; }
  else if (hh < 300) { rn = x; bn = c; }
  else { rn = c; bn = x; }
  return {
    r: Math.round((rn + m) * 255),
    g: Math.round((gn + m) * 255),
    b: Math.round((bn + m) * 255)
  };
}

function syncWebColorPickerVisuals(skipHexInput) {
  const st = webColorPickerState;
  if (!st.el) return;
  const pure = cpHsvToRgb(st.h, 1, 1);
  const rgb = cpHsvToRgb(st.h, st.s, st.v);
  const hex = cpRgbToHex(rgb.r, rgb.g, rgb.b);
  st.svEl.style.backgroundColor = `rgb(${pure.r}, ${pure.g}, ${pure.b})`;
  st.svThumb.style.left = `${(st.s * 100).toFixed(2)}%`;
  st.svThumb.style.top = `${((1 - st.v) * 100).toFixed(2)}%`;
  st.svThumb.style.backgroundColor = hex;
  st.hueThumb.style.left = `${((st.h / 360) * 100).toFixed(2)}%`;
  st.hueThumb.style.backgroundColor = `rgb(${pure.r}, ${pure.g}, ${pure.b})`;
  st.swatchEl.style.backgroundColor = hex;
  if (!skipHexInput && document.activeElement !== st.hexInp) {
    st.hexInp.value = hex.slice(1).toUpperCase();
  }
  return hex;
}

function positionWebColorPicker(anchorEl) {
  const st = webColorPickerState;
  if (!st.el || !anchorEl) return;
  const ar = anchorEl.getBoundingClientRect();
  const pw = st.el.offsetWidth || 236;
  const ph = st.el.offsetHeight || 234;
  const pad = 10;
  let left = ar.left;
  if (left + pw > window.innerWidth - pad) left = window.innerWidth - pw - pad;
  if (left < pad) left = pad;
  let top = ar.bottom + 8;
  let placeAbove = false;
  if (top + ph > window.innerHeight - pad) {
    const above = ar.top - ph - 8;
    if (above >= pad) {
      top = above;
      placeAbove = true;
    } else {
      top = Math.max(pad, window.innerHeight - ph - pad);
    }
  }
  st.el.style.left = `${Math.round(left)}px`;
  st.el.style.top = `${Math.round(top)}px`;
  st.el.classList.toggle('place-above', placeAbove);
}

function closeWebColorPicker() {
  const st = webColorPickerState;
  if (!st.el || !st.isOpen) return;
  st.isOpen = false;
  st.dragMode = null;
  if (st.anchorEl) {
    st.anchorEl.closest('.palette-swatch-item')?.classList.remove('picking');
  }
  st.anchorEl = null;
  st.onLive = null;
  st.onCommit = null;
  st.el.classList.remove('open');
  clearTimeout(st.hideTimer);
  st.hideTimer = setTimeout(() => {
    if (!st.isOpen && st.el) st.el.classList.add('hidden');
  }, 190);
}

function ensureWebColorPickerEl() {
  const st = webColorPickerState;
  if (st.el) return st.el;

  const el = document.createElement('div');
  el.id = 'webColorPicker';
  el.className = 'web-color-picker hidden';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Выбор цвета');
  const hasEye = typeof window.EyeDropper === 'function';
  el.innerHTML = `
    <div class="wcp-sv">
      <div class="wcp-sv-white"></div>
      <div class="wcp-sv-black"></div>
      <div class="wcp-sv-thumb"></div>
    </div>
    <div class="wcp-hue">
      <div class="wcp-hue-thumb"></div>
    </div>
    <div class="wcp-footer">
      <span class="wcp-swatch"></span>
      <label class="wcp-hex-wrap">
        <span class="wcp-hash">#</span>
        <input class="wcp-hex-inp" type="text" maxlength="7" spellcheck="false" autocomplete="off" inputmode="text" />
      </label>
      ${hasEye ? `<button class="wcp-eyedrop-btn" type="button" aria-label="Пипетка"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m2 22 1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"/></svg></button>` : ''}
    </div>
  `;
  document.body.appendChild(el);

  st.el = el;
  st.svEl = el.querySelector('.wcp-sv');
  st.svThumb = el.querySelector('.wcp-sv-thumb');
  st.hueEl = el.querySelector('.wcp-hue');
  st.hueThumb = el.querySelector('.wcp-hue-thumb');
  st.swatchEl = el.querySelector('.wcp-swatch');
  st.hexInp = el.querySelector('.wcp-hex-inp');
  st.eyeBtn = el.querySelector('.wcp-eyedrop-btn');

  const updateSvFromEvent = (e) => {
    const r = st.svEl.getBoundingClientRect();
    if (!r.width || !r.height) return;
    st.s = cpClamp((e.clientX - r.left) / r.width, 0, 1);
    st.v = cpClamp(1 - (e.clientY - r.top) / r.height, 0, 1);
    const hex = syncWebColorPickerVisuals(false);
    if (st.onLive) st.onLive(hex);
  };

  const updateHueFromEvent = (e) => {
    const r = st.hueEl.getBoundingClientRect();
    if (!r.width) return;
    st.h = cpClamp(((e.clientX - r.left) / r.width) * 360, 0, 359.99);
    const hex = syncWebColorPickerVisuals(false);
    if (st.onLive) st.onLive(hex);
  };

  st.svEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    st.dragMode = 'sv';
    try { st.svEl.setPointerCapture?.(e.pointerId); } catch {}
    updateSvFromEvent(e);
  });
  st.svEl.addEventListener('pointermove', (e) => {
    if (st.dragMode !== 'sv') return;
    updateSvFromEvent(e);
  });
  const endSvDrag = () => {
    if (st.dragMode !== 'sv') return;
    st.dragMode = null;
    const rgb = cpHsvToRgb(st.h, st.s, st.v);
    if (st.onCommit) st.onCommit(cpRgbToHex(rgb.r, rgb.g, rgb.b));
  };
  st.svEl.addEventListener('pointerup', endSvDrag);
  st.svEl.addEventListener('pointercancel', endSvDrag);

  st.hueEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    st.dragMode = 'hue';
    try { st.hueEl.setPointerCapture?.(e.pointerId); } catch {}
    updateHueFromEvent(e);
  });
  st.hueEl.addEventListener('pointermove', (e) => {
    if (st.dragMode !== 'hue') return;
    updateHueFromEvent(e);
  });
  const endHueDrag = () => {
    if (st.dragMode !== 'hue') return;
    st.dragMode = null;
    const rgb = cpHsvToRgb(st.h, st.s, st.v);
    if (st.onCommit) st.onCommit(cpRgbToHex(rgb.r, rgb.g, rgb.b));
  };
  st.hueEl.addEventListener('pointerup', endHueDrag);
  st.hueEl.addEventListener('pointercancel', endHueDrag);

  st.hexInp.addEventListener('input', () => {
    const clean = st.hexInp.value.replace(/^#/, '');
    if (clean !== st.hexInp.value) st.hexInp.value = clean;
    const norm = cpNormalizeHex(clean);
    if (!norm) return;
    const rgb = cpHexToRgb(norm);
    const hsv = cpRgbToHsv(rgb.r, rgb.g, rgb.b);
    st.h = hsv.h;
    st.s = hsv.s;
    st.v = hsv.v;
    syncWebColorPickerVisuals(true);
    if (st.onLive) st.onLive(norm);
  });
  st.hexInp.addEventListener('change', () => {
    const norm = cpNormalizeHex(st.hexInp.value);
    if (norm) {
      st.hexInp.value = norm.slice(1).toUpperCase();
      if (st.onCommit) st.onCommit(norm);
    } else {
      syncWebColorPickerVisuals(false);
    }
  });
  st.hexInp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      st.hexInp.blur();
    }
  });

  if (st.eyeBtn) {
    st.eyeBtn.addEventListener('click', async () => {
      if (typeof window.EyeDropper !== 'function') return;
      try {
        const res = await new window.EyeDropper().open();
        const norm = cpNormalizeHex(res?.sRGBHex);
        if (!norm) return;
        const rgb = cpHexToRgb(norm);
        const hsv = cpRgbToHsv(rgb.r, rgb.g, rgb.b);
        st.h = hsv.h;
        st.s = hsv.s;
        st.v = hsv.v;
        syncWebColorPickerVisuals(false);
        if (st.onLive) st.onLive(norm);
        if (st.onCommit) st.onCommit(norm);
      } catch {}
    });
  }

  document.addEventListener('pointerdown', (e) => {
    if (!st.isOpen) return;
    if (st.el.contains(e.target)) return;
    if (st.anchorEl && st.anchorEl.closest('.palette-swatch-item')?.contains(e.target)) return;
    closeWebColorPicker();
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && st.isOpen) {
      e.preventDefault();
      e.stopPropagation();
      closeWebColorPicker();
    }
  }, true);

  window.addEventListener('resize', () => {
    if (st.isOpen && st.anchorEl) positionWebColorPicker(st.anchorEl);
  });
  document.querySelector('.viewport')?.addEventListener('scroll', () => {
    if (st.isOpen && st.anchorEl) positionWebColorPicker(st.anchorEl);
  }, { passive: true });

  return el;
}

function openWebColorPicker(anchorEl, initialHex, onLive, onCommit) {
  const st = webColorPickerState;
  if (st.isOpen && st.anchorEl === anchorEl) {
    closeWebColorPicker();
    return;
  }
  ensureWebColorPickerEl();
  clearTimeout(st.hideTimer);
  if (st.anchorEl) {
    st.anchorEl.closest('.palette-swatch-item')?.classList.remove('picking');
  }
  const norm = cpNormalizeHex(initialHex) || '#ffffff';
  const rgb = cpHexToRgb(norm);
  const hsv = cpRgbToHsv(rgb.r, rgb.g, rgb.b);
  st.h = hsv.h;
  st.s = hsv.s;
  st.v = hsv.v;
  st.anchorEl = anchorEl;
  st.onLive = onLive;
  st.onCommit = onCommit;
  st.isOpen = true;

  anchorEl.closest('.palette-swatch-item')?.classList.add('picking');
  st.el.classList.remove('hidden');
  syncWebColorPickerVisuals(false);
  positionWebColorPicker(anchorEl);
  requestAnimationFrame(() => {
    if (st.isOpen && st.el) st.el.classList.add('open');
  });
}

function renderPaletteEditorUI() {
  const isCustomPal = settings.bgPaletteSource === 'custom';
  if (bgPaletteSourceSeg) {
    bgPaletteSourceSeg.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === (isCustomPal ? 'custom' : 'cover')));
  }
  customPaletteEditor?.classList.toggle('hidden', !isCustomPal);
  if (!isCustomPal) {
    closeWebColorPicker();
    return;
  }

  const curColors = Array.isArray(settings.customPalette) && settings.customPalette.length >= 3
    ? settings.customPalette
    : [...DEFAULT_SETTINGS.customPalette];
  settings.customPalette = curColors;

  if (bgPalettePresetsRow && window.WEB_BG_PALETTES) {
    bgPalettePresetsRow.innerHTML = '';
    const curSig = curColors.join(',').toLowerCase();
    Object.entries(window.WEB_BG_PALETTES).forEach(([, preset]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'palette-preset-chip' + (preset.colors.join(',').toLowerCase() === curSig ? ' active' : '');
      const dots = [preset.colors[1], preset.colors[3], preset.colors[4]]
        .map(c => `<span class="palette-dot" style="background:${c}"></span>`).join('');
      btn.innerHTML = `<span class="palette-dots">${dots}</span><span class="palette-preset-name"></span>`;
      btn.querySelector('.palette-preset-name').textContent = preset.name;
      btn.addEventListener('click', () => {
        closeWebColorPicker();
        settings.customPalette = [...preset.colors];
        saveSettings();
        renderPaletteEditorUI();
        applyActiveBackgroundPalette();
      });
      bgPalettePresetsRow.appendChild(btn);
    });
  }

  if (bgPaletteSwatches) {
    bgPaletteSwatches.innerHTML = '';
    curColors.forEach((hex, idx) => {
      const safeHex = cpNormalizeHex(hex) || '#888888';
      const item = document.createElement('div');
      item.className = 'palette-swatch-item';
      item.innerHTML = `
        <button class="palette-color-btn" type="button" style="background:${safeHex}" aria-label="Изменить цвет"></button>
        <span class="palette-hex-lbl">${safeHex}</span>
        ${curColors.length > 3 ? `<button class="palette-rm-btn" type="button" aria-label="Удалить цвет"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg></button>` : ''}
      `;
      const swatchBtn = item.querySelector('.palette-color-btn');
      const lbl = item.querySelector('.palette-hex-lbl');
      const openForThis = () => {
        openWebColorPicker(
          swatchBtn,
          settings.customPalette[idx] || safeHex,
          (liveHex) => {
            settings.customPalette[idx] = liveHex;
            swatchBtn.style.backgroundColor = liveHex;
            lbl.textContent = liveHex;
            applyActiveBackgroundPalette();
          },
          (finalHex) => {
            settings.customPalette[idx] = finalHex;
            swatchBtn.style.backgroundColor = finalHex;
            lbl.textContent = finalHex;
            saveSettings();
            applyActiveBackgroundPalette();
            if (bgPalettePresetsRow && window.WEB_BG_PALETTES) {
              const curSig = settings.customPalette.join(',').toLowerCase();
              const presets = Object.values(window.WEB_BG_PALETTES);
              bgPalettePresetsRow.querySelectorAll('.palette-preset-chip').forEach((chip, i) => {
                chip.classList.toggle('active', presets[i]?.colors.join(',').toLowerCase() === curSig);
              });
            }
          }
        );
      };
      swatchBtn.addEventListener('click', openForThis);
      lbl.addEventListener('click', openForThis);
      item.querySelector('.palette-rm-btn')?.addEventListener('click', () => {
        if (settings.customPalette.length <= 3) return;
        closeWebColorPicker();
        settings.customPalette.splice(idx, 1);
        saveSettings();
        renderPaletteEditorUI();
        applyActiveBackgroundPalette();
      });
      bgPaletteSwatches.appendChild(item);
    });
  }
  if (bgPaletteAddColorBtn) {
    bgPaletteAddColorBtn.classList.toggle('hidden', curColors.length >= 5);
  }
}

function renderBgPresetsGallery() {
  if (!bgPresetsGallery) return;
  const list = Array.isArray(settings.bgPresets) ? settings.bgPresets : [];
  bgPresetsGallery.innerHTML = '';
  if (!list.length) {
    bgPresetsGallery.innerHTML = '<div class="bg-presets-empty">Сохранённых пресетов пока нет — настрой фон и нажми «Сохранить»</div>';
    return;
  }
  list.forEach((p, idx) => {
    const card = document.createElement('div');
    card.className = 'bg-preset-card';
    const pal = Array.isArray(p.customPalette) && p.customPalette.length >= 3 ? p.customPalette : DEFAULT_SETTINGS.customPalette;
    const grad = `linear-gradient(135deg, ${pal[0]}, ${pal[Math.min(2, pal.length - 1)]}, ${pal[pal.length - 1]})`;
    const isMediaImg = p.bgKind === 'custom' && p.customBg?.url && p.customBg?.kind !== 'video';
    const normF = normCbgFilter(p.customBg?.filter);
    const subLabel = p.bgKind === 'custom'
      ? `Свой · ${CBG_FILTER_LABELS[normF] || normF}`
      : (p.bgMode || 'grainient');

    card.innerHTML = `
      <div class="bg-preset-thumb" style="background:${grad}">
        ${isMediaImg ? `<img src="${p.customBg.url}" alt="" loading="lazy" />` : ''}
      </div>
      <div class="bg-preset-meta">
        <div class="bg-preset-name"></div>
        <div class="bg-preset-sub"></div>
      </div>
      <button class="bg-preset-del" type="button">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>
      </button>
    `;
    card.querySelector('.bg-preset-name').textContent = p.name || `Пресет ${idx + 1}`;
    card.querySelector('.bg-preset-sub').textContent = subLabel;

    card.addEventListener('click', () => {
      applyBgPresetObject(p);
      showToast(`Применён «${p.name || 'Пресет'}»`, false, true, 'check');
    });
    card.querySelector('.bg-preset-del').addEventListener('click', (e) => {
      e.stopPropagation();
      const removedFile = p.customBg?.fileName || '';
      settings.bgPresets.splice(idx, 1);
      persistAllState(true);
      renderBgPresetsGallery();
      if (removedFile) cleanupOrphanBgFile(removedFile);
      showToast('Пресет удалён', false, true, 'trash');
    });
    bgPresetsGallery.appendChild(card);
  });
}

function buildCurrentBgPresetSnapshot(name) {
  const cbg = { ...DEFAULT_SETTINGS.customBg, ...(settings.customBg || {}) };
  return {
    v: 1,
    id: `bgp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: name || (settings.bgKind === 'custom' ? (cbg.label || `Свой (${cbg.filter})`) : `${settings.bgMode}`),
    bgKind: settings.bgKind === 'custom' ? 'custom' : 'shaders',
    bgMode: settings.bgMode === 'off' ? lastActiveBgMode : settings.bgMode,
    intensity: settings.intensity,
    bgSpeed: settings.bgSpeed,
    onlyWhenPlaying: settings.onlyWhenPlaying,
    bgPaletteSource: settings.bgPaletteSource || 'cover',
    customPalette: [...(settings.customPalette || DEFAULT_SETTINGS.customPalette)],
    customBg: cbg
  };
}

function applyBgPresetObject(p) {
  if (!p || typeof p !== 'object') return;
  settings.bgKind = p.bgKind === 'custom' ? 'custom' : 'shaders';
  settings.bgMode = p.bgKind === 'custom' ? 'custom' : (p.bgMode || 'grainient');
  if (settings.bgMode !== 'off') lastActiveBgMode = settings.bgMode;
  if (settings.bgMode !== 'off' && settings.bgMode !== 'custom') lastShaderBgMode = settings.bgMode;
  if (typeof p.intensity === 'number') settings.intensity = Math.max(0.2, Math.min(0.95, p.intensity));
  if (typeof p.bgSpeed === 'number') settings.bgSpeed = p.bgSpeed;
  if (typeof p.onlyWhenPlaying === 'boolean') settings.onlyWhenPlaying = p.onlyWhenPlaying;
  settings.bgPaletteSource = p.bgPaletteSource === 'custom' ? 'custom' : 'cover';
  if (Array.isArray(p.customPalette) && p.customPalette.length >= 3) {
    settings.customPalette = p.customPalette.slice(0, 5);
  }
  if (p.customBg && typeof p.customBg === 'object') {
    settings.customBg = { ...DEFAULT_SETTINGS.customBg, ...p.customBg, filter: normCbgFilter(p.customBg.filter) };
  }
  persistAllState(true);
  applySettingsUI();
}

function encodeBgPresetCode(obj) {
  const slim = {
    v: 1,
    name: obj.name,
    bgKind: obj.bgKind,
    bgMode: obj.bgMode,
    intensity: obj.intensity,
    bgSpeed: obj.bgSpeed,
    bgPaletteSource: obj.bgPaletteSource,
    customPalette: obj.customPalette,
    customBg: obj.customBg ? {
      filter: obj.customBg.filter,
      strength: obj.customBg.strength,
      blur: obj.customBg.blur,
      dim: obj.customBg.dim,
      grain: obj.customBg.grain,
      tint: obj.customBg.tint,
      parallax: obj.customBg.parallax,
      beatPulse: obj.customBg.beatPulse
    } : undefined
  };
  const json = JSON.stringify(slim);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return 'WEBBG1:' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBgPresetCode(code) {
  const clean = String(code || '').trim();
  if (!clean.startsWith('WEBBG1:')) throw new Error('Нужен код формата WEBBG1:...');
  const b64 = clean.slice(7).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(bytes));
}

const CBG_FILTER_LABELS = {
  clean: 'Чистый',
  'dither-veil': 'Dither Veil',
  'halftone-reveal': 'Halftone Reveal',
  liquid: 'Liquid'
};
function normCbgFilter(f) {
  return typeof window.normalizeCustomFilter === 'function' ? window.normalizeCustomFilter(f) : (f || 'clean');
}

function syncCustomBgStudioUI() {
  const cbg = { ...DEFAULT_SETTINGS.customBg, ...(settings.customBg || {}) };
  cbg.filter = normCbgFilter(cbg.filter);
  settings.customBg = cbg;

  // Preview thumbnail
  if (customBgPreviewImg && customBgPreviewVid && customBgPlaceholderIco) {
    if (cbg.url && cbg.kind === 'video') {
      customBgPreviewImg.classList.add('hidden');
      customBgPlaceholderIco.classList.add('hidden');
      customBgPreviewVid.classList.remove('hidden');
      if (customBgPreviewVid.dataset.src !== cbg.url) {
        customBgPreviewVid.dataset.src = cbg.url;
        customBgPreviewVid.src = cbg.url;
        customBgPreviewVid.play().catch(() => {});
      }
    } else if (cbg.url) {
      customBgPreviewVid.classList.add('hidden');
      customBgPreviewVid.pause();
      customBgPlaceholderIco.classList.add('hidden');
      customBgPreviewImg.classList.remove('hidden');
      if (customBgPreviewImg.src !== location.origin + cbg.url) customBgPreviewImg.src = cbg.url;
    } else {
      customBgPreviewImg.classList.add('hidden');
      customBgPreviewVid.classList.add('hidden');
      customBgPreviewVid.pause();
      customBgPlaceholderIco.classList.remove('hidden');
    }
  }
  if (customBgFileLabel) {
    customBgFileLabel.textContent = cbg.url ? (cbg.label || cbg.fileName || 'Пользовательский фон') : 'Перетащи арт, GIF или видео';
  }
  customBgClearBtn?.classList.toggle('hidden', !cbg.url);

  if (customBgFilterSeg) {
    customBgFilterSeg.querySelectorAll('.cbg-filter-pill').forEach(b => b.classList.toggle('active', b.dataset.filter === (cbg.filter || 'clean')));
  }

  const sliderPairs = [
    [settingCustomStrength, settingCustomStrengthVal, cbg.strength],
    [settingCustomBlur, settingCustomBlurVal, cbg.blur],
    [settingCustomDim, settingCustomDimVal, cbg.dim],
    [settingCustomGrain, settingCustomGrainVal, cbg.grain],
    [settingCustomTint, settingCustomTintVal, cbg.tint]
  ];
  for (const [inp, valEl, num] of sliderPairs) {
    if (!inp) continue;
    inp.value = Number(num ?? 0);
    if (valEl) valEl.textContent = `${Math.round(Number(num ?? 0) * 100)}%`;
    updateRangeFill(inp);
  }
  if (settingCustomParallax) settingCustomParallax.checked = cbg.parallax !== false;
  if (settingCustomBeat) settingCustomBeat.checked = Boolean(cbg.beatPulse);

  renderPaletteEditorUI();
  renderBgPresetsGallery();
}

// Bind Custom Background Studio listeners
bgKindSeg?.querySelectorAll('.seg-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const val = btn.dataset.val === 'custom' ? 'custom' : 'shaders';
    settings.bgKind = val;
    if (settings.bgMode !== 'off') {
      settings.bgMode = val === 'custom' ? 'custom' : lastShaderBgMode;
      lastActiveBgMode = settings.bgMode;
    }
    saveSettings();
    applySettingsUI();
  });
});

customBgPickBtn?.addEventListener('click', () => customBgFileInput?.click());
customBgFileInput?.addEventListener('change', () => {
  const f = customBgFileInput.files?.[0];
  customBgFileInput.value = '';
  if (f) uploadCustomBgFile(f);
});
customBgClearBtn?.addEventListener('click', () => {
  const oldFile = settings.customBg?.fileName || '';
  settings.customBg = { ...settings.customBg, fileName: '', url: '', kind: '', label: '' };
  persistAllState(true);
  applySettingsUI();
  if (oldFile) cleanupOrphanBgFile(oldFile);
  showToast('Фон очищен', false, true, 'trash');
});

if (customBgDropZone) {
  ['dragenter', 'dragover'].forEach(ev => {
    customBgDropZone.addEventListener(ev, (e) => {
      e.preventDefault();
      e.stopPropagation();
      customBgDropZone.classList.add('is-dragover');
    });
  });
  ['dragleave', 'drop'].forEach(ev => {
    customBgDropZone.addEventListener(ev, (e) => {
      e.preventDefault();
      e.stopPropagation();
      customBgDropZone.classList.remove('is-dragover');
    });
  });
  customBgDropZone.addEventListener('drop', (e) => {
    const f = e.dataTransfer?.files?.[0];
    if (f) uploadCustomBgFile(f);
  });
}

customBgFilterSeg?.querySelectorAll('.cbg-filter-pill').forEach(btn => {
  btn.addEventListener('click', () => {
    settings.customBg = { ...DEFAULT_SETTINGS.customBg, ...(settings.customBg || {}), filter: btn.dataset.filter || 'clean' };
    saveSettings();
    applySettingsUI();
  });
});

[
  [settingCustomStrength, settingCustomStrengthVal, 'strength'],
  [settingCustomBlur, settingCustomBlurVal, 'blur'],
  [settingCustomDim, settingCustomDimVal, 'dim'],
  [settingCustomGrain, settingCustomGrainVal, 'grain'],
  [settingCustomTint, settingCustomTintVal, 'tint']
].forEach(([inp, valEl, key]) => {
  inp?.addEventListener('input', () => {
    const v = Number(inp.value);
    settings.customBg = { ...DEFAULT_SETTINGS.customBg, ...(settings.customBg || {}), [key]: v };
    if (valEl) valEl.textContent = `${Math.round(v * 100)}%`;
    updateRangeFill(inp);
    saveSettings();
    syncBackgroundVisibility();
  });
});

settingCustomParallax?.addEventListener('change', () => {
  settings.customBg = { ...DEFAULT_SETTINGS.customBg, ...(settings.customBg || {}), parallax: settingCustomParallax.checked };
  saveSettings();
  syncBackgroundVisibility();
});

settingCustomBeat?.addEventListener('change', () => {
  const on = settingCustomBeat.checked;
  settings.customBg = { ...DEFAULT_SETTINGS.customBg, ...(settings.customBg || {}), beatPulse: on };
  if (on && audioFx && userHasInteracted) audioFx.ensureInit();
  saveSettings();
  syncBackgroundVisibility();
});

bgPaletteSourceSeg?.querySelectorAll('.seg-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    settings.bgPaletteSource = btn.dataset.val === 'custom' ? 'custom' : 'cover';
    saveSettings();
    renderPaletteEditorUI();
    applyActiveBackgroundPalette();
  });
});

bgPaletteAddColorBtn?.addEventListener('click', () => {
  if (!Array.isArray(settings.customPalette)) settings.customPalette = [...DEFAULT_SETTINGS.customPalette];
  if (settings.customPalette.length >= 5) return;
  settings.customPalette.push('#8b5cf6');
  saveSettings();
  renderPaletteEditorUI();
  applyActiveBackgroundPalette();
});

bgPresetSaveBtn?.addEventListener('click', () => {
  const count = (settings.bgPresets || []).length + 1;
  const cbg = settings.customBg || {};
  const autoName = settings.bgKind === 'custom'
    ? (cbg.label ? cbg.label.replace(/\.[^.]+$/, '').slice(0, 22) : `Свой #${count}`)
    : `${settings.bgMode} #${count}`;
  const snap = buildCurrentBgPresetSnapshot(autoName);
  if (!Array.isArray(settings.bgPresets)) settings.bgPresets = [];
  settings.bgPresets.unshift(snap);
  if (settings.bgPresets.length > 24) settings.bgPresets.pop();
  persistAllState(true);
  renderBgPresetsGallery();
  showToast('Пресет сохранён', false, true, 'check');
});

bgPresetCopyCodeBtn?.addEventListener('click', async () => {
  try {
    const code = encodeBgPresetCode(buildCurrentBgPresetSnapshot('WEB Preset'));
    await navigator.clipboard.writeText(code);
    showToast('Код WEBBG1 скопирован', false, true, 'check');
  } catch {
    showToast('Не удалось скопировать код', true);
  }
});

bgPresetExportBtn?.addEventListener('click', async () => {
  const snap = buildCurrentBgPresetSnapshot('WEB Background');
  // Optionally embed custom image/GIF up to 8MB right inside .webbg so friends get the art in one file!
  if (snap.bgKind === 'custom' && snap.customBg?.url && snap.customBg?.kind !== 'video') {
    try {
      const r = await fetch(snap.customBg.url);
      if (r.ok) {
        const blob = await r.blob();
        if (blob.size <= 8 * 1024 * 1024) {
          snap.embeddedMedia = await new Promise((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve({ filename: snap.customBg.label || snap.customBg.fileName, dataUrl: fr.result });
            fr.onerror = reject;
            fr.readAsDataURL(blob);
          });
        }
      }
    } catch {}
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' }));
  a.download = `${(snap.name || 'web-bg').replace(/[^a-zA-Z0-9а-яА-ЯёЁ_-]/g, '_')}.webbg`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  showToast('Пресет .webbg экспортирован', false, true, 'check');
});

bgPresetImportBtn?.addEventListener('click', () => {
  bgPresetCodeRow?.classList.toggle('hidden');
  if (bgPresetCodeRow && !bgPresetCodeRow.classList.contains('hidden')) bgPresetCodeInput?.focus();
});
bgPresetPickFileBtn?.addEventListener('click', () => bgPresetImportInput?.click());

bgPresetApplyCodeBtn?.addEventListener('click', () => {
  const raw = bgPresetCodeInput?.value.trim() || '';
  if (!raw) return;
  try {
    const obj = raw.startsWith('WEBBG1:') ? decodeBgPresetCode(raw) : JSON.parse(raw);
    applyBgPresetObject(obj);
    if (!Array.isArray(settings.bgPresets)) settings.bgPresets = [];
    settings.bgPresets.unshift(buildCurrentBgPresetSnapshot(obj.name || 'Импорт'));
    persistAllState(true);
    renderBgPresetsGallery();
    bgPresetCodeInput.value = '';
    bgPresetCodeRow?.classList.add('hidden');
    showToast('Пресет импортирован', false, true, 'check');
  } catch (err) {
    showToast(err.message || 'Неверный код пресета', true);
  }
});

bgPresetImportInput?.addEventListener('change', async () => {
  const f = bgPresetImportInput.files?.[0];
  bgPresetImportInput.value = '';
  if (!f) return;
  try {
    const text = await f.text();
    const obj = text.trim().startsWith('WEBBG1:') ? decodeBgPresetCode(text.trim()) : JSON.parse(text);
    // If .webbg embeds an image/GIF, upload it cleanly onto disk in data/custom-backgrounds/
    if (obj.embeddedMedia?.dataUrl) {
      const up = await fetch('/api/bg/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: obj.embeddedMedia.filename || 'imported.png', dataUrl: obj.embeddedMedia.dataUrl })
      });
      const ud = await up.json();
      if (up.ok && ud.url) {
        obj.customBg = { ...(obj.customBg || {}), fileName: ud.fileName, url: ud.url, kind: ud.kind, label: obj.embeddedMedia.filename || ud.fileName };
      }
      delete obj.embeddedMedia;
    }
    applyBgPresetObject(obj);
    if (!Array.isArray(settings.bgPresets)) settings.bgPresets = [];
    settings.bgPresets.unshift(buildCurrentBgPresetSnapshot(obj.name || f.name.replace(/\.webbg$/i, '')));
    persistAllState(true);
    renderBgPresetsGallery();
    bgPresetCodeRow?.classList.add('hidden');
    showToast('Файл .webbg импортирован', false, true, 'check');
  } catch (err) {
    showToast(err.message || 'Ошибка чтения .webbg', true);
  }
});

// Settings listeners
prefTabs.forEach(tab => {
  tab.addEventListener('click', () => {
    prefTabs.forEach(t => t.classList.toggle('active', t === tab));
    Object.entries(prefPanes).forEach(([k, el]) => el && el.classList.toggle('hidden', k !== tab.dataset.prefTab));
    if (tab.dataset.prefTab === 'net') refreshNetworkStatus(false);
    if (tab.dataset.prefTab === 'blacklist') renderBlacklistSettings();
  });
});

async function refreshNetworkStatus(force = false) {
  if (!netStatusDesc) return;
  if (force) netStatusDesc.textContent = 'Проверка локального прокси...';
  try {
    const res = await fetch(`/api/network-status${force ? '?refresh=1' : ''}`);
    const st = await res.json();
    const setDot = (el, cls) => { if (el) el.className = `net-dot ${cls}`; };
    setDot(netDotSc, st.soundcloud?.ok ? 'ok' : 'err');
    setDot(netDotCatalog, st.spotify?.ok ? 'ok' : 'err');
    setDot(netDotMirrors, st.youtube?.ok ? 'ok' : 'err');
    if (st.relayUrl && netRelayInput && !netRelayInput.value) {
      netRelayInput.value = st.relayUrl;
    }
    const parts = [];
    if (st.mode === 'local' && st.localProxyPort) {
      const strats = st.dpiStrategies && typeof st.dpiStrategies === 'object' ? Object.values(st.dpiStrategies) : [];
      const modeTag = strats.length ? `DoH + ${strats[0]}` : 'DoH + adaptive DPI';
      parts.push(`127.0.0.1:${st.localProxyPort} (${modeTag})`);
    }
    else if (st.mode === 'relay') parts.push(st.relay?.ok ? `Relay ${st.relay.ms}ms` : 'Relay не настроен');
    else if (st.mode === 'direct') parts.push('Прямое соединение (Zapret / VPN)');
    if (st.soundcloud?.ok) parts.push(`SC ${st.soundcloud.ms}ms`);
    if (st.spotify?.ok) parts.push(`Spotify ${st.spotify.ms}ms`);
    if (st.youtube?.ok) parts.push(`Audio ${st.youtube.ms}ms`);
    netStatusDesc.textContent = parts.length ? parts.join(' · ') : 'Источники не отвечают';
  } catch {
    netStatusDesc.textContent = 'Не удалось проверить сеть';
  }
}

if (netModeSeg) {
  netModeSeg.querySelectorAll('.seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      settings.network = { ...(settings.network || {}), mode: btn.dataset.val };
      persistAllState(true);
      applySettingsUI();
      refreshNetworkStatus(true);
    });
  });
}
if (netRelayInput) {
  netRelayInput.addEventListener('change', () => {
    settings.network = { ...(settings.network || {}), relayUrl: netRelayInput.value.trim() };
    persistAllState(true);
    refreshNetworkStatus(true);
  });
}
if (netProxyInput) {
  netProxyInput.addEventListener('change', () => {
    settings.network = { ...(settings.network || {}), proxyUrl: netProxyInput.value.trim() };
    persistAllState(true);
    refreshNetworkStatus(true);
  });
}
if (settingLastfmApiKey) {
  settingLastfmApiKey.addEventListener('change', () => {
    settings.lastfmApiKey = settingLastfmApiKey.value.trim();
    persistAllState(true);
    showToast(settings.lastfmApiKey ? 'Last.fm ключ сохранён' : 'Last.fm ключ очищен', false, true, 'check');
  });
}
if (netRefreshBtn) {
  netRefreshBtn.addEventListener('click', () => refreshNetworkStatus(true));
}

settingBgEnabled.addEventListener('change', () => setBgMode(settingBgEnabled.checked ? lastActiveBgMode : 'off'));
shaderTiles.forEach(c => c.addEventListener('click', () => setBgMode(c.dataset.bg)));
npShaderBtns.forEach(b => b.addEventListener('click', () => setBgMode(b.dataset.bg)));

shapeTextSeg.querySelectorAll('.seg-btn').forEach(btn => {
  btn.addEventListener('click', () => { settings.shapeWavesText = btn.dataset.val === 'true'; saveSettings(); applySettingsUI(); });
});
settingOnlyPlaying.addEventListener('change', () => { settings.onlyWhenPlaying = settingOnlyPlaying.checked; saveSettings(); syncBackgroundVisibility(); });
settingIntensity.addEventListener('input', () => {
  settings.intensity = Number(settingIntensity.value);
  settingIntensityVal.textContent = `${Math.round(settings.intensity * 100)}%`;
  updateRangeFill(settingIntensity);
  saveSettings();
  syncBackgroundVisibility();
});
bgSpeedSeg.querySelectorAll('.seg-btn').forEach(btn => {
  btn.addEventListener('click', () => { settings.bgSpeed = Number(btn.dataset.val); saveSettings(); applySettingsUI(); });
});
frameOpts.forEach(opt => {
  opt.addEventListener('click', () => { settings.framePos = opt.dataset.frame; saveSettings(); applySettingsUI(); });
});
document.getElementById('themeSeg')?.querySelectorAll('.theme-swatch-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const v = btn.dataset.val;
    settings.theme = (v === 'milk' || v === 'light') ? v : 'dark';
    saveSettings();
    applySettingsUI();
  });
});

document.getElementById('atmoModeSeg')?.querySelectorAll('.seg-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const m = btn.dataset.val === 'snow' ? 'snow' : (btn.dataset.val === 'rain' ? 'rain' : 'off');
    settings.atmosphere = { ...DEFAULT_SETTINGS.atmosphere, ...(settings.atmosphere || {}), mode: m };
    saveSettings();
    applySettingsUI();
  });
});
document.getElementById('settingAtmoDensity')?.addEventListener('input', (e) => {
  const v = Number(e.target.value);
  settings.atmosphere = { ...DEFAULT_SETTINGS.atmosphere, ...(settings.atmosphere || {}), density: v };
  const valEl = document.getElementById('settingAtmoDensityVal');
  if (valEl) valEl.textContent = `${Math.round(v * 100)}%`;
  updateRangeFill(e.target);
  saveSettings();
  syncAtmosphere();
});
document.getElementById('settingAtmoWind')?.addEventListener('input', (e) => {
  const v = Number(e.target.value);
  settings.atmosphere = { ...DEFAULT_SETTINGS.atmosphere, ...(settings.atmosphere || {}), wind: v };
  const valEl = document.getElementById('settingAtmoWindVal');
  if (valEl) valEl.textContent = `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;
  updateRangeFill(e.target);
  saveSettings();
  syncAtmosphere();
});
document.getElementById('settingAtmoInteract')?.addEventListener('change', (e) => {
  settings.atmosphere = { ...DEFAULT_SETTINGS.atmosphere, ...(settings.atmosphere || {}), interact: e.target.checked };
  saveSettings();
  syncAtmosphere();
});
document.getElementById('settingAtmoOnlyPlaying')?.addEventListener('change', (e) => {
  settings.atmosphere = { ...DEFAULT_SETTINGS.atmosphere, ...(settings.atmosphere || {}), onlyWhenPlaying: e.target.checked };
  saveSettings();
  syncAtmosphere();
});

dockStyleSeg.querySelectorAll('.seg-btn').forEach(btn => {
  btn.addEventListener('click', () => { settings.dockStyle = btn.dataset.val; saveSettings(); applySettingsUI(); });
});
deckSideSeg.querySelectorAll('.seg-btn').forEach(btn => {
  btn.addEventListener('click', () => { settings.deckSide = btn.dataset.val; saveSettings(); applySettingsUI(); });
});
document.getElementById('deckStyleSeg')?.querySelectorAll('.seg-btn').forEach(btn => {
  btn.addEventListener('click', () => { settings.deckStyle = btn.dataset.val === 'cover' ? 'cover' : 'vinyl'; saveSettings(); applySettingsUI(); });
});
lyricsColorSeg.querySelectorAll('.seg-btn').forEach(btn => {
  btn.addEventListener('click', () => { settings.lyricsColor = btn.dataset.val; saveSettings(); applySettingsUI(); });
});
radiusSeg.querySelectorAll('.seg-btn').forEach(btn => {
  btn.addEventListener('click', () => { settings.radius = btn.dataset.val; saveSettings(); applySettingsUI(); });
});
settingBlur.addEventListener('input', () => {
  const blurPx = Math.round(Number(settingBlur.value));
  settings.blur = blurPx;
  document.documentElement.style.setProperty('--glass-blur', `${blurPx}px`);
  settingBlurVal.textContent = `${blurPx}px`;
  saveSettings();
});
if (crossfadeSeg) {
  crossfadeSeg.querySelectorAll('.seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      settings.crossfadeSec = Number(btn.dataset.val) || 0;
      saveSettings();
      applySettingsUI();
    });
  });
}
resetSettingsBtn.addEventListener('click', () => {
  settings = {
    ...DEFAULT_SETTINGS,
    customBg: { ...DEFAULT_SETTINGS.customBg },
    atmosphere: { ...DEFAULT_SETTINGS.atmosphere },
    customPalette: [...DEFAULT_SETTINGS.customPalette],
    bgPresets: Array.isArray(settings.bgPresets) ? settings.bgPresets : []
  };
  lastActiveBgMode = 'grainient';
  lastShaderBgMode = 'grainient';
  persistAllState(true);
  applySettingsUI();
  showToast('', false, true, 'reset');
});

