/* Glass Frame — Settings, History and Downloads pages, permission prompts.
 * Loaded after app.js; uses its helpers ($, $$, state, navigate, newTab, toast...). */
'use strict';

/* ================================================================ history */
const HISTORY_MAX = 5000;
let historyItems = load('history', []);   // newest first: { url, title, t }

function addHistory(url, title) {
  if (PRIVATE || !/^https?:/.test(url) || settings.historyMode === 'never') return;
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

/* ================================================================ downloads
 * Download history page (search, Clear all, cards grouped by day) and the small
 * download bubble under the toolbar's download button. */
let downloads = PRIVATE ? [] : load('downloads', []);   // { id, filename, url, path, state, received, total, t }
const sessionStart = Date.now();
function saveDownloads() { if (!PRIVATE) save('downloads', downloads.slice(0, 200)); }
function clearDownloadHistory() { downloads = downloads.filter(d => d.state === 'progressing'); saveDownloads(); if (activeTab().page === 'downloads') renderDownloadsPage(); renderDlButton(); }
function fmtBytes(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0; while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i ? 1 : 0)} ${u[i]}`;
}
function dlStatus(d) {
  if (d.state === 'completed') return `${fmtBytes(d.total || d.received)} • Done`;
  if (d.state === 'progressing') return `${fmtBytes(d.received)} of ${d.total ? fmtBytes(d.total) : '?'}${d.paused ? ' • Paused' : ''}`;
  return d.state === 'cancelled' ? 'Cancelled' : 'Failed';
}
function onDownloadUpdate(d) {
  const i = downloads.findIndex(x => x.id === d.id);
  const isNew = i < 0;
  if (isNew) downloads.unshift(d); else downloads[i] = Object.assign(downloads[i], d);
  if (d.state !== 'progressing' || isNew) saveDownloads();
  if (activeTab().page === 'downloads') renderDownloadsPage(true);
  renderDlButton();
  if (isNew) peekDlBubble();
  else if (dlPeeking()) { renderDlBubble(); if (d.state !== 'progressing') hideDlBubbleSoon(5000); }
}

// File-type icon: a page with a coloured badge (PDF, ZIP, EXE...).
const FILE_COLORS = [
  [/^pdf$/, '#1e8e6e'], [/^(zip|rar|7z|tar|gz|xz|bz2|tgz)$/, '#c98a12'], [/^(exe|msi|appimage|deb|rpm|dmg|apk)$/, '#5468c4'],
  [/^(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/, '#9b4dca'], [/^(mp4|mkv|webm|mov|avi)$/, '#d2453a'], [/^(mp3|wav|flac|ogg|m4a)$/, '#e07b24'],
  [/^(docx?|odt|rtf|txt|md)$/, '#2b6cd4'], [/^(xlsx?|ods|csv)$/, '#21894f'], [/^(pptx?|odp)$/, '#d24726'],
];
function fileIcon(name, big) {
  const ext = ((/\.([a-z0-9]{1,8})$/i.exec(name || '') || [])[1] || '').toLowerCase();
  const color = (FILE_COLORS.find(([re]) => re.test(ext)) || [0, '#5f6b7a'])[1];
  const label = ext.slice(0, 4).toUpperCase() || 'FILE';
  const span = document.createElement('span');
  span.className = 'ficon' + (big ? ' big' : '');
  span.innerHTML = `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8 3h11l7 7v17a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" fill="#f1f3f4"/><path d="M19 3v5a2 2 0 0 0 2 2h5" fill="#c7cbd1"/><rect x="3" y="16" width="${Math.max(18, 6 + label.length * 5.2)}" height="10" rx="2" fill="${color}"/><text x="${3 + Math.max(18, 6 + label.length * 5.2) / 2}" y="23.6" text-anchor="middle" font-size="7.4" font-weight="700" fill="#fff" font-family="Segoe UI, sans-serif">${label}</text></svg>`;
  return span;
}
const ICONS = {
  link: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
  folder: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
};

let dlFilter = '';
function dlButton(d, kind, html, title) {
  const b = document.createElement('button');
  b.dataset.nav = ''; b.dataset.dl = d.id; b.dataset.kind = kind;
  if (html) b.innerHTML = html;
  if (title) b.title = title;
  b._x = () => activateDownload({ dataset: { dl: String(d.id), kind: 'remove' } });
  return b;
}
function dateHeading(t) { return new Date(t).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' }); }
function renderDownloadsPage(keepFocus) {
  const list = $('#downloads-list');
  const focusedId = keepFocus && focused && focused.dataset.dl;
  const focusedKind = keepFocus && focused && focused.dataset.kind;
  const search = $('#dl-search');
  if (search && document.activeElement !== search) search.value = dlFilter;
  list.innerHTML = '';
  const f = dlFilter.toLowerCase();
  const items = downloads.filter(d => !f || (d.filename || '').toLowerCase().includes(f) || (d.url || '').toLowerCase().includes(f));
  if (!items.length) { list.innerHTML = `<p class="empty">${f ? 'No downloads match your search' : 'Files you download appear here'}</p>`; return; }
  let day = '';
  for (const d of items) {
    const label = dateHeading(d.t || Date.now());
    if (label !== day) { day = label; const h = document.createElement('h3'); h.className = 'dl-day'; h.textContent = label; list.appendChild(h); }
    const card = document.createElement('div');
    card.className = 'dlcard ' + d.state + (d.paused ? ' paused' : '');
    card.appendChild(fileIcon(d.filename, true));
    const main = document.createElement('div'); main.className = 'dlc-main';
    const name = dlButton(d, 'open'); name.className = 'dlc-name';
    name.textContent = d.filename;
    name.title = d.state === 'completed' ? 'Open file' : '';
    main.appendChild(name);
    if (d.state !== 'completed') {
      const sub = document.createElement('div'); sub.className = 'dlc-sub';
      sub.textContent = dlStatus(d);
      main.appendChild(sub);
    }
    if (d.state === 'progressing') {
      const bar = document.createElement('div'); bar.className = 'dlc-bar';
      bar.innerHTML = '<span></span>';
      bar.firstChild.style.width = (d.total ? Math.round((d.received / d.total) * 100) : 0) + '%';
      main.appendChild(bar);
    }
    const acts = document.createElement('div'); acts.className = 'dlc-acts';
    if (d.state === 'progressing') {
      const p = dlButton(d, 'pause'); p.className = 'dlc-text'; p.textContent = d.paused ? 'Resume' : 'Pause'; acts.appendChild(p);
      const c = dlButton(d, 'cancel'); c.className = 'dlc-text'; c.textContent = 'Cancel'; acts.appendChild(c);
    } else if (d.state !== 'completed') {
      const r = dlButton(d, 'retry'); r.className = 'dlc-text'; r.textContent = 'Retry'; acts.appendChild(r);
    }
    main.appendChild(acts);
    card.appendChild(main);
    const icons = document.createElement('div'); icons.className = 'dlc-icons';
    const copy = dlButton(d, 'copy', ICONS.link, 'Copy download link'); copy.className = 'ib'; icons.appendChild(copy);
    if (d.state === 'completed') { const fo = dlButton(d, 'folder', ICONS.folder, 'Show in folder'); fo.className = 'ib'; icons.appendChild(fo); }
    const rm = dlButton(d, 'remove', ICONS.close, 'Remove from list'); rm.className = 'ib'; icons.appendChild(rm);
    card.appendChild(icons);
    list.appendChild(card);
  }
  if (focusedId) {
    const el = $(`#downloads-list [data-dl="${focusedId}"][data-kind="${focusedKind}"]`);
    if (el) { focused = el; el.classList.add('focused'); }
  }
}
function activateDownload(el) {
  const d = downloads.find(x => String(x.id) === el.dataset.dl);
  if (!d) return;
  switch (el.dataset.kind) {
    case 'open':
      if (d.state === 'completed') return window.host.downloadOpen(d.path).then(err => err && toast(err));
      if (d.state === 'progressing') return window.host.downloadPause(d.id);
      return newTab(d.url);
    case 'pause': return window.host.downloadPause(d.id);   // toggles pause / resume
    case 'cancel': return window.host.downloadCancel(d.id);
    case 'retry': return newTab(d.url);
    case 'copy': window.host.copy(d.url); return toast('Link copied');
    case 'folder': return window.host.downloadShow(d.path);
    case 'remove':
      if (d.state === 'progressing') window.host.downloadCancel(d.id);
      downloads = downloads.filter(x => x !== d); saveDownloads();
      if (activeTab().page === 'downloads') { renderDownloadsPage(); setFocus(null); focusDefault(); }
      if (dlPeeking() || state.overlay === 'dlbubble') renderDlBubble();
      renderDlButton();
  }
}

/* ---- toolbar download button + bubble ---- */
function recentDownloads() {
  const recent = downloads.filter(d => (d.t || 0) >= sessionStart || d.state === 'progressing');
  return (recent.length ? recent : downloads.filter(d => Date.now() - (d.t || 0) < 24 * 3600e3)).slice(0, 6);
}
function renderDlButton() {
  const btn = $('#dl-btn');
  if (!btn) return;
  const active = downloads.filter(d => d.state === 'progressing');
  btn.hidden = !recentDownloads().length;
  const got = active.reduce((a, d) => a + (d.received || 0), 0), total = active.reduce((a, d) => a + (d.total || 0), 0);
  btn.classList.toggle('busy', active.length > 0);
  btn.classList.toggle('open', state.overlay === 'dlbubble' || dlPeeking());
  btn.style.setProperty('--p', active.length ? (total ? got / total : 0.08) : 0);
}
function renderDlBubble() {
  const panel = $('#dlbubble-list');
  panel.innerHTML = '';
  const items = recentDownloads();
  if (!items.length) panel.innerHTML = '<p class="empty">No recent downloads</p>';
  for (const d of items) {
    const row = document.createElement('div');
    row.className = 'dlb-row ' + d.state;
    const main = dlButton(d, 'open'); main.className = 'dlb-main';
    main.appendChild(fileIcon(d.filename));
    const txt = document.createElement('span'); txt.className = 'dlb-txt';
    txt.innerHTML = '<span class="t"></span><span class="s"></span>';
    txt.querySelector('.t').textContent = d.filename;
    txt.querySelector('.s').textContent = dlStatus(d);
    main.appendChild(txt);
    main._run = () => { activateDownload(main); if (d.state === 'completed') closeDlBubble(); };
    row.appendChild(main);
    if (d.state === 'progressing') {
      const bar = document.createElement('div'); bar.className = 'dlc-bar';
      bar.innerHTML = '<span></span>';
      bar.firstChild.style.width = (d.total ? Math.round((d.received / d.total) * 100) : 0) + '%';
      txt.appendChild(bar);
    }
    if (d.state === 'completed') { const fo = dlButton(d, 'folder', ICONS.folder, 'Show in folder'); fo.className = 'ib'; row.appendChild(fo); }
    panel.appendChild(row);
  }
  const all = document.createElement('button');
  all.className = 'dlb-all'; all.dataset.nav = ''; all.textContent = 'Full download history';
  all._run = () => { closeDlBubble(); actions.downloads(); };
  panel.appendChild(all);
}
function placeDlBubble() {
  const btn = $('#dl-btn'), panel = $('#dlbubble-panel');
  const r = btn && !btn.hidden ? btn.getBoundingClientRect() : null;
  panel.style.top = `${Math.round(r && r.width ? r.bottom + 4 : 96)}px`;
  panel.style.right = `${Math.max(6, Math.round(r && r.width ? innerWidth - r.right : 8))}px`;
}
// Shown on its own when a download starts, without taking the controller's focus.
let dlHideTimer = null;
function dlPeeking() { const ov = $('#dlbubble-overlay'); return ov && !ov.hidden && ov.classList.contains('peek'); }
function peekDlBubble() {
  if (state.overlay) { renderDlButton(); return toast(`Downloading ${downloads[0].filename}`); }
  renderDlButton();
  renderDlBubble();
  const ov = $('#dlbubble-overlay');
  ov.classList.add('peek');
  ov.hidden = false;
  placeDlBubble();
  renderDlButton();
  hideDlBubbleSoon(8000);
}
function hideDlBubbleSoon(ms) {
  clearTimeout(dlHideTimer);
  dlHideTimer = setTimeout(() => { if (dlPeeking() && !$('#dlbubble-panel').matches(':hover')) closeDlBubble(); else if (dlPeeking()) hideDlBubbleSoon(2000); }, ms);
}
function closeDlBubble() {
  clearTimeout(dlHideTimer);
  const ov = $('#dlbubble-overlay');
  if (state.overlay === 'dlbubble') closeOverlay();
  ov.classList.remove('peek');
  ov.hidden = true;
  renderDlButton();
}
document.addEventListener('mousedown', e => { if (dlPeeking() && !e.target.closest('#dlbubble-panel, #dl-btn')) closeDlBubble(); }, true);
Object.assign(actions, {
  dlbubble() {
    if (state.overlay === 'dlbubble' || dlPeeking()) return closeDlBubble();
    $('#dlbubble-overlay').classList.remove('peek');
    renderDlBubble();
    openOverlay('dlbubble');
    placeDlBubble();
    if (lastInput === 'mouse') setFocus(null);
    renderDlButton();
  },
  dlclearall() { clearDownloadHistory(); setFocus(null); focusDefault(); toast('Download history cleared'); },
  dlsearch() {
    if (lastInput === 'pad') return openPrompt('Search download history', dlFilter, text => { dlFilter = text; renderDownloadsPage(); });
    const s = $('#dl-search'); if (document.activeElement !== s) { s.focus(); s.select(); }
  },
});
window.addEventListener('DOMContentLoaded', () => {
  const s = $('#dl-search');
  s.addEventListener('input', () => { dlFilter = s.value; renderDownloadsPage(); });
  renderDlButton();
});
window.addEventListener('storage', e => {
  if (e.key !== 'downloads' || PRIVATE) return;
  const mine = downloads.filter(d => d.state === 'progressing');
  downloads = load('downloads', []);
  mine.forEach(d => { if (!downloads.some(x => x.id === d.id)) downloads.unshift(d); });
  if (activeTab().page === 'downloads') renderDownloadsPage(true);
  renderDlButton();
});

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
        clearHistory(); clearDownloadHistory();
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
    case 'Ad blocker':
      act('Status', adblockStatusText(), () => refreshAdblock(true));
      if (settings.adblock) {
        at('Filter lists');
        act('Update filter lists now', adblockUpdatedText(), async () => {
          toast('Downloading filter lists…');
          adblockInfo = await window.host.adblockUpdate();
          toast(adblockInfo.error || 'Filter lists updated');
          renderSettingsPage();
        });
      }
      at('Allowed sites');
      for (const h of settings.adblockAllow) act(h, 'A: block ads here again', () => { setAdblockAllowed(h, false); toast(`Blocking ads on ${h} again`); renderSettingsPage(); });
      act('Add a site', settings.adblockAllow.length ? `${settings.adblockAllow.length} sites` : 'No sites yet', () => openPrompt('Allow ads on (for example example.com)', '', text => {
        const h = hostOf(/^[a-z]+:\/\//i.test(text) ? text : 'https://' + text).toLowerCase();
        if (!h || !/\./.test(h)) return toast('Type a site address, like example.com');
        setAdblockAllowed(h, true); toast(`Ads allowed on ${h}`); renderSettingsPage();
      }));
      if (settings.adblockAllow.length) act('Clear the list', '', () => { settings.adblockAllow = []; saveSettings(); toast('Blocking ads on every site'); renderSettingsPage(); });
      at('About');
      act('Filter lists and scriptlets', 'uBlock Origin (GPLv3), EasyList and EasyPrivacy (GPLv3 / CC BY-SA), Peter Lowe', () => {});
      act('Blocking engine', 'Ghostery adblocker (MPL-2.0)', () => {});
      break;
    case 'Search':
      at('Additional search engines');
      act('How to use', 'Y address bar, then type e.g. "@wikipedia xbox"', () => actions.address());
      break;
    case 'Tabs and browsing':
      at('Keyboard shortcuts');
      for (const [k, v] of [['Ctrl+T', 'New tab'], ['Ctrl+W', 'Close tab'], ['Ctrl+Shift+T', 'Reopen last closed tab'], ['Ctrl+Tab / Ctrl+Shift+Tab', 'Next / previous tab'],
        ['Ctrl+1 … Ctrl+8 / Ctrl+9', 'Go to tab 1–8 / last tab'], ['Ctrl+N / Ctrl+Shift+N', 'New window / new private window'], ['Ctrl+L / F6', 'Address bar'],
        ['Alt+← / Alt+→', 'Back / forward'], ['Ctrl+F', 'Find on page'], ['Ctrl+D', 'Bookmark this page'], ['Ctrl++ / Ctrl+- / Ctrl+0', 'Zoom in / out / reset (also Ctrl+mouse wheel)'],
        ['Ctrl+H / Ctrl+J', 'History / Downloads'], ['Ctrl+Shift+O', 'Bookmarks manager'], ['Ctrl+Shift+B', 'Show / hide bookmarks bar'], ['Ctrl+Shift+Delete', 'Clear browsing data'],
        ['Shift+Esc', 'Task manager'], ['F12 / Ctrl+Shift+J', 'Developer tools'], ['Ctrl+R / F5', 'Reload'], ['Ctrl+,', 'Settings'], ['F11', 'Full screen'], ['[ and ]', 'Previous / next tab (browser UI)']]) act(k, v, () => {});
      break;
    case 'Share, copy and paste':
      act('Copy the address of the current tab', '', () => copyPageAddress());
      break;
    case 'Cookies and site permissions':
      act('Clear cookies and site data', 'In Privacy and security', () => selectSettingsCat('Privacy and security'));
      act('Reset permissions for all sites', `${Object.keys(settings.sitePermissions).length} sites`, () => { settings.sitePermissions = {}; saveSettings(); toast('Site permissions reset'); renderSettingsPage(); });
      break;
    case 'Controller':
      act('Controller guide', 'Or press L3 (left stick)', () => actions.welcome());
      break;
    case 'Downloads':
      act('Open downloads folder', '', () => window.host.downloadOpenFolder());
      break;
    case 'System':
      act('Restart Glass Frame', restartNeeded ? 'Needed to apply changes' : '', () => window.host.relaunch());
      break;
    case 'Reset settings':
      act('Restore settings to their default values', '', () => { localStorage.removeItem('settings'); toast('Settings reset. Restarting…'); setTimeout(() => location.reload(), 800); });
      act('Reset favorites to defaults', '', () => { state.favorites = DEFAULT_FAVORITES.slice(); save('favorites', state.favorites); renderTiles(); toast('Favorites reset'); });
      break;
    case 'About Glass Frame':
      act('Glass Frame', aboutText, () => {});
      at('Updates');
      act(updateLabel(), updateText(), () => {
        const s = updateState.status;
        if (s === 'checking' || s === 'updating' || s === 'downloading') return;
        if (s === 'available' || s === 'ready') return window.host.updateInstall();
        window.host.updateCheck();
      });
      if (updateState.status === 'available' && updateState.mode === 'git') act('Check again', '', () => window.host.updateCheck());
      at('Credits');
      act('Built on Electron and Chromium', 'Open source components', () => {});
      act('Ad blocker filter lists and scriptlets', 'uBlock Origin by Raymond Hill and contributors (GPLv3)', () => {});
      act('Ad blocker lists', 'EasyList, EasyPrivacy (GPLv3 / CC BY-SA 3.0), Peter Lowe\'s list', () => {});
      act('Ad blocker engine', 'Ghostery adblocker (MPL-2.0)', () => {});
      break;
  }
  const order = SETTINGS_GROUPS[cat];
  if (order) rows.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));   // stable
  return rows;
}
/* App updates (main process: 'update-*' in main.js). */
let updateState = { status: 'idle' };
// The row's title says what pressing it does; the text under it shows the version and the last result.
function updateLabel() {
  const s = updateState, git = s.mode === 'git';
  if (s.status === 'available') return git ? `Update now (${s.behind} new change${s.behind > 1 ? 's' : ''})` : `Get Glass Frame ${s.version}`;
  if (s.status === 'ready') return git ? 'Restart to finish updating' : `Restart to update to ${s.version}`;
  return 'Check for updates';
}
function updateText() {
  const s = updateState;
  const ver = `Version ${s.current || ''}` + (s.mode === 'git' && s.commit ? ` (${s.branch || ''} ${s.commit})` : '');
  const when = s.checked ? ` · checked ${new Date(s.checked).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : '';
  const msg = {
    idle: settings.updateAutoCheck ? 'Checks automatically' : 'Press A to check', checking: 'Checking…',
    none: 'Glass Frame is up to date' + when,
    available: s.mode === 'git' ? `Latest: ${s.latest || ''}` : 'A new version is on GitHub: press A to open the download page',
    updating: 'Downloading the update…',
    downloading: `Downloading ${s.version || ''}… ${s.percent || 0}%`,
    ready: s.mode === 'git' ? (s.needsInstall ? 'Updated. Run npm install, then restart' : 'Updated. Press A to restart') : 'Downloaded. Installs when you close Glass Frame, or press A to restart now',
    error: `Could not update: ${s.error || 'unknown error'}`,
  }[s.status] || '';
  return `${ver} · ${msg}`;
}
function onUpdateState(s) {
  updateState = s;
  const t = activeTab();
  if (t && t.page === 'settings' && settingsCat === 'About Glass Frame') renderSettingsPage();
}
window.addEventListener('DOMContentLoaded', () => window.host.updateState().then(onUpdateState));
window.host.onUpdateState(onUpdateState);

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
  if (cat === 'Ad blocker') refreshAdblock();
  renderSettingsPage();
  $('#settings-content').scrollTop = 0;
}
let aboutText = '';
let restartNeeded = false;
Promise.all([window.host.versions(), window.host.gpuInfo()]).then(([v, g]) => { aboutText = `Version ${v.app} · Chromium ${v.chrome} · GPU acceleration ${g.enabled ? 'on' : 'off'}`; });

/* ---------------------------------------------------------------- ad blocker (main process: src/adblock.js) */
let adblockInfo = null;
function adblockSite(t = activeTab()) { return isWeb(t) && /^https?:/.test(t.url || '') ? hostOf(t.url).toLowerCase() : ''; }
function adblockAllowed(h) { return !!h && settings.adblockAllow.some(a => h === a || h.endsWith('.' + a)); }
function setAdblockAllowed(h, allow) {
  settings.adblockAllow = settings.adblockAllow.filter(a => !(h === a || h.endsWith('.' + a)));
  if (allow) settings.adblockAllow.push(h);
  saveSettings();
}
function refreshAdblock(toastIt) {
  window.host.adblockStatus(0).then(s => {
    adblockInfo = s;
    if (toastIt) toast(adblockStatusText());
    if (s.loading && settingsCat === 'Ad blocker') setTimeout(refreshAdblock, 1500);
    if (activeTab().page === 'settings' && settingsCat === 'Ad blocker') renderSettingsPage();
  });
}
function adblockStatusText() {
  const s = adblockInfo;
  if (!settings.adblock) return 'Off';
  if (!s) return '…';
  if (!s.ready) return s.loading ? 'Downloading filter lists…' : (s.error || 'Starting…');
  return `On · ${s.blockedTotal.toLocaleString()} ads and trackers blocked since start`;
}
function adblockUpdatedText() {
  const s = adblockInfo;
  if (!s || !s.updated) return s && s.loading ? 'Downloading…' : '';
  const h = Math.round((Date.now() - s.updated) / 3600e3);
  const ago = h < 1 ? 'less than an hour ago' : h < 48 ? `${h} hours ago` : `${Math.round(h / 24)} days ago`;
  return `${s.filters.toLocaleString()} filters · updated ${ago}${s.error ? ' · ' + s.error : ''}`;
}
// The menu row: how many ads were blocked on this page, and allow / block ads on this site.
async function renderAdblockMenu() {
  const b = $('#menu-adblock'); if (!b) return;
  const t = activeTab(), h = adblockSite(t);
  if (!settings.adblock) { b.textContent = 'Ad blocker is off: turn it on'; return; }
  if (!h) { b.textContent = 'Ad blocker is on'; return; }
  if (adblockAllowed(h)) { b.textContent = `Block ads on this site`; return; }
  b.textContent = 'Allow ads on this site';
  const s = await window.host.adblockStatus(t.view && t.ready ? t.view.getWebContentsId() : 0);
  if (s.blockedOnPage) b.textContent = `Allow ads on this site (${s.blockedOnPage} blocked)`;
}

function activateSettingRow(el) {
  const key = el.dataset.setting;
  if (key.startsWith('action:')) return el._run && el._run();
  const def = SETTING_DEFS.find(d => d[1] === key);
  if (def[3] === 'na') return toast(`${def[2]}: not available in Glass Frame yet`);
  if (def[3] === 'text' || def[3] === 'name') return openOsk('setting:' + key, settings[key], def[2]);
  cycleSetting(key);
  renderSettingsPage();
}

// Side effects of settings that the shell handles itself.
function onSettingChanged(key, value) {
  if (key === 'buttonStyle') applyGlyphs();
  if (key === 'tabLayout') { applyAppearance(); }
  if (key === 'bookmarksBar' || key === 'lastTabClose') render();
  if (['theme', 'transparency', 'tabClose', 'cursorStyle', 'cursorSize', 'profileName'].includes(key)) applyAppearance();
  if (key === 'cursorSpeed') { renderSpeed(); }
  if (key.startsWith('adblock')) refreshAdblock();
  if (key === 'hwAccel') { restartNeeded = true; toast('Restart Glass Frame to apply (Settings → System)'); }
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
function applyAppearance() {
  if (typeof applyTheme === 'function') applyTheme();
  const root = document.documentElement.style;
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
window.addEventListener('beforeunload', () => { if (!PRIVATE) save('history', settings.historyMode === 'remember' ? historyItems : []); });
