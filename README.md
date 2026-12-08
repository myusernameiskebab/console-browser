# Console Browser (prototype)

A controller-first, couch-readable web browser inspired by the console browsing
experience, for **Windows and Linux**, built on Chromium via **Electron**.

## Run

Needs Node.js 20+.

```bash
npm install
npm start               # fullscreen
npm run start:windowed  # in a window (handy while developing)
npm run start:kiosk     # kiosk mode: fullscreen, no way to leave except Menu > Exit
```

Plug in an Xbox (or any XInput / "standard mapping") controller and press any
button so Chromium exposes it.

## Controls

| Controller | What it does | Keyboard fallback |
|---|---|---|
| Left stick | Move the cursor on web pages, move focus in menus. Push past the top of the page to reach the toolbar and tabs | – |
| D-pad | Move focus between buttons/tiles (on pages: up/down scroll) | Arrow keys |
| A | Select / click. **Hold A** to hold the left mouse button (drag, select text) | Enter |
| B | Back / close | Esc |
| X | Right-click menu on pages; close a focused tab; remove a focused favorite; backspace on keyboard | – |
| Y | Address bar; space on keyboard | F6 |
| LT / RT | Zoom out / in (LT is Shift on the keyboard) | `-` / `=` |
| Right stick | Scroll | – |
| LB / RB | Previous / next tab | `[` / `]` |
| View | Full screen on/off | F11 |
| Menu | Menu (new/close tab, favorites, zoom, cursor speed, extensions, guide); Enter on keyboard | F3 |

Cursor speed (Slow / Medium / Fast, default Medium) is in the ⋯ menu.

Clicking a text field on a web page opens the on-screen keyboard automatically.

## Controllers

Xbox, PlayStation (DualSense, DualShock 4) and other "standard mapping"
controllers work. Button names on screen switch to ✕ ○ □ △ / L1 R1 L2 R2
automatically when a PlayStation controller is in use (or pick a style in
Settings → Controller). On PlayStation controllers the **PS button** opens the
Start page and a **touchpad click** opens the right-click menu (or the menu
outside web pages). On Linux, DualSense needs read access to its
`/dev/hidraw*` device for rumble; buttons work without it.

## Settings, History, Downloads

Open them from the menu (or Ctrl+, / Ctrl+H / Ctrl+J with a keyboard). Every
setting is a row: press A to switch to the next option.

- General: on startup (reopen last tabs / open a new tab / open a specific
  website), what new tabs open (Start page / a website you type / blank),
  search engine, default zoom, pop-ups, controller guide
- Controller: cursor speed (Slow / Medium / Fast / Advanced; Advanced adds
  cursor sensitivity 25–300% and a Standard / Dynamic / Linear response curve),
  button labels, stick dead zone, invert scrolling, vibration
- Privacy and security: Do Not Track + Global Privacy Control, third-party
  cookies, clear history on exit, clear history / cookies / cache / everything
- Site permissions: camera and microphone, location, notifications,
  clipboard, MIDI (Ask / Allow / Block), with a controller-friendly prompt;
  reset per-site decisions
- Downloads: ask where to save, open PDFs in the browser, open downloads folder
- System: hardware acceleration (Automatic / On / Off; Automatic turns it off
  for the next launch if the GPU process crashes), restart button
- History (search, remove entries with X, clear), Downloads (open, pause,
  resume, cancel, show in folder), Extensions, About

Other keyboard shortcuts: Ctrl+T new tab, Ctrl+W close tab, Ctrl+L address,
Ctrl+R / F5 reload.

## Extensions

Menu → **Extensions** → **Open extensions folder**, put an unpacked extension
folder (one with a `manifest.json`) or a `.zip` of one in there, then choose
**Reload extensions** and reload the page.

Electron runs Chrome-style extensions but supports only part of the extension
API: content scripts, `storage`, `runtime`, `scripting`, `webRequest`, and
parts of `tabs` work; toolbar buttons and popups are not shown, and the Chrome
Web Store can't install into it. Extensions that mainly change pages (dark
mode, page tweaks, many ad and tracker blockers' content filtering) work best.
Many Firefox add-ons are cross-browser: rename the `.xpi` to `.zip`, drop it in
the folder, and it loads if it doesn't rely on Firefox-only APIs.

## Branches

- `main` – this Electron (Chromium) version
- `firefox` – an experimental version that runs on real Firefox

## Package installers

```bash
npm run dist:linux   # AppImage + .deb  (run on Linux)
npm run dist:win     # NSIS installer + portable .exe  (run on Windows)
```

## How it works

- `src/main.js` – Electron main process: one fullscreen/kiosk window, locks down
  every `<webview>` (no Node, sandboxed), turns pop-ups into new tabs.
- `src/shell/` – the console UI: home screen, tabs, spatial focus navigation,
  Gamepad API polling loop, virtual cursor (sends real mouse events into the
  page), on-screen keyboard.
- Pages render in `<webview>` tags so the cursor, keyboard and tab switcher can
  draw on top of them.
- `test/smoke.js` – drives the real app headlessly and writes screenshots:
  `npx electron test/smoke.js --windowed` (serve `test/` on port 8765 first).

## Known gaps (prototype)

- Not yet tested with a physical controller on Windows/Linux.
- No history, downloads UI, settings page or per-site zoom yet.
- Default search engine is DuckDuckGo (`SEARCH_URL` in `src/shell/app.js`).
- DRM video (Netflix etc.) needs Widevine, which stock Electron doesn't ship.
