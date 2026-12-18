# Chrome Web Store Publishing Guide & Listing Kit

Everything you need to publish **X Bookmark Organizer** to the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) — copy-paste descriptions, permission justifications, privacy disclosures, asset checklist, and step-by-step instructions.

---

## 1. Pre-Flight Steps (Before Opening the Dashboard)

1. **Push `PRIVACY.md` to GitHub `master`:**
   The Chrome Web Store requires a live, publicly accessible HTTPS privacy policy URL during review. Push your commits so this URL returns `200 OK`:
   ```
   https://github.com/amirhoseinsalimi/x-bookmark-organizer/blob/master/PRIVACY.md
   ```
2. **Build the Store-Ready `.zip` Package:**
   ```bash
   pnpm package:chrome
   ```
   This builds `apps/extension/dist-chrome-store/` (which automatically omits the local development `"key"` field that Chrome Web Store rejects on initial upload), verifies manifest limits and bundled files, and creates:
   ```
   release/x-bookmark-organizer-v2.1.0-chrome-web-store.zip
   ```
3. **Register a Chrome Web Store Developer Account** (if you haven't already):
   - Visit [chrome.google.com/webstore/devconsole](https://chrome.google.com/webstore/devconsole).
   - Sign in with the Google account you want to own the listing.
   - Pay the one-time **$5 USD** developer registration fee and enable 2-Step Verification on your Google account.
   - Complete the **Account** tab (contact email verification is required before publishing).

---

## 2. Package Tab (Upload)

1. Click **New Item** in the Developer Dashboard.
2. Upload `release/x-bookmark-organizer-v2.1.0-chrome-web-store.zip`.
3. Confirm the package parses cleanly as **Manifest V3** with version `2.1.0` and zero warnings.

---

## 3. Store Listing Tab (Copy & Paste)

### Product Details

- **Title (from `manifest.json`, max 75 chars):**
  ```
  X Bookmark Organizer
  ```
  > **Trademark note:** Keep the unofficial/non-affiliation disclaimer at the bottom of the Detailed Description (included below) so reviewers see clearly that this is an independent open-source utility and not affiliated with X Corp.

- **Summary (from `manifest.json` `description`, 115 / 132 chars):**
  ```
  Local-first organizer for your X bookmarks — search, filter, tag, back up, and unbookmark directly in your browser.
  ```

- **Category:**
  `Productivity` (or `Workflow & Planning`)

- **Language:**
  `English`

### Detailed Description (Copy & Paste)

```text
Take control of your X (formerly Twitter) bookmarks — 100% locally in your browser.

X Bookmark Organizer turns your scrolling bookmark list into a fast, searchable, taggable personal library with zero external servers, zero paid API keys, and zero tracking. Everything lives privately inside your browser's IndexedDB.

KEY FEATURES

• Instant Search & Multi-Facet Filtering
  Search across thousands of bookmarks by keyword or "exact phrase", filter by Images, Videos, Links, Untagged items, Author name or @handle, Posted or First Synced date range, and combine multiple custom tags.

• Custom Color-Coded Tags & Batch Tagging
  Create unlimited custom tags with high-contrast colors, tag individual bookmarks or apply/remove tags in bulk with one-click Undo. Your tags are stored separately so re-syncing never overwrites them.

• Delete Bookmarks Directly from the App
  Stage bookmarks you no longer need (in batches of up to 25), review them in a clear in-app confirmation modal, and let the extension automatically remove them from your X Bookmarks — without ever deleting the original post.

• One-Click Auto-Sync & Slow Sync Protection
  Run Quick Sync (captures only new bookmarks) or Refetch All. The extension automatically opens your X Bookmarks tab, scrolls at a human-like pace with Slow Sync enabled by default (pausing 5 seconds every 5 pages), and returns you to the organizer when finished. Stop anytime without losing progress.

• Rich Feed, Quoted Media & Themes
  View inline photos and videos for both tweets and quoted tweets, switch between Auto, Light, and Dark themes, or toggle Privacy Mode to blur/hide media in public spaces.

• Portable JSON Backups
  Export your full bookmark library, custom tags, and staged items to a clean JSON file (zero cookies or tokens) and import anytime with Merge or Replace mode. Includes an optional 14-day backup reminder.

• Fast Keyboard & Omnibox Navigation
  – Press Alt+Shift+B from any tab to open or focus the organizer
  – Type "xbm" + Space in Chrome's address bar (e.g. "xbm react") to jump straight into search
  – Use the compact toolbar popup for 1-click Quick Sync, Refetch All, or opening your library

BUILT FOR PRIVACY & SAFETY

• 100% Local-First: All data stays in your browser's IndexedDB. The organizer enforces a strict Content Security Policy (connect-src 'none') — nothing is uploaded to external servers, with zero analytics or telemetry.
• Least-Privilege & Open Source: Never reads or exports your X password or login cookies. Stops immediately with zero retries if X shows a rate limit, login prompt, or verification check.
• Fully auditable open-source code under the MIT License on GitHub.

DISCLAIMER

X Bookmark Organizer is an independent, open-source project and is not affiliated with, endorsed by, or sponsored by X Corp. "X" is a trademark of X Corp.
```

### Graphic Assets (Upload Mapping)

All assets are pre-generated in `docs/chrome-web-store/assets/` and validated against Chrome Web Store's exact dimensions and 24-bit no-alpha rules:

| Dashboard Field | File to Upload | Dimensions & Format |
| --- | --- | --- |
| **Store Icon** (Required) | `docs/chrome-web-store/assets/store-icon-128.png` | `128×128` PNG (96×96 art + 16px transparent padding) |
| **Screenshot 1** (Required) | `docs/chrome-web-store/assets/screenshot-1-feed-dark.png` | `1280×800` 24-bit PNG (no alpha) — Main Bookmarks Feed (Dark) |
| **Screenshot 2** | `docs/chrome-web-store/assets/screenshot-2-search-filters.png` | `1280×800` 24-bit PNG (no alpha) — Search & Multi-Tag Filtering |
| **Screenshot 3** | `docs/chrome-web-store/assets/screenshot-3-sync-modal.png` | `1280×800` 24-bit PNG (no alpha) — Auto-Sync & Slow Sync Controls |
| **Screenshot 4** | `docs/chrome-web-store/assets/screenshot-4-staged-removal.png` | `1280×800` 24-bit PNG (no alpha) — Batch Stage & Safe Removal |
| **Screenshot 5** | `docs/chrome-web-store/assets/screenshot-5-light-tags.png` | `1280×800` 24-bit PNG (no alpha) — Light Mode & Custom Tags |
| **Small Promo Tile** (Recommended) | `docs/chrome-web-store/assets/promo-small-440x280.png` | `440×280` 24-bit PNG (no alpha) |
| **Marquee Promo Tile** (Optional) | `docs/chrome-web-store/assets/promo-marquee-1400x560.png` | `1400×560` 24-bit PNG (no alpha) |

### Additional Fields

- **Official URL:** *(leave unset unless you verify a custom domain in Google Search Console)*
- **Homepage URL:** `https://github.com/amirhoseinsalimi/x-bookmark-organizer`
- **Support URL:** `https://github.com/amirhoseinsalimi/x-bookmark-organizer/issues`
- **Mature content:** Unchecked

---

## 4. Privacy Practices Tab (Copy & Paste)

### Single Purpose Description

```text
X Bookmark Organizer provides a local-first workspace inside the browser to sync, search, filter, tag, back up, and batch-remove the user's own X (formerly Twitter) bookmarks.
```

### Permission Justifications

Copy each justification into the corresponding box on the **Privacy practices** tab:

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

- **Are you using remote code?**
  Select: **`No, I am not using Remote code`**
  *(All JavaScript, CSS, and font files are bundled inside the extension package. `content_security_policy.extension_pages` enforces `script-src 'self'` and `connect-src 'none'`.)*

### Data Usage Disclosures

Under Chrome Web Store's Privacy Practices FAQ, **collecting** user data refers to transmitting data off the user's device to a developer or third-party server. Because X Bookmark Organizer enforces `connect-src 'none'` and keeps 100% of bookmark data locally inside browser IndexedDB:

1. **Leave all 9 Data usage checkboxes UNCHECKED** (accurately displaying *"will not collect or use your data"* on the store listing, while `PRIVACY.md` transparently documents all local-only IndexedDB storage).
2. **Certifications (check all three):**
   - [x] I do not sell or transfer user data to third parties, outside of the approved use cases
   - [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose
   - [x] I do not use or transfer user data to determine creditworthiness or for lending purposes
3. **Privacy Policy URL:**
   ```
   https://github.com/amirhoseinsalimi/x-bookmark-organizer/blob/master/PRIVACY.md
   ```

---

## 5. Distribution Tab

- **Visibility:** `Public` (or `Unlisted` first if you want to test the Chrome Web Store install link privately before making it public)
- **Pricing:** `Free`
- **Regions:** `All regions`

---

## 6. Optional Reviewer Notes (If Prompted / During Review)

If you add notes for the Chrome Web Store review team (under **Test instructions** on the Privacy tab if applicable):

```text
This extension is 100% local-first and open source (https://github.com/amirhoseinsalimi/x-bookmark-organizer).
No account or API key is required for the extension itself, and no data ever leaves the browser (the organizer page enforces connect-src 'none').

How to test:
1. Click the toolbar icon and select "Open Organizer" (or press Alt+Shift+B) to open the local organizer workspace.
2. You can test search, filtering, custom tags, themes, Privacy Mode, and Backup & Restore immediately by importing a JSON backup, OR while signed in to any X (x.com) account by clicking "Sync Bookmarks" -> "Quick Sync".
3. To test safe batch unbookmarking: click "Stage for removal" on any synced bookmark, open the "Staged" view, and click "Remove from X" to see the explicit confirmation modal before any temporary X tab is opened.
```

---

## 7. Publishing Future Updates

Whenever you ship a new version:

1. Add release notes under `## [Unreleased]` in `CHANGELOG.md`.
2. Run `pnpm release patch` (or `minor` / `major`) to bump versions in lockstep, run all checks, commit, and tag.
3. Run `pnpm package:chrome` to generate `release/x-bookmark-organizer-vX.Y.Z-chrome-web-store.zip`.
4. Open your item in the Chrome Web Store Developer Dashboard → **Package** → **Upload new package** → upload the new `.zip` and submit for review.

> **Important note on local unpacked `"key"` vs. Chrome Web Store ID:**  
> `apps/extension/dist/` keeps the pinned development `"key"` for local unpacked testing (`lmoojdjjgcampembkljnemnenejfonbe`), while `apps/extension/dist-chrome-store/` intentionally omits `"key"` so Chrome Web Store signs the package with its store-managed key. Once published, your Chrome Web Store listing will have its own permanent store Extension ID.
