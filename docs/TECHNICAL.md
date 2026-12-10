# Technical Documentation — X Bookmark Organizer

This document covers the technical architecture, security model, pre-load extension audit checklist, Docker deployment, troubleshooting, and developer/testing details for **X Bookmark Organizer** (`x-bookmark-organizer`).

For the quick-start user guide, see [README.md](../README.md).

---

## 1. Local-First Architecture & Security Model

- **Loopback-Only Web App (`http://127.0.0.1:6101`):**
  - Both Vite dev/preview and the standalone production server bind strictly to `127.0.0.1:6101` (`strictPort: true`, `cors: false`).
  - The server enforces an exact `Host: 127.0.0.1:6101` and `Origin` check (`HTTP 403` on mismatch) to defend against DNS rebinding.
  - Serves strict security headers (`Content-Security-Policy` with `script-src 'self'` and per-request 128-bit style nonces, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`).
  - Zero telemetry, zero analytics, zero external font/CDN trackers, and zero backend database.
- **Persistent Browser Storage (IndexedDB):**
  - Bookmarks, custom tags, and staging states persist in browser IndexedDB (`xbm-local-db`), isolated per X `accountId`.
  - User annotations (`userAnnotations`) are stored separately from synced X payloads (`bookmarks`) so re-syncing never overwrites custom tags or staging state.
  - Portable JSON Export and validated Merge/Replace JSON Import support up to **50 MB / 25,000 bookmarks** (with prototype-pollution stripping and Zod schema validation).
- **Least-Privilege Browser Extension (Manifest V3):**
  - Built deterministically from source (`apps/extension/build.mjs`) with fixed output filenames and no timestamps or random hashes.
  - Includes a fixed public RSA-2048 `"key"` in `manifest.json` so the unpacked extension always receives the deterministic ID `lmoojdjjgcampembkljnemnenejfonbe` expected by the local web app.
  - Uses an ephemeral 256-bit CSPRNG pairing token stored in `chrome.storage.session` (`TRUSTED_CONTEXTS`, inaccessible to content scripts, cleared on browser restart). The token auto-rotates and disconnects active ports after 5 consecutive invalid attempts.

---

## 2. One-Minute Pre-Load Extension Audit Checklist

Before loading `apps/extension/dist/` into your browser, you can verify its security boundary:

1. **Inspect `apps/extension/dist/manifest.json`:**
   - `permissions` contains **only** `["storage", "scripting"]` — **no** `cookies`, **no** `tabs`, **no** `webRequest`, **no** `<all_urls>`.
   - `host_permissions` contains **only** `["https://x.com/*"]`.
   - `externally_connectable.matches` contains **only** `["http://127.0.0.1:6101/*"]` and `ids` is `[]`.
   - `content_scripts` match **only** `https://x.com/i/history*` (and legacy `https://x.com/i/bookmarks*`; `Likes` GraphQL traffic is ignored).
2. **Inspect the built bundle for unexpected network destinations:**
   ```bash
   grep -rnE "https?://" apps/extension/dist/
   ```
   Confirm the only URLs present are `https://x.com`, `http://127.0.0.1:6101`, and X media hosts (`pbs.twimg.com`, `abs.twimg.com`, `video.twimg.com`).
3. **Run the automated security & audit test suite:**
   ```bash
   pnpm build && pnpm test
   ```

---

## 3. How Syncing & Removal Work Under the Hood

### Passive Capture & Paced Scrolling
- On `https://x.com/i/history*` (and legacy `https://x.com/i/bookmarks*`), a read-only `MAIN`-world observer clones X's own GraphQL `Bookmarks` responses without modifying headers, reading `HttpOnly` cookies, or forging private transaction headers.
- **Refetch All:** Reloads your X Bookmarks tab and scrolls at randomized **1.5–3.0 s** intervals. Bookmarks no longer returned by X are kept locally as `Removed on X` rather than silently deleted.
- **Quick Sync (new only):** Captures new bookmarks from the top and stops automatically once **20 consecutive already-known bookmarks** are encountered.
- **Zero-Retry Protective Halts:** Capture halts immediately with zero automatic retries on any `HTTP 429` (`RATE_LIMIT_429`), `401`/`403` (`AUTH_EXPIRED`), GraphQL error (`GRAPHQL_ERROR`), login/verification redirect (`CHALLENGE_DETECTED`), account mismatch (`ACCOUNT_MISMATCH`), or tab navigation away (`TAB_NAVIGATED_AWAY`).

### Two-Phase Removal & Pre-Click Verification
- Staged bookmarks are processed in batches of **≤ 25 items**.
- When you confirm a batch in the web app, the extension freezes an immutable, single-use **5-minute proposal** in `chrome.storage.session` and requires explicit confirmation inside the `chrome-extension://` popup before execution begins.
- For each bookmark (spaced **2.0–4.0 s** apart), the extension verifies the exact post URL, signed-in viewer `accountId`, primary `<article>`, and a single unambiguous `[data-testid="removeBookmark"]` button before clicking—halting immediately with zero clicks on any ambiguity, mismatch, or verification check.
- Unbookmarking removes the post from your X Bookmarks collection and **never deletes the tweet**.

---

## 4. Storage, Backups & Docker

### Browser Storage & Backup Hygiene
- Clearing your browser's site data ("Clear browsing data") erases loopback IndexedDB storage. Export a JSON backup periodically (the app shows a reminder after 14 days without an export).
- Exported JSON files contain your bookmark text, handles, and custom tags (zero cookies or tokens). `.gitignore` ignores common backup patterns (`xbm-backup-*.json`, `*bookmarks*.json`, `*PRIVATE*.json`, `*.backup.json`) to prevent accidental commits.
- **Offline Use:** You can run the web app without the browser extension to browse, search, tag, and import/export local JSON backups.

### Running with Docker
A hardened multi-stage [Dockerfile](../Dockerfile) and [compose.yaml](../compose.yaml) are included to run the production web app bound strictly to `127.0.0.1:6101` (with `restart: unless-stopped`, read-only root filesystem, and all Linux capabilities dropped):

```bash
# Export the deterministic unpacked extension to apps/extension/dist
docker build --target extension-export --output type=local,dest=./apps/extension/dist .

# Build and start the web app
docker compose up -d --build
```

Then load `apps/extension/dist` in `chrome://extensions` and open **`http://127.0.0.1:6101`** in your browser. To stop the container later, run `docker compose down`.

### Running Without Docker
If you prefer to build and run locally with **Node.js `22+`** and **pnpm `10+`**:

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm preview
```

Then load `apps/extension/dist` in `chrome://extensions` and open **`http://127.0.0.1:6101`**.

---

## 5. Known Limitations

- **X Web Bookmark Scroll Ceiling:** X's web bookmark timeline may cap how far back a single scroll pass can reach (often around ~800 entries depending on account/X behavior). If `Refetch All` finishes in the suspected 750–850 range or encounters looping cursors, the app displays a notice while preserving previously synced bookmarks.
- **Original Bookmark Timestamp:** Because X's web payload does not reliably expose when a post was originally bookmarked across all accounts, `Bookmarked` dates are shown only when verified; otherwise cards show **Captured** (first saved locally).
- **X Data Archive Import:** Importing X's official zip Data Archive is not yet supported.
- **Browser Scope:** Currently targets desktop Chromium-based browsers (Google Chrome, Chromium, Brave, Edge) with Manifest V3 support.

---

## 6. Troubleshooting

- **`403 Forbidden: Host must be 127.0.0.1:6101`:** Open `http://127.0.0.1:6101` rather than `localhost:6101` or another hostname/port.
- **`Extension Disconnected` or `UNAUTHORIZED`:** Open the extension popup, copy the current **Pairing Token**, and reconnect in **Sync & Extension**. (After 5 consecutive invalid attempts or a browser restart, the extension automatically resets the token.)
- **`Open your X Bookmarks page...`:** Open `https://x.com/i/bookmarks` (or `https://x.com/i/history` with the **Bookmarks** tab active) in the same browser profile while signed in to X.
- **Sync or Removal Stopped (`RATE_LIMIT_429`, `AUTH_EXPIRED`, `CHALLENGE_DETECTED`, `AMBIGUOUS_SELECTOR`):** Intentional protective halt (zero automatic retries). Resolve any login or verification check directly on X, wait if rate-limited, or unbookmark staged items manually using the **Open on X** links.
- **X UI or GraphQL Schema Changes:** If X changes its internal GraphQL response shape or unbookmark selectors, syncing/removal stops safely without corrupting local data. Update the GraphQL adapter (`packages/shared/src/schemas/` / `apps/extension/src/content/`) and unbookmark step (`apps/extension/src/content/x-unbookmark-step.ts`) along with their offline unit tests.

---

## 7. Running Tests & Quality Checks

All automated tests run **100% offline** with synthetic fixtures, `fake-indexeddb`, `axe-core`, and strict MSW network interception (`onUnhandledRequest: 'error'`) — zero live X requests and zero real credentials:

```bash
pnpm typecheck   # Strict TypeScript across packages/shared, apps/web, apps/extension
pnpm lint        # ESLint + jsx-a11y + banned XSS sinks + pure-domain import boundaries
pnpm build       # Production SPA, standalone server & deterministic MV3 unpacked extension build
pnpm test        # Full unit, contract, storage, security, accessibility & integration suite
```

---

## 8. Release & Versioning

**X Bookmark Organizer** versions its two components independently using strict `MAJOR.MINOR.PATCH` [Semantic Versioning](https://semver.org/):

| Component | Source of Truth | Git Tag | Changelog |
| --- | --- | --- | --- |
| **Web App** (`@xbm/web`) | `apps/web/package.json` | `web-vX.Y.Z` | [apps/web/CHANGELOG.md](../apps/web/CHANGELOG.md) |
| **Browser Extension** (`@xbm/extension`) | `apps/extension/package.json` + `apps/extension/manifest.json` | `ext-vX.Y.Z` | [apps/extension/CHANGELOG.md](../apps/extension/CHANGELOG.md) |

### Where Versions Are Shown
- **Web App:** Displayed in the left sidebar footer (`App vX.Y.Z`) and inside **Sync & Extension**. When the extension is connected, the connected extension version (`Extension vX.Y.Z`) is reported over `PING_STATUS` and shown right alongside the app version.
- **Browser Extension:** Displayed in the extension popup header (`vX.Y.Z`) and in `chrome://extensions`. Automated manifest tests verify that `apps/extension/manifest.json` always stays in lockstep with `apps/extension/package.json`.

### Cutting a Release
1. Add user-facing release notes under `## [Unreleased]` in [apps/web/CHANGELOG.md](../apps/web/CHANGELOG.md) and/or [apps/extension/CHANGELOG.md](../apps/extension/CHANGELOG.md) (following [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)).
2. Preview the release plan without modifying files:
   ```bash
   pnpm release web patch --dry-run
   pnpm release ext minor --dry-run
   pnpm release both minor --dry-run
   ```
3. Run the release script to bump versions, promote `## [Unreleased]` to a dated section, run `typecheck` / `lint` / `build` / `test`, commit, and create annotated git tag(s):
   ```bash
   pnpm release web patch   # or minor / major / explicit X.Y.Z
   pnpm release ext patch
   pnpm release both minor
   ```
4. Push the commit and tag(s), then rebuild locally if needed:
   ```bash
   git push && git push --tags
   docker compose up -d --build
   # If the extension was bumped:
   docker build --target extension-export --output type=local,dest=./apps/extension/dist .
   ```

Useful flags: `--dry-run`, `--no-verify`, `--no-commit`, `--no-tag`, `--allow-empty-changelog`.
