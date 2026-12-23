'use strict';

// WEB 0.3.0 — 64s 1920x1080 Deterministic HyperFrames Controller
(function () {
  const TRACKS = [
    { order: 1,  artist: 'dontneedaglory',          title: 'Компромат',         coverFile: 'assets/covers/track-01.jpg', covId: 'cov-01', palette: [[59,48,108],[184,119,237],[254,253,254]], shader: 'grainient',     shaderLabel: 'Grainient' },
    { order: 2,  artist: 'ONDA ANDAR',              title: 'suomi mania',       coverFile: 'assets/covers/track-05.jpg', covId: 'cov-05', palette: [[8,40,67],[3,135,185],[55,146,197]],     shader: 'aurora',        shaderLabel: 'Aurora' },
    { order: 3,  artist: 'AQUAKEY',                 title: 'No Trust',          coverFile: 'assets/covers/track-06.jpg', covId: 'cov-06', palette: [[25,17,17],[243,166,120],[217,201,88]],  shader: 'heatwave',      shaderLabel: 'Heatwave' },
    { order: 4,  artist: 'Автоспорт',               title: 'Пятый день недели', coverFile: 'assets/covers/track-02.jpg', covId: 'cov-02', palette: [[25,26,24],[102,103,89],[134,136,123]],  shader: 'dither',        shaderLabel: 'Dither' },
    { order: 5,  artist: 'Poshlaya Molly',          title: 'Ханнамонтана',      coverFile: 'assets/covers/track-03.jpg', covId: 'cov-03', palette: [[112,8,53],[195,108,110],[183,225,211]], shader: 'iridescence',   shaderLabel: 'Iridescence' },
    { order: 6,  artist: 'ONDA ANDAR',              title: 'cachalot',          coverFile: 'assets/covers/track-04.jpg', covId: 'cov-04', palette: [[11,17,24],[106,86,75],[182,131,123]],   shader: 'microslats',    shaderLabel: 'Micro Slats' },
    { order: 7,  artist: 'Sqwore',                  title: 'Звезда упала',      coverFile: 'assets/covers/track-09.jpg', covId: 'cov-09', palette: [[9,46,75],[41,152,197],[59,197,216]],    shader: 'shapewaves',    shaderLabel: 'Shape Waves' },
    { order: 8,  artist: 'Heronwater',              title: 'Зависим',           coverFile: 'assets/covers/track-10.jpg', covId: 'cov-10', palette: [[8,8,8],[249,52,27],[215,153,105]],      shader: 'pixel-blast',   shaderLabel: 'Pixel Blast' },
    { order: 9,  artist: 'benjamingotbenz',         title: '¥$£ Luv',           coverFile: 'assets/covers/track-07.jpg', covId: 'cov-07', palette: [[8,8,8],[8,27,55],[28,106,184]],         shader: 'side-rays',     shaderLabel: 'Side Rays' },
    { order: 10, artist: 'СТИНТ',                   title: 'ты не поймёшь',     coverFile: 'assets/covers/track-12.jpg', covId: 'cov-12', palette: [[8,9,25],[8,22,136],[21,70,103]],        shader: 'ascii',         shaderLabel: 'Gradient ASCII' },
    { order: 11, artist: 'benjamingotbenz, AQUAKEY',title: '2007 summer',       coverFile: 'assets/covers/track-08.jpg', covId: 'cov-08', palette: [[53,53,46],[166,164,136],[232,228,227]], shader: 'crt',           shaderLabel: 'CRT Warp' },
    { order: 12, artist: 'Три дня дождя',           title: 'Я и одиночество',   coverFile: 'assets/covers/track-11.jpg', covId: 'cov-11', palette: [[8,8,8],[90,13,14],[139,27,23]],         shader: 'letter-glitch', shaderLabel: 'Letter Glitch' }
  ];

  const toHex = (rgb) => '#' + rgb.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

  // Build rich 5-stop hex ramp from each track's real 3-color extracted palette
  function make5StopRamp(pal) {
    const [c1, c2, c3] = pal;
    const dark0 = c1.map(v => Math.max(6, Math.round(v * 0.35)));
    const mid = [
      Math.round(c1[0] * 0.4 + c2[0] * 0.6),
      Math.round(c1[1] * 0.4 + c2[1] * 0.6),
      Math.round(c1[2] * 0.4 + c2[2] * 0.6)
    ];
    const glow = [
      Math.min(255, Math.round(c3[0] * 0.85 + 38)),
      Math.min(255, Math.round(c3[1] * 0.85 + 38)),
      Math.min(255, Math.round(c3[2] * 0.85 + 38))
    ];
    return [toHex(dark0), toHex(c1), toHex(mid), toHex(c2), toHex(glow)];
  }
  const RAMPS = TRACKS.map(t => make5StopRamp(t.palette));

  // Helpers
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => { const x = clamp01(t); return x * x * (3 - 2 * x); };
  const easeOut = (t) => 1 - Math.pow(1 - clamp01(t), 3);
  const seg = (t, a, b) => clamp01((t - a) / Math.max(0.0001, b - a));
  const lerpRgb = (a, b, f) => `rgb(${Math.round(lerp(a[0], b[0], f))},${Math.round(lerp(a[1], b[1], f))},${Math.round(lerp(a[2], b[2], f))})`;

  // DOM refs
  const bgCanvas = document.getElementById('bgCanvas');
  const bgEngine = window.BackgroundEngine ? new window.BackgroundEngine(bgCanvas) : null;
  if (bgEngine) bgEngine.setDeterministic(true);

  const coverMap = {};
  TRACKS.forEach(t => { coverMap[t.coverFile] = document.getElementById(t.covId); });

  let customArtUploaded = false;
  function ensureCustomArtUploaded() {
    if (customArtUploaded || !bgEngine) return;
    // Use vivid painterly AQUAKEY — No Trust hi-res art for Custom Background Studio
    const img = document.getElementById('cov-06');
    if (img && img.complete && img.naturalWidth > 0) {
      bgEngine.uploadStaticImage(img);
      customArtUploaded = true;
    }
  }

  // Build static waveform bars inside A-B timeline
  const abWaveBars = document.getElementById('abWaveBars');
  if (abWaveBars) {
    for (let i = 0; i < 64; i++) {
      const b = document.createElement('div');
      b.className = 'ab-wbar';
      const h = 22 + Math.round(68 * Math.abs(Math.sin(i * 0.42 + 0.5) * Math.cos(i * 0.19)));
      b.style.height = `${h}%`;
      abWaveBars.appendChild(b);
    }
  }

  // Pre-measure intro SVG path lengths for crisp deterministic stroke drawing
  const introSpokes = [...document.querySelectorAll('#introWebSvg .iw-s')];
  const introRings = [...document.querySelectorAll('#introWebSvg .iw-r')];
  [...introSpokes, ...introRings].forEach(p => {
    const len = Math.ceil(p.getTotalLength ? p.getTotalLength() : 60);
    p.dataset.len = String(len);
    p.style.strokeDasharray = `${len}`;
    p.style.strokeDashoffset = `${len}`;
  });

  // Scene refs
  const sceneIntro = document.getElementById('sceneIntro');
  const introWebSvg = document.getElementById('introWebSvg');
  const introWebOuter = document.getElementById('introWebOuter');
  const introWordmark = document.getElementById('introWordmark');

  const sceneSearch = document.getElementById('sceneSearch');
  const searchWin = document.getElementById('searchWin');
  const searchCursor = document.getElementById('searchCursor');
  const demoTrackHover = document.getElementById('demoTrackHover');
  const demoArtistHover = document.getElementById('demoArtistHover');
  const sRow2 = document.getElementById('sRow2');
  const sRow3 = document.getElementById('sRow3');
  const srcPillSc = document.getElementById('srcPillSc');
  const srcPillSp = document.getElementById('srcPillSp');
  const searchBarFill = document.getElementById('searchBarFill');

  const sceneShaders = document.getElementById('sceneShaders');
  const npShowcaseCard = document.getElementById('npShowcaseCard');
  const npBloomImg = document.getElementById('npBloomImg');
  const npCoverImg = document.getElementById('npCoverImg');
  const npTitleEl = document.getElementById('npTitleEl');
  const npArtistEl = document.getElementById('npArtistEl');
  const shaderIdxEl = document.getElementById('shaderIdxEl');
  const shaderNameEl = document.getElementById('shaderNameEl');
  const swDots = [document.getElementById('swDot0'), document.getElementById('swDot1'), document.getElementById('swDot2')];
  const npShaderChevron = document.getElementById('npShaderChevron');
  const npShaderTray = document.getElementById('npShaderTray');
  const npShaderChips = [...document.querySelectorAll('.np-shader-chip')];

  const sceneCustomBg = document.getElementById('sceneCustomBg');
  const cbgCursor = document.getElementById('cbgCursor');
  const cbgActiveTag = document.getElementById('cbgActiveTag');
  const cbgPills = [document.getElementById('cbgPill0'), document.getElementById('cbgPill1'), document.getElementById('cbgPill2')];

  const sceneDeck = document.getElementById('sceneDeck');
  const deckKicker = document.getElementById('deckKicker');
  const vinylCanvas = document.getElementById('vinylCanvas');
  const circleArtDisc = document.getElementById('circleArtDisc');
  const deckModePill = document.getElementById('deckModePill');
  const lyricsToolsRow = document.getElementById('lyricsToolsRow');
  const trChip = document.getElementById('trChip');
  const zenChip = document.getElementById('zenChip');
  const lyrItems = [0, 1, 2, 3].map(i => document.getElementById(`lyr${i}`));

  const sceneSilk = document.getElementById('sceneSilk');
  const silkCanvas = document.getElementById('silkCanvas');
  const silkChips = [0, 1, 2, 3].map(i => document.getElementById(`silkC${i}`));
  const silkTips = [0, 1, 2, 3].map(i => document.getElementById(`silkTip${i}`));

  const sceneThemes = document.getElementById('sceneThemes');
  const themeWin = document.getElementById('themeWin');
  const atmoCanvas = document.getElementById('atmoCanvas');
  const themeNameBadge = document.getElementById('themeNameBadge');
  const swDark = document.getElementById('swDark');
  const swMilk = document.getElementById('swMilk');
  const swLight = document.getElementById('swLight');
  const atmoSnowPill = document.getElementById('atmoSnowPill');
  const atmoRainPill = document.getElementById('atmoRainPill');

  const sceneAudioFinale = document.getElementById('sceneAudioFinale');
  const eqFills = [0, 1, 2, 3, 4, 5, 6, 7].map(i => document.getElementById(`eqF${i}`));
  const eqPresets = [0, 1, 2, 3, 4, 5].map(i => document.getElementById(`eqP${i}`));
  const abLoopReg = document.getElementById('abLoopReg');
  const abPlayhead = document.getElementById('abPlayhead');

  const sceneFinale = document.getElementById('sceneFinale');
  const finaleLogo = document.getElementById('finaleLogo');
  const finaleBrand = document.getElementById('finaleBrand');
  const finaleSub = document.getElementById('finaleSub');

  // Theme interpolation helper (Dark -> Milk -> Light)
  const THEMES = {
    dark:  { frame: [10,10,13],    stage: [17,17,22],    dock: [10,10,13],    text: [245,245,247], muted: [148,148,158], card: [255,255,255,0.06], row: [255,255,255,0.04], playBg: [255,255,255], playFg: [10,10,12], pill: [255,255,255,0.12] },
    milk:  { frame: [234,228,218], stage: [245,240,232], dock: [232,226,216], text: [31,28,24],    muted: [115,107,96],  card: [31,28,24,0.05],    row: [31,28,24,0.04],    playBg: [31,28,24],    playFg: [248,245,240], pill: [31,28,24,0.10] },
    light: { frame: [239,239,242], stage: [250,250,252], dock: [238,239,243], text: [18,18,22],    muted: [102,106,118], card: [18,18,22,0.045],   row: [18,18,22,0.035],   playBg: [18,18,22],    playFg: [255,255,255], pill: [18,18,22,0.09] }
  };

  function applyInterpolatedTheme(el, a, b, f) {
    el.style.setProperty('--win-frame', lerpRgb(a.frame, b.frame, f));
    el.style.setProperty('--win-stage-bg', lerpRgb(a.stage, b.stage, f));
    el.style.setProperty('--win-dock-bg', lerpRgb(a.dock, b.dock, f));
    el.style.setProperty('--win-text', lerpRgb(a.text, b.text, f));
    el.style.setProperty('--win-muted', lerpRgb(a.muted, b.muted, f));
    el.style.setProperty('--win-play-bg', lerpRgb(a.playBg, b.playBg, f));
    el.style.setProperty('--win-play-fg', lerpRgb(a.playFg, b.playFg, f));
    el.style.setProperty('--win-swatch-ring', lerpRgb(a.text, b.text, f));
    el.style.setProperty('--win-bar-bg', `rgba(${Math.round(lerp(a.text[0], b.text[0], f))},${Math.round(lerp(a.text[1], b.text[1], f))},${Math.round(lerp(a.text[2], b.text[2], f))},0.16)`);
    el.style.setProperty('--win-bar-fill', lerpRgb(a.text, b.text, f));
    const cr = Math.round(lerp(a.card[0], b.card[0], f)), cg = Math.round(lerp(a.card[1], b.card[1], f)), cb = Math.round(lerp(a.card[2], b.card[2], f)), ca = lerp(a.card[3], b.card[3], f).toFixed(3);
    el.style.setProperty('--win-card-bg', `rgba(${cr},${cg},${cb},${ca})`);
    const rr = Math.round(lerp(a.row[0], b.row[0], f)), rg = Math.round(lerp(a.row[1], b.row[1], f)), rb = Math.round(lerp(a.row[2], b.row[2], f)), ra = lerp(a.row[3], b.row[3], f).toFixed(3);
    el.style.setProperty('--win-row-bg', `rgba(${rr},${rg},${rb},${ra})`);
    const pr = Math.round(lerp(a.pill[0], b.pill[0], f)), pg = Math.round(lerp(a.pill[1], b.pill[1], f)), pb = Math.round(lerp(a.pill[2], b.pill[2], f)), pa = lerp(a.pill[3], b.pill[3], f).toFixed(3);
    el.style.setProperty('--win-pill', `rgba(${pr},${pg},${pb},${pa})`);
    el.style.setProperty('--win-chip-bg', `rgba(${rr},${rg},${rb},${(Number(ra) * 1.5).toFixed(3)})`);
  }

  let lastShownTrackIdx = -1;

  function renderFrame(t) {
    // ---------------------------------------------------------------
    // 1. WEBGL2 BACKGROUND ENGINE SELECTION BY ACT
    // ---------------------------------------------------------------
    if (bgEngine) {
      if (t < 9.0) {
        bgEngine.renderAt(t, { mode: 'grainient', rampHex: RAMPS[0], blend: 1, speedMult: 0.7 });
      } else if (t < 30.0) {
        // ACT 3: ALL 12 SHADERS! Exact 1.75s each (21.0s / 12 = 1.75s)
        const slotDur = 21.0 / 12.0; // 1.75s
        const rel = t - 9.0;
        const idx = Math.min(11, Math.floor(rel / slotDur));
        const local = rel - idx * slotDur;
        const prevIdx = Math.max(0, idx - 1);
        const blend = smooth(local / 0.45);
        const tr = TRACKS[idx];
        bgEngine.renderAt(t, {
          mode: tr.shader,
          rampHex: RAMPS[idx],
          prevRampHex: RAMPS[prevIdx],
          blend,
          artistText: tr.artist.toUpperCase(),
          showArtistText: tr.shader === 'shapewaves',
          speedMult: 1.05
        });
      } else if (t < 36.0) {
        // ACT 4: CUSTOM BACKGROUND STUDIO (Dither Veil -> Halftone Reveal -> Liquid)
        ensureCustomArtUploaded();
        const rel = t - 30.0;
        const filterIdx = Math.min(2, Math.floor(rel / 2.0));
        const filterName = ['dither-veil', 'halftone-reveal', 'liquid'][filterIdx];
        const trailFn = (ts) => [
          0.50 + 0.30 * Math.sin(ts * 1.65),
          0.46 + 0.18 * Math.cos(ts * 1.25)
        ];
        const curPos = trailFn(t);
        const clickAge = (rel % 2.0);
        bgEngine.renderAt(t, {
          mode: 'custom',
          rampHex: RAMPS[2],
          blend: 1,
          mouse: curPos,
          trail: true,
          trailFn,
          click: filterIdx === 2 ? [curPos[0], curPos[1], clickAge < 1.4 ? clickAge : -1] : [0.5, 0.5, -1],
          customCfg: {
            filter: filterName,
            strength: filterIdx === 2 ? 0.85 : 0.78,
            blur: 0.03,
            dim: 0.22,
            grain: 0.10,
            tint: 0.14,
            parallax: true
          }
        });
      } else if (t < 43.0) {
        // ACT 5: WEB DECK & LIVE LYRICS over smooth Aurora
        bgEngine.renderAt(t, { mode: 'aurora', rampHex: RAMPS[1], blend: 1, speedMult: 0.75 });
      } else if (t < 49.0) {
        // ACT 6: SILK backdrop subtle deep grainient
        bgEngine.renderAt(t, { mode: 'grainient', rampHex: RAMPS[8], blend: 1, speedMult: 0.55 });
      } else if (t < 57.0) {
        // ACT 7: Subtle dark/soft ambience behind window
        bgEngine.renderAt(t, { mode: 'side-rays', rampHex: RAMPS[6], blend: 1, speedMult: 0.65 });
      } else {
        // ACT 8: Audio Studio + Finale
        bgEngine.renderAt(t, { mode: 'grainient', rampHex: RAMPS[0], blend: 1, speedMult: 0.65 });
      }
    }

    // ---------------------------------------------------------------
    // ACT 1 (0.0 - 4.0s): WEB SPIDERWEB INTRO
    // ---------------------------------------------------------------
    if (t < 4.2) {
      const fadeOut = 1 - smooth(seg(t, 3.25, 4.0));
      sceneIntro.style.opacity = fadeOut.toFixed(3);
      const spokeP = easeOut(seg(t, 0.15, 1.15));
      const ringP = easeOut(seg(t, 0.65, 1.75));
      introSpokes.forEach(p => {
        const len = Number(p.dataset.len);
        p.style.strokeDashoffset = (len * (1 - spokeP)).toFixed(2);
      });
      introRings.forEach(p => {
        const len = Number(p.dataset.len);
        p.style.strokeDashoffset = (len * (1 - ringP)).toFixed(2);
      });
      // Outer 3 quadrants retract cleanly at 1.85-2.55s leaving exact WEB icon quadrant!
      const trimP = smooth(seg(t, 1.85, 2.55));
      introWebOuter.style.opacity = (1 - trimP).toFixed(3);
      introWebSvg.style.transform = `scale(${lerp(1.0, 0.84, trimP).toFixed(3)}) translateY(${lerp(0, -10, trimP).toFixed(1)}px)`;
      const wordP = easeOut(seg(t, 2.15, 2.95));
      introWordmark.style.opacity = wordP.toFixed(3);
      introWordmark.style.transform = `translateY(${lerp(20, 0, wordP).toFixed(1)}px)`;
    } else {
      sceneIntro.style.opacity = '0';
    }

    // ---------------------------------------------------------------
    // ACT 2 (3.7 - 9.2s): OVERVIEW + SEARCH + HOVER MINI-CARDS
    // ---------------------------------------------------------------
    if (t >= 3.6 && t < 9.3) {
      const enter = easeOut(seg(t, 3.7, 4.45));
      const exit = 1 - smooth(seg(t, 8.65, 9.15));
      sceneSearch.style.opacity = (enter * exit).toFixed(3);
      searchWin.style.transform = `translateY(${lerp(28, 0, enter).toFixed(1)}px) scale(${lerp(0.965, 1.0, enter).toFixed(4)})`;
      searchBarFill.style.width = `${lerp(28, 46, seg(t, 4.0, 9.0)).toFixed(1)}%`;

      // Toggle SC -> Spotify pill briefly to show dual-platform search
      const isSc = t < 5.0;
      srcPillSc.classList.toggle('active', isSc);
      srcPillSp.classList.toggle('active', !isSc);

      // Animated cursor + Track Hover Card (5.1 - 6.8s) -> Artist Hover Card (6.9 - 8.6s)
      const cFade = smooth(seg(t, 4.5, 4.9)) * (1 - smooth(seg(t, 8.5, 8.9)));
      searchCursor.style.opacity = cFade.toFixed(3);
      const move2 = smooth(seg(t, 6.65, 7.15));
      const cx = lerp(630, 740, move2);
      const cy = lerp(225, 290, move2);
      searchCursor.style.left = `${cx.toFixed(1)}px`;
      searchCursor.style.top = `${cy.toFixed(1)}px`;

      const trackCardOp = easeOut(seg(t, 5.05, 5.38)) * (1 - smooth(seg(t, 6.55, 6.85)));
      demoTrackHover.style.opacity = trackCardOp.toFixed(3);
      demoTrackHover.style.transform = `translateY(${lerp(10, 0, trackCardOp).toFixed(1)}px) scale(${lerp(0.96, 1, trackCardOp).toFixed(3)})`;
      sRow2.classList.toggle('hovered', trackCardOp > 0.25);

      const artistCardOp = easeOut(seg(t, 7.05, 7.38)) * (1 - smooth(seg(t, 8.45, 8.80)));
      demoArtistHover.style.opacity = artistCardOp.toFixed(3);
      demoArtistHover.style.transform = `translateY(${lerp(10, 0, artistCardOp).toFixed(1)}px) scale(${lerp(0.96, 1, artistCardOp).toFixed(3)})`;
      sRow3.classList.toggle('hovered', artistCardOp > 0.25);
    } else {
      sceneSearch.style.opacity = '0';
    }

    // ---------------------------------------------------------------
    // ACT 3 (8.9 - 30.2s): ALL 12 LIVE WEBGL2 SHADERS + COLLAPSIBLE TRAY
    // ---------------------------------------------------------------
    if (t >= 8.9 && t < 30.25) {
      const enter = smooth(seg(t, 8.95, 9.35));
      const exit = 1 - smooth(seg(t, 29.7, 30.15));
      sceneShaders.style.opacity = (enter * exit).toFixed(3);

      const slotDur = 21.0 / 12.0; // 1.75s per shader
      const rel = Math.max(0, t - 9.0);
      const idx = Math.min(11, Math.floor(rel / slotDur));
      const local = rel - idx * slotDur;
      const tr = TRACKS[idx];

      if (idx !== lastShownTrackIdx) {
        lastShownTrackIdx = idx;
        npCoverImg.src = './' + tr.coverFile;
        npBloomImg.src = './' + tr.coverFile;
        npTitleEl.textContent = tr.title;
        npArtistEl.textContent = tr.artist;
        shaderIdxEl.textContent = `${String(idx + 1).padStart(2, '0')} / 12`;
        shaderNameEl.textContent = tr.shaderLabel;
        swDots[0].style.background = toHex(tr.palette[0]);
        swDots[1].style.background = toHex(tr.palette[1]);
        swDots[2].style.background = toHex(tr.palette[2]);
        npShaderChips.forEach(c => c.classList.toggle('active', c.dataset.s === tr.shader));
      }

      // Crisp micro-spring card transition on each track switch
      const cardIn = easeOut(seg(local, 0, 0.34));
      const cardOut = 1 - smooth(seg(local, slotDur - 0.16, slotDur)) * (idx < 11 ? 0.15 : 0);
      npShowcaseCard.style.transform = `translateY(${lerp(18, 0, cardIn).toFixed(1)}px) scale(${lerp(0.955, 1.0, cardIn).toFixed(4)})`;
      npShowcaseCard.style.opacity = (cardIn * cardOut).toFixed(3);

      // Show collapsible shader switcher chevron expanding smoothly across shaders 03..08!
      const trayOpen = smooth(seg(t, 13.0, 13.55)) * (1 - smooth(seg(t, 23.2, 23.75)));
      npShaderTray.style.maxWidth = `${Math.round(trayOpen * 1080)}px`;
      npShaderTray.style.opacity = trayOpen.toFixed(3);
      npShaderChevron.style.transform = `rotate(${(trayOpen * 180).toFixed(1)}deg)`;
    } else {
      sceneShaders.style.opacity = '0';
    }

    // ---------------------------------------------------------------
    // ACT 4 (29.9 - 36.2s): CUSTOM BACKGROUND STUDIO
    // ---------------------------------------------------------------
    if (t >= 29.9 && t < 36.25) {
      const enter = smooth(seg(t, 29.95, 30.35));
      const exit = 1 - smooth(seg(t, 35.7, 36.15));
      sceneCustomBg.style.opacity = (enter * exit).toFixed(3);
      const rel = Math.max(0, t - 30.0);
      const filterIdx = Math.min(2, Math.floor(rel / 2.0));
      const labels = ['Dither Veil', 'Halftone Reveal', 'Liquid'];
      cbgActiveTag.textContent = labels[filterIdx];
      cbgPills.forEach((p, i) => p.classList.toggle('active', i === filterIdx));

      // Cursor matches exact WebGL2 reveal trail coordinates!
      const cx = (0.50 + 0.30 * Math.sin(t * 1.65)) * 1920;
      const cy = (1 - (0.46 + 0.18 * Math.cos(t * 1.25))) * 1080;
      cbgCursor.style.left = `${cx.toFixed(1)}px`;
      cbgCursor.style.top = `${cy.toFixed(1)}px`;
    } else {
      sceneCustomBg.style.opacity = '0';
    }

    // ---------------------------------------------------------------
    // ACT 5 (35.9 - 43.2s): WEB DECK & LIVE LYRICS
    // ---------------------------------------------------------------
    if (t >= 35.9 && t < 43.25) {
      const enter = smooth(seg(t, 35.95, 36.4));
      const exit = 1 - smooth(seg(t, 42.65, 43.15));
      sceneDeck.style.opacity = (enter * exit).toFixed(3);

      const rel = Math.max(0, t - 36.0);
      // Render matte obsidian vinyl deterministically
      window.PromoVisuals.renderVinylAt(vinylCanvas, t, coverMap['assets/covers/track-05.jpg'], TRACKS[1].palette[1]);

      // Smooth morph from Vinyl -> Circular Full-Art Cover at 39.2-39.8s!
      const circleP = smooth(seg(rel, 3.2, 3.85));
      vinylCanvas.style.opacity = (1 - circleP).toFixed(3);
      vinylCanvas.style.transform = `scale(${lerp(1, 0.92, circleP).toFixed(3)})`;
      circleArtDisc.style.opacity = circleP.toFixed(3);
      circleArtDisc.style.transform = `scale(${lerp(0.92, 1, circleP).toFixed(3)}) rotate(${((t - 36) * 14).toFixed(1)}deg)`;
      deckModePill.textContent = circleP > 0.5
        ? 'Круглая обложка · ONDA ANDAR — suomi mania'
        : 'Виниловая пластинка · ONDA ANDAR — suomi mania';

      // Synced Karaoke Lyrics progression across 4 lines
      const activeLine = Math.min(3, Math.floor(rel / 1.7));
      const trOn = smooth(seg(rel, 2.2, 2.65));
      trChip.classList.toggle('active', trOn > 0.5);

      // Zen Eye briefly hides top kicker & tools at 5.0-6.6s
      const zenOn = smooth(seg(rel, 5.0, 5.4)) * (1 - smooth(seg(rel, 6.4, 6.8)));
      zenChip.classList.toggle('active', zenOn > 0.5);
      deckKicker.style.opacity = (1 - zenOn * 0.92).toFixed(3);
      deckModePill.style.opacity = (1 - zenOn * 0.88).toFixed(3);

      lyrItems.forEach((el, idx) => {
        const isAct = idx === activeLine;
        el.classList.toggle('active', isAct);
        el.style.transform = isAct ? 'scale(1.04) translateX(6px)' : 'scale(0.98) translateX(0px)';
        const trEl = el.querySelector('.lyric-tr');
        if (trEl) trEl.style.opacity = (trOn * (isAct ? 0.88 : 0.32)).toFixed(3);
      });
    } else {
      sceneDeck.style.opacity = '0';
    }

    // ---------------------------------------------------------------
    // ACT 6 (42.9 - 49.2s): SILK CONSTELLATION
    // ---------------------------------------------------------------
    if (t >= 42.9 && t < 49.25) {
      const enter = smooth(seg(t, 42.95, 43.45));
      const exit = 1 - smooth(seg(t, 48.65, 49.15));
      sceneSilk.style.opacity = (enter * exit).toFixed(3);
      window.PromoVisuals.renderSilkAt(silkCanvas, t - 43.0, TRACKS, coverMap);

      const rel = Math.max(0, t - 43.0);
      const chipIdx = Math.min(3, Math.floor(rel / 1.5));
      silkChips.forEach((c, i) => c.classList.toggle('active', i === chipIdx));
      silkTips.forEach((tip, i) => { tip.style.opacity = i === chipIdx ? '1' : '0'; });
    } else {
      sceneSilk.style.opacity = '0';
    }

    // ---------------------------------------------------------------
    // ACT 7 (48.9 - 57.2s): THEMES (DARK -> MILK -> LIGHT) + SNOW CAP & RAIN
    // ---------------------------------------------------------------
    if (t >= 48.9 && t < 57.25) {
      const enter = smooth(seg(t, 48.95, 49.45));
      const exit = 1 - smooth(seg(t, 56.65, 57.15));
      sceneThemes.style.opacity = (enter * exit).toFixed(3);
      themeWin.style.transform = `scale(${lerp(0.97, 1.0, enter).toFixed(4)})`;

      const rel = Math.max(0, t - 49.0); // 0..8s
      // 0..2.1s Dark, 2.1..2.8s Dark->Milk, 2.8..4.8s Milk, 4.8..5.5s Milk->Light, 5.5..8.0s Light
      let isLightTheme = false;
      let labelTheme = 'Тёмная тема';
      if (rel < 2.1) {
        applyInterpolatedTheme(themeWin, THEMES.dark, THEMES.dark, 0);
        swDark.classList.add('active'); swMilk.classList.remove('active'); swLight.classList.remove('active');
      } else if (rel < 2.8) {
        const f = smooth((rel - 2.1) / 0.7);
        applyInterpolatedTheme(themeWin, THEMES.dark, THEMES.milk, f);
        isLightTheme = f > 0.5;
        labelTheme = f > 0.5 ? 'Молочная тема' : 'Тёмная тема';
        swDark.classList.toggle('active', f <= 0.5); swMilk.classList.toggle('active', f > 0.5); swLight.classList.remove('active');
      } else if (rel < 4.8) {
        applyInterpolatedTheme(themeWin, THEMES.milk, THEMES.milk, 0);
        isLightTheme = true;
        labelTheme = 'Молочная тема';
        swDark.classList.remove('active'); swMilk.classList.add('active'); swLight.classList.remove('active');
      } else if (rel < 5.5) {
        const f = smooth((rel - 4.8) / 0.7);
        applyInterpolatedTheme(themeWin, THEMES.milk, THEMES.light, f);
        isLightTheme = true;
        labelTheme = f > 0.5 ? 'Светлая тема' : 'Молочная тема';
        swDark.classList.remove('active'); swMilk.classList.toggle('active', f <= 0.5); swLight.classList.toggle('active', f > 0.5);
      } else {
        applyInterpolatedTheme(themeWin, THEMES.light, THEMES.light, 0);
        isLightTheme = true;
        labelTheme = 'Светлая тема';
        swDark.classList.remove('active'); swMilk.classList.remove('active'); swLight.classList.add('active');
      }

      // Atmosphere: 0..4.6s Snow with corner-wrapping snow cap on dock -> 4.6..8.0s Rain with micro-splashes!
      const isRain = rel >= 4.6;
      atmoSnowPill.classList.toggle('active', !isRain);
      atmoRainPill.classList.toggle('active', isRain);
      themeNameBadge.textContent = `${labelTheme} · ${isRain ? 'Дождь' : 'Снег'}`;

      window.PromoVisuals.renderAtmosphereAt(atmoCanvas, rel, isRain ? 'rain' : 'snow', {
        width: 1600,
        height: 760,
        isLight: isLightTheme,
        capGrowth: isRain ? 0 : easeOut(seg(rel, 0.25, 2.2)),
        dockMarginX: 30,
        dockBottomOffset: 3
      });
    } else {
      sceneThemes.style.opacity = '0';
    }

    // ---------------------------------------------------------------
    // ACT 8A (56.9 - 60.8s): 8-BAND EQ + A-B TRIM TIMELINE
    // ---------------------------------------------------------------
    if (t >= 56.9 && t < 61.0) {
      const enter = easeOut(seg(t, 56.95, 57.45));
      const exit = 1 - smooth(seg(t, 60.25, 60.85));
      sceneAudioFinale.style.opacity = (enter * exit).toFixed(3);
      sceneAudioFinale.style.transform = `scale(${lerp(0.965, 1.0, enter).toFixed(4)})`;

      const rel = Math.max(0, t - 57.0);
      const presetIdx = Math.min(5, 1 + Math.floor(rel / 1.2));
      eqPresets.forEach((p, i) => p.classList.toggle('active', i === presetIdx));

      const curves = [
        [52, 52, 52, 52, 52, 52, 52, 52],
        [82, 74, 54, 46, 52, 64, 72, 66],
        [40, 48, 66, 82, 86, 74, 58, 48],
        [68, 64, 54, 46, 42, 48, 56, 50],
        [86, 78, 58, 52, 66, 78, 84, 74],
        [58, 66, 72, 68, 64, 72, 76, 68]
      ];
      const targetCurve = curves[presetIdx] || curves[1];
      eqFills.forEach((bar, i) => {
        const bounce = Math.sin(t * 7.5 + i * 0.9) * 8;
        bar.style.height = `${Math.max(18, Math.min(95, targetCurve[i] + bounce)).toFixed(1)}%`;
      });

      // Animate A-B loop region & playhead smoothly looping between A and B
      const aPct = 18 + Math.sin(rel * 0.7) * 3;
      const bPct = 66 + Math.cos(rel * 0.6) * 3;
      abLoopReg.style.left = `${aPct.toFixed(1)}%`;
      abLoopReg.style.right = `${(100 - bPct).toFixed(1)}%`;
      const loopCycle = (rel * 0.42) % 1;
      abPlayhead.style.left = `${lerp(aPct, bPct, loopCycle).toFixed(1)}%`;
    } else {
      sceneAudioFinale.style.opacity = '0';
    }

    // ---------------------------------------------------------------
    // ACT 8B (60.4 - 64.0s): CLEAN APPLE/LINEAR FINALE END-SLATE
    // ---------------------------------------------------------------
    if (t >= 60.4) {
      const enter = easeOut(seg(t, 60.45, 61.35));
      const fadeEnd = 1 - smooth(seg(t, 63.15, 64.0));
      sceneFinale.style.opacity = enter.toFixed(3);
      const innerOp = fadeEnd.toFixed(3);
      finaleLogo.style.opacity = innerOp;
      finaleLogo.style.transform = `scale(${lerp(0.88, 1.0, enter).toFixed(3)})`;
      finaleBrand.style.opacity = innerOp;
      finaleBrand.style.transform = `translateY(${lerp(16, 0, enter).toFixed(1)}px)`;
      finaleSub.style.opacity = (easeOut(seg(t, 60.9, 61.7)) * fadeEnd).toFixed(3);
    } else {
      sceneFinale.style.opacity = '0';
    }
  }

  // Register deterministic 64s GSAP paused timeline with HyperFrames!
  const clockObj = { t: 0 };
  const tl = gsap.timeline({ paused: true });
  tl.to(clockObj, {
    t: 64,
    duration: 64,
    ease: 'none',
    onUpdate: () => renderFrame(clockObj.t)
  }, 0);

  window.__timelines = window.__timelines || {};
  window.__timelines.root = tl;
  window.__renderPromoAt = renderFrame;

  // Render initial frame 0 cleanly
  renderFrame(0);
})();
