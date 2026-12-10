# Changelog — X Bookmark Organizer Bridge (Browser Extension)

All notable changes to the **X Bookmark Organizer Bridge** browser extension (`@xbm/extension`) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] - 2026-12-10

### Added
- Deterministic Manifest V3 extension with least-privilege permissions (`storage`, `scripting`), pinned extension ID, and strict CSP.
- Ephemeral 256-bit pairing token stored in `chrome.storage.session` with automatic rotation on repeated invalid attempts.
- Passive read-only GraphQL bookmark capture on `https://x.com/i/history*` (and legacy `https://x.com/i/bookmarks*`) with paced scrolling (`Refetch All` and `Quick Sync`) and zero-retry protective halts on rate limits or verification checks.
- Two-phase remote unbookmarking with out-of-band confirmation in the extension popup and strict pre-click post verification.
- Visible extension version badge in the popup header and `extensionVersion` reporting over the local bridge status handshake.
