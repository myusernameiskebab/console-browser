const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('host', {
  toggleFullscreen: () => ipcRenderer.invoke('toggle-fullscreen'),
  quit: () => ipcRenderer.invoke('quit'),
  isKiosk: () => ipcRenderer.invoke('is-kiosk'),
  extList: () => ipcRenderer.invoke('ext-list'),
  extReload: () => ipcRenderer.invoke('ext-reload'),
  extOpenFolder: () => ipcRenderer.invoke('ext-open-folder'),
  copy: (text) => ipcRenderer.invoke('copy', text),
  onContextMenu: (cb) => ipcRenderer.on('context-menu', (_e, p) => cb(p)),
  onOpenTab: (cb) => ipcRenderer.on('open-tab', (_e, url) => cb(url)),
});
