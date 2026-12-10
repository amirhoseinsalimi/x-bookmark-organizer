import * as SwitchPrimitive from '@radix-ui/react-switch';
import { cn } from './cn.ts';

export interface SwitchProps {
  id?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  disabled?: boolean;
  className?: string;
}

export function Switch({
  id,
  checked,
  onCheckedChange,
  ariaLabel,
  ariaLabelledBy,
  disabled,
  className,
}: SwitchProps) {
  return (
    <SwitchPrimitive.Root
      {...(id !== undefined ? { id } : {})}
      checked={checked}
      onCheckedChange={onCheckedChange}
      {...(disabled !== undefined ? { disabled } : {})}
      {...(ariaLabel !== undefined ? { 'aria-label': ariaLabel } : {})}
      {...(ariaLabelledBy !== undefined ? { 'aria-labelledby': ariaLabelledBy } : {})}
      className={cn(
        'relative inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full border border-[var(--x-border-strong)] bg-[var(--x-surface-elevated)] transition-colors duration-150 data-[state=checked]:border-[var(--x-accent)] data-[state=checked]:bg-[var(--x-accent)] disabled:opacity-45 disabled:cursor-not-allowed',
        className,
      )}
    >
      <SwitchPrimitive.Thumb className="pointer-events-none block h-4 w-4 translate-x-0.5 rounded-full bg-white shadow-sm transition-transform duration-150 data-[state=checked]:translate-x-[18px]" />
    </SwitchPrimitive.Root>
  );
}
