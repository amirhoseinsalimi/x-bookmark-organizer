import { useRef, type ReactNode } from 'react';
import * as AlertDialogPrimitive from '@radix-ui/react-alert-dialog';
import { Button } from '../ui/Button.tsx';

export interface ConfirmAlertDialogProps {
  opened: boolean;
  title: string;
  description: string;
  details?: string[];
  children?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * WCAG 2.2 AA / WAI-ARIA APG alertdialog (NFR-A11Y-005):
 * - role="alertdialog", aria-modal="true", aria-labelledby, aria-describedby
 * - Initial focus strictly on safe Cancel button
 * - Escape dismisses safely
 */
export function ConfirmAlertDialog({
  opened,
  title,
  description,
  details,
  children,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive = true,
  onConfirm,
  onCancel,
}: ConfirmAlertDialogProps) {
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  return (
    <AlertDialogPrimitive.Root
      open={opened}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onCancel();
      }}
    >
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Overlay className="fixed inset-0 z-[60] bg-[var(--x-overlay)] backdrop-blur-[2px]" />
        <AlertDialogPrimitive.Content
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            cancelRef.current?.focus();
          }}
          className="fixed left-1/2 top-1/2 z-[60] w-[calc(100vw-2rem)] max-w-[460px] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-[var(--x-border-strong)] bg-[var(--x-bg)] p-6 text-[var(--x-text)] shadow-2xl focus:outline-none"
        >
          <AlertDialogPrimitive.Title className="m-0 text-lg font-extrabold tracking-tight text-[var(--x-text)]">
            {title}
          </AlertDialogPrimitive.Title>
          <AlertDialogPrimitive.Description className="mt-2 text-sm leading-relaxed text-[var(--x-secondary)]">
            {description}
          </AlertDialogPrimitive.Description>

          {details && details.length > 0 && (
            <ul className="mt-3 max-h-44 space-y-1.5 overflow-y-auto rounded-xl border border-[var(--x-border)] bg-[var(--x-surface)] p-3 text-xs text-[var(--x-secondary)]">
              {details.map((line, index) => (
                <li key={index} className="leading-snug">
                  {line}
                </li>
              ))}
            </ul>
          )}

          {children && <div className="mt-3">{children}</div>}

          <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
            <AlertDialogPrimitive.Cancel asChild>
              <Button ref={cancelRef} variant="secondary" onClick={onCancel}>
                {cancelLabel}
              </Button>
            </AlertDialogPrimitive.Cancel>
            <AlertDialogPrimitive.Action asChild>
              <Button
                variant={destructive ? 'danger' : 'primary'}
                onClick={onConfirm}
              >
                {confirmLabel}
              </Button>
            </AlertDialogPrimitive.Action>
          </div>
        </AlertDialogPrimitive.Content>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  );
}
