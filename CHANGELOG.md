# Changelog

**X Bookmark Organizer** versions its two components independently using [Semantic Versioning](https://semver.org/):

| Component | Package | Tag Prefix | Changelog |
| --- | --- | --- | --- |
| **Web App** | `@xbm/web` | `web-vX.Y.Z` | [apps/web/CHANGELOG.md](apps/web/CHANGELOG.md) |
| **Browser Extension** | `@xbm/extension` | `ext-vX.Y.Z` | [apps/extension/CHANGELOG.md](apps/extension/CHANGELOG.md) |

Keeping the versions independent means web UI updates don't require rebuilding or reloading the browser extension, and extension fixes for X web changes can ship without touching the web app.

For release instructions, see [docs/TECHNICAL.md](docs/TECHNICAL.md#8-release--versioning).
