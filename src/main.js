// Glass Frame — main process.
// One fullscreen window hosts the "shell" UI (src/shell). Web pages live in
// <webview> tags inside the shell so overlays (cursor, keyboard, tab switcher)
// can draw on top of them.
const { app, BrowserWindow, ipcMain, clipboard, session, shell, screen, webContents, net } = require('electron');
const path = require('path');
const fs = require('fs');
const adblock = require('./adblock');

const args = process.argv.slice(1);
const KIOSK = args.includes('--kiosk');
const WINDOWED = args.includes('--windowed');
const SCREENSHOT = (args.find(a => a.startsWith('--screenshot=')) || '').split('=')[1];

// The app was called "Console Browser" before it became Glass Frame. Keep using
// the old profile folder (history, bookmarks, settings, extensions) if there is one.
{
  const appData = app.getPath('appData');
  const oldProfile = path.join(appData, 'Console Browser');
  const isDefault = path.resolve(app.getPath('userData')) === path.resolve(appData, 'Glass Frame');
  if (isDefault && fs.existsSync(oldProfile) && !fs.existsSync(path.join(appData, 'Glass Frame'))) {
    app.setPath('userData', oldProfile);
  }
}

// Gamepads must keep working when the window is in the background on some
// Linux compositors, and we never want throttling of the input loop.
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

// Steam overlay (added to Steam as a non-Steam game). Steam only hooks the process
// it launched, but Chromium draws in a separate GPU process, so move the GPU into
// the main process. Only when Steam launched us (or --steam / --in-process-gpu):
// a GPU crash then takes the whole app down. The overlay also needs fresh frames
// to draw on, so the window repaints continuously while focused (see createWindow).
const STEAM = args.includes('--steam') || args.includes('--in-process-gpu') ||
  ['SteamGameId', 'SteamOverlayGameId', 'SteamAppId', 'SteamClientLaunch'].some(k => process.env[k]);
if (STEAM) app.commandLine.appendSwitch('in-process-gpu');

// Each window remembers the full screen the user chose (win.appFullscreen: View
// button / F11 / startup). A page's video going full screen must not change it:
// the video fills the app window instead.

/* ---------------------------------------------------------------- hardware acceleration
 * Read before 'ready' (it can't change while running). Auto = on, unless the GPU
 * process crashed in the last session, then off until a launch goes fine. */
const LAUNCH_PREFS = path.join(app.getPath('userData'), 'launch-prefs.json');
let launchPrefs = { hwAccel: 'auto', gpuCrashed: false, startFullscreen: true, material: 'mica' };
try { launchPrefs = Object.assign(launchPrefs, JSON.parse(fs.readFileSync(LAUNCH_PREFS, 'utf8'))); } catch {}
function saveLaunchPrefs() { try { fs.mkdirSync(path.dirname(LAUNCH_PREFS), { recursive: true }); fs.writeFileSync(LAUNCH_PREFS, JSON.stringify(launchPrefs)); } catch {} }
const hwAccelOff = launchPrefs.hwAccel === 'off' || (launchPrefs.hwAccel === 'auto' && launchPrefs.gpuCrashed);
if (hwAccelOff) app.disableHardwareAcceleration();
if (launchPrefs.hwAccel === 'auto' && launchPrefs.gpuCrashed) {
  // Try the GPU again next time if this session runs without it.
  launchPrefs.gpuCrashed = false; saveLaunchPrefs();
}
app.on('child-process-gone', (_e, d) => {
  if (d.type === 'GPU' && d.reason !== 'clean-exit' && launchPrefs.hwAccel === 'auto') { launchPrefs.gpuCrashed = true; saveLaunchPrefs(); }
});

/* ---------------------------------------------------------------- Windows 11 transparency
 * Mica / Acrylic behind the top bar and the Start page (Settings > Appearance). Needs
 * Windows 11 22H2 (build 22621) or newer; elsewhere the window stays solid. */
const GLASS_OK = process.platform === 'win32' && +(require('os').release().split('.')[2] || 0) >= 22621;
const SOLID_BG = '#0b0d10';
function glassOf(m) { return GLASS_OK && (m === 'mica' || m === 'acrylic') ? m : null; }
function applyMaterial(win, m) {
  const g = glassOf(m) || 'none';
  if (!GLASS_OK || win.isDestroyed() || win.glassMat === g) return;
  win.glassMat = g;
  try { win.setBackgroundColor(g !== 'none' ? '#00000000' : SOLID_BG); win.setBackgroundMaterial(g); } catch {}
}

/* ---------------------------------------------------------------- extensions
 * Unpacked Chrome-style (WebExtension) extensions from <userData>/extensions.
 * Each sub-folder with a manifest.json is one extension. .zip files dropped
 * there are unpacked automatically. Electron supports only part of the
 * extension APIs (content scripts, storage, runtime, scripting, webRequest,
 * some tabs); toolbar buttons and popups are not shown. */
const EXT_DIR = path.join(app.getPath('userData'), 'extensions');
let extStatus = [];

function browserSession() { return session.fromPartition('persist:browser'); }
function extApi(ses) { return ses.extensions || ses; }   // Electron 36+ moved these to ses.extensions

async function unpackZips() {
  for (const f of fs.readdirSync(EXT_DIR)) {
    if (!/\.(zip|xpi)$/i.test(f)) continue;
    const dest = path.join(EXT_DIR, f.replace(/\.(zip|xpi)$/i, ''));
    if (fs.existsSync(dest)) continue;
    try { await require('extract-zip')(path.join(EXT_DIR, f), { dir: dest }); } catch (e) { extStatus.push({ name: f, error: 'Could not unzip: ' + e.message }); }
  }
}

async function loadExtensions() {
  fs.mkdirSync(EXT_DIR, { recursive: true });
  const ses = browserSession();
  const api = extApi(ses);
  for (const e of api.getAllExtensions()) api.removeExtension(e.id);
  extStatus = [];
  await unpackZips();
  for (const d of fs.readdirSync(EXT_DIR, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const dir = path.join(EXT_DIR, d.name);
    if (!fs.existsSync(path.join(dir, 'manifest.json'))) { extStatus.push({ name: d.name, error: 'No manifest.json in this folder' }); continue; }
    try {
      const ext = await api.loadExtension(dir, { allowFileAccess: true });
      extStatus.push({ name: ext.name, version: ext.version, id: ext.id });
    } catch (e) {
      extStatus.push({ name: d.name, error: String(e.message || e).slice(0, 200) });
    }
  }
  return extStatus;
}

/* ---------------------------------------------------------------- windows
 * The first window restores the last session. Ctrl+N opens another normal
 * window (starts with a new tab), Ctrl+Shift+N a private one: in-memory
 * partition, no history, nothing saved. */
const PRIVATE_PARTITION = 'private';
const privateSetup = new Set();
// The shell window that owns some webContents (the shell itself or one of its <webview>s).
function shellOf(contents) {
  if (!contents || contents.isDestroyed()) return null;
  const host = contents.getType() === 'webview' ? contents.hostWebContents : contents;
  const w = host && BrowserWindow.fromWebContents(host);
  return w && !w.isDestroyed() ? w : null;
}
function sendTo(contents, channel, ...a) { const w = shellOf(contents); if (w) w.webContents.send(channel, ...a); }
function senderWin(e) { const w = BrowserWindow.fromWebContents(e.sender); return w && !w.isDestroyed() ? w : null; }

function createWindow(opts = {}) {
  const first = !BrowserWindow.getAllWindows().length;
  const startFs = first && !WINDOWED && !KIOSK && launchPrefs.startFullscreen !== false;
  if (opts.private && !privateSetup.has(PRIVATE_PARTITION)) { privateSetup.add(PRIVATE_PARTITION); setupBrowserSession(session.fromPartition(PRIVATE_PARTITION)); }
  const win = new BrowserWindow({
    width: 1600,
    height: 900,
    backgroundColor: glassOf(launchPrefs.material) ? '#00000000' : SOLID_BG,
    ...(GLASS_OK ? { backgroundMaterial: glassOf(launchPrefs.material) || 'none' } : {}),
    fullscreen: startFs,
    kiosk: KIOSK,
    autoHideMenuBar: true,
    // No native frame or title bar: borderless in full screen. In a window, the
    // minimise / maximise / close buttons are drawn over the right end of the tab strip.
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: glassOf(launchPrefs.material) ? '#00000000' : '#1f1f1f', symbolColor: '#f2f2f2', height: 42 },
    show: false,
    title: 'Glass Frame',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
    },
  });
  win.removeMenu();
  win.glassMat = glassOf(launchPrefs.material) || 'none';
  win.appFullscreen = startFs;
  win.once('ready-to-show', () => {
    if (win.appFullscreen && !KIOSK) win.setFullScreen(true);
    win.show();
  });
  // Zoom keys / Ctrl+wheel never zoom the browser's own UI, only pages (the shell handles them).
  win.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});
  // Steam overlay draws on each presented frame; an idle page presents none, so the
  // overlay (Shift+Tab) wouldn't appear until something moved. ~60 fps, focused only.
  if (STEAM) {
    const tick = setInterval(() => { if (win.isDestroyed()) clearInterval(tick); else if (win.isFocused()) win.webContents.invalidate(); }, 16);
  }
  const sendState = () => { if (!win.isDestroyed()) win.webContents.send('window-state', { maximized: win.isMaximized(), fullscreen: win.isFullScreen() }); };
  ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'restore'].forEach(ev => win.on(ev, sendState));
  win.webContents.on('did-finish-load', sendState);
  const query = {};
  if (opts.private) query.private = '1';
  if (!first) query.fresh = '1';
  win.loadFile(path.join(__dirname, 'shell', 'index.html'), { query });

  // Tell the shell when the real mouse moves, so it can show the OS pointer again
  // (the controller cursor hides it). Polled because moves over web pages never reach the shell.
  let lastPt = null;
  const mouseTimer = setInterval(() => {
    if (!win || win.isDestroyed()) return clearInterval(mouseTimer);
    const p = screen.getCursorScreenPoint();
    if (lastPt && (p.x !== lastPt.x || p.y !== lastPt.y)) win.webContents.send('os-mouse-moved');
    lastPt = p;
  }, 120);

  if (SCREENSHOT && first) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        const img = await win.webContents.capturePage();
        require('fs').writeFileSync(SCREENSHOT, img.toPNG());
        app.quit();
      }, 4000);
    });
  }
  return win;
}

/* ---------------------------------------------------------------- keyboard shortcuts
 * Chrome's desktop shortcuts. Caught here, before the shell or a web page sees
 * the key, so they work wherever keyboard focus is. Window shortcuts run here;
 * the rest go to the shell window as 'shortcut' messages. */
const MAC = process.platform === 'darwin';
function shortcutFor(input) {
  const key = input.key, k = key.length === 1 ? key.toLowerCase() : key;
  const mod = MAC ? input.meta : input.control;
  const shift = input.shift, alt = input.alt;
  if (!mod && !alt) {
    if (key === 'F12') return 'devtools';
    if (key === 'F5') return 'reload';
    if (key === 'F6') return 'address';
    if (key === 'Escape' && shift) return 'taskmgr';
    if (key === 'BrowserBack') return 'back';
    if (key === 'BrowserForward') return 'forward';
    return null;
  }
  if (alt && !mod && !shift) {
    if (key === 'ArrowLeft') return 'back';
    if (key === 'ArrowRight') return 'forward';
    if (k === 'home') return 'start';
    return null;
  }
  if (!mod) return null;
  if (MAC && alt) {
    if (key === 'ArrowRight') return 'nexttab';
    if (key === 'ArrowLeft') return 'prevtab';
    if (k === 'i' || k === 'j') return 'devtools';
    return null;
  }
  if (alt) return null;
  if (key === 'Tab') return shift ? 'prevtab' : 'nexttab';
  if (key === 'PageDown') return 'nexttab';
  if (key === 'PageUp') return 'prevtab';
  if (shift) {
    switch (k) {
      case 't': return 'reopentab';
      case 'n': return 'newprivate';
      case 'o': return 'bookmarks';
      case 'b': return 'togglebmbar';
      case 'delete': case 'Delete': case 'backspace': case 'Backspace': return 'cleardata';
      case 'j': case 'i': case 'c': return 'devtools';
      case 'q': return 'quit';
      case 'r': return 'hardreload';
      case '+': case '=': return 'zoomin';
      case '_': case '-': return 'zoomout';
    }
    return null;
  }
  if (/^[1-8]$/.test(k)) return 'tab' + k;
  if (k === '9') return 'lasttab';
  switch (k) {
    case 't': return 'newtab';
    case 'w': case 'F4': return 'closetab';
    case 'n': return 'newwindow';
    case 'l': case 'e': case 'k': return k === 'l' ? 'address' : 'search';
    case 'f': case 'g': return k === 'f' ? 'find' : 'findnext';
    case 'd': return 'fav';
    case 'h': return MAC ? null : 'history';
    case 'y': return MAC ? 'history' : null;
    case 'j': return 'downloads';
    case 'r': return 'reload';
    case ',': return 'settings';
    case '[': return MAC ? 'back' : null;
    case ']': return MAC ? 'forward' : null;
    case '=': case '+': case 'Add': return 'zoomin';
    case '-': case 'Subtract': return 'zoomout';
    case '0': return 'zoomreset';
  }
  return null;
}
// Kept even when held down: these repeat like in Chrome.
const REPEATABLE = new Set(['nexttab', 'prevtab', 'zoomin', 'zoomout', 'back', 'forward', 'findnext']);
function handleShortcut(contents, e, input) {
  if (input.type !== 'keyDown') return;
  const act = shortcutFor(input);
  if (!act) return;
  e.preventDefault();
  if (input.isAutoRepeat && !REPEATABLE.has(act)) return;
  const w = shellOf(contents);
  if (act === 'newwindow') return createWindow();
  if (act === 'newprivate') return createWindow({ private: true });
  if (w) w.webContents.send('shortcut', act);
}

// Lock down every <webview>: no node, no custom preload, sandboxed.
app.on('web-contents-created', (_e, contents) => {
  // F11 toggles full screen wherever keyboard focus is (the shell or a web page),
  // handled here before any page or the shell can swallow it.
  contents.on('before-input-event', (e, input) => {
    if (input.key !== 'F11' || input.control || input.alt || input.meta) return handleShortcut(contents, e, input);
    e.preventDefault();
    if (input.type === 'keyDown' && !input.isAutoRepeat) toggleAppFullscreen(shellOf(contents));
  });
  // Ctrl+wheel over a page or the browser UI: the shell zooms the tab (never the browser UI).
  contents.on('zoom-changed', (_e, dir) => sendTo(contents, 'zoom-request', dir === 'in' ? 1 : -1));
  // Page (video) full screen: Chromium would put the whole window into OS full screen.
  // Keep the window as the user had it; the shell makes the video fill the app instead.
  const keepWindowFs = () => { const w = shellOf(contents); if (w && !KIOSK && w.isFullScreen() !== !!w.appFullscreen) w.setFullScreen(!!w.appFullscreen); };
  contents.on('enter-html-full-screen', () => setTimeout(keepWindowFs, 0));
  contents.on('leave-html-full-screen', () => setTimeout(keepWindowFs, 50));
  contents.on('will-attach-webview', (_ev, webPreferences, params) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    if (!/^https?:|^about:blank/.test(params.src || 'about:blank')) params.src = 'about:blank';
    if (params.partition !== 'persist:browser' && params.partition !== PRIVATE_PARTITION) params.partition = 'persist:browser';
  });

  if (contents.getType() === 'webview') {
    // window.open / target=_blank -> open as a new tab in the shell.
    contents.setWindowOpenHandler(({ url }) => {
      sendTo(contents, cfg.popups === 'block' ? 'popup-blocked' : 'open-tab', url);
      return { action: 'deny' };
    });
    // Right-click (X on the controller) -> the shell draws its own big menu.
    contents.on('context-menu', (_ev, p) => {
      sendTo(contents, 'context-menu', {
        webContentsId: contents.id, linkURL: p.linkURL, srcURL: p.srcURL, mediaType: p.mediaType,
        selectionText: p.selectionText, isEditable: p.isEditable,
      });
    });
    // A new page in a tab starts its own list of cross-site cookie parties.
    contents.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) cookieParties.delete(contents.id); });
    contents.once('destroyed', () => cookieParties.delete(contents.id));
  }
});


/* ---------------------------------------------------------------- browser settings enforced here
 * The shell owns the settings and sends the relevant part with 'settings-changed'. */
let cfg = {
  dnt: true, thirdPartyCookies: 'allow', popups: 'tab', askDownload: false, openPdf: true,
  perms: { media: 'ask', geolocation: 'ask', notifications: 'block', 'clipboard-read': 'ask', midi: 'block', midiSysex: 'block' },
  sitePermissions: {},
  cookieBlocks: {},   // { site: [other sites whose cookies are blocked there] }, from the site info popup
  updateAutoCheck: true,
};
ipcMain.handle('settings-changed', (_e, c) => {
  const netChanged = ['doh', 'proxyMode', 'proxyServer'].some(k => k in c && c[k] !== cfg[k]);
  cfg = Object.assign(cfg, c);
  adblock.configure(cfg);
  applyLanguage();
  if (netChanged || !networkApplied) applyNetwork();
  if (c.hwAccel && c.hwAccel !== launchPrefs.hwAccel) { launchPrefs.hwAccel = c.hwAccel; saveLaunchPrefs(); }
  if (typeof c.startFullscreen === 'boolean' && c.startFullscreen !== launchPrefs.startFullscreen) { launchPrefs.startFullscreen = c.startFullscreen; saveLaunchPrefs(); }
});
ipcMain.handle('relaunch', () => { app.relaunch(); app.exit(0); });
ipcMain.handle('gpu-info', () => ({ enabled: !hwAccelOff, status: app.getGPUFeatureStatus() }));

// Languages: Accept-Language header for sites, plus the spell checker.
function acceptLanguage() {
  const l = cfg.language || 'en-US', base = l.split('-')[0];
  return base === 'en' ? `${l},en;q=0.9` : `${l},${base};q=0.9,en;q=0.8`;
}
function applyLanguage() {
  if (!app.isReady()) return;
  const ses = browserSession();
  try {
    ses.setSpellCheckerEnabled(cfg.spellcheck !== false);
    if (cfg.language && process.platform !== 'darwin') {
      const avail = ses.availableSpellCheckerLanguages || [];
      const pick = [cfg.language, cfg.language.split('-')[0]].find(x => !avail.length || avail.includes(x));
      if (pick) ses.setSpellCheckerLanguages([pick]);
    }
  } catch (e) { console.warn('spellcheck:', e.message); }
}

// DNS over HTTPS and proxy.
let networkApplied = false;
function applyNetwork() {
  if (!app.isReady()) return;
  networkApplied = true;
  try {
    const mode = cfg.doh === 'off' ? 'off' : cfg.doh === 'secure' ? 'secure' : 'automatic';
    app.configureHostResolver({ secureDnsMode: mode, secureDnsServers: mode === 'off' ? [] : ['https://cloudflare-dns.com/dns-query'] });
  } catch (e) { console.warn('doh:', e.message); }
  const ses = browserSession();
  const server = (cfg.proxyServer || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const proxy = cfg.proxyMode === 'direct' ? { mode: 'direct' }
    : cfg.proxyMode === 'manual' && server ? { mode: 'fixed_servers', proxyRules: server }
    : { mode: 'system' };
  ses.setProxy(proxy).catch(e => console.warn('proxy:', e.message));
}

/* Tracking protection: known tracker / ad-tech hosts, blocked when loaded by another site.
 * Strict also blocks them on their own sites, a few more social trackers, and third-party cookies. */
const TRACKERS = ['doubleclick.net', 'google-analytics.com', 'googletagmanager.com', 'googlesyndication.com', 'googletagservices.com',
  'adservice.google.com', 'scorecardresearch.com', 'quantserve.com', 'connect.facebook.net', 'ads-twitter.com', 'analytics.twitter.com',
  'bat.bing.com', 'hotjar.com', 'mixpanel.com', 'segment.io', 'criteo.com', 'criteo.net', 'taboola.com', 'outbrain.com', 'adnxs.com',
  'amazon-adsystem.com', 'pubmatic.com', 'rubiconproject.com', 'openx.net', 'moatads.com', 'adsrvr.org', 'bluekai.com', 'krxd.net',
  'demdex.net', 'omtrdc.net', 'casalemedia.com', 'teads.tv', 'smartadserver.com', '2mdn.net', 'adform.net', 'analytics.tiktok.com',
  'clarity.ms', 'mc.yandex.ru', 'quantcount.com', 'chartbeat.com', 'branch.io', 'app-measurement.com'];
const STRICT_EXTRA = ['googleadservices.com', 'px.ads.linkedin.com', 'snap.licdn.com', 'tr.snapchat.com', 'sc-static.net', 'ct.pinterest.com',
  'static.ads-twitter.com', 'facebook.com/tr', 'platform.twitter.com', 'cdn.mxpnl.com', 'fullstory.com', 'newrelic.com', 'nr-data.net'];
let trackersBlocked = 0;
function isTracker(u, strict) {
  const host = u.hostname, hp = host + u.pathname;
  const hit = d => d.includes('/') ? hp.startsWith(d) || hp.includes('.' + d) : host === d || host.endsWith('.' + d);
  return TRACKERS.some(hit) || (strict && STRICT_EXTRA.some(hit));
}
const LOCAL_HOST = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\]|[^.]+$)|\.local$/;
// HTTPS-Only: upgrade http:// pages and resources, except local addresses and the user's exceptions.
function httpsUpgrade(u) {
  if (!cfg.httpsOnly || u.protocol !== 'http:' || LOCAL_HOST.test(u.hostname)) return null;
  if ((cfg.httpsExceptions || []).includes(u.hostname)) return null;
  u.protocol = 'https:';
  return u.toString();
}
const RISKY_EXT = new Set(['.bat', '.cmd', '.scr', '.vbs', '.vbe', '.ps1', '.hta', '.jar', '.pif', '.com', '.wsf', '.lnk']);

// Rough "same site" check: compare the last two labels of the host name.
function siteOf(u) {
  try { return new URL(u).hostname.split('.').slice(-2).join('.'); } catch { return ''; }
}

/* Cross-site cookies, per tab, for the site info popup (address bar button): the other
 * sites that used or set cookies on the tab's page, and whether they are blocked there. */
const cookieParties = new Map();   // webContents id -> Map(party site -> { site, origin })
function tabUrlOf(details) {
  try { const wc = details.webContentsId && webContents.fromId(details.webContentsId); if (wc && !wc.isDestroyed()) return wc.getURL(); } catch {}
  return details.referrer || '';
}
// { party, blocked } when a request goes to another site than the tab's page, else null.
function crossSite(details) {
  if (details.resourceType === 'mainFrame') return null;
  const top = siteOf(tabUrlOf(details)), party = siteOf(details.url);
  if (!top || !party || top === party) return null;
  const blocked = cfg.thirdPartyCookies === 'block' || cfg.tracking === 'strict' || ((cfg.cookieBlocks || {})[top] || []).includes(party);
  return { party, blocked };
}
function noteCookieParty(details, party) {
  const id = details.webContentsId;
  if (!id) return;
  let m = cookieParties.get(id);
  if (!m) cookieParties.set(id, m = new Map());
  if (!m.has(party)) { try { m.set(party, { site: party, origin: new URL(details.url).origin }); } catch {} }
}

const pendingPermissions = new Map();
let permId = 0;
const ALWAYS_OK = new Set(['fullscreen', 'pointerLock', 'clipboard-sanitized-write', 'keyboardLock']);

function setupBrowserSession(ses = browserSession()) {
  adblock.setupSession(ses);

  ses.webRequest.onBeforeRequest((details, cb) => {
    let u;
    try { u = new URL(details.url); } catch { return cb({}); }
    const up = httpsUpgrade(u);
    if (up) return cb({ redirectURL: up });
    if (cfg.tracking !== 'off' && details.resourceType !== 'mainFrame' && /^https?:$/.test(u.protocol)) {
      const strict = cfg.tracking === 'strict';
      const thirdParty = !details.referrer || siteOf(details.referrer) !== siteOf(details.url);
      if ((thirdParty || strict) && isTracker(u, strict)) { trackersBlocked++; return cb({ cancel: true }); }
    }
    const ad = adblock.onBeforeRequest(details);
    if (ad) return cb(ad);
    cb({});
  });

  // Do Not Track / Global Privacy Control, and third-party cookie blocking (everywhere, or per site from the site info popup).
  ses.webRequest.onBeforeSendHeaders((details, cb) => {
    const h = details.requestHeaders;
    if (cfg.dnt) { h['DNT'] = '1'; h['Sec-GPC'] = '1'; }
    if (cfg.language) h['Accept-Language'] = acceptLanguage();
    const x = h['Cookie'] && crossSite(details);
    if (x) { noteCookieParty(details, x.party); if (x.blocked) delete h['Cookie']; }
    cb({ requestHeaders: h });
  });
  ses.webRequest.onHeadersReceived((details, cb) => {
    const setCookie = details.responseHeaders ? Object.keys(details.responseHeaders).filter(k => k.toLowerCase() === 'set-cookie') : [];
    const x = setCookie.length && crossSite(details);
    if (x) {
      noteCookieParty(details, x.party);
      if (x.blocked) for (const k of setCookie) delete details.responseHeaders[k];
    }
    adblock.onHeadersReceived(details, details.responseHeaders);
    cb({ responseHeaders: details.responseHeaders });
  });

  // Site permissions: per-site decision, else the default policy, else ask the user in the shell.
  const decide = (permission, origin) => {
    if (ALWAYS_OK.has(permission)) return 'allow';
    if (!(permission in cfg.perms)) return 'allow';
    const site = (cfg.sitePermissions[origin] || {})[permission];
    return site || cfg.perms[permission];
  };
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    let origin = '';
    try { origin = new URL(details.requestingUrl).origin; } catch {}
    const d = decide(permission, origin);
    if (d === 'allow') return callback(true);
    const win = shellOf(wc);
    if (d === 'block' || !win) return callback(false);
    const id = ++permId;
    pendingPermissions.set(id, callback);
    win.webContents.send('permission-request', { id, origin, permission });
  });
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => decide(permission, requestingOrigin) === 'allow');

  // Downloads: save straight to the Downloads folder (or ask), report progress to the shell.
  // ids stay unique across restarts and sessions (the shell keeps old downloads in its list)
  ses.on('will-download', (_e, item, wc) => {
    const win = shellOf(wc) || BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
    const id = Date.now() * 100 + (++dlSeq % 100);
    downloadItems.set(id, item);
    if (cfg.blockRiskyDownloads !== false && RISKY_EXT.has(path.extname(item.getFilename()).toLowerCase())) {
      item.cancel();
      if (win) win.webContents.send('toast', `Blocked a risky download: ${item.getFilename()}`);
      return;
    }
    if (!cfg.askDownload) item.setSavePath(uniquePath(app.getPath('downloads'), item.getFilename()));
    const report = (state) => {
      if (!win || win.isDestroyed()) return;
      win.webContents.send('download', {
        id, state: state || item.getState(), filename: path.basename(item.getSavePath() || item.getFilename()),
        url: item.getURL(), path: item.getSavePath(), received: item.getReceivedBytes(), total: item.getTotalBytes(),
        paused: item.isPaused(), t: Date.now(),
      });
    };
    let last = 0;
    item.on('updated', () => { const now = Date.now(); if (now - last > 300) { last = now; report(); } });
    item.once('done', (_ev, state) => { report(state); downloadItems.delete(id); });
    setImmediate(() => report('progressing'));
  });
}

const downloadItems = new Map();
let dlSeq = 0;
function uniquePath(dir, name) {
  const ext = path.extname(name), base = path.basename(name, ext);
  let p = path.join(dir, name);
  for (let i = 1; fs.existsSync(p); i++) p = path.join(dir, `${base} (${i})${ext}`);
  return p;
}

ipcMain.handle('permission-response', (_e, id, allow) => {
  const cb = pendingPermissions.get(id);
  pendingPermissions.delete(id);
  if (cb) cb(!!allow);
});
ipcMain.handle('download-cancel', (_e, id) => { const it = downloadItems.get(id); if (it) it.cancel(); });
ipcMain.handle('download-pause', (_e, id) => { const it = downloadItems.get(id); if (!it) return; it.isPaused() ? it.resume() : it.pause(); });
ipcMain.handle('download-open', async (_e, p) => (fs.existsSync(p) ? shell.openPath(p) : 'File was moved or deleted'));
ipcMain.handle('download-show', (_e, p) => shell.showItemInFolder(p));
ipcMain.handle('download-open-folder', () => shell.openPath(app.getPath('downloads')));
ipcMain.handle('clear-data', async (_e, what) => {
  const ses = browserSession();
  if (what === 'cache' || what === 'all') await ses.clearCache();
  if (what === 'cookies' || what === 'all') {
    await ses.clearStorageData();
    await ses.clearAuthCache();
  }
});
ipcMain.handle('versions', () => ({ app: app.getVersion(), chrome: process.versions.chrome, electron: process.versions.electron }));

// The window's real state is the truth, so a toggle always flips what the user sees.
function toggleAppFullscreen(win) {
  if (!win || win.isDestroyed() || KIOSK) return;
  win.appFullscreen = !win.isFullScreen();
  win.setFullScreen(win.appFullscreen);
}
ipcMain.handle('toggle-fullscreen', e => toggleAppFullscreen(senderWin(e)));
ipcMain.handle('quit', () => app.quit());
ipcMain.handle('close-window', e => { const w = senderWin(e); if (w) w.close(); });
ipcMain.handle('new-window', (_e, priv) => { createWindow({ private: !!priv }); });
// Minimise / maximise / close for the controller cursor (the OS draws these buttons, so the shell can't click them itself).
ipcMain.handle('window-control', (e, what) => {
  const w = senderWin(e);
  if (!w) return;
  if (what === 'minimize') w.minimize();
  else if (what === 'maximize') { if (w.isMaximized()) w.unmaximize(); else w.maximize(); }
  else if (what === 'close') w.close();
});
// Task manager: memory and CPU of each tab's process, plus the whole browser.
ipcMain.handle('task-metrics', (_e, ids) => {
  const metrics = app.getAppMetrics();
  const byPid = new Map(metrics.map(m => [m.pid, m]));
  const mem = m => (m && m.memory ? m.memory.workingSetSize : 0), cpu = m => (m && m.cpu ? m.cpu.percentCPUUsage : 0);
  const tabs = {};
  for (const id of ids || []) {
    const wc = webContents.fromId(id);
    if (!wc || wc.isDestroyed()) continue;
    const m = byPid.get(wc.getOSProcessId());
    if (m) tabs[id] = { pid: m.pid, mem: mem(m), cpu: cpu(m) };
  }
  const sum = list => list.reduce((a, m) => ({ mem: a.mem + mem(m), cpu: a.cpu + cpu(m) }), { mem: 0, cpu: 0 });
  return { tabs, total: sum(metrics), browser: sum(metrics.filter(m => m.type === 'Browser')), gpu: sum(metrics.filter(m => m.type === 'GPU')) };
});
ipcMain.handle('titlebar-colors', (e, color, symbolColor) => {
  const win = senderWin(e);
  try { if (win && win.setTitleBarOverlay) win.setTitleBarOverlay({ color, symbolColor, height: 42 }); } catch {}
});
ipcMain.handle('cache-size', () => browserSession().getCacheSize());
ipcMain.handle('tracker-count', () => trackersBlocked);
ipcMain.handle('open-certificates', () => {
  if (process.platform === 'win32') { require('child_process').spawn('cmd.exe', ['/c', 'start', '', 'certmgr.msc'], { detached: true, stdio: 'ignore' }).unref(); return null; }
  return 'Certificates come from your system here: use your Linux certificate tools';
});

// Settings > Privacy: delete cookies and site data when closing.
let exitCleanupDone = false;
app.on('before-quit', (e) => {
  if (exitCleanupDone || !cfg.clearCookiesOnExit || !app.isReady()) return;
  e.preventDefault();
  exitCleanupDone = true;
  browserSession().clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage'] })
    .catch(() => {}).finally(() => app.quit());
});
ipcMain.handle('set-material', (_e, m) => {
  if (launchPrefs.material !== m) { launchPrefs.material = m; saveLaunchPrefs(); }
  for (const w of BrowserWindow.getAllWindows()) applyMaterial(w, m);
  return !!glassOf(m);
});

// Site info popup: cross-site cookie parties on the tab's page, and the site's own cookies.
const tabContents = id => { const wc = id && webContents.fromId(id); return wc && !wc.isDestroyed() ? wc : null; };
ipcMain.handle('site-info', async (_e, wcId) => {
  const wc = tabContents(wcId);
  if (!wc) return null;
  const site = siteOf(wc.getURL());
  const allBlocked = cfg.thirdPartyCookies === 'block' || cfg.tracking === 'strict';
  const blocks = (cfg.cookieBlocks || {})[site] || [];
  const parties = [...(cookieParties.get(wcId) || new Map()).values()].map(p => ({ ...p, blocked: allBlocked || blocks.includes(p.site) }));
  let cookies = 0;
  try { cookies = (await wc.session.cookies.get({ domain: site })).length; } catch {}
  return { site, parties, allBlocked, cookies };
});
ipcMain.handle('site-clear-data', async (_e, wcId) => {
  const wc = tabContents(wcId);
  if (!wc) return;
  const url = wc.getURL(), ses = wc.session;
  try {
    const list = await ses.cookies.get({ domain: siteOf(url) });
    await Promise.all(list.map(c => ses.cookies.remove(`http${c.secure ? 's' : ''}://${c.domain.replace(/^\./, '')}${c.path}`, c.name).catch(() => {})));
    await ses.clearStorageData({ origin: new URL(url).origin });
  } catch {}
});

ipcMain.handle('is-kiosk', () => KIOSK);
ipcMain.handle('ext-list', () => extStatus);
ipcMain.handle('ext-reload', () => loadExtensions());
ipcMain.handle('ext-open-folder', () => shell.openPath(EXT_DIR));
ipcMain.handle('copy', (_e, text) => clipboard.writeText(String(text)));

/* ---------------------------------------------------------------- updates
 * Three ways to update, picked by how Glass Frame was started:
 * - installer: the Windows Setup install and the Linux AppImage use electron-updater with GitHub Releases
 *   (package.json > build.publish; .github/workflows/release.yml builds a release for every vX.Y.Z tag).
 *   A newer version downloads in the background and installs when the app closes, or right away from
 *   Settings (silent install, then Glass Frame opens again by itself).
 * - git: running from source in a git checkout (npm start). Fetches origin/main and counts new commits;
 *   "Update now" does a fast-forward pull, then a restart applies it.
 * - release: portable exe or .deb. Asks the GitHub API for the latest release and links to it.
 * Settings > About > "Check for updates when Glass Frame starts" turns the automatic checks off. */
const { execFile } = require('child_process');
const APP_DIR = path.join(__dirname, '..');
// electron-updater can replace the NSIS install and an AppImage (APPIMAGE = its path), not the portable exe or a .deb.
const CAN_UPDATE = app.isPackaged && ((process.platform === 'win32' && !process.env.PORTABLE_EXECUTABLE_DIR) || (process.platform === 'linux' && !!process.env.APPIMAGE));
const UPD_MODE = CAN_UPDATE ? 'installer' : (!app.isPackaged && fs.existsSync(path.join(APP_DIR, '.git'))) ? 'git' : 'release';
// status: idle | checking | none | available | downloading | updating | ready | error
const APP_VERSION = require(path.join(APP_DIR, 'package.json')).version;   // app.getVersion() is Electron's when started oddly
let upd = { status: 'idle', mode: UPD_MODE, current: APP_VERSION };
const updater = () => require('electron-updater').autoUpdater;
function setUpd(s) {
  upd = Object.assign({}, upd, s);
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('update-status', upd);
}
const toastAll = msg => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('toast', msg); };
const errText = e => String((e && e.message) || e).trim().split('\n').pop().slice(0, 160);
// GIT_TERMINAL_PROMPT=0: never hang on a password prompt; a missing login becomes an error message instead.
const git = (...args) => new Promise((res, rej) => execFile('git', args, { cwd: APP_DIR, windowsHide: true, timeout: 60e3, env: Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: '0' }) },
  (e, out, err) => e ? rej(new Error((err || '').trim() || e.message)) : res(out.trim())));
const newer = (a, b) => { const p = v => String(v).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0); const x = p(a), y = p(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
const gitHead = async () => setUpd({ branch: await git('rev-parse', '--abbrev-ref', 'HEAD'), commit: await git('rev-parse', '--short', 'HEAD') });

async function gitCheck(auto) {
  setUpd({ status: 'checking', error: '' });
  try {
    await gitHead();
    await git('fetch', '--quiet', 'origin', 'main');
    const behind = +(await git('rev-list', '--count', 'HEAD..origin/main'));
    if (!behind) return setUpd({ status: 'none', checked: Date.now() });
    setUpd({ status: 'available', behind, latest: await git('log', '-1', '--format=%s', 'origin/main'), checked: Date.now() });
    if (auto) toastAll(`Glass Frame: ${behind} new update${behind > 1 ? 's' : ''} on GitHub. Settings → About to install.`);
  } catch (e) { setUpd({ status: 'error', error: /could not read|Authentication|denied|403|not found/i.test(e.message) ? 'GitHub sign-in needed (git fetch failed)' : errText(e) }); }
}
async function gitPull() {
  try {
    await gitHead();
    if (upd.branch !== 'main') return setUpd({ status: 'error', error: `This copy is on branch "${upd.branch}". Switch to main to update from here.` });
    if (await git('status', '--porcelain', '--untracked-files=no')) return setUpd({ status: 'error', error: 'This copy has local changes. Commit or stash them, then update.' });
    const before = await git('rev-parse', 'HEAD');
    setUpd({ status: 'updating', error: '' });
    await git('pull', '--ff-only', '--quiet', 'origin', 'main');
    const changed = await git('diff', '--name-only', before, 'HEAD');
    await gitHead();
    setUpd({ status: 'ready', needsInstall: /^package(-lock)?\.json$/m.test(changed) });
  } catch (e) { setUpd({ status: 'error', error: errText(e) }); }
}
async function releaseCheck(auto) {
  setUpd({ status: 'checking', error: '' });
  try {
    const r = await net.fetch('https://api.github.com/repos/myusernameiskebab/console-browser/releases/latest', { headers: { Accept: 'application/vnd.github+json' } });
    if (r.status === 404) throw new Error('No release on GitHub yet');
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
    const j = await r.json();
    if (!newer(j.tag_name, APP_VERSION)) return setUpd({ status: 'none', checked: Date.now() });
    setUpd({ status: 'available', version: String(j.tag_name).replace(/^v/, ''), url: j.html_url, checked: Date.now() });
    if (auto) toastAll(`Glass Frame ${upd.version} is available. Settings → About.`);
  } catch (e) { setUpd({ status: 'error', error: errText(e) }); }
}
function checkForUpdates(auto) {
  if (['checking', 'downloading', 'updating', 'ready'].includes(upd.status)) return;
  if (auto && cfg.updateAutoCheck === false) return;
  if (UPD_MODE === 'git') return gitCheck(auto);
  if (UPD_MODE === 'release') return releaseCheck(auto);
  updater().checkForUpdates().catch(e => setUpd({ status: 'error', error: errText(e) }));
}
function setupUpdates() {
  if (UPD_MODE === 'git') gitHead().catch(() => {});
  if (UPD_MODE === 'installer') {
    const u = updater();
    u.autoDownload = true;
    u.autoInstallOnAppQuit = true;
    u.on('checking-for-update', () => setUpd({ status: 'checking', error: '' }));
    u.on('update-not-available', () => setUpd({ status: 'none', checked: Date.now() }));
    u.on('update-available', i => setUpd({ status: 'downloading', version: i.version, percent: 0 }));
    u.on('download-progress', p => setUpd({ percent: Math.round(p.percent) }));
    u.on('update-downloaded', i => {
      setUpd({ status: 'ready', version: i.version });
      toastAll(`Glass Frame ${i.version} is ready. It installs when you close the app (or Settings → About).`);
    });
    u.on('error', e => setUpd({ status: 'error', error: errText(e) }));
  }
  setTimeout(() => checkForUpdates(true), 10e3);   // by then the shell has sent its settings (cfg.updateAutoCheck)
  setInterval(() => checkForUpdates(true), 6 * 3600e3);
}
ipcMain.handle('update-state', () => upd);
ipcMain.handle('update-check', () => { checkForUpdates(false); return upd; });
ipcMain.handle('update-install', () => {
  if (UPD_MODE === 'installer' && upd.status === 'ready') return updater().quitAndInstall(true, true);   // silent, then start again
  if (UPD_MODE === 'git' && upd.status === 'available') return gitPull();
  if (UPD_MODE === 'git' && upd.status === 'ready') { app.relaunch(); app.exit(0); }
  if (UPD_MODE === 'release' && upd.url) return shell.openExternal(upd.url);
});

app.whenReady().then(async () => {
  setupBrowserSession();
  await loadExtensions().catch(e => console.error('extensions:', e));
  createWindow();
  setupUpdates();
});
app.on('window-all-closed', () => app.quit());
