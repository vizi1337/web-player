(() => {
  'use strict';

  /**
   * WEB Ambient Atmosphere Engine (Optimized 2D Canvas)
   * Strictly clipped inside #stageEl (working content area — never over window frames, rail, or player dock).
   * - Snow: crisp bright soft-edged offscreen sprites (zero shadowBlur in loop), gentle organic breeze,
   *   and a clean cool-white snow cap hugging the exact rounded top-left & top-right corners of #playerDock.
   * - Rain: batched distant layer + 2-pass tapered foreground streaks + delicate micro-splashes
   *   with fixed ring-buffer pools (zero per-frame allocations / zero splice).
   */
  class AtmosphereEngine {
    constructor(canvas, opts = {}) {
      this.canvas = canvas;
      this.ctx = canvas ? canvas.getContext('2d', { alpha: true }) : null;
      this.stageEl = opts.stageEl || canvas?.parentElement || null;
      this.dockEl = opts.dockEl || null;

      this.mode = 'off'; // 'off' | 'snow' | 'rain'
      this.density = 0.58; // 0.2..1.0
      this.wind = 0.18; // -1..1
      this.interact = true;
      this.theme = 'dark'; // 'dark' | 'milk' | 'light'
      this.onDarkCanvas = false;
      this.active = false;

      this.w = 0;
      this.h = 0;
      this.dpr = 1;

      this.dockLeft = 0;
      this.dockRight = 0;
      this.dockTop = 0;
      this.dockRadius = 0;
      this.cornerCutLeft = 0;
      this.cornerCutRight = 0;
      this.isFloatingDock = true;
      this.isZen = false;
      this.dockVisible = false;
      this.dockInteractFade = 1;
      this.lastMeasureAt = 0;

      // 1D snow cap heightmap (organic low hillocks wrapping dock corners)
      this.DRIFT_BINS = 160;
      this.drift = new Float32Array(this.DRIFT_BINS);
      this.driftScratch = new Float32Array(this.DRIFT_BINS);
      this.driftBase = new Float32Array(this.DRIFT_BINS);
      this._buildOrganicBaseProfile();

      // Particle array & fixed zero-allocation ring pools
      this.particles = [];
      this.MAX_SPLASHES = 64;
      this.splashPool = Array.from({ length: this.MAX_SPLASHES }, () => ({
        alive: false, x: 0, y: 0, vx: 0, vy: 0, r: 1, life: 0, maxLife: 0.2, gravity: 320, isSnow: false
      }));
      this.splashCursor = 0;

      this.MAX_RIPPLES = 28;
      this.ripplePool = Array.from({ length: this.MAX_RIPPLES }, () => ({
        alive: false, x: 0, y: 0, r: 1, maxR: 6, life: 0, maxLife: 0.2
      }));
      this.rippleCursor = 0;

      this._spriteKey = '';
      this._snowSprites = null;

      this.pointer = { x: -9999, y: -9999, vx: 0, vy: 0, active: false };
      this._rafId = null;
      this._lastTs = 0;
      this._t = 0;

      this._bindEvents();
      this._resize();
    }

    _buildOrganicBaseProfile() {
      // Clearly visible, natural low snow cap (4.0..8.4px) via non-periodic multi-mound noise
      const N = this.DRIFT_BINS;
      const raw = new Float32Array(N);
      let seed = 1337;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
      const mounds = [];
      for (let m = 0; m < 26; m++) {
        mounds.push({ c: rand(), w: 0.018 + rand() * 0.044, h: 1.4 + rand() * 2.9 });
      }
      for (let i = 0; i < N; i++) {
        const u = i / (N - 1);
        let h = 4.0;
        for (let m = 0; m < mounds.length; m++) {
          const d = (u - mounds[m].c) / mounds[m].w;
          if (d > -3 && d < 3) h += mounds[m].h * Math.exp(-d * d);
        }
        raw[i] = Math.min(8.5, h);
      }
      // 2 smoothing passes for soft organic snow hillock curvature
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < N; i++) {
          const l = raw[i > 0 ? i - 1 : i];
          const r = raw[i < N - 1 ? i + 1 : i];
          this.driftBase[i] = raw[i] * 0.54 + (l + r) * 0.23;
        }
        raw.set(this.driftBase);
      }
    }

    _bindEvents() {
      if (!this.canvas || !this.stageEl) return;
      if (typeof ResizeObserver === 'function') {
        this._ro = new ResizeObserver(() => this._resize());
        this._ro.observe(this.stageEl);
        if (this.dockEl) this._ro.observe(this.dockEl);
      } else {
        window.addEventListener('resize', () => this._resize());
      }

      if (this.dockEl) {
        this.dockEl.addEventListener('transitionend', () => this._measureDock(true), { passive: true });
      }
      if (this.stageEl) {
        this.stageEl.addEventListener('transitionend', () => this._resize(), { passive: true });
      }

      window.addEventListener('pointermove', (e) => {
        if (!this.active || this.mode === 'off' || !this.stageEl) return;
        const r = this.stageEl.getBoundingClientRect();
        const nx = e.clientX - r.left;
        const ny = e.clientY - r.top;
        if (nx >= 0 && nx <= r.width && ny >= 0 && ny <= r.height) {
          if (this.pointer.active) {
            this.pointer.vx = Math.max(-42, Math.min(42, nx - this.pointer.x));
            this.pointer.vy = Math.max(-42, Math.min(42, ny - this.pointer.y));
          }
          this.pointer.x = nx;
          this.pointer.y = ny;
          this.pointer.active = true;
          this._disturbDriftAtPointer();
        } else {
          this.pointer.active = false;
        }
      }, { passive: true });

      window.addEventListener('pointerleave', () => {
        this.pointer.active = false;
      }, { passive: true });

      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          this._stopLoop();
        } else if (this.active && this.mode !== 'off') {
          this._ensureLoop();
        }
      });
    }

    _useLightSurfacePalette() {
      return (this.theme === 'milk' || this.theme === 'light') && !this.onDarkCanvas;
    }

    _ensureSnowSprites() {
      const isLight = this._useLightSurfacePalette();
      const key = isLight ? this.theme : 'dark';
      if (this._spriteKey === key && this._snowSprites) return;
      this._spriteKey = key;

      // Crisp bright white snowflakes with short soft edge (no blurry ghost halos, zero runtime shadowBlur!)
      const makeSprite = (tier) => {
        const sz = 24;
        const c = document.createElement('canvas');
        c.width = sz;
        c.height = sz;
        const g = c.getContext('2d');
        const cx = sz * 0.5;
        const rad = tier === 0 ? 7.0 : (tier === 1 ? 8.8 : 10.2);

        if (isLight) {
          const halo = g.createRadialGradient(cx, cx + 0.5, rad * 0.35, cx, cx + 0.5, rad + 1.2);
          const tone = key === 'milk' ? '118, 108, 94' : '88, 104, 128';
          halo.addColorStop(0, `rgba(${tone}, 0.26)`);
          halo.addColorStop(0.68, `rgba(${tone}, 0.14)`);
          halo.addColorStop(1, `rgba(${tone}, 0)`);
          g.fillStyle = halo;
          g.fillRect(0, 0, sz, sz);

          const core = g.createRadialGradient(cx, cx, 0, cx, cx, rad * 0.85);
          core.addColorStop(0, 'rgba(255, 255, 255, 1)');
          core.addColorStop(0.56, 'rgba(255, 255, 255, 0.94)');
          core.addColorStop(0.84, 'rgba(255, 255, 255, 0.38)');
          core.addColorStop(1, 'rgba(255, 255, 255, 0)');
          g.fillStyle = core;
          g.fillRect(0, 0, sz, sz);
        } else {
          const core = g.createRadialGradient(cx, cx, 0, cx, cx, rad);
          core.addColorStop(0, 'rgba(255, 255, 255, 1)');
          core.addColorStop(tier === 2 ? 0.48 : 0.56, 'rgba(244, 248, 255, 0.92)');
          core.addColorStop(0.80, 'rgba(226, 237, 252, 0.34)');
          core.addColorStop(1, 'rgba(220, 232, 250, 0)');
          g.fillStyle = core;
          g.fillRect(0, 0, sz, sz);
        }
        return c;
      };

      this._snowSprites = [makeSprite(0), makeSprite(1), makeSprite(2)];
    }

    _resize() {
      if (!this.canvas || !this.stageEl || !this.ctx) return;
      // Use unscaled layout box (clientWidth/clientHeight) so CSS transforms on #stageEl never skew canvas coordinates
      const nw = Math.max(1, Math.round(this.stageEl.clientWidth || this.stageEl.getBoundingClientRect().width));
      const nh = Math.max(1, Math.round(this.stageEl.clientHeight || this.stageEl.getBoundingClientRect().height));
      const ndpr = Math.min(window.devicePixelRatio || 1, 1.25);
      if (nw !== this.w || nh !== this.h || ndpr !== this.dpr) {
        this.w = nw;
        this.h = nh;
        this.dpr = ndpr;
        this.canvas.width = Math.round(nw * ndpr);
        this.canvas.height = Math.round(nh * ndpr);
        this.ctx.setTransform(ndpr, 0, 0, ndpr, 0, 0);
      }
      this._measureDock(true);
      this._syncParticleCount();
    }

    _measureDock(force = false) {
      const now = performance.now();
      if (!force && now - this.lastMeasureAt < 50) return;
      this.lastMeasureAt = now;
      if (!this.stageEl) return;

      const cw = this.stageEl.clientWidth || this.w || 1;
      const ch = this.stageEl.clientHeight || this.h || 1;
      const shell = this.stageEl.closest('.window-shell');
      const isZen = Boolean(shell && shell.classList.contains('zen-mode'));
      this.isZen = isZen;

      // In Zen Mode: keep last dock coordinates while dockInteractFade smoothly dissolves cap/splashes -> 0
      if (isZen) {
        this.dockVisible = false;
        return;
      }

      let foundDock = false;
      if (this.dockEl) {
        const sr = this.stageEl.getBoundingClientRect();
        const dr = this.dockEl.getBoundingClientRect();
        const scaleX = sr.width > 0 ? sr.width / cw : 1;
        const scaleY = sr.height > 0 ? sr.height / ch : 1;
        const localTop = (dr.top - sr.top) / scaleY;
        const localLeft = (dr.left - sr.left) / scaleX;
        const localRight = (dr.right - sr.left) / scaleX;
        const localW = dr.width / scaleX;
        const localH = dr.height / scaleY;

        if (localW > 80 && localH > 20 && localTop < ch + 6 && localTop > 80) {
          const isFull = Boolean(shell && shell.classList.contains('dock-full'));
          const isFrameAll = Boolean(shell && shell.classList.contains('frame-all'));
          const isFrameNone = Boolean(shell && shell.classList.contains('frame-none'));
          this.isFloatingDock = !isFull;
          let rad = 0;
          if (this.isFloatingDock) {
            const cs = window.getComputedStyle(this.dockEl);
            rad = Math.max(0, Math.min(24, parseFloat(cs.borderTopLeftRadius) || 14));
            this.cornerCutLeft = 0;
            this.cornerCutRight = 0;
          } else {
            // Match bottom rounded frame corners of .bg-layer in dock-full mode
            this.cornerCutLeft = isFrameNone ? 0 : 16;
            this.cornerCutRight = isFrameAll ? 16 : 0;
          }
          this.dockRadius = rad;
          this.dockTop = Math.max(80, Math.min(ch, localTop));
          this.dockLeft = Math.max(0, localLeft);
          this.dockRight = Math.min(cw, localRight);
          foundDock = true;
        }
      }

      this.dockVisible = foundDock;
      if (!foundDock) {
        this.dockTop = ch;
        this.dockLeft = 0;
        this.dockRight = cw;
        this.dockRadius = 0;
        this.cornerCutLeft = 0;
        this.cornerCutRight = 0;
        this.isFloatingDock = false;
      }
    }

    // Exact top silhouette of #playerDock including its rounded left & right shoulders
    _dockContourY(x) {
      const R = this.dockRadius;
      if (R > 0.5) {
        const leftArcX = this.dockLeft + R;
        const rightArcX = this.dockRight - R;
        if (x < leftArcX) {
          const dx = Math.min(R, leftArcX - x);
          return this.dockTop + R - Math.sqrt(Math.max(0, R * R - dx * dx));
        }
        if (x > rightArcX) {
          const dx = Math.min(R, x - rightArcX);
          return this.dockTop + R - Math.sqrt(Math.max(0, R * R - dx * dx));
        }
      }
      return this.dockTop;
    }

    // Smooth shoulder taper at floating dock shoulders AND dock-full rounded frame corners
    _shoulderFactor(x) {
      const dl = x - this.dockLeft;
      const dr = this.dockRight - x;
      let factor = 1;
      const R = this.dockRadius;
      if (R > 1) {
        const edge = Math.min(dl, dr);
        const zone = R * 0.65;
        if (edge < zone) {
          const t = Math.max(0, edge / zone);
          factor = Math.min(factor, 0.18 + 0.82 * (t * t * (3 - 2 * t)));
        }
      }
      // Smoothly feather snow cap down to 0 inside dock-full bottom-left / bottom-right rounded frame corners
      if (this.cornerCutLeft > 0) {
        const zoneL = this.cornerCutLeft + 10;
        if (dl < zoneL) {
          const t = Math.max(0, Math.min(1, (dl - this.cornerCutLeft * 0.6) / (zoneL - this.cornerCutLeft * 0.6)));
          factor = Math.min(factor, t * t * (3 - 2 * t));
        }
      }
      if (this.cornerCutRight > 0) {
        const zoneR = this.cornerCutRight + 10;
        if (dr < zoneR) {
          const t = Math.max(0, Math.min(1, (dr - this.cornerCutRight * 0.6) / (zoneR - this.cornerCutRight * 0.6)));
          factor = Math.min(factor, t * t * (3 - 2 * t));
        }
      }
      return factor;
    }

    getDebugMetrics() {
      this._measureDock(true);
      let maxDrift = 0;
      for (let i = 0; i < this.DRIFT_BINS; i++) {
        if (this.drift[i] > maxDrift) maxDrift = this.drift[i];
      }
      return {
        mode: this.mode,
        active: this.active,
        interact: this.interact,
        isZen: this.isZen,
        dockVisible: this.dockVisible,
        dockInteractFade: Number(this.dockInteractFade.toFixed(2)),
        cornerCutLeft: this.cornerCutLeft,
        cornerCutRight: this.cornerCutRight,
        stageW: this.w,
        stageH: this.h,
        dockLeft: Number(this.dockLeft.toFixed(1)),
        dockRight: Number(this.dockRight.toFixed(1)),
        dockTop: Number(this.dockTop.toFixed(1)),
        dockRadius: Number(this.dockRadius.toFixed(1)),
        isFloatingDock: this.isFloatingDock,
        maxDrift: Number(maxDrift.toFixed(2))
      };
    }

    setConfig(cfg = {}) {
      const prevMode = this.mode;
      if (cfg.mode === 'snow' || cfg.mode === 'rain' || cfg.mode === 'off') {
        this.mode = cfg.mode;
      }
      if (typeof cfg.density === 'number' && Number.isFinite(cfg.density)) {
        this.density = Math.max(0.2, Math.min(1.0, cfg.density));
      }
      if (typeof cfg.wind === 'number' && Number.isFinite(cfg.wind)) {
        this.wind = Math.max(-1.0, Math.min(1.0, cfg.wind));
      }
      if (typeof cfg.interact === 'boolean') {
        this.interact = cfg.interact;
        if (!this.interact) this.drift.fill(0);
      }
      if (cfg.theme === 'dark' || cfg.theme === 'milk' || cfg.theme === 'light') {
        this.theme = cfg.theme;
      }
      if (typeof cfg.onDarkCanvas === 'boolean') {
        this.onDarkCanvas = cfg.onDarkCanvas;
      }
      if (typeof cfg.active === 'boolean') {
        this.active = cfg.active;
      }

      if (prevMode !== this.mode) {
        this.particles.length = 0;
        for (let i = 0; i < this.MAX_SPLASHES; i++) this.splashPool[i].alive = false;
        for (let i = 0; i < this.MAX_RIPPLES; i++) this.ripplePool[i].alive = false;
        this.drift.fill(0);
      }

      if (this.mode === 'snow' && this.interact) {
        let curMax = 0;
        for (let i = 0; i < this.DRIFT_BINS; i++) if (this.drift[i] > curMax) curMax = this.drift[i];
        if (curMax < 1.0) {
          // Populate full 1.0x organic snow cap immediately (4.0..8.5px) so it is crisp from frame 0
          for (let i = 0; i < this.DRIFT_BINS; i++) {
            this.drift[i] = this.driftBase[i];
          }
        }
      }

      if (this.mode === 'snow') this._ensureSnowSprites();
      this._measureDock(true);
      this._syncParticleCount();

      const shouldRun = this.active && this.mode !== 'off' && !document.hidden;
      if (this.canvas) {
        this.canvas.classList.toggle('is-active', this.active && this.mode !== 'off');
      }
      if (shouldRun) {
        this._ensureLoop();
      } else {
        this._stopLoop();
        if (this.ctx && (!this.active || this.mode === 'off')) {
          this.ctx.clearRect(0, 0, this.w, this.h);
        }
      }
    }

    refreshLayout() {
      this._resize();
    }

    _targetCount() {
      if (this.mode === 'off' || this.w < 10) return 0;
      const areaScale = Math.max(0.65, Math.min(1.45, (this.w * this.h) / (1200 * 750)));
      if (this.mode === 'snow') {
        return Math.round((34 + this.density * 86) * areaScale);
      }
      return Math.round((44 + this.density * 108) * areaScale);
    }

    _resetParticle(p, randomY) {
      const z = 0.22 + Math.random() * 0.78;
      const margin = 110;
      p.x = -margin + Math.random() * (this.w + margin * 2);
      p.y = randomY ? Math.random() * Math.max(100, this.dockTop || this.h) : (-12 - Math.random() * 55);
      p.z = z;

      if (this.mode === 'snow') {
        p.tier = z < 0.48 ? 0 : (z < 0.80 ? 1 : 2);
        p.size = 2.6 + z * 5.2 + Math.random() * 1.1;
        p.vy = 18 + z * 36 + Math.random() * 9;
        p.vx = this.wind * 56 * (0.4 + z * 0.65);
        p.phase1 = Math.random() * Math.PI * 2;
        p.phase2 = Math.random() * Math.PI * 2;
        p.freq1 = 0.55 + Math.random() * 0.65;
        p.freq2 = 1.25 + Math.random() * 0.85;
        p.swayAmp = 8 + z * 15;
        p.alpha = 0.42 + z * 0.52;
      } else {
        p.len = 11 + z * 18 + Math.random() * 5;
        p.vy = 460 + z * 430 + Math.random() * 85;
        p.lw = 0.55 + z * 0.55;
        p.alpha = 0.11 + z * 0.27;
      }
      return p;
    }

    _syncParticleCount() {
      const target = this._targetCount();
      while (this.particles.length < target) {
        this.particles.push(this._resetParticle({}, true));
      }
      if (this.particles.length > target) {
        this.particles.length = target;
      }
    }

    _depositSnow(x, amount) {
      const capLeft = this.dockLeft + (this.dockRadius > 1 ? 1.5 : 0);
      const capRight = this.dockRight - (this.dockRadius > 1 ? 1.5 : 0);
      const span = capRight - capLeft;
      if (span < 40) return;
      const u = (x - capLeft) / span;
      if (u < 0 || u > 1) return;
      const N = this.DRIFT_BINS;
      const idx = Math.round(u * (N - 1));
      const weights = [0.08, 0.18, 0.28, 0.34, 0.28, 0.18, 0.08];
      for (let k = -3; k <= 3; k++) {
        const bi = idx + k;
        if (bi >= 0 && bi < N) {
          const maxH = Math.min(11.0, this.driftBase[bi] + 3.2);
          this.drift[bi] = Math.min(maxH, this.drift[bi] + amount * weights[k + 3]);
        }
      }
    }

    _allocSplash(x, y, vx, vy, r, maxLife, gravity, isSnow) {
      const sp = this.splashPool[this.splashCursor];
      this.splashCursor = (this.splashCursor + 1) % this.MAX_SPLASHES;
      sp.alive = true;
      sp.x = x;
      sp.y = y;
      sp.vx = vx;
      sp.vy = vy;
      sp.r = r;
      sp.life = 0;
      sp.maxLife = maxLife;
      sp.gravity = gravity;
      sp.isSnow = isSnow;
    }

    _allocRipple(x, y, maxR, maxLife) {
      const rp = this.ripplePool[this.rippleCursor];
      this.rippleCursor = (this.rippleCursor + 1) % this.MAX_RIPPLES;
      rp.alive = true;
      rp.x = x;
      rp.y = y;
      rp.r = 1.1;
      rp.maxR = maxR;
      rp.life = 0;
      rp.maxLife = maxLife;
    }

    _disturbDriftAtPointer() {
      if (this.mode !== 'snow' || !this.interact || this.isZen || !this.dockVisible || this.dockInteractFade < 0.35) return;
      const capLeft = this.dockLeft + (this.dockRadius > 1 ? 1.5 : 0);
      const capRight = this.dockRight - (this.dockRadius > 1 ? 1.5 : 0);
      const span = capRight - capLeft;
      if (span < 40) return;
      const contourY = this._dockContourY(this.pointer.x);
      if (Math.abs(this.pointer.y - contourY) > 24) return;
      if (this.pointer.x < capLeft - 8 || this.pointer.x > capRight + 8) return;
      const spd = Math.hypot(this.pointer.vx, this.pointer.vy);
      if (spd < 2.4) return;

      const N = this.DRIFT_BINS;
      const u = Math.max(0, Math.min(1, (this.pointer.x - capLeft) / span));
      const idx = Math.round(u * (N - 1));
      let lifted = 0;
      for (let k = -4; k <= 4; k++) {
        const bi = idx + k;
        if (bi >= 0 && bi < N && this.drift[bi] > 0.6) {
          const falloff = 1 - Math.abs(k) / 5;
          const amt = Math.min(this.drift[bi] - 0.5, falloff * 0.6);
          if (amt > 0) {
            this.drift[bi] -= amt;
            lifted += amt;
          }
        }
      }
      if (lifted > 0.25) {
        for (let i = 0; i < 2; i++) {
          this._allocSplash(
            this.pointer.x + (Math.random() - 0.5) * 14,
            contourY - 1.5 - Math.random() * 3.5,
            this.pointer.vx * 2.0 + (Math.random() - 0.5) * 32,
            -20 - Math.random() * 38,
            2.2 + Math.random() * 2.0,
            0.40 + Math.random() * 0.30,
            64,
            true
          );
        }
      }
    }

    _spawnRainSplash(x, y, z) {
      const count = z > 0.65 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        const side = i === 0 ? -1 : 1;
        const spread = (0.28 + Math.random() * 0.45) * (count === 1 ? (Math.random() < 0.5 ? -1 : 1) : side);
        const spd = 34 + Math.random() * 48 * z;
        this._allocSplash(
          x + (Math.random() - 0.5) * 2,
          y - 0.4,
          spread * spd + this.wind * 20,
          -(26 + Math.random() * 44 * z),
          0.65 + z * 0.45,
          0.14 + Math.random() * 0.11,
          360,
          false
        );
      }
      if (z > 0.42) {
        this._allocRipple(x, y - 0.3, 4.2 + z * 4.5, 0.17);
      }
    }

    _ensureLoop() {
      if (this._rafId || document.hidden || !this.active || this.mode === 'off') return;
      this._lastTs = performance.now();
      const step = (now) => {
        if (!this.active || this.mode === 'off' || document.hidden) {
          this._rafId = null;
          return;
        }
        const dt = Math.min(0.033, Math.max(0.001, (now - this._lastTs) / 1000));
        this._lastTs = now;
        this._t += dt;
        this._updateAndRender(dt);
        this._rafId = requestAnimationFrame(step);
      };
      this._rafId = requestAnimationFrame(step);
    }

    _stopLoop() {
      if (this._rafId) {
        cancelAnimationFrame(this._rafId);
        this._rafId = null;
      }
    }

    _renderSnowCap(ctx, dt, isLight) {
      if (this.dockInteractFade < 0.015) return;
      // Exact corner-wrapping snow cap hugging #playerDock's top edge & rounded shoulders
      const R = this.dockRadius;
      const capLeft = this.dockLeft + (R > 1 ? 1.5 : (this.cornerCutLeft > 0 ? this.cornerCutLeft * 0.55 : 0));
      const capRight = this.dockRight - (R > 1 ? 1.5 : (this.cornerCutRight > 0 ? this.cornerCutRight * 0.55 : 0));
      const span = capRight - capLeft;
      if (span < 40) return;

      const N = this.DRIFT_BINS;
      const d = this.drift;
      const sc = this.driftScratch;
      const base = this.driftBase;
      const relax = dt * 0.06;
      let maxVal = 0;

      for (let i = 0; i < N; i++) {
        const l = d[i > 0 ? i - 1 : i];
        const r = d[i < N - 1 ? i + 1 : i];
        let v = d[i] * 0.90 + (l + r) * 0.05;
        const target = base[i];
        if (v > target + 0.9) v -= relax * (v - target) * 0.55;
        else if (v < target * 0.85) v += relax * (target - v) * 0.18;
        if (v > 11.0) v = 11.0;
        sc[i] = v;
        if (v > maxVal) maxVal = v;
      }
      d.set(sc);
      if (maxVal < 0.25) return;

      const stepX = span / (N - 1);
      ctx.save();
      ctx.globalAlpha = this.dockInteractFade;

      // Trace upper uneven hillock curve (left -> right), wrapping smoothly around the dock's rounded shoulders!
      ctx.beginPath();
      const firstX = capLeft;
      const firstBotY = this._dockContourY(firstX) + 2.2;
      ctx.moveTo(firstX, firstBotY);

      for (let i = 0; i < N; i++) {
        const bx = capLeft + i * stepX;
        const sh = this._shoulderFactor(bx);
        const by = this._dockContourY(bx) - d[i] * sh;
        if (i === 0) {
          ctx.lineTo(bx, by);
        } else {
          const px0 = capLeft + (i - 1) * stepX;
          const sh0 = this._shoulderFactor(px0);
          const py0 = this._dockContourY(px0) - d[i - 1] * sh0;
          ctx.quadraticCurveTo(px0, py0, (px0 + bx) * 0.5, (py0 + by) * 0.5);
        }
      }
      const lastX = capRight;
      const lastTopY = this._dockContourY(lastX) - d[N - 1] * this._shoulderFactor(lastX);
      ctx.lineTo(lastX, lastTopY);

      // Trace bottom edge back (right -> left) following exact dock rounded contour (+2.2px tucked cleanly behind dock z-index 25!)
      for (let i = N - 1; i >= 0; i -= 2) {
        const bx = capLeft + i * stepX;
        ctx.lineTo(bx, this._dockContourY(bx) + 2.2);
      }
      ctx.closePath();

      // Clean high-contrast cool-white snow cap fill (zero muddy grey, zero shadowBlur)
      const grad = ctx.createLinearGradient(0, this.dockTop - Math.max(5, maxVal), 0, this.dockTop + Math.min(10, R * 0.55 + 2));
      if (isLight) {
        if (this.theme === 'milk') {
          grad.addColorStop(0, '#FFFFFF');
          grad.addColorStop(0.62, '#F3F6FB');
          grad.addColorStop(1, '#CFC8BC');
        } else {
          grad.addColorStop(0, '#FFFFFF');
          grad.addColorStop(0.62, '#EEF3FA');
          grad.addColorStop(1, '#BEC9DA');
        }
      } else {
        grad.addColorStop(0, 'rgba(246, 250, 255, 0.98)');
        grad.addColorStop(0.55, 'rgba(226, 238, 254, 0.95)');
        grad.addColorStop(1, 'rgba(195, 214, 240, 0.92)');
      }
      ctx.fillStyle = grad;
      ctx.fill();

      // Crisp 1.5px top highlight rim (+ delicate cool-dark underside seam on light/milk themes so cap never blends into white!)
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        const bx = capLeft + i * stepX;
        const by = this._dockContourY(bx) - d[i] * this._shoulderFactor(bx);
        if (i === 0) {
          ctx.moveTo(bx, by);
        } else {
          const px0 = capLeft + (i - 1) * stepX;
          const py0 = this._dockContourY(px0) - d[i - 1] * this._shoulderFactor(px0);
          ctx.quadraticCurveTo(px0, py0, (px0 + bx) * 0.5, (py0 + by) * 0.5);
        }
      }
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = isLight
        ? (this.theme === 'milk' ? 'rgba(120, 108, 92, 0.36)' : 'rgba(88, 106, 134, 0.34)')
        : 'rgba(255, 255, 255, 0.92)';
      ctx.stroke();

      if (isLight) {
        ctx.beginPath();
        for (let i = 0; i < N; i += 2) {
          const bx = capLeft + i * stepX;
          const by = this._dockContourY(bx) - 0.3;
          if (i === 0) ctx.moveTo(bx, by);
          else ctx.lineTo(bx, by);
        }
        ctx.lineWidth = 1.0;
        ctx.strokeStyle = this.theme === 'milk' ? 'rgba(104, 92, 78, 0.28)' : 'rgba(76, 94, 120, 0.26)';
        ctx.stroke();
      }
      ctx.restore();
    }

    _updateAndRender(dt) {
      const ctx = this.ctx;
      if (!ctx || this.w < 2 || this.h < 2) return;
      this._measureDock(false);
      ctx.clearRect(0, 0, this.w, this.h);

      // Smoothly dissolve dock snow cap & rain bounces when entering/exiting Zen Mode (~0.32s)
      const targetDockFade = (this.interact && this.dockVisible && !this.isZen) ? 1 : 0;
      const fadeStep = dt / 0.32;
      if (this.dockInteractFade < targetDockFade) {
        this.dockInteractFade = Math.min(targetDockFade, this.dockInteractFade + fadeStep);
      } else if (this.dockInteractFade > targetDockFade) {
        this.dockInteractFade = Math.max(targetDockFade, this.dockInteractFade - fadeStep);
      }
      const canHitDock = !this.isZen && this.dockVisible && this.dockInteractFade > 0.35;

      const isLight = this._useLightSurfacePalette();
      const sLeft = this.dockLeft;
      const sRight = this.dockRight;
      const sSpan = Math.max(1, sRight - sLeft);

      if (this.mode === 'snow') {
        this._ensureSnowSprites();
        const sprites = this._snowSprites;
        const windPx = this.wind * 58;
        const pActive = this.pointer.active;
        const px = this.pointer.x;
        const py = this.pointer.y;
        const t = this._t;
        const list = this.particles;
        const N = this.DRIFT_BINS;

        ctx.save();
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          const sway = Math.sin(t * p.freq1 + p.phase1) * p.swayAmp
            + Math.sin(t * p.freq2 + p.phase2) * (p.swayAmp * 0.36);

          let pushX = 0;
          let pushY = 0;
          if (pActive) {
            const dx = p.x - px;
            const dy = p.y - py;
            const d2 = dx * dx + dy * dy;
            if (d2 > 4 && d2 < 9600) {
              const d = Math.sqrt(d2);
              const f = (1 - d / 98) * p.z;
              pushX = (dx / d) * f * 48 + this.pointer.vx * f * 1.4;
              pushY = (dy / d) * f * 18;
            }
          }

          p.vx += ((windPx * (0.42 + p.z * 0.68) + sway + pushX) - p.vx) * Math.min(1, dt * 3.6);
          p.x += p.vx * dt;
          p.y += (p.vy + pushY) * dt;

          let hit = false;
          if (canHitDock && p.x >= sLeft && p.x <= sRight) {
            const contourY = this._dockContourY(p.x);
            const bi = Math.max(0, Math.min(N - 1, Math.round(((p.x - sLeft) / sSpan) * (N - 1))));
            const groundY = contourY - this.drift[bi] * this._shoulderFactor(p.x) * 0.85;
            if (p.y >= groundY) {
              this._depositSnow(p.x, 0.16 + p.z * 0.24);
              hit = true;
            }
          }

          if (hit || p.y > this.h + 14 || p.x < -130 || p.x > this.w + 130) {
            this._resetParticle(p, false);
            continue;
          }

          const spImg = sprites[p.tier];
          const half = p.size * 0.5;
          ctx.globalAlpha = p.alpha;
          ctx.drawImage(spImg, p.x - half, p.y - half, p.size, p.size);
        }
        ctx.restore();

        if (this.interact && this.dockInteractFade > 0.015 && sSpan > 40) {
          this._renderSnowCap(ctx, dt, isLight);
        }
      } else if (this.mode === 'rain') {
        const slant = this.wind * 215;
        const list = this.particles;
        ctx.lineCap = 'round';

        // Pass 1: Batched distant rain layer (single beginPath + stroke)
        ctx.beginPath();
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          const vx = slant * (0.65 + p.z * 0.48);
          p.x += vx * dt;
          p.y += p.vy * dt;

          const hitDock = canHitDock && p.x >= sLeft && p.x <= sRight && p.y >= this._dockContourY(p.x);
          if (hitDock) {
            this._spawnRainSplash(p.x, this._dockContourY(p.x), p.z);
            this._resetParticle(p, false);
            continue;
          }
          if (p.y > this.h + 26 || p.x < -150 || p.x > this.w + 150) {
            this._resetParticle(p, false);
            continue;
          }

          if (p.z < 0.58) {
            const invV = p.len / Math.hypot(vx, p.vy);
            ctx.moveTo(p.x - vx * invV, p.y - p.vy * invV);
            ctx.lineTo(p.x, p.y);
          }
        }
        ctx.lineWidth = 0.72;
        ctx.strokeStyle = isLight ? 'rgba(72, 96, 128, 0.22)' : 'rgba(202, 222, 248, 0.18)';
        ctx.stroke();

        // Pass 2: Tapered foreground rain streaks (faint tail + crisper leading tip)
        ctx.beginPath();
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          if (p.z < 0.58) continue;
          const vx = slant * (0.65 + p.z * 0.48);
          const invV = p.len / Math.hypot(vx, p.vy);
          const dx = vx * invV;
          const dy = p.vy * invV;
          ctx.moveTo(p.x - dx, p.y - dy);
          ctx.lineTo(p.x - dx * 0.35, p.y - dy * 0.35);
        }
        ctx.lineWidth = 0.85;
        ctx.strokeStyle = isLight ? 'rgba(72, 96, 128, 0.20)' : 'rgba(206, 226, 252, 0.16)';
        ctx.stroke();

        ctx.beginPath();
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          if (p.z < 0.58) continue;
          const vx = slant * (0.65 + p.z * 0.48);
          const invV = p.len / Math.hypot(vx, p.vy);
          const dx = vx * invV;
          const dy = p.vy * invV;
          ctx.moveTo(p.x - dx * 0.42, p.y - dy * 0.42);
          ctx.lineTo(p.x, p.y);
        }
        ctx.lineWidth = 1.05;
        ctx.strokeStyle = isLight ? 'rgba(64, 90, 124, 0.42)' : 'rgba(222, 236, 255, 0.36)';
        ctx.stroke();
      }

      // Render pooled micro-splashes & snow-dust puffs (zero allocations, smoothly faded in Zen Mode)
      const fxFade = this.isZen ? this.dockInteractFade : 1;
      const snowSprite = this._snowSprites ? this._snowSprites[0] : null;
      for (let i = 0; i < this.MAX_SPLASHES; i++) {
        const sp = this.splashPool[i];
        if (!sp.alive) continue;
        sp.life += dt;
        if (sp.life >= sp.maxLife) {
          sp.alive = false;
          continue;
        }
        sp.vy += sp.gravity * dt;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        if (fxFade < 0.015) continue;
        const fade = (1 - sp.life / sp.maxLife) * fxFade;
        if (sp.isSnow && snowSprite) {
          ctx.save();
          ctx.globalAlpha = fade * (isLight ? 0.88 : 0.80);
          const sz = sp.r * (0.65 + 0.35 * fade);
          ctx.drawImage(snowSprite, sp.x - sz * 0.5, sp.y - sz * 0.5, sz, sz);
          ctx.restore();
        } else {
          ctx.beginPath();
          ctx.moveTo(sp.x - sp.vx * 0.012, sp.y - sp.vy * 0.012);
          ctx.lineTo(sp.x, sp.y);
          ctx.lineWidth = Math.max(0.65, sp.r * 0.9);
          ctx.lineCap = 'round';
          ctx.strokeStyle = isLight
            ? `rgba(68, 94, 126, ${fade * 0.48})`
            : `rgba(218, 234, 255, ${fade * 0.46})`;
          ctx.stroke();
        }
      }

      // Render whisper-thin flat impact ripples on dock rim
      for (let i = 0; i < this.MAX_RIPPLES; i++) {
        const rp = this.ripplePool[i];
        if (!rp.alive) continue;
        rp.life += dt;
        if (rp.life >= rp.maxLife) {
          rp.alive = false;
          continue;
        }
        if (fxFade < 0.015) continue;
        const u = rp.life / rp.maxLife;
        const rx = rp.r + (rp.maxR - rp.r) * u;
        const alpha = (1 - u) * 0.28 * fxFade;
        ctx.beginPath();
        ctx.ellipse(rp.x, rp.y, rx, 0.9, 0, 0, Math.PI * 2);
        ctx.lineWidth = 0.75;
        ctx.strokeStyle = isLight
          ? `rgba(68, 94, 126, ${alpha * 1.15})`
          : `rgba(220, 236, 255, ${alpha})`;
        ctx.stroke();
      }

      this.pointer.vx *= 0.82;
      this.pointer.vy *= 0.82;
    }
  }

  window.AtmosphereEngine = AtmosphereEngine;
})();
