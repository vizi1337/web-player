import React, { useEffect, useRef, useState } from 'react';
import { motion, useScroll, useSpring, useTransform } from 'framer-motion';
import { cn } from '@/lib/utils';

// Aceternity UI TracingBeam — delicate vertical silk thread tracing scroll progress
export function TracingBeam({
  children,
  className
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [svgHeight, setSvgHeight] = useState(800);

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start 75%', 'end 75%']
  });

  useEffect(() => {
    const update = () => {
      if (contentRef.current) {
        setSvgHeight(contentRef.current.offsetHeight);
      }
    };
    update();
    const ro = new ResizeObserver(update);
    if (contentRef.current) ro.observe(contentRef.current);
    window.addEventListener('resize', update);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  const y1 = useSpring(useTransform(scrollYProgress, [0, 0.85], [30, svgHeight]), {
    stiffness: 380,
    damping: 72
  });
  const y2 = useSpring(useTransform(scrollYProgress, [0, 1], [30, Math.max(80, svgHeight - 160)]), {
    stiffness: 380,
    damping: 72
  });

  return (
    <div ref={ref} className={cn('relative mx-auto w-full', className)}>
      {/* Vertical Silk Thread Track (visible on md+) */}
      <div className="pointer-events-none absolute top-2 left-0 hidden lg:block" aria-hidden="true">
        <div className="ml-[9px] flex h-3 w-3 items-center justify-center rounded-full border border-border-strong bg-background">
          <div className="h-1.5 w-1.5 rounded-full bg-foreground" />
        </div>
        <svg
          viewBox={`0 0 20 ${svgHeight}`}
          width="20"
          height={svgHeight}
          className="ml-1 block"
        >
          <path
            d={`M 10 0 V ${svgHeight}`}
            fill="none"
            stroke="var(--border)"
            strokeWidth="1"
          />
          <motion.path
            d={`M 10 0 V ${svgHeight}`}
            fill="none"
            stroke="url(#silk-beam-grad)"
            strokeWidth="1.75"
          />
          <defs>
            <motion.linearGradient
              id="silk-beam-grad"
              gradientUnits="userSpaceOnUse"
              x1="0"
              x2="0"
              y1={y1}
              y2={y2}
            >
              <stop stopColor="var(--foreground)" stopOpacity="0" />
              <stop offset="0.25" stopColor="var(--foreground)" stopOpacity="0.95" />
              <stop offset="0.8" stopColor="var(--foreground)" stopOpacity="0.45" />
              <stop offset="1" stopColor="var(--foreground)" stopOpacity="0" />
            </motion.linearGradient>
          </defs>
        </svg>
      </div>

      <div ref={contentRef} className="lg:pl-14">
        {children}
      </div>
    </div>
  );
}
