import React, { useEffect, useRef } from 'react';

// Signature Living Physics Corner Spider-Web Canvas (mirrors docs/logo.png geometry)
// Weaves stroke-by-stroke on load, bends & glows along displaced threads under pointer, plucks on click.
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
    const SPOKES = 7;
    const RINGS = 6;

    interface Vertex {
      bx: number;
      by: number;
      x: number;
      y: number;
      vx: number;
      vy: number;
      energy: number;
      angle: number;
    }

    let width = 0;
    let height = 0;
    let originX = 0;
    let originY = 0;
    let mesh: Vertex[][] = [];
    const ripples: Array<{ x: number; y: number; r: number; maxR: number; alpha: number }> = [];
    let weaveProgress = reduced ? 1 : 0;
    const pointer = { x: -9999, y: -9999, vx: 0, vy: 0, active: false };
    let visible = true;
    let rafId: number | null = null;
    let lastTs = performance.now();

    const buildMesh = () => {
      const rect = host.getBoundingClientRect();
      width = rect.width || window.innerWidth;
      height = rect.height || 760;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      originX = width - (width < 720 ? 10 : 22);
      originY = width < 720 ? 54 : 18;
      const maxRadius = width < 720 ? Math.min(width * 0.9, 340) : Math.min(width * 0.62, 740);

      const startAngle = Math.PI * 1.02;
      const endAngle = Math.PI * 0.48;
      mesh = [];

      for (let r = 0; r < RINGS; r++) {
        const frac = (r + 1) / RINGS;
        const radius = maxRadius * Math.pow(frac, 1.08);
        const row: Vertex[] = [];
        for (let s = 0; s < SPOKES; s++) {
          const t = s / (SPOKES - 1);
          const angle = startAngle + (endAngle - startAngle) * t;
          const bx = originX + Math.cos(angle) * radius;
          const by = originY + Math.sin(angle) * radius;
          row.push({ bx, by, x: bx, y: by, vx: 0, vy: 0, energy: 0, angle });
        }
        mesh.push(row);
      }
    };

    const pluck = (px: number, py: number, strength = 210, rad = 260) => {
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
      ripples.push({ x: px, y: py, r: 12, maxR: rad * 1.2, alpha: 0.42 });
    };

    const onMove = (e: PointerEvent) => {
      const rect = host.getBoundingClientRect();
      const nx = e.clientX - rect.left;
      const ny = e.clientY - rect.top;
      if (pointer.active) {
        pointer.vx = Math.max(-44, Math.min(44, nx - pointer.x));
        pointer.vy = Math.max(-44, Math.min(44, ny - pointer.y));
        const spd = Math.hypot(pointer.vx, pointer.vy);
        if (spd > 0.6) {
          const influence = 215;
          for (let r = 0; r < RINGS; r++) {
            for (let s = 0; s < SPOKES; s++) {
              const v = mesh[r][s];
              const d = Math.hypot(v.x - nx, v.y - ny);
              if (d < influence) {
                const f = Math.pow(1 - d / influence, 1.65);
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

    const render = (now: number) => {
      if (!visible) {
        rafId = null;
        return;
      }
      const dt = Math.min(0.032, Math.max(0.004, (now - lastTs) / 1000));
      lastTs = now;

      if (weaveProgress < 1) weaveProgress = Math.min(1, weaveProgress + dt * 0.8);
      const easeOut = (t: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
      const spokeT = easeOut(weaveProgress * 1.45);
      const breath = reduced ? 0 : Math.sin(now * 0.0011) * 2.2;

      for (let r = 0; r < RINGS; r++) {
        for (let s = 0; s < SPOKES; s++) {
          const v = mesh[r][s];
          const tx = v.bx + Math.cos(v.angle) * breath * ((r + 1) / RINGS);
          const ty = v.by + Math.sin(v.angle) * breath * ((r + 1) / RINGS);
          v.vx += ((tx - v.x) * 68 - v.vx * 5.4) * dt;
          v.vy += ((ty - v.y) * 68 - v.vy * 5.4) * dt;
          v.x += v.vx * dt;
          v.y += v.vy * dt;
          v.energy = Math.max(0, v.energy - dt * 1.3);
        }
      }

      const dark = isDarkRef.current;
      const baseRgb = dark ? [245, 242, 235] : [20, 18, 16];
      const accentRgb = dark ? [229, 122, 79] : [196, 85, 45];
      const mixColor = (e: number, alpha: number) => {
        const k = Math.min(1, e * 1.15);
        const r = Math.round(baseRgb[0] + (accentRgb[0] - baseRgb[0]) * k);
        const g = Math.round(baseRgb[1] + (accentRgb[1] - baseRgb[1]) * k);
        const b = Math.round(baseRgb[2] + (accentRgb[2] - baseRgb[2]) * k);
        return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
      };
      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Spokes
      for (let s = 0; s < SPOKES; s++) {
        const isEdge = s === 0 || s === SPOKES - 1;
        const outer = mesh[RINGS - 1][s];
        const energy = mesh.reduce((acc, row) => Math.max(acc, row[s].energy), 0);

        ctx.beginPath();
        ctx.moveTo(originX, originY);
        if (spokeT >= 0.999) {
          for (let r = 0; r < RINGS; r++) ctx.lineTo(mesh[r][s].x, mesh[r][s].y);
        } else {
          ctx.lineTo(originX + (outer.x - originX) * spokeT, originY + (outer.y - originY) * spokeT);
        }
        const baseA = isEdge ? (dark ? 0.36 : 0.42) : (dark ? 0.16 : 0.21);
        ctx.strokeStyle = mixColor(energy, baseA + energy * 0.52);
        ctx.lineWidth = (isEdge ? 2.2 : 1.25) + energy * 1.25;
        ctx.stroke();
      }

      // Catenary Silk Arcs
      for (let r = 0; r < RINGS; r++) {
        const ringT = easeOut((weaveProgress - (0.2 + (r / RINGS) * 0.46)) / 0.36);
        if (ringT <= 0.005) continue;

        for (let s = 0; s < SPOKES - 1; s++) {
          const segP = Math.max(0, Math.min(1, ringT * (SPOKES - 1) - s));
          if (segP <= 0.005) continue;

          const a = mesh[r][s];
          const b = mesh[r][s + 1];
          const mx = (a.x + b.x) * 0.5;
          const my = (a.y + b.y) * 0.5;
          const cx = mx + (originX - mx) * 0.14;
          const cy = my + (originY - my) * 0.14;
          const energy = Math.max(a.energy, b.energy);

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
          const alpha = (dark ? 0.18 : 0.23) * (1 - r * 0.06) + energy * 0.54;
          ctx.strokeStyle = mixColor(energy, alpha);
          ctx.lineWidth = (r === RINGS - 1 ? 1.05 : 1.35) + energy * 1.15;
          ctx.stroke();
        }
      }

      // Dew Intersection Dots
      if (weaveProgress > 0.6) {
        const fade = Math.min(1, (weaveProgress - 0.6) / 0.4);
        for (let r = 0; r < RINGS - 1; r++) {
          for (let s = 1; s < SPOKES - 1; s++) {
            const v = mesh[r][s];
            ctx.beginPath();
            ctx.arc(v.x, v.y, 1.7 + v.energy * 2.4, 0, Math.PI * 2);
            ctx.fillStyle = mixColor(v.energy, (0.18 + v.energy * 0.72) * fade);
            ctx.fill();
          }
        }
      }

      // Pluck Ripples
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
        ctx.strokeStyle = mixColor(0.85, rp.alpha);
        ctx.lineWidth = 1.1;
        ctx.stroke();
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
