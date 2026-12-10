import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from './cn.ts';

export type ButtonVariant = 'cta' | 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-soft';
export type ButtonSize = 'xs' | 'sm' | 'md';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  cta: 'bg-[var(--x-cta-bg)] text-[var(--x-cta-text)] hover:bg-[var(--x-cta-hover)] border border-transparent font-bold',
  primary:
    'bg-[var(--x-accent)] text-white hover:bg-[var(--x-accent-hover)] border border-transparent font-bold',
  secondary:
    'bg-[var(--x-surface)] text-[var(--x-text)] hover:bg-[var(--x-surface-hover)] border border-[var(--x-border-strong)] font-semibold',
  ghost:
    'bg-transparent text-[var(--x-secondary)] hover:bg-[var(--x-surface-hover)] hover:text-[var(--x-text)] border border-transparent font-semibold',
  danger:
    'bg-[var(--x-danger)] text-white hover:opacity-90 border border-transparent font-bold',
  'danger-soft':
    'bg-[var(--x-danger-soft)] text-[var(--x-danger)] hover:bg-[var(--x-danger)] hover:text-white border border-[var(--x-danger)]/35 font-semibold',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'min-h-7 px-3 text-xs gap-1.5',
  sm: 'min-h-8 px-3.5 text-[13px] gap-1.5',
  md: 'min-h-9 px-4 text-sm gap-2',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'secondary', size = 'sm', type = 'button', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        'inline-flex items-center justify-center rounded-full whitespace-nowrap transition-colors duration-150 cursor-pointer disabled:opacity-45 disabled:pointer-events-none select-none',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      )}
      {...props}
    />
  );
});
