# Console Browser

A controller-first, couch-readable web browser in the style of a console
browser, for **Windows and Linux**, built on **Firefox**. Because it is real
Firefox, Firefox extensions from addons.mozilla.org install and work normally.

> The earlier Chromium (Electron) version lives on the `electron` branch.

## How it works

Console Browser is your installed Firefox, started with its own profile and a
built-in add-on:

- `firefox/profile-template/` – a big, console-style tab strip and toolbar
  (`userChrome.css`) and preferences (`user.js`). Copied into
  `firefox/profile/` at every launch, so your normal Firefox profile isn't touched.
- `firefox/extension/` – the **Console Browser Controller** add-on:
  - `controller.js` runs in every page: gamepad cursor, hold-A drag and text
    selection, scrolling, on-screen keyboard, menu, right-click menu, and a
    controller-friendly list for `<select>` dropdowns
  - `background.js` handles tabs, zoom, full screen, search and the dark theme
  - `pages/` – the Start page (new tab and home) and the Welcome controller guide
- `scripts/launch.mjs` – finds Firefox and starts it with that profile and
  add-on, using Mozilla's `web-ext` tool.

## Run

Needs **Firefox** (https://www.mozilla.org/firefox/) and **Node.js 20+**.

- Windows: double-click `launch-windows.bat` (or `npm install` then `npm start`)
- Linux: `./launch-linux.sh` (or `npm install` then `npm start`)
- Windowed instead of full screen: add `--windowed`, or `npm run start:windowed`
- Firefox somewhere unusual: set `FIREFOX=C:\path\to\firefox.exe`

Plug in an Xbox (or any "standard mapping") controller and press a button.

## Controls

| Controller | What it does |
|---|---|
| Left stick | Move the cursor (move focus on the Start page and in menus) |
| A | Click. **Hold A** to hold the left button: drag, select text |
| B | Back / close |
| X | Right-click menu; backspace on the keyboard; remove a favorite tile |
| Y | Address bar (on-screen keyboard); space on the keyboard |
| LT / RT | Zoom out / in (LT is Shift on the keyboard) |
| Right stick, D-pad up/down | Scroll |
| LB / RB | Previous / next tab |
| View | Full screen on/off |
| Menu | Menu (new/close tab, favorites, cursor speed, extensions, guide); Enter on the keyboard |

Clicking a text field opens the on-screen keyboard. A real mouse and keyboard
work as usual.

## Extensions

Open **Menu → Get Firefox extensions** (addons.mozilla.org) and install any
Firefox extension. They stay in the Console Browser profile between launches.
The add-on manager (`about:addons`) needs a mouse or keyboard, because Firefox
doesn't let add-ons run on its internal pages.

## Known limits

- The controller can't reach Firefox's own toolbar or `about:` pages; use the
  Menu, Y, LB/RB and B instead.
- Clicks are synthesized in the page, so a few sites that only accept "trusted"
  input (some games, CAPTCHAs, drag-and-drop file uploads) may need a mouse.
  Pop-ups opened by a controller click may be blocked.
- Gamepads only work on secure (`https://`) pages and the built-in pages.
- The controller add-on loads as a temporary add-on each launch (that's how
  `web-ext` runs unsigned add-ons on regular Firefox). To install it
  permanently, sign it on addons.mozilla.org: `npx web-ext sign`.
- The Snap version of Firefox on Ubuntu may refuse custom profiles. Use the
  Mozilla .deb or tarball.

## Development

- `npm run lint` – validate the add-on
- `node test/controller.test.mjs` – drives `controller.js` with a fake gamepad
  in headless Chromium (needs `playwright`) and saves screenshots
