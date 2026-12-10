/* Glass Frame — bookmarks bar, last-tab popup, controller guide popup, themes.
 * Loaded after settings.js, app.js and pages.js. */
'use strict';

/* ================================================================ text prompts
 * openPrompt(label, initial, cb): on-screen keyboard (controller) or a text box. */
const oskCallbacks = {};
let promptSeq = 0;
function openPrompt(label, initial, cb) {
  const target = 'fn:' + (++promptSeq);
  oskCallbacks[target] = cb;
  openOsk(target, initial || '', label);
}

/* ================================================================ bookmarks
 * Items: { title, url } or { title, folder: true, children: [{ title, url }] }. */
const DEFAULT_BOOKMARKS = [
  { title: 'Mail', folder: true, children: [{ title: 'Gmail', url: 'https://mail.google.com/' }, { title: 'Outlook', url: 'https://outlook.live.com/' }] },
  { title: 'Cloud Storage', folder: true, children: [{ title: 'Google Drive', url: 'https://drive.google.com/' }, { title: 'OneDrive', url: 'https://onedrive.live.com/' }] },
  { title: 'Entertainment', folder: true, children: [{ title: 'YouTube', url: 'https://www.youtube.com/' }, { title: 'Twitch', url: 'https://www.twitch.tv/' }] },
  { title: 'Social Media', folder: true, children: [{ title: 'Reddit', url: 'https://www.reddit.com/' }] },
];
let bookmarks = load('bookmarks', DEFAULT_BOOKMARKS);
function saveBookmarks() { save('bookmarks', bookmarks); renderBookmarkBar(); }

const FOLDER_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';

function siteIcon(url) {
  const span = document.createElement('span');
  span.className = 'bm-ico';
  let host = '';
  try { host = new URL(url).hostname; } catch {}
  span.textContent = (host.replace(/^www\./, '')[0] || '•').toUpperCase();
  if (/^https?:/.test(url) && host) {
    const img = document.createElement('img');
    img.src = `${new URL(url).origin}/favicon.ico`;
    img.onload = () => { span.textContent = ''; span.classList.add('has-img'); span.appendChild(img); };
  }
  return span;
}

function isBookmarked(url) {
  return bookmarks.some(b => b.url === url || (b.folder && b.children.some(c => c.url === url)));
}
function removeBookmarkUrl(url) {
  bookmarks = bookmarks.filter(b => b.url !== url);
  bookmarks.forEach(b => { if (b.folder) b.children = b.children.filter(c => c.url !== url); });
  saveBookmarks();
}
function openBookmark(url) {
  closeOverlay();
  navigate(activeTab(), url);
}

function renderBookmarkBar() {
  const bar = $('#bmbar');
  if (!bar) return;
  bar.innerHTML = '';
  bookmarks.forEach((b, i) => {
    const el = document.createElement('button');
    el.className = 'bm' + (b.folder ? ' folder' : '');
    el.dataset.nav = '';
    el.dataset.bm = i;
    if (b.folder) el.innerHTML = FOLDER_SVG; else el.appendChild(siteIcon(b.url));
    const t = document.createElement('span'); t.textContent = b.title; el.appendChild(t);
    el._run = b.folder ? () => openBookmarkFolder(i, el) : () => openBookmark(b.url);
    el._x = () => {
      const what = b.folder ? `folder "${b.title}" and its ${b.children.length} bookmarks` : `"${b.title}"`;
      bookmarks.splice(i, 1); saveBookmarks(); setFocus(null); toast(`Removed ${what}`);
    };
    bar.appendChild(el);
  });
  if (!bookmarks.length) {
    const hint = document.createElement('span'); hint.className = 'bm-hint';
    hint.textContent = 'Press ☆ in the toolbar to add bookmarks here';
    bar.appendChild(hint);
  }
}

function openBookmarkFolder(i, anchor) {
  const f = bookmarks[i];
  const panel = $('#bmfolder-panel');
  panel.innerHTML = '';
  const add = (label, run, x, icon) => {
    const b = document.createElement('button');
    b.dataset.nav = '';
    if (icon) b.appendChild(icon);
    const t = document.createElement('span'); t.textContent = label; b.appendChild(t);
    b._run = run; if (x) b._x = x;
    panel.appendChild(b);
  };
  f.children.forEach((c, j) => add(c.title, () => openBookmark(c.url), () => { f.children.splice(j, 1); saveBookmarks(); openBookmarkFolder(i, anchor); toast(`Removed "${c.title}"`); }, siteIcon(c.url)));
  if (f.children.length) add('Open all in tabs', () => { closeOverlay(); f.children.forEach(c => newTab(c.url, false)); toast(`Opened ${f.children.length} tabs`); });
  else add('This folder is empty', () => closeOverlay());
  add('Rename folder', () => openPrompt('Folder name', f.title, name => { if (name) { f.title = name; saveBookmarks(); } }));
  const r = (anchor || $('#bmbar')).getBoundingClientRect();
  openOverlay('bmfolder');
  panel.style.left = Math.min(r.left, innerWidth - panel.offsetWidth - 16) + 'px';
  panel.style.top = r.bottom + 4 + 'px';
}

// Star button: choose where to put the current page.
function openBookmarkAdd() {
  const t = activeTab();
  if (!isWeb(t)) return toast('Open a web page first');
  const page = { title: (t.title || hostOf(t.url)).slice(0, 60), url: t.url };
  const list = $('#bmadd-list');
  list.innerHTML = '';
  const already = isBookmarked(t.url);
  $('#bmadd-title').textContent = already ? 'Bookmarked' : 'Add bookmark';
  $('#bmadd-page').textContent = page.title;
  const add = (label, run, cls) => {
    const b = document.createElement('button');
    b.dataset.nav = ''; b.textContent = label; b._run = run; if (cls) b.className = cls;
    list.appendChild(b);
  };
  const done = where => { saveBookmarks(); closeOverlay(); toast(`Bookmarked in ${where}`); };
  if (already) add('Remove bookmark', () => { removeBookmarkUrl(t.url); closeOverlay(); toast('Bookmark removed'); }, 'danger');
  add('Bookmarks bar', () => { bookmarks.push(page); done('Bookmarks bar'); });
  bookmarks.forEach(b => { if (b.folder) add(`📁 ${b.title}`, () => { b.children.push(page); done(b.title); }); });
  add('New folder…', () => openPrompt('New folder name', '', name => {
    if (!name) return;
    bookmarks.push({ title: name, folder: true, children: [page] });
    saveBookmarks(); toast(`Bookmarked in ${name}`);
  }));
  add('Start page tile', () => actions.favstart());
  openOverlay('bmadd');
}

/* ================================================================ closing the last tab */
let lastRemember = false;
// Returns true when closing the last tab was handled here (asked, or the app closes).
function lastTabGuard() {
  if (settings.lastTabClose === 'keep') { toast('This is the last tab'); return true; }
  if (settings.lastTabClose === 'close') { window.host.closeWindow(); return true; }
  lastRemember = false;
  $('#lastclose-remember').classList.remove('on');
  openOverlay('lastclose');
  setFocus($('#lastclose-overlay .danger'));
  return true;
}
Object.assign(actions, {
  lastremember() { lastRemember = !lastRemember; $('#lastclose-remember').classList.toggle('on', lastRemember); },
  lastclose() { if (lastRemember) setSetting('lastTabClose', 'close'); window.host.closeWindow(); },
  lastcancel() { if (lastRemember) { setSetting('lastTabClose', 'keep'); toast('Remembered. Change it in Settings > Tabs and browsing'); } closeOverlay(); },
  guideclose() { closeOverlay(); },
});

/* ================================================================ controller guide popup */
function openGuide() {
  const wrap = $('#guide-pad');
  wrap.innerHTML = '';
  const pad = $('#pad').cloneNode(true);
  pad.removeAttribute('id');
  pad.classList.add('pad-svg');
  wrap.appendChild(pad);
  if (state.overlay && state.overlay !== 'guide') closeOverlay();
  openOverlay('guide');
}

/* ================================================================ themes
 * Each theme colours the top bar (tab strip, toolbar, address field, bookmarks bar).
 * page / page2 are accents (Welcome page, controller guide, cursor press). */
const THEME_VARS = {
  dark:     { strip: '#1f1f1f', tab: '#1f1f1f', tabActive: '#3b3b3b', toolbar: '#3b3b3b', field: '#2b2b2b', fieldBorder: '#5a5a5a', page: '#0b4c8f', page2: '#1063b5', pageBg: '#1b1d21', row: '#26292e', nav: '#202226', panel: '#2b2b2b', heading: '#8fb8e8' },
  edge:     { strip: '#0e2440', tab: '#0e2440', tabActive: '#1b3d66', toolbar: '#1b3d66', field: '#12304f', fieldBorder: '#3d6fa8' },
  black:    { strip: '#000000', tab: '#000000', tabActive: '#161616', toolbar: '#000000', field: '#0d0d0d', fieldBorder: '#3a3a3a', page: '#000000', page2: '#2a2a2a', pageBg: '#000000', row: '#111111', nav: '#050505', panel: '#141414', heading: '#d0d0d0' },
  midnight: { strip: '#1c1b22', tab: '#1c1b22', tabActive: '#42414d', toolbar: '#2b2a33', field: '#1c1b22', fieldBorder: '#3d6fd8', page: '#23222b', page2: '#3d6fd8', pageBg: '#1c1b22', row: '#2b2a33', nav: '#23222b', panel: '#2b2a33', heading: '#a8c7fa' },
  purple:   { strip: '#2a1640', tab: '#2a1640', tabActive: '#44266b', toolbar: '#44266b', field: '#331b4f', fieldBorder: '#7a52b3', page: '#4b2477', page2: '#6b3aa8' },
  green:    { strip: '#10301d', tab: '#10301d', tabActive: '#1d5233', toolbar: '#1d5233', field: '#143d25', fieldBorder: '#3f8f5f', page: '#1d5e37', page2: '#2a8050' },
  red:      { strip: '#3a0f16', tab: '#3a0f16', tabActive: '#66202b', toolbar: '#66202b', field: '#4a141c', fieldBorder: '#b04a5a', page: '#7d1d2a', page2: '#a52a3c' },
  graphite: { strip: '#23262b', tab: '#23262b', tabActive: '#3a3f47', toolbar: '#3a3f47', field: '#2c3036', fieldBorder: '#5d646e', page: '#2a2e35', page2: '#3d434c' },
};
const CSS_VAR = { strip: '--strip', tab: '--tab', tabActive: '--tab-active', toolbar: '--toolbar', field: '--field', fieldBorder: '--field-border',
  page: '--blue', page2: '--blue-2', pageBg: '--page-bg', row: '--row', nav: '--nav-bg', panel: '--panel', heading: '--heading' };
// Windows 11 Mica / Acrylic: on when the main process could turn it on (html.glass makes the bars see-through).
let glassOn = false;
function applyTheme() {
  let name = settings.theme;
  if (name === 'blue') name = 'edge';
  if (!THEME_VARS[name]) name = 'dark';
  const vars = Object.assign({}, THEME_VARS.dark, THEME_VARS[name]);
  const root = document.documentElement.style;
  for (const [k, v] of Object.entries(vars)) root.setProperty(CSS_VAR[k], v);
  document.body.dataset.theme = name;
  window.host.setMaterial(settings.transparency).then(ok => {
    glassOn = ok;
    document.documentElement.classList.toggle('glass', ok);
    window.host.titlebarColors(ok ? '#00000000' : vars.strip, '#f2f2f2');
  });
}
// Ctrl + / Ctrl - / Ctrl 0 and Ctrl+wheel zoom the page, never the browser UI.
window.host.onZoomRequest(dir => { if (!isWeb()) return; if (dir === 0) setZoom(1); else stepZoom(dir); });

/* ================================================================ after every render */
function afterRender() {
  const t = activeTab();
  const show = settings.bookmarksBar === 'always' || (settings.bookmarksBar === 'start' && t && t.page === 'start');
  document.body.classList.toggle('bm-visible', !!show);
  const fav = $('#fav-btn');
  if (fav) { const on = t && isWeb(t) && isBookmarked(t.url); fav.textContent = on ? '★' : '☆'; fav.classList.toggle('on', !!on); }
  const eng = SEARCH_ENGINES[settings.search] || SEARCH_ENGINES.ddg;
  $('#engine-ico').textContent = eng[0][0];
}

window.addEventListener('DOMContentLoaded', () => { applyTheme(); renderBookmarkBar(); });
