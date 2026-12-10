import { useEffect, useId, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  buildCanonicalTweetUrl,
  MAX_PROPOSAL_PREVIEWS,
  selectRemovalWave,
} from '@xbm/shared';
import { useWorkspaceActions, useWorkspaceState } from '../../state/workspace-context.tsx';
import { ConfirmAlertDialog } from '../common/ConfirmAlertDialog.tsx';
import { Alert } from '../ui/Alert.tsx';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { Checkbox } from '../ui/Checkbox.tsx';
import { ModalDialog } from '../ui/Dialog.tsx';
import { RichTweetText } from '../bookmarks/RichTweetText.tsx';

export interface StagedRemovalViewProps {
  opened: boolean;
  onClose: () => void;
}

export function StagedRemovalView({ opened, onClose }: StagedRemovalViewProps) {
  const { bookmarks, annotationsByTweetId, extensionPaired, removalJob, alertMessage } =
    useWorkspaceState();
  const {
    toggleStageForRemoval,
    proposeRemoteRemovalWave,
    stopActiveJob,
    markManuallyUnbookmarked,
    deleteUnavailableLocally,
    refreshExtensionStatus,
    clearAlert,
  } = useWorkspaceActions();

  const [confirmWaveOpen, setConfirmWaveOpen] = useState(false);
  const [confirmCleanupOpen, setConfirmCleanupOpen] = useState(false);
  const [deleteLocallyAfterX, setDeleteLocallyAfterX] = useState(false);
  const modalDeleteLocalId = useId();
  const dialogDeleteLocalId = useId();

  useEffect(() => {
    if (opened) {
      void refreshExtensionStatus();
    }
  }, [opened, refreshExtensionStatus]);

  const wavePlan = useMemo(
    () => selectRemovalWave(bookmarks, annotationsByTweetId),
    [bookmarks, annotationsByTweetId],
  );

  const allStagedBookmarks = useMemo(
    () => bookmarks.filter((b) => annotationsByTweetId.get(b.tweetId)?.stagedForRemoval),
    [bookmarks, annotationsByTweetId],
  );

  const previewSummaries = useMemo(() => {
    const lines = wavePlan.wave.slice(0, MAX_PROPOSAL_PREVIEWS).map((bm) => {
      const handle = bm.authorUsername ? `@${bm.authorUsername}` : 'unknown';
      const snippet = bm.text.length > 70 ? `${bm.text.slice(0, 70)}…` : bm.text;
      return `${handle}: ${snippet}`;
    });
    if (wavePlan.wave.length > MAX_PROPOSAL_PREVIEWS) {
      lines.push(`…and ${wavePlan.wave.length - MAX_PROPOSAL_PREVIEWS} more.`);
    }
    return lines;
  }, [wavePlan.wave]);

  const executeWave = async () => {
    setConfirmWaveOpen(false);
    await proposeRemoteRemovalWave(
      wavePlan.wave.map((b) => b.tweetId),
      { deleteLocally: deleteLocallyAfterX },
    );
  };

  const waveCount = wavePlan.wave.length;
  const waveUnit = waveCount === 1 ? 'bookmark' : 'bookmarks';

  return (
    <>
      <ModalDialog
        opened={opened}
        onClose={onClose}
        title={`Staged for Removal (${allStagedBookmarks.length})`}
        size="lg"
      >
        <div className="flex flex-col gap-4">
          <p className="m-0 text-sm text-[var(--x-secondary)]">
            Staging only marks bookmarks here—nothing changes on X until you confirm. Removing a
            bookmark only removes it from your X Bookmarks and{' '}
            <strong className="text-[var(--x-text)]">does not delete the post</strong>.
          </p>

          {alertMessage && (
            <Alert tone="danger" title="Action required" onClose={clearAlert}>
              <RichTweetText text={alertMessage} />
            </Alert>
          )}

          {wavePlan.excludedRemovedOnXCount > 0 && (
            <Alert tone="neutral" title="Already removed on X">
              <div>
                {wavePlan.excludedRemovedOnXCount} staged{' '}
                {wavePlan.excludedRemovedOnXCount === 1 ? 'item is' : 'items are'} already marked as
                removed on X and will be skipped.
              </div>
              <div className="mt-2">
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={() => setConfirmCleanupOpen(true)}
                >
                  Clean up unavailable
                </Button>
              </div>
            </Alert>
          )}

          {wavePlan.remainingStagedCount > 0 && (
            <p className="m-0 text-xs text-[var(--x-muted)]">
              Up to 25 bookmarks are removed at a time ({waveCount} in this batch,{' '}
              {wavePlan.remainingStagedCount} remaining).
            </p>
          )}

          {(waveCount > 0 || removalJob.status === 'running') && (
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {waveCount > 0 && (
                  <Button
                    variant="danger"
                    size="md"
                    disabled={!extensionPaired || removalJob.status === 'running'}
                    onClick={() => setConfirmWaveOpen(true)}
                  >
                    Remove from X ({waveCount})
                  </Button>
                )}
                {removalJob.status === 'running' && (
                  <Button variant="secondary" onClick={() => void stopActiveJob()}>
                    Stop removal
                  </Button>
                )}
              </div>

              {!extensionPaired && waveCount > 0 && (
                <p className="m-0 text-xs text-[var(--x-muted)]">
                  Connect the browser extension to remove bookmarks automatically, or open each post
                  on X below to unbookmark manually.
                </p>
              )}

              {waveCount > 0 && (
                <div className="flex items-start gap-2.5 rounded-xl border border-[var(--x-border)] bg-[var(--x-surface)] px-3 py-2.5">
                  <div className="flex h-6 w-6 shrink-0 items-center justify-center">
                    <Checkbox
                      id={modalDeleteLocalId}
                      checked={deleteLocallyAfterX}
                      disabled={removalJob.status === 'running'}
                      onCheckedChange={setDeleteLocallyAfterX}
                    />
                  </div>
                  <label
                    htmlFor={modalDeleteLocalId}
                    className="flex flex-col gap-0.5 text-xs cursor-pointer select-none"
                  >
                    <span className="font-semibold text-[var(--x-text)]">
                      Also delete removed bookmarks from this app
                    </span>
                    <span className="text-[var(--x-muted)]">
                      Only bookmarks successfully removed on X will be deleted here; failed or
                      skipped items stay saved.
                    </span>
                  </label>
                </div>
              )}
            </div>
          )}

          {removalJob.status === 'awaiting_popup' && (
            <Alert tone="warning" title="Confirm in the extension popup">
              Ready to remove {removalJob.total}{' '}
              {removalJob.total === 1 ? 'bookmark' : 'bookmarks'}. Review and confirm in the
              extension popup within 5 minutes (if it didn&apos;t open automatically, click the{' '}
              <strong className="text-[var(--x-text)]">X Bookmark Organizer Bridge</strong> icon in
              your toolbar).
            </Alert>
          )}

          {removalJob.status === 'running' && (
            <div
              aria-busy="true"
              className="flex flex-col gap-2 rounded-2xl border border-[var(--x-accent)]/40 bg-[var(--x-accent-soft)] p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[var(--x-accent-text)]">
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                  <span>Removing bookmarks on X…</span>
                </div>
                <span className="rounded-full bg-[var(--x-bg)]/80 px-2 py-0.5 text-[11px] font-bold text-[var(--x-text)]">
                  {removalJob.completed}/{removalJob.total}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--x-border)]">
                <div className="xbm-indeterminate-bar h-full rounded-full bg-[var(--x-accent)]" />
              </div>
            </div>
          )}

          {removalJob.outcomes.length > 0 && (
            <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--x-border)] bg-[var(--x-surface)] p-3">
              <div className="text-xs font-bold text-[var(--x-text)]">
                Latest results ({removalJob.completed}/{removalJob.total} processed):
              </div>
              {removalJob.outcomes.map((o) => (
                <div key={o.tweetId} className="flex items-center gap-2 text-xs">
                  <Badge
                    tone={
                      o.status === 'Succeeded'
                        ? 'success'
                        : o.status === 'Failed'
                          ? 'danger'
                          : 'neutral'
                    }
                  >
                    {o.status}
                  </Badge>
                  <span className="text-[var(--x-secondary)]">
                    {o.tweetId}
                    {o.reason ? ` — ${o.reason}` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="flex max-h-80 flex-col gap-2 overflow-y-auto pr-1">
            {allStagedBookmarks.length === 0 ? (
              <p className="m-0 rounded-2xl border border-dashed border-[var(--x-border-strong)] px-4 py-6 text-center text-sm text-[var(--x-muted)]">
                No bookmarks are staged for removal.
              </p>
            ) : (
              allStagedBookmarks.map((bm) => {
                const url = buildCanonicalTweetUrl(bm.tweetId, bm.authorUsername);
                return (
                  <div
                    key={bm.tweetId}
                    className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[var(--x-border)] bg-[var(--x-surface)] p-3"
                  >
                    <div className="min-w-[180px] flex-1">
                      <div className="text-xs font-bold text-[var(--x-text)]">
                        @{bm.authorUsername || 'unknown'}
                      </div>
                      <p
                        dir="auto"
                        className="xbm-bidi m-0 mt-0.5 line-clamp-2 text-xs text-[var(--x-secondary)]"
                      >
                        <RichTweetText text={bm.text} />
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {url && (
                        <a
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="xbm-hit-target inline-flex min-h-7 items-center rounded-full border border-[var(--x-border-strong)] bg-[var(--x-bg)] px-3 text-xs font-semibold text-[var(--x-text)] no-underline transition-colors hover:bg-[var(--x-surface-hover)]"
                        >
                          Open on X
                        </a>
                      )}
                      <Button
                        size="xs"
                        variant="primary"
                        onClick={() => void markManuallyUnbookmarked(bm.tweetId)}
                      >
                        Mark as unbookmarked
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => void toggleStageForRemoval(bm.tweetId, false)}
                      >
                        Unstage
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </ModalDialog>

      <ConfirmAlertDialog
        opened={confirmWaveOpen}
        title={`Remove ${waveCount} ${waveUnit} from X?`}
        description={
          deleteLocallyAfterX
            ? 'These bookmarks will be removed from your X Bookmarks and deleted from this app. The original posts on X will not be deleted. After clicking Continue, confirm the list in the extension popup.'
            : 'These bookmarks will be removed from your X Bookmarks. The original posts on X will not be deleted. After clicking Continue, confirm the list in the extension popup.'
        }
        details={previewSummaries}
        confirmLabel={`Continue (${waveCount})`}
        onConfirm={() => void executeWave()}
        onCancel={() => setConfirmWaveOpen(false)}
      >
        <div className="flex items-start gap-2.5 rounded-xl border border-[var(--x-border)] bg-[var(--x-surface)] px-3 py-2.5">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center">
            <Checkbox
              id={dialogDeleteLocalId}
              checked={deleteLocallyAfterX}
              onCheckedChange={setDeleteLocallyAfterX}
            />
          </div>
          <label
            htmlFor={dialogDeleteLocalId}
            className="flex flex-col gap-0.5 text-xs cursor-pointer select-none"
          >
            <span className="font-semibold text-[var(--x-text)]">
              Also delete removed bookmarks from this app
            </span>
            <span className="text-[var(--x-muted)]">
              Permanently deletes removed items from this app instead of keeping them under
              Unavailable.
            </span>
          </label>
        </div>
      </ConfirmAlertDialog>

      <ConfirmAlertDialog
        opened={confirmCleanupOpen}
        title="Delete unavailable bookmarks?"
        description="Permanently delete bookmarks marked as Removed on X or Unavailable from this app? This won't affect your X account."
        confirmLabel="Delete"
        onConfirm={() => {
          setConfirmCleanupOpen(false);
          void deleteUnavailableLocally();
        }}
        onCancel={() => setConfirmCleanupOpen(false)}
      />
    </>
  );
}
