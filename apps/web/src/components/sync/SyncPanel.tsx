import { useEffect, useId, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useWorkspaceActions, useWorkspaceState } from '../../state/workspace-context.tsx';
import { APP_VERSION } from '../../version.ts';
import { RichTweetText } from '../bookmarks/RichTweetText.tsx';
import { Alert } from '../ui/Alert.tsx';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { ModalDialog } from '../ui/Dialog.tsx';

export interface SyncPanelProps {
  opened: boolean;
  onClose: () => void;
}

export function SyncPanel({ opened, onClose }: SyncPanelProps) {
  const {
    extensionPaired,
    extensionConnected,
    extensionVersion,
    xTabAvailable,
    xTabOnBookmarks,
    xTabUsername,
    captureJob,
    startingCapture,
    alertMessage,
  } = useWorkspaceState();
  const {
    pairExtensionToken,
    refreshExtensionStatus,
    startCapture,
    stopActiveJob,
    clearAlert,
  } = useWorkspaceActions();

  const tokenInputId = useId();
  const [tokenInput, setTokenInput] = useState('');

  useEffect(() => {
    if (opened) {
      void refreshExtensionStatus();
    }
  }, [opened, refreshExtensionStatus]);

  const handlePair = async () => {
    if (!tokenInput.trim()) return;
    await pairExtensionToken(tokenInput);
    setTokenInput('');
  };

  const isCapturing = captureJob?.status === 'running';
  const isBusy = startingCapture || isCapturing;

  return (
    <ModalDialog opened={opened} onClose={onClose} title="Sync Bookmarks" size="lg">
      <div className="flex flex-col gap-4">
        <Alert tone="neutral" title="How syncing works">
          Syncs bookmarks directly from your signed-in X tab—no API key required. Because this uses
          X&apos;s web interface, heavy use may trigger rate limits or verification checks. Syncing
          and removal stop automatically if X shows a rate limit, login prompt, or verification
          check.
        </Alert>

        {alertMessage && (
          <Alert tone="danger" title="Action required" onClose={clearAlert}>
            <RichTweetText text={alertMessage} />
          </Alert>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={extensionConnected ? 'success' : 'neutral'}>
              {extensionConnected ? 'Extension Connected' : 'Extension Disconnected'}
            </Badge>
            <Badge tone="neutral">App v{APP_VERSION}</Badge>
            {extensionConnected && extensionVersion && (
              <Badge tone="neutral">Extension v{extensionVersion}</Badge>
            )}
          </div>
          {extensionPaired && (
            <Button size="xs" variant="secondary" onClick={() => void refreshExtensionStatus()}>
              Refresh status
            </Button>
          )}
        </div>

        {!extensionPaired && (
          <div className="flex flex-col gap-2 rounded-2xl border border-[var(--x-border)] bg-[var(--x-surface)] p-3.5">
            <div className="text-sm font-bold text-[var(--x-text)]">
              Connect the browser extension
            </div>
            <p className="m-0 text-xs text-[var(--x-muted)]">
              Open the X Bookmark Organizer Bridge popup in your browser, copy the pairing token,
              and paste it below.
            </p>
            <div className="mt-1 flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <label
                  htmlFor={tokenInputId}
                  className="mb-1 block text-xs font-bold text-[var(--x-secondary)]"
                >
                  Pairing token
                </label>
                <input
                  id={tokenInputId}
                  type="password"
                  placeholder="Paste token from extension popup"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.currentTarget.value)}
                  className="h-9 w-full rounded-xl border border-[var(--x-border-strong)] bg-[var(--x-input-bg)] px-3 text-sm text-[var(--x-text)] placeholder:text-[var(--x-muted)] focus:border-[var(--x-accent)] focus:outline-none"
                />
              </div>
              <Button variant="primary" size="md" onClick={() => void handlePair()}>
                Connect
              </Button>
            </div>
          </div>
        )}

        {extensionConnected && (
          <p className="m-0 text-xs text-[var(--x-muted)]">
            X tab status:{' '}
            {xTabAvailable ? (
              xTabOnBookmarks ? (
                `Ready on X Bookmarks (${xTabUsername ? `@${xTabUsername}` : 'signed in'})`
              ) : (
                <>
                  X is open — navigate to{' '}
                  <a
                    href="https://x.com/i/bookmarks"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[var(--x-accent-text)] underline decoration-[var(--x-accent-text)]/50 underline-offset-2 transition-colors hover:text-[var(--x-accent-hover)] hover:decoration-current"
                  >
                    https://x.com/i/bookmarks
                  </a>{' '}
                  to sync
                </>
              )
            ) : (
              <>
                Open{' '}
                <a
                  href="https://x.com/i/bookmarks"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--x-accent-text)] underline decoration-[var(--x-accent-text)]/50 underline-offset-2 transition-colors hover:text-[var(--x-accent-hover)] hover:decoration-current"
                >
                  https://x.com/i/bookmarks
                </a>{' '}
                in your browser to sync
              </>
            )}
          </p>
        )}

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
              <span>Starting bookmark sync…</span>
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
                  Keep your X Bookmarks tab open. You can close this window—progress stays visible
                  on the main screen.
                </p>
              </div>
            ) : (
              <div className="text-xs font-bold text-[var(--x-text)]">
                Sync status: {captureJob.status} ({captureJob.capturedCount} synced)
              </div>
            )}
            {captureJob.status === 'completed' && captureJob.capturedCount === 0 && (
              <Alert tone="warning" title="No bookmarks were captured">
                Make sure you are signed in on X, your{' '}
                <a
                  href="https://x.com/i/bookmarks"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--x-accent-text)] underline decoration-[var(--x-accent-text)]/50 underline-offset-2 transition-colors hover:text-[var(--x-accent-hover)] hover:decoration-current"
                >
                  X Bookmarks
                </a>{' '}
                tab is showing your bookmarks (not Likes or Videos) and has finished loading, then
                try <strong>Refetch All</strong> again.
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
