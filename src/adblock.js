// Glass Frame — built-in ad blocker.
//
// Uses uBlock Origin's filter lists and scriptlets (plus EasyList, EasyPrivacy and
// Peter Lowe's list) with the Ghostery adblocker engine, which reads uBlock
// Origin's filter syntax. Network requests are checked in main.js's existing
// webRequest handlers (Electron allows only one listener per event), and a small
// preload registered on the browser sessions hides ad elements and runs the
// anti-ad scriptlets. Nothing is sent anywhere: the only network use is
// downloading the public filter lists.
'use strict';
const { app, ipcMain, net, webContents } = require('electron');
const path = require('path');
const fs = require('fs');
const { ElectronBlocker, fromElectronDetails, adsLists, adsAndTrackingLists, fullLists } = require('@ghostery/adblocker-electron');
const PRELOAD_PATH = require.resolve('@ghostery/adblocker-electron-preload');

const PRESETS = { ads: adsLists, adstrack: adsAndTrackingLists, full: fullLists };
const MAX_AGE = 4 * 24 * 3600e3;   // refresh the lists every 4 days
const DIR = () => path.join(app.getPath('userData'), 'adblock');
const META = () => path.join(DIR(), 'meta.json');

let opts = { enabled: true, preset: 'adstrack', cosmetic: true, autoUpdate: true, allow: [] };
let blocker = null, blockerPreset = null, loading = null, lastError = '';
let blockedTotal = 0;
// webContents id -> addresses blocked on the current page. Counted once each: some pages
// retry a blocked request thousands of times.
const blockedByTab = new Map();
let meta = {};
try { meta = JSON.parse(fs.readFileSync(META(), 'utf8')); } catch {}

const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
function isAllowed(url) {
  const h = hostOf(url);
  return !!h && opts.allow.some(a => h === a || h.endsWith('.' + a));
}

async function fetchList(url) {
  const r = await net.fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`${r.status} for ${url}`);
  return r;
}

// Build the engine for a list preset: from the cache when it is fresh, else download.
async function build(preset, force) {
  fs.mkdirSync(DIR(), { recursive: true });
  const file = path.join(DIR(), `engine-${preset}.bin`);
  const m = meta[preset] || {};
  let engine = null;
  if (!force && fs.existsSync(file)) {
    try { engine = ElectronBlocker.deserialize(new Uint8Array(fs.readFileSync(file))); } catch (e) { console.warn('adblock cache:', e.message); }
  }
  const stale = !m.updated || Date.now() - m.updated > MAX_AGE;
  if (engine && !(stale && opts.autoUpdate)) return engine;
  try {
    const fresh = await ElectronBlocker.fromLists(fetchList, PRESETS[preset], { loadNetworkFilters: true, loadCosmeticFilters: true, enableMutationObserver: true });
    const f = fresh.getFilters();
    fs.writeFileSync(file, fresh.serialize());
    meta[preset] = { updated: Date.now(), filters: f.networkFilters.length + f.cosmeticFilters.length };
    fs.writeFileSync(META(), JSON.stringify(meta));
    lastError = '';
    return fresh;
  } catch (e) {
    lastError = 'Could not download the filter lists' + (engine ? ' (using the saved copy)' : '');
    console.warn('adblock update:', e.message);
    if (engine) return engine;
    throw e;
  }
}

function load(force = false) {
  const preset = opts.preset;
  const p = build(preset, force).then(engine => {
    if (opts.preset === preset) { blocker = engine; blockerPreset = preset; }
  }).catch(() => {}).finally(() => { if (loading === p) loading = null; });
  loading = p;
  return p;
}

// Settings from the shell.
function configure(c) {
  const next = {
    enabled: c.adblock !== false,
    preset: PRESETS[c.adblockLists] ? c.adblockLists : 'adstrack',
    cosmetic: c.adblockCosmetic !== false,
    autoUpdate: c.adblockAutoUpdate !== false,
    allow: Array.isArray(c.adblockAllow) ? c.adblockAllow : [],
  };
  opts = next;
  if (opts.enabled && blockerPreset !== opts.preset && !loading) load();
}

// The page a request belongs to (the tab's address), for the allow list.
function topUrlOf(details) {
  try {
    const wc = details.webContentsId && webContents.fromId(details.webContentsId);
    if (wc && !wc.isDestroyed()) return wc.getURL();
  } catch {}
  return details.referrer || '';
}
function active(details) {
  return opts.enabled && blocker && blockerPreset === opts.preset && !isAllowed(topUrlOf(details));
}

/* Called from main.js's onBeforeRequest. Returns a webRequest response, or null. */
function onBeforeRequest(details) {
  if (details.resourceType === 'mainFrame' || !/^https?:/.test(details.url) || !active(details)) return null;
  let src = details.referrer;
  try { if (details.frame && details.frame.url) src = details.frame.url; } catch {}
  const request = fromElectronDetails({ ...details, referrer: src || topUrlOf(details) });
  if (request.type === 'other') request.guessTypeOfRequest();
  const { redirect, match } = blocker.match(request);
  if (!redirect && !match) return null;
  const id = details.webContentsId;
  if (!id) blockedTotal++;
  else {
    let seen = blockedByTab.get(id);
    if (!seen) blockedByTab.set(id, seen = new Set());
    if (!seen.has(details.url) && seen.size < 5000) { seen.add(details.url); blockedTotal++; }
  }
  return redirect ? { redirectURL: redirect.dataUrl } : { cancel: true };
}

/* Called from main.js's onHeadersReceived: adds the lists' CSP rules to pages. Edits headers in place. */
function onHeadersReceived(details, headers) {
  if ((details.resourceType !== 'mainFrame' && details.resourceType !== 'subFrame') || !headers) return;
  if (!opts.enabled || !blocker || isAllowed(details.url)) return;
  const csp = blocker.getCSPDirectives(fromElectronDetails(details));
  if (!csp) return;
  const policies = csp.split(';').map(s => s.trim());
  for (const name of Object.keys(headers)) {
    if (name.toLowerCase() === 'content-security-policy') { policies.push(...headers[name]); delete headers[name]; }
  }
  headers['Content-Security-Policy'] = [policies.join(';')];
}

/* Cosmetic filtering: the preload asks for the page's hiding rules and scriptlets. */
const sessionsDone = new WeakSet();
function setupSession(ses) {
  if (sessionsDone.has(ses)) return;
  sessionsDone.add(ses);
  try { ses.registerPreloadScript({ type: 'frame', filePath: PRELOAD_PATH }); } catch (e) { console.warn('adblock preload:', e.message); }
}
ipcMain.handle('@ghostery/adblocker/inject-cosmetic-filters', (event, url, msg) => {
  if (!opts.enabled || !opts.cosmetic || !blocker) return;
  const top = event.sender && !event.sender.isDestroyed() ? event.sender.getURL() : url;
  if (isAllowed(top) || !/^https?:/.test(url || '')) return;
  return blocker.onInjectCosmeticFilters(event, url, msg);
});
ipcMain.handle('@ghostery/adblocker/is-mutation-observer-enabled', () => !!(opts.enabled && opts.cosmetic && blocker));

// A new page in a tab starts its own count.
app.on('web-contents-created', (_e, wc) => {
  if (wc.getType() !== 'webview') return;
  wc.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) blockedByTab.delete(wc.id); });
  wc.once('destroyed', () => blockedByTab.delete(wc.id));
});

function status() {
  const m = meta[opts.preset] || {};
  return {
    enabled: opts.enabled, ready: !!blocker && blockerPreset === opts.preset, loading: !!loading, error: lastError,
    filters: m.filters || 0, updated: m.updated || 0, blockedTotal,
  };
}
ipcMain.handle('adblock-status', (_e, wcId) => ({ ...status(), blockedOnPage: (blockedByTab.get(wcId) || new Set()).size }));
ipcMain.handle('adblock-update', async () => { await load(true); return status(); });

module.exports = { configure, onBeforeRequest, onHeadersReceived, setupSession, status };
