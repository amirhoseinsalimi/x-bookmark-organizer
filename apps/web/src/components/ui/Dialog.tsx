import type { ReactNode } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from './cn.ts';

export interface ModalDialogProps {
  opened: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: 'md' | 'lg';
  children: ReactNode;
}

export function ModalDialog({
  opened,
  onClose,
  title,
  description,
  size = 'lg',
  children,
}: ModalDialogProps) {
  return (
    <DialogPrimitive.Root
      open={opened}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[var(--x-overlay)] backdrop-blur-[2px]" />
        <DialogPrimitive.Content
          aria-describedby={description ? undefined : undefined}
          className={cn(
            'fixed left-1/2 top-1/2 z-50 w-[calc(100vw-1rem)] max-h-[92dvh] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-[var(--x-border-strong)] bg-[var(--x-bg)] text-[var(--x-text)] shadow-2xl focus:outline-none sm:w-[calc(100vw-2rem)] sm:max-h-[88vh]',
            size === 'md' ? 'max-w-[520px]' : 'max-w-[660px]',
          )}
        >
          <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[var(--x-border)] bg-[var(--x-bg-sticky)] px-4 py-3 backdrop-blur-md sm:px-5 sm:py-3.5">
            <DialogPrimitive.Title className="m-0 text-base font-extrabold tracking-tight text-[var(--x-text)]">
              {title}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close asChild>
              <button
                type="button"
                aria-label="Close dialog"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--x-text)] transition-colors hover:bg-[var(--x-surface-hover)] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </DialogPrimitive.Close>
          </div>
          {description ? (
            <DialogPrimitive.Description className="px-5 pt-3 text-xs text-[var(--x-muted)]">
              {description}
            </DialogPrimitive.Description>
          ) : (
            <DialogPrimitive.Description className="xbm-sr-only">
              {title}
            </DialogPrimitive.Description>
          )}
          <div className="p-4 sm:p-5">{children}</div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
