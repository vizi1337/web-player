(() => {
  'use strict';

  const REPO = 'vizi1337/web-player';
  const SHOTS = [
    { id: 'home', caption: 'Главная с персональными полками, режимами Silk и полной рамкой по всем четырём сторонам' },
    { id: 'lyrics', caption: 'Live Lyrics с выделением активной строки, переводом на русский и виниловой декой' },
    { id: 'silk', caption: 'Интерактивная паутина Silk с фильтрами настроения, языка и глубины рекомендаций' },
    { id: 'settings', caption: '12 живых WebGL-шейдеров, палитры под обложку, ручной HSV-редактор и пресеты .webbg' },
    { id: 'milk', caption: 'Светлая молочная тема Milk с высокой контрастностью нижней панели и тёплой рамкой' }
  ];

  // 1. Paper / Void Surface Switcher (persisted)
  const html = document.documentElement;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  const surfaceToggle = document.getElementById('surfaceToggle');

  function applySurface(mode) {
    const next = mode === 'void' ? 'void' : 'paper';
    html.setAttribute('data-surface', next);
    if (metaTheme) metaTheme.setAttribute('content', next === 'void' ? '#0B0B0C' : '#F5F3EE');
    try { localStorage.setItem('web_site_surface', next); } catch {}
  }

  try {
    const saved = localStorage.getItem('web_site_surface');
    if (saved === 'void' || saved === 'paper') applySurface(saved);
  } catch {}

  surfaceToggle?.addEventListener('click', () => {
    const cur = html.getAttribute('data-surface');
    applySurface(cur === 'void' ? 'paper' : 'void');
  });

  // 2. Interactive Product Stage Switcher
  const tabs = Array.from(document.querySelectorAll('.stage-tab'));
  const imgs = Array.from(document.querySelectorAll('.stage-img'));
  const counterEl = document.getElementById('stageCounter');
  const captionEl = document.getElementById('stageCaption');
  const prevBtn = document.getElementById('stagePrev');
  const nextBtn = document.getElementById('stageNext');
  let activeIdx = 0;

  function selectShot(idx) {
    activeIdx = ((idx % SHOTS.length) + SHOTS.length) % SHOTS.length;
    const shot = SHOTS[activeIdx];
    tabs.forEach((t, i) => {
      const on = i === activeIdx;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    imgs.forEach((img) => {
      img.classList.toggle('is-active', img.dataset.shot === shot.id);
    });
    if (counterEl) counterEl.textContent = `0${activeIdx + 1} / 0${SHOTS.length}`;
    if (captionEl) captionEl.textContent = shot.caption;
  }

  tabs.forEach((tab, idx) => tab.addEventListener('click', () => selectShot(idx)));
  prevBtn?.addEventListener('click', () => selectShot(activeIdx - 1));
  nextBtn?.addEventListener('click', () => selectShot(activeIdx + 1));

  // 3. Subtle Interactive Tension on Signature Corner Web (zero idle loop)
  const heroFrame = document.getElementById('heroFrame');
  const arcs = Array.from(document.querySelectorAll('#cornerWeb .web-arc'));
  if (heroFrame && arcs.length && window.matchMedia('(pointer: fine)').matches) {
    heroFrame.addEventListener('pointermove', (e) => {
      const r = heroFrame.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      const ny = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
      const pull = (nx * 0.65 + (1 - ny) * 0.35);
      arcs.forEach((arc, i) => {
        const scale = 1 + pull * (0.012 + i * 0.006);
        arc.style.transform = `scale(${scale.toFixed(4)})`;
      });
    }, { passive: true });

    heroFrame.addEventListener('pointerleave', () => {
      arcs.forEach((arc) => { arc.style.transform = ''; });
    });
  }

  // 4. Copy SHA256 Checksum
  const copyShaBtn = document.getElementById('copyShaBtn');
  const shaVal = document.getElementById('shaVal');
  copyShaBtn?.addEventListener('click', async () => {
    const text = shaVal?.textContent?.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      const orig = copyShaBtn.innerHTML;
      copyShaBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
      setTimeout(() => { copyShaBtn.innerHTML = orig; }, 1600);
    } catch {}
  });

  // 5. Live GitHub Releases Hydration (always serves latest Setup EXE, Portable ZIP & real SHA256)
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

      const fmtMb = (bytes) => `${(Number(bytes || 0) / 1048576).toFixed(1)} МБ`;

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
