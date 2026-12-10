# Changelog — X Bookmark Organizer Bridge (Browser Extension)

All notable changes to the **X Bookmark Organizer Bridge** browser extension (`@xbm/extension`) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.1.1] - 2026-12-10

### Fixed
- Hardened signed-in viewer detection across `x-web` Relay and legacy React/Redux pages by supporting `viewer_v2` payloads, React-Redux context stores, broader DOM anchors, viewer profile upgrades, deduplicated hydration polling, and an 8-second hydration grace window to prevent false `AUTH_EXPIRED` halts.
- Prevented empty `0 synced` capture completions caused by empty SSR/Relay placeholder instructions, throttled background-tab hydration timeouts, or non-Bookmarks `/i/history/*` sub-tabs (`/i/history/likes`, `/i/history/videos`, `/i/history/articles`).
- Updated missing-tab prompt URL to `https://x.com/i/bookmarks` so accounts without X's staged `/i/history` rollout land directly on their bookmarks.

## [1.1.0] - 2026-12-10

### Added
- Automatically opens the extension confirmation popup (via `chrome.action.openPopup()` with a focused popup-window fallback and red toolbar badge) when a bookmark removal batch is ready for confirmation.

### Fixed
- Disambiguated focal tweet `<article>` matching on X status pages when nested `<article>` wrappers, hidden route caches, or replies referencing the focal tweet are present in the DOM.
- Improved reliability of remote unbookmarking on X's SSR `x-web` pages by navigating directly to canonical `/<username>/status/<id>` URLs, waiting for React hydration on the target tweet's bookmark button, enforcing a strict bookmark-only pre-click guard, and dispatching realistic pointer + mouse + click events.

## [1.0.0] - 2026-12-10

### Added
- Deterministic Manifest V3 extension with least-privilege permissions (`storage`, `scripting`), pinned extension ID, and strict CSP.
- Ephemeral 256-bit pairing token stored in `chrome.storage.session` with automatic rotation on repeated invalid attempts.
- Passive read-only GraphQL bookmark capture on `https://x.com/i/history*` (and legacy `https://x.com/i/bookmarks*`) with paced scrolling (`Refetch All` and `Quick Sync`) and zero-retry protective halts on rate limits or verification checks.
- Two-phase remote unbookmarking with out-of-band confirmation in the extension popup and strict pre-click post verification.
- Visible extension version badge in the popup header and `extensionVersion` reporting over the local bridge status handshake.
