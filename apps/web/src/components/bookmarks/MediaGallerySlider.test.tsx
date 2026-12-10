// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { MediaGallerySlider } from './MediaGallerySlider.tsx';

const SAMPLE_MEDIA = [
  { type: 'image' as const, url: 'https://pbs.twimg.com/media/1.jpg', altText: 'First slide' },
  { type: 'image' as const, url: 'https://pbs.twimg.com/media/2.jpg', altText: 'Second slide' },
  { type: 'image' as const, url: 'https://pbs.twimg.com/media/3.jpg', altText: 'Third slide' },
];

describe('MediaGallerySlider', () => {
  it('navigates inline slides with prev/next arrows and dots, and opens keyboard-navigable lightbox', async () => {
    const user = userEvent.setup();
    render(
      <MediaGallerySlider
        tweetId="1900001"
        media={SAMPLE_MEDIA}
        safeHandle="@alice_dev"
        safeIdentity="@alice_dev (1900001)"
        canonicalUrl="https://x.com/alice_dev/status/1900001"
      />,
    );

    // Starts at slide 1 / 3 with Prev hidden and Next visible
    expect(screen.getByText('1 / 3')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Previous media for bookmark by @alice_dev (1900001)' }),
    ).toBeNull();
    const nextBtn = screen.getByRole('button', {
      name: 'Next media for bookmark by @alice_dev (1900001)',
    });

    // Advance to slide 2
    await user.click(nextBtn);
    expect(screen.getByText('2 / 3')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Previous media for bookmark by @alice_dev (1900001)' }),
    ).toBeInTheDocument();

    // Jump directly to slide 3 via dot indicator; Next disappears at last slide
    await user.click(
      screen.getByRole('button', {
        name: 'Show media 3 of 3 for bookmark by @alice_dev (1900001)',
      }),
    );
    expect(screen.getByText('3 / 3')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Next media for bookmark by @alice_dev (1900001)' }),
    ).toBeNull();

    // Open full-screen lightbox on slide 3
    await user.click(
      screen.getByRole('button', {
        name: 'Open media 3 of 3 in full screen for bookmark by @alice_dev (1900001)',
      }),
    );

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText('Third slide')).toBeInTheDocument();

    // ArrowLeft navigates back to slide 2 inside lightbox
    await user.keyboard('{ArrowLeft}');
    await waitFor(() => {
      expect(screen.getByText('Second slide')).toBeInTheDocument();
    });

    // Close lightbox cleanly
    await user.click(screen.getByRole('button', { name: 'Close media viewer' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('omits carousel controls for single-image posts and enforces no-referrer', () => {
    render(
      <MediaGallerySlider
        tweetId="1900002"
        media={[SAMPLE_MEDIA[0]!]}
        safeHandle="@alice_dev"
        safeIdentity="@alice_dev (1900002)"
        canonicalUrl="https://x.com/alice_dev/status/1900002"
      />,
    );

    const img = screen.getByRole('img', { name: 'First slide' });
    expect(img).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(screen.queryByText('1 / 1')).toBeNull();
  });
});
