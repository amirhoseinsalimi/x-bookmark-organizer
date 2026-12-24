# Privacy Policy — X Bookmark Organizer

**Effective Date:** December 18, 2026  
**Last Updated:** December 24, 2026  
**Repository:** [github.com/amirhoseinsalimi/x-bookmark-organizer](https://github.com/amirhoseinsalimi/x-bookmark-organizer)

**X Bookmark Organizer** is an open-source, local-first browser extension designed to help you search, filter, tag, back up, and manage your X (formerly Twitter) bookmarks directly in your browser.

Your privacy is a core architectural constraint of this extension: **all bookmark data stays strictly on your device**. The extension has no backend server, no cloud database, no analytics, no telemetry, and no advertising or tracking SDKs.

---

## 1. Summary

- **Zero external data transmission:** X Bookmark Organizer never sends your bookmarks, X account details, tags, search queries, or browsing activity to the developer or any third-party server.
- **Technical enforcement:** The extension's organizer interface enforces a strict Content Security Policy (`connect-src 'none'; script-src 'self'`), technically blocking outbound `fetch`, `XMLHttpRequest`, or WebSocket connections from the organizer page.
- **No credentials accessed:** The extension never reads, stores, or exports your X password, login cookies (`auth_token`, `ct0`), or private authentication tokens.
- **100% open source:** All source code is publicly auditable under the MIT License in this GitHub repository.

---

## 2. Data Handled Locally on Your Device

To provide bookmark organization and management features, X Bookmark Organizer processes and stores the following data **strictly locally within your browser profile**:

| Data Category | What Is Stored Locally | Where It Is Stored | Purpose |
| --- | --- | --- | --- |
| **Synced X Bookmark Content** | Tweet text, tweet IDs, author display names, usernames, avatar URLs, timestamps, media URLs, external links, quoted tweet details, and bookmark order from your X Bookmarks timeline. | Browser **IndexedDB** (`xbm-local-db`) | Powers instant local search, filtering, browsing, and offline-ready organization. |
| **X Account Identifier** | Your numeric X user ID, `@username`, display name, and profile avatar URL detected from your signed-in X Bookmarks page. | Browser **IndexedDB** (`xbm-local-db`) | Isolates workspaces per X account and prevents accidental cross-account syncing or unbookmarking. |
| **User-Created Annotations & Tags** | Custom tag names, tag colors, tag assignments, and "Staged for removal" flags you create inside the app. | Browser **IndexedDB** (`xbm-local-db`) | Lets you categorize bookmarks and stage batches for removal without overwriting your tags on re-sync. |
| **App Preferences** | Theme preference (`Auto` / `Light` / `Dark`), Privacy Mode toggle, Slow Sync toggle, pagination settings, active account selection, and last JSON export timestamp. | Browser **IndexedDB** (`xbm-local-db`) and `localStorage` (theme mirror only) | Remembers your UI settings and prevents theme flash on load. |
| **Active Task Session State** | Ephemeral active job ID, job kind (`capture` or `removal`), and timestamp while a sync or batch unbookmarking task is running. | `chrome.storage.session` / `browser.storage.session` (restricted to `TRUSTED_CONTEXTS`, cleared on browser restart) | Tracks in-progress sync/removal state across Manifest V3 background lifecycles. |

**None of this data is ever transmitted to the developer or any third party.**

---

## 3. Direct Connections to X (`x.com` & X Media CDNs)

- **Syncing Bookmarks:** When you initiate **Quick Sync** or **Refetch All**, a read-only content script running strictly on `https://x.com/i/bookmarks*` and `https://x.com/i/history*` passively reads the bookmark timeline payloads already loaded by your signed-in X web session and relays them internally to your local extension database. The extension never accesses Direct Messages, Likes, Settings, or other X pages.
- **Unbookmarking Staged Items:** When you explicitly review and confirm a staged batch in the app, the extension opens a temporary X tab to each selected tweet URL (`https://x.com/*/status/*`), verifies the signed-in account and tweet article, and clicks X's standard remove-bookmark button on your behalf.
- **Viewing Inline Media:** When displaying bookmark images, avatars, or videos inside the organizer (and Privacy Mode is off), your browser loads media directly from X's official media hosts (`https://pbs.twimg.com`, `https://abs.twimg.com`, and `https://video.twimg.com`), as explicitly allowlisted in the extension's Content Security Policy. Enabling **Privacy Mode** hides media previews in the feed.

---

## 4. Browser Permissions Explained

X Bookmark Organizer requests only the minimum permissions required for its single purpose:

- **`storage`:** Used strictly with `chrome.storage.session` / `browser.storage.session` (`TRUSTED_CONTEXTS` only) to track ephemeral active sync/removal task state across Manifest V3 background lifecycles.
- **`scripting`:** Used strictly during user-confirmed batch unbookmarking to inject a single, bundled verification-and-click script (`content/x-unbookmark-step.js`) onto the specific `https://x.com/*/status/*` tab being unbookmarked. No remote code is ever downloaded or executed.
- **Host permission (`https://x.com/*`):** Required so the extension can passively read your X Bookmarks pages during sync and navigate to/interact with individual tweet pages during user-confirmed unbookmarking. The extension does not request `<all_urls>`, `cookies`, `tabs`, `history`, or `webRequest`.

---

## 5. JSON Backups & User Control

- **Portable JSON Exports:** You may optionally export your local bookmarks, tags, and staging state as a `.json` file to your own computer using **Backup & Restore → Export JSON Backup**. Exported files contain zero cookies, passwords, or authentication tokens. You are solely responsible for safeguarding any backup files you save locally.
- **Deleting Your Data:** Because all data is stored locally in your browser, you have complete control over it at all times. Uninstalling the extension or clearing the extension's browser site data permanently deletes all IndexedDB, `localStorage`, and session data stored by X Bookmark Organizer.

---

## 6. Browser Store Policy Compliance (Chrome Web Store, Microsoft Edge Add-ons & Firefox Add-ons)

X Bookmark Organizer's use of information received from browser APIs and web pages adheres strictly to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq) (including the **Limited Use** requirements), the [Microsoft Edge Add-ons Store Developer Policies](https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies), and the [Mozilla Add-on Policies](https://extensionworkshop.com/documentation/publish/add-on-policies/):

- **Zero data collection declaration:** The Firefox Add-ons (AMO) manifest explicitly declares `browser_specific_settings.gecko.data_collection_permissions.required = ["none"]`, reflecting that zero personal or technical data is collected or transmitted off-device.
- User data is processed exclusively on your device to provide the user-facing bookmark organization, search, tagging, backup, and user-confirmed unbookmarking features described in the store listing.
- User data is never sold, rented, or transferred to third parties.
- User data is never used for advertising, profiling, creditworthiness, or lending purposes.
- No human (including the developer) reads or has access to your bookmark data unless you voluntarily attach information to a public support issue.

---

## 7. Children's Privacy

X Bookmark Organizer is a general-purpose utility for managing X bookmarks and does not knowingly collect personal information from anyone, including children under 13.

---

## 8. Changes to This Privacy Policy

If the extension's data practices ever change, this Privacy Policy will be updated in this repository with a revised **Last Updated** date before the corresponding extension update is published.

---

## 9. Contact & Support

If you have questions, privacy concerns, or security reports regarding X Bookmark Organizer, please open an issue on the official GitHub repository:

- **GitHub Issues:** [https://github.com/amirhoseinsalimi/x-bookmark-organizer/issues](https://github.com/amirhoseinsalimi/x-bookmark-organizer/issues)
