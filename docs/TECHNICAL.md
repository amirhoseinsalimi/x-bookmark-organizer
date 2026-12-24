# Technical Documentation — X Bookmark Organizer

This document covers the technical architecture, security model, pre-load extension audit checklist, troubleshooting, release workflow, and developer/testing details for **X Bookmark Organizer** (`x-bookmark-organizer`).

For the quick-start user guide, see [README.md](../README.md).

---

## 1. Local-First Consolidated Extension Architecture & Security Model

- **Self-Contained Manifest V3 Browser Extension (Chrome, Microsoft Edge & Firefox 140+ / Android 142+):**
  - The full React organizer SPA (`apps/web`) builds directly into `apps/extension/dist/app.html` (Chrome / Chromium / Brave), `apps/extension/dist-edge/app.html` (Microsoft Edge), and `apps/extension/dist-firefox/app.html` (Firefox 140+ Desktop & Android 142+) alongside the background worker/event page, content scripts, and compact toolbar popup (`popup/popup.html`).
  - No Docker container, no Node.js runtime server, no localhost port, no `externally_connectable`, and no pairing-token copy/paste are required.
  - On Chrome unpacked builds (`dist/`), a pinned RSA-2048 `"key"` in `apps/extension/manifest.json` guarantees a stable unpacked extension ID (`lmoojdjjgcampembkljnemnenejfonbe`); on Microsoft Edge (`dist-edge/`), `"key"` is omitted so the bundle works both for `edge://extensions` unpacked loading and Microsoft Edge Add-ons Store submission; on Firefox (`dist-firefox/`), `browser_specific_settings.gecko.id` (`x-bookmark-organizer@amirhoseinsalimi.dev`) pins the add-on ID so IndexedDB storage persists cleanly across reloads.
  - UI-to-background messaging stays isolated behind the `XBridgeClient` transport adapter (`apps/web/src/bridge/extension-bridge-client.ts`) using internal `browser.runtime` / `chrome.runtime` messaging with Zod schema validation on every request, response, and event, plus automatic `permissions.request` for `https://x.com/*` on Firefox MV3.
- **Strict Content Security Policy (`extension_pages`):**
  - `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' https://pbs.twimg.com https://abs.twimg.com; media-src https://video.twimg.com; connect-src 'none'; object-src 'none'; base-uri 'none'`
  - Zero `unsafe-eval`, zero inline scripts, zero outbound `fetch`/`XHR` (`connect-src 'none'`), React auto-escaping, and ESLint banned XSS sinks (`innerHTML`, `dangerouslySetInnerHTML`, `eval`, `new Function`).
- **Persistent Browser Storage (IndexedDB):**
  - Bookmarks, custom tags, and staging states persist in browser IndexedDB (`xbm-local-db`), isolated per X `accountId`.
  - User annotations (`userAnnotations`) are stored separately from synced X payloads (`bookmarks`) so re-syncing never overwrites custom tags or staging state.
  - Portable JSON Export and validated Merge/Replace JSON Import support up to **50 MB / 25,000 bookmarks** (with prototype-pollution stripping and Zod schema validation).

---

## 2. One-Minute Pre-Load Extension Audit Checklist

Before loading `apps/extension/dist/` into your browser, you can verify its security boundary:

1. **Inspect `apps/extension/dist/manifest.json`:**
   - `permissions` contains **only** `["storage", "scripting"]` — **no** `cookies`, **no** `tabs`, **no** `webRequest`, **no** `<all_urls>`.
   - `host_permissions` contains **only** `["https://x.com/*"]`.
   - `externally_connectable` is **absent**.
   - `content_scripts` match **only** `https://x.com/i/bookmarks*` and `https://x.com/i/history*` (`Likes`, `Videos`, `Articles`, and `Messages` routes are ignored).
   - `content_security_policy.extension_pages` enforces `script-src 'self'` and `connect-src 'none'`.
2. **Run the automated security & audit test suite:**
   ```bash
   pnpm build && pnpm test
   ```

---

## 3. How Syncing & Removal Work Under the Hood

### Passive Capture, Auto-Open X Tab & Paced Scrolling
- On `https://x.com/i/bookmarks*` and `https://x.com/i/history*`, a read-only `MAIN`-world observer clones X's own GraphQL/Relay `Bookmarks` responses (including quoted tweet media) without modifying headers, reading `HttpOnly` cookies, or forging private transaction headers.
- **Auto-Open, Slow Sync & Cleanup:** If no X Bookmarks tab is open when you start **Refetch All** or **Quick Sync**, the service worker automatically opens `https://x.com/i/bookmarks`, brings it into view so browsers do not throttle infinite scroll, captures pages at randomized **1.5–3.0 s** intervals (plus a **5 s** pause every **5 pages** when **Slow sync** is enabled—on by default), closes the temporary tab when complete, and restores focus to the organizer tab. (If an X Bookmarks tab was already open, it reuses it without closing it.)
- **Quick Sync (new only):** Captures new bookmarks from the top and stops automatically once **20 consecutive already-known bookmarks** are encountered.
- **Zero-Retry Protective Halts:** Capture halts immediately with zero automatic retries on any `HTTP 429` (`RATE_LIMIT_429`), `401`/`403` (`AUTH_EXPIRED`), GraphQL error (`GRAPHQL_ERROR`), login/verification redirect (`CHALLENGE_DETECTED`), account mismatch (`ACCOUNT_MISMATCH`), or tab navigation away (`TAB_NAVIGATED_AWAY`). On `AUTH_EXPIRED` or `CHALLENGE_DETECTED`, the X tab stays open so you can sign in or resolve the prompt directly.

### In-App Confirmed Removal & Pre-Click Verification
- Staged bookmarks are processed in batches of **≤ 25 items** after explicit confirmation in the in-app **Staged for Removal** confirmation dialog.
- The service worker opens a dedicated temporary X tab (never hijacking your existing X reading tabs), navigates to each canonical tweet URL spaced **2.0–4.0 s** apart, waits for React hydration on the target tweet's bookmark button, verifies the signed-in viewer `accountId`, primary `<article>`, and a single unambiguous `[data-testid="removeBookmark"]` button before clicking—halting immediately with zero clicks and zero retries on any ambiguity, mismatch, or verification check.
- When the wave finishes normally, the temporary tab closes and focus returns to the organizer tab. Unbookmarking only removes the post from your X Bookmarks collection and **never deletes the tweet**.

---

## 4. Storage, Backups & Migration

### Browser Storage & Backup Hygiene
- Uninstalling the extension or clearing extension/browser site data erases IndexedDB storage. Export a JSON backup periodically (the app shows a reminder after 14 days without an export).
- Exported JSON files contain your bookmark text, handles, media metadata, and custom tags (zero cookies or tokens). `.gitignore` ignores common backup patterns (`xbm-backup-*.json`, `*bookmarks*.json`, `*PRIVATE*.json`, `*.backup.json`) to prevent accidental commits.

### Migrating from `http://127.0.0.1:6101`
- Export a JSON backup from your previous `127.0.0.1:6101` app (**Backup & Restore → Export JSON Backup**) and import it inside the consolidated extension (**Backup & Restore → Import backup**).

---

## 5. Known Limitations

- **X Web Bookmark Scroll Ceiling:** X's web bookmark timeline may cap how far back a single scroll pass can reach (often around ~800 entries depending on account/X behavior). If `Refetch All` finishes in the suspected 750–850 range or encounters looping cursors, the app displays a notice while preserving previously synced bookmarks.
- **Original Bookmark Timestamp:** Because X's web payload does not reliably expose when a post was originally bookmarked across all accounts, `Bookmarked` dates are shown only when verified; otherwise cards show **Synced** (and date filters show **First synced**).
- **X Data Archive Import:** Importing X's official zip Data Archive is not yet supported.
- **Browser Scope:** Targets Chromium-based browsers (Google Chrome, Chromium, Brave, Edge) and Mozilla Firefox 140+ Desktop / 142+ Android with Manifest V3 support.

---

## 6. Troubleshooting

- **Extension opens X and stops with `AUTH_EXPIRED` or `CHALLENGE_DETECTED`:** Sign in to X (or complete X's verification check) in the X tab that was left open, then retry syncing or removal.
- **Sync or Removal Stopped (`RATE_LIMIT_429`, `AMBIGUOUS_SELECTOR`, `ACCOUNT_MISMATCH`):** Intentional protective halt (zero automatic retries). Wait if rate-limited, switch account workspaces if prompted, or unbookmark staged items manually using the **Open on X** links.
- **Previously synced quoted tweets don't show inline media yet:** Run **Refetch All** once to capture media URLs for previously stored quoted tweets (new syncs capture quoted media automatically).
- **X UI or GraphQL Schema Changes:** If X changes its internal GraphQL response shape or unbookmark selectors, syncing/removal stops safely without corrupting local data. Update the GraphQL adapter (`packages/shared/src/schemas/` / `apps/extension/src/content/`) and unbookmark step (`apps/extension/src/content/x-unbookmark-step.ts`) along with their offline unit tests.

---

## 7. Running Tests & Quality Checks

All automated tests run **100% offline** with synthetic fixtures, `fake-indexeddb`, `axe-core`, and strict MSW network interception (`onUnhandledRequest: 'error'`) — zero live X requests and zero real credentials:

```bash
pnpm typecheck
pnpm lint
pnpm build
pnpm test
```

---

## 8. Release & Versioning

**X Bookmark Organizer** uses a single unified [Semantic Versioning](https://semver.org/) version kept in lockstep across `apps/extension/package.json`, `apps/extension/manifest.json`, and `apps/web/package.json`, tracked in [CHANGELOG.md](../CHANGELOG.md) with git tags `vX.Y.Z`.

### Releasing a New Version

1. Add user-facing notes under `## [Unreleased]` in [CHANGELOG.md](../CHANGELOG.md).
2. Preview the release with `--dry-run`:
   ```bash
   pnpm release minor --dry-run
   ```
3. Run the release script (updates all version files, promotes the changelog, runs `typecheck` + `lint` + `build` + `test`, commits, and tags):
   ```bash
   pnpm release minor
   ```
4. Push the commit and tag, then reload `apps/extension/dist` in `chrome://extensions`:
   ```bash
   git push && git push --tags
   ```
