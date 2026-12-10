# Changelog — X Bookmark Organizer (Web App)

All notable changes to the **X Bookmark Organizer** web app (`@xbm/web`) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.1.1] - 2026-12-10

### Fixed
- Updated Docker build (`Dockerfile`) to pass `--allow-scripts=pnpm` when installing `pnpm@12.8.1` (compatible with npm v12's default install-script blocking across `amd64` and `arm64`) and kept `pnpm-lock.yaml` in sync with `@pnpm/exe@12.8.1`.
- Updated Sync modal and documentation links to point to `https://x.com/i/bookmarks` (which works for all X accounts and redirects automatically to `/i/history` where rolled out), and added a troubleshooting notice when a sync completes with 0 captured bookmarks.

## [1.1.0] - 2026-12-10

### Added
- Highlighted `@username` mentions inside tweets as clickable links opening the X profile in a new tab.
- Highlighted `#hashtags` inside tweets as clickable text that adds the hashtag to the top search field.
- Added X/Vim-style keyboard shortcuts (`?` help modal, `j`/`k` navigation, `g` chord navigation, `x` select, `t` tag, `d` stage, `o` expand photo/play video, `v` open on X, `f` filters, `p` Privacy Mode, `Shift+T` cycle theme, `.` Quick Sync, `z` undo, plus media viewer playback shortcuts) with discoverable shortcut hints.

### Fixed
- Made extension bridge response and event parsing forward-compatible with newer extension versions by stripping unknown optional fields instead of rejecting them.
- Surfaced removal alert banners and live progress indicators directly inside the **Staged for Removal** modal.

## [1.0.0] - 2026-12-10

### Added
- Local-first web app bound strictly to `http://127.0.0.1:6101` with hardened Docker deployment (`Dockerfile` and `compose.yaml`).
- Instant search (`/` or `Ctrl+K`) with exact `"phrase"` matching, author name/`@username` filters, date-range picker, media/link/untagged filters, tag pills, and sorting.
- Custom tags with a 14-color WCAG 2.2 AA palette, searchable **Assign tags** dropdown with quick create-and-assign, and batch tagging with one-click Undo.
- Staged bookmark cleanup workflow to review and remove bookmarks directly from X in waves of up to 25 (with optional local deletion of verified removed items).
- Portable JSON backup export and Merge/Replace import with account-mismatch handling and stale-backup reminders.
- Live loading indicators in the Sync modal, Backup modal, and main screen banner while syncing or importing bookmarks.
- Privacy Mode (click-to-load remote media and profile images) and Auto/Light/Dark themes.
- Visible app and connected extension version numbers in the sidebar and Sync & Extension modal.
