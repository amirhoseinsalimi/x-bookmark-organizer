import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { parseAndValidateBackupJson, type BookmarkRecord } from '@xbm/shared';
import {
  IndexedDbBookmarkRepository,
  isBackupStale,
  normalizeStorageError,
} from './indexeddb-repository.ts';

let seq = 0;
const reposToClose: IndexedDbBookmarkRepository[] = [];

function createTestRepo(): { repo: IndexedDbBookmarkRepository; dbName: string } {
  seq += 1;
  const dbName = `xbm-test-db-${Date.now()}-${seq}`;
  const repo = new IndexedDbBookmarkRepository(dbName);
  reposToClose.push(repo);
  return { repo, dbName };
}

function makeBookmark(accountId: string, tweetId: string, overrides?: Partial<BookmarkRecord>): BookmarkRecord {
  return {
    accountId,
    tweetId,
    text: `Tweet ${tweetId}`,
    authorId: '500',
    authorDisplayName: 'Alice',
    authorUsername: 'alice',
    tweetCreatedAt: '2026-06-01T00:00:00.000Z',
    bookmarkedAt: null,
    firstCapturedAt: '2026-07-01T00:00:00.000Z',
    lastSeenOnXAt: '2026-07-01T00:00:00.000Z',
    bookmarkOrderIndex: Number(tweetId),
    media: [],
    links: [],
    availabilityStatus: 'Active',
    ...overrides,
  };
}

afterEach(async () => {
  while (reposToClose.length > 0) {
    const repo = reposToClose.pop();
    if (repo) {
      await repo.close();
    }
  }
});

describe('IndexedDbBookmarkRepository (CON-003, DAT-001..007, FR-STO-001..007, FR-CAP-005..007)', () => {
  it('persists bookmarks, tags, and annotations across DB close/reopen and isolates accounts', async () => {
    const { repo, dbName } = createTestRepo();
    await repo.commitCapturePage(
      { accountId: '101', username: 'alice', displayName: 'Alice' },
      [makeBookmark('101', '1001'), makeBookmark('101', '1002')],
      '2026-08-01T00:00:00.000Z',
    );
    await repo.commitCapturePage(
      { accountId: '202', username: 'bob', displayName: 'Bob' },
      [makeBookmark('202', '2001')],
      '2026-08-01T00:00:00.000Z',
    );

    const tag = await repo.createTag('101', 'Read Later', 'blue');
    await repo.saveAnnotationsBatch([
      {
        accountId: '101',
        tweetId: '1001',
        tagIds: [tag.tagId],
        stagedForRemoval: false,
        stagedAt: null,
        updatedAt: '2026-08-01T01:00:00.000Z',
      },
    ]);
    await repo.savePreferences({ activeAccountId: '101', theme: 'dark' });
    await repo.close();

    // Reopen fresh instance simulating browser/OS restart (FR-STO-001)
    const reopened = new IndexedDbBookmarkRepository(dbName);
    reposToClose.push(reopened);

    const snapA = await reopened.hydrateWorkspace();
    expect(snapA.preferences.theme).toBe('dark');
    expect(snapA.preferences.activeAccountId).toBe('101');
    expect(snapA.accounts).toHaveLength(2);
    expect(snapA.bookmarks.map((b) => b.tweetId)).toEqual(['1001', '1002']);
    expect(snapA.tags).toHaveLength(1);
    expect(snapA.annotations[0]?.tagIds).toEqual([tag.tagId]);

    const snapB = await reopened.hydrateWorkspace('202');
    expect(snapB.bookmarks.map((b) => b.tweetId)).toEqual(['2001']);
    expect(snapB.tags).toHaveLength(0);
  });

  it('preserves userAnnotations across refetches, marks absent items RemovedOnX, and recovers re-bookmarked items', async () => {
    const { repo } = createTestRepo();
    const account = { accountId: '101', username: 'alice', displayName: 'Alice' };
    await repo.commitCapturePage(
      account,
      [makeBookmark('101', '1001'), makeBookmark('101', '1002')],
      '2026-08-01T00:00:00.000Z',
    );
    const tag = await repo.createTag('101', 'Keep', 'emerald');
    await repo.saveAnnotationsBatch([
      {
        accountId: '101',
        tweetId: '1002',
        tagIds: [tag.tagId],
        stagedForRemoval: false,
        stagedAt: null,
        updatedAt: '2026-08-01T01:00:00.000Z',
      },
    ]);

    // Completed Refetch All sees only 1001 -> 1002 becomes RemovedOnX with tags intact (FR-CAP-006)
    const diff = await repo.completeRefetchAllDiff('101', new Set(['1001']), '2026-08-02T00:00:00.000Z');
    expect(diff.markedRemovedCount).toBe(1);

    let snap = await repo.hydrateWorkspace('101');
    const bm2 = snap.bookmarks.find((b) => b.tweetId === '1002');
    expect(bm2?.availabilityStatus).toBe('RemovedOnX');
    expect(snap.annotations.find((a) => a.tweetId === '1002')?.tagIds).toEqual([tag.tagId]);

    // Re-bookmarking 1002 restores Active and preserves firstCapturedAt + tags (FR-CAP-005)
    await repo.commitCapturePage(
      { accountId: '101', username: 'alice_new_handle', displayName: 'Alice Updated' },
      [makeBookmark('101', '1002', { firstCapturedAt: '2026-09-01T00:00:00.000Z', text: 'Refetched' })],
      '2026-09-01T00:00:00.000Z',
    );
    snap = await repo.hydrateWorkspace('101');
    expect(snap.accounts).toHaveLength(1); // Handle updated in place (DAT-001)
    expect(snap.accounts[0]?.username).toBe('alice_new_handle');
    const restored = snap.bookmarks.find((b) => b.tweetId === '1002');
    expect(restored?.availabilityStatus).toBe('Active');
    expect(restored?.firstCapturedAt).toBe('2026-07-01T00:00:00.000Z');
    expect(snap.annotations.find((a) => a.tweetId === '1002')?.tagIds).toEqual([tag.tagId]);
  });

  it('cascades tag deletion atomically without deleting bookmarks and handles RemovedOnX post-removal + cleanup', async () => {
    const { repo } = createTestRepo();
    await repo.commitCapturePage(
      { accountId: '101', username: 'alice', displayName: 'Alice' },
      [makeBookmark('101', '1001'), makeBookmark('101', '1002')],
      '2026-08-01T00:00:00.000Z',
    );
    const t1 = await repo.createTag('101', 'AI', 'indigo');
    const t2 = await repo.createTag('101', 'Web', 'teal');

    // Self-casing rename allowed (FR-TAG-003)
    const renamed = await repo.updateTag('101', t1.tagId, { name: 'ai' });
    expect(renamed.name).toBe('ai');

    await repo.saveAnnotationsBatch([
      {
        accountId: '101',
        tweetId: '1001',
        tagIds: [t1.tagId, t2.tagId],
        stagedForRemoval: true,
        stagedAt: '2026-08-01T02:00:00.000Z',
        updatedAt: '2026-08-01T02:00:00.000Z',
      },
    ]);

    const delRes = await repo.deleteTagCascade('101', t1.tagId);
    expect(delRes.affectedBookmarks).toBe(1);

    // Verified remote removal marks RemovedOnX and clears stagedForRemoval (FR-REM-008, DEC-022)
    await repo.markBookmarksRemovedOnX('101', ['1001'], '2026-08-03T00:00:00.000Z');
    let snap = await repo.hydrateWorkspace('101');
    expect(snap.bookmarks).toHaveLength(2);
    expect(snap.bookmarks.find((b) => b.tweetId === '1001')?.availabilityStatus).toBe('RemovedOnX');
    expect(snap.annotations.find((a) => a.tweetId === '1001')?.stagedForRemoval).toBe(false);
    expect(snap.annotations.find((a) => a.tweetId === '1001')?.tagIds).toEqual([t2.tagId]);

    // Explicit local cleanup deletes only RemovedOnX/Unavailable (FR-CAP-007)
    const cleanup = await repo.deleteUnavailableLocally('101');
    expect(cleanup.deletedCount).toBe(1);
    snap = await repo.hydrateWorkspace('101');
    expect(snap.bookmarks.map((b) => b.tweetId)).toEqual(['1002']);
  });

  it('exports secret-free JSON and round-trips user profiles, quoted tweets with media, and tags through Replace and Merge without touching other accounts', async () => {
    const { repo } = createTestRepo();
    await repo.commitCapturePage(
      {
        accountId: '101',
        username: 'alice',
        displayName: 'Alice Dev',
        avatarUrl: 'https://pbs.twimg.com/profile_images/101/alice_normal.jpg',
      },
      [
        makeBookmark('101', '1001', {
          authorAvatarUrl: 'https://pbs.twimg.com/profile_images/500/author_normal.jpg',
          quotedTweet: {
            tweetId: '8888',
            authorDisplayName: 'Quoted Person',
            authorUsername: 'quoted_user',
            authorAvatarUrl: 'https://pbs.twimg.com/profile_images/888/quoted_normal.jpg',
            text: 'Quoted insight with media',
            tweetCreatedAt: '2026-05-15T10:00:00.000Z',
            hasMedia: true,
            media: [
              {
                type: 'image',
                url: 'https://pbs.twimg.com/media/quoted_photo.jpg',
                altText: 'Quoted chart',
                width: 1200,
                height: 675,
              },
            ],
            availabilityStatus: 'Active',
          },
        }),
      ],
      '2026-08-01T00:00:00.000Z',
    );
    await repo.commitCapturePage(
      { accountId: '202', username: 'bob', displayName: 'Bob' },
      [makeBookmark('202', '2001')],
      '2026-08-01T00:00:00.000Z',
    );
    const t = await repo.createTag('101', 'Research', 'violet');
    await repo.saveAnnotationsBatch([
      {
        accountId: '101',
        tweetId: '1001',
        tagIds: [t.tagId],
        stagedForRemoval: true,
        stagedAt: '2026-08-01T01:00:00.000Z',
        updatedAt: '2026-08-01T01:00:00.000Z',
      },
    ]);

    const backup = await repo.exportAccountBackup('101', '2026-08-05T00:00:00.000Z');
    const serialized = JSON.stringify(backup);
    expect(serialized).not.toContain('pairingToken');
    expect(serialized).not.toContain('auth_token');

    const parsed = parseAndValidateBackupJson(serialized);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    // Import into a brand-new empty DB (simulating migration from 127.0.0.1:6101 to extension)
    const { repo: freshRepo } = createTestRepo();
    await freshRepo.importAccountBackup(parsed.envelope, 'merge', '101');
    const freshSnap = await freshRepo.hydrateWorkspace('101');
    expect(freshSnap.accounts[0]?.avatarUrl).toBe(
      'https://pbs.twimg.com/profile_images/101/alice_normal.jpg',
    );
    expect(freshSnap.accounts[0]?.displayName).toBe('Alice Dev');
    expect(freshSnap.accounts[0]?.username).toBe('alice');
    expect(freshSnap.bookmarks[0]?.authorAvatarUrl).toBe(
      'https://pbs.twimg.com/profile_images/500/author_normal.jpg',
    );
    expect(freshSnap.bookmarks[0]?.quotedTweet?.tweetId).toBe('8888');
    expect(freshSnap.bookmarks[0]?.quotedTweet?.authorAvatarUrl).toBe(
      'https://pbs.twimg.com/profile_images/888/quoted_normal.jpg',
    );
    expect(freshSnap.bookmarks[0]?.quotedTweet?.media?.[0]?.url).toBe(
      'https://pbs.twimg.com/media/quoted_photo.jpg',
    );
    expect(freshSnap.tags).toHaveLength(1);
    expect(freshSnap.tags[0]?.name).toBe('Research');
    expect(freshSnap.annotations[0]?.tagIds).toEqual([t.tagId]);
    expect(freshSnap.annotations[0]?.stagedForRemoval).toBe(true);

    // Replace account 101 must leave account 202 untouched and preserve profile + quoted media
    await repo.importAccountBackup(parsed.envelope, 'replace', '101');
    const snapA = await repo.hydrateWorkspace('101');
    const snapB = await repo.hydrateWorkspace('202');
    expect(snapA.accounts.find((a) => a.accountId === '101')?.avatarUrl).toBe(
      'https://pbs.twimg.com/profile_images/101/alice_normal.jpg',
    );
    expect(snapA.bookmarks.map((b) => b.tweetId)).toEqual(['1001']);
    expect(snapA.bookmarks[0]?.quotedTweet?.media?.[0]?.url).toBe(
      'https://pbs.twimg.com/media/quoted_photo.jpg',
    );
    expect(snapA.tags).toHaveLength(1);
    expect(snapB.bookmarks.map((b) => b.tweetId)).toEqual(['2001']);
  });

  it('normalizes QuotaExceededError and computes >14-day backup staleness accurately', () => {
    const quotaErr = new Error('Storage full');
    quotaErr.name = 'QuotaExceededError';
    const normalized = normalizeStorageError(quotaErr);
    expect(normalized.code).toBe('QUOTA_EXCEEDED');
    expect(normalized.message).toContain('JSON backup');

    const now = Date.parse('2026-08-20T00:00:00.000Z');
    expect(isBackupStale(0, null, now)).toBe(false);
    expect(isBackupStale(5, null, now)).toBe(true);
    expect(isBackupStale(5, '2026-08-10T00:00:00.000Z', now)).toBe(false);
    expect(isBackupStale(5, '2026-08-01T00:00:00.000Z', now)).toBe(true);
  });

  it('bulk-writes and hydrates 10,000 bookmarks cleanly (NFR-PERF-001, NFR-PERF-003)', async () => {
    const { repo } = createTestRepo();
    const tenK: BookmarkRecord[] = [];
    for (let i = 0; i < 10_000; i += 1) {
      tenK.push(makeBookmark('101', String(1_900_000_000_000_000_000n + BigInt(i))));
    }
    await repo.commitCapturePage(
      { accountId: '101', username: 'alice', displayName: 'Alice' },
      tenK,
      '2026-08-01T00:00:00.000Z',
    );

    const start = performance.now();
    const snap = await repo.hydrateWorkspace('101');
    const elapsedMs = performance.now() - start;
    expect(snap.bookmarks).toHaveLength(10_000);
    expect(elapsedMs).toBeLessThan(3000); // fake-indexeddb in JS is slower than native Chromium IDB
  });
});
