/* Glass Frame — settings model. Loaded before app.js.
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
  perplexity: ['Perplexity', 'https://www.perplexity.ai/search?q='],
  wikipedia: ['Wikipedia (en)', 'https://en.wikipedia.org/w/index.php?search='],
};
// Address bar shortcuts: "@google cats", "* news" ... Each can be turned off in Settings > Search.
const ADDRESS_SHORTCUTS = [
  ['google', 'Google', ['@google']],
  ['bing', 'Bing', ['@bing']],
  ['ddg', 'DuckDuckGo', ['@duckduckgo', '@ddg']],
  ['perplexity', 'Perplexity', ['@perplexity']],
  ['wikipedia', 'Wikipedia (en)', ['@wikipedia']],
  ['bookmarks', 'Favorites', ['@bookmarks', '@favorites', '*']],
  ['tabs', 'Tabs', ['@tabs', '%']],
  ['history', 'History', ['@history', '^']],
  ['actions', 'Actions', ['@actions', '>']],
];

const PERMISSION_OPTIONS = [['ask', 'Ask'], ['allow', 'Allow'], ['block', 'Block']];

// Settings categories, in sidebar order (laid out like Edge's settings).
const SETTINGS_CATEGORIES = [
  ['Profiles', '👤'],
  ['Privacy and security', '🔒'],
  ['Ad blocker', '🛑'],
  ['Search', '🔍'],
  ['Appearance', '🎨'],
  ['Tabs and browsing', '🗂'],
  ['Start, home, and new tabs', '🏠'],
  ['Share, copy and paste', '📋'],
  ['Cookies and site permissions', '🛡'],
  ['Controller', '🎮'],
  ['Languages', '🌐'],
  ['Downloads', '⬇'],
  ['System', '💻'],
  ['Reset settings', '↺'],
  ['About Glass Frame', 'ⓘ'],
];

// Sub-headings inside a category, in order. A setting's category is written 'Category › Group'.
const SETTINGS_GROUPS = {
  'Privacy and security': ['Tracking protection', 'Browsing data', 'History', 'Additional protections', 'HTTPS-Only Mode', 'Proxy', 'Deceptive content and dangerous software', 'Certificates'],
  'Search': ['', 'Additional search engines', 'Search suggestions'],
  'Tabs and browsing': ['Browser layout', 'Tabs', 'Page navigation', 'Keyboard shortcuts', 'Media'],
  'Ad blocker': ['', 'Filter lists', 'Allowed sites', 'About'],
  'About Glass Frame': ['', 'Updates', 'Credits'],
};
const SETTINGS_GROUP_NOTES = {
  'Tracking protection': 'Sites use trackers to follow you online and show creepy ads. Glass Frame blocks known trackers as you browse.',
  'Browsing data': 'Manage your cookies, history, cache and website data.',
  'History': 'Choose what Glass Frame remembers when you close it.',
  'HTTPS-Only Mode': 'Only use secure (https) connections to websites, except for the sites you allow.',
  'Proxy': 'Configure how Glass Frame connects to the internet. Changing this may cause connection issues.',
  'Additional search engines': 'Type a shortcut in the address bar before your search, for example "@wikipedia consoles" or "% youtube".',
  'Search suggestions': 'Suggestions while typing in the address bar are not built yet.',
  'Filter lists': 'The same public lists uBlock Origin uses. Glass Frame downloads them and keeps them up to date; nothing about you or your browsing is sent anywhere.',
  'Allowed sites': 'Ads are not blocked on these sites. On any site, open the menu (≡) and choose "Allow ads on this site".',
};

const ON_OFF = [[true, 'On'], [false, 'Off']];
const OFF_ON = [[false, 'Off'], [true, 'On']];

// [category, key, label, options [[value, label]] | 'text' (web address) | 'name' (plain text), default, showIf()]
const SETTING_DEFS = [
  ['Profiles', 'profileName', 'Profile name', 'name', ''],

  ['Privacy and security › Tracking protection', 'tracking', 'Enhanced tracking protection', [['standard', 'Standard'], ['strict', 'Strict (blocks more, may break some sites)'], ['off', 'Off']], 'standard'],
  ['Privacy and security › Browsing data', 'clearCookiesOnExit', 'Delete cookies and site data when Glass Frame closes', OFF_ON, false],
  ['Privacy and security › History', 'historyMode', 'Glass Frame will', [['remember', 'Remember history'], ['session', 'Clear history when closing'], ['never', 'Never remember history']], 'remember'],
  ['Privacy and security › Additional protections', 'dnt', 'Tell websites not to sell or share my data (GPC + Do Not Track)', ON_OFF, true],
  ['Privacy and security › Additional protections', 'doh', 'DNS over HTTPS', [['auto', 'Default protection (when available)'], ['secure', 'Max protection (always, Cloudflare)'], ['off', 'Off']], 'auto'],
  ['Privacy and security › HTTPS-Only Mode', 'httpsOnly', 'HTTPS-Only Mode', [[false, "Don't enable"], [true, 'Enable in all tabs']], false],
  ['Privacy and security › Proxy', 'proxyMode', 'Proxy', [['system', 'Use system proxy settings'], ['direct', 'No proxy'], ['manual', 'Manual proxy']], 'system'],
  ['Privacy and security › Proxy', 'proxyServer', 'Proxy server (host:port)', 'name', '', () => settings.proxyMode === 'manual'],
  ['Privacy and security › Deceptive content and dangerous software', 'safeBrowsing', 'Block dangerous and deceptive sites', 'na', null],
  ['Privacy and security › Deceptive content and dangerous software', 'blockRiskyDownloads', 'Block risky file types (.bat .cmd .scr .vbs .ps1 .hta .jar)', ON_OFF, true],

  ['Ad blocker', 'adblock', 'Block ads', ON_OFF, true],
  ['Ad blocker › Filter lists', 'adblockLists', 'Block', [['ads', 'Ads'], ['adstrack', 'Ads and trackers'], ['full', 'Ads, trackers and annoyances (cookie banners, pop-ups)']], 'adstrack', () => settings.adblock],
  ['Ad blocker › Filter lists', 'adblockCosmetic', 'Hide ad boxes and empty ad spaces on pages', ON_OFF, true, () => settings.adblock],
  ['Ad blocker › Filter lists', 'adblockAutoUpdate', 'Update filter lists automatically (every 4 days)', ON_OFF, true, () => settings.adblock],

  ['About Glass Frame › Updates', 'updateAutoCheck', 'Check for updates when Glass Frame starts', ON_OFF, true],

  ['Search', 'search', 'Default search engine', Object.entries(SEARCH_ENGINES).map(([k, v]) => [k, v[0]]), 'ddg'],
  ['Search', 'showSearchTerms', 'Show search terms in the address bar on results pages', ON_OFF, true],
  ...ADDRESS_SHORTCUTS.map(([k, name, keys]) => ['Search › Additional search engines', 'sc_' + k, `${name}   ${keys.join(', ')}`, ON_OFF, true]),
  ['Search › Search suggestions', 'suggestions', 'Show search suggestions', 'na', null],
  ['Search › Search suggestions', 'suggestHistory', 'Suggest from browsing history, favorites and open tabs', 'na', null],

  ['Tabs and browsing › Browser layout', 'tabLayout', 'Browser layout', [['horizontal', 'Horizontal tabs (at the top)'], ['vertical', 'Vertical tabs (on the side)']], 'horizontal'],
  ['Tabs and browsing › Tabs', 'switchToNewTab', 'When opening a link in a new tab, switch to it immediately', ON_OFF, true],
  ['Tabs and browsing › Tabs', 'confirmCloseTabs', 'Ask before closing multiple tabs', ON_OFF, true],
  ['Tabs and browsing › Tabs', 'lastTabClose', 'When closing the last tab', [['ask', 'Ask: closing it closes the app'], ['close', 'Close the app'], ['keep', 'Keep the tab open']], 'ask'],
  ['Tabs and browsing › Tabs', 'tabPreviews', 'Show an image preview when you hover on a tab', 'na', null],
  ['Tabs and browsing › Page navigation', 'selectionActions', 'Show actions menu when selecting text', ON_OFF, true],
  ['Tabs and browsing › Page navigation', 'linkPreviews', 'Link previews', 'na', null],
  ['Tabs and browsing › Media', 'drm', 'Play DRM-controlled content (Netflix, Spotify…)', 'na', null],

  ['Appearance', 'theme', 'Theme (colour of the top bar)', [['dark', 'Dark grey'], ['edge', 'Blue'], ['black', 'All black'], ['midnight', 'Midnight (dark blue-grey)'], ['purple', 'Purple'], ['green', 'Green'], ['red', 'Red'], ['graphite', 'Graphite']], 'dark'],
  ['Appearance', 'transparency', 'Transparency effects (Windows 11)', [['mica', 'Mica'], ['acrylic', 'Acrylic (more see-through)'], ['off', 'Off']], 'mica', () => /^Win/.test(navigator.platform)],
  ['Appearance', 'bookmarksBar', 'Show bookmarks bar', [['always', 'Always'], ['start', 'Only on the Start page'], ['never', 'Never']], 'always'],
  ['Appearance', 'tabClose', 'Show close button on tabs', [['all', 'All tabs'], ['active', 'Active tab only']], 'all'],
  ['Appearance', 'zoom', 'Default page zoom', [[0.8, '80%'], [0.9, '90%'], [1, '100%'], [1.1, '110%'], [1.25, '125%'], [1.5, '150%'], [1.75, '175%'], [2, '200%']], 1],

  ['Start, home, and new tabs', 'startup', 'When Glass Frame starts', [['restore', 'Reopen the tabs from last time'], ['start', 'Open a new tab'], ['page', 'Open a specific website']], 'restore'],
  ['Start, home, and new tabs', 'startupUrl', 'Startup website', 'text', '', () => settings.startup === 'page'],
  ['Start, home, and new tabs', 'newTabPage', 'New tabs open', [['start', 'Start page'], ['url', 'A specific website'], ['blank', 'Blank page']], 'start'],
  ['Start, home, and new tabs', 'newTabUrl', 'New tab website', 'text', '', () => settings.newTabPage === 'url'],
  ['Start, home, and new tabs', 'showWelcome', 'Show controller guide on next launch', OFF_ON, false],

  ['Share, copy and paste', 'copyFormat', 'When copying a page address, copy', [['url', 'Plain address'], ['titled', 'Title and address']], 'url'],

  ['Cookies and site permissions', 'thirdPartyCookies', 'Third-party cookies', [['allow', 'Allow'], ['block', 'Block']], 'allow'],
  ['Cookies and site permissions', 'popups', 'Pop-up windows', [['tab', 'Open as new tabs'], ['block', 'Block']], 'tab'],
  ['Cookies and site permissions', 'perm_media', 'Camera and microphone', PERMISSION_OPTIONS, 'ask'],
  ['Cookies and site permissions', 'perm_geolocation', 'Location', PERMISSION_OPTIONS, 'ask'],
  ['Cookies and site permissions', 'perm_notifications', 'Notifications', PERMISSION_OPTIONS, 'block'],
  ['Cookies and site permissions', 'perm_clipboard', 'Clipboard read', PERMISSION_OPTIONS, 'ask'],
  ['Cookies and site permissions', 'perm_midi', 'MIDI devices', PERMISSION_OPTIONS, 'block'],

  ['Controller', 'cursorStyle', 'Cursor style', [['pointer', 'Pointer'], ['circle', 'Circle']], 'pointer'],
  ['Controller', 'cursorSize', 'Cursor size', [[0.8, 'Small'], [1, 'Medium'], [1.3, 'Large']], 1],
  ['Controller', 'cursorSpeed', 'Cursor speed', [['slow', 'Slow'], ['medium', 'Medium'], ['fast', 'Fast'], ['advanced', 'Advanced']], 'medium'],
  ['Controller', 'cursorSensitivity', 'Cursor sensitivity', [[0.25, '25%'], [0.5, '50%'], [0.75, '75%'], [1, '100%'], [1.25, '125%'], [1.5, '150%'], [1.75, '175%'], [2, '200%'], [2.5, '250%'], [3, '300%']], 1, () => settings.cursorSpeed === 'advanced'],
  ['Controller', 'cursorCurve', 'Cursor response', [['standard', 'Standard'], ['dynamic', 'Dynamic'], ['linear', 'Linear']], 'standard', () => settings.cursorSpeed === 'advanced'],
  ['Controller', 'buttonStyle', 'Button labels', [['auto', 'Automatic'], ['xbox', 'Xbox (A B X Y)'], ['ps', 'PlayStation (✕ ○ □ △)']], 'auto'],
  ['Controller', 'deadzone', 'Stick dead zone', [[0.12, 'Small'], [0.22, 'Medium'], [0.32, 'Large']], 0.22],
  ['Controller', 'invertScroll', 'Invert right-stick scrolling', OFF_ON, false],
  ['Controller', 'vibration', 'Vibrate on click', ON_OFF, true],

  ['Languages', 'language', 'Preferred language for websites', [['en-US', 'English (United States)'], ['en-GB', 'English (United Kingdom)'], ['pt-PT', 'Português (Portugal)'], ['pt-BR', 'Português (Brasil)'], ['es-ES', 'Español'], ['fr-FR', 'Français'], ['de-DE', 'Deutsch'], ['it-IT', 'Italiano'], ['nl-NL', 'Nederlands'], ['pl-PL', 'Polski'], ['ja-JP', '日本語']], 'en-US'],
  ['Languages', 'spellcheck', 'Check spelling while typing', ON_OFF, true],

  ['Downloads', 'askDownload', 'Ask where to save each file', OFF_ON, false],
  ['Downloads', 'openPdf', 'Open PDFs in the browser', ON_OFF, true],

  ['System', 'startFullscreen', 'Start in full screen', ON_OFF, true],
  ['System', 'hwAccel', 'Hardware acceleration', [['auto', 'Automatic'], ['on', 'On'], ['off', 'Off']], 'auto'],
];

const settings = (() => {
  const saved = load('settings', {});
  const s = {};
  for (const [, key, , , def] of SETTING_DEFS) s[key] = key in saved ? saved[key] : def;
  // carry over the older stand-alone cursor speed setting
  const oldSpeed = load('cursorSpeed', null);
  if (oldSpeed && !('cursorSpeed' in saved)) s.cursorSpeed = oldSpeed;
  if (saved.clearOnExit && !('historyMode' in saved)) s.historyMode = 'session';
  if (s.theme === 'blue') s.theme = 'edge';
  s.httpsExceptions = saved.httpsExceptions || [];   // hosts allowed over plain http
  s.sitePermissions = saved.sitePermissions || {};   // { origin: { permission: 'allow'|'block' } }
  s.cookieBlocks = saved.cookieBlocks || {};         // { site: [other sites whose cookies are blocked there] }
  s.adblockAllow = saved.adblockAllow || [];         // sites where ads are not blocked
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
    askDownload: settings.askDownload, openPdf: settings.openPdf, hwAccel: settings.hwAccel, startFullscreen: settings.startFullscreen,
    language: settings.language, spellcheck: settings.spellcheck,
    tracking: settings.tracking, clearCookiesOnExit: settings.clearCookiesOnExit, doh: settings.doh,
    httpsOnly: settings.httpsOnly, httpsExceptions: settings.httpsExceptions,
    proxyMode: settings.proxyMode, proxyServer: settings.proxyServer, blockRiskyDownloads: settings.blockRiskyDownloads,
    perms: { media: settings.perm_media, geolocation: settings.perm_geolocation, notifications: settings.perm_notifications,
      'clipboard-read': settings.perm_clipboard, midi: settings.perm_midi, midiSysex: settings.perm_midi },
    sitePermissions: settings.sitePermissions, cookieBlocks: settings.cookieBlocks,
    adblock: settings.adblock, adblockLists: settings.adblockLists, adblockCosmetic: settings.adblockCosmetic,
    adblockAutoUpdate: settings.adblockAutoUpdate, adblockAllow: settings.adblockAllow,
    updateAutoCheck: settings.updateAutoCheck,
  };
}

function setSetting(key, value) {
  settings[key] = value;
  saveSettings();
  if (typeof onSettingChanged === 'function') onSettingChanged(key, value);
}

function cycleSetting(key) {
  const def = SETTING_DEFS.find(d => d[1] === key);
  if (!Array.isArray(def[3])) return;
  const opts = def[3];
  const i = opts.findIndex(o => o[0] === settings[key]);
  setSetting(key, opts[(i + 1) % opts.length][0]);
}

function settingLabel(key) {
  const def = SETTING_DEFS.find(d => d[1] === key);
  if (def && def[3] === 'na') return 'Not available yet';
  if (def && (def[3] === 'text' || def[3] === 'name')) return settings[key] || 'Not set · press A to type it';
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
