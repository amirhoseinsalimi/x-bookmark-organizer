// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { verifyAndClickUnbookmark } from './x-unbookmark-step.ts';

function buildTweetDom(options: {
  tweetId: string;
  removeButtonCount: number;
  swapOnClick?: boolean;
  extraDeleteButton?: boolean;
  nestedQuotedTweetId?: string;
}): {
  doc: Document;
  removeClickSpy: ReturnType<typeof vi.fn>;
  deleteClickSpy: ReturnType<typeof vi.fn>;
} {
  const doc = document.implementation.createHTMLDocument('X');
  const article = doc.createElement('article');
  const link = doc.createElement('a');
  link.setAttribute('href', `/alice/status/${options.tweetId}`);
  article.appendChild(link);

  if (options.nestedQuotedTweetId) {
    const quotedCard = doc.createElement('div');
    quotedCard.setAttribute('role', 'link');
    const qLink = doc.createElement('a');
    qLink.setAttribute('href', `/bob/status/${options.nestedQuotedTweetId}`);
    quotedCard.appendChild(qLink);
    article.appendChild(quotedCard);
  }

  const removeClickSpy = vi.fn();
  const deleteClickSpy = vi.fn();

  for (let i = 0; i < options.removeButtonCount; i += 1) {
    const btn = doc.createElement('button');
    btn.setAttribute('data-testid', 'removeBookmark');
    btn.addEventListener('click', () => {
      removeClickSpy();
      if (options.swapOnClick) {
        btn.setAttribute('data-testid', 'bookmark');
      }
    });
    article.appendChild(btn);
  }

  if (options.extraDeleteButton) {
    const delBtn = doc.createElement('button');
    delBtn.setAttribute('data-testid', 'delete');
    delBtn.addEventListener('click', deleteClickSpy);
    article.appendChild(delBtn);
  }

  doc.body.appendChild(article);
  return { doc, removeClickSpy, deleteClickSpy };
}

describe('Native-UI Unbookmark Pre-Click Verification (FR-REM-006, TM-06)', () => {
  it('clicks ONLY the verified single removeBookmark button and confirms DOM state transition', async () => {
    const { doc, removeClickSpy, deleteClickSpy } = buildTweetDom({
      tweetId: '1900001',
      removeButtonCount: 1,
      swapOnClick: true,
      extraDeleteButton: true,
    });

    const res = await verifyAndClickUnbookmark(
      doc,
      'https://x.com/i/web/status/1900001',
      '1900001',
      { expectedAccountId: '42001', detectedAccountId: '42001', waitMs: 5 },
    );
    expect(res).toEqual({ kind: 'Succeeded' });
    expect(removeClickSpy).toHaveBeenCalledTimes(1);
    expect(deleteClickSpy).not.toHaveBeenCalled();
  });

  it('halts with 0 clicks on substring URL spoof, wrong tweetId, or ambiguous selectors', async () => {
    const { doc, removeClickSpy } = buildTweetDom({
      tweetId: '1900001',
      removeButtonCount: 2, // ambiguous!
    });

    const wrongUrl = await verifyAndClickUnbookmark(
      doc,
      'https://x.com/i/web/status/9999999',
      '1900001',
      { waitMs: 5 },
    );
    expect(wrongUrl.kind).toBe('Halt');
    expect(removeClickSpy).not.toHaveBeenCalled();

    // Substring spoof: /status/1900001999 starts with 1900001 but is NOT exact tweetId (SEC B-2)
    const spoofedUrl = await verifyAndClickUnbookmark(
      doc,
      'https://x.com/alice/status/1900001999',
      '1900001',
      { waitMs: 5 },
    );
    expect(spoofedUrl.kind).toBe('Halt');
    if (spoofedUrl.kind === 'Halt') {
      expect(spoofedUrl.haltReason).toBe('TAB_NAVIGATED_AWAY');
    }
    expect(removeClickSpy).not.toHaveBeenCalled();

    const ambiguous = await verifyAndClickUnbookmark(
      doc,
      'https://x.com/i/web/status/1900001',
      '1900001',
      { waitMs: 5 },
    );
    expect(ambiguous.kind).toBe('Halt');
    if (ambiguous.kind === 'Halt') {
      expect(ambiguous.haltReason).toBe('AMBIGUOUS_SELECTOR');
    }
    expect(removeClickSpy).not.toHaveBeenCalled();
  });

  it('halts with ACCOUNT_MISMATCH and 0 clicks when detected account differs from proposal account (SEC B-2)', async () => {
    const { doc, removeClickSpy } = buildTweetDom({
      tweetId: '1900001',
      removeButtonCount: 1,
      swapOnClick: true,
    });

    const mismatch = await verifyAndClickUnbookmark(
      doc,
      'https://x.com/i/web/status/1900001',
      '1900001',
      { expectedAccountId: '42001', detectedAccountId: '99999', waitMs: 5 },
    );
    expect(mismatch.kind).toBe('Halt');
    if (mismatch.kind === 'Halt') {
      expect(mismatch.haltReason).toBe('ACCOUNT_MISMATCH');
    }
    expect(removeClickSpy).not.toHaveBeenCalled();
  });

  it('ignores nested quoted-tweet anchors inside role="link" so only the primary article matches', async () => {
    const { doc, removeClickSpy } = buildTweetDom({
      tweetId: '7777777', // Outer article is 7777777, nested quoted card is 1900001
      nestedQuotedTweetId: '1900001',
      removeButtonCount: 1,
      swapOnClick: true,
    });

    const res = await verifyAndClickUnbookmark(
      doc,
      'https://x.com/bob/status/1900001',
      '1900001',
      { waitMs: 5 },
    );
    expect(res.kind).toBe('Halt');
    if (res.kind === 'Halt') {
      expect(res.haltReason).toBe('AMBIGUOUS_SELECTOR');
    }
    expect(removeClickSpy).not.toHaveBeenCalled();
  });

  it('registers globalThis.__xbmUnbookmarkStep and supports x-web data-href + aria-label bookmark buttons', async () => {
    const globalRef = (
      globalThis as unknown as {
        __xbmUnbookmarkStep?: { verifyAndClickUnbookmark?: unknown };
      }
    ).__xbmUnbookmarkStep;
    expect(typeof globalRef?.verifyAndClickUnbookmark).toBe('function');

    const doc = document.implementation.createHTMLDocument('X');
    const article = doc.createElement('article');
    const wrapper = doc.createElement('div');
    wrapper.setAttribute('role', 'link');
    wrapper.setAttribute('data-href', '/alice/status/2130370316174045260');
    const btn = doc.createElement('button');
    btn.setAttribute('aria-label', '386 Bookmarks. Bookmarked');
    btn.setAttribute('aria-pressed', 'true');
    const likeBtn = doc.createElement('button');
    likeBtn.setAttribute('aria-label', '1461 Likes. Liked');
    likeBtn.setAttribute('aria-pressed', 'true');
    const likeSpy = vi.fn();
    likeBtn.addEventListener('click', likeSpy);
    const clickSpy = vi.fn(() => {
      btn.setAttribute('aria-label', '385 Bookmarks. Bookmark');
      btn.setAttribute('aria-pressed', 'false');
    });
    btn.addEventListener('click', clickSpy);
    wrapper.appendChild(likeBtn);
    wrapper.appendChild(btn);
    article.appendChild(wrapper);
    doc.body.appendChild(article);

    const res = await verifyAndClickUnbookmark(
      doc,
      'https://x.com/i/web/status/2130370316174045260',
      '2130370316174045260',
      { waitMs: 5 },
    );
    expect(res).toEqual({ kind: 'Succeeded' });
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(likeSpy).not.toHaveBeenCalled();
  });

  it('matches focal x-web tweet that quotes another tweet with data-href and ignores quoted bookmark button', async () => {
    const doc = document.implementation.createHTMLDocument('X');
    const article = doc.createElement('article');

    // Quoted tweet card inside focal tweet (x-web uses role="link" + data-href for quoted cards)
    const quotedCard = doc.createElement('div');
    quotedCard.setAttribute('role', 'link');
    quotedCard.setAttribute('data-href', '/quoted_user/status/999999999');
    const quotedAnchor = doc.createElement('a');
    quotedAnchor.setAttribute('href', '/quoted_user/status/999999999?s=20');
    const quotedBookmarkBtn = doc.createElement('button');
    quotedBookmarkBtn.setAttribute('aria-label', '10 Bookmarks. Bookmarked');
    quotedBookmarkBtn.setAttribute('aria-pressed', 'true');
    const quotedClickSpy = vi.fn();
    quotedBookmarkBtn.addEventListener('click', quotedClickSpy);
    quotedCard.appendChild(quotedAnchor);
    quotedCard.appendChild(quotedBookmarkBtn);
    article.appendChild(quotedCard);

    // Focal tweet timestamp link with query param
    const focalAnchor = doc.createElement('a');
    focalAnchor.setAttribute('href', '/alice/status/2130370316174045261?s=20');
    article.appendChild(focalAnchor);

    // Focal tweet bookmark button
    const focalBtn = doc.createElement('button');
    focalBtn.setAttribute('aria-label', '1 Bookmark. Bookmarked');
    focalBtn.setAttribute('aria-pressed', 'true');
    const focalClickSpy = vi.fn(() => {
      focalBtn.setAttribute('aria-label', 'Bookmark');
      focalBtn.setAttribute('aria-pressed', 'false');
    });
    focalBtn.addEventListener('click', focalClickSpy);
    article.appendChild(focalBtn);

    doc.body.appendChild(article);

    const res = await verifyAndClickUnbookmark(
      doc,
      'https://x.com/alice/status/2130370316174045261',
      '2130370316174045261',
      { waitMs: 5 },
    );
    expect(res).toEqual({ kind: 'Succeeded' });
    expect(focalClickSpy).toHaveBeenCalledTimes(1);
    expect(quotedClickSpy).not.toHaveBeenCalled();
  });

  it('re-queries article if React replaces the DOM node after clicking unbookmark', async () => {
    const doc = document.implementation.createHTMLDocument('X');
    const makeArticle = (bookmarked: boolean) => {
      const art = doc.createElement('article');
      art.setAttribute('data-href', '/alice/status/2130370316174045262');
      const btn = doc.createElement('button');
      btn.setAttribute('aria-label', bookmarked ? '5 Bookmarks. Bookmarked' : '4 Bookmarks. Bookmark');
      btn.setAttribute('aria-pressed', bookmarked ? 'true' : 'false');
      art.appendChild(btn);
      return { art, btn };
    };

    const initial = makeArticle(true);
    initial.btn.addEventListener('click', () => {
      const replaced = makeArticle(false);
      initial.art.replaceWith(replaced.art);
    });
    doc.body.appendChild(initial.art);

    const res = await verifyAndClickUnbookmark(
      doc,
      'https://x.com/alice/status/2130370316174045262',
      '2130370316174045262',
      { waitMs: 5 },
    );
    expect(res).toEqual({ kind: 'Succeeded' });
  });

  it('disambiguates nested <article>, hidden duplicate <article>, and reply <article> referencing the focal tweet', async () => {
    const doc = document.implementation.createHTMLDocument('X');

    // Hidden offscreen cached route article outside/inside DOM
    const hiddenWrapper = doc.createElement('div');
    hiddenWrapper.setAttribute('aria-hidden', 'true');
    const hiddenArt = doc.createElement('article');
    const hiddenLink = doc.createElement('a');
    hiddenLink.setAttribute('href', '/alice/status/1213531667337486336');
    hiddenArt.appendChild(hiddenLink);
    hiddenWrapper.appendChild(hiddenArt);
    doc.body.appendChild(hiddenWrapper);

    // Primary column with nested outer/inner <article> + a reply <article> linking back to focal tweet
    const primary = doc.createElement('div');
    primary.setAttribute('data-testid', 'primaryColumn');

    const outerArt = doc.createElement('article');
    const innerArt = doc.createElement('article');
    innerArt.setAttribute('tabindex', '-1');
    const focalLink = doc.createElement('a');
    focalLink.setAttribute('href', '/alice/status/1213531667337486336');
    const focalTime = doc.createElement('time');
    focalLink.appendChild(focalTime);
    const removeBtn = doc.createElement('button');
    removeBtn.setAttribute('data-testid', 'removeBookmark');
    const clickSpy = vi.fn(() => {
      removeBtn.setAttribute('data-testid', 'bookmark');
    });
    removeBtn.addEventListener('click', clickSpy);
    innerArt.appendChild(focalLink);
    innerArt.appendChild(removeBtn);
    outerArt.appendChild(innerArt);
    primary.appendChild(outerArt);

    // Reply article whose own <time> link is a different tweet ID, while body links to focal tweet
    const replyArt = doc.createElement('article');
    const replyTimeLink = doc.createElement('a');
    replyTimeLink.setAttribute('href', '/bob/status/9999999999999999999');
    replyTimeLink.appendChild(doc.createElement('time'));
    const bodyRefLink = doc.createElement('a');
    bodyRefLink.setAttribute('href', '/alice/status/1213531667337486336');
    const replyBtn = doc.createElement('button');
    replyBtn.setAttribute('data-testid', 'removeBookmark');
    const replySpy = vi.fn();
    replyBtn.addEventListener('click', replySpy);
    replyArt.appendChild(replyTimeLink);
    replyArt.appendChild(bodyRefLink);
    replyArt.appendChild(replyBtn);
    primary.appendChild(replyArt);

    doc.body.appendChild(primary);

    const res = await verifyAndClickUnbookmark(
      doc,
      'https://x.com/alice/status/1213531667337486336',
      '1213531667337486336',
      { waitMs: 5 },
    );
    expect(res).toEqual({ kind: 'Succeeded' });
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(replySpy).not.toHaveBeenCalled();
  });

  it('confirms unbookmark when X updates aria-label to plural Bookmarks count with aria-pressed="false"', async () => {
    const doc = document.implementation.createHTMLDocument('X');
    const article = doc.createElement('article');
    const link = doc.createElement('a');
    link.setAttribute('href', '/markdalgleish/status/1218986552069505024');
    article.appendChild(link);

    const btn = doc.createElement('button');
    btn.setAttribute('aria-label', '242 Bookmarks');
    btn.setAttribute('aria-pressed', 'true');
    btn.addEventListener('click', () => {
      btn.setAttribute('aria-label', '241 Bookmarks');
      btn.setAttribute('aria-pressed', 'false');
    });
    article.appendChild(btn);
    doc.body.appendChild(article);

    const res = await verifyAndClickUnbookmark(
      doc,
      'https://x.com/markdalgleish/status/1218986552069505024',
      '1218986552069505024',
      { waitMs: 5 },
    );
    expect(res).toEqual({ kind: 'Succeeded' });
  });

  it('never clicks Like, Retweet/Repost, Reply, or Delete buttons and dispatches pointer+mouse+click on bookmark controls', async () => {
    const doc = document.implementation.createHTMLDocument('X');
    const article = doc.createElement('article');
    const link = doc.createElement('a');
    link.setAttribute('href', '/alice/status/1900099');
    article.appendChild(link);

    const forbiddenSpy = vi.fn();
    for (const [testId, label] of [
      ['like', '10 Likes. Like'],
      ['retweet', '5 Reposts. Repost'],
      ['reply', '2 Replies. Reply'],
      ['delete', 'Delete'],
    ] as const) {
      const b = doc.createElement('button');
      b.setAttribute('data-testid', testId);
      b.setAttribute('aria-label', label);
      b.setAttribute('aria-pressed', 'true');
      b.addEventListener('click', forbiddenSpy);
      article.appendChild(b);
    }

    const eventsFired: string[] = [];
    const bookmarkBtn = doc.createElement('button');
    bookmarkBtn.setAttribute('aria-label', '2 Bookmarks. Bookmarked');
    bookmarkBtn.setAttribute('aria-pressed', 'true');
    for (const evtName of ['mousedown', 'mouseup', 'click']) {
      bookmarkBtn.addEventListener(evtName, () => {
        eventsFired.push(evtName);
        if (evtName === 'click') {
          bookmarkBtn.setAttribute('aria-label', '1 Bookmark. Bookmark');
          bookmarkBtn.setAttribute('aria-pressed', 'false');
        }
      });
    }
    article.appendChild(bookmarkBtn);
    doc.body.appendChild(article);

    const res = await verifyAndClickUnbookmark(
      doc,
      'https://x.com/alice/status/1900099',
      '1900099',
      { waitMs: 5 },
    );
    expect(res).toEqual({ kind: 'Succeeded' });
    expect(forbiddenSpy).not.toHaveBeenCalled();
    expect(eventsFired).toEqual(['mousedown', 'mouseup', 'click']);
  });
});
