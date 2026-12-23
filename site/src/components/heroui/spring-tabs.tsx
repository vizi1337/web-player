import React from 'react';
import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';

export interface SpringTabOption {
  id: string;
  label: string;
}

// HeroUI-style spring-animated pill segmented control (Radix-friendly semantics)
export function SpringTabs({
  idPrefix,
  options,
  value,
  onChange,
  className
}: {
  idPrefix: string;
  options: SpringTabOption[];
  value: string;
  onChange: (val: string) => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'inline-flex flex-wrap items-center gap-1 rounded-full border border-border bg-surface p-1',
        className
      )}
      role="tablist"
    >
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.id)}
            className={cn(
              'relative rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors cursor-pointer select-none',
              active ? 'text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {active && (
              <motion.span
                layoutId={`spring-tab-${idPrefix}`}
                transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                className="absolute inset-0 rounded-full bg-primary"
              />
            )}
            <span className="relative z-10">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
