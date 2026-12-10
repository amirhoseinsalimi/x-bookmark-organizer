import { describe, expect, it } from 'vitest';
import { normalizeXBookmarksPayload } from '@xbm/shared';
import {
  extractRelayPage1BookmarksPayload,
  extractRelayViewer,
  type RelayRecordSourceMap,
} from './relay-store-extractor.ts';

describe('relay-store-extractor (x-web Relay RecordSource Page 1 recovery)', () => {
  const PAGE1_TIMELINE_ID =
    'urt:server:TimelineTimeline:BookmarkTimeline{"count":20,"cursor":null}:0';
  const PAGE2_TIMELINE_ID =
    'urt:server:TimelineTimeline:BookmarkTimeline{"count":20,"cursor":"HBbu7baqrsqCozQAAA=="}:0';

  const SAMPLE_RELAY_SOURCE: RelayRecordSourceMap = {
    'client:root': {
      __id: 'client:root',
      __typename: '__Root',
      viewer: { __ref: 'client:root:viewer' },
      bookmark_timeline_v2: { __ref: 'client:root:bookmark_timeline_v2' },
    },
    'client:root:viewer': {
      __id: 'client:root:viewer',
      user_results: { __ref: 'client:root:viewer:user_results' },
    },
    'client:root:viewer:user_results': {
      __id: 'client:root:viewer:user_results',
      result: { __ref: 'User:2518888390' },
    },
    'User:2518888390': {
      __id: 'User:2518888390',
      __typename: 'User',
      rest_id: '2518888390',
      core: { __ref: 'User:2518888390:core' },
      avatar: { __ref: 'User:2518888390:avatar' },
    },
    'User:2518888390:core': {
      __id: 'User:2518888390:core',
      name: 'Amir',
      screen_name: 'amir_test',
    },
    'User:2518888390:avatar': {
      __id: 'User:2518888390:avatar',
      image_url: 'https://pbs.twimg.com/profile_images/2518888390/me_normal.jpg',
    },
    [PAGE1_TIMELINE_ID]: {
      __id: PAGE1_TIMELINE_ID,
      __typename: 'TimelineTimeline',
      instructions: { __refs: [`client:${PAGE1_TIMELINE_ID}:instructions:0`] },
    },
    [`client:${PAGE1_TIMELINE_ID}:instructions:0`]: {
      __id: `client:${PAGE1_TIMELINE_ID}:instructions:0`,
      __typename: 'TimelineAddEntries',
      entries: {
        __refs: [
          'urt:server:TimelineTimelineEntry:BookmarkTimeline{"count":20,"cursor":null}:0:tweet-2130354282209640903',
          'urt:server:TimelineTimelineEntry:BookmarkTimeline{"count":20,"cursor":null}:0:cursor-bottom-1',
        ],
      },
    },
    'urt:server:TimelineTimelineEntry:BookmarkTimeline{"count":20,"cursor":null}:0:tweet-2130354282209640903':
      {
        __id: 'urt:server:TimelineTimelineEntry:BookmarkTimeline{"count":20,"cursor":null}:0:tweet-2130354282209640903',
        entry_id: 'tweet-2130354282209640903',
        content: { __ref: 'entry1:content' },
      },
    'entry1:content': {
      __id: 'entry1:content',
      __typename: 'TimelineTimelineItem',
      content: { __ref: 'entry1:content:content' },
    },
    'entry1:content:content': {
      __id: 'entry1:content:content',
      __typename: 'TimelineTweet',
      tweet_results: { __ref: 'entry1:tweet_results' },
    },
    'entry1:tweet_results': {
      __id: 'entry1:tweet_results',
      rest_id: '2130354282209640903',
      result: { __ref: 'Tweet:2130354282209640903' },
    },
    'Tweet:2130354282209640903': {
      __id: 'Tweet:2130354282209640903',
      __typename: 'Tweet',
      rest_id: '2130354282209640903',
      core: { __ref: 'Tweet:2130354282209640903:core' },
      details: { __ref: 'Tweet:2130354282209640903:details' },
      media_entities2: { __refs: ['Media:1'] },
      // Intentional circular ref back to itself to test cycle safety
      self_cycle: { __ref: 'Tweet:2130354282209640903' },
    },
    'Tweet:2130354282209640903:core': {
      __id: 'Tweet:2130354282209640903:core',
      user_results: { __ref: 'Tweet:2130354282209640903:user_results' },
    },
    'Tweet:2130354282209640903:user_results': {
      __id: 'Tweet:2130354282209640903:user_results',
      result: { __ref: 'User:9001' },
    },
    'User:9001': {
      __id: 'User:9001',
      __typename: 'User',
      rest_id: '9001',
      core: { __ref: 'User:9001:core' },
      avatar: { __ref: 'User:9001:avatar' },
    },
    'User:9001:core': {
      __id: 'User:9001:core',
      name: 'Medici',
      screen_name: 'mehrqd',
    },
    'User:9001:avatar': {
      __id: 'User:9001:avatar',
      image_url: 'https://pbs.twimg.com/profile_images/9001/medici_normal.jpg',
    },
    'Tweet:2130354282209640903:details': {
      __id: 'Tweet:2130354282209640903:details',
      full_text: 'کتاب نظریه اعداد مریم میرزاخانی',
      created_at_ms: Date.parse('2026-12-08T21:00:00.000Z'),
    },
    'Media:1': {
      __id: 'Media:1',
      type: 'photo',
      media_url_https: 'https://pbs.twimg.com/media/book_cover.jpg',
    },
    'urt:server:TimelineTimelineEntry:BookmarkTimeline{"count":20,"cursor":null}:0:cursor-bottom-1':
      {
        __id: 'urt:server:TimelineTimelineEntry:BookmarkTimeline{"count":20,"cursor":null}:0:cursor-bottom-1',
        entry_id: 'cursor-bottom-1',
        content: { __ref: 'cursor1:content' },
      },
    'cursor1:content': {
      __id: 'cursor1:content',
      __typename: 'TimelineTimelineCursor',
      cursor_type: 'Bottom',
      value: 'HBbu7baqrsqCozQAAA==',
    },
    [PAGE2_TIMELINE_ID]: {
      __id: PAGE2_TIMELINE_ID,
      __typename: 'TimelineTimeline',
      instructions: { __refs: [] },
    },
  };

  it('denormalizes Page 1 BookmarkTimeline (cursor: null) including avatars, media, and bottom cursor', () => {
    const payload = extractRelayPage1BookmarksPayload(SAMPLE_RELAY_SOURCE);
    expect(payload).not.toBeNull();

    const page = normalizeXBookmarksPayload(JSON.parse(payload!), {
      accountId: '2518888390',
      capturedAt: '2026-12-09T06:55:00.000Z',
    });

    expect(page.graphqlError).toBeNull();
    expect(page.bottomCursor).toBe('HBbu7baqrsqCozQAAA==');
    expect(page.bookmarks).toHaveLength(1);
    const bm = page.bookmarks[0]!;
    expect(bm.tweetId).toBe('2130354282209640903');
    expect(bm.authorUsername).toBe('mehrqd');
    expect(bm.authorDisplayName).toBe('Medici');
    expect(bm.authorAvatarUrl).toBe('https://pbs.twimg.com/profile_images/9001/medici_normal.jpg');
    expect(bm.text).toBe('کتاب نظریه اعداد مریم میرزاخانی');
    expect(bm.media[0]?.url).toBe('https://pbs.twimg.com/media/book_cover.jpg');
  });

  it('extracts public viewer profile with avatar from client:root.viewer', () => {
    const viewer = extractRelayViewer(SAMPLE_RELAY_SOURCE);
    expect(viewer).toEqual({
      accountId: '2518888390',
      username: 'amir_test',
      displayName: 'Amir',
      avatarUrl: 'https://pbs.twimg.com/profile_images/2518888390/me_normal.jpg',
    });
  });

  it('extracts public viewer profile from parameterized client:root.viewer_v2', () => {
    const v2Source: RelayRecordSourceMap = {
      'client:root': {
        __id: 'client:root',
        'viewer_v2({"withCommunitiesMemberships":true})': { __ref: 'client:root:viewer_v2' },
      },
      'client:root:viewer_v2': {
        __id: 'client:root:viewer_v2',
        user_results: { __ref: 'client:root:viewer_v2:user_results' },
      },
      'client:root:viewer_v2:user_results': {
        __id: 'client:root:viewer_v2:user_results',
        result: { __ref: 'User:4242' },
      },
      'User:4242': {
        __id: 'User:4242',
        rest_id: '4242',
        legacy: { __ref: 'User:4242:legacy' },
      },
      'User:4242:legacy': {
        __id: 'User:4242:legacy',
        name: 'Sara',
        screen_name: 'sara_win',
        profile_image_url_https: 'https://pbs.twimg.com/profile_images/4242/sara_normal.jpg',
      },
    };
    expect(extractRelayViewer(v2Source)).toEqual({
      accountId: '4242',
      username: 'sara_win',
      displayName: 'Sara',
      avatarUrl: 'https://pbs.twimg.com/profile_images/4242/sara_normal.jpg',
    });
  });

  it('ignores empty placeholder Relay timeline instructions so Page 1 is not prematurely marked published', () => {
    const emptyStubSource: RelayRecordSourceMap = {
      [PAGE1_TIMELINE_ID]: {
        __id: PAGE1_TIMELINE_ID,
        __typename: 'TimelineTimeline',
        instructions: { __refs: ['stub:instr:0'] },
      },
      'stub:instr:0': {
        __id: 'stub:instr:0',
        __typename: 'TimelineAddEntries',
        entries: { __refs: [] },
      },
    };
    expect(extractRelayPage1BookmarksPayload(emptyStubSource)).toBeNull();
  });
});
