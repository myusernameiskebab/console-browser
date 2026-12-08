// Console Browser — main process.
// One fullscreen window hosts the "shell" UI (src/shell). Web pages live in
// <webview> tags inside the shell so overlays (cursor, keyboard, tab switcher)
// can draw on top of them.
const { app, BrowserWindow, ipcMain, clipboard } = require('electron');
const path = require('path');

const args = process.argv.slice(1);
const KIOSK = args.includes('--kiosk');
const WINDOWED = args.includes('--windowed');
const SCREENSHOT = (args.find(a => a.startsWith('--screenshot=')) || '').split('=')[1];

// Gamepads must keep working when the window is in the background on some
// Linux compositors, and we never want throttling of the input loop.
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

let win;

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
ipcMain.handle('copy', (_e, text) => clipboard.writeText(String(text)));

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
