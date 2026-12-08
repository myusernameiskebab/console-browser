/* Console Browser — Settings, History and Downloads pages, permission prompts.
 * Loaded after app.js; uses its helpers ($, $$, state, navigate, newTab, toast...). */
'use strict';

/* ================================================================ history */
const HISTORY_MAX = 5000;
let historyItems = load('history', []);   // newest first: { url, title, t }

function addHistory(url, title) {
  if (!/^https?:/.test(url) || settings.historyMode === 'never') return;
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

/* ================================================================ settings page
 * Edge-style: a sidebar of categories (plus Search settings) and the selected
 * category's rows on the right. Rows are settings (A cycles / types) or actions. */
let settingsCat = SETTINGS_CATEGORIES[0][0];
let settingsQuery = '';

// Every row of a category: { key } for a setting, { label, value, fn } for an action.
function settingsRows(cat) {
  const groupOf = c => (c.split(' › ')[1] || '');
  const rows = SETTING_DEFS.filter(d => d[0].split(' › ')[0] === cat && (!d[5] || d[5]())).map(d => ({ key: d[1], label: d[2], group: groupOf(d[0]) }));
  let group = '';
  const act = (label, value, fn) => rows.push({ label, value, fn, group });
  const at = g => { group = g; };
  switch (cat) {
    case 'Profiles':
      act('Favorites', `${state.favorites.length} sites`, () => showPage('start'));
      act('History', `${historyItems.length} pages`, () => showPage('history'));
      act('Downloads', `${downloads.length} files`, () => showPage('downloads'));
      act('Extensions', '', () => actions.extensions());
      break;
    case 'Privacy and security':
      at('Tracking protection');
      act('Trackers blocked since start', `${trackersBlocked}`, () => {});
      at('Browsing data');
      act('Cached images and files', cacheSizeText, () => {});
      act('Clear browsing history', '', () => { clearHistory(); toast('History cleared'); });
      act('Clear cookies and site data', 'Signs you out of sites', () => window.host.clearData('cookies').then(() => toast('Cookies and site data cleared')));
      act('Clear cached images and files', '', () => window.host.clearData('cache').then(() => toast('Cache cleared')));
      act('Clear everything', 'History, cookies, cache, downloads list', async () => {
        clearHistory(); downloads = []; saveDownloads();
        await window.host.clearData('all'); toast('All browsing data cleared');
      });
      at('HTTPS-Only Mode');
      act('Allow the current site over http', isWeb() && /^https?:/.test(activeTab().url) ? hostOf(activeTab().url) : 'Open a website first', () => {
        const t = activeTab(); if (!isWeb(t)) return toast('Open a website first');
        const h = new URL(t.url).hostname;
        if (!settings.httpsExceptions.includes(h)) settings.httpsExceptions.push(h);
        saveSettings(); toast(`${h} can use http`); renderSettingsPage();
      });
      act('Manage exceptions: clear all', `${settings.httpsExceptions.length} sites`, () => { settings.httpsExceptions = []; saveSettings(); toast('HTTPS-Only exceptions cleared'); renderSettingsPage(); });
      at('Certificates');
      act('Manage certificates', 'Opens your system certificate manager', () => window.host.openCertificates().then(err => err && toast(err)));
      break;
    case 'Search':
      at('Additional search engines');
      act('How to use', 'Y address bar, then type e.g. "@wikipedia xbox"', () => actions.address());
      break;
    case 'Tabs and browsing':
      at('Keyboard shortcuts');
      for (const [k, v] of [['Ctrl+T', 'New tab'], ['Ctrl+W', 'Close tab'], ['Ctrl+L / F6', 'Address bar'], ['Ctrl+H / Ctrl+J', 'History / Downloads'], ['Ctrl+,', 'Settings'], ['F11', 'Full screen'], ['[ and ]', 'Previous / next tab']]) act(k, v, () => {});
      at('Performance');
      act('Use recommended performance settings', settings.hwAccel === 'auto' ? 'On' : 'Off', () => { setSetting('hwAccel', 'auto'); renderSettingsPage(); });
      break;
    case 'Appearance':
      act('Favorites on the Start page: reset to defaults', '', () => { state.favorites = DEFAULT_FAVORITES.slice(); save('favorites', state.favorites); renderTiles(); toast('Favorites reset'); });
      break;
    case 'Share, copy and paste':
      act('Copy the address of the current tab', '', () => copyPageAddress());
      break;
    case 'Cookies and site permissions':
      act('Delete all cookies and site data', '', () => window.host.clearData('cookies').then(() => toast('Cookies and site data cleared')));
      act('Reset permissions for all sites', `${Object.keys(settings.sitePermissions).length} sites`, () => { settings.sitePermissions = {}; saveSettings(); toast('Site permissions reset'); renderSettingsPage(); });
      break;
    case 'Controller':
      act('Controller guide', '', () => actions.welcome());
      break;
    case 'Downloads':
      act('Open downloads folder', '', () => window.host.downloadOpenFolder());
      break;
    case 'System':
      act('Restart Console Browser', restartNeeded ? 'Needed to apply changes' : '', () => window.host.relaunch());
      act('Extensions', '', () => actions.extensions());
      break;
    case 'Reset settings':
      act('Restore settings to their default values', '', () => { localStorage.removeItem('settings'); toast('Settings reset. Restarting…'); setTimeout(() => location.reload(), 800); });
      act('Reset favorites to defaults', '', () => { state.favorites = DEFAULT_FAVORITES.slice(); save('favorites', state.favorites); renderTiles(); toast('Favorites reset'); });
      break;
    case 'About Console Browser':
      act('Console Browser', aboutText, () => {});
      act('Controller guide', '', () => actions.welcome());
      act('Built on Electron and Chromium', 'Open source components', () => {});
      break;
  }
  const order = SETTINGS_GROUPS[cat];
  if (order) rows.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));   // stable
  return rows;
}
let trackersBlocked = 0, cacheSizeText = '…';
function refreshCacheSize() { window.host.trackerCount().then(n => { trackersBlocked = n; }); window.host.cacheSize().then(n => { cacheSizeText = n < 1e6 ? `${Math.round(n / 1e3)} KB` : `${(n / 1e6).toFixed(1)} MB`; if (activeTab().page === 'settings' && settingsCat === 'Privacy and security') renderSettingsPage(); }); }

function renderSettingsPage() {
  const nav = $('#settings-cats'), wrap = $('#settings-list');
  const keep = focused && (focused.dataset.setting || focused.dataset.scat);
  nav.innerHTML = ''; wrap.innerHTML = '';
  for (const [cat, icon] of SETTINGS_CATEGORIES) {
    const b = document.createElement('button');
    b.className = 'scat' + (cat === settingsCat && !settingsQuery ? ' selected' : '');
    b.dataset.nav = ''; b.dataset.scat = cat;
    b.innerHTML = '<span class="i"></span><span class="t"></span>';
    b.querySelector('.i').textContent = icon;
    b.querySelector('.t').textContent = cat;
    nav.appendChild(b);
  }
  $('#settings-search-text').textContent = settingsQuery || 'Search settings';
  $('#settings-search').classList.toggle('has-query', !!settingsQuery);

  const addRow = (r, cat) => {
    const b = document.createElement('button');
    b.className = 'row setting'; b.dataset.nav = '';
    b.dataset.setting = r.key || `action:${cat}:${r.label}`;
    b.innerHTML = '<span class="t"></span><span class="v"></span>';
    b.querySelector('.t').textContent = r.label;
    b.querySelector('.v').textContent = r.key ? settingLabel(r.key) : (r.value || '›');
    if (r.key && SETTING_DEFS.find(d => d[1] === r.key)[3] === 'na') b.classList.add('na');
    if (r.fn) b._run = r.fn;
    wrap.appendChild(b);
  };
  if (settingsQuery) {
    const q = settingsQuery.toLowerCase();
    $('#settings-title').textContent = `Results for “${settingsQuery}”`;
    let n = 0;
    for (const [cat] of SETTINGS_CATEGORIES) {
      const hits = settingsRows(cat).filter(r => (r.label + ' ' + cat + ' ' + (r.key ? settingLabel(r.key) : '')).toLowerCase().includes(q));
      if (!hits.length) continue;
      const h = document.createElement('h3'); h.textContent = cat; wrap.appendChild(h);
      hits.forEach(r => addRow(r, cat)); n += hits.length;
    }
    if (!n) { const p = document.createElement('p'); p.className = 'empty'; p.textContent = 'No settings match that search.'; wrap.appendChild(p); }
    addRow({ label: 'Clear search', value: '', fn: () => { settingsQuery = ''; renderSettingsPage(); setFocus($('#settings-search')); } }, 'search');
  } else {
    $('#settings-title').textContent = settingsCat;
    let g = '';
    settingsRows(settingsCat).forEach(r => {
      if (r.group && r.group !== g) {
        const h = document.createElement('h3'); h.textContent = r.group; wrap.appendChild(h);
        if (SETTINGS_GROUP_NOTES[r.group]) { const p = document.createElement('p'); p.className = 'page-hint'; p.textContent = SETTINGS_GROUP_NOTES[r.group]; wrap.appendChild(p); }
      }
      g = r.group;
      addRow(r, settingsCat);
    });
  }
  if (keep) {
    const el = $('#settings-page').querySelector(`[data-setting="${CSS.escape(keep)}"], [data-scat="${CSS.escape(keep)}"]`);
    if (el) { focused = el; el.classList.add('focused'); }
  }
}
function selectSettingsCat(cat) {
  settingsCat = cat; settingsQuery = '';
  if (cat === 'Privacy and security') refreshCacheSize();
  renderSettingsPage();
  $('#settings-content').scrollTop = 0;
}
let aboutText = '';
let restartNeeded = false;
Promise.all([window.host.versions(), window.host.gpuInfo()]).then(([v, g]) => { aboutText = `Version ${v.app} · Chromium ${v.chrome} · GPU acceleration ${g.enabled ? 'on' : 'off'}`; });

function activateSettingRow(el) {
  const key = el.dataset.setting;
  if (key.startsWith('action:')) return el._run && el._run();
  const def = SETTING_DEFS.find(d => d[1] === key);
  if (def[3] === 'na') return toast(`${def[2]}: not available in Console Browser yet`);
  if (def[3] === 'text' || def[3] === 'name') return openOsk('setting:' + key, settings[key], def[2]);
  cycleSetting(key);
  renderSettingsPage();
}

// Side effects of settings that the shell handles itself.
function onSettingChanged(key, value) {
  if (key === 'buttonStyle') applyGlyphs();
  if (key === 'tabLayout') { applyAppearance(); }
  if (['theme', 'tabClose', 'cursorStyle', 'cursorSize', 'profileName'].includes(key)) applyAppearance();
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

/* ================================================================ appearance */
const THEMES = { blue: ['#0b4c8f', '#1063b5'], purple: ['#4b2477', '#6b3aa8'], green: ['#1d5e37', '#2a8050'], red: ['#7d1d2a', '#a52a3c'], graphite: ['#2a2e35', '#3d434c'] };
function applyAppearance() {
  const [c1, c2] = THEMES[settings.theme] || THEMES.blue;
  const root = document.documentElement.style;
  root.setProperty('--blue', c1); root.setProperty('--blue-2', c2);
  root.setProperty('--cursor-scale', settings.cursorSize || 1);
  document.body.classList.toggle('close-active-only', settings.tabClose === 'active');
  document.body.classList.toggle('vertical-tabs', settings.tabLayout === 'vertical');
  const cur = $('#cursor');
  cur.classList.toggle('pointer', settings.cursorStyle !== 'circle');
  cur.classList.toggle('circle', settings.cursorStyle === 'circle');
  const h = $('#start-page h1');
  if (h) h.textContent = settings.profileName ? `Where to next, ${settings.profileName}?` : 'Where to next?';
}

// Copy the current tab's address, in the format chosen in Settings > Share, copy and paste.
function copyPageAddress() {
  const t = activeTab();
  if (!isWeb(t) || !t.url) return toast('Nothing to copy on this page');
  const text = settings.copyFormat === 'titled' && t.title ? `${t.title}\n${t.url}` : t.url;
  window.host.copy(text); toast('Address copied');
}

/* ================================================================ wiring */
function renderInternalPage(page) {
  if (page === 'settings') renderSettingsPage();
  if (page === 'history') renderHistoryPage();
  if (page === 'downloads') renderDownloadsPage();
}

window.addEventListener('DOMContentLoaded', applyAppearance);
window.host.onDownload(onDownloadUpdate);
window.host.onPermissionRequest(onPermissionRequest);
window.host.settingsChanged(mainSettings());
window.addEventListener('beforeunload', () => { save('history', settings.historyMode === 'remember' ? historyItems : []); });
