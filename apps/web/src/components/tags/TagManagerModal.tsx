import { useId, useRef, useState } from 'react';
import {
  TAG_COLOR_PALETTE,
  validateTagName,
  type TagColorToken,
  type TagEntity,
} from '@xbm/shared';
import { useWorkspaceActions, useWorkspaceState } from '../../state/workspace-context.tsx';
import { ConfirmAlertDialog } from '../common/ConfirmAlertDialog.tsx';
import { Button } from '../ui/Button.tsx';
import { ModalDialog } from '../ui/Dialog.tsx';

export interface TagManagerModalProps {
  opened: boolean;
  onClose: () => void;
}

export function TagManagerModal({ opened, onClose }: TagManagerModalProps) {
  const { tags, tagUsageCounts, activeAccountId } = useWorkspaceState();
  const { createTag, updateTag, deleteTag } = useWorkspaceActions();

  const newTagInputId = useId();
  const newColorSelectId = useId();
  const createErrorId = useId();
  const newTagInputRef = useRef<HTMLInputElement | null>(null);
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState<TagColorToken>('blue');
  const [createError, setCreateError] = useState<string | null>(null);

  const [editingTag, setEditingTag] = useState<TagEntity | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState<TagColorToken>('blue');
  const [editError, setEditError] = useState<string | null>(null);

  const [deletingTag, setDeletingTag] = useState<TagEntity | null>(null);

  const handleCreate = async () => {
    const check = validateTagName(newName, tags);
    if (!check.ok) {
      setCreateError(check.error ?? 'Invalid tag name.');
      return;
    }
    setCreateError(null);
    try {
      await createTag(check.sanitizedName, newColor);
      setNewName('');
    } catch {
      // Alert already surfaced by WorkspaceProvider
    }
  };

  const startEdit = (tag: TagEntity) => {
    setEditingTag(tag);
    setEditName(tag.name);
    setEditColor(tag.colorToken);
    setEditError(null);
  };

  const handleSaveEdit = async () => {
    if (!editingTag) return;
    const check = validateTagName(editName, tags, editingTag.tagId);
    if (!check.ok) {
      setEditError(check.error ?? 'Invalid tag name.');
      return;
    }
    setEditError(null);
    try {
      await updateTag(editingTag.tagId, { name: check.sanitizedName, colorToken: editColor });
      setEditingTag(null);
    } catch {
      // Alert already surfaced by WorkspaceProvider
    }
  };

  const confirmDelete = async () => {
    if (!deletingTag) return;
    const targetId = deletingTag.tagId;
    setDeletingTag(null);
    await deleteTag(targetId);
    // Deterministic focus return after deleting a tag row (NFR-A11Y-005, QA M-02)
    newTagInputRef.current?.focus();
  };

  return (
    <>
      <ModalDialog opened={opened} onClose={onClose} title="Manage Tags" size="lg">
        <div className="flex flex-col gap-5">
          {!activeAccountId ? (
            <p className="m-0 text-sm text-[var(--x-muted)]">
              Sync or import bookmarks first to start creating tags.
            </p>
          ) : (
            <>
              <div className="flex flex-col gap-2 rounded-2xl border border-[var(--x-border)] bg-[var(--x-surface)] p-3.5">
                <div className="flex flex-wrap items-end gap-2.5">
                  <div className="min-w-[180px] flex-1">
                    <label
                      htmlFor={newTagInputId}
                      className="mb-1 block text-xs font-bold text-[var(--x-secondary)]"
                    >
                      New tag name
                    </label>
                    <input
                      id={newTagInputId}
                      ref={newTagInputRef}
                      type="text"
                      placeholder="e.g. Architecture"
                      aria-invalid={createError ? 'true' : undefined}
                      aria-describedby={createError ? createErrorId : undefined}
                      value={newName}
                      onChange={(e) => {
                        setNewName(e.currentTarget.value);
                        if (createError) setCreateError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleCreate();
                        }
                      }}
                      className="h-9 w-full rounded-xl border border-[var(--x-border-strong)] bg-[var(--x-input-bg)] px-3 text-sm text-[var(--x-text)] placeholder:text-[var(--x-muted)] focus:border-[var(--x-accent)] focus:outline-none"
                    />
                  </div>

                  <div className="w-36">
                    <label
                      htmlFor={newColorSelectId}
                      className="mb-1 block text-xs font-bold text-[var(--x-secondary)]"
                    >
                      Color
                    </label>
                    <select
                      id={newColorSelectId}
                      value={newColor}
                      onChange={(e) => setNewColor(e.currentTarget.value as TagColorToken)}
                      className="h-9 w-full rounded-xl border border-[var(--x-border-strong)] bg-[var(--x-input-bg)] px-2.5 text-sm text-[var(--x-text)]"
                    >
                      {TAG_COLOR_PALETTE.map((c) => (
                        <option key={c.token} value={c.token}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <Button variant="primary" size="md" onClick={() => void handleCreate()}>
                    Create tag
                  </Button>
                </div>

                {createError && (
                  <p id={createErrorId} className="m-0 text-xs text-[var(--x-danger)]">
                    {createError}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <div className="text-xs font-bold uppercase tracking-wider text-[var(--x-muted)]">
                  Your tags ({tags.length})
                </div>

                {tags.length === 0 ? (
                  <p className="m-0 rounded-2xl border border-dashed border-[var(--x-border-strong)] px-4 py-6 text-center text-sm text-[var(--x-muted)]">
                    No tags yet. Create your first tag above.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {tags.map((tag) => {
                      const count = tagUsageCounts.get(tag.tagId) ?? 0;
                      const isEditing = editingTag?.tagId === tag.tagId;
                      return (
                        <div
                          key={tag.tagId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--x-border)] bg-[var(--x-surface)] px-3 py-2.5"
                        >
                          {isEditing ? (
                            <div className="flex flex-1 flex-col gap-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <div className="min-w-[140px] flex-1">
                                  <input
                                    type="text"
                                    aria-label={`Rename tag ${tag.name}`}
                                    aria-invalid={editError ? 'true' : undefined}
                                    value={editName}
                                    onChange={(e) => {
                                      setEditName(e.currentTarget.value);
                                      if (editError) setEditError(null);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        void handleSaveEdit();
                                      }
                                    }}
                                    className="h-8 w-full rounded-xl border border-[var(--x-border-strong)] bg-[var(--x-input-bg)] px-3 text-xs text-[var(--x-text)] focus:border-[var(--x-accent)] focus:outline-none"
                                  />
                                </div>
                                <select
                                  aria-label={`Recolor tag ${tag.name}`}
                                  value={editColor}
                                  onChange={(e) =>
                                    setEditColor(e.currentTarget.value as TagColorToken)
                                  }
                                  className="h-8 rounded-xl border border-[var(--x-border-strong)] bg-[var(--x-input-bg)] px-2 text-xs text-[var(--x-text)]"
                                >
                                  {TAG_COLOR_PALETTE.map((c) => (
                                    <option key={c.token} value={c.token}>
                                      {c.label}
                                    </option>
                                  ))}
                                </select>
                                <Button
                                  size="xs"
                                  variant="primary"
                                  onClick={() => void handleSaveEdit()}
                                >
                                  Save
                                </Button>
                                <Button
                                  size="xs"
                                  variant="secondary"
                                  onClick={() => setEditingTag(null)}
                                >
                                  Cancel
                                </Button>
                              </div>
                              {editError && (
                                <p className="m-0 text-xs text-[var(--x-danger)]">{editError}</p>
                              )}
                            </div>
                          ) : (
                            <>
                              <div className="flex items-center gap-3">
                                <span className="xbm-tag-chip" data-tag-color={tag.colorToken}>
                                  {tag.name}
                                </span>
                                <span className="text-xs text-[var(--x-muted)]">
                                  {count} {count === 1 ? 'bookmark' : 'bookmarks'}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <Button
                                  size="xs"
                                  variant="secondary"
                                  aria-label={`Edit tag ${tag.name}`}
                                  onClick={() => startEdit(tag)}
                                >
                                  Edit
                                </Button>
                                <Button
                                  size="xs"
                                  variant="danger-soft"
                                  aria-label={`Delete tag ${tag.name}`}
                                  onClick={() => setDeletingTag(tag)}
                                >
                                  Delete tag
                                </Button>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </ModalDialog>

      <ConfirmAlertDialog
        opened={deletingTag !== null}
        title="Delete tag?"
        description={
          deletingTag
            ? `Delete "${deletingTag.name}"? It will be removed from ${tagUsageCounts.get(deletingTag.tagId) ?? 0} ${(tagUsageCounts.get(deletingTag.tagId) ?? 0) === 1 ? 'bookmark' : 'bookmarks'}. Your bookmarks won't be deleted.`
            : ''
        }
        confirmLabel="Delete tag"
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeletingTag(null)}
      />
    </>
  );
}
