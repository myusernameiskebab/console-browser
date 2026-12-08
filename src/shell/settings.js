/* Console Browser — settings model. Loaded before app.js.
 * Every setting is a row the controller can change with A (cycles options). */
'use strict';

function load(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; }
}
function save(key, v) { localStorage.setItem(key, JSON.stringify(v)); }

const SEARCH_ENGINES = {
  ddg: ['DuckDuckGo', 'https://duckduckgo.com/?q='],
  google: ['Google', 'https://www.google.com/search?q='],
  bing: ['Bing', 'https://www.bing.com/search?q='],
  brave: ['Brave Search', 'https://search.brave.com/search?q='],
  ecosia: ['Ecosia', 'https://www.ecosia.org/search?q='],
  startpage: ['Startpage', 'https://www.startpage.com/do/search?q='],
};

const PERMISSION_OPTIONS = [['ask', 'Ask'], ['allow', 'Allow'], ['block', 'Block']];

// [section, key, label, options [[value, label]], default, showIf()]
const SETTING_DEFS = [
  ['General', 'startup', 'On startup', [['restore', 'Reopen the tabs from last time'], ['start', 'Open a new tab'], ['page', 'Open a specific website']], 'restore'],
  ['General', 'startupUrl', 'Startup website', 'text', '', () => settings.startup === 'page'],
  ['General', 'newTabPage', 'New tabs open', [['start', 'Start page'], ['url', 'A specific website'], ['blank', 'Blank page']], 'start'],
  ['General', 'newTabUrl', 'New tab website', 'text', '', () => settings.newTabPage === 'url'],
  ['General', 'search', 'Search engine', Object.entries(SEARCH_ENGINES).map(([k, v]) => [k, v[0]]), 'ddg'],
  ['General', 'zoom', 'Default page zoom', [[0.8, '80%'], [0.9, '90%'], [1, '100%'], [1.1, '110%'], [1.25, '125%'], [1.5, '150%'], [1.75, '175%'], [2, '200%']], 1],
  ['General', 'popups', 'Pop-up windows', [['tab', 'Open as new tabs'], ['block', 'Block']], 'tab'],
  ['General', 'showWelcome', 'Show controller guide on next launch', [[false, 'Off'], [true, 'On']], false],

  ['Controller', 'cursorSpeed', 'Cursor speed', [['slow', 'Slow'], ['medium', 'Medium'], ['fast', 'Fast'], ['advanced', 'Advanced']], 'medium'],
  ['Controller', 'cursorSensitivity', 'Cursor sensitivity', [[0.25, '25%'], [0.5, '50%'], [0.75, '75%'], [1, '100%'], [1.25, '125%'], [1.5, '150%'], [1.75, '175%'], [2, '200%'], [2.5, '250%'], [3, '300%']], 1, () => settings.cursorSpeed === 'advanced'],
  ['Controller', 'cursorCurve', 'Cursor response', [['standard', 'Standard'], ['dynamic', 'Dynamic'], ['linear', 'Linear']], 'standard', () => settings.cursorSpeed === 'advanced'],
  ['Controller', 'buttonStyle', 'Button labels', [['auto', 'Automatic'], ['xbox', 'Xbox (A B X Y)'], ['ps', 'PlayStation (✕ ○ □ △)']], 'auto'],
  ['Controller', 'deadzone', 'Stick dead zone', [[0.12, 'Small'], [0.22, 'Medium'], [0.32, 'Large']], 0.22],
  ['Controller', 'invertScroll', 'Invert right-stick scrolling', [[false, 'Off'], [true, 'On']], false],
  ['Controller', 'vibration', 'Vibrate on click', [[true, 'On'], [false, 'Off']], true],

  ['Privacy and security', 'dnt', 'Ask sites not to track me (Do Not Track + GPC)', [[true, 'On'], [false, 'Off']], true],
  ['Privacy and security', 'thirdPartyCookies', 'Third-party cookies', [['allow', 'Allow'], ['block', 'Block']], 'allow'],
  ['Privacy and security', 'clearOnExit', 'Clear history when closing', [[false, 'Off'], [true, 'On']], false],

  ['Site permissions', 'perm_media', 'Camera and microphone', PERMISSION_OPTIONS, 'ask'],
  ['Site permissions', 'perm_geolocation', 'Location', PERMISSION_OPTIONS, 'ask'],
  ['Site permissions', 'perm_notifications', 'Notifications', PERMISSION_OPTIONS, 'block'],
  ['Site permissions', 'perm_clipboard', 'Clipboard read', PERMISSION_OPTIONS, 'ask'],
  ['Site permissions', 'perm_midi', 'MIDI devices', PERMISSION_OPTIONS, 'block'],

  ['Downloads', 'askDownload', 'Ask where to save each file', [[false, 'Off'], [true, 'On']], false],
  ['Downloads', 'openPdf', 'Open PDFs in the browser', [[true, 'On'], [false, 'Off']], true],

  ['System', 'hwAccel', 'Hardware acceleration', [['auto', 'Automatic'], ['on', 'On'], ['off', 'Off']], 'auto'],
];

const settings = (() => {
  const saved = load('settings', {});
  const s = {};
  for (const [, key, , , def] of SETTING_DEFS) s[key] = key in saved ? saved[key] : def;
  // carry over the older stand-alone cursor speed setting
  const oldSpeed = load('cursorSpeed', null);
  if (oldSpeed && !('cursorSpeed' in saved)) s.cursorSpeed = oldSpeed;
  s.sitePermissions = saved.sitePermissions || {};   // { origin: { permission: 'allow'|'block' } }
  return s;
})();

function saveSettings() {
  save('settings', settings);
  if (window.host && window.host.settingsChanged) window.host.settingsChanged(mainSettings());
}

// The part of the settings the main process enforces (permissions, headers, downloads, pop-ups).
function mainSettings() {
  return {
    dnt: settings.dnt, thirdPartyCookies: settings.thirdPartyCookies, popups: settings.popups,
    askDownload: settings.askDownload, openPdf: settings.openPdf, hwAccel: settings.hwAccel,
    perms: { media: settings.perm_media, geolocation: settings.perm_geolocation, notifications: settings.perm_notifications,
      'clipboard-read': settings.perm_clipboard, midi: settings.perm_midi, midiSysex: settings.perm_midi },
    sitePermissions: settings.sitePermissions,
  };
}

function setSetting(key, value) {
  settings[key] = value;
  saveSettings();
  if (typeof onSettingChanged === 'function') onSettingChanged(key, value);
}

function cycleSetting(key) {
  const def = SETTING_DEFS.find(d => d[1] === key);
  const opts = def[3];
  const i = opts.findIndex(o => o[0] === settings[key]);
  setSetting(key, opts[(i + 1) % opts.length][0]);
}

function settingLabel(key) {
  const def = SETTING_DEFS.find(d => d[1] === key);
  if (def && def[3] === 'text') return settings[key] || 'Not set · press A to type it';
  const o = def && def[3].find(o => o[0] === settings[key]);
  return o ? o[1] : String(settings[key]);
}

// What a new tab should show: 'start', or a URL.
function newTabTarget() {
  if (settings.newTabPage === 'blank') return 'about:blank';
  if (settings.newTabPage === 'url' && settings.newTabUrl) return settings.newTabUrl;
  return 'start';
}

function searchUrl(q) {
  return (SEARCH_ENGINES[settings.search] || SEARCH_ENGINES.ddg)[1] + encodeURIComponent(q);
}

/* ---------------------------------------------------------------- button glyphs
 * Xbox and PlayStation names for the same physical buttons (standard mapping). */
const GLYPHS = {
  xbox: { A: 'A', B: 'B', X: 'X', Y: 'Y', LB: 'LB', RB: 'RB', LT: 'LT', RT: 'RT', VIEW: 'View', MENU: '≡', HOME: 'Guide' },
  ps: { A: '✕', B: '○', X: '□', Y: '△', LB: 'L1', RB: 'R1', LT: 'L2', RT: 'R2', VIEW: 'Create', MENU: 'Options', HOME: 'PS' },
};
let detectedPad = 'xbox';
function padStyle() { return settings.buttonStyle === 'auto' ? detectedPad : settings.buttonStyle; }
function glyph(btn) { return (GLYPHS[padStyle()] || GLYPHS.xbox)[btn] || btn; }
function isPlayStationPad(id) { return /054c|dualsense|dualshock|wireless controller|playstation|ps5|ps4/i.test(id || ''); }
