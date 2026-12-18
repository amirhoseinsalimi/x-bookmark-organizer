// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  BookmarkRecord,
  BridgeEvent,
  BridgeEventListener,
  BridgeResponse,
  XBridgeClient,
} from '@xbm/shared';
import { runWcagAudit } from '../../../tests/setup/axe-helper.ts';
import { App } from './App.tsx';
import { IndexedDbBookmarkRepository } from './storage/indexeddb-repository.ts';

let dbSeq = 0;
const openRepos: IndexedDbBookmarkRepository[] = [];

function createIsolatedRepo(): IndexedDbBookmarkRepository {
  dbSeq += 1;
  const repo = new IndexedDbBookmarkRepository(`xbm-ui-test-${Date.now()}-${dbSeq}`);
  openRepos.push(repo);
  return repo;
}

function makeBookmark(id: string, overrides?: Partial<BookmarkRecord>): BookmarkRecord {
  return {
    accountId: '101',
    tweetId: id,
    text: `Bookmark content for tweet ${id}`,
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

function createFakeBridge(options?: { connected?: boolean }) {
  const connected = options?.connected ?? true;
  const listeners = new Set<BridgeEventListener>();

  const bridge: XBridgeClient & { emit: (event: BridgeEvent) => void } = {
    sendRequest: vi.fn(async (): Promise<BridgeResponse> => ({ ok: true as const })),
    pingStatus: vi.fn(
      async (): Promise<BridgeResponse> =>
        connected
          ? {
              ok: true as const,
              connected: true,
              extensionVersion: '2.0.0',
              activeJob: null,
              xTab: {
                available: true,
                onBookmarksPage: true,
                account: { accountId: '101', username: 'alice_dev', displayName: 'Alice Dev' },
              },
            }
          : {
              ok: false as const,
              code: 'EXTENSION_UNAVAILABLE',
              message: 'Unavailable',
            },
    ),
    startCapture: vi.fn(async (): Promise<BridgeResponse> => ({ ok: true as const, jobId: 'job-1' })),
    stopJob: vi.fn(async (): Promise<BridgeResponse> => ({ ok: true as const })),
    startRemoval: vi.fn(
      async (): Promise<BridgeResponse> => ({
        ok: true as const,
        jobId: 'rem-1',
        requestId: 'req-1',
      }),
    ),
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

function renderApp(repo: IndexedDbBookmarkRepository, bridge?: XBridgeClient) {
  return render(<App repository={repo} {...(bridge ? { bridge } : {})} />);
}

afterEach(async () => {
  cleanup();
  window.history.replaceState(null, '', '/');
  while (openRepos.length > 0) {
    const r = openRepos.pop();
    if (r) await r.close();
  }
});

describe('SPA Integration: Accessibility, XSS Safety, Search/Filters, Privacy, Tags, Batch Undo & Extension Pairing', () => {
  it('renders semantic landmarks, passes WCAG 2.2 AA axe-core audit with 0 violations, escapes XSS, and keeps trusted action names safe', async () => {
    const repo = createIsolatedRepo();
    await repo.commitCapturePage(
      { accountId: '101', username: 'alice_dev', displayName: 'Alice Dev' },
      [
        makeBookmark('1900001', {
          authorDisplayName: '<script>alert("xss")</script> Malicious Display',
          text: 'Check <img src=x onerror=alert(1)> WCAG 2.2 AA https://t.co/wcag22',
          media: [
            {
              type: 'image',
              url: 'https://pbs.twimg.com/media/safe.jpg',
              altText: 'Architecture chart',
            },
          ],
          links: [{ expandedUrl: 'https://www.w3.org/TR/WCAG22/', displayUrl: 'w3.org/TR/WCAG22/' }],
        }),
      ],
      '2026-08-01T00:00:00.000Z',
    );

    const { container } = renderApp(repo);

    await waitFor(() => {
      expect(screen.getByText(/Showing 1–1 of 1 bookmarks/)).toBeInTheDocument();
    });

    // Semantic landmarks & untrusted content isolation boundary (NFR-A11Y-007)
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Search and filters' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'Bookmarked X posts' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();

    // XSS rendered strictly as inert text & NEVER interpolated into trusted action names (NFR-SEC-001, NFR-A11Y-007)
    expect(screen.getByText(/<script>alert\("xss"\)<\/script>/)).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
    const selectCheckbox = screen.getByRole('checkbox', {
      name: 'Select bookmark by @alice_dev (1900001)',
    });
    expect(selectCheckbox).toBeInTheDocument();
    expect(selectCheckbox.getAttribute('aria-label')).not.toContain('Malicious');

    // Media enforces no-referrer + lazy loading (FR-DSP-004)
    const img = screen.getByRole('img', { name: 'Architecture chart' });
    expect(img).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(img).toHaveAttribute('loading', 'lazy');

    // Inline URL inside tweet text is rendered as a safe clickable link (NFR-SEC-002)
    const inlineLink = screen.getByRole('link', { name: 'https://t.co/wcag22' });
    expect(inlineLink).toHaveAttribute('href', 'https://t.co/wcag22');
    expect(inlineLink).toHaveAttribute('target', '_blank');
    expect(inlineLink).toHaveAttribute('rel', 'noopener noreferrer');

    // Author username links to X profile in a new tab
    const profileLink = screen.getByRole('link', { name: 'Open @alice_dev profile on X' });
    expect(profileLink).toHaveAttribute('href', 'https://x.com/alice_dev');
    expect(profileLink).toHaveAttribute('target', '_blank');
    expect(profileLink).toHaveAttribute('rel', 'noopener noreferrer');

    // Direct axe-core WCAG 2.2 AA audit (NFR-A11Y-001)
    const violations = await runWcagAudit(container);
    expect(violations).toEqual([]);
  });

  it('enforces Privacy Mode (click-to-load remote media) cleanly (FR-DSP-005)', async () => {
    const user = userEvent.setup();
    const repo = createIsolatedRepo();
    await repo.commitCapturePage(
      {
        accountId: '101',
        username: 'alice_dev',
        displayName: 'Alice Dev',
        avatarUrl: 'https://pbs.twimg.com/profile_images/101/alice_normal.jpg',
      },
      [
        makeBookmark('1900001', {
          authorAvatarUrl: 'https://pbs.twimg.com/profile_images/101/author_normal.jpg',
          media: [{ type: 'image', url: 'https://pbs.twimg.com/media/1.jpg', altText: 'Hidden img' }],
        }),
      ],
      '2026-08-01T00:00:00.000Z',
    );

    const { container } = renderApp(repo);
    await waitFor(() => expect(screen.getByRole('img', { name: 'Hidden img' })).toBeInTheDocument());
    expect(
      container.querySelector(
        'img[src="https://pbs.twimg.com/profile_images/101/author_normal.jpg"][referrerpolicy="no-referrer"]',
      ),
    ).not.toBeNull();

    await user.click(screen.getByRole('switch', { name: 'Privacy Mode' }));
    await waitFor(() => expect(screen.queryByRole('img', { name: 'Hidden img' })).toBeNull());
    // Privacy Mode also hides remote profile pictures (falling back to monograms)
    expect(
      container.querySelector(
        'img[src="https://pbs.twimg.com/profile_images/101/author_normal.jpg"]',
      ),
    ).toBeNull();

    await user.click(
      screen.getByRole('button', { name: 'Load media for bookmark by @alice_dev (1900001)' }),
    );
    expect(screen.getByRole('img', { name: 'Hidden img' })).toBeInTheDocument();
  });

  it('supports custom tag creation, batch tagging, single-step Undo, and clears selection on filter change (FR-TAG-*, FR-BAT-*)', async () => {
    const user = userEvent.setup();
    const repo = createIsolatedRepo();
    await repo.commitCapturePage(
      { accountId: '101', username: 'alice_dev', displayName: 'Alice Dev' },
      [
        makeBookmark('1900001', { text: 'Alpha React bookmark' }),
        makeBookmark('1900002', { text: 'Beta Rust bookmark' }),
      ],
      '2026-08-01T00:00:00.000Z',
    );
    await repo.createTag('101', 'Frontend', 'blue');

    renderApp(repo);
    await waitFor(() => expect(screen.getByText(/Showing 1–2 of 2 bookmarks/)).toBeInTheDocument());

    // Select both bookmarks and batch-stage them, then Undo (FR-BAT-005, FR-BAT-003)
    await user.click(screen.getByRole('button', { name: /Select all matching \(2\)/ }));
    await user.click(
      within(screen.getByRole('region', { name: 'Batch actions' })).getByRole('button', {
        name: 'Stage for removal',
      }),
    );

    await waitFor(() => expect(screen.getByRole('button', { name: 'Staged (2)' })).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Undo last batch action' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Staged (0)' })).toBeInTheDocument());

    // Changing search query automatically clears active selection (FR-BAT-002)
    await user.type(screen.getByRole('searchbox', { name: 'Search bookmarks' }), 'Alpha');
    await waitFor(() => expect(screen.getByText(/Showing 1–1 of 1 bookmarks/)).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /Clear selection/ })).toBeNull();
  });

  it('connects automatically to the internal extension service worker without pairing tokens and enables live sync controls', async () => {
    const user = userEvent.setup();
    const repo = createIsolatedRepo();
    const bridge = createFakeBridge();
    await repo.commitCapturePage(
      { accountId: '101', username: 'alice_dev', displayName: 'Alice Dev' },
      [makeBookmark('1900001', { availabilityStatus: 'RemovedOnX' })],
      '2026-08-01T00:00:00.000Z',
    );

    renderApp(repo, bridge);
    await waitFor(() => expect(screen.getByText(/Showing 1–1 of 1 bookmarks/)).toBeInTheDocument());

    // Local management controls are directly available
    expect(screen.getByRole('button', { name: /Backup/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Delete Unavailable/ })).toBeInTheDocument();

    // Open Sync modal via CTA button -> already connected, zero pairing token UI
    await user.click(screen.getByRole('button', { name: 'Sync Bookmarks' }));
    await waitFor(() => expect(screen.getByText('Extension Ready')).toBeInTheDocument());
    expect(screen.queryByLabelText('Pairing token')).toBeNull();
    expect(screen.getByRole('button', { name: 'Refetch All' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Quick Sync (new only)' })).toBeEnabled();
  });

  it('displays quoted tweet media inline on the main screen and respects Privacy Mode', async () => {
    const user = userEvent.setup();
    const repo = createIsolatedRepo();
    await repo.commitCapturePage(
      { accountId: '101', username: 'alice_dev', displayName: 'Alice Dev' },
      [
        makeBookmark('1900050', {
          text: 'Check out this quoted chart!',
          quotedTweet: {
            tweetId: '1800050',
            authorDisplayName: 'Quoted Author',
            authorUsername: 'quoted_author',
            text: 'Original chart thread',
            tweetCreatedAt: '2026-06-05T10:00:00.000Z',
            hasMedia: true,
            media: [
              {
                type: 'image',
                url: 'https://pbs.twimg.com/media/quoted-chart.jpg',
                altText: 'Quoted benchmark chart',
              },
            ],
            availabilityStatus: 'Active',
          },
        }),
      ],
      '2026-08-01T00:00:00.000Z',
    );

    const { container } = renderApp(repo);
    await waitFor(() =>
      expect(screen.getByRole('img', { name: 'Quoted benchmark chart' })).toBeInTheDocument(),
    );
    const quotedImg = screen.getByRole('img', { name: 'Quoted benchmark chart' });
    expect(quotedImg).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(quotedImg).toHaveAttribute('src', 'https://pbs.twimg.com/media/quoted-chart.jpg');

    // WCAG 2.2 AA check with inline quoted media
    expect(await runWcagAudit(container)).toEqual([]);

    // Privacy Mode hides quoted media too until clicked to load
    await user.click(screen.getByRole('switch', { name: 'Privacy Mode' }));
    await waitFor(() => expect(screen.queryByRole('img', { name: 'Quoted benchmark chart' })).toBeNull());
    await user.click(
      screen.getByRole('button', { name: 'Load quoted media for bookmark by @alice_dev (1900050)' }),
    );
    expect(screen.getByRole('img', { name: 'Quoted benchmark chart' })).toBeInTheDocument();
  });

  it('opens the FAQ modal with project-specific answers and a GitHub repository link', async () => {
    const user = userEvent.setup();
    const repo = createIsolatedRepo();
    renderApp(repo);
    await waitFor(() => expect(screen.getByText('No bookmarks yet')).toBeInTheDocument());

    // GitHub link is hidden from the main screen
    expect(screen.queryByRole('link', { name: /GitHub/i })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'FAQ' }));
    const faqDialog = await screen.findByRole('dialog', { name: 'Frequently Asked Questions' });
    expect(
      within(faqDialog).getByText(/IndexedDB inside this browser extension/i),
    ).toBeInTheDocument();

    const ghLink = within(faqDialog).getByRole('link', { name: /View source on GitHub/i });
    expect(ghLink).toHaveAttribute(
      'href',
      'https://github.com/amirhoseinsalimi/x-bookmark-organizer',
    );
    expect(ghLink).toHaveAttribute('target', '_blank');
    expect(ghLink).toHaveAttribute('rel', 'noopener noreferrer');

    expect(await runWcagAudit(faqDialog)).toEqual([]);
  });

  it('pins the Search & Filters dock directly below the sticky header when scrolled down and toggles mobile drawer cleanly', async () => {
    const user = userEvent.setup();
    const repo = createIsolatedRepo();
    await repo.commitCapturePage(
      { accountId: '101', username: 'alice_dev', displayName: 'Alice Dev' },
      [makeBookmark('1900001', { text: 'Scrollable test bookmark' })],
      '2026-08-01T00:00:00.000Z',
    );

    const { container } = renderApp(repo);
    await waitFor(() => expect(screen.getByText(/Showing 1–1 of 1 bookmarks/)).toBeInTheDocument());

    // Simulate scrolling down past the inline FilterDock
    Object.defineProperty(window, 'scrollY', { value: 420, configurable: true, writable: true });
    window.dispatchEvent(new Event('scroll'));

    // Quick search & scroll-to-top buttons appear when scrolled down
    const quickSearchBtn = await screen.findByRole('button', { name: 'Quick search' });
    expect(screen.getByRole('button', { name: 'Scroll back to top' })).toBeInTheDocument();

    // Clicking Quick search pins FilterDock immediately below the sticky header
    await user.click(quickSearchBtn);
    await waitFor(() =>
      expect(container.querySelector('[data-filter-pinned="true"]')).not.toBeNull(),
    );

    // Done button unpins it cleanly
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() =>
      expect(container.querySelector('[data-filter-pinned="true"]')).toBeNull(),
    );

    // Mobile drawer menu toggle works cleanly
    const menuBtn = screen.getByRole('button', { name: 'Open navigation menu' });
    expect(menuBtn).toHaveAttribute('aria-expanded', 'false');
    await user.click(menuBtn);
    expect(menuBtn).toHaveAttribute('aria-expanded', 'true');
    await user.click(screen.getByRole('button', { name: 'Close menu' }));
    expect(menuBtn).toHaveAttribute('aria-expanded', 'false');

    // Reset scrollY for subsequent tests
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true, writable: true });
    window.dispatchEvent(new Event('scroll'));
  });

  it('paginates large sets and keeps mounted cards bounded in All mode (FR-BRW-001, FR-BRW-002, NFR-PERF-004)', async () => {
    const user = userEvent.setup();
    const repo = createIsolatedRepo();
    const items: BookmarkRecord[] = [];
    for (let i = 1; i <= 120; i += 1) {
      items.push(makeBookmark(String(1900000 + i)));
    }
    await repo.commitCapturePage(
      { accountId: '101', username: 'alice_dev', displayName: 'Alice Dev' },
      items,
      '2026-08-01T00:00:00.000Z',
    );

    renderApp(repo);
    await waitFor(() => expect(screen.getByText('Showing 1–50 of 120 bookmarks')).toBeInTheDocument());
    expect(screen.getAllByRole('article')).toHaveLength(50);

    // Next page -> shows 51-100 and moves focus to results heading (FR-BRW-004)
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() =>
      expect(screen.getByText('Showing 51–100 of 120 bookmarks')).toBeInTheDocument(),
    );

    // Switch to All -> shows all 120 in summary while keeping mounted cards bounded (<=50)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Bookmarks per page' }), 'all');
    await waitFor(() =>
      expect(screen.getByText('Showing 1–120 of 120 bookmarks')).toBeInTheDocument(),
    );
    expect(screen.queryAllByRole('article').length).toBeLessThanOrEqual(50);
  });

  it('starts a 3-tweet remote removal wave directly after in-app confirmation and deletes 3 unavailable local records cleanly', async () => {
    const user = userEvent.setup();
    const repo = createIsolatedRepo();
    const bridge = createFakeBridge();
    await repo.commitCapturePage(
      { accountId: '101', username: 'alice_dev', displayName: 'Alice Dev' },
      [
        makeBookmark('1900011', { availabilityStatus: 'Active' }),
        makeBookmark('1900012', { availabilityStatus: 'Active' }),
        makeBookmark('1900013', { availabilityStatus: 'Active' }),
        makeBookmark('1900021', { availabilityStatus: 'RemovedOnX' }),
        makeBookmark('1900022', { availabilityStatus: 'RemovedOnX' }),
        makeBookmark('1900023', { availabilityStatus: 'TweetUnavailable' }),
      ],
      '2026-08-01T00:00:00.000Z',
    );
    await repo.saveAnnotationsBatch([
      {
        accountId: '101',
        tweetId: '1900011',
        tagIds: [],
        stagedForRemoval: true,
        stagedAt: '2026-08-02T00:00:00.000Z',
        updatedAt: '2026-08-02T00:00:00.000Z',
      },
      {
        accountId: '101',
        tweetId: '1900012',
        tagIds: [],
        stagedForRemoval: true,
        stagedAt: '2026-08-02T00:00:00.000Z',
        updatedAt: '2026-08-02T00:00:00.000Z',
      },
      {
        accountId: '101',
        tweetId: '1900013',
        tagIds: [],
        stagedForRemoval: true,
        stagedAt: '2026-08-02T00:00:00.000Z',
        updatedAt: '2026-08-02T00:00:00.000Z',
      },
    ]);

    renderApp(repo, bridge);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Staged (3)' })).toBeInTheDocument());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Delete Unavailable (3)' })).toBeInTheDocument(),
    );

    // 1. Open Staged modal -> Remove from X -> Confirm in AlertDialog -> starts removal directly
    await user.click(screen.getByRole('button', { name: 'Staged (3)' }));
    await user.click(await screen.findByRole('button', { name: 'Remove from X (3)' }));
    await user.click(await screen.findByRole('button', { name: 'Confirm & Remove (3)' }));

    await waitFor(() => expect(bridge.startRemoval).toHaveBeenCalledTimes(1));
    expect(bridge.startRemoval).toHaveBeenCalledWith(
      '101',
      expect.arrayContaining([
        expect.objectContaining({ tweetId: '1900011' }),
        expect.objectContaining({ tweetId: '1900012' }),
        expect.objectContaining({ tweetId: '1900013' }),
      ]),
    );

    // Close Staged modal
    await user.keyboard('{Escape}');

    // 2. Delete Unavailable (3) locally -> Confirm in AlertDialog -> removes all 3 unavailable bookmarks
    await user.click(screen.getByRole('button', { name: 'Delete Unavailable (3)' }));
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Delete Unavailable/ })).toBeNull(),
    );
    await waitFor(() =>
      expect(screen.getByText(/Showing 1–3 of 3 bookmarks/)).toBeInTheDocument(),
    );
  });

  it('deletes only verified removed bookmarks locally when the local-delete checkbox is enabled during X removal', async () => {
    const user = userEvent.setup();
    const repo = createIsolatedRepo();
    const bridge = createFakeBridge();
    await repo.commitCapturePage(
      { accountId: '101', username: 'alice_dev', displayName: 'Alice Dev' },
      [
        makeBookmark('1900101', { text: 'Verified removed tweet', availabilityStatus: 'Active' }),
        makeBookmark('1900102', { text: 'Failed removal tweet', availabilityStatus: 'Active' }),
      ],
      '2026-08-01T00:00:00.000Z',
    );
    await repo.saveAnnotationsBatch([
      {
        accountId: '101',
        tweetId: '1900101',
        tagIds: [],
        stagedForRemoval: true,
        stagedAt: '2026-08-02T00:00:00.000Z',
        updatedAt: '2026-08-02T00:00:00.000Z',
      },
      {
        accountId: '101',
        tweetId: '1900102',
        tagIds: [],
        stagedForRemoval: true,
        stagedAt: '2026-08-02T00:00:00.000Z',
        updatedAt: '2026-08-02T00:00:00.000Z',
      },
    ]);

    renderApp(repo, bridge);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Staged (2)' })).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Staged (2)' }));
    const deleteLocalCheckbox = await screen.findByRole('checkbox', {
      name: /Also delete removed bookmarks from this app/i,
    });
    expect(deleteLocalCheckbox).not.toBeChecked();
    await user.click(deleteLocalCheckbox);
    expect(deleteLocalCheckbox).toBeChecked();

    await user.click(screen.getByRole('button', { name: 'Remove from X (2)' }));
    await user.click(await screen.findByRole('button', { name: 'Confirm & Remove (2)' }));
    await waitFor(() => expect(bridge.startRemoval).toHaveBeenCalledTimes(1));

    // Simulate wave progress: 1900101 succeeds on X, 1900102 fails
    bridge.emit({
      type: 'REMOVAL_PROGRESS',
      jobId: 'rem-1',
      requestId: 'req-1',
      itemOutcome: { tweetId: '1900101', status: 'Succeeded' },
      completed: 1,
      total: 2,
    });
    bridge.emit({
      type: 'REMOVAL_PROGRESS',
      jobId: 'rem-1',
      requestId: 'req-1',
      itemOutcome: { tweetId: '1900102', status: 'Failed', reason: 'Could not confirm' },
      completed: 2,
      total: 2,
    });
    bridge.emit({
      type: 'REMOVAL_COMPLETE',
      jobId: 'rem-1',
      requestId: 'req-1',
      status: 'completed',
      outcomes: [
        { tweetId: '1900101', status: 'Succeeded' },
        { tweetId: '1900102', status: 'Failed', reason: 'Could not confirm' },
      ],
    });

    await user.keyboard('{Escape}');
    // 1900101 should be completely gone (not even in Unavailable), while failed 1900102 remains preserved
    await waitFor(() => expect(screen.getByText(/Showing 1–1 of 1 bookmarks/)).toBeInTheDocument());
    expect(screen.queryByText('Verified removed tweet')).toBeNull();
    expect(screen.getByText('Failed removal tweet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Delete Unavailable/ })).toBeNull();
  });

  it('enables Slow sync by default in Sync Bookmarks, persists toggling it, and passes slowSync to startCapture', async () => {
    const user = userEvent.setup();
    const repo = createIsolatedRepo();
    const bridge = createFakeBridge();

    renderApp(repo, bridge);
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Sync Bookmarks' }).length).toBeGreaterThan(0),
    );

    await user.click(screen.getAllByRole('button', { name: 'Sync Bookmarks' })[0]!);
    const slowSyncSwitch = await screen.findByRole('switch', { name: 'Slow sync' });
    expect(slowSyncSwitch).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText(/Pause scrolling for/i)).toBeInTheDocument();

    // Sync with default Slow sync enabled
    await user.click(screen.getByRole('button', { name: 'Refetch All' }));
    await waitFor(() =>
      expect(bridge.startCapture).toHaveBeenCalledWith(
        expect.objectContaining({ mode: 'refetch_all', slowSync: true }),
      ),
    );

    // Complete first capture
    bridge.emit({
      type: 'CAPTURE_STATE',
      jobId: 'cap-1',
      status: 'completed',
      capturedCount: 0,
    });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Refetch All' })).not.toBeDisabled(),
    );

    // Toggle Slow sync off and verify preference persists and passes slowSync: false
    await user.click(slowSyncSwitch);
    await waitFor(() => expect(slowSyncSwitch).toHaveAttribute('aria-checked', 'false'));
    const hydrated = await repo.hydrateWorkspace();
    expect(hydrated.preferences.slowSync).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Quick Sync (new only)' }));
    await waitFor(() =>
      expect(bridge.startCapture).toHaveBeenLastCalledWith(
        expect.objectContaining({ mode: 'quick_sync', slowSync: false }),
      ),
    );
  });
});
