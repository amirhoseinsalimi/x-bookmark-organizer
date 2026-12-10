import { useMemo, useState } from 'react';
import { Calendar as CalendarIcon, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, X } from 'lucide-react';
import { DayPicker } from 'react-day-picker';
import { cn } from './cn.ts';
import { Popover, PopoverContent, PopoverTrigger } from './Popover.tsx';

export interface DatePickerProps {
  /** YYYY-MM-DD local calendar string or null */
  value: string | null;
  onChange: (nextValue: string | null) => void;
  placeholder: string;
  ariaLabel: string;
  hasError?: boolean;
  className?: string;
}

function parseIsoDay(iso: string | null): Date | undefined {
  if (!iso) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const dt = new Date(year, month, day, 12, 0, 0, 0);
  return Number.isNaN(dt.getTime()) ? undefined : dt;
}

function toIsoDay(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDisplayDate(date: Date): string {
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function DatePicker({
  value,
  onChange,
  placeholder,
  ariaLabel,
  hasError = false,
  className,
}: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const selectedDate = useMemo(() => parseIsoDay(value), [value]);

  const handleSelect = (day: Date | undefined) => {
    onChange(day ? toIsoDay(day) : null);
    setOpen(false);
  };

  return (
    <div className={cn('inline-flex items-center gap-0.5', className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={ariaLabel}
            data-invalid={hasError ? 'true' : undefined}
            className={cn(
              'inline-flex h-7 items-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
              selectedDate
                ? 'border-[var(--x-accent)]/50 bg-[var(--x-accent-soft)] text-[var(--x-accent-text)] font-semibold'
                : 'border-transparent bg-transparent text-[var(--x-muted)] hover:bg-[var(--x-surface)] hover:text-[var(--x-text)]',
              hasError && 'border-[var(--x-danger)] text-[var(--x-danger)]',
            )}
          >
            <CalendarIcon className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
            <span>{selectedDate ? formatDisplayDate(selectedDate) : placeholder}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[276px] p-3">
          <div className="xbm-calendar">
            <DayPicker
              mode="single"
              captionLayout="dropdown"
              showOutsideDays
              startMonth={new Date(2006, 0)}
              endMonth={new Date(new Date().getFullYear() + 1, 11)}
              selected={selectedDate}
              defaultMonth={selectedDate ?? new Date()}
              onSelect={handleSelect}
              components={{
                Chevron: ({ orientation }) => {
                  if (orientation === 'left') {
                    return <ChevronLeft className="h-4 w-4" aria-hidden="true" />;
                  }
                  if (orientation === 'right') {
                    return <ChevronRight className="h-4 w-4" aria-hidden="true" />;
                  }
                  if (orientation === 'up') {
                    return <ChevronUp className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />;
                  }
                  return <ChevronDown className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />;
                },
              }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-[var(--x-border)] pt-2">
            <button
              type="button"
              onClick={() => handleSelect(new Date())}
              className="rounded-full px-2.5 py-1 text-xs font-semibold text-[var(--x-accent-text)] hover:bg-[var(--x-accent-soft)] cursor-pointer"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => handleSelect(undefined)}
              className="rounded-full px-2.5 py-1 text-xs font-semibold text-[var(--x-muted)] hover:bg-[var(--x-surface-hover)] hover:text-[var(--x-text)] cursor-pointer"
            >
              Clear
            </button>
          </div>
        </PopoverContent>
      </Popover>

      {selectedDate && (
        <button
          type="button"
          aria-label={`Clear ${ariaLabel}`}
          onClick={() => onChange(null)}
          className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--x-muted)] hover:bg-[var(--x-surface-hover)] hover:text-[var(--x-text)] cursor-pointer"
        >
          <X className="h-3 w-3" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
