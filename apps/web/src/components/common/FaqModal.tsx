import { useId, useState } from 'react';
import { ChevronDown, ExternalLink } from 'lucide-react';
import { GITHUB_REPO_URL } from '@xbm/shared';
import { APP_VERSION } from '../../version.ts';
import { cn } from '../ui/cn.ts';
import { ModalDialog } from '../ui/Dialog.tsx';

export interface FaqEntry {
  id: string;
  question: string;
  answer: string;
}

export const FAQ_ENTRIES: readonly FaqEntry[] = [
  {
    id: 'privacy-storage',
    question: 'Where are my bookmarks stored? Is anything uploaded to a server?',
    answer:
      'Everything is stored 100% locally in your browser’s IndexedDB inside this browser extension (Chrome, Brave, Edge, and Firefox). There is no backend server, no cloud database, no analytics, and no third-party tracking. The organizer page enforces a strict Content Security Policy with connect-src none so it cannot make outbound API calls.',
  },
  {
    id: 'how-sync-works',
    question: 'How does syncing work without an X API key?',
    answer:
      'When you click Refetch All or Quick Sync, the extension automatically opens your X Bookmarks page (x.com/i/bookmarks), scrolls through it at a slow, human-like pace (1.5–3 seconds per step, plus an optional 5-second pause every 5 pages when Slow sync is enabled—on by default), and passively reads the bookmark responses X already sends to your browser. It never reads your password or cookies. Use Refetch All for your first sync (or to detect bookmarks removed on X) and Quick Sync afterward to fetch only newly added bookmarks.',
  },
  {
    id: 'scroll-ceiling',
    question: 'Why did Refetch All stop around 800 bookmarks?',
    answer:
      'X’s web interface often limits how far back its bookmarks timeline scrolls in a single pass (typically around 750–850 bookmarks). Older bookmarks you synced earlier remain safely preserved in your local library and are never silently erased.',
  },
  {
    id: 'unbookmark-safety',
    question: 'How does removing bookmarks from X work? Will it delete the original posts?',
    answer:
      'Removing a bookmark only unbookmarks the post from your X Bookmarks list—it never deletes the original post. Staging bookmarks only marks them inside this app. When you confirm removal (up to 25 bookmarks per batch), the extension opens a temporary X tab, verifies your signed-in account and the exact tweet’s remove-bookmark button before clicking, pauses 2–4 seconds between items, and immediately halts with zero retries if X shows a rate limit, login prompt, or verification check.',
  },
  {
    id: 'backups-uninstall',
    question: 'What happens if I uninstall the extension or clear browser data?',
    answer:
      'Your browser ties IndexedDB storage to the installed extension. Uninstalling the extension or clearing extension/site data will wipe your local bookmarks and custom tags. Export a JSON backup regularly from Backup & Restore (the app shows a reminder every 14 days).',
  },
  {
    id: 'migration-localhost',
    question: 'How do I migrate my data from the older local Docker / 127.0.0.1:6101 app?',
    answer:
      'Because moving from http://127.0.0.1:6101 to the standalone browser extension (Chrome, Microsoft Edge, or Firefox) changes the browser storage origin, existing bookmarks do not transfer automatically. Open your previous 127.0.0.1:6101 instance, go to Backup & Restore → Export JSON Backup, then open Backup & Restore here and import that JSON file. All bookmarks, custom tags, and staged items are preserved.',
  },
  {
    id: 'privacy-mode',
    question: 'What does Privacy Mode do?',
    answer:
      'Turning on Privacy Mode (or pressing p) hides all remote X images, videos, quoted media, and profile avatars so your browser makes zero requests to X’s media CDNs until you explicitly click Load media on an individual bookmark.',
  },
  {
    id: 'quick-access',
    question: 'What are the fastest ways to open X Bookmark Organizer?',
    answer:
      'Click the toolbar icon and choose Open Organizer, press Alt+Shift+B from any tab (customizable in your browser’s extension shortcuts settings), or type xbm followed by Space or Tab in the address bar to jump straight to the organizer or search your bookmarks immediately.',
  },
  {
    id: 'affiliation',
    question: 'Is X Bookmark Organizer affiliated with X (Twitter)?',
    answer:
      'No. X Bookmark Organizer is an independent, open-source project released under the MIT License and is not affiliated with, endorsed by, or sponsored by X Corp. Use syncing and batch removal responsibly to stay within X’s rate limits.',
  },
];

export interface FaqModalProps {
  opened: boolean;
  onClose: () => void;
  version?: string | null;
}

export function FaqModal({ opened, onClose, version }: FaqModalProps) {
  const baseId = useId();
  const [openId, setOpenId] = useState<string | null>(FAQ_ENTRIES[0]?.id ?? null);
  const displayVersion = version ?? APP_VERSION;

  return (
    <ModalDialog opened={opened} onClose={onClose} title="Frequently Asked Questions" size="lg">
      <div className="flex flex-col gap-4">
        <p className="m-0 text-xs text-[var(--x-muted)]">
          Quick answers about how X Bookmark Organizer stores data locally, syncs safely with X,
          and manages backups.
        </p>

        <div className="flex flex-col divide-y divide-[var(--x-border)] overflow-hidden rounded-2xl border border-[var(--x-border)] bg-[var(--x-surface)]">
          {FAQ_ENTRIES.map((entry) => {
            const isOpen = openId === entry.id;
            const panelId = `${baseId}-panel-${entry.id}`;
            const buttonId = `${baseId}-btn-${entry.id}`;
            return (
              <div key={entry.id} className="flex flex-col">
                <button
                  id={buttonId}
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => setOpenId((prev) => (prev === entry.id ? null : entry.id))}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left text-sm font-bold text-[var(--x-text)] transition-colors hover:bg-[var(--x-surface-hover)]"
                >
                  <span>{entry.question}</span>
                  <ChevronDown
                    className={cn(
                      'h-4 w-4 shrink-0 text-[var(--x-muted)] transition-transform duration-150',
                      isOpen && 'rotate-180',
                    )}
                    aria-hidden="true"
                  />
                </button>
                {isOpen && (
                  <div
                    id={panelId}
                    role="region"
                    aria-labelledby={buttonId}
                    className="border-t border-[var(--x-border)] bg-[var(--x-bg)] px-4 py-3 text-xs leading-relaxed text-[var(--x-secondary)]"
                  >
                    {entry.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--x-border)] pt-3 text-xs text-[var(--x-muted)]">
          <span>X Bookmark Organizer v{displayVersion} · MIT License</span>
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="xbm-hit-target inline-flex items-center gap-1.5 font-semibold text-[var(--x-accent-text)] no-underline transition-colors hover:text-[var(--x-accent-hover)] hover:underline"
          >
            <span>View source on GitHub</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </footer>
      </div>
    </ModalDialog>
  );
}
