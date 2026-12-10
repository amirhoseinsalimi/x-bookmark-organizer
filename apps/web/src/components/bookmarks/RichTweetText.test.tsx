// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CollapsibleTweetText,
  RichTweetText,
  appendHashtagToSearchQuery,
  collapseTweetText,
  tokenizeTextWithLinks,
} from './RichTweetText.tsx';

afterEach(() => {
  cleanup();
});

describe('tokenizeTextWithLinks & RichTweetText', () => {
  it('linkifies https/http and bare www URLs while stripping trailing English and Persian punctuation', () => {
    const tokens = tokenizeTextWithLinks(
      'See (https://example.com/docs.) and www.w3.org/TR/WCAG22/ plus این لینک https://en.wikipedia.org/wiki/React_(software)، عالیه!',
    );

    expect(tokens).toEqual([
      { type: 'text', value: 'See (' },
      { type: 'link', text: 'https://example.com/docs', href: 'https://example.com/docs' },
      { type: 'text', value: '.) and ' },
      { type: 'link', text: 'www.w3.org/TR/WCAG22/', href: 'https://www.w3.org/TR/WCAG22/' },
      { type: 'text', value: ' plus این لینک ' },
      {
        type: 'link',
        text: 'https://en.wikipedia.org/wiki/React_(software)',
        href: 'https://en.wikipedia.org/wiki/React_(software)',
      },
      { type: 'text', value: '، عالیه!' },
    ]);
  });

  it('keeps javascript: and credential-bearing URLs as inert plain text', () => {
    const tokens = tokenizeTextWithLinks(
      'Unsafe javascript:alert(1) and https://user:pass@evil.example/login remain text.',
    );

    expect(tokens).toEqual([
      {
        type: 'text',
        value: 'Unsafe javascript:alert(1) and https://user:pass@evil.example/login remain text.',
      },
    ]);
  });

  it('renders clickable highlighted external links with safe attributes and LTR direction', () => {
    render(
      <p dir="auto">
        <RichTweetText text="مقاله جدید در https://t.co/abc123 را بخوانید" />
      </p>,
    );

    const link = screen.getByRole('link', { name: 'https://t.co/abc123' });
    expect(link).toHaveAttribute('href', 'https://t.co/abc123');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveAttribute('dir', 'ltr');
    expect(link.className).toContain('underline');
    expect(link.className).toContain('text-[var(--x-accent-text)]');
  });

  it('linkifies @mentions in tweets to X profiles in a new tab while ignoring emails, URLs with @, and scoped packages', () => {
    const tokens = tokenizeTextWithLinks(
      'Thanks @lichess and (@chessMan786)! Email test@example.com, see https://youtube.com/@veritasium or @tanstack/react-virtual and @handle_longer_than_15_chars.',
    );

    expect(tokens).toEqual([
      { type: 'text', value: 'Thanks ' },
      { type: 'link', text: '@lichess', href: 'https://x.com/lichess' },
      { type: 'text', value: ' and (' },
      { type: 'link', text: '@chessMan786', href: 'https://x.com/chessMan786' },
      { type: 'text', value: ')! Email test@example.com, see ' },
      {
        type: 'link',
        text: 'https://youtube.com/@veritasium',
        href: 'https://youtube.com/@veritasium',
      },
      {
        type: 'text',
        value: ' or @tanstack/react-virtual and @handle_longer_than_15_chars.',
      },
    ]);

    render(
      <p dir="auto">
        <RichTweetText text="گفتگو با @alice_dev، عالی بود!" />
      </p>,
    );

    const mentionLink = screen.getByRole('link', { name: '@alice_dev' });
    expect(mentionLink).toHaveAttribute('href', 'https://x.com/alice_dev');
    expect(mentionLink).toHaveAttribute('target', '_blank');
    expect(mentionLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(mentionLink).toHaveAttribute('dir', 'ltr');
    expect(mentionLink.className).toContain('text-[var(--x-accent-text)]');
  });

  it('highlights clickable #hashtags (English & Unicode) and appends them to the search query without duplicates', async () => {
    const user = userEvent.setup();
    const tokens = tokenizeTextWithLinks(
      'Learning #TypeScript and #برنامه_نویسی! Issue #42, C# and https://example.com/docs#section stay safe.',
    );

    expect(tokens).toEqual([
      { type: 'text', value: 'Learning ' },
      { type: 'hashtag', text: '#TypeScript', tag: 'TypeScript' },
      { type: 'text', value: ' and ' },
      { type: 'hashtag', text: '#برنامه_نویسی', tag: 'برنامه_نویسی' },
      { type: 'text', value: '! Issue #42, C# and ' },
      {
        type: 'link',
        text: 'https://example.com/docs#section',
        href: 'https://example.com/docs#section',
      },
      { type: 'text', value: ' stay safe.' },
    ]);

    expect(appendHashtagToSearchQuery('', '#TypeScript')).toBe('#TypeScript');
    expect(appendHashtagToSearchQuery('react', '#TypeScript')).toBe('react #TypeScript');
    expect(appendHashtagToSearchQuery('react #typescript', '#TypeScript')).toBe('react #typescript');

    const onHashtagClick = vi.fn();
    render(
      <p dir="auto">
        <RichTweetText
          text="Great thread on #TypeScript and #AI!"
          onHashtagClick={onHashtagClick}
        />
      </p>,
    );

    const tsBtn = screen.getByRole('button', { name: '#TypeScript' });
    expect(tsBtn.className).toContain('text-[var(--x-accent-text)]');
    await user.click(tsBtn);
    expect(onHashtagClick).toHaveBeenCalledWith('#TypeScript');
  });

  it('collapses long Note Tweets around 280 chars without slicing words or URLs, and toggles Show more / Show less', async () => {
    const user = userEvent.setup();
    const longPost =
      'Joint statement from Amazon, Anthropic, Apple, Cloudflare, Google, Microsoft, OpenAI, and Oracle on transition to post-quantum cryptography:\n\n' +
      'We strongly support the guidance issued by the U.S. government urging organizations to move to the algorithms in the National Institute of Standards and Technology post-quantum cryptography suite as soon as practical.';

    const shortResult = collapseTweetText('Short normal tweet under 280 chars.');
    expect(shortResult.isTruncated).toBe(false);

    const urlStraddle = `${'a '.repeat(135)}https://example.com/very-long-article-path-that-crosses-the-cutoff and more text after it to exceed the limit.`;
    const urlResult = collapseTweetText(urlStraddle);
    expect(urlResult.isTruncated).toBe(true);
    expect(urlResult.preview).not.toContain('https://example.com');

    const multiLine = ['1', '2', '3', '4', '5', '6', '7', '8', '9'].join('\n');
    const lineResult = collapseTweetText(multiLine);
    expect(lineResult.isTruncated).toBe(true);
    expect(lineResult.preview.split('\n')).toHaveLength(7);

    render(
      <CollapsibleTweetText
        text={longPost}
        paragraphClassName="m-0 whitespace-pre-wrap"
        toggleContextLabel="bookmark by @AnthropicAI (1)"
      />,
    );

    expect(screen.queryByText(/Standards and Technology/)).toBeNull();
    const showMoreBtn = screen.getByRole('button', {
      name: 'Show more of bookmark by @AnthropicAI (1)',
    });
    expect(showMoreBtn).toHaveTextContent('Show more');
    expect(showMoreBtn).toHaveAttribute('aria-expanded', 'false');

    await user.click(showMoreBtn);
    expect(screen.getByText(/Standards and Technology/)).toBeInTheDocument();
    const showLessBtn = screen.getByRole('button', {
      name: 'Show less of bookmark by @AnthropicAI (1)',
    });
    expect(showLessBtn).toHaveTextContent('Show less');
    expect(showLessBtn).toHaveAttribute('aria-expanded', 'true');

    await user.click(showLessBtn);
    expect(screen.queryByText(/Standards and Technology/)).toBeNull();
  });
});
