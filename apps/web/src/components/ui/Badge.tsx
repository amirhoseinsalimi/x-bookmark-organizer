import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from './cn.ts';

export type BadgeTone = 'neutral' | 'accent' | 'danger' | 'warning' | 'success';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  children: ReactNode;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-[var(--x-surface-elevated)] text-[var(--x-secondary)] border border-[var(--x-border)]',
  accent: 'bg-[var(--x-accent-soft)] text-[var(--x-accent-text)] border border-[var(--x-accent)]/35',
  danger: 'bg-[var(--x-danger-soft)] text-[var(--x-danger)] border border-[var(--x-danger)]/35',
  warning: 'bg-[var(--x-warning-soft)] text-[var(--x-warning)] border border-[var(--x-warning)]/35',
  success: 'bg-[var(--x-success-soft)] text-[var(--x-success)] border border-[var(--x-success)]/35',
};

export function Badge({ tone = 'neutral', className, children, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold tracking-wide leading-4 whitespace-nowrap',
        TONE_CLASSES[tone],
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}
