/* Console Browser — background script.
 * Does the things a page script can't: tabs, zoom, fullscreen, search, theme. */
'use strict';

const THEME = {
  colors: {
    frame: '#1f1f1f', frame_inactive: '#1f1f1f',
    tab_background_text: '#bdbdbd', tab_selected: '#3b3b3b', tab_text: '#ffffff', tab_line: '#3b3b3b', tab_loading: '#4aa3ff',
    toolbar: '#3b3b3b', toolbar_text: '#f2f2f2', icons: '#f2f2f2',
    toolbar_field: '#2b2b2b', toolbar_field_text: '#f2f2f2', toolbar_field_border: '#5a5a5a',
    toolbar_field_focus: '#2b2b2b', toolbar_field_text_focus: '#ffffff', toolbar_field_border_focus: '#ffffff',
    toolbar_top_separator: '#3b3b3b', toolbar_bottom_separator: '#000000', toolbar_vertical_separator: '#3b3b3b',
    popup: '#2b2b2b', popup_text: '#f2f2f2', popup_border: '#000000', popup_highlight: '#1063b5', popup_highlight_text: '#ffffff',
    ntp_background: '#0b4c8f', ntp_text: '#ffffff',
    sidebar: '#2b2b2b', sidebar_text: '#f2f2f2',
  },
};
const ZOOMS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const START = browser.runtime.getURL('pages/start.html');
const WELCOME = browser.runtime.getURL('pages/welcome.html');

async function config() {
  try { return await (await fetch(browser.runtime.getURL('config.json'))).json(); } catch { return {}; }
}

async function boot() {
  browser.theme.update(THEME).catch(() => {});
  const cfg = await config();
  const win = await browser.windows.getLastFocused().catch(() => null);
  if (win && cfg.fullscreen) browser.windows.update(win.id, { state: 'fullscreen' });
  // The add-on loads after Firefox opens its first window, so swap a blank first tab for the Start page.
  const tabs = await browser.tabs.query({});
  for (const t of tabs) {
    if (/^(about:blank|about:home|about:newtab|about:welcome)$/.test(t.url || '')) browser.tabs.update(t.id, { url: START });
  }
  const { welcomeSeen } = await browser.storage.local.get('welcomeSeen');
  if (!welcomeSeen) {
    await browser.storage.local.set({ welcomeSeen: true });
    browser.tabs.create({ url: WELCOME, active: true });
  }
}
boot();

function toUrl(input) {
  const s = input.trim();
  if (!s) return null;
  if (/^[a-z]+:\/\//i.test(s) || /^about:/i.test(s)) return s;
  if (/^localhost(:\d+)?(\/|$)/i.test(s)) return 'http://' + s;
  if (!/\s/.test(s) && /^[^/]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(s)) return 'https://' + s;
  return null;
}

async function cycleTab(windowId, dir) {
  const tabs = await browser.tabs.query({ windowId });
  const i = tabs.findIndex(t => t.active);
  const next = tabs[(i + dir + tabs.length) % tabs.length];
  return browser.tabs.update(next.id, { active: true });
}

browser.runtime.onMessage.addListener(async (msg, sender) => {
  const tab = sender.tab;
  const tabId = tab && tab.id;
  const windowId = tab && tab.windowId;
  switch (msg.cmd) {
    case 'tab': return cycleTab(windowId, msg.dir);
    case 'newTab': return browser.tabs.create({ url: msg.url || undefined, active: msg.background ? false : true, windowId });
    case 'closeTab': return browser.tabs.remove(tabId);
    case 'reload': return browser.tabs.reload(tabId);
    case 'back': return browser.tabs.goBack(tabId).catch(() => browser.tabs.update(tabId, { url: START }));
    case 'zoom': {
      const z = await browser.tabs.getZoom(tabId);
      let i = ZOOMS.findIndex(v => v >= z - 0.001);
      if (i < 0) i = ZOOMS.indexOf(1);
      const nz = msg.dir === 0 ? 1 : ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + msg.dir))];
      await browser.tabs.setZoom(tabId, nz);
      return nz;
    }
    case 'fullscreen': {
      const w = await browser.windows.get(windowId);
      return browser.windows.update(windowId, { state: w.state === 'fullscreen' ? 'maximized' : 'fullscreen' });
    }
    case 'go': {
      const url = toUrl(msg.text);
      if (url) return browser.tabs.update(tabId, { url });
      return browser.search.search({ query: msg.text.trim(), tabId });
    }
    case 'searchNewTab': {
      const t = await browser.tabs.create({ active: true, windowId, index: tab.index + 1 });
      return browser.search.search({ query: msg.text, tabId: t.id });
    }
    case 'open': return browser.tabs.update(tabId, { url: msg.url });
    case 'welcome': return browser.tabs.create({ url: WELCOME, windowId });
    case 'quit': return browser.windows.remove(windowId);
  }
});
