import { useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  buildSafeExportFilename,
  MAX_IMPORT_BYTES,
  parseAndValidateBackupJson,
  type BackupEnvelope,
} from '@xbm/shared';
import { isBackupStale } from '../../storage/indexeddb-repository.ts';
import { useWorkspaceActions, useWorkspaceState } from '../../state/workspace-context.tsx';
import { ConfirmAlertDialog } from '../common/ConfirmAlertDialog.tsx';
import { Alert } from '../ui/Alert.tsx';
import { Button } from '../ui/Button.tsx';
import { cn } from '../ui/cn.ts';
import { ModalDialog } from '../ui/Dialog.tsx';

export interface ImportExportPanelProps {
  opened: boolean;
  onClose: () => void;
}

export function ImportExportPanel({ opened, onClose }: ImportExportPanelProps) {
  const { accounts, activeAccountId, bookmarks, preferences, importingBackup } = useWorkspaceState();
  const { exportBackup, importBackup } = useWorkspaceActions();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [readingFile, setReadingFile] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [pendingEnvelope, setPendingEnvelope] = useState<BackupEnvelope | null>(null);
  const [pendingTargetAccountId, setPendingTargetAccountId] = useState<string | null>(null);
  const [confirmReplaceOpen, setConfirmReplaceOpen] = useState(false);
  const [mismatchAccountPrompt, setMismatchAccountPrompt] = useState<BackupEnvelope | null>(null);

  const isImporting = readingFile || importingBackup;

  const activeAccount = accounts.find((a) => a.accountId === activeAccountId) ?? null;
  const stale = isBackupStale(
    bookmarks.length,
    activeAccount?.lastExportedAt ?? preferences.lastExportedAt,
  );

  const triggerDownload = (envelope: BackupEnvelope) => {
    const filename = buildSafeExportFilename(envelope.account.username, new Date());
    const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExport = async () => {
    const envelope = await exportBackup();
    if (envelope) {
      triggerDownload(envelope);
    }
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setImportError(null);

    if (file.size > MAX_IMPORT_BYTES) {
      setImportError(
        `Backup file exceeds maximum allowed size (${Math.round(MAX_IMPORT_BYTES / (1024 * 1024))} MB).`,
      );
      return;
    }

    setReadingFile(true);
    let parsed: ReturnType<typeof parseAndValidateBackupJson>;
    try {
      const text = await file.text();
      parsed = parseAndValidateBackupJson(text, file.size);
    } finally {
      setReadingFile(false);
    }
    if (!parsed.ok) {
      setImportError(parsed.error);
      return;
    }

    const env = parsed.envelope;
    if (activeAccountId && env.account.accountId !== activeAccountId) {
      setMismatchAccountPrompt(env);
      return;
    }

    if (importMode === 'replace') {
      setPendingEnvelope(env);
      setPendingTargetAccountId(activeAccountId ?? env.account.accountId);
      setConfirmReplaceOpen(true);
      return;
    }

    await importBackup(env, 'merge', env.account.accountId);
  };

  const confirmReplace = async () => {
    if (!pendingEnvelope) return;
    const env = pendingEnvelope;
    const target = pendingTargetAccountId ?? activeAccountId ?? env.account.accountId;
    setConfirmReplaceOpen(false);
    setPendingEnvelope(null);
    setPendingTargetAccountId(null);
    await importBackup(env, 'replace', target);
  };

  const confirmCrossAccountImport = async () => {
    if (!mismatchAccountPrompt) return;
    const env = mismatchAccountPrompt;
    setMismatchAccountPrompt(null);
    const targetExists = accounts.some((a) => a.accountId === env.account.accountId);
    if (importMode === 'replace' && targetExists) {
      setPendingEnvelope(env);
      setPendingTargetAccountId(env.account.accountId);
      setConfirmReplaceOpen(true);
      return;
    }
    await importBackup(env, importMode, env.account.accountId);
  };

  return (
    <>
      <ModalDialog opened={opened} onClose={onClose} title="Backup & Restore" size="md">
        <div className="flex flex-col gap-4">
          {stale && (
            <Alert tone="warning" title="Backup reminder">
              Uninstalling this extension or clearing browser data will erase saved bookmarks.
              Export a backup occasionally (last backup:{' '}
              {activeAccount?.lastExportedAt
                ? new Date(activeAccount.lastExportedAt).toLocaleDateString()
                : 'never'}
              ).
            </Alert>
          )}

          <div className="flex flex-col gap-2 rounded-2xl border border-[var(--x-border)] bg-[var(--x-surface)] p-4">
            <div className="text-sm font-bold text-[var(--x-text)]">Export backup</div>
            <p className="m-0 text-xs text-[var(--x-muted)]">
              Downloads a JSON file with your account profile, bookmarks, quoted posts, media
              metadata, tags, and staged items. Keep this file private—it contains your saved
              bookmarks.
            </p>
            <div className="pt-1">
              <Button
                variant="cta"
                size="md"
                disabled={!activeAccountId || isImporting}
                onClick={() => void handleExport()}
              >
                Export JSON Backup
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--x-border)] bg-[var(--x-surface)] p-4">
            <div className="text-sm font-bold text-[var(--x-text)]">Import backup</div>

            <div
              role="group"
              aria-label="Backup import mode"
              className="inline-flex w-fit items-center gap-1 rounded-full border border-[var(--x-border)] bg-[var(--x-input-bg)] p-0.5"
            >
              <button
                type="button"
                disabled={isImporting}
                aria-pressed={importMode === 'merge'}
                onClick={() => setImportMode('merge')}
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50',
                  importMode === 'merge'
                    ? 'bg-[var(--x-accent-soft)] text-[var(--x-accent-text)]'
                    : 'text-[var(--x-muted)] hover:text-[var(--x-text)]',
                )}
              >
                Merge (default)
              </button>
              <button
                type="button"
                disabled={isImporting}
                aria-pressed={importMode === 'replace'}
                onClick={() => setImportMode('replace')}
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50',
                  importMode === 'replace'
                    ? 'bg-[var(--x-danger-soft)] text-[var(--x-danger)]'
                    : 'text-[var(--x-muted)] hover:text-[var(--x-text)]',
                )}
              >
                Replace existing data
              </button>
            </div>

            {importMode === 'replace' && activeAccountId && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--x-muted)]">
                  Recommended before replacing:
                </span>
                <Button size="xs" variant="ghost" onClick={() => void handleExport()}>
                  Download backup first
                </Button>
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              aria-label="Choose JSON backup file"
              disabled={isImporting}
              onChange={(e) => {
                void handleFileChange(e.currentTarget.files?.[0]);
                e.currentTarget.value = '';
              }}
              className="block w-full cursor-pointer rounded-xl border border-dashed border-[var(--x-border-strong)] bg-[var(--x-input-bg)] p-2.5 text-xs text-[var(--x-secondary)] disabled:cursor-not-allowed disabled:opacity-50 file:mr-3 file:cursor-pointer file:rounded-full file:border-0 file:bg-[var(--x-surface-elevated)] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[var(--x-text)]"
            />

            {isImporting && (
              <div
                aria-busy="true"
                className="flex flex-col gap-2 rounded-xl border border-[var(--x-accent)]/40 bg-[var(--x-accent-soft)] p-3"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-[var(--x-accent-text)]">
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                  <span>Importing bookmarks…</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--x-border)]">
                  <div className="xbm-indeterminate-bar h-full rounded-full bg-[var(--x-accent)]" />
                </div>
              </div>
            )}

            {importError && (
              <Alert tone="danger" role="alert" title="Import failed">
                {importError}
              </Alert>
            )}
          </div>
        </div>
      </ModalDialog>

      <ConfirmAlertDialog
        opened={confirmReplaceOpen}
        title="Replace existing data?"
        description="This will replace all bookmarks and tags in this workspace with the imported file. Download a backup first if you want a copy."
        confirmLabel="Replace Data"
        onConfirm={() => void confirmReplace()}
        onCancel={() => {
          setConfirmReplaceOpen(false);
          setPendingEnvelope(null);
          setPendingTargetAccountId(null);
        }}
      />

      <ConfirmAlertDialog
        opened={mismatchAccountPrompt !== null}
        title="Different X account in backup"
        description={
          mismatchAccountPrompt
            ? `This backup belongs to @${mismatchAccountPrompt.account.username || mismatchAccountPrompt.account.accountId}, which is different from your current workspace. Import it as a separate account?`
            : ''
        }
        confirmLabel="Import as separate account"
        destructive={false}
        onConfirm={() => void confirmCrossAccountImport()}
        onCancel={() => setMismatchAccountPrompt(null)}
      />
    </>
  );
}
