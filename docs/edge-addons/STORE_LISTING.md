# Microsoft Edge Add-ons Publishing Guide & Listing Kit

Everything you need to publish **X Bookmark Organizer** to the [Microsoft Edge Add-ons Store (Partner Center)](https://partner.microsoft.com/dashboard/microsoftedge/overview) — pre-flight steps, store-ready `.zip` packaging, copy-paste listing details, graphic asset mapping, privacy & permission justifications, and certification notes.

---

## 1. Pre-Flight Steps (Before Opening Partner Center)

1. **Ensure `PRIVACY.md` is live on GitHub `master`:**
   Microsoft Partner Center requires a publicly accessible HTTPS privacy policy URL:
   ```
   https://github.com/amirhoseinsalimi/x-bookmark-organizer/blob/master/PRIVACY.md
   ```
2. **Build the Edge Add-ons Store `.zip` Package:**
   ```bash
   pnpm package:edge
   ```
   This builds `apps/extension/dist-edge/` (MV3 with `background.service_worker`, no Chrome `"key"`, no Firefox `browser_specific_settings`), verifies all manifest constraints and referenced files, and creates:
   ```
   release/x-bookmark-organizer-v2.1.0-edge-addons.zip
   ```
3. **Register for the Microsoft Edge Program in Partner Center (Free):**
   - Visit [partner.microsoft.com/dashboard/microsoftedge/public/login](https://partner.microsoft.com/dashboard/microsoftedge/public/login).
   - Sign in with a personal Microsoft account (MSA) — or click **Sign-in options → Sign in with GitHub** — and choose **Individual account**. Registration for the **Microsoft Edge Add-ons** program is **free** (no registration fee for individual developers publishing extensions).

---

## 2. Packages Tab (Upload)

1. Click **Create new extension** in Partner Center.
2. Upload:
   ```
   release/x-bookmark-organizer-v2.1.0-edge-addons.zip
   ```
3. Confirm Partner Center validates **Manifest V3**, version `2.1.0`, name `X Bookmark Organizer`, and shows zero errors.
4. Click **Continue** to proceed to **Properties**.

---

## 3. Properties Tab (Copy & Paste)

- **Category:** `Productivity` *(or `Social`)*
- **Website URL:**
  ```
  https://github.com/amirhoseinsalimi/x-bookmark-organizer
  ```
- **Privacy Policy URL:**
  ```
  https://github.com/amirhoseinsalimi/x-bookmark-organizer/blob/master/PRIVACY.md
  ```
- **Support Contact Details:**
  - **Support Website:** `https://github.com/amirhoseinsalimi/x-bookmark-organizer/issues`
  - **Support Email:** *(optional — enter your developer email if Partner Center requires a contact email)*
- **Adult / Mature Content:** `No` (unchecked)

### Privacy & Permission Justifications (if prompted under Properties / Privacy)

- **Single Purpose Description:**
  ```text
  X Bookmark Organizer provides a local-first workspace inside Microsoft Edge to sync, search, filter, tag, back up, and batch-remove the user's own X (formerly Twitter) bookmarks.
  ```
- **`storage` justification:**
  ```text
  Used strictly with chrome.storage.session (restricted to TRUSTED_CONTEXTS) to persist ephemeral active sync or batch-removal job state across Manifest V3 service worker restarts. No sensitive credentials or cookies are stored, and session state clears automatically when the browser closes.
  ```
- **`scripting` justification:**
  ```text
  Used exclusively during user-confirmed batch unbookmarking to inject a single bundled local script (content/x-unbookmark-step.js) into the specific https://x.com/*/status/* tab being unbookmarked. The script verifies the signed-in account ID and target tweet article, then clicks X's standard remove-bookmark button ([data-testid="removeBookmark"]). It never runs in the background without explicit user confirmation and executes zero remote code.
  ```
- **Host permission (`https://x.com/*`) justification:**
  ```text
  Strictly scoped to https://x.com/* to support the extension's two core bookmark management actions when initiated by the user: (1) passive, read-only capture of the user's own X Bookmarks timeline on https://x.com/i/bookmarks* and https://x.com/i/history* via declared content scripts; and (2) navigating a temporary tab to individual bookmarked tweet URLs (https://x.com/*/status/*) to click X's unbookmark button after explicit user confirmation in the app. The extension never accesses other websites, Direct Messages, or account settings.
  ```
- **Remote code declaration:** `No` *(all JS, CSS, and font files are bundled inside the `.zip`; `content_security_policy.extension_pages` enforces `script-src 'self'` and `connect-src 'none'`).*
- **User data collection:** None — 100% of bookmark data stays locally in the user's browser IndexedDB and is never transmitted to the developer or any third party.

---

## 4. Store Listings Tab (English — `en-US`)

- **Extension Name (pulled from `manifest.json`):**
  ```
  X Bookmark Organizer
  ```
- **Short Description (pulled from `manifest.json`, 115 / 132 chars):**
  ```
  Local-first organizer for your X bookmarks — search, filter, tag, back up, and unbookmark directly in your browser.
  ```
- **Search Terms (up to 7 terms, max 30 chars each):**
  ```
  X bookmarks
  Twitter bookmarks
  bookmark organizer
  bookmark search
  bookmark tags
  bookmark backup
  unbookmark
  ```

### Description (Copy & Paste)

```text
Take control of your X (formerly Twitter) bookmarks — 100% locally in Microsoft Edge.

X Bookmark Organizer turns your scrolling bookmark list into a fast, searchable, taggable personal library with zero external servers, zero paid API keys, and zero tracking. Everything lives privately inside your browser's IndexedDB.

KEY FEATURES

• Instant Search & Multi-Facet Filtering
  Search across thousands of bookmarks by keyword or "exact phrase", filter by Images, Videos, Links, Untagged items, Author name or @handle, Posted or First Synced date range, and combine multiple custom tags.

• Custom Color-Coded Tags & Batch Tagging
  Create unlimited custom tags with high-contrast colors, tag individual bookmarks, or apply/remove tags in bulk with one-click Undo. Your tags are stored separately so re-syncing never overwrites them.

• Delete Bookmarks Directly from the App
  Stage bookmarks you no longer need (in batches of up to 25), review them in a clear in-app confirmation modal, and let the extension automatically remove them from your X Bookmarks — without ever deleting the original post.

• One-Click Auto-Sync & Slow Sync Protection
  Run Quick Sync (captures only new bookmarks) or Refetch All. The extension automatically opens your X Bookmarks tab, scrolls at a human-like pace with Slow Sync enabled by default (pausing 5 seconds every 5 pages), and returns you to the organizer when finished. Stop anytime without losing progress.

• Rich Feed, Quoted Media & Themes
  View inline photos and videos for both tweets and quoted tweets, switch between Auto, Light, and Dark themes, or toggle Privacy Mode to blur/hide media in public spaces.

• Portable JSON Backups
  Export your full bookmark library, custom tags, and staged items to a clean JSON file (zero cookies or tokens) and import anytime with Merge or Replace mode. Includes an optional 14-day backup reminder.

• Fast Keyboard & Address Bar Navigation
  – Press Alt+Shift+B from any tab to open or focus the organizer (customizable at edge://extensions/shortcuts)
  – Type "xbm" + Space in Edge's address bar (e.g. "xbm react") to jump straight into search
  – Use the compact toolbar popup for 1-click Quick Sync, Refetch All, or opening your library

BUILT FOR PRIVACY & SAFETY

• 100% Local-First: All data stays in your browser's IndexedDB. The organizer enforces a strict Content Security Policy (connect-src 'none') — nothing is uploaded to external servers, with zero analytics or telemetry.
• Least-Privilege & Open Source: Never reads or exports your X password or login cookies. Stops immediately with zero retries if X shows a rate limit, login prompt, or verification check.
• Fully auditable open-source code under the MIT License on GitHub.

DISCLAIMER

X Bookmark Organizer is an independent, open-source project and is not affiliated with, endorsed by, or sponsored by X Corp. "X" is a trademark of X Corp.
```

### Graphic Assets (Upload Mapping)

| Partner Center Field | File to Upload | Dimensions & Format |
| --- | --- | --- |
| **Extension Logo** (Required) | `docs/edge-addons/assets/store-logo-300.png` | `300×300` PNG (recommended Edge size, transparent padding) |
| **Screenshot 1** | `docs/chrome-web-store/assets/screenshot-1-feed-dark.png` | `1280×800` PNG — Main Bookmarks Feed (Dark) |
| **Screenshot 2** | `docs/chrome-web-store/assets/screenshot-2-search-filters.png` | `1280×800` PNG — Search & Multi-Tag Filtering |
| **Screenshot 3** | `docs/chrome-web-store/assets/screenshot-3-sync-modal.png` | `1280×800` PNG — Auto-Sync & Slow Sync Controls |
| **Screenshot 4** | `docs/chrome-web-store/assets/screenshot-4-staged-removal.png` | `1280×800` PNG — Batch Stage & Safe Removal |
| **Screenshot 5** | `docs/chrome-web-store/assets/screenshot-5-light-tags.png` | `1280×800` PNG — Light Mode & Custom Tags |
| **Small Promotional Tile** (Optional) | `docs/chrome-web-store/assets/promo-small-440x280.png` | `440×280` PNG |
| **Large Promotional Tile** (Optional) | `docs/chrome-web-store/assets/promo-marquee-1400x560.png` | `1400×560` PNG |

---

## 5. Availability Tab

- **Visibility:** `Public` *(or `Hidden` if you want to verify the live listing URL privately before making it public)*
- **Markets:** `All markets`

---

## 6. Submission Summary — Notes for Certification (Copy & Paste)

Paste this into the **Notes for certification** field before clicking **Publish**:

```text
X Bookmark Organizer is a 100% local-first, open-source Manifest V3 extension (MIT License: https://github.com/amirhoseinsalimi/x-bookmark-organizer).
No developer account, API key, or external login is required for the extension itself, and no user data ever leaves the browser (the organizer enforces `connect-src 'none'` and `script-src 'self'`).

How to test:
1. Click the toolbar icon -> "Open Organizer" (or press Alt+Shift+B) to open the local organizer workspace.
2. You can immediately test search, filtering, custom color-coded tags, Auto/Light/Dark themes, Privacy Mode, and JSON Backup & Restore by importing any JSON backup, OR while signed in to any X (x.com) account, click "Sync Bookmarks" -> "Quick Sync".
3. To verify safe batch unbookmarking: click "Stage for removal" on a synced bookmark, open the "Staged" view, and click "Remove from X" to see the explicit in-app confirmation modal before any temporary X tab is opened.

Permissions summary:
- `storage`: `chrome.storage.session` (TRUSTED_CONTEXTS only) for ephemeral active sync/removal task state.
- `scripting`: Injects bundled `content/x-unbookmark-step.js` on user-confirmed `https://x.com/*/status/*` tabs during batch unbookmarking. Zero remote code.
- `https://x.com/*`: Scoped strictly to X Bookmarks capture (`/i/bookmarks*`, `/i/history*`) and user-confirmed tweet unbookmarking (`/*/status/*`). Never accesses cookies, passwords, Direct Messages, or other sites.

Disclaimer: Independent open-source utility; not affiliated with or endorsed by X Corp.
```

---

## 7. Publishing Future Updates

Whenever you ship a new version:

1. Add release notes under `## [Unreleased]` in `CHANGELOG.md`.
2. Run `pnpm release patch` (or `minor` / `major`) to bump versions in lockstep, run all checks, commit, and tag.
3. Run `pnpm package:edge` to generate `release/x-bookmark-organizer-vX.Y.Z-edge-addons.zip`.
4. Open your extension in Partner Center → **Packages** → **Upload new package** → upload the new `.zip`, add brief release context in **Notes for certification**, and click **Publish**.
