import React, { useCallback, useRef, useState } from 'react';
import { GripVertical } from 'lucide-react';
import { cn } from '@/lib/utils';

// Aceternity UI Compare — interactive pixel-to-pixel Dark Aurora <-> Warm Milk theme wipe
export function Compare({
  firstImage,
  secondImage,
  firstLabel = 'Dark',
  secondLabel = 'Milk',
  initialPercent = 52,
  className
}: {
  firstImage: string;
  secondImage: string;
  firstLabel?: string;
  secondLabel?: string;
  initialPercent?: number;
  className?: string;
}) {
  const [percent, setPercent] = useState(initialPercent);
  const [dragging, setDragging] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const updateFromClientX = useCallback((clientX: number) => {
    const el = wrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const next = Math.max(4, Math.min(96, ((clientX - rect.left) / rect.width) * 100));
    setPercent(next);
  }, []);

  return (
    <div
      ref={wrapRef}
      onPointerDown={(e) => {
        setDragging(true);
        e.currentTarget.setPointerCapture(e.pointerId);
        updateFromClientX(e.clientX);
      }}
      onPointerMove={(e) => {
        if (!dragging) return;
        updateFromClientX(e.clientX);
      }}
      onPointerUp={(e) => {
        setDragging(false);
        try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
      }}
      onPointerCancel={() => setDragging(false)}
      className={cn(
        'relative w-full aspect-[1360/840] overflow-hidden rounded-2xl border border-border bg-[#050507] select-none touch-none cursor-ew-resize',
        className
      )}
      role="slider"
      aria-label="Сравнение тёмной и молочной тем WEB"
      aria-valuemin={4}
      aria-valuemax={96}
      aria-valuenow={Math.round(percent)}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') setPercent((p) => Math.max(4, p - 4));
        if (e.key === 'ArrowRight') setPercent((p) => Math.min(96, p + 4));
      }}
    >
      {/* Underlay: Milk Theme */}
      <img
        src={secondImage}
        alt={`WEB — ${secondLabel}`}
        draggable={false}
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      />

      {/* Clipped Overlay: Dark Theme */}
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden"
        style={{ clipPath: `inset(0 ${(100 - percent).toFixed(2)}% 0 0)` }}
      >
        <img
          src={firstImage}
          alt={`WEB — ${firstLabel}`}
          draggable={false}
          className="h-full w-full object-cover"
        />
      </div>

      {/* Labels */}
      <span className="pointer-events-none absolute top-3 left-3 rounded-full bg-black/70 px-3 py-1 font-mono text-[11px] text-white/90 backdrop-blur-md">
        {firstLabel}
      </span>
      <span className="pointer-events-none absolute top-3 right-3 rounded-full bg-[#EAE4DA]/90 px-3 py-1 font-mono text-[11px] text-[#14120F] backdrop-blur-md">
        {secondLabel}
      </span>

      {/* Silk Vertical Divider + Handle */}
      <div
        className="pointer-events-none absolute top-0 bottom-0 z-20 w-px bg-white/85"
        style={{ left: `${percent.toFixed(2)}%` }}
      >
        <div
          className={cn(
            'absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full border border-white/30 bg-black/80 text-white backdrop-blur-md transition-transform duration-150',
            dragging && 'scale-110'
          )}
        >
          <GripVertical className="h-4 w-4" />
        </div>
      </div>
    </div>
  );
}
