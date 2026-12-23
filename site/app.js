(() => {
  'use strict';

  const REPO = 'vizi1337/web-player';
  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const SHOTS = [
    'Главная с персональными полками, режимами Silk и полной рамкой по всем сторонам',
    'Live Lyrics с подсветкой активной строки, переводом на русский и виниловой декой',
    'Интерактивная паутина рекомендаций Silk с фильтрами настроения, языка и глубины открытий',
    '12 живых WebGL-шейдеров, палитры под обложку, HSV-редактор и пресеты .webbg',
    'Светлая молочная тема Milk с высокой контрастностью нижней панели и тёплой рамкой'
  ];

  // =========================================================================
  // 1. Theme Polarity (Void Obsidian <-> Tactile Paper)
  // =========================================================================
  const html = document.documentElement;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  const themeToggle = document.getElementById('themeToggle');

  function applyTheme(t) {
    const next = t === 'paper' ? 'paper' : 'void';
    html.setAttribute('data-theme', next);
    if (metaTheme) metaTheme.setAttribute('content', next === 'paper' ? '#F4F1EA' : '#070709');
    try { localStorage.setItem('web_site_theme', next); } catch {}
  }

  try {
    const saved = localStorage.getItem('web_site_theme');
    if (saved === 'paper' || saved === 'void') applyTheme(saved);
  } catch {}

  themeToggle?.addEventListener('click', () => {
    applyTheme(html.getAttribute('data-theme') === 'paper' ? 'void' : 'paper');
  });

  // Sticky Header Polish
  const siteHeader = document.getElementById('siteHeader');
  const syncHeader = () => siteHeader?.classList.toggle('is-scrolled', window.scrollY > 18);
  window.addEventListener('scroll', syncHeader, { passive: true });
  syncHeader();

  // =========================================================================
  // 2. Living Physics Corner Spider-Web Canvas (Hooke's-Law Spring Silk Mesh)
  //    Weaves itself live on load, bends & plucks under mouse/touch!
  // =========================================================================
  const canvas = document.getElementById('silkHeroCanvas');
  const heroSection = document.getElementById('heroSection');

  if (canvas && heroSection) {
    const ctx = canvas.getContext('2d');
    const SPOKES = 7;
    const RINGS = 6;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let originX = 0;
    let originY = 0;
    let maxRadius = 560;
    let mesh = [];
    let ripples = [];
    let weaveProgress = REDUCED ? 1 : 0;
    let pointer = { x: -9999, y: -9999, vx: 0, vy: 0, active: false };
    let rafId = null;
    let lastTs = performance.now();
    let isHeroVisible = true;

    function buildMesh() {
      const rect = heroSection.getBoundingClientRect();
      width = rect.width || window.innerWidth;
      height = rect.height || 760;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Anchor in top-right corner mirroring docs/logo.png geometry
      originX = width - (width < 720 ? 12 : 24);
      originY = width < 720 ? 52 : 18;
      maxRadius = width < 720 ? Math.min(width * 0.92, 340) : Math.min(width * 0.62, 740);

      // Angles fan from PI (left along top edge) to PI/2 (down along right edge)
      const startAngle = Math.PI * 1.02;
      const endAngle = Math.PI * 0.48;
      mesh = [];

      for (let r = 0; r < RINGS; r++) {
        const frac = (r + 1) / RINGS;
        const radius = maxRadius * Math.pow(frac, 1.08);
        const row = [];
        for (let s = 0; s < SPOKES; s++) {
          const t = s / (SPOKES - 1);
          const angle = startAngle + (endAngle - startAngle) * t;
          const bx = originX + Math.cos(angle) * radius;
          const by = originY + Math.sin(angle) * radius;
          row.push({ bx, by, x: bx, y: by, vx: 0, vy: 0, energy: 0, angle });
        }
        mesh.push(row);
      }
    }

    function pluck(px, py, strength = 150, rad = 220) {
      for (let r = 0; r < RINGS; r++) {
        for (let s = 0; s < SPOKES; s++) {
          const v = mesh[r][s];
          const dx = v.x - px;
          const dy = v.y - py;
          const dist = Math.hypot(dx, dy);
          if (dist > 1 && dist < rad) {
            const f = Math.pow(1 - dist / rad, 1.5);
            v.vx += (dx / dist) * strength * f;
            v.vy += (dy / dist) * strength * f;
            v.energy = Math.min(1, v.energy + f * 0.95);
          }
        }
      }
      ripples.push({ x: px, y: py, r: 12, maxR: rad * 1.25, alpha: 0.42 });
    }

    heroSection.addEventListener('pointermove', (e) => {
      const rect = heroSection.getBoundingClientRect();
      const nx = e.clientX - rect.left;
      const ny = e.clientY - rect.top;
      if (pointer.active) {
        pointer.vx = Math.max(-42, Math.min(42, nx - pointer.x));
        pointer.vy = Math.max(-42, Math.min(42, ny - pointer.y));
        const spd = Math.hypot(pointer.vx, pointer.vy);
        if (spd > 0.6) {
          const influence = 210;
          for (let r = 0; r < RINGS; r++) {
            for (let s = 0; s < SPOKES; s++) {
              const v = mesh[r][s];
              const d = Math.hypot(v.x - nx, v.y - ny);
              if (d < influence) {
                const f = Math.pow(1 - d / influence, 1.7);
                v.vx += pointer.vx * f * 2.5;
                v.vy += pointer.vy * f * 2.5;
                v.energy = Math.min(1, v.energy + f * Math.min(1, spd / 14));
              }
            }
          }
        }
      }
      pointer.x = nx;
      pointer.y = ny;
      pointer.active = true;
    }, { passive: true });

    heroSection.addEventListener('pointerdown', (e) => {
      if (e.target.closest('a, button')) return;
      const rect = heroSection.getBoundingClientRect();
      pluck(e.clientX - rect.left, e.clientY - rect.top, 210, 260);
    });

    heroSection.addEventListener('pointerleave', () => { pointer.active = false; });

    const heroObserver = new IntersectionObserver((entries) => {
      isHeroVisible = entries[0]?.isIntersecting ?? true;
      if (isHeroVisible && !rafId) {
        lastTs = performance.now();
        rafId = requestAnimationFrame(renderWeb);
      }
    }, { threshold: 0.02 });
    heroObserver.observe(heroSection);

    function renderWeb(now) {
      if (!isHeroVisible) {
        rafId = null;
        return;
      }
      const dt = Math.min(0.032, Math.max(0.004, (now - lastTs) / 1000));
      lastTs = now;

      if (weaveProgress < 1) {
        weaveProgress = Math.min(1, weaveProgress + dt * 0.78);
      }
      const easeOut = (t) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
      const spokeT = easeOut(weaveProgress * 1.45);

      // Spring-mass update with gentle living breath
      const breath = REDUCED ? 0 : Math.sin(now * 0.0011) * 2.2;
      const stiffness = 68;
      const damping = 5.4;

      for (let r = 0; r < RINGS; r++) {
        for (let s = 0; s < SPOKES; s++) {
          const v = mesh[r][s];
          const targetX = v.bx + Math.cos(v.angle) * breath * ((r + 1) / RINGS);
          const targetY = v.by + Math.sin(v.angle) * breath * ((r + 1) / RINGS);
          const ax = (targetX - v.x) * stiffness - v.vx * damping;
          const ay = (targetY - v.y) * stiffness - v.vy * damping;
          v.vx += ax * dt;
          v.vy += ay * dt;
          v.x += v.vx * dt;
          v.y += v.vy * dt;
          v.energy = Math.max(0, v.energy - dt * 1.3);
        }
      }

      const isPaper = html.getAttribute('data-theme') === 'paper';
      const inkRgb = isPaper ? '11, 11, 13' : '244, 242, 236';

      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // 1. Radial Spokes (outer anchor edges slightly thicker like logo.png)
      for (let s = 0; s < SPOKES; s++) {
        const isEdge = s === 0 || s === SPOKES - 1;
        const outer = mesh[RINGS - 1][s];
        const energy = mesh.reduce((acc, row) => Math.max(acc, row[s].energy), 0);

        ctx.beginPath();
        ctx.moveTo(originX, originY);
        if (spokeT >= 0.999) {
          for (let r = 0; r < RINGS; r++) {
            const p = mesh[r][s];
            ctx.lineTo(p.x, p.y);
          }
        } else {
          const lx = originX + (outer.x - originX) * spokeT;
          const ly = originY + (outer.y - originY) * spokeT;
          ctx.lineTo(lx, ly);
        }
        const baseAlpha = isEdge ? (isPaper ? 0.42 : 0.34) : (isPaper ? 0.22 : 0.17);
        ctx.strokeStyle = `rgba(${inkRgb}, ${(baseAlpha + energy * 0.45).toFixed(3)})`;
        ctx.lineWidth = (isEdge ? 2.4 : 1.35) + energy * 1.2;
        ctx.stroke();
      }

      // 2. Catenary Silk Rings (drawn sequentially right after spokes)
      for (let r = 0; r < RINGS; r++) {
        const ringDelay = 0.22 + (r / RINGS) * 0.46;
        const ringT = easeOut((weaveProgress - ringDelay) / 0.36);
        if (ringT <= 0.005) continue;

        for (let s = 0; s < SPOKES - 1; s++) {
          const segProgress = Math.max(0, Math.min(1, ringT * (SPOKES - 1) - s));
          if (segProgress <= 0.005) continue;

          const a = mesh[r][s];
          const b = mesh[r][s + 1];
          const mx = (a.x + b.x) * 0.5;
          const my = (a.y + b.y) * 0.5;
          // Characteristic inward catenary sag toward top-right corner hub!
          const sag = 0.14;
          const cx = mx + (originX - mx) * sag;
          const cy = my + (originY - my) * sag;

          const energy = Math.max(a.energy, b.energy);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          if (segProgress >= 0.995) {
            ctx.quadraticCurveTo(cx, cy, b.x, b.y);
          } else {
            const t = segProgress;
            const qx = (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * cx + t * t * b.x;
            const qy = (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * cy + t * t * b.y;
            const c1x = a.x + (cx - a.x) * t;
            const c1y = a.y + (cy - a.y) * t;
            ctx.quadraticCurveTo(c1x, c1y, qx, qy);
          }

          const ringAlpha = (isPaper ? 0.24 : 0.19) * (1 - r * 0.06) + energy * 0.48;
          ctx.strokeStyle = `rgba(${inkRgb}, ${ringAlpha.toFixed(3)})`;
          ctx.lineWidth = (r === RINGS - 1 ? 1.1 : 1.45) + energy * 1.15;
          ctx.stroke();
        }
      }

      // 3. Subtle Intersection Silk Nodes (glow slightly when plucked)
      if (weaveProgress > 0.6) {
        const nodeFade = Math.min(1, (weaveProgress - 0.6) / 0.4);
        for (let r = 0; r < RINGS - 1; r++) {
          for (let s = 1; s < SPOKES - 1; s++) {
            const v = mesh[r][s];
            const alpha = (0.16 + v.energy * 0.68) * nodeFade;
            ctx.beginPath();
            ctx.arc(v.x, v.y, 1.8 + v.energy * 2.2, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${inkRgb}, ${alpha.toFixed(3)})`;
            ctx.fill();
          }
        }
      }

      // 4. Pluck Ripples
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        rp.r += dt * 310;
        rp.alpha -= dt * 0.68;
        if (rp.alpha <= 0 || rp.r >= rp.maxR) {
          ripples.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${inkRgb}, ${rp.alpha.toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      rafId = requestAnimationFrame(renderWeb);
    }

    buildMesh();
    window.addEventListener('resize', buildMesh, { passive: true });
    rafId = requestAnimationFrame(renderWeb);
  }

  // =========================================================================
  // 3. Magnetic Pill Buttons (desktop fine pointer only)
  // =========================================================================
  if (!REDUCED && window.matchMedia('(pointer: fine)').matches) {
    document.querySelectorAll('.magnetic').forEach((el) => {
      el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect();
        const dx = (e.clientX - (r.left + r.width / 2)) * 0.14;
        const dy = (e.clientY - (r.top + r.height / 2)) * 0.22;
        el.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
      });
      el.addEventListener('pointerleave', () => {
        el.style.transform = '';
      });
    });
  }

  // =========================================================================
  // 4. Scroll-Linked 3D Desktop Stage Un-Tilt (Smooth 120fps)
  // =========================================================================
  const stagePerspective = document.getElementById('stagePerspective');
  const stageFrame = document.getElementById('stageFrame');
  if (stagePerspective && stageFrame && !REDUCED) {
    let curP = 0;
    let tgtP = 0;
    let stageRaf = null;

    const updateTarget = () => {
      const r = stagePerspective.getBoundingClientRect();
      const vh = window.innerHeight || 900;
      // 0 when entering bottom, 1 once comfortably centered in viewport
      tgtP = Math.max(0, Math.min(1, (vh - r.top) / (vh * 0.72)));
      if (!stageRaf) stageRaf = requestAnimationFrame(stepStage);
    };

    const stepStage = () => {
      curP += (tgtP - curP) * 0.14;
      const tilt = (1 - curP) * 7.5;
      const scale = 0.945 + curP * 0.055;
      stageFrame.style.transform = `rotateX(${tilt.toFixed(2)}deg) scale(${scale.toFixed(4)})`;
      if (Math.abs(tgtP - curP) > 0.001) {
        stageRaf = requestAnimationFrame(stepStage);
      } else {
        stageRaf = null;
      }
    };

    window.addEventListener('scroll', updateTarget, { passive: true });
    window.addEventListener('resize', updateTarget, { passive: true });
    updateTarget();
  }

  // =========================================================================
  // 5. Interactive Showcase Stage (Spring Sliding Pill + Swipe + Auto-Cycle)
  // =========================================================================
  const tabsBar = document.getElementById('stageTabs');
  const tabsPill = document.getElementById('tabsPill');
  const tabBtns = Array.from(document.querySelectorAll('.tab-btn'));
  const shots = Array.from(document.querySelectorAll('.shot'));
  const counterEl = document.getElementById('stageCounter');
  const captionEl = document.getElementById('stageCaption');
  const progressFill = document.getElementById('stageProgressFill');
  const prevBtn = document.getElementById('stagePrev');
  const nextBtn = document.getElementById('stageNext');
  const stageScreen = document.getElementById('stageScreen');

  let activeIdx = 0;
  let cyclePaused = false;
  let cycleElapsed = 0;
  const CYCLE_MS = 5500;
  let cycleLast = performance.now();

  function moveTabsPill() {
    const activeBtn = tabBtns[activeIdx];
    if (!activeBtn || !tabsPill || !tabsBar) return;
    tabsPill.style.width = `${activeBtn.offsetWidth}px`;
    tabsPill.style.transform = `translateX(${activeBtn.offsetLeft}px)`;
    if (tabsBar.scrollWidth > tabsBar.clientWidth) {
      const targetLeft = Math.max(0, activeBtn.offsetLeft - (tabsBar.clientWidth - activeBtn.offsetWidth) / 2);
      tabsBar.scrollTo({ left: targetLeft, behavior: 'smooth' });
    }
  }

  function selectShot(idx, resetTimer = true) {
    activeIdx = ((idx % SHOTS.length) + SHOTS.length) % SHOTS.length;
    tabBtns.forEach((b, i) => {
      const on = i === activeIdx;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    shots.forEach((img, i) => img.classList.toggle('is-active', i === activeIdx));
    if (counterEl) counterEl.textContent = `0${activeIdx + 1} / 0${SHOTS.length}`;
    if (captionEl) captionEl.textContent = SHOTS[activeIdx];
    moveTabsPill();
    if (resetTimer) cycleElapsed = 0;
  }

  tabBtns.forEach((btn, i) => btn.addEventListener('click', () => selectShot(i, true)));
  prevBtn?.addEventListener('click', () => selectShot(activeIdx - 1, true));
  nextBtn?.addEventListener('click', () => selectShot(activeIdx + 1, true));

  // Touch swipe on mobile stage
  let touchStartX = 0;
  stageScreen?.addEventListener('touchstart', (e) => {
    touchStartX = e.touches[0]?.clientX || 0;
    cyclePaused = true;
  }, { passive: true });
  stageScreen?.addEventListener('touchend', (e) => {
    const dx = (e.changedTouches[0]?.clientX || 0) - touchStartX;
    if (Math.abs(dx) > 42) selectShot(activeIdx + (dx < 0 ? 1 : -1), true);
    cyclePaused = false;
  }, { passive: true });

  stageFrame?.addEventListener('mouseenter', () => { cyclePaused = true; });
  stageFrame?.addEventListener('mouseleave', () => { cyclePaused = false; });

  if (!REDUCED) {
    const tickCycle = (now) => {
      const dt = Math.min(100, now - cycleLast);
      cycleLast = now;
      if (!cyclePaused && !document.hidden) {
        cycleElapsed += dt;
        if (cycleElapsed >= CYCLE_MS) {
          selectShot(activeIdx + 1, true);
        }
      }
      if (progressFill) {
        progressFill.style.width = `${Math.min(100, (cycleElapsed / CYCLE_MS) * 100).toFixed(2)}%`;
      }
      requestAnimationFrame(tickCycle);
    };
    requestAnimationFrame(tickCycle);
  }

  window.addEventListener('resize', moveTabsPill, { passive: true });
  requestAnimationFrame(moveTabsPill);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(moveTabsPill);
  }

  // =========================================================================
  // 6. Interactive 8-Band EQ Hover Wave + Live Keyboard Keycap Tester
  // =========================================================================
  const eqBars = Array.from(document.querySelectorAll('#eqDemo .eq-bar'));
  const baseHeights = [58, 72, 48, 64, 78, 84, 68, 54];
  eqBars.forEach((bar, idx) => {
    bar.addEventListener('pointerenter', () => {
      eqBars.forEach((b, j) => {
        const dist = Math.abs(idx - j);
        const boost = dist === 0 ? 94 : dist === 1 ? Math.min(90, baseHeights[j] + 16) : baseHeights[j];
        b.style.setProperty('--h', `${boost}%`);
        b.classList.toggle('is-hot', dist <= 1);
      });
    });
  });
  document.getElementById('eqDemo')?.addEventListener('pointerleave', () => {
    eqBars.forEach((b, j) => {
      b.style.setProperty('--h', `${baseHeights[j]}%`);
      b.classList.remove('is-hot');
    });
  });

  // Live keycap feedback when user presses Space / Left / Right / Ctrl / K
  const keyMap = new Map();
  document.querySelectorAll('kbd[data-key]').forEach((k) => {
    const code = k.dataset.key;
    if (!keyMap.has(code)) keyMap.set(code, []);
    keyMap.get(code).push(k);
  });
  window.addEventListener('keydown', (e) => {
    const els = keyMap.get(e.code) || keyMap.get(e.key);
    if (els) els.forEach(el => el.classList.add('is-pressed'));
  });
  window.addEventListener('keyup', (e) => {
    const els = keyMap.get(e.code) || keyMap.get(e.key);
    if (els) els.forEach(el => el.classList.remove('is-pressed'));
  });

  // =========================================================================
  // 7. Scroll Reveal Choreography (IntersectionObserver)
  // =========================================================================
  const revealEls = document.querySelectorAll('.scroll-reveal');
  if ('IntersectionObserver' in window && !REDUCED) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    revealEls.forEach(el => io.observe(el));
  } else {
    revealEls.forEach(el => el.classList.add('is-visible'));
  }

  // =========================================================================
  // 8. Copy SHA256 + Live GitHub Releases Hydration
  // =========================================================================
  const copyShaBtn = document.getElementById('copyShaBtn');
  const shaVal = document.getElementById('shaVal');
  copyShaBtn?.addEventListener('click', async () => {
    const txt = shaVal?.textContent?.trim();
    if (!txt) return;
    try {
      await navigator.clipboard.writeText(txt);
      copyShaBtn.textContent = 'Скопировано';
      setTimeout(() => { copyShaBtn.textContent = 'Копировать'; }, 1800);
    } catch {}
  });

  async function hydrateLatestRelease() {
    try {
      const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
        headers: { 'Accept': 'application/vnd.github+json' }
      });
      if (!res.ok) return;
      const rel = await res.json();
      const tag = String(rel.tag_name || '').trim();
      if (!tag) return;

      const assets = Array.isArray(rel.assets) ? rel.assets : [];
      const setup = assets.find(a => /^web[-_.]?setup.*\.exe$/i.test(a.name || ''));
      const zip = assets.find(a => /portable.*\.zip$/i.test(a.name || ''));
      const fmtMb = (b) => `${(Number(b || 0) / 1048576).toFixed(1)} МБ`;

      const navVer = document.getElementById('navVersion');
      if (navVer) navVer.textContent = tag;

      if (setup && setup.browser_download_url) {
        const sizeTxt = fmtMb(setup.size);
        ['navDownload', 'heroDownloadSetup', 'cardDownloadBtn'].forEach(id => {
          const el = document.getElementById(id);
          if (el) el.href = setup.browser_download_url;
        });
        const meta = document.getElementById('releaseMeta');
        if (meta) meta.textContent = `${tag} · Windows 10 / 11 · ${sizeTxt}`;
        const fname = document.getElementById('cardAssetName');
        if (fname) fname.textContent = setup.name;
        const cmeta = document.getElementById('cardAssetMeta');
        if (cmeta) cmeta.textContent = `${tag} · ${sizeTxt} · Node.js + yt-dlp внутри`;

        const digest = String(setup.digest || '').replace(/^sha256:/i, '').toUpperCase();
        if (digest && shaVal) shaVal.textContent = digest;
      }

      if (zip && zip.browser_download_url) {
        const zipMb = fmtMb(zip.size);
        const hz = document.getElementById('heroDownloadZip');
        if (hz) hz.href = zip.browser_download_url;
        const fz = document.getElementById('portableLinkFooter');
        if (fz) fz.href = zip.browser_download_url;
        const zl = document.getElementById('zipSizeLabel');
        if (zl) zl.textContent = zipMb;
      }
    } catch {}
  }

  hydrateLatestRelease();
})();
