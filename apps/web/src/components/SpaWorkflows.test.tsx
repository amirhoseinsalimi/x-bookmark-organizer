// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  BookmarkRecord,
  BridgeEvent,
  BridgeEventListener,
  BridgeResponse,
  XBridgeClient,
} from '@xbm/shared';
import { MAX_IMPORT_BYTES } from '@xbm/shared';
import { runWcagAudit } from '../../../../tests/setup/axe-helper.ts';
import { App } from '../App.tsx';
import { APP_VERSION } from '../version.ts';
import { IndexedDbBookmarkRepository } from '../storage/indexeddb-repository.ts';

let dbSeq = 0;
const openRepos: IndexedDbBookmarkRepository[] = [];

function createIsolatedRepo(): IndexedDbBookmarkRepository {
  dbSeq += 1;
  const repo = new IndexedDbBookmarkRepository(`xbm-wf-test-${Date.now()}-${dbSeq}`);
  openRepos.push(repo);
  return repo;
}

function makeBookmark(id: string, overrides?: Partial<BookmarkRecord>): BookmarkRecord {
  return {
    accountId: '101',
    tweetId: id,
    text: `Workflow bookmark ${id}`,
    authorId: '500',
    authorDisplayName: 'Alice Dev',
    authorUsername: 'alice_dev',
    tweetCreatedAt: '2026-06-10T10:00:00.000Z',
    bookmarkedAt: null,
    firstCapturedAt: '2026-07-01T10:00:00.000Z',
    lastSeenOnXAt: '2026-07-01T10:00:00.000Z',
    bookmarkOrderIndex: Number(id),
    media: [],
    links: [],
    availabilityStatus: 'Active',
    ...overrides,
  };
}

function createMockBridge(options?: {
  initialToken?: string | null;
  startCaptureResponse?: BridgeResponse;
}) {
  let token: string | null = options?.initialToken ?? null;
  const listeners = new Set<BridgeEventListener>();

  const bridge: XBridgeClient & { emit: (event: BridgeEvent) => void } = {
    getPairingToken: () => token,
    setPairingToken: (t) => {
      token = t;
    },
    sendRequest: vi.fn(async (): Promise<BridgeResponse> => ({ ok: true as const })),
    pingStatus: vi.fn(
      async (): Promise<BridgeResponse> => ({
        ok: true as const,
        connected: true,
        extensionVersion: '1.0.0',
        activeJob: null,
        xTab: {
          available: true,
          onBookmarksPage: true,
          account: { accountId: '101', username: 'alice_dev', displayName: 'Alice Dev' },
        },
      }),
    ),
    startCapture: vi.fn(
      async (): Promise<BridgeResponse> =>
        options?.startCaptureResponse ?? { ok: true as const, jobId: 'job-1' },
    ),
    stopJob: vi.fn(async (): Promise<BridgeResponse> => ({ ok: true as const })),
    proposeRemoval: vi.fn(
      async (): Promise<BridgeResponse> => ({
        ok: true as const,
        requestId: 'req-wave-1',
        expiresAt: Date.now() + 300_000,
      }),
    ),
    cancelProposal: vi.fn(async (): Promise<BridgeResponse> => ({ ok: true as const })),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit: (event) => {
      for (const l of listeners) l(event);
    },
  };
  return bridge;
}

function renderApp(
  repo: IndexedDbBookmarkRepository,
  bridge?: XBridgeClient,
  colorScheme: 'light' | 'dark' = 'light',
) {
  document.documentElement.setAttribute('data-theme', colorScheme);
  document.documentElement.classList.toggle('dark', colorScheme === 'dark');
  return render(<App repository={repo} {...(bridge ? { bridge } : {})} />);
}

afterEach(() => {
  cleanup();
  for (const r of openRepos.splice(0)) {
    r.close();
  }
  window.history.replaceState(null, '', '/');
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.classList.remove('dark');
});

describe('SPA Workflows: Tags, Batch Actions, Backup/Import, Staging, Infinite Scroll, Dark Mode A11y & Error Recovery', () => {
  it('supports TagManagerModal CRUD, 0 initial tags, case-insensitive duplicate guard, and delete cascade confirmation (FR-TAG-001..004)', async () => {
    const user = userEvent.setup();
    const repo = createIsolatedRepo();
    const bridge = createMockBridge({ initialToken: 'a'.repeat(64) });
    await repo.commitCapturePage(
      { accountId: '101', username: 'alice_dev', displayName: 'Alice Dev' },
      [makeBookmark('1900001')],
      '2026-08-01T00:00:00.000Z',
    );

    renderApp(repo, bridge);
    await waitFor(() => expect(screen.getByText(/Showing 1–1 of 1 bookmarks/)).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Manage Tags' }));
    expect(await screen.findByText(/No tags yet/i)).toBeInTheDocument();

    // Background #app-root must be marked inert while modal is open (NFR-A11Y-005, QA M-02)
    expect(document.getElementById('app-root')).toHaveAttribute('inert');

    // Create a tag
    const tagDialog = screen.getByRole('dialog');
    const input = within(tagDialog).getByLabelText('New tag name');
    await user.type(input, 'Systems');
    await user.click(within(tagDialog).getByRole('button', { name: 'Create tag' }));
    expect(await within(tagDialog).findByText('Systems')).toBeInTheDocument();

    // Case-insensitive duplicate is rejected cleanly
    await user.type(input, 'systems');
    await user.click(screen.getByRole('button', { name: 'Create tag' }));
    expect(await screen.findByText(/already exists/i)).toBeInTheDocument();

    // Delete tag requires ConfirmAlertDialog showing usage count
    await user.click(screen.getByRole('button', { name: 'Delete tag Systems' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/Delete "Systems"\?/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Delete tag' }));
    await waitFor(() => expect(screen.getByText(/No tags yet/i)).toBeInTheDocument());
  });

  it('supports batch tag removal across 30 selected bookmarks with single-step Undo (FR-BAT-003..004)', async () => {
    const user = userEvent.setup();
    const repo = createIsolatedRepo();
    const items = Array.from({ length: 30 }, (_, idx) => makeBookmark(String(1900000 + idx)));
    await repo.commitCapturePage(
      { accountId: '101', username: 'alice_dev', displayName: 'Alice Dev' },
      items,
      '2026-08-01T00:00:00.000Z',
    );
    const tag = await repo.createTag('101', 'Reading', 'blue');

    renderApp(repo);
    await waitFor(() => expect(screen.getByText(/Showing 1–30 of 30 bookmarks/)).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: /Select all matching \(30\)/ }));
    const batchRegion = screen.getByRole('region', { name: 'Batch actions' });
    await user.selectOptions(
      within(batchRegion).getByRole('combobox', { name: 'Choose tag for batch action' }),
      tag.tagId,
    );
    const removeTagBtn = within(batchRegion).getByRole('button', { name: 'Remove tag' });
    expect(removeTagBtn).toBeEnabled();
    await user.click(removeTagBtn);
    expect(
      await within(batchRegion).findByRole('button', { name: 'Undo last batch action' }),
    ).toBeInTheDocument();
  });

  it('rejects >50 MB files before reading, surfaces malformed JSON errors, and handles StagedRemovalView Wave 1 + manual unbookmark links', async () => {
    const user = userEvent.setup();
    const repo = createIsolatedRepo();
    const bridge = createMockBridge({ initialToken: 'a'.repeat(64) });
    await repo.commitCapturePage(
      { accountId: '101', username: 'alice_dev', displayName: 'Alice Dev' },
      [makeBookmark('1900001', { text: 'Stage target tweet' })],
      '2026-08-01T00:00:00.000Z',
    );

    renderApp(repo, bridge);
    await waitFor(() => expect(screen.getByText(/Showing 1–1 of 1 bookmarks/)).toBeInTheDocument());

    // Open Backup & Restore modal
    await user.click(screen.getByRole('button', { name: /Backup/ }));
    const fileInput = await screen.findByLabelText('Choose JSON backup file');

    // Oversized (>50 MB) file rejected BEFORE reading text
    const oversizedFile = new File(['{}'], 'huge.json', { type: 'application/json' });
    Object.defineProperty(oversizedFile, 'size', { value: MAX_IMPORT_BYTES + 10 });
    const textSpy = vi.fn(async () => '{}');
    Object.defineProperty(oversizedFile, 'text', { value: textSpy });
    fireEvent.change(fileInput, { target: { files: [oversizedFile] } });
    expect(await screen.findByText(/exceeds maximum allowed size/i)).toBeInTheDocument();
    expect(textSpy).not.toHaveBeenCalled();

    // Malformed JSON shows alert without crashing
    const badJsonFile = new File(['{bad json'], 'broken.json', { type: 'application/json' });
    Object.defineProperty(badJsonFile, 'text', { value: async () => '{bad json' });
    fireEvent.change(fileInput, { target: { files: [badJsonFile] } });
    expect(await screen.findByText(/not valid JSON/i)).toBeInTheDocument();

    // Close Backup modal, stage bookmark, open Staged Removal view -> verify Wave 1 + Open on X link
    await user.keyboard('{Escape}');
    await user.click(
      screen.getByRole('button', { name: /Stage bookmark by @alice_dev \(1900001\)/ }),
    );
    await user.click(screen.getByRole('button', { name: 'Staged (1)' }));

    const stagedDialog = await screen.findByRole('dialog');
    expect(within(stagedDialog).getByRole('link', { name: 'Open on X' })).toHaveAttribute(
      'href',
      'https://x.com/alice_dev/status/1900001',
    );
    await user.click(within(stagedDialog).getByRole('button', { name: 'Remove from X (1)' }));
    const confirmDialog = await screen.findByRole('alertdialog');
    expect(within(confirmDialog).getByText(/will not be deleted/i)).toBeInTheDocument();
    await user.click(within(confirmDialog).getByRole('button', { name: 'Continue (1)' }));
    expect(bridge.proposeRemoval).toHaveBeenCalledTimes(1);
  });

  it('moves focus to summary heading on explicit page click without stealing focus when typing search from Page 2 (FR-BRW-004, QA M-03)', async () => {
    const user = userEvent.setup();
    const repo = createIsolatedRepo();
    const items = Array.from({ length: 65 }, (_, i) =>
      makeBookmark(String(1900000 + i), { text: i === 0 ? 'UniqueNeedle' : `Item ${i}` }),
    );
    await repo.commitCapturePage(
      { accountId: '101', username: 'alice_dev', displayName: 'Alice Dev' },
      items,
      '2026-08-01T00:00:00.000Z',
    );

    renderApp(repo);
    await waitFor(() => expect(screen.getByText('Showing 1–50 of 65 bookmarks')).toBeInTheDocument());

    // Click Next page -> focus moves to summary heading
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(screen.getByText('Showing 51–65 of 65 bookmarks')).toBeInTheDocument());
    expect(screen.getByRole('heading', { level: 2, name: /Showing 51–65/ })).toHaveFocus();

    // Now focus search input from Page 2 and type -> page resets to 1, search input KEEPS focus!
    const searchBox = screen.getByRole('searchbox', { name: 'Search bookmarks' });
    await user.click(searchBox);
    await user.type(searchBox, 'UniqueNeedle');
    await waitFor(() => expect(screen.getByText('Showing 1–1 of 1 bookmarks')).toBeInTheDocument());
    expect(searchBox).toHaveFocus();

    // Switch to Infinite Scroll mode -> Load more button appears cleanly
    await user.clear(searchBox);
    await user.selectOptions(screen.getByLabelText('Browsing mode'), 'infinite');
    expect(await screen.findByRole('button', { name: /Load more \(15 remaining\)/ })).toBeInTheDocument();
  });

  it('surfaces Account Mismatch confirmation dialog (FR-STO-004), QuotaExceededError alert (NFR-REL-002), and passes Dark Mode + Empty State WCAG 2.2 AA axe-core audits', async () => {
    const user = userEvent.setup();
    const repo = createIsolatedRepo();
    const bridge = createMockBridge({
      initialToken: 'a'.repeat(64),
      startCaptureResponse: {
        ok: false,
        code: 'ACCOUNT_MISMATCH',
        message: 'Active X tab belongs to @other_dev.',
        detectedAccount: { accountId: '202', username: 'other_dev', displayName: 'Other Dev' },
      },
    });

    const { container } = renderApp(repo, bridge, 'dark');
    await waitFor(() => expect(screen.getByText('No bookmarks yet')).toBeInTheDocument());

    // Dark-mode empty-state WCAG 2.2 AA audit
    const darkAudit = await runWcagAudit(container);
    expect(darkAudit).toEqual([]);

    // Trigger capture -> ACCOUNT_MISMATCH opens ConfirmAlertDialog
    await user.click(screen.getByRole('button', { name: 'Sync & Extension' }));
    await user.click(await screen.findByRole('button', { name: 'Refetch All' }));

    const mismatchDialog = await screen.findByRole('alertdialog');
    expect(within(mismatchDialog).getByText(/Different X account detected/i)).toBeInTheDocument();
    await user.click(within(mismatchDialog).getByRole('button', { name: 'Switch account' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());

    // Simulate QuotaExceededError on repository mutation -> surfaced cleanly via role="alert"
    vi.spyOn(repo, 'savePreferences').mockRejectedValueOnce(
      Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' }),
    );
    await user.click(screen.getByLabelText('Privacy Mode'));
    await waitFor(() =>
      expect(screen.getAllByText(/Browser storage quota exceeded/i).length).toBeGreaterThanOrEqual(
        1,
      ),
    );
  });

  it('uses custom non-native calendar DatePickers and expanded top FilterDock tag pills', async () => {
    const user = userEvent.setup();
    const repo = createIsolatedRepo();
    await repo.commitCapturePage(
      { accountId: '101', username: 'alice_dev', displayName: 'Alice Dev' },
      [
        makeBookmark('1900001', { tweetCreatedAt: '2026-06-10T10:00:00.000Z', text: 'June post' }),
        makeBookmark('1900002', { tweetCreatedAt: '2026-08-15T10:00:00.000Z', text: 'August post' }),
      ],
      '2026-08-20T00:00:00.000Z',
    );
    const createdTag = await repo.createTag('101', 'Design', 'violet');
    await repo.saveAnnotationsBatch([
      {
        accountId: '101',
        tweetId: '1900001',
        tagIds: [createdTag.tagId],
        stagedForRemoval: false,
        stagedAt: null,
        updatedAt: '2026-08-20T00:00:00.000Z',
      },
    ]);

    const { container } = renderApp(repo);
    await waitFor(() => expect(screen.getByText(/Showing 1–2 of 2 bookmarks/)).toBeInTheDocument());

    // Zero native HTML date inputs in the expanded filter dock
    expect(container.querySelector('input[type="date"]')).toBeNull();

    // Custom DatePicker opens interactive calendar popover
    await user.click(screen.getByRole('button', { name: 'From date' }));
    expect(await screen.findByRole('grid')).toBeInTheDocument();
    await user.keyboard('{Escape}');

    // Expanded top tag pills filter directly without opening a dropdown
    const filterDock = screen.getByRole('complementary', { name: 'Search and filters' });
    await user.click(within(filterDock).getByRole('button', { name: /Design/ }));
    await waitFor(() => expect(screen.getByText(/Showing 1–1 of 1 bookmarks/)).toBeInTheDocument());
    expect(screen.getByText('June post')).toBeInTheDocument();
  });

  it('shows sync loading indicators in both the Sync modal and main screen while importing bookmarks', async () => {
    const user = userEvent.setup();
    const repo = createIsolatedRepo();
    const bridge = createMockBridge({ initialToken: 'a'.repeat(64) });
    await repo.commitCapturePage(
      { accountId: '101', username: 'alice_dev', displayName: 'Alice Dev' },
      [makeBookmark('1900001')],
      '2026-08-01T00:00:00.000Z',
    );

    renderApp(repo, bridge);
    await waitFor(() => expect(screen.getByText(/Showing 1–1 of 1 bookmarks/)).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Sync & Extension' }));
    await user.click(await screen.findByRole('button', { name: 'Refetch All' }));

    // Active loading indicator inside Sync modal & visible App + Extension version badges
    const syncDialog = screen.getByRole('dialog');
    expect(within(syncDialog).getByText(`App v${APP_VERSION}`)).toBeInTheDocument();
    expect(within(syncDialog).getByText('Extension v1.0.0')).toBeInTheDocument();
    expect(await within(syncDialog).findByText(/Syncing bookmarks…/)).toBeInTheDocument();

    // Active loading indicator on the main screen as well
    expect(screen.getByText(/Syncing bookmarks from X…/)).toBeInTheDocument();

    // Close modal -> main screen loading indicator stays visible until capture completes
    await user.keyboard('{Escape}');
    expect(screen.getByText(/Syncing bookmarks from X…/)).toBeInTheDocument();

    // Emit completion -> main screen loading indicator disappears
    bridge.emit({
      type: 'CAPTURE_STATE',
      jobId: 'job-1',
      status: 'completed',
      capturedCount: 1,
      suspectedCeiling: false,
    });
    await waitFor(() => expect(screen.queryByText(/Syncing bookmarks from X…/)).toBeNull());
  });

  it('filters tags with live search inside the Assign tags dropdown', async () => {
    const user = userEvent.setup();
    const repo = createIsolatedRepo();
    await repo.commitCapturePage(
      { accountId: '101', username: 'alice_dev', displayName: 'Alice Dev' },
      [makeBookmark('1900001', { text: 'Tag search target' })],
      '2026-08-01T00:00:00.000Z',
    );
    await repo.createTag('101', 'business', 'green');
    await repo.createTag('101', 'career', 'teal');
    await repo.createTag('101', 'data-science', 'purple');

    renderApp(repo);
    await waitFor(() => expect(screen.getByText(/Showing 1–1 of 1 bookmarks/)).toBeInTheDocument());

    await user.click(
      screen.getByRole('button', { name: /Edit tags for bookmark by @alice_dev \(1900001\)/ }),
    );
    const searchInput = await screen.findByRole('searchbox', { name: 'Search tags' });
    expect(screen.getByLabelText('business')).toBeInTheDocument();
    expect(screen.getByLabelText('data-science')).toBeInTheDocument();

    // Filter down to data-science
    await user.type(searchInput, 'data');
    expect(screen.getByLabelText('data-science')).toBeInTheDocument();
    expect(screen.queryByLabelText('business')).toBeNull();
    expect(screen.queryByLabelText('career')).toBeNull();

    // Clear search -> all tags return
    await user.click(screen.getByRole('button', { name: 'Clear tag search' }));
    expect(screen.getByLabelText('business')).toBeInTheDocument();

    // Non-matching query offers quick create & assign
    await user.type(searchInput, 'networking');
    expect(screen.getByText(/No tags match/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Create .networking. and assign/ }));
    await waitFor(() => expect(screen.getByLabelText('networking')).toBeChecked());
  });

  it('adds clicked #hashtags in tweets to the top search box and filters bookmarks', async () => {
    const user = userEvent.setup();
    const repo = createIsolatedRepo();
    await repo.commitCapturePage(
      { accountId: '101', username: 'alice_dev', displayName: 'Alice Dev' },
      [
        makeBookmark('1900001', { text: 'Deep dive into #TypeScript and #Compilers' }),
        makeBookmark('1900002', { text: 'Cooking pasta tonight #Food' }),
      ],
      '2026-08-01T00:00:00.000Z',
    );

    renderApp(repo);
    await waitFor(() => expect(screen.getByText(/Showing 1–2 of 2 bookmarks/)).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: '#TypeScript' }));
    const searchBox = screen.getByRole('searchbox', { name: 'Search bookmarks' });
    expect(searchBox).toHaveValue('#TypeScript');
    await waitFor(() => expect(screen.getByText(/Showing 1–1 of 1 bookmarks/)).toBeInTheDocument());
    expect(screen.queryByText(/Cooking pasta/)).toBeNull();

    // Clicking another hashtag appends it as plain text
    await user.click(screen.getByRole('button', { name: '#Compilers' }));
    expect(searchBox).toHaveValue('#TypeScript #Compilers');
  });

  it('supports Vim/X keyboard shortcuts (?, j/k, x, d, t, p, f, and g-chords) without hijacking typing', async () => {
    const user = userEvent.setup();
    const repo = createIsolatedRepo();
    await repo.commitCapturePage(
      { accountId: '101', username: 'alice_dev', displayName: 'Alice Dev' },
      [
        makeBookmark('1900001', { text: 'First shortcut tweet' }),
        makeBookmark('1900002', { text: 'Second shortcut tweet' }),
      ],
      '2026-08-01T00:00:00.000Z',
    );
    await repo.createTag('101', 'vim', 'blue');

    const { container } = renderApp(repo);
    await waitFor(() => expect(screen.getByText(/Showing 1–2 of 2 bookmarks/)).toBeInTheDocument());

    // ? opens Keyboard Shortcuts modal, ? again closes it
    await user.keyboard('?');
    expect(await screen.findByRole('dialog', { name: 'Keyboard Shortcuts' })).toBeInTheDocument();
    await user.keyboard('?');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // j focuses first post, j again focuses second post, k moves back to first
    await user.keyboard('j');
    expect(container.querySelector('[data-tweet-id="1900001"]')).toHaveAttribute(
      'data-keyboard-focused',
      'true',
    );
    await user.keyboard('j');
    expect(container.querySelector('[data-tweet-id="1900002"]')).toHaveAttribute(
      'data-keyboard-focused',
      'true',
    );
    await user.keyboard('k');
    expect(container.querySelector('[data-tweet-id="1900001"]')).toHaveAttribute(
      'data-keyboard-focused',
      'true',
    );

    // x selects focused bookmark, d stages it for removal
    await user.keyboard('x');
    expect(container.querySelector('[data-tweet-id="1900001"]')).toHaveAttribute(
      'data-selected',
      'true',
    );
    await user.keyboard('d');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Staged (1)' })).toBeInTheDocument());

    // t opens Assign tags popover for the focused bookmark
    await user.keyboard('t');
    expect(await screen.findByRole('searchbox', { name: 'Search tags' })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    // p toggles Privacy Mode
    const privacySwitch = screen.getByRole('switch', { name: 'Privacy Mode' });
    expect(privacySwitch).toHaveAttribute('aria-checked', 'false');
    await user.keyboard('p');
    await waitFor(() => expect(privacySwitch).toHaveAttribute('aria-checked', 'true'));

    // Shift+T cycles theme (Auto -> Light -> Dark)
    const lightBtn = screen.getByRole('button', { name: 'light' });
    expect(lightBtn).toHaveAttribute('aria-pressed', 'false');
    await user.keyboard('{Shift>}T{/Shift}');
    await waitFor(() => expect(lightBtn).toHaveAttribute('aria-pressed', 'true'));
    const darkBtn = screen.getByRole('button', { name: 'dark' });
    await user.keyboard('{Shift>}T{/Shift}');
    await waitFor(() => expect(darkBtn).toHaveAttribute('aria-pressed', 'true'));

    // g then s opens Staged for Removal modal
    await user.keyboard('gs');
    expect(await screen.findByRole('dialog', { name: /Staged for Removal/ })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    // Shortcuts do NOT fire while typing in search input
    const searchBox = screen.getByRole('searchbox', { name: 'Search bookmarks' });
    await user.click(searchBox);
    await user.type(searchBox, 'jp?');
    expect(searchBox).toHaveValue('jp?');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
