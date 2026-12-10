/* Console Browser — Chrome keyboard shortcuts and the features behind them:
 * window buttons for the controller cursor, reopen closed tab, find bar,
 * task manager, bookmarks manager, clear browsing data, private window badge.
 * Loaded last (after extras.js). */
'use strict';

/* ================================================================ window buttons
 * The minimise / maximise / close buttons are drawn by the OS over the right end
 * of the tab strip (left end on macOS), so a click from the controller cursor
 * can't reach them as an element: hit-test their area and ask the main process. */
function windowControlAt(x, y) {
  const wco = navigator.windowControlsOverlay;
  if (!wco || !wco.visible) return null;
  const r = wco.getTitlebarAreaRect();
  if (!r || !r.height || y < 0 || y >= r.height) return null;
  let left, right, order;
  if (r.x > 1) { left = 0; right = r.x; order = ['close', 'minimize', 'maximize']; }
  else { left = r.x + r.width; right = innerWidth; order = ['minimize', 'maximize', 'close']; }
  if (x < left || x >= right || right - left < 30) return null;
  return order[Math.min(2, Math.floor((x - left) / ((right - left) / 3)))];
}
// The OS draws over the buttons, so hover is shown as a bar + label just under the button.
let wcoHover = null, windowMaximized = false;
function showWindowControlHover(which) {
  if (which === wcoHover) return;
  wcoHover = which;
  const el = $('#wco-hover');
  if (!el) return;
  if (!which) { el.hidden = true; return; }
  const wco = navigator.windowControlsOverlay, r = wco.getTitlebarAreaRect();
  const macLeft = r.x > 1;
  const left = macLeft ? 0 : r.x + r.width, w = ((macLeft ? r.x : innerWidth - left)) / 3;
  const i = (macLeft ? ['close', 'minimize', 'maximize'] : ['minimize', 'maximize', 'close']).indexOf(which);
  el.style.left = Math.round(left + i * w) + 'px';
  el.style.width = Math.round(w) + 'px';
  el.style.top = r.height + 'px';
  el.className = which;
  el.querySelector('span').textContent = which === 'minimize' ? 'Minimize' : which === 'close' ? 'Close' : windowMaximized ? 'Restore down' : 'Maximize';
  el.hidden = false;
}
window.host.onWindowState(s => { windowMaximized = !!s.maximized; });

/* ================================================================ keyboard shortcuts
 * The main process catches Chrome's shortcuts wherever keyboard focus is (the
 * browser UI or inside a web page) and sends their name here. */
const SHORTCUT_ACTIONS = {
  newtab: () => actions.newtab(),
  closetab: () => actions.closetab(),
  reopentab: () => reopenClosedTab(),
  nexttab: () => { closeOverlay(); switchTab(state.active + 1); },
  prevtab: () => { closeOverlay(); switchTab(state.active - 1); },
  lasttab: () => { closeOverlay(); switchTab(state.tabs.length - 1); },
  address: () => { closeOverlay(); actions.address(); },
  search: () => { closeOverlay(); actions.address(); },
  back: () => { closeOverlay(); actions.back(); },
  forward: () => { closeOverlay(); actions.forward(); },
  start: () => actions.start(),
  find: () => openFind(),
  findnext: () => (findOpen() ? findStep(true) : openFind()),
  fav: () => actions.fav(),
  zoomin: () => { if (isWeb()) stepZoom(1); },
  zoomout: () => { if (isWeb()) stepZoom(-1); },
  zoomreset: () => { if (isWeb()) setZoom(1); },
  history: () => actions.history(),
  downloads: () => actions.downloads(),
  bookmarks: () => actions.bookmarks(),
  togglebmbar: () => actions.togglebmbar(),
  cleardata: () => actions.cleardata(),
  taskmgr: () => actions.taskmgr(),
  devtools: () => actions.devtools(),
  reload: () => actions.reload(),
  hardreload: () => { closeOverlay(); const t = activeTab(); if (t.view && isWeb(t)) t.view.reloadIgnoringCache(); },
  settings: () => actions.settings(),
  quit: () => actions.quit(),
};
for (let n = 1; n <= 8; n++) SHORTCUT_ACTIONS['tab' + n] = () => { if (n <= state.tabs.length) { closeOverlay(); switchTab(n - 1); } };
// For tests and the menu: run a shortcut by name.
function runShortcut(act) {
  const fn = SHORTCUT_ACTIONS[act];
  if (!fn) return false;
  lastInput = 'keyboard';
  fn();
  return true;
}
window.host.onShortcut(runShortcut);

// Keys typed in a text box of the browser UI (find bar, downloads search).
function textBoxKey(e) {
  const id = e.target.id;
  if (id === 'find-input') {
    if (e.key === 'Enter') { e.preventDefault(); return findStep(!e.shiftKey); }
    if (e.key === 'Escape') { e.preventDefault(); return closeFind(); }
    return;
  }
  if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.target.blur(); $('#focus-sink').focus(); }
}

/* ================================================================ reopen closed tab */
function reopenClosedTab() {
  const c = closedTabs.pop();
  if (!c) return toast('No recently closed tabs');
  closeOverlay();
  const tab = newTab(c.target, false);
  state.tabs.splice(state.tabs.indexOf(tab), 1);
  const at = Math.min(c.index, state.tabs.length);
  state.tabs.splice(at, 0, tab);
  switchTab(at);
  persistTabs();
}

/* ================================================================ find on page */
let findTab = null;
const findHooked = new WeakSet();
function findOpen() { return !$('#findbar').hidden; }
function openFind() {
  const t = activeTab();
  if (!isWeb(t) || !t.view) return toast('Open a web page to find text in it');
  closeOverlay();
  findTab = t;
  if (!findHooked.has(t.view)) {
    findHooked.add(t.view);
    t.view.addEventListener('found-in-page', e => {
      if (findTab !== t) return;
      const r = e.result;
      if (typeof r.matches === 'number') $('#find-count').textContent = r.matches ? `${r.activeMatchOrdinal}/${r.matches}` : '0/0';
      $('#findbar').classList.toggle('none', r.matches === 0 && !!$('#find-input').value);
    });
  }
  $('#findbar').hidden = false;
  const inp = $('#find-input');
  if (lastInput === 'pad') {
    return openPrompt('Find on page', inp.value, text => { inp.value = text; $('#findbar').hidden = false; findTab = activeTab(); findSearch(); });
  }
  inp.focus(); inp.select();
  if (inp.value) findSearch();
}
function findSearch() {
  const t = findTab, text = $('#find-input').value;
  if (!t || !t.view || !t.ready) return;
  if (!text) { t.view.stopFindInPage('clearSelection'); $('#find-count').textContent = ''; $('#findbar').classList.remove('none'); return; }
  t.view.findInPage(text, { forward: true, findNext: true });
}
function findStep(forward) {
  const t = findTab, text = $('#find-input').value;
  if (!t || !t.view || !text) return;
  t.view.findInPage(text, { forward, findNext: false });
}
function closeFind() {
  if (!findOpen()) return;
  $('#findbar').hidden = true;
  $('#findbar').classList.remove('none');
  if (findTab && findTab.view && findTab.ready) findTab.view.stopFindInPage('keepSelection');
  const back = findTab;
  findTab = null;
  if (back && back === activeTab() && back.view && lastInput !== 'pad') back.view.focus(); else $('#focus-sink').focus();
}
$('#find-input').addEventListener('input', findSearch);

/* ================================================================ task manager (Shift+Esc) */
let taskTimer = null;
function fmtMem(kb) { return kb >= 1024 * 1024 ? `${(kb / 1024 / 1024).toFixed(1)} GB` : kb >= 1024 ? `${Math.round(kb / 1024)} MB` : `${kb} KB`; }
async function renderTaskManager() {
  const list = $('#taskmgr-list');
  const tabs = state.tabs.filter(t => t.view && t.wcId);
  const m = await window.host.taskMetrics(tabs.map(t => t.wcId)).catch(() => null);
  if (!m || state.overlay !== 'taskmgr') return;
  const keep = focused && focused.closest('#taskmgr-list') ? focused.dataset.task : null;
  list.innerHTML = '';
  const row = (name, mem, cpu, pid, tab) => {
    const r = document.createElement('div');
    r.className = 'tm-row';
    r.innerHTML = '<span class="n"></span><span class="m"></span><span class="c"></span><span class="p"></span>';
    r.querySelector('.n').textContent = name;
    r.querySelector('.m').textContent = mem == null ? '–' : fmtMem(mem);
    r.querySelector('.c').textContent = cpu == null ? '–' : cpu.toFixed(1);
    r.querySelector('.p').textContent = pid || '';
    if (tab) {
      const b = document.createElement('button');
      b.dataset.nav = ''; b.dataset.task = tab.id; b.textContent = 'End process';
      b._run = () => { const i = state.tabs.indexOf(tab); if (i >= 0) closeTab(i); if (state.overlay !== 'taskmgr') openOverlay('taskmgr'); renderTaskManager(); };
      b._x = b._run;
      r.appendChild(b);
    } else r.appendChild(document.createElement('span'));
    list.appendChild(r);
  };
  row('Browser', m.browser.mem, m.browser.cpu);
  if (m.gpu.mem) row('GPU process', m.gpu.mem, m.gpu.cpu);
  for (const t of state.tabs) {
    const x = t.wcId && m.tabs[t.wcId];
    const name = 'Tab: ' + (isWeb(t) ? (t.title || hostOf(t.url)) : PAGE_TITLES[t.page]);
    row(name, x ? x.mem : null, x ? x.cpu : null, x ? x.pid : '', x ? t : null);
  }
  $('#taskmgr-total').textContent = `Total: ${fmtMem(m.total.mem)} memory · ${m.total.cpu.toFixed(1)}% CPU`;
  const again = keep && $(`#taskmgr-list [data-task="${keep}"]`);
  if (again) setFocus(again);
  else if (!cursorMode() && lastInput !== 'mouse' && (!focused || !document.body.contains(focused))) focusDefault();
}

/* ================================================================ bookmarks manager (Ctrl+Shift+O) */
function renderBookmarksPage() {
  const list = $('#bookmarks-list');
  if (!list) return;
  list.innerHTML = '';
  const row = (b, remove) => {
    const el = document.createElement('button');
    el.className = 'row'; el.dataset.nav = '';
    el.appendChild(siteIcon(b.url));
    const main = document.createElement('span'); main.className = 'main';
    main.innerHTML = '<span class="t"></span><span class="u"></span>';
    main.querySelector('.t').textContent = b.title || hostOf(b.url);
    main.querySelector('.u').textContent = b.url;
    el.appendChild(main);
    el._run = () => navigate(activeTab(), b.url);
    el._x = () => { remove(); saveBookmarks(); renderBookmarksPage(); setFocus(null); focusDefault(); toast(`Removed "${b.title}"`); };
    list.appendChild(el);
  };
  const head = text => { const h = document.createElement('h3'); h.textContent = text; list.appendChild(h); };
  const loose = bookmarks.filter(b => !b.folder);
  head('Bookmarks bar');
  if (!loose.length) { const p = document.createElement('p'); p.className = 'empty'; p.textContent = 'No bookmarks outside folders. Press Ctrl+D on a page to add one.'; list.appendChild(p); }
  loose.forEach(b => row(b, () => { bookmarks = bookmarks.filter(x => x !== b); }));
  bookmarks.filter(b => b.folder).forEach(f => {
    head(`📁 ${f.title} (${f.children.length})`);
    f.children.forEach(c => row(c, () => { f.children = f.children.filter(x => x !== c); }));
  });
}

/* ================================================================ clear browsing data (Ctrl+Shift+Delete) */
function openClearData() {
  const list = $('#cleardata-list');
  list.innerHTML = '';
  const add = (label, sub, run, cls) => {
    const b = document.createElement('button');
    b.dataset.nav = ''; if (cls) b.className = cls;
    b.innerHTML = '<span class="t"></span><small></small>';
    b.querySelector('.t').textContent = label;
    b.querySelector('small').textContent = sub;
    b._run = run;
    list.appendChild(b);
  };
  const done = msg => { closeOverlay(); toast(msg); };
  add('Browsing history', `${historyItems.length} pages`, () => { clearHistory(); done('Browsing history cleared'); });
  add('Download history', `${downloads.length} files (the files stay on disk)`, () => { clearDownloadHistory(); done('Download history cleared'); });
  add('Cookies and other site data', 'Signs you out of most sites', () => window.host.clearData('cookies').then(() => done('Cookies and site data cleared')));
  add('Cached images and files', 'Sites may load more slowly next time', () => window.host.clearData('cache').then(() => done('Cache cleared')));
  add('Everything', 'All of the above', async () => {
    clearHistory(); clearDownloadHistory();
    await window.host.clearData('all'); done('All browsing data cleared');
  }, 'danger');
  add('Cancel', '', () => closeOverlay());
  openOverlay('cleardata');
}

/* ================================================================ actions + menu entries */
Object.assign(actions, {
  newwindow() { closeOverlay(); window.host.newWindow(false); },
  newprivate() { closeOverlay(); window.host.newWindow(true); },
  find() { openFind(); },
  findnext() { findStep(true); },
  findprev() { findStep(false); },
  findclose() { closeFind(); },
  bookmarks() { openInternal('bookmarks'); },
  togglebmbar() {
    closeOverlay();
    const show = settings.bookmarksBar === 'never';
    setSetting('bookmarksBar', show ? 'always' : 'never');
    render();
    toast(show ? 'Bookmarks bar shown' : 'Bookmarks bar hidden');
  },
  cleardata() { closeOverlay(); openClearData(); },
  taskmgr() {
    if (state.overlay === 'taskmgr') return closeOverlay();
    closeOverlay();
    openOverlay('taskmgr');
    renderTaskManager();
    clearInterval(taskTimer);
    taskTimer = setInterval(() => { if (state.overlay !== 'taskmgr') { clearInterval(taskTimer); taskTimer = null; return; } renderTaskManager(); }, 1500);
  },
  taskclose() { closeOverlay(); },
  devtools() {
    closeOverlay();
    const t = activeTab();
    if (!isWeb(t) || !t.view || !t.ready) return toast('Developer tools open for web pages');
    if (t.view.isDevToolsOpened()) t.view.closeDevTools(); else t.view.openDevTools();
  },
  bmnewfolder() {
    openPrompt('New folder name', '', name => {
      if (!name) return;
      bookmarks.push({ title: name, folder: true, children: [] });
      saveBookmarks(); renderBookmarksPage(); toast(`Folder "${name}" added`);
    });
  },
});

/* ================================================================ hooks into the rest of the shell */
const renderInternalPageBase = renderInternalPage;
renderInternalPage = function (page) {
  renderInternalPageBase(page);
  if (page === 'bookmarks') renderBookmarksPage();
};
const saveBookmarksBase = saveBookmarks;
saveBookmarks = function () {
  saveBookmarksBase();
  if (activeTab() && activeTab().page === 'bookmarks') renderBookmarksPage();
};
const afterRenderBase = afterRender;
afterRender = function () {
  afterRenderBase();
  // The find bar belongs to one tab: switching tabs or leaving the page closes it.
  if (findOpen() && (findTab !== activeTab() || !isWeb())) closeFind();
  if (typeof renderDlButton === 'function') renderDlButton();
};

// Other windows (Ctrl+N) share bookmarks, history and downloads: pick up their changes.
window.addEventListener('storage', e => {
  if (e.key === 'bookmarks') { bookmarks = load('bookmarks', []); renderBookmarkBar(); if (activeTab().page === 'bookmarks') renderBookmarksPage(); }
  if (e.key === 'history' && !PRIVATE) { historyItems = load('history', []); if (activeTab().page === 'history') renderHistoryPage(); }
});

if (PRIVATE) {
  document.body.classList.add('private');
  document.title = 'Console Browser (Private)';
  $('#private-badge').hidden = false;
}
