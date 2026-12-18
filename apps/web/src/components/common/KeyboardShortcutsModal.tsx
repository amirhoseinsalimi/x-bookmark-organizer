import { Fragment } from 'react';
import { ModalDialog } from '../ui/Dialog.tsx';

export interface ShortcutItem {
  keys: readonly string[];
  description: string;
}

export interface ShortcutGroup {
  title: string;
  hint?: string;
  items: readonly ShortcutItem[];
}

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    title: 'Navigation',
    items: [
      { keys: ['/'], description: 'Focus search' },
      { keys: ['j'], description: 'Next bookmark' },
      { keys: ['k'], description: 'Previous bookmark' },
      { keys: ['g', 'b'], description: 'All bookmarks' },
      { keys: ['g', 'a'], description: 'Active bookmarks' },
      { keys: ['g', 's'], description: 'Open Staged for Removal' },
      { keys: ['g', 't'], description: 'Open Manage Tags' },
      { keys: ['g', 'y'], description: 'Open Sync' },
      { keys: ['g', 'e'], description: 'Open Backup & Restore' },
      { keys: ['g', 'q'], description: 'Open FAQ' },
      { keys: ['.'], description: 'Quick Sync (or open Sync)' },
    ],
  },
  {
    title: 'Focused Bookmark',
    hint: 'Use j / k to focus a bookmark first',
    items: [
      { keys: ['x'], description: 'Select / deselect bookmark' },
      { keys: ['t'], description: 'Assign tags' },
      { keys: ['d'], description: 'Stage / unstage for removal' },
      { keys: ['o'], description: 'Expand photo / play video' },
      { keys: ['v'], description: 'Open on X (new tab)' },
    ],
  },
  {
    title: 'Media Viewer',
    hint: 'Active while a photo or video is open',
    items: [
      { keys: ['Space'], description: 'Play / pause video' },
      { keys: ['m'], description: 'Mute / unmute video' },
      { keys: ['h'], description: 'Previous slide (or ←)' },
      { keys: ['l'], description: 'Next slide (or →)' },
      { keys: ['Esc'], description: 'Close media viewer' },
    ],
  },
  {
    title: 'General',
    items: [
      { keys: ['?'], description: 'Show keyboard shortcuts' },
      { keys: ['f'], description: 'Toggle filters panel' },
      { keys: ['p'], description: 'Toggle Privacy Mode' },
      { keys: ['Shift+T'], description: 'Cycle theme (Auto / Light / Dark)' },
      { keys: ['z'], description: 'Undo last batch action' },
      { keys: ['Esc'], description: 'Close dialog / clear focus' },
      { keys: ['Alt+Shift+B'], description: 'Open / focus organizer (browser shortcut)' },
    ],
  },
];

export interface KeyboardShortcutsModalProps {
  opened: boolean;
  onClose: () => void;
}

export function KeyboardShortcutsModal({ opened, onClose }: KeyboardShortcutsModalProps) {
  return (
    <ModalDialog opened={opened} onClose={onClose} title="Keyboard Shortcuts" size="lg">
      <div className="flex flex-col gap-5">
        <p className="m-0 text-xs text-[var(--x-muted)]">
          Press <kbd className="rounded border border-[var(--x-border-strong)] bg-[var(--x-surface-elevated)] px-1.5 py-0.5 font-mono text-[11px] font-bold text-[var(--x-text)]">?</kbd>{' '}
          anytime to open or close this guide. Shortcuts pause automatically while typing in an input.
        </p>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group.title} className="flex flex-col gap-2">
              <div>
                <h3 className="m-0 text-xs font-extrabold uppercase tracking-wider text-[var(--x-muted)]">
                  {group.title}
                </h3>
                {group.hint && (
                  <p className="m-0 mt-0.5 text-[11px] text-[var(--x-muted)]">{group.hint}</p>
                )}
              </div>
              <dl className="m-0 flex flex-col divide-y divide-[var(--x-border)] rounded-2xl border border-[var(--x-border)] bg-[var(--x-surface)]">
                {group.items.map((item) => (
                  <div
                    key={item.keys.join('+')}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                  >
                    <dt className="text-[var(--x-secondary)]">{item.description}</dt>
                    <dd className="m-0 flex shrink-0 items-center gap-1">
                      {item.keys.map((key, idx) => (
                        <Fragment key={`${key}-${idx}`}>
                          {idx > 0 && (
                            <span className="text-[10px] text-[var(--x-muted)]" aria-hidden="true">
                              then
                            </span>
                          )}
                          <kbd className="inline-flex min-w-6 items-center justify-center rounded-md border border-[var(--x-border-strong)] bg-[var(--x-surface-elevated)] px-1.5 py-0.5 font-mono text-[11px] font-bold text-[var(--x-text)]">
                            {key}
                          </kbd>
                        </Fragment>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </ModalDialog>
  );
}
