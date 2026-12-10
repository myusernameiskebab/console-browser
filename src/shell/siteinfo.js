/* Glass Frame — site information popup, opened by the button at the left of the
 * address bar (like Chrome's): connection, cross-site cookies (allow / block each
 * other site on this site), permissions for this site, the ad blocker for this
 * site, and the site's cookies and data. Loaded last. */
'use strict';

// [permission, default setting, label, icon]
const SITE_PERMS = [
  ['media', 'perm_media', 'Camera and microphone', '🎥'],
  ['geolocation', 'perm_geolocation', 'Location', '📍'],
  ['notifications', 'perm_notifications', 'Notifications', '🔔'],
  ['clipboard-read', 'perm_clipboard', 'Clipboard', '📋'],
];
const PERM_WORD = { ask: 'Ask', allow: 'Allow', block: 'Block' };
let siteNeedsReload = false;   // something changed that only applies after a reload

function siteOrigin(t = activeTab()) {
  try { return isWeb(t) && /^https?:/.test(t.url || '') ? new URL(t.url).origin : ''; } catch { return ''; }
}
function tabWcId(t = activeTab()) {
  try { return t.view && t.ready ? t.view.getWebContentsId() : 0; } catch { return 0; }
}

// Site value -> 'allow' -> 'block' -> back to the default from Settings.
function cycleSitePerm(origin, perm) {
  const sp = settings.sitePermissions[origin] || {};
  const next = { undefined: 'allow', allow: 'block', block: undefined }[sp[perm]];
  if (next) sp[perm] = next; else delete sp[perm];
  if (Object.keys(sp).length) settings.sitePermissions[origin] = sp; else delete settings.sitePermissions[origin];
  saveSettings();
  siteNeedsReload = true;
}
function toggleCookieParty(site, party) {
  const list = settings.cookieBlocks[site] || [];
  const i = list.indexOf(party);
  if (i >= 0) list.splice(i, 1); else list.push(party);
  if (list.length) settings.cookieBlocks[site] = list; else delete settings.cookieBlocks[site];
  saveSettings();
  siteNeedsReload = true;
}

async function openSiteInfo(refresh) {
  const t = activeTab(), origin = siteOrigin(t);
  if (!origin) return;
  const id = tabWcId(t);
  const [info, ab] = await Promise.all([id ? window.host.siteInfo(id) : null, id ? window.host.adblockStatus(id) : null]);
  if (activeTab() !== t || (refresh && state.overlay !== 'siteinfo')) return;
  const host = new URL(origin).hostname, site = (info && info.site) || host;
  const panel = $('#siteinfo-panel');
  const oldItems = $$('[data-nav]', panel), keepIdx = oldItems.indexOf(focused);
  panel.innerHTML = '';

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const again = () => openSiteInfo(true);
  // A row: icon, label, value on the right. With run it is a button the controller can reach.
  const row = (icon, label, value, run, cls) => {
    const b = el(run ? 'button' : 'div', 'si-row' + (cls ? ' ' + cls : '') + (run ? '' : ' static'));
    b.append(el('span', 'si-ico', icon || ''), el('span', 'si-label', label));
    if (value != null) b.append(el('span', 'si-val', value));
    if (run) { b.dataset.nav = ''; b._run = run; }
    panel.append(b);
    return b;
  };
  const sep = () => panel.append(el('hr', 'si-sep'));
  const title = text => panel.append(el('div', 'si-title', text));

  const head = el('div', 'si-head');
  const close = el('button', 'si-close', '✕');
  close.dataset.nav = ''; close.title = 'Close'; close._run = closeOverlay;
  head.append(el('h3', '', `Permissions for ${host}`), close);
  panel.append(head);
  if (siteNeedsReload) row('⟳', 'Reload this page to apply the changes', null, () => { siteNeedsReload = false; closeOverlay(); if (t.view) t.view.reload(); }, 'si-reload');
  sep();

  const secure = origin.startsWith('https:');
  row(secure ? '🔒' : '⚠', secure ? 'Connection is secure' : 'Connection is not secure', null, null, secure ? '' : 'si-warn');
  sep();

  // Cross-site cookies: the other sites that used cookies on this page.
  title('🍪 Cross-site cookies');
  const parties = info ? info.parties : [];
  panel.append(el('p', 'si-note', info && info.allBlocked
    ? 'Cross-site cookies are blocked on every site (Settings → Cookies and site permissions).'
    : parties.length ? 'These parties can use cross-site cookies and site data while you are on this site.'
      : 'No other sites have used cookies on this page.'));
  for (const p of parties) {
    const b = row('', p.origin, null, info.allBlocked ? null : () => { toggleCookieParty(site, p.site); again(); }, 'si-party');
    b.append(el('span', 'si-pill' + (p.blocked ? ' off' : ''), p.blocked ? 'Blocked ↺' : 'Allowed ✕'));
    if (!info.allBlocked) b.title = p.blocked ? `Allow cookies from ${p.site} on ${site}` : `Block cookies from ${p.site} on ${site}`;
  }
  sep();

  // Permissions for this site (overrides of the defaults in Settings).
  title('Permissions');
  const sp = settings.sitePermissions[origin] || {};
  for (const [perm, key, label, icon] of SITE_PERMS) {
    const v = sp[perm];
    row(icon, label, v ? PERM_WORD[v] : `${PERM_WORD[settings[key]] || 'Ask'} (default)`, () => { cycleSitePerm(origin, perm); again(); });
  }
  if (Object.keys(sp).length) row('↺', 'Reset permissions', null, () => { delete settings.sitePermissions[origin]; saveSettings(); siteNeedsReload = true; again(); });
  sep();

  // Ad blocker for this site.
  const ah = adblockSite(t);
  if (settings.adblock && ah) {
    const allowed = adblockAllowed(ah);
    row('🛑', 'Ad blocker', allowed ? 'Off on this site' : `On${ab && ab.blockedOnPage ? ` · ${ab.blockedOnPage} blocked` : ''}`,
      () => { setAdblockAllowed(ah, !allowed); siteNeedsReload = true; again(); });
  }
  // The site's own cookies and stored data.
  const n = info ? info.cookies : 0;
  row('🗄', 'Cookies and site data', n ? `${n} cookie${n === 1 ? '' : 's'} · Delete` : 'None', n ? async () => {
    await window.host.siteClearData(id);
    toast(`Deleted cookies and site data for ${site}`);
    siteNeedsReload = true; again();
  } : null);
  row('⚙', 'Site settings', '›', () => { closeOverlay(); openInternal('settings'); selectSettingsCat('Cookies and site permissions'); });

  // Open (or keep open) under the button.
  if (state.overlay !== 'siteinfo') openOverlay('siteinfo');
  const r = $('#site-btn').getBoundingClientRect();
  panel.style.left = Math.max(8, Math.min(r.left, innerWidth - panel.offsetWidth - 8)) + 'px';
  panel.style.top = r.bottom + 6 + 'px';
  const items = $$('[data-nav]', panel);
  if (refresh && keepIdx >= 0) setFocus(items[Math.min(keepIdx, items.length - 1)]);
  else if (lastInput === 'mouse') setFocus(null);   // the mouse hover highlights instead
  else setFocus($('.si-row[data-nav]', panel) || items[0]);
}

Object.assign(actions, {
  siteinfo() { if (state.overlay === 'siteinfo') return closeOverlay(); siteNeedsReload = false; openSiteInfo(); },
});
