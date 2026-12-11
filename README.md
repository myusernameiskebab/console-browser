# Glass Frame

A web browser you can drive with a game controller, for **Windows and Linux**,
built on Chromium (via **Electron**).

## Why Glass Frame exists

Glass Frame was made for setups where a controller is the main way you use the
PC, for example **Xbox mode on Windows** (the full screen, controller-first
experience) or a PC hooked up to a TV. Regular desktop browsers expect a mouse
and keyboard. Glass Frame supports a controller **natively** as a way to
navigate: a stick-driven cursor, D-pad focus between buttons, an on-screen
keyboard, tab switching on the bumpers, and large, couch-readable menus. A
mouse and keyboard still work too, with the usual Chrome shortcuts.

## Before you start: please read

- **Extensions are not really supported.** There is no extension store and no
  toolbar buttons or popups. You can load some unpacked Chrome-style
  extensions by hand (see [Extensions](#extensions)), but many will not work.
- **Some features are experimental.** This is an early prototype. Things can
  break, change or be missing.
- **Any bug can be reported.** See [Reporting bugs](#reporting-bugs).

## Download

Get the latest version from
[Releases](https://github.com/myusernameiskebab/console-browser/releases/latest):

- **Windows:** `Glass-Frame-Setup-x.y.z.exe` installs it and keeps it up to date
  by itself. `Glass-Frame-Portable-x.y.z.exe` runs without installing (no auto-updates).
- **Linux:** `Glass-Frame-x.y.z.AppImage` (make it executable, then run it). It also
  updates by itself.

Updates download in the background and install when you close Glass Frame.
Settings → About → Updates checks right away, and "Restart to update" installs
and reopens it. A copy run from source updates itself with git from the same place.
Windows SmartScreen may warn on first run because the installer isn't code-signed:
choose More info → Run anyway.

## Run it

Needs [Node.js](https://nodejs.org/) 20 or newer.

```bash
npm install
npm run start:windowed  # in a window (recommended while trying it out)
npm start               # full screen
npm run start:kiosk     # kiosk mode: full screen, leave only via Menu > Exit
```

Plug in an Xbox (or any XInput / "standard mapping") controller and press any
button so it is detected.

### Steam

Add the installed `Glass Frame.exe` (or the AppImage on Linux) to Steam with
**Add a Game > Add a Non-Steam Game**, not `npm start`. Turn the Steam overlay on
in Steam > Settings > In Game. Glass Frame notices that Steam launched it and
switches on what the overlay needs (GPU in the main process, continuous repaint).
If the overlay still doesn't show, add `--steam` to the launch options in the
game's Properties.

## Controller

| Button | What it does |
|---|---|
| Left stick | Move the cursor (web pages, tabs, toolbar, menus) |
| Right stick | Scroll |
| D-pad | Move focus between buttons and tiles |
| A | Select / click. Hold A to drag or select text |
| B | Back / close |
| X | Right-click menu on pages; close a focused tab; backspace on the keyboard |
| Y | Address bar; space on the keyboard |
| LB / RB | Previous / next tab |
| LT / RT | Zoom out / in |
| View | Full screen on / off |
| Menu | Open the menu |
| L3 (press the left stick) | Show or hide the controller guide |

PlayStation controllers work as well; button names on screen switch to
✕ ○ □ △ automatically.

## Keyboard and mouse

Most Chrome keyboard shortcuts work, for example Ctrl+T (new tab), Ctrl+W
(close tab), Ctrl+Shift+T (reopen closed tab), Ctrl+Tab (next tab), Ctrl+L
(address bar), Ctrl+F (find), Ctrl+D (bookmark), Ctrl+H (history), Ctrl+J
(downloads), Ctrl+, (settings), Ctrl+R / F5 (reload), Ctrl+ + / - / 0 (zoom)
and F11 (full screen). The full list is in Settings → Tabs and browsing →
Keyboard shortcuts.

## More about controllers

Xbox, PlayStation (DualSense, DualShock 4) and other "standard mapping"
controllers work. Button names on screen switch to ✕ ○ □ △ / L1 R1 L2 R2
automatically when a PlayStation controller is in use (or pick a style in
Settings → Controller). On PlayStation controllers the **PS button** opens the
Start page and a **touchpad click** opens the right-click menu (or the menu
outside web pages). On Linux, DualSense needs read access to its
`/dev/hidraw*` device for rumble; buttons work without it.

## Settings, History, Downloads

Open them from the menu (or Ctrl+, / Ctrl+H / Ctrl+J with a keyboard). Settings
is laid out like Edge's: a sidebar with **Search settings** (opens the
on-screen keyboard and searches every category) and the categories below.
Press A on a category to show it; move right to its rows. Every setting is a
row: press A to switch to the next option.

- Profiles: profile name (shown on the Start page), favorites, history,
  downloads, extensions
- Privacy and security: tracker blocking (Standard / Strict / Off, built-in
  list), clear data, cache size, delete cookies on close, history (remember /
  clear on close / never), GPC + Do Not Track, DNS over HTTPS, HTTPS-Only Mode
  with exceptions, proxy (system / none / manual), block risky file types,
  certificates (opens the Windows certificate manager)
- Ad blocker: on / off, what to block (ads / ads and trackers / ads,
  trackers and annoyances such as cookie banners), hide leftover ad boxes,
  automatic list updates, update now, and the sites where ads are allowed
- Search: default engine (incl. Perplexity, Wikipedia), show search terms in
  the address bar, address bar shortcuts: @google @bing @ddg @perplexity
  @wikipedia, `*` favorites, `%` open tabs, `^` history, `>` actions
  (e.g. "> settings"); each can be turned off
- Tabs and browsing: horizontal or vertical tabs, switch to new tabs, ask
  before closing multiple tabs, actions menu after selecting text, keyboard
  shortcuts list, recommended performance settings
- Shown as "Not available yet": search suggestions, safe browsing, tab and
  link previews, DRM video (needs Widevine)
- Appearance: page colour (Blue / Purple / Green / Red / Graphite), tab close
  buttons (all tabs / active tab only), default zoom
- Start, home, and new tabs: on startup (reopen last tabs / new tab / a
  website), what new tabs open (Start page / a website / blank), controller guide
- Share, copy and paste: copy the page address as plain address or title +
  address (also in the right-click menu as "Copy page address")
- Cookies and site permissions: third-party cookies, pop-ups, camera and
  microphone, location, notifications, clipboard, MIDI (Ask / Allow / Block);
  reset per-site decisions
- Controller: cursor style (Pointer / Circle) and size, cursor speed (Slow /
  Medium / Fast / Advanced, with sensitivity and response curve), button
  labels, dead zone, invert scrolling, vibration
- Languages: preferred language sent to websites, spell check
- Downloads: ask where to save, open PDFs in the browser, open folder
- System: hardware acceleration (Automatic / On / Off), restart
- Reset settings, About Glass Frame

The controller cursor works everywhere: web pages, the tab strip, the toolbar
and the Start / Settings / History / Downloads pages. A clicks whatever is
under it; X over a tab closes it. The D-pad switches to the white focus box
(menus and the keyboard still use it), and the left stick switches back.
While the controller is in use the mouse pointer is hidden (also inside web
pages); moving the real mouse shows it again and hides the controller cursor.

The app starts in full screen (Settings → System → Start in full screen;
`npm run start:windowed` still forces a window). When a video goes full screen
it fills the app window, over the tab strip and toolbar, without changing the
window itself; B leaves video full screen instead of going back.

The on-screen keyboard only appears when you use the controller. Clicking the
address bar (or a settings text field) with the mouse, or using a real
keyboard, gives a normal text box instead; text fields in web pages just take
keyboard input. The right stick scrolls web pages and the Settings, History and
Downloads pages (whatever is under the cursor).

Bookmarks bar under the toolbar (Settings → Appearance → Show bookmarks bar:
always / only on Start / never) with folders. The ☆ button bookmarks the
current page into the bar, a folder, a new folder or a Start page tile; X on
a bookmark removes it. Themes (Settings → Appearance): Edge blue, All black,
Midnight (dark blue-grey), Purple, Green, Red, Graphite.

Closing the last tab asks first ("Closing this tab will close the app") with a
Remember my choice box; change it later in Settings → Tabs and browsing.
The controller guide is a popup: press L3 (click the left stick) to open or
close it. It also shows on first launch.

Tabs have an X close button (middle click also closes a tab; with a
controller, focus a tab and press X).

Other keyboard shortcuts: Ctrl+T new tab, Ctrl+W close tab, Ctrl+L address,
Ctrl+R / F5 reload.

## Ad blocker

Glass Frame blocks ads itself, no extension needed. It uses the filter lists
and anti-ad scriptlets of **uBlock Origin** (plus EasyList, EasyPrivacy and
Peter Lowe's list) with the Ghostery adblocker engine, which understands
uBlock Origin's filter syntax. It blocks ad and tracker requests, hides ad
boxes on pages and runs uBlock Origin's scriptlets that defuse ad scripts.

- Settings → **Ad blocker**: turn it on or off, pick the lists, update them,
  manage the sites where ads are allowed.
- Menu (≡) on any site → **Allow ads on this site** (shows how many requests
  were blocked on the page) or **Block ads on this site**.
- The lists are downloaded the first time (a few seconds) and refreshed every
  4 days into `<profile>/adblock`. Nothing about you or your browsing is sent
  anywhere; downloading the public lists is the only network use.

Why not the uBlock Origin extension itself: it was built from source and
loaded into Electron, but Electron lacks extension APIs it needs at start-up
(`browserAction`, `webNavigation`, `contextMenus`, `privacy`), so its
background page crashes and it blocks nothing.

`test/adblock.js` loads real ad-heavy sites with the blocker on, with the site
allowed and with it off (needs the internet): `npx electron test/adblock.js`.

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

## Package installers and releases

```bash
npm run dist:linux   # AppImage + .deb  (run on Linux)
npm run dist:win     # NSIS installer + portable .exe  (run on Windows)
```

To publish a release, bump the version and push the tag. GitHub Actions
(`.github/workflows/release.yml`) builds Windows and Linux and publishes the
release that installed copies update from:

```bash
npm version 0.3.0     # commit + tag v0.3.0
npm run release       # push main and the tag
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
- `test/shortcuts.js` – presses every Chrome keyboard shortcut as real key events (focus in the
  browser UI, then inside a web page), checks the window buttons for the controller cursor and the
  download bubble, with a throwaway profile: `npx electron test/shortcuts.js`.

## Reporting bugs

Found something broken? Please open an issue at
<https://github.com/myusernameiskebab/console-browser/issues> and include:

- what you did and what happened,
- Windows or Linux, and which controller (if any),
- a screenshot if it helps.

## Known gaps

- DRM video (Netflix etc.) needs Widevine, which stock Electron does not ship.
- Extension support is partial (see above).
- Search suggestions, safe browsing and tab previews are not available yet.

## Credits and licenses

Glass Frame's own code is MIT licensed. The ad blocker uses:

- **uBlock Origin** filter lists and scriptlets, by Raymond Hill and
  contributors, GPLv3: <https://github.com/gorhill/uBlock>,
  <https://github.com/uBlockOrigin/uAssets>
- **EasyList** and **EasyPrivacy**, by The EasyList authors, GPLv3 or
  CC BY-SA 3.0: <https://easylist.to>
- **Peter Lowe's** ad server list: <https://pgl.yoyo.org/adservers/>
- **Ghostery adblocker** engine, MPL-2.0:
  <https://github.com/ghostery/adblocker>

The lists and scriptlets are downloaded at run time and are not part of this
repository, so they keep their own licenses. If you ever bundle uBlock Origin's
code or lists into Glass Frame itself, the combined work has to be distributed
under the GPLv3. The same credits are in Settings → About Glass Frame.

## Português

**Glass Frame** é um navegador para **Windows e Linux**, baseado no Chromium
(Electron), que se controla com um comando de consola.

**Porquê:** foi criado para quando usas, por exemplo, o **modo Xbox no
Windows** (ou um PC ligado à TV), onde precisas de um navegador que suporte
**nativamente** o comando como forma de navegação: cursor no analógico,
foco com o D-pad, teclado no ecrã, trocar de separador com LB / RB e menus
grandes, fáceis de ler no sofá. Rato e teclado também funcionam, com os
atalhos do Chrome.

**Importante:**

- **Bloqueador de anúncios incluído** (Definições → Ad blocker), com as
  listas de filtros do uBlock Origin. No menu (≡) de cada site podes
  permitir os anúncios só nesse site.
- **Sem suporte para extensões** (só suporte parcial a extensões
  descompactadas, colocadas à mão; muitas não funcionam).
- **Algumas funcionalidades são experimentais.** É um protótipo.
- **Qualquer bug pode ser reportado** em
  <https://github.com/myusernameiskebab/console-browser/issues>
  (diz o que fizeste, o que aconteceu, o sistema e o comando que usas).

**Como correr:** instala o Node.js 20+, depois `npm install` e
`npm run start:windowed` (ou `npm start` para ecrã inteiro).

**Steam:** adiciona o `Glass Frame.exe` instalado (ou o AppImage no Linux) com
**Adicionar um jogo > Adicionar um jogo não-Steam** e liga o overlay do Steam
(Definições > Em jogo). O Glass Frame percebe que foi aberto pelo Steam e ativa o
que o overlay precisa. Se o overlay não aparecer, põe `--steam` nas opções de
arranque (Propriedades do jogo).

**Transferir:** em [Releases](https://github.com/myusernameiskebab/console-browser/releases/latest)
há o instalador para Windows (`Glass-Frame-Setup`) e o AppImage para Linux. Os dois
atualizam-se sozinhos: a atualização é transferida em segundo plano e instalada quando
fechas o Glass Frame (ou já, em Definições → Sobre → Atualizações).
