import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import { Check } from 'lucide-react';
import { cn } from './cn.ts';

export interface CheckboxProps {
  id?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}

export function Checkbox({
  id,
  checked,
  onCheckedChange,
  ariaLabel,
  disabled,
  className,
}: CheckboxProps) {
  return (
    <CheckboxPrimitive.Root
      {...(id !== undefined ? { id } : {})}
      checked={checked}
      onCheckedChange={(val) => onCheckedChange(val === true)}
      {...(disabled !== undefined ? { disabled } : {})}
      {...(ariaLabel !== undefined ? { 'aria-label': ariaLabel } : {})}
      className={cn(
        'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border-[1.5px] border-[var(--x-muted)] bg-transparent text-white transition-colors duration-150 cursor-pointer hover:border-[var(--x-accent)] data-[state=checked]:border-[var(--x-accent)] data-[state=checked]:bg-[var(--x-accent)] disabled:opacity-45 disabled:cursor-not-allowed',
        className,
      )}
    >
      <CheckboxPrimitive.Indicator className="flex items-center justify-center">
        <Check className="h-3.5 w-3.5 stroke-[3]" aria-hidden="true" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}
