# Firefox Add-ons (AMO) Publishing Guide & Listing Kit

Everything you need to publish **X Bookmark Organizer** to [Firefox Add-ons (addons.mozilla.org / AMO)](https://addons.mozilla.org/developers/) — pre-flight checks, extension & source archive packaging, reviewer build instructions, copy-paste listing metadata, privacy disclosures, and asset mapping.

---

## 1. Pre-Flight Steps (Before Opening AMO Developer Hub)

1. **Build the AMO Extension Package & Source Code Archive:**
   ```bash
   pnpm package:firefox
   ```
   This builds `apps/extension/dist-firefox/` (with Mozilla's mandatory `browser_specific_settings.gecko.data_collection_permissions: { required: ["none"] }`, `gecko.strict_min_version: "140.0"`, `gecko_android.strict_min_version: "142.0"`, `background.scripts`, and no Chrome `"key"`), validates every AMO manifest rule, and generates **two** archives in `release/`:
   - **Extension package (upload in Step 1):** `release/x-bookmark-organizer-v2.1.0-firefox-amo.zip`
   - **Source code archive (upload in Step 2):** `release/x-bookmark-organizer-v2.1.0-firefox-source.zip`
     *(Required by Mozilla because the React organizer UI in `apps/web/` is compiled/bundled via Vite + TypeScript + Tailwind CSS.)*

2. **Optional Local Lint Check (if you want to run Mozilla's official linter before uploading):**
   ```bash
   npx --yes addons-linter release/x-bookmark-organizer-v2.1.0-firefox-amo.zip
   ```
   > **Expected non-blocking Android notice:** Because the manifest includes `omnibox` and `commands` (desktop conveniences that are gracefully feature-detected in `service-worker.ts`), `addons-linter` may emit a non-blocking `ANDROID_INCOMPATIBLE_API` warning when `gecko_android` is present. Desktop and Android both install and run cleanly.

3. **Create / Sign in to a Mozilla Developer Account (Free):**
   - Visit [addons.mozilla.org/developers](https://addons.mozilla.org/developers/).
   - Sign in with a Mozilla account (no registration fee; two-factor authentication is required for AMO developers) and accept the Firefox Add-on Distribution Agreement.

---

## 2. Submit Your Add-on (Upload Wizard)

Go to [addons.mozilla.org/developers/addon/submit/distribution](https://addons.mozilla.org/developers/addon/submit/distribution):

### Step 1 — Distribution Channel
- Select **`On this site`** (listed publicly on addons.mozilla.org).
- Click **Continue**.

### Step 2 — Upload Add-on Package
- Upload:
  ```
  release/x-bookmark-organizer-v2.1.0-firefox-amo.zip
  ```
- Under **Compatibility**, confirm:
  - [x] **Firefox** (minimum `140.0`)
  - [x] **Firefox for Android** (minimum `142.0`) — *(or uncheck Android if you prefer desktop-only for the initial release)*
- Wait for Mozilla's automated validation to pass with **0 errors** (manifest ID `x-bookmark-organizer@amirhoseinsalimi.dev`, MV3, `data_collection_permissions.required = ["none"]`).
- Click **Continue**.

### Step 3 — Source Code Submission
- **"Do you need to submit source code?"** → Select **`Yes`**.
  *(Required because `assets/app.js` and `assets/app.css` are bundled from TypeScript/React/Tailwind source via Vite.)*
- Upload:
  ```
  release/x-bookmark-organizer-v2.1.0-firefox-source.zip
  ```
- **Notes to Reviewers (Copy & Paste):**

```text
X Bookmark Organizer is a 100% local-first, open-source MV3 extension (MIT License: https://github.com/amirhoseinsalimi/x-bookmark-organizer).
No external servers, no analytics/telemetry, and zero user data collection (browser_specific_settings.gecko.data_collection_permissions.required = ["none"]). The organizer page enforces a strict CSP (script-src 'self'; connect-src 'none').

=== BUILD INSTRUCTIONS (Reproducing apps/extension/dist-firefox/) ===

Environment: Node.js >= 22 (tested with Node v24.16.0) and pnpm 12.8.1 (declared in package.json "packageManager", usable via `corepack enable`).

1. Unpack the uploaded source archive and cd into its root directory.
2. Run:
   pnpm install --frozen-lockfile
   pnpm build
3. The built Firefox add-on files match `apps/extension/dist-firefox/`.
   (Running `pnpm package:firefox` also produces `release/x-bookmark-organizer-v2.1.0-firefox-amo.zip`.)

Build details:
- `apps/web/` (React 19 + TypeScript + Tailwind CSS v4 + Vite 7) compiles into `apps/web/dist/` and is copied into `apps/extension/dist-firefox/` (`app.html`, `assets/app.js`, `assets/app.css`, bundled fonts, `theme-init.js`).
- `apps/extension/src/` (TypeScript + `@xbm/shared` Zod schemas) compiles with `minify: false` into `background/service-worker.js`, `content/x-main-observer.js`, `content/x-isolated-relay.js`, `content/x-unbookmark-step.js`, and `popup/popup.js`.
- All dependencies come directly from npm via `pnpm-lock.yaml`. Zero remote code is loaded or executed.

=== PERMISSION JUSTIFICATIONS ===

- `storage`: Used exclusively with `browser.storage.session` to track ephemeral active sync/removal job state across MV3 event page lifecycles.
- `scripting`: Used exclusively during user-confirmed batch unbookmarking to inject the bundled `content/x-unbookmark-step.js` helper into the target `https://x.com/*/status/*` tab to verify the signed-in account and tweet article before clicking X's standard remove-bookmark button.
- `https://x.com/*` host permission: Requested interactively via `browser.permissions.request` on Firefox MV3 before syncing or unbookmarking. Used only to (1) passively observe the user's own bookmarks on `https://x.com/i/bookmarks*` and `https://x.com/i/history*`, and (2) unbookmark user-confirmed tweets on `https://x.com/*/status/*`. Never accesses Direct Messages, cookies, passwords, or settings.
- `omnibox` / `commands`: Desktop convenience features cleanly feature-detected (`if (extRuntime.omnibox?.onInputChanged)`, `if (extRuntime.commands?.onCommand)`) so Android degrades gracefully.

=== HOW TO TEST ===

1. Click the toolbar icon -> "Open Organizer" (or press Alt+Shift+B on desktop).
2. You can immediately test search, filtering, custom tags, themes, Privacy Mode, and JSON Backup & Restore by importing any JSON backup, OR while signed in to X (x.com), click "Sync Bookmarks" -> "Quick Sync" and approve the `https://x.com/*` host permission prompt.
3. To verify safe batch unbookmarking: click "Stage for removal" on a synced bookmark, open the "Staged" view, and click "Remove from X" to see the explicit confirmation modal before any temporary X tab is opened.
```

- Click **Continue**.

---

## 3. Add-on Listing Details (Copy & Paste)

### Basic Details

- **Name (max 50 chars):**
  ```
  X Bookmark Organizer
  ```
- **Add-on URL (slug):**
  ```
  x-bookmark-organizer
  ```
  *(Creates `https://addons.mozilla.org/firefox/addon/x-bookmark-organizer/`)*
- **Summary (115 / 250 chars):**
  ```
  Local-first organizer for your X bookmarks — search, filter, tag, back up, and unbookmark directly in your browser.
  ```
- **Categories (select up to 2):**
  1. `Bookmarks`
  2. `Social & Communication`
- **Tags (optional, pick relevant ones):**
  ```
  bookmarks, twitter, x, organizer, search, tags, privacy, backup, productivity
  ```
- **License:**
  Select **`MIT License`** (built-in AMO dropdown option).
- **Version Notes (for v2.1.0):**
  ```text
  Initial Firefox Add-ons release (v2.1.0):
  - Local-first X bookmark organizer with instant search, multi-facet filters, custom color-coded tags, and portable JSON backups
  - Auto-sync (Quick Sync & Refetch All) with Slow Sync pacing enabled by default
  - Safe, user-confirmed batch unbookmarking (up to 25 items at a time)
  - Full Manifest V3 support for Firefox 140+ (Desktop) and Firefox for Android 142+ with built-in zero-data-collection consent declaration
  ```

### Description (Copy & Paste — AMO supports Markdown)

```markdown
Take control of your X (formerly Twitter) bookmarks — **100% locally in Firefox**.

**X Bookmark Organizer** turns your scrolling bookmark list into a fast, searchable, taggable personal library with zero external servers, zero paid API keys, and zero tracking. Everything lives privately inside your browser's IndexedDB.

**Key Features**

* **Instant Search & Multi-Facet Filtering:** Search across thousands of bookmarks by keyword or `"exact phrase"`, filter by Images, Videos, Links, Untagged items, Author name or `@handle`, Posted or First Synced date range, and combine multiple custom tags.
* **Custom Color-Coded Tags & Batch Tagging:** Create unlimited custom tags with high-contrast colors, tag individual bookmarks, or apply/remove tags in bulk with one-click Undo. Your tags are stored separately so re-syncing never overwrites them.
* **Delete Bookmarks Directly from the App:** Stage bookmarks you no longer need (in batches of up to 25), review them in an in-app confirmation modal, and let the extension automatically remove them from your X Bookmarks — without ever deleting the original post.
* **One-Click Auto-Sync & Slow Sync Protection:** Run **Quick Sync** (captures only new bookmarks) or **Refetch All**. The extension automatically opens your X Bookmarks tab, scrolls at a human-like pace with **Slow Sync** enabled by default (pausing 5 seconds every 5 pages), and returns you to the organizer when finished. Stop anytime without losing progress.
* **Rich Feed, Quoted Media & Themes:** View inline photos and videos for both tweets and quoted tweets, switch between Auto, Light, and Dark themes, or toggle Privacy Mode to blur/hide media in public spaces.
* **Portable JSON Backups:** Export your full bookmark library, custom tags, and staged items to a clean JSON file (zero cookies or tokens) and import anytime with Merge or Replace mode. Includes an optional 14-day backup reminder.
* **Fast Keyboard & Address Bar Navigation (Desktop):** Press `Alt+Shift+B` from any tab to open or focus the organizer (customizable in `about:addons`), type `xbm` + Space in Firefox's address bar (e.g. `xbm react`) to jump straight into search, or use the compact toolbar popup.

**First-Run Permission Note (Firefox MV3)**

On your first sync or removal, Firefox will ask you to allow access to `https://x.com/*` (or you can grant it anytime under `about:addons` → **X Bookmark Organizer** → **Permissions**).

**Built for Privacy & Safety**

* **100% Local-First & Zero Data Collection:** All data stays in your browser's IndexedDB. Enforces a strict Content Security Policy (`connect-src 'none'`) and declares `data_collection_permissions: ["none"]` — nothing is ever uploaded to external servers, with zero analytics or telemetry.
* **Least-Privilege & Open Source:** Never reads or exports your X password or login cookies. Stops immediately with zero retries if X shows a rate limit, login prompt, or verification check.
* **Fully auditable open-source code** under the MIT License on GitHub.

**Disclaimer**

X Bookmark Organizer is an independent, open-source project and is not affiliated with, endorsed by, or sponsored by X Corp. "X" is a trademark of X Corp.
```

### URLs & Support

- **Homepage:** `https://github.com/amirhoseinsalimi/x-bookmark-organizer`
- **Support Site:** `https://github.com/amirhoseinsalimi/x-bookmark-organizer/issues`
- **Support Email:** *(optional — leave blank if you prefer GitHub Issues)*
- **Requires payment / non-free services:** `No`

### Privacy Policy (Important AMO Detail)

On AMO, check **"This add-on has a privacy policy"** and paste the contents of [`PRIVACY.md`](../../PRIVACY.md) directly into the AMO Privacy Policy text box (AMO displays the policy text on your listing page rather than taking only an external URL).

---

## 4. Graphic Assets (Upload Mapping)

Reuse the verified 128×128 icon and 1280×800 screenshots (exact AMO recommended dimensions & 1.6:1 aspect ratio) already prepared in `docs/chrome-web-store/assets/`:

| AMO Field | File to Upload | Dimensions & Caption Suggestion |
| --- | --- | --- |
| **Add-on Icon** | `docs/chrome-web-store/assets/store-icon-128.png` | `128×128` PNG |
| **Screenshot 1** | `docs/chrome-web-store/assets/screenshot-1-feed-dark.png` | `1280×800` — Browse and organize your X bookmarks locally in Dark Mode |
| **Screenshot 2** | `docs/chrome-web-store/assets/screenshot-2-search-filters.png` | `1280×800` — Instant search, multi-tag filtering, author, media & date facets |
| **Screenshot 3** | `docs/chrome-web-store/assets/screenshot-3-sync-modal.png` | `1280×800` — One-click Quick Sync & Refetch All with Slow Sync pacing |
| **Screenshot 4** | `docs/chrome-web-store/assets/screenshot-4-staged-removal.png` | `1280×800` — Stage bookmarks and safely unbookmark in batches with confirmation |
| **Screenshot 5** | `docs/chrome-web-store/assets/screenshot-5-light-tags.png` | `1280×800` — Clean Light Mode with color-coded custom tags |

*(Promo tiles from Chrome Web Store are not used on AMO.)*

---

## 5. Publishing Future Updates

Whenever you ship a new version:

1. Add release notes under `## [Unreleased]` in `CHANGELOG.md`.
2. Run `pnpm release patch` (or `minor` / `major`) to bump versions in lockstep, run all checks, commit, and tag.
3. Run `pnpm package:firefox` to generate both:
   - `release/x-bookmark-organizer-vX.Y.Z-firefox-amo.zip`
   - `release/x-bookmark-organizer-vX.Y.Z-firefox-source.zip`
4. Open your add-on in the AMO Developer Hub → **Upload New Version** → upload the new extension `.zip`, answer **Yes** for source code, upload the matching source `.zip`, paste updated Version Notes, and submit.
