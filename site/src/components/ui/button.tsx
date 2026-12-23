import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

// shadcn/ui Button primitive fused with HeroUI spring-press tactility
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2.5 whitespace-nowrap rounded-full text-sm font-medium transition-[background-color,color,border-color,transform,box-shadow] duration-200 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground disabled:pointer-events-none disabled:opacity-50 active:scale-[0.96] cursor-pointer select-none',
  {
    variants: {
      variant: {
        solid:
          'bg-primary text-primary-foreground border border-primary hover:opacity-92 shadow-[0_1px_0_rgba(255,255,255,0.14)_inset]',
        ember:
          'bg-accent text-accent-foreground border border-accent hover:brightness-108 shadow-[0_8px_30px_rgba(217,107,67,0.28)]',
        bordered:
          'bg-transparent text-foreground border border-border-strong hover:bg-surface/80 hover:border-foreground/50 backdrop-blur-md',
        flat:
          'bg-surface text-foreground border border-transparent hover:bg-surface-2',
        ghost:
          'bg-transparent text-muted-foreground hover:text-foreground hover:bg-surface/70'
      },
      size: {
        sm: 'h-9 px-4 text-[13px]',
        md: 'h-11 px-6 text-[14px]',
        lg: 'h-12 px-7 text-[15px]',
        icon: 'h-9 w-9 p-0'
      }
    },
    defaultVariants: {
      variant: 'solid',
      size: 'md'
    }
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';
