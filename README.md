# X Bookmark Organizer

A local-first web app and browser extension to search, filter, tag, back up, organize, and **delete your X (formerly Twitter) bookmarks right from the app** — no paid API keys, no account sign-ups, and no third-party servers. Everything stays on your computer.

---

## Screenshots

### Browse & Tag Your Bookmarks
![X Bookmark Organizer feed view](docs/images/bookmarks-feed.jpg)

### Fast Search & Multi-Tag Filtering
![X Bookmark Organizer search and filter dock](docs/images/search-and-filters.png)

### Simple Browser Extension Bridge
![X Bookmark Organizer Bridge extension popup](docs/images/extension-popup.png)

---

## Features

- **Delete Bookmarks Directly from the App:** Tired of scrolling X to unbookmark posts one by one? Stage bookmarks in batches (up to 25 at a time), review them, and remove them directly from your X Bookmarks right inside the app—without ever deleting the original post.
- **100% Local & Private:** Runs on your own machine (`http://127.0.0.1:6101`). Nothing is uploaded to external servers, and there is zero tracking or analytics.
- **Instant Search & Filtering:** Search by keywords or `"exact phrases"`, filter by author name or `@username`, date range, images/videos/links, tags, or status, and sort the way you want — even with thousands of bookmarks.
- **Custom Tags:** Create, rename, color-code, and delete your own tags, or tag multiple bookmarks at once with one-click Undo.
- **JSON Backups:** Export your bookmarks and tags as a portable JSON file anytime, and merge or restore backups whenever you need.
- **Privacy Mode & Themes:** Hide remote X images, videos, and profile pictures until you click to load them. Switch between Auto, Light, and Dark themes.

---

## How to Install

### Prerequisites
- A Chromium-based desktop browser (Google Chrome, Chromium, Brave, or Edge)
- [Docker](https://docs.docker.com/get-docker/) (with Docker Compose)

### 1. Clone, Build & Start the App

```bash
git clone https://github.com/amirhoseinsalimi/x-bookmark-organizer.git
cd x-bookmark-organizer

# Build the browser extension into apps/extension/dist
docker build --target extension-export --output type=local,dest=./apps/extension/dist .

# Build and start the web app (runs in the background and restarts automatically)
docker compose up -d --build
```

### 2. Load the Browser Extension

1. Open `chrome://extensions` in your browser.
2. Turn on **Developer mode** (top-right switch).
3. Click **Load unpacked** and choose the `apps/extension/dist` folder.
4. Pin **X Bookmark Organizer Bridge** to your toolbar for easy access.

### 3. Open the App

Open **`http://127.0.0.1:6101`** in your browser *(make sure to use `127.0.0.1:6101`, not `localhost:6101`)*.

> Prefer to run without Docker using Node.js? See [Running Without Docker](docs/TECHNICAL.md#running-without-docker).

---

## How It Works

1. **Open your X Bookmarks:** Sign in to X in a browser tab and open **`https://x.com/i/bookmarks`** (on accounts with X's new History hub, this redirects automatically to `https://x.com/i/history` with the **Bookmarks** tab active).
2. **Connect the extension:** Click the **X Bookmark Organizer Bridge** icon in your browser toolbar, copy the **Pairing Token**, then open **Sync & Extension** in the app and paste it to connect.
3. **Sync your bookmarks:** Click **Refetch All** the first time to pull in your bookmarks, and use **Quick Sync** later to grab only new ones. You can press **Stop** at any time without losing what was already synced.
4. **Organize & clean up:** Search (`/` or `Ctrl+K`), filter, add custom tags, and export JSON backups from **Backup & Restore**. When you want to clean up old bookmarks, click **Stage for removal**, review them under **Staged**, and confirm removal in the extension popup (or open each post on X to unbookmark it yourself).

---

## Disclaimer

- **Unofficial project:** X Bookmark Organizer is an independent, open-source project and is **not** affiliated with, endorsed by, or sponsored by X Corp. "X" is a trademark of X Corp.
- **Use at your own discretion:** Because X does not offer a free personal bookmark API, syncing and unbookmarking work through your signed-in X web tab at a slow, human-like pace. Using unofficial browser tools may still go against X's Terms of Service or trigger rate limits or verification checks if overused.
- **Built for safety:** This app never reads or exports your X passwords or login cookies, never tries to bypass verification checks, and stops automatically if X shows a rate limit, login prompt, or verification screen.

---

## Technical Documentation & Changelogs

- **Technical Documentation** (architecture, security model, extension audit checklist, running without Docker, release workflow, troubleshooting, tests): **[docs/TECHNICAL.md](docs/TECHNICAL.md)**
- **Changelogs:** **[Web App](apps/web/CHANGELOG.md)** · **[Browser Extension](apps/extension/CHANGELOG.md)** (see [CHANGELOG.md](CHANGELOG.md))

---

## License

Released under the [MIT License](LICENSE).
