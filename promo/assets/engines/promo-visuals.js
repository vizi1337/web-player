'use strict';

// Deterministic 2D Canvas Renderers for WEB 0.3.0 HyperFrames Promo
// Every function is a pure function of time `t` so multi-worker parallel rendering is 100% flicker-free.

(function () {
  function seeded(i, salt) {
    const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  // 1. Deterministic Atmosphere Engine (Snow + Corner-Wrapping Dock Snow Cap, Rain + Micro-Splashes)
  function renderAtmosphereAt(canvas, t, mode, opts = {}) {
    if (!canvas) return;
    const w = opts.width || canvas.clientWidth || 1680;
    const h = opts.height || canvas.clientHeight || 900;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    if (mode === 'off') return;

    const isLight = Boolean(opts.isLight);
    const alpha = Math.max(0, Math.min(1, opts.alpha ?? 1));
    ctx.save();
    ctx.globalAlpha = alpha;

    if (mode === 'snow') {
      const count = 175;
      for (let i = 0; i < count; i++) {
        const layer = seeded(i, 1); // 0=far, 1=near
        const r = 1.4 + layer * 3.4;
        const speedY = 48 + layer * 95;
        const windX = 22 + layer * 34;
        const x0 = seeded(i, 2) * (w + 200) - 100;
        const y0 = seeded(i, 3) * (h + 120);
        const swayAmp = 14 + seeded(i, 4) * 24;
        const swayFreq = 0.8 + seeded(i, 5) * 1.1;
        const phase = seeded(i, 6) * Math.PI * 2;

        const y = ((y0 + t * speedY) % (h + 40)) - 20;
        const x = ((x0 + t * windX + Math.sin(t * swayFreq + phase) * swayAmp) % (w + 80) + (w + 80)) % (w + 80) - 40;
        const flakeAlpha = (0.32 + layer * 0.58) * (isLight ? 0.92 : 0.95);

        const grad = ctx.createRadialGradient(x, y, 0, x, y, r * 1.45);
        if (isLight) {
          grad.addColorStop(0, `rgba(255,255,255,${flakeAlpha})`);
          grad.addColorStop(0.55, `rgba(175,198,228,${flakeAlpha * 0.85})`);
          grad.addColorStop(1, 'rgba(155,180,215,0)');
        } else {
          grad.addColorStop(0, `rgba(255,255,255,${flakeAlpha})`);
          grad.addColorStop(0.55, `rgba(244,248,255,${flakeAlpha * 0.65})`);
          grad.addColorStop(1, 'rgba(244,248,255,0)');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, r * 1.45, 0, Math.PI * 2);
        ctx.fill();
      }

      // Signature Corner-Wrapping Snow Cap sitting cleanly atop the bottom Player Dock (4-8.5px height)
      const capGrowth = Math.max(0, Math.min(1, opts.capGrowth ?? 1));
      if (capGrowth > 0.02) {
        const dockMarginX = opts.dockMarginX ?? 34;
        const dockY = h - (opts.dockBottomOffset ?? 2);
        const capW = w - dockMarginX * 2;
        const segs = 72;
        ctx.save();
        ctx.beginPath();
        // Left rounded corner wrap
        ctx.moveTo(dockMarginX - 3, dockY + 4);
        ctx.quadraticCurveTo(dockMarginX - 2, dockY - 3 * capGrowth, dockMarginX + 14, dockY - 4.5 * capGrowth);
        for (let s = 1; s <= segs; s++) {
          const u = s / segs;
          const px = dockMarginX + 14 + u * (capW - 28);
          const drift =
            4.6 +
            2.1 * Math.sin(u * Math.PI * 5.2 + 0.7) +
            1.4 * Math.sin(u * Math.PI * 11.4 - 0.5) +
            0.8 * Math.cos(u * Math.PI * 19.0 + 1.1);
          const taper = Math.sin(u * Math.PI);
          const hPx = (3.4 + drift * (0.55 + 0.45 * taper)) * capGrowth;
          ctx.lineTo(px, dockY - hPx);
        }
        // Right rounded corner wrap
        ctx.quadraticCurveTo(dockMarginX + capW + 2, dockY - 3 * capGrowth, dockMarginX + capW + 3, dockY + 4);
        ctx.lineTo(dockMarginX + capW - 4, dockY + 5);
        ctx.lineTo(dockMarginX + 4, dockY + 5);
        ctx.closePath();

        const capGrad = ctx.createLinearGradient(0, dockY - 10, 0, dockY + 5);
        if (isLight) {
          capGrad.addColorStop(0, 'rgba(255,255,255,0.99)');
          capGrad.addColorStop(0.65, 'rgba(218,230,246,0.96)');
          capGrad.addColorStop(1, 'rgba(176,196,222,0.88)');
        } else {
          capGrad.addColorStop(0, 'rgba(255,255,255,0.96)');
          capGrad.addColorStop(0.65, 'rgba(232,240,252,0.88)');
          capGrad.addColorStop(1, 'rgba(205,218,238,0.45)');
        }
        ctx.shadowColor = isLight ? 'rgba(90,115,155,0.22)' : 'rgba(255,255,255,0.32)';
        ctx.shadowBlur = 8;
        ctx.fillStyle = capGrad;
        ctx.fill();
        ctx.restore();
      }
    } else if (mode === 'rain') {
      const dropCount = 155;
      const slant = 0.22;
      ctx.lineCap = 'round';
      for (let i = 0; i < dropCount; i++) {
        const depth = seeded(i, 11);
        const speed = 780 + depth * 560;
        const len = 18 + depth * 32;
        const x0 = seeded(i, 12) * (w + 300) - 150;
        const y0 = seeded(i, 13) * (h + 200);
        const y = ((y0 + t * speed) % (h + 120)) - 60;
        const x = ((x0 + t * speed * slant) % (w + 260) + (w + 260)) % (w + 260) - 130;
        const a = (0.16 + depth * 0.36);

        const g = ctx.createLinearGradient(x - len * slant, y - len, x, y);
        if (isLight) {
          g.addColorStop(0, 'rgba(85,112,150,0)');
          g.addColorStop(1, `rgba(70,96,138,${a * 1.15})`);
        } else {
          g.addColorStop(0, 'rgba(210,228,255,0)');
          g.addColorStop(1, `rgba(225,238,255,${a})`);
        }
        ctx.strokeStyle = g;
        ctx.lineWidth = 0.8 + depth * 0.9;
        ctx.beginPath();
        ctx.moveTo(x - len * slant, y - len);
        ctx.lineTo(x, y);
        ctx.stroke();
      }

      // Deterministic micro-splash rings at bottom edge
      const splashCount = 26;
      const baseY = h - 4;
      for (let i = 0; i < splashCount; i++) {
        const period = 0.55 + seeded(i, 21) * 0.45;
        const offset = seeded(i, 22) * period;
        const cyc = ((t + offset) % period) / period; // 0..1
        const sx = 60 + seeded(i, 23 + Math.floor((t + offset) / period)) * (w - 120);
        const rx = 3 + cyc * 14;
        const ry = 1.1 + cyc * 3.2;
        const sa = (1 - cyc) * 0.48;
        ctx.strokeStyle = isLight ? `rgba(75,102,142,${sa})` : `rgba(220,234,255,${sa})`;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.ellipse(sx, baseY - seeded(i, 24) * 5, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  // 2. Deterministic Matte Obsidian Vinyl Disc Canvas
  function renderVinylAt(canvas, t, coverImg, accentRgb) {
    if (!canvas) return;
    const size = 440;
    if (canvas.width !== size || canvas.height !== size) {
      canvas.width = size;
      canvas.height = size;
    }
    const ctx = canvas.getContext('2d');
    const cx = size / 2;
    const cy = size / 2;
    const R = size * 0.47;
    ctx.clearRect(0, 0, size, size);

    // Subtle soft obsidian shadow
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    const body = ctx.createRadialGradient(cx, cy, R * 0.15, cx, cy, R);
    body.addColorStop(0, '#18181b');
    body.addColorStop(0.55, '#0f0f12');
    body.addColorStop(0.92, '#151519');
    body.addColorStop(1, '#09090b');
    ctx.fillStyle = body;
    ctx.fill();

    // Micro-grooves
    for (let r = R * 0.40; r < R * 0.96; r += 3.2) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,255,255,${0.022 + 0.015 * Math.sin(r * 0.45)})`;
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    // Soft specular light sheen across vinyl
    const sheenAng = -0.75 + Math.sin(t * 0.5) * 0.08;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(sheenAng);
    const sheen = ctx.createLinearGradient(-R, 0, R, 0);
    sheen.addColorStop(0, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.45, 'rgba(255,255,255,0.055)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,0.09)');
    sheen.addColorStop(0.55, 'rgba(255,255,255,0.045)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.96, 0, Math.PI * 2);
    ctx.fillStyle = sheen;
    ctx.fill();
    ctx.restore();

    // Spinning center art label
    const labelR = R * 0.36;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(t * 0.85);
    ctx.beginPath();
    ctx.arc(0, 0, labelR, 0, Math.PI * 2);
    ctx.clip();
    if (coverImg && coverImg.complete && coverImg.naturalWidth > 0) {
      ctx.drawImage(coverImg, -labelR, -labelR, labelR * 2, labelR * 2);
    } else {
      ctx.fillStyle = `rgb(${(accentRgb || [184, 119, 237]).join(',')})`;
      ctx.fillRect(-labelR, -labelR, labelR * 2, labelR * 2);
    }
    ctx.restore();

    // Clean matte spindle hole
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#09090b';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  // 3. Deterministic Silk Spiderweb Constellation Canvas (monochrome double-contour, ZERO intersection beads!)
  function renderSilkAt(canvas, t, tracks, coverMap) {
    if (!canvas) return;
    const w = 1760;
    const h = 920;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.47;
    const spokes = 12;
    const rings = [118, 210, 315, 425];
    const maxR = 455;

    // Synthetic smooth cursor gliding across nodes so the web responds alive!
    const curX = cx + Math.cos(t * 0.72) * 260;
    const curY = cy + Math.sin(t * 0.58) * 170;

    const displace = (px, py) => {
      const dx = px - curX;
      const dy = py - curY;
      const dist = Math.hypot(dx, dy);
      const pull = Math.exp(-(dist * dist) / (190 * 190)) * 14;
      const breathe = Math.sin(t * 1.1 + px * 0.008 + py * 0.008) * 3.5;
      return [px - (dx / (dist + 1)) * pull + breathe, py - (dy / (dist + 1)) * pull + breathe * 0.6];
    };

    // Draw subtle radial spokes
    ctx.strokeStyle = 'rgba(255,255,255,0.11)';
    ctx.lineWidth = 1.15;
    for (let s = 0; s < spokes; s++) {
      const ang = (s / spokes) * Math.PI * 2 - Math.PI / 2;
      const [ex, ey] = displace(cx + Math.cos(ang) * maxR, cy + Math.sin(ang) * maxR);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }

    // Draw scalloped silk rings (NO intersection beads!)
    for (let rIdx = 0; rIdx < rings.length; rIdx++) {
      const rad = rings[rIdx];
      ctx.strokeStyle = `rgba(255,255,255,${0.15 - rIdx * 0.025})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let s = 0; s < spokes; s++) {
        const a1 = (s / spokes) * Math.PI * 2 - Math.PI / 2;
        const a2 = ((s + 1) / spokes) * Math.PI * 2 - Math.PI / 2;
        const aMid = (a1 + a2) * 0.5;
        const [x1, y1] = displace(cx + Math.cos(a1) * rad, cy + Math.sin(a1) * rad);
        const [x2, y2] = displace(cx + Math.cos(a2) * rad, cy + Math.sin(a2) * rad);
        const [xm, ym] = displace(cx + Math.cos(aMid) * rad * 0.90, cy + Math.sin(aMid) * rad * 0.90);
        if (s === 0) ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(xm, ym, x2, y2);
      }
      ctx.closePath();
      ctx.stroke();
    }

    // 10 Orbital cover nodes on rings 1 & 2
    const activeOrbitIdx = Math.floor(t * 0.55) % 10;
    const nodePositions = [];
    for (let i = 0; i < 10; i++) {
      const tr = tracks[(i + 1) % tracks.length];
      const ringR = i % 2 === 0 ? rings[1] : rings[2];
      const baseAng = (i / 10) * Math.PI * 2 - Math.PI / 2 + Math.sin(t * 0.28 + i) * 0.06;
      const [nx, ny] = displace(cx + Math.cos(baseAng) * ringR, cy + Math.sin(baseAng) * ringR);
      const isFocused = i === activeOrbitIdx;
      const nr = isFocused ? 38 : 29;
      nodePositions.push({ nx, ny, nr, tr, isFocused });
    }

    // Luminous silk link from center hub to focused next track
    const foc = nodePositions[activeOrbitIdx];
    if (foc) {
      const lg = ctx.createLinearGradient(cx, cy, foc.nx, foc.ny);
      lg.addColorStop(0, 'rgba(255,255,255,0.85)');
      lg.addColorStop(1, 'rgba(255,255,255,0.45)');
      ctx.strokeStyle = lg;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(foc.nx, foc.ny);
      ctx.stroke();
    }

    // Draw orbital cover circles with crisp monochrome contour
    for (const n of nodePositions) {
      const img = coverMap[n.tr.coverFile];
      ctx.save();
      ctx.beginPath();
      ctx.arc(n.nx, n.ny, n.nr, 0, Math.PI * 2);
      ctx.clip();
      if (img && img.complete && img.naturalWidth > 0) {
        ctx.drawImage(img, n.nx - n.nr, n.ny - n.nr, n.nr * 2, n.nr * 2);
      } else {
        ctx.fillStyle = '#222';
        ctx.fillRect(n.nx - n.nr, n.ny - n.nr, n.nr * 2, n.nr * 2);
      }
      ctx.restore();

      ctx.beginPath();
      ctx.arc(n.nx, n.ny, n.nr + 1, 0, Math.PI * 2);
      ctx.strokeStyle = n.isFocused ? 'rgba(255,255,255,0.92)' : 'rgba(255,255,255,0.28)';
      ctx.lineWidth = n.isFocused ? 2.2 : 1.2;
      ctx.stroke();

      if (n.isFocused) {
        ctx.font = '500 14px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(255,255,255,0.95)';
        ctx.fillText(n.tr.title, n.nx, n.ny + n.nr + 22);
        ctx.font = '400 12px Inter, sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,0.56)';
        ctx.fillText(n.tr.artist, n.nx, n.ny + n.nr + 39);
      }
    }

    // Center Active Hub — crisp double contour, zero blurry glow
    const hubR = 58;
    const centerTrack = tracks[0];
    const centerImg = coverMap[centerTrack.coverFile];
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, hubR, 0, Math.PI * 2);
    ctx.clip();
    if (centerImg && centerImg.complete && centerImg.naturalWidth > 0) {
      ctx.drawImage(centerImg, cx - hubR, cy - hubR, hubR * 2, hubR * 2);
    }
    ctx.restore();

    // Inner + outer crisp monochrome contour
    ctx.beginPath();
    ctx.arc(cx, cy, hubR + 2, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, hubR + 9, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.24)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.font = '600 17px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(centerTrack.title, cx, cy + hubR + 30);
    ctx.font = '400 13px Inter, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.62)';
    ctx.fillText(centerTrack.artist, cx, cy + hubR + 50);
  }

  window.PromoVisuals = { renderAtmosphereAt, renderVinylAt, renderSilkAt };
})();
