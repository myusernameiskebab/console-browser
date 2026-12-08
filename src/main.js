// Console Browser — main process.
// One fullscreen window hosts the "shell" UI (src/shell). Web pages live in
// <webview> tags inside the shell so overlays (cursor, keyboard, tab switcher)
// can draw on top of them.
const { app, BrowserWindow, ipcMain, clipboard, session, shell } = require('electron');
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
    fullscreen: !WINDOWED && !KIOSK,
    kiosk: KIOSK,
    autoHideMenuBar: true,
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
  win.loadFile(path.join(__dirname, 'shell', 'index.html'));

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
      if (win) win.webContents.send('open-tab', url);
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

ipcMain.handle('toggle-fullscreen', () => {
  if (!win || win.isKiosk()) return;
  win.setFullScreen(!win.isFullScreen());
});
ipcMain.handle('quit', () => app.quit());
ipcMain.handle('is-kiosk', () => KIOSK);
ipcMain.handle('ext-list', () => extStatus);
ipcMain.handle('ext-reload', () => loadExtensions());
ipcMain.handle('ext-open-folder', () => shell.openPath(EXT_DIR));
ipcMain.handle('copy', (_e, text) => clipboard.writeText(String(text)));

app.whenReady().then(async () => {
  await loadExtensions().catch(e => console.error('extensions:', e));
  createWindow();
});
app.on('window-all-closed', () => app.quit());
