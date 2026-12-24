# X Bookmark Organizer

A self-contained, local-first browser extension for **Chrome, Firefox, and Microsoft Edge** to search, filter, tag, back up, organize, and **delete your X (formerly Twitter) bookmarks right from the app** — no paid API keys, no Docker or local servers, no pairing tokens, and no third-party servers. Everything stays in your browser.

---

## Screenshots

### Browse & Tag Your Bookmarks
![X Bookmark Organizer feed view](docs/images/bookmarks-feed.jpg)

### Fast Search & Multi-Tag Filtering
![X Bookmark Organizer search and filter dock](docs/images/search-and-filters.png)

---

## Features

- **Single Self-Contained Extension (Chrome, Firefox & Edge):** Install one extension—no Docker, no Node.js server, no localhost port, and no copy/pasting pairing tokens. Includes dedicated Manifest V3 builds for Google Chrome (and Chromium/Brave), Microsoft Edge, and Mozilla Firefox 140+ Desktop / 142+ Android.
- **Delete Bookmarks Directly from the App:** Stage bookmarks in batches (up to 25 at a time), review them in an in-app confirmation modal, and let the extension automatically open X and remove them from your X Bookmarks—without ever deleting the original post.
- **One-Click Auto-Sync & Slow Sync:** Click **Refetch All** or **Quick Sync** and the extension automatically opens your X Bookmarks tab, captures pages at a slow human-like pace (with a toggleable **Slow sync** setting—enabled by default—that pauses 5 seconds every 5 pages), and returns to the organizer when finished.
- **100% Local & Private:** All bookmarks and tags live strictly in your browser's IndexedDB. The organizer page enforces `connect-src 'none'`—nothing is uploaded to external servers, with zero tracking or analytics.
- **Rich Feed & Quoted Media:** Instant keyword / `"exact phrase"` search, multi-facet filtering, inline photos & videos for both tweets and quoted tweets, Privacy Mode, and Auto / Light / Dark themes.
- **Fast Navigation:** Open or focus the organizer anytime with **`Alt+Shift+B`**, by typing **`xbm`** in your browser's address bar (e.g., `xbm react` to search immediately), or via the compact toolbar popup.
- **Mobile & Tablet Ready:** Slide-over mobile menu, scroll-pinned Search & Filters bar accessible from any scroll depth, and clean touch targets across phones, tablets, and desktops.
- **Custom Tags & JSON Backups:** Color-coded custom tags, batch tagging with one-click Undo, and portable JSON export/import with a 14-day backup reminder.

---

## How to Install

### Install from Browser Store

- **Mozilla Firefox (140+ Desktop & 142+ Android):** Install directly from **[Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/x-bookmark-organizer/)**.

### Build & Load from Source

#### Prerequisites
- **Google Chrome** (or Chromium / Brave), **Microsoft Edge**, **or Mozilla Firefox 140+ Desktop / 142+ Android**
- [Node.js 22+](https://nodejs.org/) and [pnpm 10+](https://pnpm.io/) (to build from source)

#### 1. Clone & Build the Extension

```bash
git clone https://github.com/amirhoseinsalimi/x-bookmark-organizer.git
cd x-bookmark-organizer

pnpm install --frozen-lockfile
pnpm build
```

This creates deterministic Manifest V3 extension bundles for all three browsers:

| Browser | Build Output | Manifest Format |
| --- | --- | --- |
| **Google Chrome** (Chromium / Brave) | `apps/extension/dist` | MV3 Service Worker + pinned unpacked extension ID |
| **Microsoft Edge** | `apps/extension/dist-edge` | MV3 Service Worker (load unpacked or Edge Add-ons Store ready) |
| **Mozilla Firefox 140+ / Android 142+** | `apps/extension/dist-firefox` | MV3 Event Page (`background.scripts`) + `gecko` / `gecko_android` ID & AMO `data_collection_permissions` |

#### 2. Load the Extension

##### Google Chrome (and Chromium / Brave)
1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** (top-right switch).
3. Click **Load unpacked** and select the `apps/extension/dist` folder.
4. Pin **X Bookmark Organizer** to your toolbar for quick access.

##### Microsoft Edge
1. Open `edge://extensions` in Microsoft Edge.
2. Turn on **Developer mode** (left sidebar or bottom-left toggle).
3. Click **Load unpacked** and select the `apps/extension/dist-edge` folder (or run `pnpm package:edge` to generate the Microsoft Edge Add-ons Store `.zip` package).
4. Pin **X Bookmark Organizer** to your toolbar for quick access.

##### Mozilla Firefox (140+ Desktop / 142+ Android)
- **Recommended:** Install directly from **[Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/x-bookmark-organizer/)**.
- **Or load from source:**
  1. Open `about:debugging#/runtime/this-firefox` in Firefox.
  2. Click **Load Temporary Add-on…** and select `apps/extension/dist-firefox/manifest.json` (or run `pnpm package:firefox` to build AMO-ready extension and source archives).
  3. On your first sync or removal, click **Allow** when Firefox asks for permission to access `https://x.com/*` (or enable it under `about:addons` → **X Bookmark Organizer** → **Permissions**).

#### 3. Open the Organizer

- Click the **X Bookmark Organizer** icon in your toolbar and click **Open Organizer**
- Or press **`Alt+Shift+B`** from any tab (customizable at `chrome://extensions/shortcuts` in Chrome, `edge://extensions/shortcuts` in Microsoft Edge, or `about:addons` → gear icon → **Manage Extension Shortcuts** in Firefox)
- Or type **`xbm`** + Space in your browser's address bar (optionally followed by a search query)

---

## Migrating from the Older `127.0.0.1:6101` / Docker Version

Moving from `http://127.0.0.1:6101` to the standalone browser extension (Chrome, Microsoft Edge, or Firefox) changes the browser storage origin, so existing IndexedDB data does not transfer automatically:

1. In your previous `http://127.0.0.1:6101` instance, open **Backup & Restore** and click **Export JSON Backup**.
2. Install/reload the consolidated extension and open **X Bookmark Organizer**.
3. Open **Backup & Restore** and import that JSON file. All bookmarks, custom tags, and staged items are preserved.

---

## How It Works

1. **Make sure you are signed in to X** in the same browser profile.
2. **Sync your bookmarks:** Open **Sync** (or click **Quick Sync** / **Refetch All** in the toolbar popup). The extension automatically opens `https://x.com/i/bookmarks`, scrolls at a slow human-like pace, and returns you to the organizer when complete. You can press **Stop** anytime without losing synced progress.
3. **Organize & clean up:** Search (`/` or `Ctrl+K`), filter, add custom tags, view inline tweet and quoted-tweet media, and export JSON backups from **Backup & Restore**. When you want to clean up old bookmarks, click **Stage for removal**, review them under **Staged**, and confirm removal in the app.

---

## Disclaimer

- **Unofficial project:** X Bookmark Organizer is an independent, open-source project and is **not** affiliated with, endorsed by, or sponsored by X Corp. "X" is a trademark of X Corp.
- **Use at your own discretion:** Because X does not offer a free personal bookmark API, syncing and unbookmarking work through your signed-in X web session at a slow, human-like pace. Using unofficial browser tools may still go against X's Terms of Service or trigger rate limits or verification checks if overused.
- **Built for safety:** This extension never reads or exports your X passwords or login cookies, never tries to bypass verification checks, and stops automatically with zero retries if X shows a rate limit, login prompt, or verification screen.

---

## Technical Documentation, Privacy Policy & Changelog

- **Technical Documentation** (architecture, security model, pre-load extension audit checklist, release workflow, troubleshooting, tests): **[docs/TECHNICAL.md](docs/TECHNICAL.md)**
- **Privacy Policy:** **[PRIVACY.md](PRIVACY.md)**
- **Changelog:** **[CHANGELOG.md](CHANGELOG.md)**

---

## License

Released under the [MIT License](LICENSE).
