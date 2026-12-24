# Changelog

All notable changes to **X Bookmark Organizer** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.2.0] - 2026-12-24

### Added
- **Official-style X Articles rendering:** Extracts X Article metadata (`title`, `preview_text`, `cover_media`) on both primary and quoted bookmarks, indexes article titles and excerpts for local search, preserves articles across syncs and JSON backups, and renders X-style article preview cards with cover images, `Article` badge, and Privacy Mode support.
- **Floating "Remove bookmarks" action button (FAB):** Always-visible bottom-right button on both mobile and desktop whenever bookmarks are selected or staged, letting you stage and open removal confirmation without scrolling back to the top.
- **Keyboard-first Assign Tags dropdown:** Opening the card tag dropdown (`t`) auto-focuses the search bar with `↑`/`↓` navigation; pressing `Enter` on a partial query toggles the first matching tag, or creates and assigns a new tag when no match exists, then clears the search bar ready for the next tag.
- **Firefox Add-ons & Microsoft Edge Add-ons store packaging:** Added `pnpm package:all` to build Chrome Web Store, Microsoft Edge Add-ons, and Firefox AMO (plus source archive) packages from one unified build, and added the Firefox Add-ons install link to `README.md`.

### Changed
- **Updated focused-bookmark keyboard shortcuts:** Reassigned **Mark / select bookmark** to `m` and **Open on X** to `x` (conflict-free with the Media Viewer's `m` mute toggle).
- **Alphabetical tag sorting:** Tags are now sorted A–Z (case-insensitive, natural numeric order) across the Filters dock, Manage Tags modal, Assign tags dropdown, and Batch toolbar.

### Fixed
- Fixed clipped checkbox left borders and focus rings inside the scrollable Assign tags popover.
- Fixed misalignment of the Color selector and action buttons in the Manage Tags modal when validation errors appear on create or edit.

## [2.1.0] - 2026-12-18

### Added
- **Slow sync toggle (enabled by default):** New **Sync speed** card in the **Sync Bookmarks** modal to pause scrolling for 5 seconds every 5 pages of bookmarks to spread out requests (persisted in IndexedDB; applies from the next sync).
- **Microsoft Edge MV3 support:** Added a dedicated store-ready `apps/extension/dist-edge` build output, Edge manifest security audit tests, and Chrome / Microsoft Edge / Firefox installation and shortcut documentation in `README.md` and `docs/TECHNICAL.md`.

## [2.0.0] - 2026-12-17

### Added
- Consolidated the full React organizer app (`app.html`) and browser sync/removal engine into a single self-contained Manifest V3 Chrome extension—no Docker, Node server, localhost port, or manual pairing token required.
- Automatic X tab opening during both syncing (`https://x.com/i/bookmarks`) and batch unbookmarking, with automatic tab cleanup and focus return when finished.
- Quick navigation ergonomics: `Alt+Shift+B` keyboard shortcut and `xbm` Chrome omnibox keyword (supports `xbm <query>` to jump straight to search results) plus 1-click **Open Organizer** in the popup.
- Inline media rendering (images, videos, carousel, lightbox, and Privacy Mode support) for quoted tweets right on the main feed.
- **FAQ** modal tailored to X Bookmark Organizer with a link to the GitHub repository.
- **Firefox 128+ support (Desktop & Android):** Deterministic `apps/extension/dist-firefox` MV3 bundle with `browser_specific_settings.gecko` / `gecko_android`, `background.scripts` event page, `browser.*` runtime compatibility, and on-demand `https://x.com/*` host-permission prompts.
- **Mobile & tablet responsive enhancements:** Slide-over navigation drawer on small screens, compact tablet rail, mobile-friendly filter inputs/modals, and scroll-pinned **Search & Filters** overlay (plus active-filter summary strip & quick-search button) accessible at any scroll position on both mobile and desktop.

### Changed
- Simplified remote unbookmarking confirmation to an in-app confirmation dialog while retaining strict pre-click DOM verification and zero-retry protective halts.
- Removed `Dockerfile`, `compose.yaml`, local HTTP server (`127.0.0.1:6101`), `externally_connectable`, and pairing token copy/paste flow.
- Removed the redundant sidebar **Sync** nav link in favor of the primary **Sync Bookmarks** CTA button.
- Renamed ambiguous date filter labels from **Tweet** / **Captured** to **Posted** / **First synced** (and bookmark card dates to **Synced**).
- Updated status tabs to match X's official full-width monochrome indicator bar (white in dark mode, dark ink in light mode).

### Fixed
- Preserved user profile avatars (`AccountWorkspace.avatarUrl`), bookmark author avatars, quoted tweets (including avatars and inline media), and tags/annotations across JSON backup export and both Merge and Replace imports.
- Prevented exact duplicate Page 1 bookmark deliveries (SSR/Relay snapshot + network revalidation) from falsely triggering an early stop at 20 bookmarks.
- Brought the X Bookmarks tab into view during capture so Chromium does not throttle infinite-scroll pagination in background tabs.

---

> Historical pre-consolidation v1.x changelogs are archived in [apps/web/CHANGELOG.md](apps/web/CHANGELOG.md) and [apps/extension/CHANGELOG.md](apps/extension/CHANGELOG.md).
