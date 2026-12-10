import { describe, expect, it } from 'vitest';
import { normalizeXBookmarksPayload } from '@xbm/shared';
import { extractSsrBookmarksPayload } from './ssr-bookmarks-extractor.ts';

function makeTimelineObject(tweetId: string, text: string) {
  return {
    timeline: {
      instructions: [
        {
          type: 'TimelineAddEntries',
          entries: [
            {
              entry_id: `tweet-${tweetId}`,
              content: {
                __typename: 'TimelineTimelineItem',
                content: {
                  __typename: 'TimelineTweet',
                  tweet_results: {
                    rest_id: tweetId,
                    result: {
                      __typename: 'Tweet',
                      rest_id: tweetId,
                      core: {
                        user_results: {
                          result: {
                            rest_id: '7001',
                            core: { name: 'Dec Author', screen_name: 'dec_author' },
                          },
                        },
                      },
                      details: {
                        full_text: text,
                        created_at_ms: Date.parse('2026-12-08T12:00:00.000Z'),
                      },
                    },
                  },
                },
              },
            },
            {
              entry_id: 'cursor-bottom-1',
              content: {
                __typename: 'TimelineTimelineCursor',
                cursor_type: 'Bottom',
                value: 'CURSOR_PAGE_2',
              },
            },
          ],
        },
      ],
    },
  };
}

describe('extractSsrBookmarksPayload (SSR Page 1 recovery)', () => {
  it('extracts bookmark_timeline_v2 even when sibling objects precede it in the JSON', () => {
    const timeline = makeTimelineObject('2000000000000000101', 'December bookmark #1');
    const scriptText = `window.__DATA__ = ${JSON.stringify({
      viewer: { id: '999', flags: { a: true } },
      bookmark_timeline_v2: timeline,
    })};`;

    const payload = extractSsrBookmarksPayload({ scriptTexts: [scriptText] });
    expect(payload).not.toBeNull();
    const page = normalizeXBookmarksPayload(JSON.parse(payload!), {
      accountId: '999',
      capturedAt: '2026-12-09T00:00:00.000Z',
    });
    expect(page.bookmarks).toHaveLength(1);
    expect(page.bookmarks[0]?.tweetId).toBe('2000000000000000101');
    expect(page.bookmarks[0]?.text).toBe('December bookmark #1');
    expect(page.bottomCursor).toBe('CURSOR_PAGE_2');
  });

  it('extracts bookmark_timeline_v2 from escaped Next.js __next_f.push string with preceding escaped quotes', () => {
    const timeline = makeTimelineObject('2000000000000000102', 'December bookmark in Flight');
    const innerFlight = `5:["$","$L12",null,${JSON.stringify({
      meta: { tab: 'bookmarks' },
      bookmark_timeline_v2: timeline,
    })}]`;
    const scriptText = `self.__next_f.push([1,${JSON.stringify(innerFlight)}])`;

    const payload = extractSsrBookmarksPayload({ scriptTexts: [scriptText] });
    expect(payload).not.toBeNull();
    const page = normalizeXBookmarksPayload(JSON.parse(payload!), {
      accountId: '999',
      capturedAt: '2026-12-09T00:00:00.000Z',
    });
    expect(page.bookmarks).toHaveLength(1);
    expect(page.bookmarks[0]?.tweetId).toBe('2000000000000000102');
    expect(page.bottomCursor).toBe('CURSOR_PAGE_2');
  });

  it('reassembles a Page 1 payload split across multiple __next_f.push script chunks', () => {
    const timeline = makeTimelineObject('2000000000000000103', 'Split chunk December bookmark');
    const fullChunk = `9:${JSON.stringify({ bookmark_timeline_v2: timeline })}`;
    const mid = Math.floor(fullChunk.length / 2);
    const part1 = fullChunk.slice(0, mid);
    const part2 = fullChunk.slice(mid);

    const script1 = `self.__next_f.push([1,${JSON.stringify(part1)}])`;
    const script2 = `self.__next_f.push([1,${JSON.stringify(part2)}])`;

    const payload = extractSsrBookmarksPayload({ scriptTexts: [script1, script2] });
    expect(payload).not.toBeNull();
    const page = normalizeXBookmarksPayload(JSON.parse(payload!), {
      accountId: '999',
      capturedAt: '2026-12-09T00:00:00.000Z',
    });
    expect(page.bookmarks).toHaveLength(1);
    expect(page.bookmarks[0]?.tweetId).toBe('2000000000000000103');
  });

  it('skips empty bookmark_timeline_v2 stubs (including empty entries arrays) and finds the real hydrated timeline later in the script', () => {
    const timeline = makeTimelineObject('2000000000000000104', 'Hydrated after stub');
    const scriptText = [
      'const queryMeta = {"bookmark_timeline_v2":{"timeline":{}}};',
      'const emptyInstr = {"bookmark_timeline_v2":{"timeline":{"instructions":[{"type":"TimelineAddEntries","entries":[]}]}}};',
      `const hydrated = {"bookmark_timeline":${JSON.stringify(timeline)}};`,
    ].join('\n');

    const payload = extractSsrBookmarksPayload({ scriptTexts: [scriptText] });
    expect(payload).not.toBeNull();
    const page = normalizeXBookmarksPayload(JSON.parse(payload!), {
      accountId: '999',
      capturedAt: '2026-12-09T00:00:00.000Z',
    });
    expect(page.bookmarks).toHaveLength(1);
    expect(page.bookmarks[0]?.tweetId).toBe('2000000000000000104');
  });

  it('extracts from live in-memory window.__next_f chunks', () => {
    const timeline = makeTimelineObject('2000000000000000105', 'Live __next_f bookmark');
    const raw = JSON.stringify({ data: { bookmark_timeline_v2: timeline } });
    const payload = extractSsrBookmarksPayload({
      scriptTexts: [],
      nextFlight: [
        [1, raw.slice(0, 60)],
        [1, raw.slice(60)],
      ],
    });
    expect(payload).not.toBeNull();
    const page = normalizeXBookmarksPayload(JSON.parse(payload!), {
      accountId: '999',
      capturedAt: '2026-12-09T00:00:00.000Z',
    });
    expect(page.bookmarks).toHaveLength(1);
    expect(page.bookmarks[0]?.tweetId).toBe('2000000000000000105');
  });
});
