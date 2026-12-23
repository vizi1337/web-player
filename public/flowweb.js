// WEB Interactive Silk Constellation ("Silk")
// Widescreen-aware editorial 14-spoke, 5-ring elastic spiderweb:
// - Scales gracefully across fullscreen 16:9 displays (elliptical organic silk expansion)
// - Displays 15-16 upcoming/previous tracks across 3 balanced orbital rings (zero empty holes!)
// - Real 2D spring-physics cursor plucking + cursor light sheen + magnetic micro-tethers + click ripples
// - Subtle micro-caption on Next (+1) node so upcoming track is readable at a glance without clutter

(function () {
  const SPOKES = 14;
  const RINGS = 5; // 0: inner core, 1: inner orbit, 2: mid orbit, 3: wide outer orbit, 4: perimeter veil
  const PROGRESS_CIRC = 2 * Math.PI * 59;

  // Hand-tuned organic slightly asymmetric 14-spoke angles (90° bottom kept wide & clear for active track caption)
  const SPOKE_ANGLES_DEG = [
    -3,    // 0: right
    21,    // 1: right-lower
    38,    // 2: lower-right (kept clear of bottom center caption)
    71,    // 3: bottom-right structural
    109,   // 4: bottom-left structural
    142,   // 5: lower-left (kept clear of bottom center caption)
    159,   // 6: left-lower
    183,   // 7: left
    207,   // 8: left-upper
    231,   // 9: upper-left
    255,   // 10: top-left
    284,   // 11: top-right
    309,   // 12: upper-right
    334    // 13: right-upper
  ];
  const SPOKE_ANGLES = SPOKE_ANGLES_DEG.map(d => (d * Math.PI) / 180);

  // 15 upcoming slots + optional -1 prev slot across 3 spacious rings (uses widescreen wings gracefully!)
  // When on track #0 (no prev track), the left inner slot (spoke 7, ring 1) is gracefully filled so there's no hole.
  const UPCOMING_SLOTS = [
    // Ring 1 (Inner orbit — closest upcoming)
    { ringIdx: 1, spokeIdx: 0,  size: 70, isNext: true },   // right (Next +1!)
    { ringIdx: 1, spokeIdx: 12, size: 58 },                 // upper-right (+2)
    { ringIdx: 1, spokeIdx: 9,  size: 58 },                 // upper-left (+3)
    { ringIdx: 1, spokeIdx: 2,  size: 54 },                 // lower-right (+4)
    { ringIdx: 1, spokeIdx: 5,  size: 54 },                 // lower-left (+5)

    // Ring 2 (Mid orbit — balanced surround)
    { ringIdx: 2, spokeIdx: 13, size: 50 },                 // right-upper (+6)
    { ringIdx: 2, spokeIdx: 1,  size: 50 },                 // right-lower (+7)
    { ringIdx: 2, spokeIdx: 11, size: 48 },                 // top-right (+8)
    { ringIdx: 2, spokeIdx: 10, size: 48 },                 // top-left (+9)
    { ringIdx: 2, spokeIdx: 8,  size: 50 },                 // left-upper (+10)
    { ringIdx: 2, spokeIdx: 6,  size: 50 },                 // left-lower (+11)

    // Ring 3 (Outer widescreen wings — fills fullscreen gracefully without crowding vertical edges!)
    { ringIdx: 3, spokeIdx: 0,  size: 42 },                 // far right (+12)
    { ringIdx: 3, spokeIdx: 7,  size: 42 },                 // far left (+13)
    { ringIdx: 3, spokeIdx: 13, size: 40 },                 // far upper-right (+14)
    { ringIdx: 3, spokeIdx: 8,  size: 40 },                 // far upper-left (+15)
    { ringIdx: 3, spokeIdx: 1,  size: 40 },                 // far lower-right (+16)
    { ringIdx: 3, spokeIdx: 6,  size: 40 }                  // far lower-left (+17)
  ];

  const PREV_SLOT = { ringIdx: 1, spokeIdx: 7, size: 54, isPrev: true };

  const easeOutCubic = (x) => 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3);
  const easeOutBack = (x) => {
    const t = Math.max(0, Math.min(1, x));
    const c1 = 1.32;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  };

  class FlowWebView {
    constructor(opts) {
      this.overlay = opts.overlay;
      this.stage = opts.stage;
      this.canvas = opts.canvas;
      this.nodesLayer = opts.nodesLayer;
      this.hoverPill = opts.hoverPill;
      this.hoverTag = opts.hoverTag;
      this.hoverTitle = opts.hoverTitle;
      this.hoverArtist = opts.hoverArtist;
      this.hoverReason = opts.hoverReason || null;
      this.getAudio = opts.getAudio;
      this.getArtwork = opts.getArtwork;
      this.getAccentHex = opts.getAccentHex;
      this.onSelectIndex = opts.onSelectIndex;
      this.onDismissIndex = opts.onDismissIndex;
      this.onTogglePlay = opts.onTogglePlay;
      this.onHoverTrack = opts.onHoverTrack;
      this.onContextTrack = opts.onContextTrack || null;
      this.onContextArtist = opts.onContextArtist || null;

      this.ctx = this.canvas.getContext('2d');
      this.isOpen = false;
      this.raf = null;
      this.t = 0;
      this.lastTs = 0;
      this.openElapsed = 0;
      this.ripples = [];
      this.lastTrackId = null;

      this.queue = [];
      this.currentIndex = -1;
      this.hoveredOffset = null;
      this.nodeCoords = new Map();
      this.centerProgCircle = null;
      this.centerWrap = null;
      this.hoverPrefetchTimer = null;

      this.pointer = { x: 0, y: 0, vx: 0, vy: 0, active: false, smoothAlpha: 0 };

      this.mesh = Array.from({ length: RINGS }, () =>
        Array.from({ length: SPOKES }, () => ({ dx: 0, dy: 0, vx: 0, vy: 0, x: 0, y: 0, energy: 0 }))
      );

      this._resize = this._resize.bind(this);
      this._tick = this._tick.bind(this);

      window.addEventListener('resize', this._resize);

      this.stage.addEventListener('pointermove', (e) => {
        const rect = this.stage.getBoundingClientRect();
        const nx = e.clientX - rect.left;
        const ny = e.clientY - rect.top;
        if (this.pointer.active) {
          const dvx = Math.max(-44, Math.min(44, nx - this.pointer.x));
          const dvy = Math.max(-44, Math.min(44, ny - this.pointer.y));
          this.pointer.vx = dvx;
          this.pointer.vy = dvy;
          this._strumAlongCursor(nx, ny, dvx, dvy);
        }
        this.pointer.x = nx;
        this.pointer.y = ny;
        this.pointer.active = true;
      });

      this.stage.addEventListener('pointerleave', () => {
        this.pointer.active = false;
        this.pointer.vx = 0;
        this.pointer.vy = 0;
      });

      this.stage.addEventListener('pointerdown', (e) => {
        if (e.target.closest('.fw-node') || e.target.closest('.fw-center-btn')) return;
        const rect = this._stageRect || this.stage.getBoundingClientRect();
        const cx = e.clientX - rect.left;
        const cy = e.clientY - rect.top;
        this._pluckPoint(cx, cy, 280, 230);
        this.ripples.push({ x: cx, y: cy, r: 6, maxR: 300, alpha: 0.72 });
      });

      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && this.isOpen) this._startLoop();
      });
    }

    _strumAlongCursor(mx, my, dvx, dvy) {
      const speed = Math.hypot(dvx, dvy);
      if (speed < 0.5) return;
      const radius = 195;
      for (let r = 0; r < RINGS; r++) {
        for (let s = 0; s < SPOKES; s++) {
          const v = this.mesh[r][s];
          const dist = Math.hypot(v.x - mx, v.y - my);
          if (dist < radius) {
            const f = Math.pow(1 - dist / radius, 1.75);
            v.vx += dvx * f * 2.4;
            v.vy += dvy * f * 2.4;
            v.energy = Math.min(1, v.energy + f * Math.min(1, speed / 11));
          }
        }
      }
    }

    _pluckPoint(px, py, radius = 230, impulse = 190) {
      for (let r = 0; r < RINGS; r++) {
        for (let s = 0; s < SPOKES; s++) {
          const v = this.mesh[r][s];
          const dx = v.x - px;
          const dy = v.y - py;
          const dist = Math.hypot(dx, dy);
          if (dist > 1 && dist < radius) {
            const f = Math.pow(1 - dist / radius, 1.5);
            v.vx += (dx / dist) * impulse * f;
            v.vy += (dy / dist) * impulse * f;
            v.energy = Math.min(1, v.energy + f * 0.9);
          }
        }
      }
    }

    _kickRadialImpulse(strength = 160) {
      const rect = this.stage.getBoundingClientRect();
      const cx = (rect.width || 1280) * 0.5;
      const cy = (rect.height || 720) * 0.5;
      for (let r = 0; r < RINGS; r++) {
        for (let s = 0; s < SPOKES; s++) {
          const a = SPOKE_ANGLES[s];
          const mult = (1 - r * 0.11) * strength;
          this.mesh[r][s].vx += Math.cos(a) * mult;
          this.mesh[r][s].vy += Math.sin(a) * mult;
          this.mesh[r][s].energy = Math.min(1, this.mesh[r][s].energy + 0.72);
        }
      }
      this.ripples.push({ x: cx, y: cy, r: 58, maxR: Math.max(rect.width, rect.height) * 0.52, alpha: 0.78 });
    }

    open() {
      if (this.isOpen) return;
      this.isOpen = true;
      this.openElapsed = 0;
      this.ripples = [];
      this.lastTs = performance.now();
      for (let r = 0; r < RINGS; r++) {
        for (let s = 0; s < SPOKES; s++) {
          const v = this.mesh[r][s];
          v.dx = v.dy = v.vx = v.vy = v.energy = 0;
        }
      }
      this.overlay.classList.remove('hidden');
      requestAnimationFrame(() => {
        if (!this.isOpen) return;
        this.overlay.classList.add('is-open');
        this._resize();
        this.renderNodes(true);
        this._kickRadialImpulse(120);
        this._startLoop();
      });
    }

    close() {
      if (!this.isOpen) return;
      this.isOpen = false;
      this.overlay.classList.remove('is-open');
      this._hideHoverPill();
      this._stopLoop();
      setTimeout(() => {
        if (!this.isOpen) this.overlay.classList.add('hidden');
      }, 300);
    }

    toggle() {
      if (this.isOpen) this.close();
      else this.open();
    }

    update(queue, currentIndex) {
      this.queue = Array.isArray(queue) ? queue : [];
      this.currentIndex = Number.isInteger(currentIndex) ? currentIndex : -1;
      const newTrackId = this.queue[this.currentIndex]?.id || null;
      const trackChanged = Boolean(newTrackId && newTrackId !== this.lastTrackId);
      this.lastTrackId = newTrackId;
      if (trackChanged && this.isOpen) this._kickRadialImpulse(150);
      if (this.isOpen) this.renderNodes(trackChanged);
    }

    _resize() {
      if (!this.isOpen) return;
      const rect = this.stage.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      this._stageRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.round(rect.width * dpr);
      this.canvas.height = Math.round(rect.height * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    // Widescreen-aware elliptical geometry: scales safely down to 940×620 (avoiding topbar overlap) and up to ultrawide
    _getGeometry(w, h) {
      const cx = w * 0.5;
      const cy = h < 620 ? h * 0.54 : h * 0.5;
      const aspectX = Math.max(1.0, Math.min(1.48, (w / Math.max(1, h)) * 0.78));

      const topSafe = 94;
      const availHalfY = Math.max(124, Math.min(cy - topSafe, h - cy - 42));
      const r1y = Math.max(94, Math.min(225, Math.min(h * 0.225, availHalfY * 0.58)));
      const r2y = Math.max(142, Math.min(350, Math.min(h * 0.355, availHalfY * 0.90)));
      const r3y = Math.max(192, Math.min(460, Math.min(h * 0.475, availHalfY * 1.18)));

      const radiiY = [r1y * 0.55, r1y, r2y, r3y, r3y * 1.32];
      // Horizontal radii stretch gracefully along the widescreen aspect (clamped safely inside stage padding)
      const maxX = w * 0.44;
      const radiiX = radiiY.map((ry, i) => {
        const stretched = ry * (i === 0 ? 1 + (aspectX - 1) * 0.45 : aspectX);
        return i <= 3 ? Math.min(stretched, maxX * (0.42 + i * 0.195)) : stretched;
      });

      return { cx, cy, radiiX, radiiY, aspectX, rOuterX: w * 0.56, rOuterY: h * 0.56 };
    }

    renderNodes(animateEntrance = false) {
      this.nodesLayer.innerHTML = '';
      this.nodeCoords.clear();
      this.hoveredOffset = null;
      this._hideHoverPill();

      const rect = this.stage.getBoundingClientRect();
      const w = rect.width || 1280;
      const h = rect.height || 720;
      const { cx, cy, radiiX, radiiY } = this._getGeometry(w, h);

      const centerTrack = this.queue[this.currentIndex];
      if (!centerTrack) return;

      // 1. Center Hub
      const cWrap = document.createElement('div');
      cWrap.className = 'fw-center-node' + (animateEntrance ? ' is-entering' : '');
      cWrap.style.left = '0px';
      cWrap.style.top = '0px';
      cWrap.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      const cArt = this.getArtwork(centerTrack);
      cWrap.innerHTML = `
        <button class="fw-center-btn" type="button">
          <svg class="fw-prog-svg" viewBox="0 0 126 126" aria-hidden="true">
            <circle class="fw-prog-outline" cx="63" cy="63" r="59"/>
            <circle class="fw-prog-bg" cx="63" cy="63" r="59"/>
            <circle class="fw-prog-arc" cx="63" cy="63" r="59" stroke-dasharray="${PROGRESS_CIRC.toFixed(2)}" stroke-dashoffset="${PROGRESS_CIRC.toFixed(2)}"/>
          </svg>
          <img class="fw-center-img" src="${cArt}" alt="" decoding="async" />
        </button>
        <div class="fw-center-caption">
          <div class="fw-center-title shimmer-title"></div>
          <div class="fw-center-artist"></div>
        </div>
      `;
      cWrap.querySelector('.fw-center-title').textContent = centerTrack.title;
      const cArtistEl = cWrap.querySelector('.fw-center-artist');
      cArtistEl.textContent = centerTrack.artist;
      cWrap.querySelector('.fw-center-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        this._kickRadialImpulse(130);
        if (this.onTogglePlay) this.onTogglePlay();
      });
      cWrap.querySelector('.fw-center-btn').addEventListener('contextmenu', (e) => {
        if (this.onContextTrack) this.onContextTrack(e, centerTrack);
      });
      cArtistEl.addEventListener('contextmenu', (e) => {
        if (this.onContextArtist) this.onContextArtist(e, centerTrack);
      });
      this.centerWrap = cWrap;
      this.centerProgCircle = cWrap.querySelector('.fw-prog-arc');
      this.nodesLayer.appendChild(cWrap);

      // 2. Build balanced slot list: show outer widescreen ring only when window is wide enough (>= 940px)
      const isWide = w >= 940;
      const hasPrev = this.currentIndex > 0;
      const activePlacements = [];

      if (hasPrev) {
        activePlacements.push({ ...PREV_SLOT, offset: -1, label: 'Предыдущий' });
      }

      const maxUpcoming = isWide ? (hasPrev ? 15 : 16) : (hasPrev ? 10 : 11);
      // If there's no previous track yet (track #0), place +4 on the inner-left slot so the web looks balanced!
      const slotPool = hasPrev
        ? UPCOMING_SLOTS
        : [
            UPCOMING_SLOTS[0],
            UPCOMING_SLOTS[1],
            UPCOMING_SLOTS[2],
            { ringIdx: 1, spokeIdx: 7, size: 56 }, // fills inner-left cleanly!
            ...UPCOMING_SLOTS.slice(3)
          ];

      const seenIds = new Set([centerTrack.id].filter(Boolean));
      const seenKeys = new Set([`${(centerTrack.artist || '').toLowerCase()}::${(centerTrack.title || '').toLowerCase()}`]);
      let placedUpcoming = 0;

      for (let offset = 1; this.currentIndex + offset < this.queue.length && placedUpcoming < Math.min(maxUpcoming, slotPool.length); offset++) {
        const qIdx = this.currentIndex + offset;
        const cand = this.queue[qIdx];
        if (!cand) continue;
        const key = `${(cand.artist || '').toLowerCase()}::${(cand.title || '').toLowerCase()}`;
        if ((cand.id && seenIds.has(cand.id)) || seenKeys.has(key)) continue;
        if (cand.id) seenIds.add(cand.id);
        seenKeys.add(key);

        const slot = slotPool[placedUpcoming];
        placedUpcoming += 1;
        // Skip outer ring 3 nodes on narrow windows so nothing ever gets cramped
        if (!isWide && slot.ringIdx >= 3) continue;
        activePlacements.push({
          ...slot,
          offset,
          label: placedUpcoming === 1 ? 'Следующий' : `+${placedUpcoming}`
        });
      }

      activePlacements.forEach((slot, idx) => {
        const qIdx = this.currentIndex + slot.offset;
        const track = this.queue[qIdx];
        if (!track) return;

        const a = SPOKE_ANGLES[slot.spokeIdx];
        const x = cx + Math.cos(a) * radiiX[slot.ringIdx];
        const y = cy + Math.sin(a) * radiiY[slot.ringIdx];
        const art = this.getArtwork(track);

        const node = document.createElement('div');
        node.className = 'fw-node'
          + (slot.offset === 1 ? ' is-next' : '')
          + (slot.offset === -1 ? ' is-prev' : '')
          + (slot.ringIdx === 2 ? ' is-mid' : '')
          + (slot.ringIdx >= 3 ? ' is-outer' : '');
        node.style.left = '0px';
        node.style.top = '0px';
        node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
        node.style.width = `${slot.size}px`;
        node.style.height = `${slot.size}px`;
        node.style.setProperty('--node-delay', `${30 + idx * 26}ms`);

        const dismissHtml = slot.offset > 0
          ? `<button class="fw-node-dismiss" type="button"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>`
          : '';

        // Subtle, clean micro-caption ONLY under the Next (+1) node so user knows what plays next at a glance
        const nextCaptionHtml = slot.offset === 1
          ? `<div class="fw-next-caption"><span class="fw-next-cap-title"></span></div>`
          : '';

        node.innerHTML = `
          <div class="fw-node-scale">
            <div class="fw-node-ring">
              <img class="fw-node-img" src="${art}" alt="" decoding="async" />
            </div>
            ${slot.offset === 1 ? '<span class="fw-next-dot" aria-hidden="true"></span>' : ''}
            ${dismissHtml}
            ${nextCaptionHtml}
          </div>
        `;
        if (slot.offset === 1) {
          const cap = node.querySelector('.fw-next-cap-title');
          if (cap) cap.textContent = track.title;
        }

        node.addEventListener('pointerenter', () => {
          this.hoveredOffset = slot.offset;
          const entry = this.nodeCoords.get(slot.offset);
          const v = this.mesh[slot.ringIdx][slot.spokeIdx];
          v.energy = 1;
          this._showHoverPill(track, slot, entry?.x ?? v.x ?? x, entry?.y ?? v.y ?? y);
          if (this.hoverPrefetchTimer) clearTimeout(this.hoverPrefetchTimer);
          this.hoverPrefetchTimer = setTimeout(() => {
            if (this.onHoverTrack) this.onHoverTrack(track);
          }, 100);
        });
        node.addEventListener('pointerleave', () => {
          if (this.hoveredOffset === slot.offset) {
            this.hoveredOffset = null;
            this._hideHoverPill();
          }
          if (this.hoverPrefetchTimer) { clearTimeout(this.hoverPrefetchTimer); this.hoverPrefetchTimer = null; }
        });

        node.addEventListener('click', (e) => {
          if (e.target.closest('.fw-node-dismiss')) return;
          e.stopPropagation();
          const v = this.mesh[slot.ringIdx][slot.spokeIdx];
          this._pluckPoint(v.x || x, v.y || y, 240, 185);
          if (this.onSelectIndex) this.onSelectIndex(qIdx);
        });

        node.addEventListener('contextmenu', (e) => {
          if (this.onContextTrack) {
            this.onContextTrack(e, track, slot.offset > 0 ? () => {
              const v = this.mesh[slot.ringIdx][slot.spokeIdx];
              this._pluckPoint(v.x || x, v.y || y, 220, 190);
              node.classList.add('is-dismissing');
              const dismissTrackId = track.id;
              setTimeout(() => {
                const curIdx = this.queue.findIndex((t, i) => i > this.currentIndex && t?.id === dismissTrackId);
                if (this.onDismissIndex && curIdx > this.currentIndex) this.onDismissIndex(curIdx, track);
              }, 190);
            } : null);
          }
        });

        if (slot.offset > 0) {
          const dismissAction = (e) => {
            e.preventDefault();
            e.stopPropagation();
            const v = this.mesh[slot.ringIdx][slot.spokeIdx];
            this._pluckPoint(v.x || x, v.y || y, 220, 190);
            node.classList.add('is-dismissing');
            const dismissTrackId = track.id;
            setTimeout(() => {
              const curIdx = this.queue.findIndex((t, i) => i > this.currentIndex && t?.id === dismissTrackId);
              if (this.onDismissIndex && curIdx > this.currentIndex) this.onDismissIndex(curIdx, track);
            }, 190);
          };
          const xBtn = node.querySelector('.fw-node-dismiss');
          if (xBtn) xBtn.addEventListener('click', dismissAction);
        }

        this.nodesLayer.appendChild(node);
        this.nodeCoords.set(slot.offset, { x, y, el: node, track, qIdx, slot, idx });
      });
    }

    _showHoverPill(track, slot, x, y) {
      if (!this.hoverPill) return;
      this.hoverTag.textContent = slot.label;
      this.hoverTitle.textContent = track.title;
      this.hoverArtist.textContent = track.artist;
      if (this.hoverReason) {
        const r = String(track.reason || '').trim();
        this.hoverReason.textContent = r;
        this.hoverReason.classList.toggle('hidden', !r);
      }

      const rect = this.stage.getBoundingClientRect();
      const above = y > rect.height * 0.58;
      const offsetY = above ? -(slot.size * 0.5 + 16) : (slot.size * 0.5 + 16);
      const clampedX = Math.max(128, Math.min(rect.width - 128, x));
      this.hoverPill.style.left = `${clampedX}px`;
      this.hoverPill.style.top = `${y + offsetY}px`;
      this.hoverPill.classList.toggle('is-above', above);
      this.hoverPill.classList.add('show');
    }

    _hideHoverPill() {
      if (this.hoverPill) this.hoverPill.classList.remove('show');
    }

    _startLoop() {
      if (this.raf) return;
      this.lastTs = performance.now();
      this.raf = requestAnimationFrame(this._tick);
    }

    _stopLoop() {
      if (this.raf) { cancelAnimationFrame(this.raf); this.raf = null; }
    }

    _isLightSurface() {
      const th = document.documentElement.dataset.theme;
      if (th !== 'milk' && th !== 'light') return false;
      const shell = document.getElementById('appShell');
      return !(shell && shell.classList.contains('bg-dark-canvas'));
    }

    _strokeSilk(buildPath, width, whiteAlpha, shadowAlpha = 0.6) {
      const ctx = this.ctx;
      const light = this._isLightSurface();
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      buildPath(ctx);
      if (shadowAlpha > 0.02) {
        ctx.strokeStyle = light
          ? `rgba(255, 252, 246, ${shadowAlpha * 0.72})`
          : `rgba(0, 0, 0, ${shadowAlpha})`;
        ctx.lineWidth = width + 2.0;
        ctx.stroke();
      }
      ctx.strokeStyle = light
        ? `rgba(31, 28, 24, ${Math.min(0.92, whiteAlpha * 0.88)})`
        : `rgba(255, 255, 255, ${whiteAlpha})`;
      ctx.lineWidth = width;
      ctx.stroke();
      ctx.restore();
    }

    _stepPhysics(w, h, dt, playing) {
      const { cx, cy, radiiX, radiiY } = this._getGeometry(w, h);
      const rot = Math.sin(this.t * 0.2) * 0.014;
      const step = Math.min(dt, 0.032);
      const springK = 25;
      const neighborK = 20;
      const damping = Math.exp(-3.8 * step);

      this.pointer.smoothAlpha += ((this.pointer.active ? 1 : 0) - this.pointer.smoothAlpha) * Math.min(1, step * 8);

      for (let i = this.ripples.length - 1; i >= 0; i--) {
        const rp = this.ripples[i];
        rp.r += step * 480;
        rp.alpha = Math.max(0, 0.72 * (1 - rp.r / rp.maxR));
        if (rp.r >= rp.maxR) this.ripples.splice(i, 1);
      }

      const hoveredEntry = this.hoveredOffset !== null ? this.nodeCoords.get(this.hoveredOffset) : null;
      const hoveredR = hoveredEntry ? hoveredEntry.slot.ringIdx : -1;
      const hoveredS = hoveredEntry ? hoveredEntry.slot.spokeIdx : -1;

      for (let r = 0; r < RINGS; r++) {
        const rx = radiiX[r];
        const ry = radiiY[r];
        for (let s = 0; s < SPOKES; s++) {
          const v = this.mesh[r][s];
          const isHoveredNode = (r === hoveredR && s === hoveredS);
          const a = rot + SPOKE_ANGLES[s];
          const waveAmp = (playing ? 4.4 : 2.2) * (0.42 + r * 0.24);
          const windR = Math.sin(this.t * 1.38 - r * 0.85 + s * 0.58) * waveAmp
            + Math.cos(this.t * 0.78 + s * 1.05) * (waveAmp * 0.3);
          const windT = Math.cos(this.t * 0.92 + r * 0.6 - s * 0.4) * (waveAmp * 0.38);

          const cosA = Math.cos(a);
          const sinA = Math.sin(a);
          const baseX = cx + cosA * (rx + windR) - sinA * windT;
          const baseY = cy + sinA * (ry + windR) + cosA * windT;

          let magX = 0, magY = 0;
          if (this.pointer.smoothAlpha > 0.01 && !isHoveredNode) {
            const toMx = this.pointer.x - baseX;
            const toMy = this.pointer.y - baseY;
            const dist = Math.hypot(toMx, toMy);
            const pullRadius = 210;
            if (dist > 6 && dist < pullRadius) {
              const f = Math.pow(1 - dist / pullRadius, 1.9) * this.pointer.smoothAlpha;
              magX = (toMx / dist) * f * 12;
              magY = (toMy / dist) * f * 12;
            }
          }

          let ax = -v.dx * springK;
          let ay = -v.dy * springK;
          const left = this.mesh[r][(s + SPOKES - 1) % SPOKES];
          const right = this.mesh[r][(s + 1) % SPOKES];
          ax += ((left.dx + right.dx) * 0.5 - v.dx) * neighborK;
          ay += ((left.dy + right.dy) * 0.5 - v.dy) * neighborK;
          if (r > 0) {
            const inner = this.mesh[r - 1][s];
            ax += (inner.dx - v.dx) * 11;
            ay += (inner.dy - v.dy) * 11;
          }
          if (r < RINGS - 1) {
            const outer = this.mesh[r + 1][s];
            ax += (outer.dx - v.dx) * 9;
            ay += (outer.dy - v.dy) * 9;
          }

          v.vx = (v.vx + ax * step) * damping;
          v.vy = (v.vy + ay * step) * damping;
          if (isHoveredNode) {
            // Keep hovered node anchored stably under the cursor while surrounding silk still shimmers
            v.vx *= 0.65;
            v.vy *= 0.65;
            v.dx *= 0.78;
            v.dy *= 0.78;
          } else {
            v.dx = Math.max(-18, Math.min(18, v.dx + v.vx * step));
            v.dy = Math.max(-18, Math.min(18, v.dy + v.vy * step));
          }
          v.baseX = baseX;
          v.baseY = baseY;
          v.x = baseX + magX + v.dx;
          v.y = baseY + magY + v.dy;
          v.energy = Math.max(0, v.energy - step * 1.45);
        }
      }

      this.pointer.vx *= 0.82;
      this.pointer.vy *= 0.82;

      const hx = cx + (this.pointer.smoothAlpha * ((this.pointer.x - cx) / Math.max(1, w)) * 8);
      const hy = cy + (this.pointer.smoothAlpha * ((this.pointer.y - cy) / Math.max(1, h)) * 7);
      if (this.centerWrap) {
        this.centerWrap.style.left = '0px';
        this.centerWrap.style.top = '0px';
        this.centerWrap.style.transform = `translate3d(${hx.toFixed(1)}px, ${hy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      }

      for (const entry of this.nodeCoords.values()) {
        const { slot, idx } = entry;
        const v = this.mesh[slot.ringIdx][slot.spokeIdx];
        const weave = easeOutBack(Math.min(1, Math.max(0, (this.openElapsed - 0.04 - idx * 0.022) / 0.52)));
        // Keep silk canvas strands vividly reactive while anchoring clickable cover nodes gently so they NEVER dodge the cursor!
        const isHov = (this.hoveredOffset === slot.offset);
        const anchorX = isHov ? v.baseX : (v.baseX + (v.x - v.baseX) * 0.22);
        const anchorY = isHov ? v.baseY : (v.baseY + (v.y - v.baseY) * 0.22);
        const x = hx + (anchorX - hx) * (0.24 + 0.76 * weave);
        const y = hy + (anchorY - hy) * (0.24 + 0.76 * weave);
        entry.x = x;
        entry.y = y;
        if (entry.el) {
          entry.el.style.left = '0px';
          entry.el.style.top = '0px';
          entry.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
        }
      }

      return { hx, hy };
    }

    _tick(now) {
      if (!this.isOpen || document.hidden) {
        this.raf = null;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
      this.lastTs = now;
      this.openElapsed = Math.min(3, this.openElapsed + dt);

      const audio = this.getAudio ? this.getAudio() : null;
      const playing = Boolean(audio && !audio.paused && !audio.ended);
      this.t += dt * (playing ? 1.05 : 0.45);

      if (this.centerProgCircle && audio) {
        const dur = audio.duration || this.queue[this.currentIndex]?.duration || 0;
        const ratio = dur > 0 ? Math.max(0, Math.min(1, audio.currentTime / dur)) : 0;
        this.centerProgCircle.style.strokeDashoffset = (PROGRESS_CIRC * (1 - ratio)).toFixed(2);
      }

      const w = this._stageRect?.width || this.stage.clientWidth;
      const h = this._stageRect?.height || this.stage.clientHeight;
      if (w > 0 && h > 0) {
        const dyn = this._stepPhysics(w, h, dt, playing);
        this._drawWeb(w, h, dyn);
      }
      this.raf = requestAnimationFrame(this._tick);
    }

    _drawWeb(w, h, dyn) {
      const ctx = this.ctx;
      ctx.clearRect(0, 0, w, h);

      const { hx, hy } = dyn;
      const spokeProg = easeOutCubic(this.openElapsed / 0.44);
      const mxPtr = this.pointer.x;
      const myPtr = this.pointer.y;
      const ptrOn = this.pointer.smoothAlpha;

      // 1. Hair-fine Curved Elastic Spokes spanning full widescreen canvas
      for (let s = 0; s < SPOKES; s++) {
        const pts = [{ x: hx, y: hy }];
        let spokeLight = 0;
        for (let r = 0; r < RINGS; r++) {
          const v = this.mesh[r][s];
          pts.push({
            x: hx + (v.x - hx) * spokeProg,
            y: hy + (v.y - hy) * spokeProg
          });
          if (ptrOn > 0.02) {
            const d = Math.hypot(v.x - mxPtr, v.y - myPtr);
            if (d < 200) spokeLight = Math.max(spokeLight, (1 - d / 200) * ptrOn);
          }
          spokeLight = Math.max(spokeLight, v.energy * 0.7);
        }
        // Extend outer tip gracefully toward canvas edges
        const last = pts[pts.length - 1];
        const prev = pts[pts.length - 2];
        pts.push({
          x: last.x + (last.x - prev.x) * 0.85,
          y: last.y + (last.y - prev.y) * 0.85
        });

        this._strokeSilk((c) => {
          c.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length - 1; i++) {
            c.quadraticCurveTo(pts[i].x, pts[i].y, (pts[i].x + pts[i + 1].x) * 0.5, (pts[i].y + pts[i + 1].y) * 0.5);
          }
          const end = pts[pts.length - 1];
          c.lineTo(end.x, end.y);
        }, 1.0 + spokeLight * 0.75, 0.21 + spokeLight * 0.56, 0.52 + spokeLight * 0.25);
      }

      // 2. 5 Sweeping Deep-Sag Catenary Silk Rings
      const ringMeta = [
        { delay: 0.05, width: 1.0,  alpha: 0.22, sag: 0.81 },
        { delay: 0.11, width: 1.35, alpha: 0.42, sag: 0.80 },
        { delay: 0.17, width: 1.20, alpha: 0.33, sag: 0.80 },
        { delay: 0.23, width: 1.05, alpha: 0.24, sag: 0.81 },
        { delay: 0.29, width: 0.85, alpha: 0.13, sag: 0.83 }
      ];

      ringMeta.forEach((rm, rIdx) => {
        const prog = easeOutCubic((this.openElapsed - rm.delay) / 0.48);
        if (prog <= 0.01) return;
        const fullSegs = Math.floor(SPOKES * prog);

        for (let s = 0; s < fullSegs; s++) {
          const p0 = this.mesh[rIdx][s];
          const p1 = this.mesh[rIdx][(s + 1) % SPOKES];
          const midX = (p0.x + p1.x) * 0.5;
          const midY = (p0.y + p1.y) * 0.5;
          const cxArch = hx + (midX - hx) * rm.sag;
          const cyArch = hy + (midY - hy) * rm.sag;

          let light = Math.max(p0.energy, p1.energy) * 0.65;
          if (ptrOn > 0.02) {
            const d = Math.hypot(cxArch - mxPtr, cyArch - myPtr);
            if (d < 215) light = Math.max(light, Math.pow(1 - d / 215, 1.35) * ptrOn);
          }

          this._strokeSilk((c) => {
            c.moveTo(p0.x, p0.y);
            c.quadraticCurveTo(cxArch, cyArch, p1.x, p1.y);
          }, rm.width + light * 0.85, Math.min(0.95, rm.alpha + light * 0.58), 0.48 + light * 0.3);
        }
      });

      // 3. Delicate Magnetic Cursor Micro-Filaments
      if (ptrOn > 0.05 && this.openElapsed > 0.35) {
        const nearest = [];
        for (let r = 0; r <= 3; r++) {
          for (let s = 0; s < SPOKES; s++) {
            const v = this.mesh[r][s];
            const d = Math.hypot(v.x - mxPtr, v.y - myPtr);
            if (d < 170) nearest.push({ v, d });
          }
        }
        nearest.sort((a, b) => a.d - b.d);
        for (const item of nearest.slice(0, 3)) {
          const strength = (1 - item.d / 170) * ptrOn;
          const midX = (item.v.x + mxPtr) * 0.5;
          const midY = (item.v.y + myPtr) * 0.5 + 8 * strength;
          this._strokeSilk((c) => {
            c.moveTo(item.v.x, item.v.y);
            c.quadraticCurveTo(midX, midY, mxPtr, myPtr);
          }, 0.9, strength * 0.42, strength * 0.36);
        }
      }

      // 4. Tactile Click / Track-Change Ripples
      const lightCanvas = this._isLightSurface();
      for (const rp of this.ripples) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.strokeStyle = lightCanvas
          ? `rgba(31, 28, 24, ${rp.alpha * 0.45})`
          : `rgba(255, 255, 255, ${rp.alpha * 0.55})`;
        ctx.lineWidth = 1.25;
        ctx.stroke();
        ctx.restore();
      }

      // 6. Active Strand (Center -> Next +1 & Hovered Node) + Smooth Gliding Silk Pearls
      for (const [offset, info] of this.nodeCoords.entries()) {
        const isNext = offset === 1;
        const isHovered = this.hoveredOffset === offset;
        if (!isNext && !isHovered) continue;

        const { ringIdx, spokeIdx } = info.slot;
        const vMid = ringIdx >= 2 ? this.mesh[ringIdx - 1][spokeIdx] : null;
        const mx = vMid ? vMid.x : ((hx + info.x) * 0.5 + (hy - info.y) * 0.04);
        const my = vMid ? vMid.y : ((hy + info.y) * 0.5 + (info.x - hx) * 0.04);

        this._strokeSilk((c) => {
          c.moveTo(hx, hy);
          c.quadraticCurveTo(mx, my, info.x, info.y);
        }, isHovered ? 2.15 : 1.85, isHovered ? 0.96 : 0.84, 0.86);

        const phases = isNext ? [0, 0.5] : [0];
        for (const phase of phases) {
          const u = (this.t * 0.54 + phase) % 1;
          const inv = 1 - u;
          const bx = inv * inv * hx + 2 * inv * u * mx + u * u * info.x;
          const by = inv * inv * hy + 2 * inv * u * my + u * u * info.y;
          const fade = Math.sin(u * Math.PI);
          if (fade < 0.05) continue;
          const pr = 2.8 * (0.65 + 0.35 * fade);
          ctx.beginPath();
          ctx.arc(bx, by, pr + 1.4, 0, Math.PI * 2);
          ctx.fillStyle = lightCanvas
            ? `rgba(255, 252, 246, ${0.85 * fade})`
            : `rgba(0, 0, 0, ${0.86 * fade})`;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(bx, by, pr, 0, Math.PI * 2);
          ctx.fillStyle = lightCanvas
            ? `rgba(31, 28, 24, ${0.92 * fade})`
            : `rgba(255, 255, 255, ${0.98 * fade})`;
          ctx.fill();
        }
      }

      // 7. Widescreen Elliptical Edge Feather (scales with full width & height, never clips into a tiny circle!)
      ctx.save();
      ctx.globalCompositeOperation = 'destination-in';
      const maxDim = Math.max(w, h) * 0.56;
      ctx.translate(hx, hy);
      ctx.scale((w * 0.56) / maxDim, (h * 0.56) / maxDim);
      const mask = ctx.createRadialGradient(0, 0, maxDim * 0.56, 0, 0, maxDim);
      mask.addColorStop(0, 'rgba(0,0,0,1)');
      mask.addColorStop(0.76, 'rgba(0,0,0,0.88)');
      mask.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = mask;
      ctx.fillRect(-maxDim, -maxDim, maxDim * 2, maxDim * 2);
      ctx.restore();
    }
  }

  window.FlowWebView = FlowWebView;
})();
