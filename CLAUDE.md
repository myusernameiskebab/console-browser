# Glass Frame: AI road map

Controller-first browser on Electron 45 (Chromium). Plain JS, no build step, no framework.
**Read this file first. Open only the files and sections a task needs.** Use Grep with a
function name below and then Read with offset/limit. Don't read whole big files.

## Never read (no code, huge)
- `node_modules/` (467 MB), `package-lock.json` (3.7k lines)
- `dist/`, `test/file.bin`, screenshots / JSON reports written by tests
- `README.md` is for users (controls, features). Read it only for user-facing docs tasks.

## Architecture in 6 lines
1. `src/main.js` (main process): window, webview lockdown, keyboard shortcuts, sessions, network/privacy, downloads, IPC.
2. `src/preload.js` exposes `window.host.*` to the shell. **Every IPC call = `ipcMain.handle` in main.js + one line here.**
3. `src/shell/index.html` loads the scripts as **classic scripts sharing globals**, in this order:
   `settings.js → app.js → pages.js → extras.js → shortcuts.js → siteinfo.js`. A later file can use anything an earlier file defines.
4. Web pages are `<webview>` tags inside `#views`. Overlays (cursor, OSK, menus) draw on top of them.
5. All input becomes **logical buttons** → `press(btn)` / `release(btn)` in app.js (gamepad, keyboard `KEYMAP`).
6. UI buttons have `data-action="x"`, which runs `actions.x()`. `actions` is defined in app.js and extended with `Object.assign(actions, {...})` in pages.js, extras.js, shortcuts.js and siteinfo.js.

## File map: where things are (grep the symbol)
| File (lines) | Owns | Key symbols |
|---|---|---|
| `src/main.js` (~650) | window, Windows 11 Mica/Acrylic, F11/fullscreen, Chrome shortcuts, webview security, privacy, DoH/proxy, HTTPS-only, trackers, downloads, permissions, extensions loading, task manager | `createWindow`, `shortcutFor`, `handleShortcut`, `web-contents-created`, `setupBrowserSession`, `cfg` + `'settings-changed'`, `applyNetwork`, `isTracker`, `httpsUpgrade`, `loadExtensions`, `toggleAppFullscreen`, `GLASS_OK`/`applyMaterial`/`'set-material'`, `cookieParties`/`crossSite`/`'site-info'` |
| `src/adblock.js` (168) | Ghostery engine + uBO lists, cache, per-tab counts, allow list | `build`, `load`, `configure`, `onBeforeRequest`, `onHeadersReceived`, `status` |
| `src/preload.js` (42) | `window.host` bridge | the one-liners |
| `src/shell/settings.js` (231) | settings schema + storage, search engines, button glyphs | `load`/`save` (localStorage), `SETTING_DEFS`, `SETTINGS_CATEGORIES`, `SETTINGS_GROUPS`, `settings`, `setSetting`, `mainSettings`, `searchUrl`, `GLYPHS` |
| `src/shell/app.js` (1297) | core shell (sections below) | `state`, `actions`, `render`, `press` |
| `src/shell/pages.js` (603) | History, Downloads (+ bubble), Settings page UI, ad-block menu, permission prompts, appearance | `addHistory`, `renderHistoryPage`, `onDownloadUpdate`, `renderDownloadsPage`, `renderDlBubble`, `settingsRows`, `renderSettingsPage`, `onSettingChanged`, `renderAdblockMenu`, `showPermission`, `renderInternalPage` |
| `src/shell/extras.js` (~205) | bookmarks bar/folders/add, text prompts, last-tab popup, L3 guide, themes (colour the top bar) + glass toggle, zoom requests | `openPrompt`, `renderBookmarkBar`, `openBookmarkAdd`, `lastTabGuard`, `openGuide`, `applyTheme`, `THEME_VARS`, `glassOn` |
| `src/shell/shortcuts.js` (324) | Chrome-shortcut actions, window buttons for the cursor, find bar, task manager, bookmarks manager, clear-data dialog, sync between windows | `SHORTCUT_ACTIONS`, `runShortcut`, `windowControlAt`, `openFind`, `renderTaskManager`, `renderBookmarksPage`, `openClearData` |
| `src/shell/siteinfo.js` (~140) | site info popup from the address-bar button (`#site-btn`): connection, cross-site cookies per party, site permissions, ad blocker, site data | `openSiteInfo`, `cycleSitePerm`, `toggleCookieParty`, `SITE_PERMS` |
| `src/shell/index.html` (~365) | static DOM: `#chrome` top bar, `#stage` internal pages, `.overlay` layers (`data-layer=`), `#osk`, `#cursor` | grep the `id=` |
| `src/shell/styles.css` (~530) | all styles. Later blocks override earlier ones (compact top bar, `#omnibox`, `.si-*` popup, `html.glass` transparency are at the end) | grep the selector |

### app.js sections (approx. lines, grep the name to confirm)
- 1–66: constants, `state` (tabs, overlay, mode, cursor, osk)
- 67–240: URL/search parsing (`toUrl`, `parseShortcut`, `runLocalShortcut`), tabs (`newTab`, `ensureView`, `navigate`, `switchTab`, `closeTab`, `persistTabs`)
- 240–410: `actions`, zoom, overlays (`openOverlay`, `openSideMenu`, `closeOverlay`), context menu `openContextMenu`
- 411–530: rendering (`render`, `renderStrip`, `renderTiles`, `renderHub`, `toast`)
- 529–610: D-pad focus (`navItems`, `setFocus`, `focusDefault`, `moveFocus`, `activate`)
- 610–830: on-screen keyboard (`OSK_LAYERS`, `buildOsk`, `openOsk`, `oskKey`, `oskSubmit`, `pageEdit`)
- 833–975: virtual cursor + page mouse events (`moveCursor`, `shellClick`, `pageMouseDown/Up`, `pageClick`, `pageScroll`)
- 978–1130: `press`/`release`, video fullscreen, pad vs mouse switching, pointer hiding
- 1130–1297: `KEYMAP`, gamepad polling (`BTN`, `realPads`, `pollGamepads`, `rumble`, `applyGlyphs`), `boot`

## Recipes (only open the files listed)
- **New setting:** add a row to `SETTING_DEFS` (settings.js). If the main process needs it, add it to `mainSettings()` and handle it in main.js `'settings-changed'` / `cfg`. Side effects in the shell go in `onSettingChanged` (pages.js).
- **New IPC call:** `ipcMain.handle('name', ...)` in main.js (or adblock.js) + `name: () => ipcRenderer.invoke('name')` in preload.js. Main→shell events use `sendTo(contents, channel)` and `onX` in preload.
- **New button/menu entry:** markup in index.html with `data-nav data-action="foo"`, then `foo()` in the matching `Object.assign(actions, …)` block.
- **New keyboard shortcut:** `shortcutFor` in main.js maps keys to a name, and `SHORTCUT_ACTIONS` in shortcuts.js runs it.
- **Controller mapping:** `BTN` / `pollGamepads` → `press` in app.js.
- **New internal page:** section in index.html, `PAGE_TITLES`/`PAGE_ICONS` (app.js), `renderInternalPage` (pages.js).
- **Ad blocker:** adblock.js only, plus the ad-block rows in pages.js.
- **Theme / top bar colours:** `THEME_VARS` in extras.js. See-through bars: `html.glass` rules at the end of styles.css.
- **Site info popup row:** siteinfo.js only (+ an IPC call if it needs the main process).

## Conventions
- Keep the style: compact one-line functions, short comments explaining *why*, no new dependencies or build tools.
- Shell code runs sandboxed with no Node: it reaches the system only through `window.host`.
- Webviews are locked down in `will-attach-webview` (main.js). Don't loosen this.
- Persisted shell data = localStorage via `load`/`save`. `PRIVATE` windows save nothing.
- UI text: plain English, short. README also has a Portuguese section; update it when user-facing features change.

## Build / release
- `npm run dist:win`: installer + portable exe in `dist/` (local only). `npm run dist:linux` must run on Linux.
- Release: `npm version x.y.z` then `npm run release` (pushes main + tag). `.github/workflows/release.yml` builds NSIS + portable (Windows) and AppImage (Linux) and publishes the GitHub Release. Installed Setup copies and AppImages auto-update via electron-updater (`setupUpdates` in main.js; About row in pages.js). The portable exe, .deb and `npm start` (git mode) never self-install.

## Run / test
- `npm run start:windowed` (dev). `npm start` = full screen. `npm run start:kiosk`.
- `npx electron test/shortcuts.js` (no network). `npx electron test/adblock.js` (needs the internet).
- `npx electron test/smoke.js --windowed` (serve `test/` on port 8765 first).
- Tests write reports/screenshots. Read the JSON summary, not the images, unless something visual failed.
