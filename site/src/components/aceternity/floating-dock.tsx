import React, { useRef, useState } from 'react';
import {
  AnimatePresence,
  MotionValue,
  motion,
  useMotionValue,
  useSpring,
  useTransform
} from 'framer-motion';
import { cn } from '@/lib/utils';

export interface DockItem {
  id: string;
  label: string;
  icon: React.ReactNode;
}

// Aceternity UI FloatingDock — authentic macOS spring magnification dock for switching WEB screens
export function FloatingDock({
  items,
  activeId,
  onSelect,
  className
}: {
  items: DockItem[];
  activeId: string;
  onSelect: (id: string) => void;
  className?: string;
}) {
  const mouseX = useMotionValue(Infinity);

  return (
    <>
      {/* Desktop Magnifying Physics Dock */}
      <motion.div
        onMouseMove={(e) => mouseX.set(e.pageX)}
        onMouseLeave={() => mouseX.set(Infinity)}
        className={cn(
          'hidden md:inline-flex h-16 items-end gap-3 rounded-full border border-border bg-surface/90 px-4 pb-2.5 backdrop-blur-xl',
          className
        )}
        role="tablist"
        aria-label="Переключение экранов WEB"
      >
        {items.map((item) => (
          <DockIcon
            key={item.id}
            mouseX={mouseX}
            item={item}
            isActive={item.id === activeId}
            onClick={() => onSelect(item.id)}
          />
        ))}
      </motion.div>

      {/* Mobile Compact Icon Spring Dock — all 5 screens visible without clipping */}
      <div
        className="inline-flex md:hidden items-center justify-center gap-1.5 rounded-full border border-border bg-surface/95 p-1.5 backdrop-blur-xl"
        role="tablist"
        aria-label="Переключение экранов WEB"
      >
        {items.map((item) => {
          const active = item.id === activeId;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              aria-label={item.label}
              onClick={() => onSelect(item.id)}
              className={cn(
                'relative flex h-10 w-10 items-center justify-center rounded-full transition-colors shrink-0 cursor-pointer',
                active ? 'text-primary-foreground' : 'text-muted-foreground'
              )}
            >
              {active && (
                <motion.span
                  layoutId="mobileDockActivePill"
                  transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                  className="absolute inset-0 rounded-full bg-primary"
                />
              )}
              <span className="relative z-10 flex items-center justify-center">
                {item.icon}
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

function DockIcon({
  mouseX,
  item,
  isActive,
  onClick
}: {
  mouseX: MotionValue<number>;
  item: DockItem;
  isActive: boolean;
  onClick: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [hovered, setHovered] = useState(false);

  const distance = useTransform(mouseX, (val) => {
    const bounds = ref.current?.getBoundingClientRect() ?? { x: 0, width: 0 };
    return val - bounds.x - bounds.width / 2;
  });

  const widthTransform = useTransform(distance, [-140, 0, 140], [42, 66, 42]);
  const heightTransform = useTransform(distance, [-140, 0, 140], [42, 66, 42]);
  const iconTransform = useTransform(distance, [-140, 0, 140], [18, 28, 18]);

  const width = useSpring(widthTransform, { mass: 0.12, stiffness: 190, damping: 14 });
  const height = useSpring(heightTransform, { mass: 0.12, stiffness: 190, damping: 14 });
  const iconSize = useSpring(iconTransform, { mass: 0.12, stiffness: 190, damping: 14 });

  return (
    <motion.button
      ref={ref}
      type="button"
      role="tab"
      aria-selected={isActive}
      aria-label={item.label}
      style={{ width, height }}
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={cn(
        'relative flex items-center justify-center rounded-full border transition-colors cursor-pointer',
        isActive
          ? 'bg-primary text-primary-foreground border-primary'
          : 'bg-background text-muted-foreground border-border hover:text-foreground hover:border-border-strong'
      )}
    >
      <AnimatePresence>
        {hovered && (
          <motion.span
            initial={{ opacity: 0, y: 8, x: '-50%' }}
            animate={{ opacity: 1, y: 0, x: '-50%' }}
            exit={{ opacity: 0, y: 4, x: '-50%' }}
            transition={{ duration: 0.16 }}
            className="pointer-events-none absolute -top-9 left-1/2 whitespace-nowrap rounded-full border border-border bg-background px-3 py-1 text-[12px] font-medium text-foreground"
          >
            {item.label}
          </motion.span>
        )}
      </AnimatePresence>
      <motion.span
        style={{ width: iconSize, height: iconSize }}
        className="flex items-center justify-center [&>svg]:w-full [&>svg]:h-full"
      >
        {item.icon}
      </motion.span>
      {isActive && (
        <span className="absolute -bottom-1.5 h-1 w-1 rounded-full bg-foreground" />
      )}
    </motion.button>
  );
}
