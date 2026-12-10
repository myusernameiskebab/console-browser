// Console Browser — main process.
// One fullscreen window hosts the "shell" UI (src/shell). Web pages live in
// <webview> tags inside the shell so overlays (cursor, keyboard, tab switcher)
// can draw on top of them.
const { app, BrowserWindow, ipcMain, clipboard, session, shell, screen } = require('electron');
const path = require('path');
const fs = require('fs');

const args = process.argv.slice(1);
const KIOSK = args.includes('--kiosk');
const WINDOWED = args.includes('--windowed');
const SCREENSHOT = (args.find(a => a.startsWith('--screenshot=')) || '').split('=')[1];

// Gamepads must keep working when the window is in the background on some
// Linux compositors, and we never want throttling of the input loop.
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

let win;
// Full screen the user chose (View button / F11 / startup). A page's video going
// full screen must not change it: the video fills the app window instead.
let appFullscreen = false;

/* ---------------------------------------------------------------- hardware acceleration
 * Read before 'ready' (it can't change while running). Auto = on, unless the GPU
 * process crashed in the last session, then off until a launch goes fine. */
const LAUNCH_PREFS = path.join(app.getPath('userData'), 'launch-prefs.json');
let launchPrefs = { hwAccel: 'auto', gpuCrashed: false, startFullscreen: true };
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

function createWindow() {
  win = new BrowserWindow({
    width: 1600,
    height: 900,
    backgroundColor: '#0b0d10',
    fullscreen: !WINDOWED && !KIOSK && launchPrefs.startFullscreen !== false,
    kiosk: KIOSK,
    autoHideMenuBar: true,
    // No native frame or title bar: borderless in full screen. In a window, the
    // minimise / maximise / close buttons are drawn over the right end of the tab strip.
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#1f1f1f', symbolColor: '#f2f2f2', height: 42 },
    show: false,
    title: 'Console Browser',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
    },
  });
  win.removeMenu();
  win.once('ready-to-show', () => {
    if (appFullscreen && !KIOSK) win.setFullScreen(true);
    win.show();
  });
  // Zoom keys / Ctrl+wheel never zoom the browser's own UI, only pages (the shell handles them).
  win.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});
  win.webContents.on('zoom-changed', (_e, dir) => win.webContents.send('zoom-request', dir === 'in' ? 1 : -1));
  win.webContents.on('before-input-event', (e, input) => {
    if ((input.control || input.meta) && input.type === 'keyDown' && ['=', '+', '-', '0', 'Add', 'Subtract'].includes(input.key)) {
      e.preventDefault();
      win.webContents.send('zoom-request', input.key === '0' ? 0 : (input.key === '-' || input.key === 'Subtract') ? -1 : 1);
    }
  });
  appFullscreen = win.isFullScreen() || (!WINDOWED && !KIOSK && launchPrefs.startFullscreen !== false);
  win.loadFile(path.join(__dirname, 'shell', 'index.html'));

  // Tell the shell when the real mouse moves, so it can show the OS pointer again
  // (the controller cursor hides it). Polled because moves over web pages never reach the shell.
  let lastPt = null;
  const mouseTimer = setInterval(() => {
    if (!win || win.isDestroyed()) return clearInterval(mouseTimer);
    const p = screen.getCursorScreenPoint();
    if (lastPt && (p.x !== lastPt.x || p.y !== lastPt.y)) win.webContents.send('os-mouse-moved');
    lastPt = p;
  }, 120);

  if (SCREENSHOT) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        const img = await win.webContents.capturePage();
        require('fs').writeFileSync(SCREENSHOT, img.toPNG());
        app.quit();
      }, 4000);
    });
  }
}

// Lock down every <webview>: no node, no custom preload, sandboxed.
app.on('web-contents-created', (_e, contents) => {
  // F11 toggles full screen wherever keyboard focus is (the shell or a web page),
  // handled here before any page or the shell can swallow it.
  contents.on('before-input-event', (e, input) => {
    if (input.key !== 'F11' || input.control || input.alt || input.meta) return;
    e.preventDefault();
    if (input.type === 'keyDown' && !input.isAutoRepeat) toggleAppFullscreen();
  });
  // Page (video) full screen: Chromium would put the whole window into OS full screen.
  // Keep the window as the user had it; the shell makes the video fill the app instead.
  contents.on('enter-html-full-screen', () => {
    setTimeout(() => { if (win && !win.isDestroyed() && !KIOSK && win.isFullScreen() !== appFullscreen) win.setFullScreen(appFullscreen); }, 0);
  });
  contents.on('leave-html-full-screen', () => {
    setTimeout(() => { if (win && !win.isDestroyed() && !KIOSK && win.isFullScreen() !== appFullscreen) win.setFullScreen(appFullscreen); }, 50);
  });
  contents.on('will-attach-webview', (_ev, webPreferences, params) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    if (!/^https?:|^about:blank/.test(params.src || 'about:blank')) params.src = 'about:blank';
  });

  if (contents.getType() === 'webview') {
    // window.open / target=_blank -> open as a new tab in the shell.
    contents.setWindowOpenHandler(({ url }) => {
      if (win) win.webContents.send(cfg.popups === 'block' ? 'popup-blocked' : 'open-tab', url);
      return { action: 'deny' };
    });
    // Right-click (X on the controller) -> the shell draws its own big menu.
    contents.on('context-menu', (_ev, p) => {
      if (win) win.webContents.send('context-menu', {
        webContentsId: contents.id, linkURL: p.linkURL, srcURL: p.srcURL, mediaType: p.mediaType,
        selectionText: p.selectionText, isEditable: p.isEditable,
      });
    });
  }
});


/* ---------------------------------------------------------------- browser settings enforced here
 * The shell owns the settings and sends the relevant part with 'settings-changed'. */
let cfg = {
  dnt: true, thirdPartyCookies: 'allow', popups: 'tab', askDownload: false, openPdf: true,
  perms: { media: 'ask', geolocation: 'ask', notifications: 'block', 'clipboard-read': 'ask', midi: 'block', midiSysex: 'block' },
  sitePermissions: {},
};
ipcMain.handle('settings-changed', (_e, c) => {
  const netChanged = ['doh', 'proxyMode', 'proxyServer'].some(k => k in c && c[k] !== cfg[k]);
  cfg = Object.assign(cfg, c);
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

const pendingPermissions = new Map();
let permId = 0;
const ALWAYS_OK = new Set(['fullscreen', 'pointerLock', 'clipboard-sanitized-write', 'keyboardLock']);

function setupBrowserSession() {
  const ses = browserSession();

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
    cb({});
  });

  // Do Not Track / Global Privacy Control, and optional third-party cookie blocking.
  ses.webRequest.onBeforeSendHeaders((details, cb) => {
    const h = details.requestHeaders;
    if (cfg.dnt) { h['DNT'] = '1'; h['Sec-GPC'] = '1'; }
    if (cfg.language) h['Accept-Language'] = acceptLanguage();
    if ((cfg.thirdPartyCookies === 'block' || cfg.tracking === 'strict') && details.referrer && siteOf(details.referrer) !== siteOf(details.url)) delete h['Cookie'];
    cb({ requestHeaders: h });
  });
  ses.webRequest.onHeadersReceived((details, cb) => {
    if ((cfg.thirdPartyCookies === 'block' || cfg.tracking === 'strict') && details.referrer && siteOf(details.referrer) !== siteOf(details.url) && details.responseHeaders) {
      for (const k of Object.keys(details.responseHeaders)) if (k.toLowerCase() === 'set-cookie') delete details.responseHeaders[k];
    }
    cb({ responseHeaders: details.responseHeaders });
  });

  // Site permissions: per-site decision, else the default policy, else ask the user in the shell.
  const decide = (permission, origin) => {
    if (ALWAYS_OK.has(permission)) return 'allow';
    if (!(permission in cfg.perms)) return 'allow';
    const site = (cfg.sitePermissions[origin] || {})[permission];
    return site || cfg.perms[permission];
  };
  ses.setPermissionRequestHandler((_wc, permission, callback, details) => {
    let origin = '';
    try { origin = new URL(details.requestingUrl).origin; } catch {}
    const d = decide(permission, origin);
    if (d === 'allow') return callback(true);
    if (d === 'block' || !win) return callback(false);
    const id = ++permId;
    pendingPermissions.set(id, callback);
    win.webContents.send('permission-request', { id, origin, permission });
  });
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => decide(permission, requestingOrigin) === 'allow');

  // Downloads: save straight to the Downloads folder (or ask), report progress to the shell.
  let dlId = 0;
  ses.on('will-download', (_e, item) => {
    const id = ++dlId;
    downloadItems.set(id, item);
    if (cfg.blockRiskyDownloads !== false && RISKY_EXT.has(path.extname(item.getFilename()).toLowerCase())) {
      item.cancel();
      if (win) win.webContents.send('toast', `Blocked a risky download: ${item.getFilename()}`);
      return;
    }
    if (!cfg.askDownload) item.setSavePath(uniquePath(app.getPath('downloads'), item.getFilename()));
    const report = (state) => {
      if (!win) return;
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
function toggleAppFullscreen() {
  if (!win || win.isDestroyed() || KIOSK) return;
  appFullscreen = !win.isFullScreen();
  win.setFullScreen(appFullscreen);
}
ipcMain.handle('toggle-fullscreen', toggleAppFullscreen);
ipcMain.handle('quit', () => app.quit());
ipcMain.handle('titlebar-colors', (_e, color, symbolColor) => {
  try { if (win && !win.isDestroyed() && win.setTitleBarOverlay) win.setTitleBarOverlay({ color, symbolColor, height: 42 }); } catch {}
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
ipcMain.handle('is-kiosk', () => KIOSK);
ipcMain.handle('ext-list', () => extStatus);
ipcMain.handle('ext-reload', () => loadExtensions());
ipcMain.handle('ext-open-folder', () => shell.openPath(EXT_DIR));
ipcMain.handle('copy', (_e, text) => clipboard.writeText(String(text)));

app.whenReady().then(async () => {
  setupBrowserSession();
  await loadExtensions().catch(e => console.error('extensions:', e));
  createWindow();
});
app.on('window-all-closed', () => app.quit());
