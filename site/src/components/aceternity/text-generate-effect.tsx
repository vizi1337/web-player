import React from 'react';
import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';

// Aceternity UI TextGenerateEffect — crisp word-by-word blur-to-sharp entrance
export function TextGenerateEffect({
  lines,
  className
}: {
  lines: Array<{ text: string; muted?: boolean }>;
  className?: string;
}) {
  let wordIndex = 0;

  return (
    <h1 className={cn('font-semibold tracking-[-0.048em] leading-[0.94]', className)}>
      {lines.map((line, lIdx) => (
        <span
          key={lIdx}
          className={cn('block', line.muted && 'text-muted-foreground')}
        >
          {line.text.split(' ').map((word, wIdx) => {
            const idx = wordIndex++;
            return (
              <motion.span
                key={`${lIdx}-${wIdx}`}
                initial={{ opacity: 0, filter: 'blur(10px)', y: 18 }}
                animate={{ opacity: 1, filter: 'blur(0px)', y: 0 }}
                transition={{
                  duration: 0.62,
                  delay: 0.08 + idx * 0.065,
                  ease: [0.22, 1, 0.36, 1]
                }}
                className="inline-block mr-[0.22em] last:mr-0"
              >
                {word}
              </motion.span>
            );
          })}
        </span>
      ))}
    </h1>
  );
}
