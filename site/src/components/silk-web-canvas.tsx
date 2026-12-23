import React, { useEffect, useRef } from 'react';

// Sculptural Corner Spider-Web Canvas (faithful to docs/logo.png curves & proportions)
// Anchored flush into the top-right corner, smooth curved spokes, deep catenary scallops,
// tapered silk weights, soft dual-pass sheen, and elastic spring physics on hover/click.
export function SilkWebCanvas({
  isDark,
  containerRef
}: {
  isDark: boolean;
  containerRef: React.RefObject<HTMLElement | null>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const isDarkRef = useRef(isDark);
  isDarkRef.current = isDark;

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = containerRef.current;
    if (!canvas || !host) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Faithful to logo.png: 5 clean spokes (top edge, 3 inner diagonals, right edge) & 5 graceful rings
    const SPOKES = 6;
    const RINGS = 5;

    interface Vertex {
      bx: number;
      by: number;
      x: number;
      y: number;
      vx: number;
      vy: number;
      energy: number;
      angle: number;
      ringFrac: number;
    }

    let width = 0;
    let height = 0;
    let originX = 0;
    let originY = 0;
    let maxRadius = 0;
    let mesh: Vertex[][] = [];
    const waves: Array<{ t: number; speed: number; strength: number; spokeHint: number }> = [];
    let weaveProgress = reduced ? 1 : 0;
    const pointer = { x: -9999, y: -9999, vx: 0, vy: 0, active: false };
    let visible = true;
    let rafId: number | null = null;
    let lastTs = performance.now();

    const buildMesh = () => {
      const rect = host.getBoundingClientRect();
      width = rect.width || window.innerWidth;
      height = rect.height || 660;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Flush into the exact top-right architectural corner
      originX = width + 4;
      originY = -4;
      maxRadius =
        width < 640
          ? Math.min(width * 0.88, 330)
          : Math.min(width * 0.48, height * 0.94, 620);

      // Slightly asymmetric organic spoke distribution (wider inner bays like hand-drawn web)
      const spokeFracs = [0.02, 0.21, 0.41, 0.61, 0.81, 0.985];
      const startAngle = Math.PI * 0.985;
      const endAngle = Math.PI * 0.515;
      // Exponential ring spacing: tighter near the corner hub, airy and sweeping toward the edge
      const ringFracs = [0.22, 0.39, 0.58, 0.79, 1.0];

      mesh = [];
      for (let r = 0; r < RINGS; r++) {
        const ringFrac = ringFracs[r];
        const baseRad = maxRadius * ringFrac;
        const row: Vertex[] = [];
        for (let s = 0; s < SPOKES; s++) {
          const angle = startAngle + (endAngle - startAngle) * spokeFracs[s];
          // Subtle organic radial variation so the outer contour feels alive, not compass-drawn
          const organic = 1 + Math.sin(s * 2.1 + r * 0.9) * 0.025;
          const radius = baseRad * organic;
          const bx = originX + Math.cos(angle) * radius;
          const by = originY + Math.sin(angle) * radius;
          row.push({ bx, by, x: bx, y: by, vx: 0, vy: 0, energy: 0, angle, ringFrac });
        }
        mesh.push(row);
      }
    };

    const pluck = (px: number, py: number, strength = 220, rad = 280) => {
      let closestSpoke = 2;
      let bestDist = Infinity;
      for (let r = 0; r < RINGS; r++) {
        for (let s = 0; s < SPOKES; s++) {
          const v = mesh[r][s];
          const dx = v.x - px;
          const dy = v.y - py;
          const dist = Math.hypot(dx, dy);
          if (dist < bestDist) {
            bestDist = dist;
            closestSpoke = s;
          }
          if (dist > 1 && dist < rad) {
            const f = Math.pow(1 - dist / rad, 1.45);
            v.vx += (dx / dist) * strength * f;
            v.vy += (dy / dist) * strength * f;
            v.energy = Math.min(1, v.energy + f * 1.0);
          }
        }
      }
      waves.push({ t: 0, speed: 1.55, strength: 0.95, spokeHint: closestSpoke });
    };

    const onMove = (e: PointerEvent) => {
      const rect = host.getBoundingClientRect();
      const nx = e.clientX - rect.left;
      const ny = e.clientY - rect.top;
      if (pointer.active) {
        pointer.vx = Math.max(-36, Math.min(36, nx - pointer.x));
        pointer.vy = Math.max(-36, Math.min(36, ny - pointer.y));
        const spd = Math.hypot(pointer.vx, pointer.vy);
        const influence = 230;
        for (let r = 0; r < RINGS; r++) {
          for (let s = 0; s < SPOKES; s++) {
            const v = mesh[r][s];
            const dx = nx - v.x;
            const dy = ny - v.y;
            const d = Math.hypot(dx, dy);
            if (d < influence) {
              const f = Math.pow(1 - d / influence, 1.75);
              // Elastic silk clings slightly toward pointer + carries cursor velocity
              v.vx += (pointer.vx * 2.2 + dx * 0.22) * f;
              v.vy += (pointer.vy * 2.2 + dy * 0.22) * f;
              v.energy = Math.min(1, v.energy + f * Math.min(1, 0.25 + spd / 16));
            }
          }
        }
      }
      pointer.x = nx;
      pointer.y = ny;
      pointer.active = true;
    };

    const onDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement | null)?.closest('a, button')) return;
      const rect = host.getBoundingClientRect();
      pluck(e.clientX - rect.left, e.clientY - rect.top);
    };

    const onLeave = () => {
      pointer.active = false;
    };

    host.addEventListener('pointermove', onMove, { passive: true });
    host.addEventListener('pointerdown', onDown);
    host.addEventListener('pointerleave', onLeave);

    const io = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? true;
        if (visible && rafId === null) {
          lastTs = performance.now();
          rafId = requestAnimationFrame(render);
        }
      },
      { threshold: 0.02 }
    );
    io.observe(host);

    const drawSmoothSpoke = (pts: Array<{ x: number; y: number }>, progress: number) => {
      if (pts.length < 2 || progress <= 0.005) return;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      if (progress < 0.999) {
        const last = pts[pts.length - 1];
        ctx.lineTo(
          pts[0].x + (last.x - pts[0].x) * progress,
          pts[0].y + (last.y - pts[0].y) * progress
        );
        return;
      }
      // Smooth Catmull-style quadratic spline through displaced vertices (never sharp kinks!)
      for (let i = 1; i < pts.length - 1; i++) {
        const midX = (pts[i].x + pts[i + 1].x) * 0.5;
        const midY = (pts[i].y + pts[i + 1].y) * 0.5;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
      }
      const tail = pts[pts.length - 1];
      ctx.lineTo(tail.x, tail.y);
    };

    const render = (now: number) => {
      if (!visible) {
        rafId = null;
        return;
      }
      const dt = Math.min(0.032, Math.max(0.004, (now - lastTs) / 1000));
      lastTs = now;

      if (weaveProgress < 1) weaveProgress = Math.min(1, weaveProgress + dt * 0.72);
      const easeOut = (t: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
      const spokeT = easeOut(weaveProgress * 1.4);

      // Update silk waves radiating across rings on click
      for (let i = waves.length - 1; i >= 0; i--) {
        waves[i].t += dt * waves[i].speed;
        waves[i].strength = Math.max(0, waves[i].strength - dt * 0.85);
        if (waves[i].t > 1.35 || waves[i].strength <= 0.01) waves.splice(i, 1);
      }

      // Gentle wind sway + spring physics
      for (let r = 0; r < RINGS; r++) {
        for (let s = 0; s < SPOKES; s++) {
          const v = mesh[r][s];
          const windX = reduced ? 0 : Math.sin(now * 0.00075 + r * 0.7 + s * 0.5) * 2.8 * v.ringFrac;
          const windY = reduced ? 0 : Math.cos(now * 0.00062 + r * 0.5 + s * 0.8) * 2.2 * v.ringFrac;
          const tx = v.bx + windX;
          const ty = v.by + windY;

          // Spring stiffness slightly looser on outer rings for authentic silk elasticity
          const k = 74 - v.ringFrac * 24;
          const damp = 5.2;
          v.vx += ((tx - v.x) * k - v.vx * damp) * dt;
          v.vy += ((ty - v.y) * k - v.vy * damp) * dt;
          v.x += v.vx * dt;
          v.y += v.vy * dt;
          v.energy = Math.max(0, v.energy - dt * 1.15);

          // Inject subtle pulse from active click wave
          for (const w of waves) {
            const band = Math.exp(-Math.pow((v.ringFrac - w.t) * 6.5, 2));
            if (band > 0.08) {
              v.energy = Math.min(1, v.energy + band * w.strength * dt * 4.2);
            }
          }
        }
      }

      const dark = isDarkRef.current;
      const baseRgb = dark ? [245, 240, 232] : [22, 19, 17];
      const emberRgb = dark ? [232, 126, 82] : [196, 85, 45];
      const mixColor = (e: number, alpha: number) => {
        const m = Math.min(1, e * 1.2);
        const r = Math.round(baseRgb[0] + (emberRgb[0] - baseRgb[0]) * m);
        const g = Math.round(baseRgb[1] + (emberRgb[1] - baseRgb[1]) * m);
        const b = Math.round(baseRgb[2] + (emberRgb[2] - baseRgb[2]) * m);
        return `rgba(${r}, ${g}, ${b}, ${Math.min(1, alpha).toFixed(3)})`;
      };

      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // 1. Sculptural Curved Spokes (with radial gradient fade toward tips)
      for (let s = 0; s < SPOKES; s++) {
        const isFrame = s === 0 || s === SPOKES - 1;
        const pts: Array<{ x: number; y: number }> = [{ x: originX, y: originY }];
        let maxE = 0;
        for (let r = 0; r < RINGS; r++) {
          const v = mesh[r][s];
          pts.push({ x: v.x, y: v.y });
          if (v.energy > maxE) maxE = v.energy;
        }
        // Extend delicate silk tail slightly past the outermost ring like a real anchored web
        const last = mesh[RINGS - 1][s];
        const tailLen = isFrame ? 36 : 24;
        const tailX = last.x + Math.cos(last.angle) * tailLen;
        const tailY = last.y + Math.sin(last.angle) * tailLen;
        pts.push({ x: tailX, y: tailY });

        const grad = ctx.createLinearGradient(originX, originY, tailX, tailY);
        const hubAlpha = isFrame ? (dark ? 0.36 : 0.42) : (dark ? 0.28 : 0.32);
        const midAlpha = isFrame ? (dark ? 0.24 : 0.28) : (dark ? 0.16 : 0.20);
        grad.addColorStop(0, mixColor(maxE * 0.6, hubAlpha + maxE * 0.42));
        grad.addColorStop(0.74, mixColor(maxE, midAlpha + maxE * 0.46));
        grad.addColorStop(1, mixColor(maxE, 0));

        // Soft luminous ember halo when plucked/hovered
        if (maxE > 0.08) {
          drawSmoothSpoke(pts, spokeT);
          ctx.strokeStyle = mixColor(1, maxE * (dark ? 0.22 : 0.14));
          ctx.lineWidth = (isFrame ? 6.5 : 5) + maxE * 2;
          ctx.stroke();
        }

        drawSmoothSpoke(pts, spokeT);
        ctx.strokeStyle = grad;
        ctx.lineWidth = (isFrame ? 1.85 : 1.25) + maxE * 0.9;
        ctx.stroke();
      }

      // 2. Deep Scalloped Catenary Silk Arcs (signature docs/logo.png silhouette)
      for (let r = 0; r < RINGS; r++) {
        const ringT = easeOut((weaveProgress - (0.16 + (r / RINGS) * 0.48)) / 0.36);
        if (ringT <= 0.005) continue;

        const isOuter = r === RINGS - 1;
        // Deeper graceful scallop inward toward corner hub (0.28 gives unmistakable organic silk sag)
        const sag = 0.27 + (r / RINGS) * 0.05;
        // Taper weight gracefully from confident inner arcs to delicate outer gossamer
        const baseWidth = isOuter ? 1.05 : 1.55 - r * 0.11;
        const baseAlpha = (dark ? 0.25 : 0.29) * (1 - r * 0.12);

        for (let s = 0; s < SPOKES - 1; s++) {
          const segP = Math.max(0, Math.min(1, ringT * (SPOKES - 1) - s));
          if (segP <= 0.005) continue;

          const a = mesh[r][s];
          const b = mesh[r][s + 1];
          const mx = (a.x + b.x) * 0.5;
          const my = (a.y + b.y) * 0.5;
          const cx = mx + (originX - mx) * sag;
          const cy = my + (originY - my) * sag;
          const energy = Math.max(a.energy, b.energy);

          const traceArc = () => {
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            if (segP >= 0.995) {
              ctx.quadraticCurveTo(cx, cy, b.x, b.y);
            } else {
              const t = segP;
              const qx = (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * cx + t * t * b.x;
              const qy = (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * cy + t * t * b.y;
              ctx.quadraticCurveTo(a.x + (cx - a.x) * t, a.y + (cy - a.y) * t, qx, qy);
            }
          };

          // Dual-pass silk glow on energized segments
          if (energy > 0.08) {
            traceArc();
            ctx.strokeStyle = mixColor(1, energy * (dark ? 0.24 : 0.14));
            ctx.lineWidth = baseWidth + 4.5;
            ctx.stroke();
          }

          traceArc();
          ctx.strokeStyle = mixColor(energy, baseAlpha + energy * 0.56);
          ctx.lineWidth = baseWidth + energy * 0.95;
          ctx.stroke();
        }
      }

      // 3. Whisper-fine Specular Dew Glints (ONLY appear softly where strands catch energy)
      if (weaveProgress > 0.72) {
        const fade = Math.min(1, (weaveProgress - 0.72) / 0.28);
        for (let r = 0; r < RINGS - 1; r++) {
          for (let s = 1; s < SPOKES - 1; s++) {
            const v = mesh[r][s];
            if (v.energy < 0.06) continue;
            ctx.beginPath();
            ctx.arc(v.x, v.y, 1.3 + v.energy * 2.1, 0, Math.PI * 2);
            ctx.fillStyle = mixColor(1, v.energy * 0.85 * fade);
            ctx.fill();
          }
        }
      }

      rafId = requestAnimationFrame(render);
    };

    buildMesh();
    window.addEventListener('resize', buildMesh, { passive: true });
    rafId = requestAnimationFrame(render);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      io.disconnect();
      window.removeEventListener('resize', buildMesh);
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerdown', onDown);
      host.removeEventListener('pointerleave', onLeave);
    };
  }, [containerRef]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 h-full w-full"
    />
  );
}
