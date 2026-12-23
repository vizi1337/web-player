import React, { useRef } from 'react';
import { motion, useScroll, useTransform, useSpring } from 'framer-motion';

// Aceternity UI ContainerScroll — smooth scroll-linked 3D perspective lift
export function ContainerScroll({
  header,
  children
}: {
  header?: React.ReactNode;
  children: React.ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start end', 'center center']
  });

  const smooth = useSpring(scrollYProgress, {
    stiffness: 120,
    damping: 26,
    mass: 0.4
  });

  const rotateX = useTransform(smooth, [0, 1], [14, 0]);
  const scale = useTransform(smooth, [0, 1], [0.92, 1]);
  const translateY = useTransform(smooth, [0, 1], [44, 0]);

  return (
    <div ref={containerRef} className="relative w-full">
      {header && <div className="mb-6 md:mb-8">{header}</div>}
      <div style={{ perspective: '1300px' }}>
        <motion.div
          style={{
            rotateX,
            scale,
            y: translateY,
            transformOrigin: 'center top'
          }}
          className="will-change-transform"
        >
          {children}
        </motion.div>
      </div>
    </div>
  );
}
