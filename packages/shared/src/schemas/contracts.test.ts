import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BridgeEventSchema,
  BridgeRequestSchema,
  BridgeResponseSchema,
  buildSearchBlob,
  MAX_IMPORT_BYTES,
  mergeCapturedBookmark,
  normalizeXBookmarksPayload,
  parseAndValidateBackupJson,
  planJsonMergeImport,
  selectRemovalWave,
  type BookmarkRecord,
  type UserAnnotation,
} from '../index.ts';

const GOLDEN_FIXTURE_PATH = resolve(__dirname, '../../../../tests/fixtures/x-bookmarks-golden.json');

describe('X GraphQL Golden Fixture & Drift Contract Tests (NFR-REL-001, DAT-002)', () => {
  it('parses standard tweets, VisibilityResults + note_tweet, quoted tweets, video MP4, tombstones, and strips unsafe URLs', () => {
    const raw = JSON.parse(readFileSync(GOLDEN_FIXTURE_PATH, 'utf8')) as unknown;
    const page = normalizeXBookmarksPayload(raw, {
      accountId: '999',
      capturedAt: '2026-12-08T12:00:00.000Z',
    });

    expect(page.graphqlError).toBeNull();
    expect(page.bottomCursor).toBe('CURSOR_NEXT_PAGE_TOKEN');
    expect(page.bookmarks).toHaveLength(4);

    const [first, second, third, fourth] = page.bookmarks;
    expect(first?.tweetId).toBe('1900000000000000001');
    expect(first?.links).toHaveLength(1); // javascript: link stripped
    expect(first?.links[0]?.expandedUrl).toBe('https://www.w3.org/TR/WCAG22/');
    expect(first?.media).toHaveLength(1); // evil.example.com media stripped
    expect(first?.media[0]?.altText).toBe('Diagram of accessibility tree');
    expect(first?.bookmarkedAt).toBeNull(); // truthful per DEC-015 until OQ-002 verified

    expect(second?.tweetId).toBe('1900000000000000002');
    expect(second?.text).toContain('Full long-form note_tweet text');
    expect(second?.media[0]?.type).toBe('video');
    expect(second?.media[0]?.url).toBe('https://video.twimg.com/ext_tw_video/2/pu/vid/720p.mp4');
    expect(second?.quotedTweet?.tweetId).toBe('1800000000000000099');

    expect(third?.tweetId).toBe('1900000000000000003');
    expect(third?.availabilityStatus).toBe('TweetUnavailable');

    // Repost context unwraps canonical original tweetId + preserves repostedBy & nested tombstoned quote (FR-DSP-003)
    expect(fourth?.tweetId).toBe('1850000000000000004');
    expect(fourth?.authorUsername).toBe('eve_orig');
    expect(fourth?.repostContext?.repostedByUsername).toBe('dana_rt');
    expect(fourth?.quotedTweet?.availabilityStatus).toBe('TweetUnavailable');
  });

  it('gracefully handles mutated/drifted schemas with non-sensitive diagnostics and detects HTTP-200 GraphQL rate limits', () => {
    const drifted = normalizeXBookmarksPayload({ data: { unexpected: true } }, {
      accountId: '999',
      capturedAt: '2026-12-08T12:00:00.000Z',
    });
    expect(drifted.bookmarks).toEqual([]);
    expect(drifted.driftDiagnostics[0]?.code).toBe('MISSING_INSTRUCTIONS');

    const rateLimited = normalizeXBookmarksPayload(
      { errors: [{ code: 88, message: 'Rate limit exceeded' }] },
      { accountId: '999', capturedAt: '2026-12-08T12:00:00.000Z' },
    );
    expect(rateLimited.graphqlError?.kind).toBe('RATE_LIMIT_429');
  });

  it('parses X new x-web Relay BookmarkTimeline schema (entry_id, content.content, details, media_entities2, url_entities, quoted_tweet_results, user core)', () => {
    const xWebPayload = {
      data: {
        bookmark_timeline_v2: {
          timeline: {
            instructions: [
              {
                __typename: 'TimelineAddEntries',
                entries: [
                  {
                    entry_id: 'tweet-2000000000000000001',
                    sort_index: '2000000000000000001',
                    content: {
                      __typename: 'TimelineTimelineItem',
                      content: {
                        __typename: 'TimelineTweet',
                        tweet_results: {
                          rest_id: '2000000000000000001',
                          result: {
                            __typename: 'Tweet',
                            rest_id: '2000000000000000001',
                            core: {
                              user_results: {
                                result: {
                                  rest_id: '7001',
                                  avatar: {
                                    image_url: 'https://pbs.twimg.com/profile_images/7001/avatar_normal.jpg',
                                  },
                                  core: {
                                    name: 'Relay Author',
                                    screen_name: 'relay_author',
                                  },
                                },
                              },
                            },
                            details: {
                              full_text: 'Hello from x-web Relay BookmarkTimeline!',
                              created_at_ms: 1765190400000,
                            },
                            legacy: {
                              conversation_id_str: '2000000000000000001',
                              lang: 'en',
                            },
                            media_entities2: [
                              {
                                __typename: 'ApiMediaEntity',
                                type: 'photo',
                                media_url_https: 'https://pbs.twimg.com/media/relay_img.jpg',
                                original_info: { width: 800, height: 600 },
                              },
                            ],
                            url_entities: [
                              {
                                display_url: 'deeplearning.ai',
                                expanded_url: 'https://www.deeplearning.ai/',
                              },
                            ],
                            quoted_tweet_results: {
                              rest_id: '1999999999999999999',
                              result: {
                                __typename: 'Tweet',
                                rest_id: '1999999999999999999',
                                core: {
                                  user_results: {
                                    result: {
                                      rest_id: '7002',
                                      avatar: {
                                        image_url: 'https://evil.example.com/tracker-avatar.jpg',
                                      },
                                      core: { name: 'Quoted Dev', screen_name: 'quoted_dev' },
                                    },
                                  },
                                },
                                details: {
                                  full_text: 'Quoted x-web post',
                                  created_at_ms: 1765104000000,
                                },
                                media_entities2: [
                                  {
                                    __typename: 'ApiMediaEntity',
                                    type: 'photo',
                                    media_url_https: 'https://pbs.twimg.com/media/quoted_img.jpg',
                                    ext_alt_text: 'Quoted diagram',
                                    original_info: { width: 1200, height: 675 },
                                  },
                                  {
                                    __typename: 'ApiMediaEntity',
                                    type: 'photo',
                                    media_url_https: 'https://evil.example.com/blocked.jpg',
                                  },
                                ],
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                  {
                    entry_id: 'cursor-bottom-98765',
                    content: {
                      __typename: 'TimelineTimelineCursor',
                      cursor_type: 'Bottom',
                      value: 'XWEB_CURSOR_PAGE_2',
                    },
                  },
                ],
              },
            ],
          },
        },
      },
    };

    const page = normalizeXBookmarksPayload(xWebPayload, {
      accountId: '999',
      capturedAt: '2026-12-08T16:20:00.000Z',
    });

    expect(page.graphqlError).toBeNull();
    expect(page.bottomCursor).toBe('XWEB_CURSOR_PAGE_2');
    expect(page.bookmarks).toHaveLength(1);
    const bm = page.bookmarks[0]!;
    expect(bm.tweetId).toBe('2000000000000000001');
    expect(bm.authorUsername).toBe('relay_author');
    expect(bm.authorDisplayName).toBe('Relay Author');
    expect(bm.authorAvatarUrl).toBe('https://pbs.twimg.com/profile_images/7001/avatar_normal.jpg');
    expect(bm.text).toBe('Hello from x-web Relay BookmarkTimeline!');
    expect(bm.tweetCreatedAt).toBe(new Date(1765190400000).toISOString());
    expect(bm.media).toHaveLength(1);
    expect(bm.media[0]?.url).toBe('https://pbs.twimg.com/media/relay_img.jpg');
    expect(bm.links).toHaveLength(1);
    expect(bm.links[0]?.expandedUrl).toBe('https://www.deeplearning.ai/');
    expect(bm.quotedTweet?.tweetId).toBe('1999999999999999999');
    expect(bm.quotedTweet?.authorUsername).toBe('quoted_dev');
    expect(bm.quotedTweet?.authorAvatarUrl).toBeUndefined();
    expect(bm.quotedTweet?.text).toBe('Quoted x-web post');
    expect(bm.quotedTweet?.hasMedia).toBe(true);
    expect(bm.quotedTweet?.media).toHaveLength(1);
    expect(bm.quotedTweet?.media?.[0]?.url).toBe('https://pbs.twimg.com/media/quoted_img.jpg');
    expect(bm.quotedTweet?.media?.[0]?.altText).toBe('Quoted diagram');
  });

  it('flattens TimelineTimelineModule content.items entries inside instructions.entries', () => {
    const modulePayload = {
      data: {
        bookmark_timeline_v2: {
          timeline: {
            instructions: [
              {
                type: 'TimelineAddEntries',
                entries: [
                  {
                    entry_id: 'module-december-1',
                    content: {
                      __typename: 'TimelineTimelineModule',
                      items: [
                        {
                          entry_id: 'module-december-1-tweet-2000000000000000201',
                          item: {
                            content: {
                              __typename: 'TimelineTweet',
                              tweet_results: {
                                rest_id: '2000000000000000201',
                                result: {
                                  __typename: 'Tweet',
                                  rest_id: '2000000000000000201',
                                  core: {
                                    user_results: {
                                      result: {
                                        rest_id: '7009',
                                        core: { name: 'Module Author', screen_name: 'mod_author' },
                                      },
                                    },
                                  },
                                  details: {
                                    full_text: 'Grouped December bookmark inside TimelineTimelineModule',
                                    created_at_ms: Date.parse('2026-12-08T18:00:00.000Z'),
                                  },
                                },
                              },
                            },
                          },
                        },
                      ],
                    },
                  },
                ],
              },
            ],
          },
        },
      },
    };

    const page = normalizeXBookmarksPayload(modulePayload, {
      accountId: '999',
      capturedAt: '2026-12-09T00:00:00.000Z',
    });
    expect(page.bookmarks).toHaveLength(1);
    expect(page.bookmarks[0]?.tweetId).toBe('2000000000000000201');
    expect(page.bookmarks[0]?.text).toBe('Grouped December bookmark inside TimelineTimelineModule');
  });
});

describe('Bridge Contract & Removal Wave Invariants (FR-REM-005)', () => {
  it('rejects unknown bridge message types and caps START_REMOVAL at <=25 items', () => {
    expect(BridgeRequestSchema.safeParse({ type: 'UNKNOWN_OP' }).success).toBe(false);

    expect(BridgeRequestSchema.safeParse({ type: 'PING_STATUS' }).success).toBe(true);

    const tooMany = Array.from({ length: 26 }, (_, idx) => ({
      tweetId: String(1000 + idx),
      username: 'alice',
      previewText: 'snippet',
    }));
    expect(
      BridgeRequestSchema.safeParse({
        type: 'START_REMOVAL',
        accountId: '999',
        items: tooMany,
      }).success,
    ).toBe(false);
  });

  it('strips unknown future fields in BridgeResponseSchema and BridgeEventSchema for forward compatibility', () => {
    const parsedResponse = BridgeResponseSchema.safeParse({
      ok: true,
      connected: true,
      extensionVersion: '1.2.0',
      futureExtensionCapability: true,
    });
    expect(parsedResponse.success).toBe(true);
    if (parsedResponse.success) {
      expect('futureExtensionCapability' in parsedResponse.data).toBe(false);
    }

    const parsedEvent = BridgeEventSchema.safeParse({
      type: 'CAPTURE_STATE',
      jobId: 'job-1',
      status: 'completed',
      capturedCount: 10,
      futureEventMetadata: 'ignored',
    });
    expect(parsedEvent.success).toBe(true);
    if (parsedEvent.success) {
      expect('futureEventMetadata' in parsedEvent.data).toBe(false);
    }
  });

  it('selects <=25 deterministic staged items and excludes already RemovedOnX bookmarks', () => {
    const bookmarks: BookmarkRecord[] = [];
    const annotations = new Map<string, UserAnnotation>();

    for (let i = 0; i < 30; i += 1) {
      const tweetId = String(2000 + i);
      bookmarks.push({
        accountId: '999',
        tweetId,
        text: `Item ${i}`,
        authorId: '1',
        authorDisplayName: 'A',
        authorUsername: 'a',
        tweetCreatedAt: '2026-01-01T00:00:00.000Z',
        bookmarkedAt: null,
        firstCapturedAt: '2026-01-01T00:00:00.000Z',
        lastSeenOnXAt: '2026-01-01T00:00:00.000Z',
        bookmarkOrderIndex: i,
        media: [],
        links: [],
        availabilityStatus: i < 2 ? 'RemovedOnX' : 'Active',
      });
      annotations.set(tweetId, {
        accountId: '999',
        tweetId,
        tagIds: [],
        stagedForRemoval: true,
        stagedAt: `2026-05-01T00:${String(i).padStart(2, '0')}:00.000Z`,
        updatedAt: `2026-05-01T00:${String(i).padStart(2, '0')}:00.000Z`,
      });
    }

    const selection = selectRemovalWave(bookmarks, annotations);
    expect(selection.excludedRemovedOnXCount).toBe(2);
    expect(selection.wave).toHaveLength(25);
    expect(selection.remainingStagedCount).toBe(3);
    expect(selection.wave[0]?.tweetId).toBe('2002');
  });
});

describe('JSON Backup Bounds & Deterministic Merge Planner (IF-005, FR-STO-006, FR-CAP-005)', () => {
  it('rejects backups > 50 MB prior to parsing and preserves firstCapturedAt / re-bookmark recovery on merge', () => {
    expect(parseAndValidateBackupJson('{}', MAX_IMPORT_BYTES + 1).ok).toBe(false);

    const existing: BookmarkRecord = {
      accountId: '999',
      tweetId: '500',
      text: 'Old text',
      authorId: '1',
      authorDisplayName: 'A',
      authorUsername: 'a',
      tweetCreatedAt: '2025-01-01T00:00:00.000Z',
      bookmarkedAt: null,
      firstCapturedAt: '2025-02-01T00:00:00.000Z',
      lastSeenOnXAt: '2025-02-01T00:00:00.000Z',
      bookmarkOrderIndex: 1,
      media: [],
      links: [],
      availabilityStatus: 'RemovedOnX',
    };
    const merged = mergeCapturedBookmark(existing, {
      ...existing,
      text: 'Updated text',
      firstCapturedAt: '2026-12-08T00:00:00.000Z',
      availabilityStatus: 'Active',
    });
    expect(merged.firstCapturedAt).toBe('2025-02-01T00:00:00.000Z');
    expect(merged.availabilityStatus).toBe('Active');
  });

  it('reconciles colliding case-insensitive tags preserving local colorToken and unions bookmark tags', () => {
    const validBackupJson = JSON.stringify({
      schemaVersion: 1,
      exportedAt: '2026-12-08T00:00:00.000Z',
      account: {
        accountId: '999',
        username: 'alice',
        displayName: 'Alice',
        lastSyncedAt: null,
        lastExportedAt: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      tags: [
        {
          accountId: '999',
          tagId: 'imp-t1',
          name: 'ai',
          normalizedName: 'ai',
          colorToken: 'red',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      bookmarks: [
        {
          accountId: '999',
          tweetId: '777',
          text: 'Imported bookmark',
          authorId: '1',
          authorDisplayName: 'A',
          authorUsername: 'a',
          tweetCreatedAt: '2026-01-01T00:00:00.000Z',
          bookmarkedAt: null,
          firstCapturedAt: '2026-01-01T00:00:00.000Z',
          lastSeenOnXAt: '2026-01-01T00:00:00.000Z',
          bookmarkOrderIndex: 0,
          media: [],
          links: [],
          availabilityStatus: 'Active',
        },
      ],
      annotations: [
        {
          accountId: '999',
          tweetId: '777',
          tagIds: ['imp-t1', 'dangling-id'],
          stagedForRemoval: true,
          stagedAt: '2026-05-01T00:00:00.000Z',
          updatedAt: '2026-05-01T00:00:00.000Z',
        },
      ],
    });

    const parsed = parseAndValidateBackupJson(validBackupJson);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const plan = planJsonMergeImport(
      {
        accountId: '999',
        tags: [
          {
            accountId: '999',
            tagId: 'local-t1',
            name: 'AI',
            normalizedName: 'ai',
            colorToken: 'blue',
            createdAt: '2025-01-01T00:00:00.000Z',
            updatedAt: '2025-01-01T00:00:00.000Z',
          },
        ],
        bookmarks: [],
        annotations: [],
      },
      parsed.envelope,
    );

    expect(plan.tags).toHaveLength(1);
    expect(plan.tags[0]?.tagId).toBe('local-t1');
    expect(plan.tags[0]?.colorToken).toBe('blue'); // local color preserved
    expect(plan.annotations[0]?.tagIds).toEqual(['local-t1']); // remapped & dangling stripped
  });

  it('extracts X Articles from GraphQL payloads, indexes article metadata for search, and sanitizes cover URLs on backup import', () => {
    const rawArticlePayload = {
      data: {
        bookmark_timeline_v2: {
          timeline: {
            instructions: [
              {
                type: 'TimelineAddEntries',
                entries: [
                  {
                    entryId: 'tweet-2135043503075835908',
                    content: {
                      itemContent: {
                        tweet_results: {
                          result: {
                            __typename: 'Tweet',
                            rest_id: '2135043503075835908',
                            core: {
                              user_results: {
                                result: {
                                  rest_id: '424242',
                                  legacy: {
                                    name: 'Deniz Sancar',
                                    screen_name: 'densancar',
                                  },
                                },
                              },
                            },
                            legacy: {
                              full_text: 'https://t.co/abc123XYZ',
                              created_at: 'Mon Dec 21 12:00:00 +0000 2026',
                              entities: {
                                urls: [
                                  {
                                    expanded_url: 'https://x.com/i/article/2135043503075835908',
                                    display_url: 'x.com/i/article/2135...',
                                  },
                                ],
                              },
                            },
                            article: {
                              article_results: {
                                result: {
                                  rest_id: '9988776655',
                                  title: 'How to Build Fast Local-First Extensions (Full Guide)',
                                  preview_text:
                                    'A complete walkthrough of local-first architecture, IndexedDB indexing, and MV3 patterns...',
                                  cover_media: {
                                    media_info: {
                                      original_img_url:
                                        'https://pbs.twimg.com/media/article-cover.png',
                                      original_img_width: 1600,
                                      original_img_height: 640,
                                    },
                                  },
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                ],
              },
            ],
          },
        },
      },
    };

    const normalized = normalizeXBookmarksPayload(rawArticlePayload, {
      accountId: '999',
      capturedAt: '2026-12-24T10:00:00.000Z',
    });

    expect(normalized.bookmarks).toHaveLength(1);
    const bm = normalized.bookmarks[0]!;
    expect(bm.article).toEqual({
      articleId: '9988776655',
      title: 'How to Build Fast Local-First Extensions (Full Guide)',
      previewText:
        'A complete walkthrough of local-first architecture, IndexedDB indexing, and MV3 patterns...',
      coverImageUrl: 'https://pbs.twimg.com/media/article-cover.png',
      coverImageWidth: 1600,
      coverImageHeight: 640,
    });

    const blob = buildSearchBlob(bm, []);
    expect(blob).toContain('local-first extensions');
    expect(blob).toContain('indexeddb indexing');

    // Backup round-trip rejects non-X cover hosts cleanly while keeping title & preview
    const backup = parseAndValidateBackupJson(
      JSON.stringify({
        schemaVersion: 1,
        exportedAt: '2026-12-24T10:00:00.000Z',
        account: {
          accountId: '999',
          username: 'alice',
          displayName: 'Alice',
          lastSyncedAt: null,
          lastExportedAt: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        tags: [],
        annotations: [],
        bookmarks: [
          {
            ...bm,
            article: {
              ...bm.article!,
              coverImageUrl: 'https://evil.example.com/tracker.png',
            },
          },
        ],
      }),
    );
    expect(backup.ok).toBe(true);
    if (backup.ok) {
      expect(backup.envelope.bookmarks[0]?.article?.title).toBe(bm.article?.title);
      expect(backup.envelope.bookmarks[0]?.article?.coverImageUrl).toBeUndefined();
    }
  });
});
