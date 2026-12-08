/* Console Browser — Settings, History and Downloads pages, permission prompts.
 * Loaded after app.js; uses its helpers ($, $$, state, navigate, newTab, toast...). */
'use strict';

/* ================================================================ history */
const HISTORY_MAX = 5000;
let historyItems = load('history', []);   // newest first: { url, title, t }

function addHistory(url, title) {
  if (!/^https?:/.test(url)) return;
  const top = historyItems[0];
  if (top && top.url === url && Date.now() - top.t < 30 * 60 * 1000) { top.t = Date.now(); if (title) top.title = title; }
  else historyItems.unshift({ url, title: title || hostOf(url), t: Date.now() });
  if (historyItems.length > HISTORY_MAX) historyItems.length = HISTORY_MAX;
  saveHistorySoon();
}
function updateHistoryTitle(url, title) {
  const h = historyItems.find(h => h.url === url);
  if (h && title) { h.title = title; saveHistorySoon(); }
}
let historyTimer;
function saveHistorySoon() { clearTimeout(historyTimer); historyTimer = setTimeout(() => save('history', historyItems), 500); }
function clearHistory() { historyItems = []; save('history', historyItems); }

let historyFilter = '';
function dayLabel(t) {
  const d = new Date(t), today = new Date();
  const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}
function renderHistoryPage() {
  const list = $('#history-list');
  list.innerHTML = '';
  $('#history-search').textContent = historyFilter ? `Search: ${historyFilter}` : 'Search history';
  $('#history-clear-filter').hidden = !historyFilter;
  const f = historyFilter.toLowerCase();
  const items = historyItems.map((h, i) => [h, i]).filter(([h]) => !f || h.title.toLowerCase().includes(f) || h.url.toLowerCase().includes(f)).slice(0, 400);
  if (!items.length) { list.innerHTML = '<p class="empty">Nothing here yet.</p>'; return; }
  let day = '';
  for (const [h, i] of items) {
    const label = dayLabel(h.t);
    if (label !== day) { day = label; const hd = document.createElement('h3'); hd.textContent = label; list.appendChild(hd); }
    const b = document.createElement('button');
    b.className = 'row';
    b.dataset.nav = '';
    b.dataset.hist = i;
    b.innerHTML = '<span class="time"></span><span class="main"><span class="t"></span><span class="u"></span></span>';
    b.querySelector('.time').textContent = new Date(h.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    b.querySelector('.t').textContent = h.title || hostOf(h.url);
    b.querySelector('.u').textContent = hostOf(h.url);
    list.appendChild(b);
  }
}

/* ================================================================ downloads */
let downloads = load('downloads', []);   // { id, filename, url, path, state, received, total, t }
function saveDownloads() { save('downloads', downloads.slice(0, 200)); }
function fmtBytes(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0; while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i ? 1 : 0)} ${u[i]}`;
}
function onDownloadUpdate(d) {
  const i = downloads.findIndex(x => x.id === d.id);
  const isNew = i < 0;
  if (isNew) downloads.unshift(d); else downloads[i] = Object.assign(downloads[i], d);
  if (isNew) toast(`Downloading ${d.filename}`);
  if (d.state === 'completed') toast(`Downloaded ${d.filename}`);
  if (d.state === 'interrupted') toast(`Download failed: ${d.filename}`);
  if (d.state !== 'progressing' || isNew) saveDownloads();
  if (activeTab().page === 'downloads') renderDownloadsPage(true);
}
function renderDownloadsPage(keepFocus) {
  const list = $('#downloads-list');
  const focusedId = keepFocus && focused && focused.dataset.dl;
  const focusedKind = keepFocus && focused && focused.dataset.kind;
  list.innerHTML = '';
  if (!downloads.length) { list.innerHTML = '<p class="empty">No downloads yet.</p>'; return; }
  for (const d of downloads) {
    const row = document.createElement('div');
    row.className = 'dl';
    const main = document.createElement('button');
    main.className = 'row'; main.dataset.nav = ''; main.dataset.dl = d.id; main.dataset.kind = 'main';
    const pct = d.total ? Math.round((d.received / d.total) * 100) : 0;
    const status = d.state === 'completed' ? `${fmtBytes(d.total || d.received)} · Done`
      : d.state === 'progressing' ? `${fmtBytes(d.received)} of ${d.total ? fmtBytes(d.total) : '?'}${d.paused ? ' · Paused' : ''}`
      : d.state === 'cancelled' ? 'Cancelled' : 'Failed';
    main.innerHTML = '<span class="main"><span class="t"></span><span class="u"></span></span><span class="bar"><span></span></span>';
    main.querySelector('.t').textContent = d.filename;
    main.querySelector('.u').textContent = `${status} · ${hostOf(d.url)}`;
    main.querySelector('.bar span').style.width = (d.state === 'completed' ? 100 : pct) + '%';
    main.querySelector('.bar').hidden = d.state !== 'progressing';
    row.appendChild(main);
    const side = document.createElement('button');
    side.className = 'side'; side.dataset.nav = ''; side.dataset.dl = d.id; side.dataset.kind = 'side';
    side.textContent = d.state === 'completed' ? 'Show in folder' : d.state === 'progressing' ? 'Cancel' : 'Remove';
    row.appendChild(side);
    list.appendChild(row);
  }
  if (focusedId) {
    const el = $(`#downloads-list [data-dl="${focusedId}"][data-kind="${focusedKind}"]`);
    if (el) { focused = el; el.classList.add('focused'); }
  }
}
function activateDownload(el) {
  const d = downloads.find(x => String(x.id) === el.dataset.dl);
  if (!d) return;
  if (el.dataset.kind === 'main') {
    if (d.state === 'completed') return window.host.downloadOpen(d.path).then(err => err && toast(err));
    if (d.state === 'progressing') return window.host.downloadPause(d.id);   // toggles pause/resume
    return newTab(d.url);   // retry
  }
  if (d.state === 'completed') return window.host.downloadShow(d.path);
  if (d.state === 'progressing') return window.host.downloadCancel(d.id);
  downloads = downloads.filter(x => x !== d); saveDownloads(); renderDownloadsPage();
}

/* ================================================================ settings page */
function renderSettingsPage() {
  const wrap = $('#settings-list');
  const keep = focused && focused.dataset.setting;
  wrap.innerHTML = '';
  let section = '';
  const addHeader = t => { const h = document.createElement('h3'); h.textContent = t; wrap.appendChild(h); };
  const addAction = (label, value, fn) => {
    const b = document.createElement('button');
    b.className = 'row setting'; b.dataset.nav = ''; b.dataset.setting = 'action:' + label;
    b.innerHTML = '<span class="t"></span><span class="v"></span>';
    b.querySelector('.t').textContent = label;
    b.querySelector('.v').textContent = value || '›';
    b._run = fn;
    wrap.appendChild(b);
  };
  for (const [sec, key, label, , , showIf] of SETTING_DEFS) {
    if (showIf && !showIf()) continue;
    if (sec !== section) {
      // action rows that belong at the end of the previous section
      if (section === 'Privacy and security') privacyActions(addAction);
      if (section === 'Site permissions') addAction('Reset permissions for all sites', `${Object.keys(settings.sitePermissions).length} sites`, () => { settings.sitePermissions = {}; saveSettings(); toast('Site permissions reset'); renderSettingsPage(); });
      section = sec; addHeader(sec);
    }
    const b = document.createElement('button');
    b.className = 'row setting'; b.dataset.nav = ''; b.dataset.setting = key;
    b.innerHTML = '<span class="t"></span><span class="v"></span>';
    b.querySelector('.t').textContent = label;
    b.querySelector('.v').textContent = settingLabel(key);
    wrap.appendChild(b);
  }
  addAction('Open downloads folder', '', () => window.host.downloadOpenFolder());
  addAction('Restart Console Browser', restartNeeded ? 'Needed to apply changes' : '', () => window.host.relaunch());
  addHeader('Browsing');
  addAction('History', `${historyItems.length} pages`, () => showPage('history'));
  addAction('Downloads', `${downloads.length} files`, () => showPage('downloads'));
  addAction('Extensions', '', () => actions.extensions());
  addAction('Favorites: reset to defaults', '', () => { state.favorites = DEFAULT_FAVORITES.slice(); save('favorites', state.favorites); renderTiles(); toast('Favorites reset'); });
  addHeader('About');
  addAction('Console Browser', aboutText, () => {});
  addAction('Controller guide', '', () => actions.welcome());
  addAction('Reset all settings', '', () => { localStorage.removeItem('settings'); toast('Settings reset. Restarting…'); setTimeout(() => location.reload(), 800); });
  if (keep) { const el = wrap.querySelector(`[data-setting="${CSS.escape(keep)}"]`); if (el) { focused = el; el.classList.add('focused'); } }
}
function privacyActions(addAction) {
  addAction('Clear browsing history', '', () => { clearHistory(); toast('History cleared'); });
  addAction('Clear cookies and site data', 'Signs you out of sites', () => window.host.clearData('cookies').then(() => toast('Cookies and site data cleared')));
  addAction('Clear cached images and files', '', () => window.host.clearData('cache').then(() => toast('Cache cleared')));
  addAction('Clear everything', 'History, cookies, cache, downloads list', async () => {
    clearHistory(); downloads = []; saveDownloads();
    await window.host.clearData('all'); toast('All browsing data cleared');
  });
}
let aboutText = '';
let restartNeeded = false;
Promise.all([window.host.versions(), window.host.gpuInfo()]).then(([v, g]) => { aboutText = `Version ${v.app} · Chromium ${v.chrome} · GPU acceleration ${g.enabled ? 'on' : 'off'}`; });

function activateSettingRow(el) {
  const key = el.dataset.setting;
  if (key.startsWith('action:')) return el._run && el._run();
  const def = SETTING_DEFS.find(d => d[1] === key);
  if (def[3] === 'text') return openOsk('setting:' + key, settings[key], def[2]);
  cycleSetting(key);
  renderSettingsPage();
}

// Side effects of settings that the shell handles itself.
function onSettingChanged(key, value) {
  if (key === 'buttonStyle') applyGlyphs();
  if (key === 'cursorSpeed') { renderSpeed(); }
  if (key === 'hwAccel') { restartNeeded = true; toast('Restart Console Browser to apply (Settings → System)'); }
}

/* ================================================================ permission prompt */
const PERM_NAMES = { media: 'use your camera and microphone', geolocation: 'know your location', notifications: 'show notifications', 'clipboard-read': 'read your clipboard', midi: 'use MIDI devices', midiSysex: 'use MIDI devices' };
let permQueue = [];
function onPermissionRequest(req) {
  permQueue.push(req);
  if (permQueue.length === 1) showPermission();
}
function showPermission() {
  const req = permQueue[0];
  if (!req) return;
  $('#perm-text').textContent = `${hostOf(req.origin)} wants to ${PERM_NAMES[req.permission] || req.permission}.`;
  openOverlay('perm');
}
function answerPermission(allow) {
  const req = permQueue.shift();
  if (req) {
    settings.sitePermissions[req.origin] = Object.assign(settings.sitePermissions[req.origin] || {}, { [req.permission]: allow ? 'allow' : 'block' });
    saveSettings();
    window.host.permissionResponse(req.id, allow);
  }
  closeOverlay();
  if (permQueue.length) setTimeout(showPermission, 200);
}

/* ================================================================ wiring */
function renderInternalPage(page) {
  if (page === 'settings') renderSettingsPage();
  if (page === 'history') renderHistoryPage();
  if (page === 'downloads') renderDownloadsPage();
}

window.host.onDownload(onDownloadUpdate);
window.host.onPermissionRequest(onPermissionRequest);
window.host.settingsChanged(mainSettings());
window.addEventListener('beforeunload', () => { save('history', settings.clearOnExit ? [] : historyItems); });
