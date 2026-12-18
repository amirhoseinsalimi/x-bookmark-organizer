import { useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { SLOW_SYNC_PAUSE_EVERY_PAGES, SLOW_SYNC_PAUSE_MS } from '@xbm/shared';
import { useWorkspaceActions, useWorkspaceState } from '../../state/workspace-context.tsx';
import { APP_VERSION } from '../../version.ts';
import { RichTweetText } from '../bookmarks/RichTweetText.tsx';
import { Alert } from '../ui/Alert.tsx';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { ModalDialog } from '../ui/Dialog.tsx';
import { Switch } from '../ui/Switch.tsx';

export interface SyncPanelProps {
  opened: boolean;
  onClose: () => void;
}

export function SyncPanel({ opened, onClose }: SyncPanelProps) {
  const {
    preferences,
    extensionConnected,
    extensionVersion,
    xTabAvailable,
    xTabOnBookmarks,
    xTabUsername,
    captureJob,
    startingCapture,
    alertMessage,
  } = useWorkspaceState();
  const { refreshExtensionStatus, startCapture, stopActiveJob, setSlowSync, clearAlert } =
    useWorkspaceActions();

  useEffect(() => {
    if (opened) {
      void refreshExtensionStatus();
    }
  }, [opened, refreshExtensionStatus]);

  const isCapturing = captureJob?.status === 'running';
  const isBusy = startingCapture || isCapturing;
  const displayVersion = extensionVersion ?? APP_VERSION;
  const slowSyncPauseSeconds = Math.round(SLOW_SYNC_PAUSE_MS / 1000);

  return (
    <ModalDialog opened={opened} onClose={onClose} title="Sync Bookmarks" size="lg">
      <div className="flex flex-col gap-4">
        <Alert tone="neutral" title="How syncing works">
          Syncs bookmarks directly from your signed-in X session—no API key or setup required.
          Clicking <strong>Refetch All</strong> or <strong>Quick Sync</strong> automatically opens
          your X Bookmarks page if it isn&apos;t already open, captures pages at a slow human-like
          pace, and returns here when finished. Syncing stops automatically if X shows a rate
          limit, login prompt, or verification check.
        </Alert>

        {alertMessage && (
          <Alert tone="danger" title="Action required" onClose={clearAlert}>
            <RichTweetText text={alertMessage} />
          </Alert>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={extensionConnected ? 'success' : 'neutral'}>
              {extensionConnected ? 'Extension Ready' : 'Extension Unavailable'}
            </Badge>
            <Badge tone="neutral">v{displayVersion}</Badge>
          </div>
          <Button size="xs" variant="secondary" onClick={() => void refreshExtensionStatus()}>
            Refresh status
          </Button>
        </div>

        {!extensionConnected && (
          <Alert tone="warning" title="Run inside the browser extension">
            Syncing requires the extension&apos;s background worker. Open X Bookmark Organizer from
            your browser toolbar icon, press <strong>Alt+Shift+B</strong>, or type{' '}
            <strong>xbm</strong> in the address bar.
          </Alert>
        )}

        {extensionConnected && (
          <p className="m-0 text-xs text-[var(--x-muted)]">
            X tab status:{' '}
            {xTabAvailable && xTabOnBookmarks
              ? `Ready on X Bookmarks (${xTabUsername ? `@${xTabUsername}` : 'signed in'})`
              : 'No X Bookmarks tab needed—the extension will open https://x.com/i/bookmarks automatically when you sync.'}
          </p>
        )}

        <section
          aria-labelledby="xbm-sync-speed-heading"
          className="flex flex-col gap-2.5 rounded-2xl border border-[var(--x-border)] bg-[var(--x-surface)] p-4"
        >
          <h3
            id="xbm-sync-speed-heading"
            className="m-0 text-sm font-extrabold text-[var(--x-text)]"
          >
            Sync speed
          </h3>
          <div className="flex items-center justify-between gap-3">
            <label
              htmlFor="xbm-slow-sync-switch"
              className="cursor-pointer text-xs font-bold text-[var(--x-text)]"
            >
              Slow sync
            </label>
            <Switch
              id="xbm-slow-sync-switch"
              checked={preferences.slowSync}
              onCheckedChange={(checked) => void setSlowSync(checked)}
            />
          </div>
          <p className="m-0 text-xs leading-relaxed text-[var(--x-secondary)]">
            Pause scrolling for <strong>{slowSyncPauseSeconds} seconds</strong> every{' '}
            <strong>{SLOW_SYNC_PAUSE_EVERY_PAGES} pages</strong> of bookmarks to spread out
            requests. This applies from the next sync. Account restrictions are still possible.
          </p>
        </section>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="cta"
            size="md"
            disabled={!extensionConnected || isBusy}
            onClick={() => void startCapture('refetch_all')}
          >
            Refetch All
          </Button>
          <Button
            variant="secondary"
            size="md"
            disabled={!extensionConnected || isBusy}
            onClick={() => void startCapture('quick_sync')}
          >
            Quick Sync (new only)
          </Button>
          {isCapturing && (
            <Button variant="danger-soft" onClick={() => void stopActiveJob()}>
              Stop
            </Button>
          )}
        </div>

        {startingCapture && !isCapturing && (
          <div
            aria-busy="true"
            className="flex flex-col gap-2 rounded-2xl border border-[var(--x-accent)]/40 bg-[var(--x-accent-soft)] p-3.5"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-[var(--x-accent-text)]">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
              <span>Opening X Bookmarks &amp; starting sync…</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--x-border)]">
              <div className="xbm-indeterminate-bar h-full rounded-full bg-[var(--x-accent)]" />
            </div>
          </div>
        )}

        {captureJob && (
          <div className="flex flex-col gap-2">
            {isCapturing ? (
              <div
                aria-busy="true"
                className="flex flex-col gap-2 rounded-2xl border border-[var(--x-accent)]/40 bg-[var(--x-accent-soft)] p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-[var(--x-accent-text)]">
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                    <span>Syncing bookmarks…</span>
                  </div>
                  <span className="rounded-full bg-[var(--x-bg)]/80 px-2 py-0.5 text-[11px] font-bold text-[var(--x-text)]">
                    {captureJob.capturedCount} synced
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--x-border)]">
                  <div className="xbm-indeterminate-bar h-full rounded-full bg-[var(--x-accent)]" />
                </div>
                <p className="m-0 text-[11px] text-[var(--x-secondary)]">
                  The extension brings your X Bookmarks tab into view while syncing so X loads all
                  pages, and returns here automatically when finished.
                </p>
              </div>
            ) : (
              <div className="text-xs font-bold text-[var(--x-text)]">
                Sync status: {captureJob.status} ({captureJob.capturedCount} synced)
              </div>
            )}
            {captureJob.status === 'completed' && captureJob.capturedCount === 0 && (
              <Alert tone="warning" title="No bookmarks were captured">
                Make sure you are signed in on{' '}
                <a
                  href="https://x.com/i/bookmarks"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--x-accent-text)] underline decoration-[var(--x-accent-text)]/50 underline-offset-2 transition-colors hover:text-[var(--x-accent-hover)] hover:decoration-current"
                >
                  X Bookmarks
                </a>{' '}
                and have at least one saved bookmark, then try <strong>Refetch All</strong> again.
              </Alert>
            )}
            {captureJob.suspectedCeiling && (
              <Alert tone="warning" title="X may have stopped returning older bookmarks">
                Sync ended after {captureJob.capturedCount} bookmarks. X sometimes limits how far
                back its web page scrolls in one pass; older bookmarks you synced earlier remain
                saved.
              </Alert>
            )}
          </div>
        )}
      </div>
    </ModalDialog>
  );
}
