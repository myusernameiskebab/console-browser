/* Glass Frame shell: tab strip, toolbar, start + welcome pages, focus
 * navigation, gamepad input, virtual cursor, right-click menu, OSK. */
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

const DEFAULT_FAVORITES = [
  { name: 'YouTube', url: 'https://www.youtube.com/' },
  { name: 'Wikipedia', url: 'https://en.wikipedia.org/' },
  { name: 'GitHub', url: 'https://github.com/' },
  { name: 'Twitch', url: 'https://www.twitch.tv/' },
  { name: 'Reddit', url: 'https://www.reddit.com/' },
  { name: 'DuckDuckGo', url: 'https://duckduckgo.com/' },
  { name: 'Xbox Cloud Gaming', url: 'https://www.xbox.com/play' },
  { name: 'Google Maps', url: 'https://maps.google.com/' },
];
const TILE_COLORS = ['#c4302b', '#3366cc', '#24292f', '#6441a5', '#ff4500', '#de5833', '#107c10', '#0f9d58', '#8a2be2', '#00838f'];
const ZOOMS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const PAGE_TITLES = { start: 'Start', welcome: 'Welcome', settings: 'Settings', history: 'History', downloads: 'Downloads', bookmarks: 'Bookmarks' };
const PAGE_ICONS = { start: '', welcome: '?', settings: '⚙', history: '↺', downloads: '↓', bookmarks: '★' };
// Ctrl+N opens a "fresh" window (just a new tab); Ctrl+Shift+N a private one (nothing saved).
const URLQ = new URLSearchParams(location.search);
const PRIVATE = URLQ.get('private') === '1';
const FRESH = PRIVATE || URLQ.get('fresh') === '1';
const isInternal = page => Object.prototype.hasOwnProperty.call(PAGE_TITLES, page);
// Cursor speed presets: multiplier on the stick response curve.
const CURSOR_SPEEDS = { slow: 0.35, medium: 0.6, fast: 1, advanced: 0.6 };
const SPEED_NAMES = { slow: 'Slow', medium: 'Medium', fast: 'Fast', advanced: 'Advanced' };

/* Cursor speed in px per 60 Hz frame for a stick tilt m (0..1).
 *  standard: gentle near the centre, fast at full tilt (quadratic)
 *  linear:   speed grows evenly with tilt
 *  dynamic:  precise at small tilts, and speeds up the longer the stick is held far out */
let stickHeldSince = 0;
function cursorSpeedFor(m, now) {
  const advanced = settings.cursorSpeed === 'advanced';
  const curve = advanced ? settings.cursorCurve : 'standard';
  const mult = CURSOR_SPEEDS[settings.cursorSpeed] * (advanced ? settings.cursorSensitivity : 1);
  let v;
  if (curve === 'linear') v = 1 + 19 * m;
  else if (curve === 'dynamic') {
    if (m > 0.75) { if (!stickHeldSince) stickHeldSince = now; } else stickHeldSince = 0;
    const boost = stickHeldSince ? 1 + Math.min((now - stickHeldSince) / 700, 1) * 1.6 : 1;
    v = (1.2 + 20 * Math.pow(m, 2.6)) * boost;
  } else v = 2 + 24 * m * m;
  return v * mult;
}

/* ------------------------------------------------------------------ state */
const state = {
  tabs: [],          // { id, page: 'start'|'welcome'|'web', url, title, view, zoom }
  active: 0,
  overlay: null,     // 'menu' | 'hub' | 'ctx' | 'osk' | null
  mode: 'cursor',    // 'cursor': left stick drives the pointer anywhere in the window; 'focus': D-pad moves the white focus box
  mouse: false,      // the real mouse moved last: hide the controller cursor, show the OS pointer
  cursor: { x: 400, y: 300 },   // window coordinates
  osk: { target: null, text: '', shift: false, masked: false },
  ctx: null,
  favorites: load('favorites', DEFAULT_FAVORITES),
};
let nextTabId = 1;
let focused = null;
const lastFocusPerLayer = {};


const activeTab = () => state.tabs[state.active];
const isWeb = (t = activeTab()) => t.page === 'web';
const cursorMode = () => !state.overlay && state.mode === 'cursor';
// Is the cursor over the web page area of a web tab?
function overPage() {
  if (!isWeb()) return false;
  if (videoFullscreen()) return true;   // the page fills the whole window
  const r = stageRect();
  return state.cursor.x >= r.left && state.cursor.x < r.right && state.cursor.y >= r.top && state.cursor.y < r.bottom;
}
const inPage = () => cursorMode() && overPage();
// Cursor position inside the web page, for sendInputEvent.
function pagePt() {
  if (videoFullscreen()) return { x: Math.round(state.cursor.x), y: Math.round(state.cursor.y) };
  const r = stageRect(); return { x: Math.round(state.cursor.x - r.left), y: Math.round(state.cursor.y - r.top) }; }

/* ------------------------------------------------------------------ url helpers */
function toUrl(input) {
  const s = input.trim();
  if (!s) return null;
  // "@google cats", "@ddg cats": search with that engine.
  const sc = parseShortcut(s);
  if (sc && SEARCH_ENGINES[sc.name]) return SEARCH_ENGINES[sc.name][1] + encodeURIComponent(sc.query);
  if (/^[a-z]+:\/\//i.test(s) || /^about:/i.test(s)) return s;
  if (/^localhost(:\d+)?(\/|$)/i.test(s)) return 'http://' + s;
  if (!/\s/.test(s) && /^[^/]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(s)) return 'https://' + s;
  return searchUrl(s);
}
// Address bar shortcut at the start of the text, if it is turned on in Settings > Search.
function parseShortcut(text) {
  for (const [name, , keys] of ADDRESS_SHORTCUTS) {
    if (settings['sc_' + name] === false) continue;
    for (const k of keys) {
      const lower = text.toLowerCase();
      if (lower === k || lower.startsWith(k + ' ') || (k.length === 1 && lower.startsWith(k))) return { name, query: text.slice(k.length).trim() };
    }
  }
  return null;
}
// Shortcuts that act on the browser itself instead of searching the web. Returns true if handled.
const ACTION_WORDS = [['settings', 'settings'], ['history', 'history'], ['downloads', 'downloads'], ['extensions', 'extensions'], ['new tab', 'newtab'], ['close tab', 'closetab'], ['reload', 'reload'], ['full screen', 'fullscreen'], ['fullscreen', 'fullscreen'], ['start', 'start'], ['guide', 'welcome'], ['exit', 'quit'], ['quit', 'quit']];
function runLocalShortcut(text) {
  const sc = parseShortcut(text.trim());
  if (!sc || SEARCH_ENGINES[sc.name]) return false;
  const q = sc.query.toLowerCase();
  const has = s => (s || '').toLowerCase().includes(q);
  if (sc.name === 'bookmarks') {
    const f = state.favorites.find(f => has(f.title) || has(f.url));
    if (f) navigate(activeTab(), f.url); else { showPage('start'); toast(q ? `No favorite matches "${sc.query}"` : 'Your favorites'); }
  } else if (sc.name === 'tabs') {
    const i = state.tabs.findIndex((t, n) => n !== state.active && (has(t.title) || has(t.url)));
    if (i >= 0) switchTab(i); else toast(`No open tab matches "${sc.query}"`);
  } else if (sc.name === 'history') {
    historyFilter = sc.query; openInternal('history');
  } else if (sc.name === 'actions') {
    const hit = ACTION_WORDS.find(([w]) => w.startsWith(q) || q.startsWith(w));
    if (hit && actions[hit[1]]) actions[hit[1]](); else toast('Actions: ' + ACTION_WORDS.map(a => a[0]).join(', '));
  }
  return true;
}
// The words searched for, when a URL is a results page of a known search engine.
function searchTermsOf(url) {
  try {
    const u = new URL(url);
    for (const [, base] of Object.values(SEARCH_ENGINES)) {
      const b = new URL(base + 'x');
      if (u.hostname !== b.hostname || u.pathname !== b.pathname) continue;
      const param = [...b.searchParams.keys()][0];
      const q = u.searchParams.get(param);
      if (q) return q;
    }
  } catch {}
  return null;
}
function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } }

/* ------------------------------------------------------------------ tabs */
// target: a URL, or 'start' / 'welcome' for the built-in pages.
// Links opened in a new tab: switch to it or not, per Settings > Tabs and browsing.
function openInNewTab(url) {
  newTab(url, settings.switchToNewTab !== false);
  if (settings.switchToNewTab === false) toast('Opened in a new tab');
}
function newTab(target = 'start', activate = true) {
  const tab = { id: nextTabId++, page: 'start', url: '', title: 'Start', view: null, zoom: settings.zoom };
  state.tabs.push(tab);
  if (isInternal(target)) { tab.page = target; tab.title = PAGE_TITLES[target]; }
  else navigate(tab, target);
  if (activate) switchTab(state.tabs.length - 1);
  persistTabs();
  render();
  return tab;
}

function ensureView(tab) {
  if (tab.view) return tab.view;
  const v = document.createElement('webview');
  v.setAttribute('partition', PRIVATE ? 'private' : 'persist:browser');
  v.setAttribute('allowpopups', '');
  if (settings.openPdf) v.setAttribute('plugins', '');
  v.classList.add('hidden');
  const update = () => { tab.url = v.getURL(); persistTabs(); render(); };
  v.addEventListener('did-navigate', update);
  v.addEventListener('did-navigate', () => addHistory(v.getURL(), v.getTitle()));
  v.addEventListener('did-navigate-in-page', update);
  v.addEventListener('page-favicon-updated', e => { tab.favicon = (e.favicons || []).find(u => /^https?:|^data:/.test(u)) || null; renderStrip(); });
  v.addEventListener('did-start-navigation', e => { if (e.isMainFrame && !e.isInPlace) tab.favicon = null; });
  v.addEventListener('page-title-updated', e => { tab.title = e.title; updateHistoryTitle(v.getURL(), e.title); render(); });
  v.addEventListener('did-start-loading', () => { tab.loading = true; render(); });
  // A link that turned out to be a download leaves the page as it was: show its real address again.
  v.addEventListener('did-stop-loading', () => { tab.loading = false; const u = v.getURL(); if (u && u !== tab.url && tab.page === 'web') { tab.url = u; persistTabs(); } render(); });
  v.addEventListener('enter-html-full-screen', () => { tab.videoFs = true; liftCursor(); });
  v.addEventListener('leave-html-full-screen', () => { tab.videoFs = false; liftCursor(); });
  v.addEventListener('dom-ready', () => {
    tab.ready = true; tab.wcId = v.getWebContentsId(); v.setZoomFactor(tab.zoom);
    tab.pointerCss = null;   // a new document drops inserted CSS
    if (padActive) hidePointerIn(tab);
  });
  $('#views').appendChild(v);
  tab.view = v;
  return v;
}

function navigate(tab, url) {
  const v = ensureView(tab);
  tab.page = 'web';
  tab.url = url;
  tab.title = hostOf(url);
  if (tab.ready) v.loadURL(url).catch(() => {}); else v.src = url;   // downloads abort the navigation: that's fine
  if (padActive) state.mode = 'cursor';
  render();
}

function showPage(page) {
  const t = activeTab();
  t.page = page;
  if (page !== 'web') t.title = PAGE_TITLES[page];
  closeOverlay();
  setFocus(null);
  persistTabs();
  render();
}

function switchTab(i) {
  if (!state.tabs.length) return;
  state.active = (i + state.tabs.length) % state.tabs.length;
  if (focused && !focused.closest('#chrome')) setFocus(null);
  render();
}

// Recently closed tabs, for Ctrl+Shift+T.
const closedTabs = [];
function closeTab(i) {
  if (state.tabs.length === 1 && lastTabGuard()) return;
  const [tab] = state.tabs.splice(i, 1);
  if (tab && (isWeb(tab) ? tab.url : tab.page !== 'start')) {
    closedTabs.push({ target: isWeb(tab) ? tab.url : tab.page, index: i });
    if (closedTabs.length > 25) closedTabs.shift();
  }
  if (tab.view) tab.view.remove();
  if (!state.tabs.length) newTab('start', false);
  if (state.active >= state.tabs.length) state.active = state.tabs.length - 1;
  setFocus(null);
  persistTabs();
  render();
}

function persistTabs() {
  if (FRESH) return;   // only the first window's tabs are restored next time
  save('session', { active: state.active, tabs: state.tabs.map(t => (t.page === 'web' ? t.url : t.page)) });
}

/* ------------------------------------------------------------------ actions */
const actions = {
  back() {
    const t = activeTab();
    if (!isWeb(t)) { if (t.view && t.url) { t.page = 'web'; t.title = t.view.getTitle() || hostOf(t.url); render(); } return; }
    if (t.view && t.ready && t.view.canGoBack()) t.view.goBack(); else showPage('start');
  },
  forward() { const t = activeTab(); if (t.view && isWeb(t) && t.view.canGoForward()) t.view.goForward(); },
  reload() { closeOverlay(); const t = activeTab(); if (t.view && isWeb(t)) t.view.reload(); },
  start() { showPage('start'); },
  welcome() { openGuide(); },
  sidebar() { setSetting('tabLayout', settings.tabLayout === 'vertical' ? 'horizontal' : 'vertical'); render(); },
  address() { openOsk('address', isWeb() ? activeTab().url : ''); },
  menu() { renderAdblockMenu(); openSideMenu('menu'); },
  hub() { renderHub(); openSideMenu('hub'); },
  newtab() { closeOverlay(); newTab(newTabTarget()); },
  closetab() { closeOverlay(); closeTab(state.active); },
  fav() { closeOverlay(); openBookmarkAdd(); },
  favstart() {
    closeOverlay();
    const t = activeTab();
    if (!isWeb(t)) return toast('Open a web page first');
    if (state.favorites.some(f => f.url === t.url)) return toast('Already in favorites');
    state.favorites.push({ name: (t.title || hostOf(t.url)).slice(0, 40), url: t.url });
    save('favorites', state.favorites);
    renderTiles();
    toast('Added to favorites');
  },
  zoomreset() { closeOverlay(); setZoom(1); },
  adblocksite() {
    const t = activeTab(), h = adblockSite(t);
    closeOverlay();
    if (!settings.adblock) { setSetting('adblock', true); if (t.view && t.ready && isWeb(t)) t.view.reload(); return toast('Ad blocker on'); }
    if (!h) return toast('Open a website first');
    const was = adblockAllowed(h);
    setAdblockAllowed(h, !was);
    toast(was ? `Blocking ads on ${h} again` : `Ads allowed on ${h}`);
    if (t.view && t.ready) t.view.reload();
  },
  settings() { openInternal('settings'); },
  history() { openInternal('history'); },
  downloads() { openInternal('downloads'); },
  settingssearch() { openOsk('settingssearch', settingsQuery, 'Search settings'); },
  copyurl() { closeOverlay(); copyPageAddress(); },
  histsearch() { openOsk('history', historyFilter, 'Search history'); },
  histclearfilter() { historyFilter = ''; renderHistoryPage(); setFocus(null); focusDefault(); },
  histclearall() { clearHistory(); renderHistoryPage(); setFocus(null); focusDefault(); toast('History cleared'); },
  dlfolder() { window.host.downloadOpenFolder(); },
  permallow() { answerPermission(true); },
  permblock() { answerPermission(false); },
  async extensions() { await renderExtensions(await window.host.extList()); openOverlay('ext'); },
  async extreload() { const list = await window.host.extReload(); await renderExtensions(list); toast(`${list.filter(e => !e.error).length} extension(s) loaded. Reload pages to use them.`); },
  extopen() { closeOverlay(); window.host.extOpenFolder(); toast('Put unpacked extension folders (or .zip files) here, then Reload extensions'); },
  cursorspeed() {
    const order = Object.keys(CURSOR_SPEEDS);
    settings.cursorSpeed = order[(order.indexOf(settings.cursorSpeed) + 1) % order.length];
    saveSettings();
    renderSpeed();
    toast(`Cursor speed: ${SPEED_NAMES[settings.cursorSpeed]}`);
  },
  fullscreen() { closeOverlay(); window.host.toggleFullscreen(); },
  quit() {
    if (settings.confirmCloseTabs && state.tabs.length > 1 && state.overlay !== 'confirm') {
      $('#confirm-text').textContent = `Close ${state.tabs.length} tabs and exit Glass Frame?`;
      return openOverlay('confirm');
    }
    window.host.quit();
  },
  confirmquit() { window.host.quit(); },
  confirmcancel() { closeOverlay(); },
};

function openInternal(page) {
  closeOverlay();
  const i = state.tabs.findIndex(t => t.page === page);
  if (i >= 0) { state.shownPage = null; switchTab(i); } else newTab(page);
}

function setZoom(z) {
  const t = activeTab();
  if (!isWeb(t) || !t.view || !t.ready) return;
  t.zoom = z;
  t.view.setZoomFactor(z);
  toast(`Zoom ${Math.round(z * 100)}%`);
}
function stepZoom(dir) {
  const t = activeTab();
  let i = ZOOMS.findIndex(z => z >= t.zoom - 0.001);
  if (i < 0) i = ZOOMS.indexOf(1);
  setZoom(ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + dir))]);
}

/* ------------------------------------------------------------------ overlays */
function openOverlay(name) {
  state.overlay = name;
  $$('.overlay').forEach(o => (o.hidden = o.dataset.layer !== name));
  setFocus(null);
  focusDefault();
  render();
}
/* The "..." menu and the favorites hub adapt to the input that opened them:
 * mouse -> a compact dropdown under its toolbar button (small rows, shortcut hints, dividers);
 * controller / keyboard -> the big console list with the white focus box. */
function openSideMenu(name) {
  if (state.overlay === name) return closeOverlay();
  const ov = $(`#${name}-overlay`), panel = $('.panel', ov);
  const compact = lastInput === 'mouse';
  ov.classList.toggle('compact', compact);
  panel.style.top = panel.style.right = '';
  if (compact) {
    const btn = $(`#toolbar [data-action="${name}"]`);
    const r = btn && btn.getBoundingClientRect();
    if (r && r.width) {
      panel.style.top = `${Math.round(r.bottom + 4)}px`;
      panel.style.right = `${Math.max(6, Math.round(window.innerWidth - r.right))}px`;
    }
  }
  openOverlay(name);
  if (compact) setFocus(null);   // no preselected row: the mouse hover highlights instead
}
// The controller was picked up while a mouse-style menu is open: switch it to the console list.
function sideMenuToController() {
  const ov = state.overlay && $(`#${state.overlay}-overlay.compact`);
  if (!ov) return;
  ov.classList.remove('compact');
  const panel = $('.panel', ov);
  panel.style.top = panel.style.right = '';
  if (!focused) focusDefault();
}
function closeOverlay() {
  if (!state.overlay) return;
  if (state.overlay === 'osk' && state.osk.target === 'page') pageEdit('blur');
  state.overlay = null;
  $$('.overlay').forEach(o => (o.hidden = true));
  setFocus(null);
  focusDefault();
  render();
}

/* ---- right-click menu (built by us so it works with a controller) ---- */
function openContextMenu(p) {
  const items = [];
  if (p.linkURL) {
    items.push(['Open link in new tab', () => openInNewTab(p.linkURL)]);
    items.push(['Open link', () => navigate(activeTab(), p.linkURL)]);
    items.push(['Copy link', () => { window.host.copy(p.linkURL); toast('Link copied'); }]);
  }
  if (p.mediaType === 'image' && p.srcURL) items.push(['Open image in new tab', () => newTab(p.srcURL)]);
  if (p.selectionText) items.push(['Copy', () => { window.host.copy(p.selectionText); toast('Copied'); }],
    ['Search for “' + p.selectionText.slice(0, 24) + '”', () => newTab(searchUrl(p.selectionText))]);
  if (p.isEditable) items.push(['Type here', () => openOskForPage()]);
  items.push(['Copy page address', copyPageAddress]);
  items.push(['Back', actions.back], ['Reload', actions.reload], ['Add to favorites', actions.fav]);

  const panel = $('#ctx-panel');
  panel.innerHTML = '';
  state.ctx = items.map(([label, fn], i) => {
    const b = document.createElement('button');
    b.dataset.nav = '';
    b.dataset.ctx = i;
    b.textContent = label;
    panel.appendChild(b);
    return fn;
  });
  // Place next to the cursor, kept on screen.
  openOverlay('ctx');
  const w = panel.offsetWidth, h = panel.offsetHeight;
  panel.style.left = Math.min(state.cursor.x + 24, innerWidth - w - 16) + 'px';
  panel.style.top = Math.max(16, Math.min(state.cursor.y, innerHeight - h - 70)) + 'px';
}

/* ------------------------------------------------------------------ rendering */
function render() {
  const t = activeTab();
  renderStrip();
  const addr = $('#address');
  addr.classList.toggle('has-url', isWeb(t));
  const terms = isWeb(t) && settings.showSearchTerms && searchTermsOf(t.url);
  $('#address-text').textContent = terms || (isWeb(t) ? t.url : 'Search or enter web address');
  // Site information button on websites (warns on plain http); the search engine icon elsewhere.
  const site = isWeb(t) && /^https?:/.test(t.url || '');
  $('#site-btn').hidden = !site;
  $('#site-btn').classList.toggle('insecure', site && t.url.startsWith('http:'));
  $('#engine-ico').hidden = site;
  for (const page of Object.keys(PAGE_TITLES)) $(`#${page}-page`).hidden = t.page !== page;
  if (t.page !== state.shownPage || t.id !== state.shownTab) {
    state.shownPage = t.page; state.shownTab = t.id;
    if (isInternal(t.page)) { renderInternalPage(t.page); $(`#${t.page}-page`).scrollTop = 0; }
  }
  state.tabs.forEach(tab => tab.view && tab.view.classList.toggle('hidden', tab !== t || !isWeb(tab)));
  $('#loading').hidden = !(t.loading && isWeb(t));
  $('#cursor').hidden = !cursorMode() || state.mouse;
  $('[data-action="back"]').disabled = !(isWeb(t) || (t.view && t.url));
  $('[data-action="forward"]').disabled = !(t.view && isWeb(t) && t.ready && t.view.canGoForward());
  if (focused && (!document.body.contains(focused) || focused.disabled || focused.offsetParent === null)) setFocus(null);
  if (!cursorMode() && !focused) focusDefault();
  if (cursorMode() && focused) setFocus(null);
  placeCursor();
  renderHints();
  if (typeof afterRender === 'function') afterRender();
}

function renderStrip() {
  const wrap = $('#tabstrip-tabs');
  const keepFocus = focused && focused.dataset.tab !== undefined ? +focused.dataset.tab : null;
  wrap.innerHTML = '';
  state.tabs.forEach((t, i) => {
    const b = document.createElement('button');
    b.className = 'tab' + (i === state.active ? ' active' : '');
    b.dataset.nav = '';
    b.dataset.tab = i;
    const label = isWeb(t) ? (t.title || hostOf(t.url)) : PAGE_TITLES[t.page];
    b.innerHTML = '<span class="ico"></span><span class="t"></span><span class="x" data-close title="Close tab">✕</span>';
    const ico = b.querySelector('.ico');
    if (isWeb(t) && t.favicon) { const img = document.createElement('img'); img.src = t.favicon; img.onerror = () => { t.favicon = null; img.remove(); ico.textContent = (hostOf(t.url)[0] || '•').toUpperCase(); }; ico.classList.add('has-img'); ico.appendChild(img); }
    else if (isWeb(t)) ico.textContent = (hostOf(t.url)[0] || '•').toUpperCase();
    else { ico.classList.add('internal-ico'); ico.textContent = PAGE_ICONS[t.page] || ''; }
    b.querySelector('.t').textContent = label;
    wrap.appendChild(b);
  });
  if (keepFocus !== null) {
    const el = $(`.tab[data-tab="${Math.min(keepFocus, state.tabs.length - 1)}"]`);
    if (el) { focused = el; el.classList.add('focused'); }
  }
}

function renderSpeed() {
  if (!CURSOR_SPEEDS[settings.cursorSpeed]) settings.cursorSpeed = 'medium';
  $('#menu-speed').textContent = `Cursor speed: ${SPEED_NAMES[settings.cursorSpeed]}`;
}

function renderExtensions(list) {
  const wrap = $('#ext-list');
  wrap.innerHTML = '';
  if (!list.length) list = [{ name: 'No extensions yet', note: 'Add unpacked extensions to the extensions folder.' }];
  for (const e of list) {
    const d = document.createElement('div');
    d.className = 'ext' + (e.error ? ' err' : '');
    d.textContent = e.name;
    const sm = document.createElement('small');
    sm.textContent = e.error || e.note || `Version ${e.version}`;
    d.appendChild(sm);
    wrap.appendChild(d);
  }
}

function renderTiles() {
  const wrap = $('#tiles');
  wrap.innerHTML = '';
  state.favorites.forEach((f, i) => {
    const b = document.createElement('button');
    b.className = 'tile';
    b.dataset.nav = '';
    b.dataset.fav = i;
    b.innerHTML = '<span class="mono"></span><span class="name"></span>';
    const m = b.querySelector('.mono');
    m.textContent = f.name[0].toUpperCase();
    m.style.background = TILE_COLORS[i % TILE_COLORS.length];
    b.querySelector('.name').textContent = f.name;
    wrap.appendChild(b);
  });
  const add = document.createElement('button');
  add.className = 'tile add';
  add.dataset.nav = '';
  add.dataset.action = 'address';
  add.innerHTML = '<span class="mono">+</span><span class="name">Go to a site</span>';
  wrap.appendChild(add);
}

function renderHub() {
  const wrap = $('#hub-list');
  wrap.innerHTML = '';
  state.favorites.forEach((f, i) => {
    const b = document.createElement('button');
    b.dataset.nav = '';
    b.dataset.fav = i;
    b.innerHTML = '<span></span><span class="h"></span>';
    b.firstChild.textContent = f.name;
    b.lastChild.textContent = hostOf(f.url);
    wrap.appendChild(b);
  });
}

function renderHints() { /* no bottom bar: the top bar is the only chrome */ }

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2000);
}

/* ------------------------------------------------------------------ focus navigation */
function layerRoots() {
  if (state.overlay) return [$(`[data-layer="${state.overlay}"]`)];
  const t = activeTab();
  if (isInternal(t.page)) return [$('#chrome'), $(`#${t.page}-page`)];
  return [$('#chrome'), $('#findbar')];
}
function navItems() {
  return layerRoots().flatMap(r => $$('[data-nav]', r)).filter(el => !el.disabled && el.offsetParent !== null);
}
function layerKey() { return state.overlay || activeTab().page; }

function setFocus(el) {
  if (focused) focused.classList.remove('focused');
  focused = el;
  if (el) {
    el.classList.add('focused');
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    lastFocusPerLayer[layerKey()] = el;
  }
  renderHints();
}
function focusDefault() {
  if (cursorMode()) return;
  const items = navItems();
  if (!items.length) return;
  const remembered = lastFocusPerLayer[layerKey()];
  if (remembered && items.includes(remembered)) return setFocus(remembered);
  let pick;
  const t = activeTab();
  if (state.overlay === 'osk') pick = $('.key[data-r="1"][data-c="0"]');
  else if (state.overlay) pick = items[0];
  else if (t.page === 'start') pick = $('.tile');
  else if (t.page === 'welcome') pick = $('#welcome-go');
  else if (t.page === 'settings') pick = $('.scat.selected') || $('#settings-search');
  else if (isInternal(t.page)) pick = $(`#${t.page}-page [data-nav]`);
  else pick = $('#address');
  setFocus(pick && items.includes(pick) ? pick : items[0]);
}

function moveFocus(dir) {
  const items = navItems();
  if (!focused || !items.includes(focused)) return focusDefault();
  const r = focused.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best = null, bestScore = Infinity;
  for (const el of items) {
    if (el === focused) continue;
    const b = el.getBoundingClientRect();
    const dx = b.left + b.width / 2 - cx, dy = b.top + b.height / 2 - cy;
    let main, cross;
    if (dir === 'left') { if (b.right > r.left + 2) continue; main = -dx; cross = Math.abs(dy); }
    if (dir === 'right') { if (b.left < r.right - 2) continue; main = dx; cross = Math.abs(dy); }
    if (dir === 'up') { if (b.bottom > r.top + 2) continue; main = -dy; cross = Math.abs(dx) * 0.6; }
    if (dir === 'down') { if (b.top < r.bottom - 2) continue; main = dy; cross = Math.abs(dx) * 0.6; }
    const score = main + cross * 2.2;
    if (score < bestScore) { bestScore = score; best = el; }
  }
  if (best) setFocus(best);
  else if (dir === 'down' && !state.overlay && isWeb()) { state.mode = 'cursor'; setFocus(null); render(); }
}

function activate(el) {
  if (!el) return;
  if (el._run) return el._run();
  if (el.dataset.ctx !== undefined) { const fn = state.ctx[+el.dataset.ctx]; closeOverlay(); return fn(); }
  if (el.dataset.fav !== undefined) { const f = state.favorites[+el.dataset.fav]; closeOverlay(); return navigate(activeTab(), f.url); }
  if (el.dataset.tab !== undefined) { switchTab(+el.dataset.tab); return; }
  if (el.dataset.scat !== undefined) return selectSettingsCat(el.dataset.scat);
  if (el.dataset.k !== undefined) return oskKey(el.dataset.k);
  if (el.dataset.setting !== undefined) return activateSettingRow(el);
  if (el.dataset.hist !== undefined) { const h = historyItems[+el.dataset.hist]; return h && navigate(activeTab(), h.url); }
  if (el.dataset.dl !== undefined) return activateDownload(el);
  const a = el.dataset.action;
  if (a && actions[a]) actions[a]();
}

/* ------------------------------------------------------------------ on-screen keyboard
 * Layout and look follow the LatensUI keyboard: 4 rows of 11 character keys,
 * then a function row (Shift, ABC, @#:, accents, space, backspace) and a
 * navigation row (caret left/right, more, hint style, Done). Keys with a
 * controller shortcut show it as a small badge. */
const OSK_LAYERS = {
  abc: [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '@'],
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p', '#'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', '"', '/'],
    ['z', 'x', 'c', 'v', 'b', 'n', 'm', '-', '_', '?', '!'],
  ],
  sym: [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '@'],
    ['#', '$', '%', '^', '&', '*', '(', ')', '[', ']', '='],
    ['+', '~', '`', '|', '\\', '{', '}', '<', '>', "'", '/'],
    [':', ';', ',', '.', '€', '£', '¥', '°', '§', '?', '!'],
  ],
  acc: [
    ['à', 'á', 'â', 'ã', 'ä', 'å', 'æ', 'ç', 'è', 'é', 'ê'],
    ['ë', 'ì', 'í', 'î', 'ï', 'ñ', 'ò', 'ó', 'ô', 'õ', 'ö'],
    ['ø', 'œ', 'ù', 'ú', 'û', 'ü', 'ý', 'ÿ', 'ß', 'ð', 'þ'],
    ['¿', '¡', '«', '»', '“', '”', '‘', '’', '–', '—', '…'],
  ],
  web: [
    ['.com', '.org', '.net', '.io', '.pt', '.co.uk', 'www.', 'https://', '://', '?', '='],
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p', '&'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', ':', '/'],
    ['z', 'x', 'c', 'v', 'b', 'n', 'm', '.', '-', '_', '#'],
  ],
};
// [key, label, width, controller badge, keyboard badge]
const OSK_FN_ROWS = [
  [['{shift}', '⇧', 1.3, 'LT', 'Shift'], ['{abc}', 'ABC', 1.3], ['{sym}', '@#:', 1.3, 'RT', ''], ['{acc}', 'à', 1.3], ['{space}', '␣', 1.7, 'Y', 'Space'], ['{bksp}', '⌫', 2, 'X', 'Bksp']],
  [['{left}', '‹', 1.6, 'LB', '←'], ['{right}', '›', 1.6, 'RB', '→'], ['{web}', '•••', 1.6], ['{hints}', '🎮︎', 1.6, 'VIEW', 'Tab'], ['{done}', 'Done', 2.4, 'MENU', 'Enter']],
];

function buildOsk() {
  const wrap = $('#osk-keys');
  wrap.innerHTML = '';
  const grid = document.createElement('div');
  grid.className = 'osk-grid';
  for (let r = 0; r < 4; r++) for (let c = 0; c < 11; c++) {
    const b = document.createElement('button');
    b.className = 'key';
    b.dataset.nav = '';
    b.dataset.r = r; b.dataset.c = c;
    grid.appendChild(b);
  }
  wrap.appendChild(grid);
  for (const row of OSK_FN_ROWS) {
    const rEl = document.createElement('div');
    rEl.className = 'osk-fn';
    for (const [k, label, w, pad, kb] of row) {
      const b = document.createElement('button');
      b.className = 'fkey';
      b.dataset.nav = '';
      b.dataset.k = k;
      b.style.flexGrow = w;
      b.innerHTML = '<span class="fl"></span><span class="badge"></span>';
      b.querySelector('.fl').textContent = label;
      b.dataset.pad = pad || '';
      b.dataset.kb = kb || '';
      rEl.appendChild(b);
    }
    wrap.appendChild(rEl);
  }
}

function refreshOsk() {
  const o = state.osk;
  const layer = OSK_LAYERS[o.layer];
  $$('#osk-keys .key').forEach(b => {
    let k = layer[+b.dataset.r][+b.dataset.c];
    if (o.shift && k.length === 1) k = k.toUpperCase();
    b.dataset.k = k;
    b.textContent = k;
    b.classList.toggle('long', k.length > 2);
  });
  $$('#osk-keys .fkey').forEach(b => {
    const k = b.dataset.k;
    b.classList.toggle('on', (k === '{shift}' && o.shift) || (k === '{abc}' && o.layer === 'abc') ||
      (k === '{sym}' && o.layer === 'sym') || (k === '{acc}' && o.layer === 'acc') || (k === '{web}' && o.layer === 'web'));
    const badge = o.kbHints ? b.dataset.kb : (b.dataset.pad ? glyph(b.dataset.pad) : '');
    const el = b.querySelector('.badge');
    el.textContent = badge;
    el.hidden = !badge;
  });
  const shown = o.masked ? '•'.repeat(o.text.length) : o.text;
  $('#osk-before').textContent = shown.slice(0, o.caret);
  $('#osk-after').textContent = shown.slice(o.caret);
  $('#osk-count').textContent = `${o.text.length}/${o.max}`;
}

function openOsk(target, initial = '', label, masked = false, max) {
  if (lastInput !== 'pad' && target !== 'page') return openEntry(target, initial, label, masked);
  const text = initial || '';
  state.osk = { target, text, caret: text.length, shift: false, masked, layer: 'abc', max: max > 0 ? max : 2048, kbHints: !!load('oskKbHints', false) };
  $('#osk-label').textContent = label || (target === 'address' ? 'Address' : 'Text');
  refreshOsk();
  openOverlay('osk');
}
/* ---- normal text box, used instead of the on-screen keyboard with a mouse or keyboard ---- */
function openEntry(target, initial = '', label, masked = false) {
  state.osk = { target, text: initial || '', caret: 0, shift: false, masked, layer: 'abc', max: 2048, kbHints: false };
  const ov = $('#entry-overlay'), input = $('#entry-input');
  $('#entry-label').textContent = label || (target === 'address' ? 'Search or enter web address' : 'Text');
  input.type = masked ? 'password' : 'text';
  input.value = initial || '';
  ov.classList.toggle('at-address', target === 'address');
  if (target === 'address') {
    const r = $('#omnibox').getBoundingClientRect();
    Object.assign($('#entry-panel').style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px' });
  } else Object.assign($('#entry-panel').style, { left: '', top: '', width: '' });
  openOverlay('entry');
  setFocus(null);
  input.focus(); input.select();
}
function entryKey(e) {
  if (e.key === 'Escape') { e.preventDefault(); return closeOverlay(); }
  if (e.key === 'Enter') { e.preventDefault(); state.osk.text = $('#entry-input').value; return oskSubmit(); }
}
async function openOskForPage() {
  const info = await pageEdit('get');
  if (info) openOsk('page', info.value, info.label || 'Text', info.password, info.max);
}

function oskInsert(str) {
  const o = state.osk;
  if (o.text.length + str.length > o.max) return toast(`Limit is ${o.max} characters`);
  o.text = o.text.slice(0, o.caret) + str + o.text.slice(o.caret);
  o.caret += str.length;
}

function oskKey(k) {
  const o = state.osk;
  let changed = false;
  switch (k) {
    case '{shift}': o.shift = !o.shift; break;
    case '{abc}': o.layer = 'abc'; break;
    case '{sym}': o.layer = o.layer === 'sym' ? 'abc' : 'sym'; break;
    case '{acc}': o.layer = o.layer === 'acc' ? 'abc' : 'acc'; break;
    case '{web}': o.layer = o.layer === 'web' ? 'abc' : 'web'; break;
    case '{hints}': o.kbHints = !o.kbHints; save('oskKbHints', o.kbHints); toast(o.kbHints ? 'Showing keyboard shortcuts' : 'Showing controller buttons'); break;
    case '{left}': o.caret = Math.max(0, o.caret - 1); break;
    case '{right}': o.caret = Math.min(o.text.length, o.caret + 1); break;
    case '{done}': case '{enter}': return oskSubmit();
    case '{space}': oskInsert(' '); changed = true; break;
    case '{bksp}':
      if (o.caret > 0) { o.text = o.text.slice(0, o.caret - 1) + o.text.slice(o.caret); o.caret--; }
      changed = true;
      break;
    default:
      oskInsert(k);
      changed = true;
      if (o.shift && k.length === 1) o.shift = false;
  }
  refreshOsk();
  if (changed && o.target === 'page') pageEdit('set', o.text);
}

function oskSubmit() {
  const o = state.osk;
  if (o.target.startsWith('fn:')) { const cb = oskCallbacks[o.target]; closeOverlay(); delete oskCallbacks[o.target]; return cb && cb(o.text.trim()); }
  if (o.target.startsWith('setting:')) {
    closeOverlay();
    const key = o.target.slice(8), text = o.text.trim();
    if (SETTING_DEFS.find(d => d[1] === key)[3] === 'name') { setSetting(key, text); renderSettingsPage(); return toast(text ? `Saved: ${text}` : 'Cleared'); }
    // Typed text must be a web address here, not a search.
    const typed = text && toUrl(text);
    const url = !text ? '' : typed && typed !== searchUrl(text) ? typed : 'https://' + text.replace(/^\/+/, '');
    setSetting(key, url);
    renderSettingsPage();
    return toast(url ? `Saved: ${url}` : 'Cleared');
  }
  if (o.target === 'settingssearch') { closeOverlay(); settingsQuery = o.text.trim(); renderSettingsPage(); setFocus(null); setFocus($('#settings-list [data-nav]') || $('#settings-search')); return; }
  if (o.target === 'history') { closeOverlay(); historyFilter = o.text.trim(); renderHistoryPage(); setFocus(null); focusDefault(); return; }
  if (o.target === 'address') {
    if (runLocalShortcut(o.text)) { closeOverlay(); return; }
    const url = toUrl(o.text);
    closeOverlay();
    if (url) navigate(activeTab(), url);
  } else {
    pageEdit('enter');
    state.overlay = null;  // skip blur: the page may be submitting
    $$('.overlay').forEach(x => (x.hidden = true));
    render();
  }
}

/* Type into the page by script so it works no matter which frame owns OS focus. */
function pageEdit(op, text = '') {
  const v = activeTab().view;
  if (!v) return Promise.resolve(null);
  const code = `(() => {
    let el = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    if (!el) return null;
    const op = ${JSON.stringify(op)}, T = ${JSON.stringify(text)};
    const textTypes = /^(text|search|email|url|tel|password|number|)$/i;
    const isField = el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && textTypes.test(el.getAttribute('type') || ''));
    if (op === 'blur') { if (isField || el.isContentEditable) el.blur(); return null; }
    if (el.isContentEditable) {
      if (op === 'set') { el.focus(); document.execCommand('selectAll'); document.execCommand('insertText', false, T); }
      if (op === 'enter') el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
      return { value: el.innerText, password: false, label: el.getAttribute('aria-label') || '' };
    }
    if (!isField || el.readOnly || el.disabled) return null;
    if (op === 'get') { const lab = el.labels && el.labels[0] ? el.labels[0].innerText.trim() : ''; return { value: el.value, password: el.type === 'password', max: el.maxLength, label: (lab || el.getAttribute('aria-label') || el.placeholder || el.name || '').slice(0, 40) }; }
    if (op === 'set') {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, T);
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: T, inputType: 'insertText' }));
    }
    if (op === 'enter') {
      el.dispatchEvent(new Event('change', { bubbles: true }));
      const o = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
      const ok = el.dispatchEvent(new KeyboardEvent('keydown', o));
      el.dispatchEvent(new KeyboardEvent('keypress', o));
      el.dispatchEvent(new KeyboardEvent('keyup', o));
      if (ok && el.form && el.tagName !== 'TEXTAREA') { el.form.requestSubmit ? el.form.requestSubmit() : el.form.submit(); }
    }
    return { value: el.value };
  })()`;
  return v.executeJavaScript(code).catch(() => null);
}

/* ------------------------------------------------------------------ virtual cursor */
function stageRect() { return $('#stage').getBoundingClientRect(); }
function placeCursor() {
  const c = $('#cursor');
  c.style.left = state.cursor.x + 'px';
  c.style.top = state.cursor.y + 'px';
}
let hovered = null, wasOverPage = false;
// The shell element under the cursor (tab, button, tile, settings row...), if any.
function shellTargetAt(x, y) {
  const el = document.elementFromPoint(x, y);
  if (!el || el.tagName === 'WEBVIEW') return null;
  return el;
}
function updateHover() {
  showWindowControlHover(cursorMode() && !state.mouse ? windowControlAt(state.cursor.x, state.cursor.y) : null);
  const el = !overPage() && cursorMode() ? shellTargetAt(state.cursor.x, state.cursor.y) : null;
  const nav = el && el.closest('[data-nav]');
  if (nav !== hovered) {
    if (hovered) hovered.classList.remove('chover');
    hovered = nav;
    if (hovered) hovered.classList.add('chover');
  }
}
function moveCursor(dx, dy) {
  pointerActivity();
  state.cursor.x = Math.max(0, Math.min(innerWidth - 1, state.cursor.x + dx));
  state.cursor.y = Math.max(0, Math.min(innerHeight - 1, state.cursor.y + dy));
  placeCursor();
  const v = activeTab().view, over = overPage();
  // While A is held, moves carry the left button so pages see a drag (text selection, sliders...).
  if (state.mouseHeld) state.mouseHeld.moved += Math.abs(dx) + Math.abs(dy);
  if (v && isWeb() && (over || state.mouseHeld)) {
    const p = pagePt();
    v.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y, modifiers: state.mouseHeld ? ['leftbuttondown'] : [] });
  } else if (v && isWeb() && wasOverPage) {
    const p = pagePt();
    v.sendInputEvent({ type: 'mouseLeave', x: p.x, y: p.y });
  }
  wasOverPage = over;
  updateHover();
}
// A with the cursor over the browser's own UI: click what is under it.
function shellClick() {
  const wc = windowControlAt(state.cursor.x, state.cursor.y);
  if (wc) {
    rumble();
    $('#cursor').classList.add('down');
    setTimeout(() => $('#cursor').classList.remove('down'), 120);
    return window.host.windowControl(wc);
  }
  const el = shellTargetAt(state.cursor.x, state.cursor.y);
  if (!el) return;
  rumble();
  $('#cursor').classList.add('down');
  setTimeout(() => $('#cursor').classList.remove('down'), 120);
  const x = el.closest('[data-close]');
  if (x) return closeTab(+x.closest('.tab').dataset.tab);
  const nav = el.closest('[data-nav]');
  if (nav && !nav.disabled) activate(nav);
}
// X with the cursor over the browser's own UI: close a tab, delete a history entry or favorite.
function shellSecondary() {
  const el = shellTargetAt(state.cursor.x, state.cursor.y);
  const nav = el && el.closest('[data-nav]');
  if (!nav) return;
  if (nav.dataset.tab !== undefined) return closeTab(+nav.dataset.tab);
  if (nav._x) return nav._x();
  const keep = focused; focused = nav;
  press('X', false, true);
  if (focused === nav) focused = keep;
}
let lastDown = { t: 0, x: 0, y: 0 };
// Hold A = hold the left mouse button. Down on press, up on release.
function pageMouseDown() {
  const v = activeTab().view;
  if (!v) return;
  const { x, y } = pagePt();
  const now = performance.now();
  const clickCount = now - lastDown.t < 400 && Math.hypot(x - lastDown.x, y - lastDown.y) < 12 ? 2 : 1;
  lastDown = { t: now, x, y };
  state.mouseHeld = { clickCount, moved: 0 };
  rumble();
  $('#cursor').classList.add('down');
  v.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount });
}
function pageMouseUp() {
  const held = state.mouseHeld;
  state.mouseHeld = null;
  $('#cursor').classList.remove('down');
  const v = activeTab().view;
  if (!v || !held) return;
  const { x, y } = pagePt();
  v.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: held.clickCount });
  afterPageClick();
  // Text selected by dragging (or double click): offer Copy / Search, like a selection actions menu.
  if (settings.selectionActions && (held.moved > 8 || held.clickCount > 1)) {
    setTimeout(async () => {
      const sel = await v.executeJavaScript('String(getSelection())').catch(() => '');
      if (sel && sel.trim() && !state.overlay) openContextMenu({ selectionText: sel.trim() });
    }, 220);
  }
}
function pageClick(button = 'left') {
  const v = activeTab().view;
  if (!v) return;
  const { x, y } = pagePt();
  v.sendInputEvent({ type: 'mouseDown', x, y, button, clickCount: 1 });
  v.sendInputEvent({ type: 'mouseUp', x, y, button, clickCount: 1 });
  if (button === 'left') afterPageClick();
}
function afterPageClick() {
  // If the click landed in a text field, bring up the on-screen keyboard.
  setTimeout(async () => {
    const info = await pageEdit('get');
    if (info && !state.overlay && lastInput !== 'pad') { activeTab().view.focus(); return; }   // type with the real keyboard
    if (info && !state.overlay) openOsk('page', info.value, info.label || 'Text', info.password, info.max);
    $('#focus-sink').focus();   // keep OS focus in the shell so the controller keeps working
  }, 180);
}
function pageScroll(dx, dy) {
  const v = activeTab().view;
  if (!v || (!dx && !dy)) return;
  // Chromium wheel convention: positive delta scrolls up/left.
  const p = pagePt();
  v.sendInputEvent({ type: 'mouseWheel', x: p.x, y: p.y, deltaX: -dx, deltaY: -dy, canScroll: true });
}
// Scroll Start / Settings / History / Downloads: the scrollable area under the cursor
// (in Settings, the sidebar or the content), else the page's main scroll area.
function scrollableAt(x, y) {
  for (let el = document.elementFromPoint(x, y); el && el !== document.body; el = el.parentElement) {
    const cs = getComputedStyle(el);
    if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1) return el;
  }
  return null;
}
function internalScroll(dy) {
  const page = isInternal(activeTab().page) ? $(`#${activeTab().page}-page`) : null;
  if (!page) return;
  let el = state.mode === 'cursor' ? scrollableAt(state.cursor.x, state.cursor.y) : (focused && scrollableAt(...center(focused)));
  if (!el || !page.contains(el)) el = page.id === 'settings-page' ? $('#settings-content') : page;
  el.scrollBy(0, dy);
}
function center(el) { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }

/* ------------------------------------------------------------------ input dispatch */
// Logical buttons, shared by gamepad and keyboard.
function press(btn, repeat = false, focusOnly = false) {
  const ov = state.overlay;
  if (!focusOnly) controllerUsed();
  pointerActivity();
  // Auto-repeat only for directions and for backspace on the keyboard.
  if (repeat && !['up', 'down', 'left', 'right'].includes(btn) && !(ov === 'osk' && btn === 'X')) return;
  switch (btn) {
    case 'A':
      if (inPage()) return pageMouseDown();
      if (cursorMode()) return shellClick();
      return activate(focused);
    case 'B':
      if (ov) return closeOverlay();
      // A video in full screen: B only leaves full screen, it does not go back.
      if (videoFullscreen()) return exitVideoFullscreen();
      if (isWeb() && state.mode === 'focus') { state.mode = 'cursor'; setFocus(null); return render(); }
      return actions.back();
    case 'X':
      if (ov === 'osk') return oskKey('{bksp}');
      if (inPage()) return pageClick('right');
      if (cursorMode() && !focusOnly) return shellSecondary();
      if (focused && focused._x) return focused._x();
      if (!ov && focused && focused.dataset.tab !== undefined) return closeTab(+focused.dataset.tab);
      if (!ov && focused && focused.dataset.hist !== undefined) { historyItems.splice(+focused.dataset.hist, 1); saveHistorySoon(); renderHistoryPage(); setFocus(null); return focusDefault(); }
      if (!ov && focused && focused.dataset.dl !== undefined && focused.dataset.kind === 'main') { const side = focused.nextElementSibling; if (side) activateDownload(side); return; }
      if (!ov && focused && focused.dataset.fav !== undefined && activeTab().page === 'start') {
        state.favorites.splice(+focused.dataset.fav, 1);
        save('favorites', state.favorites);
        renderTiles(); setFocus(null); focusDefault(); return toast('Favorite removed');
      }
      return;
    case 'Y':
      if (ov === 'osk') return oskKey('{space}');
      if (!ov) return actions.address();
      return;
    case 'LB': if (ov === 'osk') return oskKey('{left}'); if (!ov) switchTab(state.active - 1); return;
    case 'RB': if (ov === 'osk') return oskKey('{right}'); if (!ov) switchTab(state.active + 1); return;
    case 'LT':
      if (ov === 'osk') { state.osk.shift = !state.osk.shift; return refreshOsk(); }
      if (!ov) stepZoom(-1);
      return;
    case 'RT': if (ov === 'osk') return oskKey('{sym}'); if (!ov) stepZoom(1); return;
    case 'L3': if (ov === 'guide') return closeOverlay(); if (!ov || ov === 'menu') return openGuide(); return;
    case 'HOME': if (ov) closeOverlay(); return showPage('start');
    case 'TOUCH':
      if (inPage()) return pageClick('right');
      return ov === 'menu' ? closeOverlay() : openOverlay('menu');
    case 'VIEW': if (ov === 'osk') return oskKey('{hints}'); actions.fullscreen(); return;
    case 'MENU':
      if (ov === 'osk') return oskSubmit();
      return ov === 'menu' ? closeOverlay() : openOverlay('menu');
    case 'up': case 'down': case 'left': case 'right':
      if (inPage()) {
        if (btn === 'up' || btn === 'down') return pageScroll(0, btn === 'up' ? -160 : 160);
        return moveCursor(btn === 'left' ? -60 : 60, 0);
      }
      // The D-pad switches to the focus box (handy for lists and the keyboard).
      if (cursorMode()) { state.mode = 'focus'; render(); return; }
      return moveFocus(btn);
  }
}

function release(btn) {
  if (btn === 'A' && state.mouseHeld) pageMouseUp();
}

/* ---- page (video) full screen ----
 * The page's full-screen element fills the app window (it sits in the browser's
 * top layer, over the tab strip and toolbar). The cursor is a manual popover so
 * it can be lifted above that layer. */
function videoFullscreen() { return !!document.fullscreenElement || !!(activeTab() && activeTab().videoFs); }
function exitVideoFullscreen() {
  const v = activeTab().view;
  const done = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); };
  if (v) v.executeJavaScript('document.fullscreenElement ? document.exitFullscreen().then(() => 1) : 0', true).then(done, done);
  else done();
}
function liftCursor() {
  const c = $('#cursor');
  if (!c.showPopover) return;
  try { if (c.matches(':popover-open')) c.hidePopover(); if (document.fullscreenElement) c.showPopover(); } catch {}
}
document.addEventListener('fullscreenchange', liftCursor);

/* ---- controller vs real mouse ----
 * Using the controller hides the OS pointer (also inside web pages); moving the
 * real mouse brings it back and hides the controller cursor until the pad is used again. */
let padActive = false;
let lastInput = 'pad';   // 'pad' | 'mouse' | 'keyboard': decides on-screen keyboard vs a normal text box
const HIDE_POINTER_CSS = '*, *::before, *::after { cursor: none !important; }';
function hidePointerIn(tab) {
  if (!tab.view || !tab.ready || tab.pointerCss) return;
  tab.pointerCss = tab.view.insertCSS(HIDE_POINTER_CSS).catch(() => null);
}
function showPointerIn(tab) {
  const key = tab.pointerCss;
  tab.pointerCss = null;
  if (key && tab.view) key.then(k => k && tab.view.removeInsertedCSS(k).catch(() => {}));
}
function controllerUsed() {
  sideMenuToController();
  if (state.mouse) { state.mouse = false; $('#cursor').hidden = !cursorMode(); }
  if (padActive) return;
  padActive = true;
  document.body.classList.add('pad-active');
  state.tabs.forEach(hidePointerIn);
}
function mouseUsed() {
  lastInput = 'mouse';
  if (!padActive && state.mouse) return;
  padActive = false;
  state.mouse = true;
  document.body.classList.remove('pad-active');
  state.tabs.forEach(showPointerIn);
  if (hovered) { hovered.classList.remove('chover'); hovered = null; }
  $('#cursor').hidden = true;
}

/* ---- hide the cursor while a video plays ----
 * Only while a video is playing (or a page video is full screen): after a few
 * seconds without moving the controller cursor or the mouse, both the controller
 * cursor and the OS pointer hide. Any move or button brings them back. */
const IDLE_HIDE_MS = 3000;
let lastPointerActivity = Date.now(), cursorIdle = false, idleCheckBusy = false;
function pointerActivity() {
  lastPointerActivity = Date.now();
  if (!cursorIdle) return;
  cursorIdle = false;
  document.body.classList.remove('cursor-idle');
  state.tabs.forEach(t => { if (t.idlePointer) { t.idlePointer = false; if (!padActive) showPointerIn(t); } });
}
const VIDEO_PLAYING_JS = `[...document.querySelectorAll('video')].some(v => !v.paused && !v.ended && v.readyState > 2)`;
async function videoPlaying() {
  if (videoFullscreen()) return true;
  const t = activeTab();
  if (!t || !t.view || !t.ready || !isWeb()) return false;
  try { return !!(await t.view.executeJavaScript(VIDEO_PLAYING_JS, false)); } catch { return false; }
}
setInterval(async () => {
  if (cursorIdle || idleCheckBusy || state.overlay || Date.now() - lastPointerActivity < IDLE_HIDE_MS) return;
  idleCheckBusy = true;
  const playing = await videoPlaying();
  idleCheckBusy = false;
  if (!playing || cursorIdle || Date.now() - lastPointerActivity < IDLE_HIDE_MS) return;
  cursorIdle = true;
  document.body.classList.add('cursor-idle');
  const t = activeTab();
  if (t && !t.pointerCss) { t.idlePointer = true; hidePointerIn(t); }
}, 1000);

/* ---- keyboard fallback (also handy for testing without a controller) ---- */
const KEYMAP = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  Enter: 'A', Escape: 'B', F3: 'MENU', F6: 'Y', '[': 'LB', ']': 'RB', '-': 'LT', '=': 'RT',
};
window.addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('#entry-overlay')) return entryKey(e);
  if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) lastInput = 'keyboard';
  if (e.key === 'F11') { e.preventDefault(); return; }   // toggled in the main process (works inside pages too)
  // Ctrl+T, Ctrl+W, Ctrl+F... are caught in the main process (so they also work inside pages): see onShortcut.
  // Typing in a text box of the browser UI (find bar, downloads search): keys stay in the box.
  if (e.target.matches && e.target.matches('input.text-box')) return textBoxKey(e);
  if (state.overlay === 'osk' && e.key.length === 1 && !e.ctrlKey && !e.altKey) { e.preventDefault(); oskInsert(e.key); refreshOsk(); if (state.osk.target === 'page') pageEdit('set', state.osk.text); return; }
  if (state.overlay === 'osk' && e.key === 'Tab') { e.preventDefault(); return oskKey('{hints}'); }
  if (state.overlay === 'osk' && e.key === 'Backspace') { e.preventDefault(); return oskKey('{bksp}'); }
  if (state.overlay === 'osk' && e.key === 'Enter') { e.preventDefault(); return oskSubmit(); }
  const b = KEYMAP[e.key];
  if (b) { e.preventDefault(); press(b, e.repeat); }
});
window.addEventListener('keyup', e => { const b = KEYMAP[e.key]; if (b) release(b); });

/* ---- mouse still works ---- */
document.addEventListener('mousedown', () => { lastInput = 'mouse'; }, true);
document.addEventListener('click', e => {
  const x = e.target.closest('[data-close]');
  if (x) { e.stopPropagation(); return closeTab(+x.closest('.tab').dataset.tab); }
  const el = e.target.closest('[data-nav]');
  if (!el) { if (state.overlay && e.target.classList.contains('overlay')) closeOverlay(); return; }
  setFocus(el);
  activate(el);
});

// Middle click on a tab closes it, like other browsers.
document.addEventListener('auxclick', e => {
  const t = e.button === 1 && e.target.closest('.tab');
  if (t) { e.preventDefault(); closeTab(+t.dataset.tab); }
});

/* ---- gamepad ---- */
// Standard mapping: 0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 6 LT, 7 RT, 8 View, 9 Menu, 12-15 D-pad.
// 16 = Guide / PS button, 17 = DualSense / DualShock touchpad click.
const BTN = { 0: 'A', 1: 'B', 2: 'X', 3: 'Y', 4: 'LB', 5: 'RB', 6: 'LT', 7: 'RT', 8: 'VIEW', 9: 'MENU', 10: 'L3', 12: 'up', 13: 'down', 14: 'left', 15: 'right', 16: 'HOME', 17: 'TOUCH' };
const prev = {};
const repeatAt = {};
let stickDir = null, stickRepeatAt = 0, lastFrame = 0;

const dz = v => { const D = settings.deadzone; return Math.abs(v) < D ? 0 : Math.sign(v) * (Math.abs(v) - D) / (1 - D); };

let lastPad = null;
function rumble() {
  if (!settings.vibration || lastPad === null) return;
  const p = navigator.getGamepads()[lastPad];
  const a = p && p.vibrationActuator;
  if (a && a.playEffect) a.playEffect('dual-rumble', { duration: 35, strongMagnitude: 0.15, weakMagnitude: 0.45 }).catch(() => {});
}
// Show Xbox or PlayStation button names everywhere they appear.
function applyGlyphs() {
  $$('#pad .btxt').forEach(t => { t.dataset.btn = t.dataset.btn || t.textContent.trim(); t.textContent = glyph(t.dataset.btn); });
  $$('#pad .lbl[data-btn]').forEach(t => { t.textContent = t.dataset.label.replace('{}', glyph(t.dataset.btn)); });
  if (state.overlay === 'osk') refreshOsk();
}

// Only real controllers: headsets and other HID devices (e.g. a HyperX headset's
// volume / mute keys) can show up as "gamepads". Prefer ones with the standard
// layout; fall back to anything that isn't obviously an audio device.
const NOT_A_PAD = /headset|headphone|audio|hyperx|cloud|speaker|microphone|mic\b|consumer control|keyboard|mouse/i;
function realPads() {
  const all = Array.from(navigator.getGamepads ? navigator.getGamepads() : []).filter(p => p && p.connected !== false && !NOT_A_PAD.test(p.id));
  const std = all.filter(p => p.mapping === 'standard');
  return std.length ? std : all.filter(p => p.buttons.length >= 10 && p.axes.length >= 2);
}

function padTouched(pads) {
  return pads.some(p => p.buttons.some(b => b.pressed) || p.axes.some(a => Math.abs(a) > Math.max(0.35, settings.deadzone)));
}
function pollGamepads(now) {
  // Scale motion by elapsed time so speed is the same on 60 Hz and 144 Hz screens.
  const dt = lastFrame ? Math.min(now - lastFrame, 50) / 16.67 : 1;
  lastFrame = now;
  const pads = realPads();
  if (lastInput !== 'pad' && padTouched(pads)) lastInput = 'pad';
  const pressed = {};
  let lx = 0, ly = 0, rx = 0, ry = 0;
  for (const p of pads) {
    if (p.buttons.some(b => b.pressed)) {
      lastPad = p.index;
      const style = isPlayStationPad(p.id) ? 'ps' : 'xbox';
      if (style !== detectedPad) { detectedPad = style; applyGlyphs(); }
    }
    p.buttons.forEach((b, i) => { if (BTN[i] && (b.pressed || b.value > 0.5)) pressed[BTN[i]] = true; });
    lx += dz(p.axes[0] || 0); ly += dz(p.axes[1] || 0);
    rx += dz(p.axes[2] || 0); ry += dz(p.axes[3] || 0);
  }

  for (const name of new Set(Object.values(BTN))) {
    const down = !!pressed[name];
    if (down && !prev[name]) { press(name); repeatAt[name] = now + 380; }
    else if (down && now >= repeatAt[name]) { press(name, true); repeatAt[name] = now + 110; }
    else if (!down && prev[name]) release(name);
    prev[name] = down;
  }

  if (!state.overlay) {
    // Left stick: analog cursor anywhere in the window, with a response curve (fine aim near center, fast at full tilt).
    const mag = Math.hypot(lx, ly);
    if (mag > 0) {
      controllerUsed();
      if (state.mode !== 'cursor') { state.mode = 'cursor'; setFocus(null); render(); }
      const speed = cursorSpeedFor(Math.min(mag, 1), now) * dt;
      moveCursor((lx / mag) * speed * Math.min(mag, 1), (ly / mag) * speed * Math.min(mag, 1));
    }
    // Right stick: smooth scroll (web page, or Start / Settings / History / Downloads).
    const inv = settings.invertScroll ? -1 : 1;
    if (Math.abs(ry) > 0.02 || Math.abs(rx) > 0.02) {
      controllerUsed();
      if (isWeb()) pageScroll(rx * 34 * dt, ry * 34 * dt * inv);
      else internalScroll(ry * 30 * dt * inv);
    }
  } else {
    // Left stick behaves like the D-pad in menus.
    let dir = null;
    if (Math.abs(lx) > 0.5 || Math.abs(ly) > 0.5) dir = Math.abs(lx) > Math.abs(ly) ? (lx > 0 ? 'right' : 'left') : (ly > 0 ? 'down' : 'up');
    if (dir && dir !== stickDir) { press(dir); stickRepeatAt = now + 380; }
    else if (dir && now >= stickRepeatAt) { press(dir); stickRepeatAt = now + 140; }
    stickDir = dir;
    if (!state.overlay && Math.abs(ry) > 0.02) internalScroll(ry * 30 * dt);
  }
  requestAnimationFrame(pollGamepads);
}

window.addEventListener('gamepadconnected', e => { if (realPads().includes(e.gamepad) || realPads().some(p => p.index === e.gamepad.index)) toast(`Controller connected: ${e.gamepad.id.split('(')[0].trim()}`); });
window.addEventListener('gamepaddisconnected', () => toast('Controller disconnected'));

/* ------------------------------------------------------------------ boot */
async function boot() {
  buildOsk();
  renderTiles();
  renderSpeed();
  window.host.onOpenTab(url => openInNewTab(url));
  window.host.onToast(msg => toast(msg));
  window.host.onPopupBlocked(() => toast('Pop-up blocked'));
  applyGlyphs();
  window.host.onContextMenu(p => {
    const t = activeTab();
    if (t.wcId === p.webContentsId && isWeb(t) && !state.overlay) openContextMenu(p);
  });
  if (await window.host.isKiosk()) $('#menu-fullscreen').remove();

  const session = FRESH ? null : load('session', null);
  // First run: the controller guide pops up over the Start tab.
  let targets = (settings.startup === 'restore' && session && session.tabs && session.tabs.length) ? session.tabs.map(t => t || 'start').filter(t => t !== 'welcome')
    : (settings.startup === 'page' && settings.startupUrl) ? [settings.startupUrl] : [newTabTarget()];
  if (settings.showWelcome) { localStorage.removeItem('welcomeSeen'); setSetting('showWelcome', false); }
  const firstRun = !FRESH && !localStorage.getItem('welcomeSeen');
  if (firstRun) localStorage.setItem('welcomeSeen', '1');
  if (!targets.length) targets = [newTabTarget()];
  targets.forEach(u => newTab(u, false));
  switchTab(Math.min(session?.active || 0, state.tabs.length - 1));
  const r = stageRect();
  state.cursor = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  window.host.onOsMouseMoved(() => { pointerActivity(); mouseUsed(); });
  document.addEventListener('mousemove', e => { if (e.movementX || e.movementY) { pointerActivity(); mouseUsed(); } });
  focusDefault();
  render();
  if (firstRun) openGuide();
  requestAnimationFrame(pollGamepads);
}
// Run after settings.js, app.js and pages.js have all loaded.
window.addEventListener('DOMContentLoaded', boot);
