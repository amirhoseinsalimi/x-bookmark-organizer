import type { HTMLAttributes, ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from './cn.ts';

export type AlertTone = 'info' | 'warning' | 'danger' | 'neutral';

export interface AlertProps extends HTMLAttributes<HTMLDivElement> {
  tone?: AlertTone;
  title?: string;
  onClose?: () => void;
  children: ReactNode;
}

const TONE_CLASSES: Record<AlertTone, string> = {
  info: 'bg-[var(--x-accent-soft)] border-[var(--x-accent)]/35 text-[var(--x-text)]',
  warning: 'bg-[var(--x-warning-soft)] border-[var(--x-warning)]/35 text-[var(--x-text)]',
  danger: 'bg-[var(--x-danger-soft)] border-[var(--x-danger)]/40 text-[var(--x-text)]',
  neutral: 'bg-[var(--x-surface)] border-[var(--x-border-strong)] text-[var(--x-text)]',
};

const TITLE_CLASSES: Record<AlertTone, string> = {
  info: 'text-[var(--x-accent-text)]',
  warning: 'text-[var(--x-warning)]',
  danger: 'text-[var(--x-danger)]',
  neutral: 'text-[var(--x-text)]',
};

export function Alert({ tone = 'neutral', title, onClose, className, children, ...props }: AlertProps) {
  return (
    <div
      className={cn(
        'relative rounded-2xl border px-3.5 py-3 text-xs leading-relaxed',
        TONE_CLASSES[tone],
        className,
      )}
      {...props}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          {title && <div className={cn('text-xs font-bold', TITLE_CLASSES[tone])}>{title}</div>}
          <div className="text-[var(--x-text)]/90">{children}</div>
        </div>
        {onClose && (
          <button
            type="button"
            aria-label="Dismiss alert"
            onClick={onClose}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--x-muted)] hover:bg-[var(--x-surface-hover)] hover:text-[var(--x-text)] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
