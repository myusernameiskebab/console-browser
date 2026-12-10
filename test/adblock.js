// Dev-only test: boots the real app with a throwaway profile, waits for the ad
// blocker's filter lists, then loads real ad-heavy sites with the blocker on,
// with the site allowed, and with the blocker off, and compares what loaded.
// Needs the internet.   npx electron test/adblock.js
const { app, BrowserWindow, webContents } = require('electron');
const fs = require('fs'), path = require('path'), os = require('os');
const OUT = process.env.OUT || path.join(os.tmpdir(), 'cb-adblock');
fs.mkdirSync(OUT, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'cb-profile-')));
const SITES = (process.env.SITES || 'https://www.cnn.com/,https://www.speedtest.net/').split(',');
const AD_HOST = /doubleclick|googlesyndication|googleadservices|adnxs|amazon-adsystem|criteo|taboola|outbrain|pubmatic|rubiconproject|adsrvr|moatads|scorecardresearch|googletagservices|openx|casalemedia|teads|chartbeat|google-analytics|googletagmanager|adservice|prebid|sharethrough|33across|indexww|media\.net|yieldmo|smartadserver|adform/;

let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return;
  started = true;
  win.webContents.once('did-finish-load', async () => {
    const wc = win.webContents;
    const js = c => wc.executeJavaScript(`try{${c}}catch(e){'ERR '+e.stack}`);
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const results = [];
    async function visit(url, label) {
      const before = await js(`window.host.adblockStatus(0)`);
      await js(`closeOverlay(); navigate(activeTab(), ${JSON.stringify(url)}); 0`);
      await wait(1500);
      const page = webContents.fromId(await js('activeTab().wcId'));
      await wait(12000);
      const after = await js(`window.host.adblockStatus(activeTab().wcId)`);
      const loadedAds = await page.executeJavaScript(`performance.getEntriesByType("resource").filter(e => ${AD_HOST}.test(e.name)).map(e => e.name.slice(0, 80))`).catch(() => -1);
      const hidden = await page.executeJavaScript(`[...document.querySelectorAll('*')].filter(e => getComputedStyle(e).display === 'none' && /ad|sponsor|promo/i.test(e.className + ' ' + e.id)).length`).catch(() => -1);
      fs.writeFileSync(path.join(OUT, label.replace(/\W+/g, '_') + '.png'), (await wc.capturePage()).toPNG());
      const r = { label, url, blockedOnPage: after.blockedOnPage, blockedTotalDelta: after.blockedTotal - before.blockedTotal, adRequestsThatLoaded: loadedAds, hiddenAdElements: hidden };
      results.push(r); console.log(JSON.stringify(r));
      return r;
    }
    try {
      await wait(800);
      // Wait for the filter lists (first run downloads them).
      for (let i = 0; i < 90; i++) { const s = await js('window.host.adblockStatus(0)'); if (s.ready) { console.log('lists ready', s.filters, 'filters'); break; } await wait(1000); }
      for (const url of SITES) {
        const host = new URL(url).hostname.replace(/^www\./, '');
        await js(`setSetting('adblock', true); settings.adblockAllow = []; saveSettings(); 0`); await wait(300);
        await visit(url, 'on ' + host);
        await js(`setAdblockAllowed(${JSON.stringify(host)}, true); 0`); await wait(300);
        await visit(url, 'allowed ' + host);
        await js(`settings.adblockAllow = []; saveSettings(); setSetting('adblock', false); 0`); await wait(300);
        await visit(url, 'off ' + host);
      }
      // The settings page renders the Ad blocker category.
      await js(`setSetting('adblock', true); actions.settings(); selectSettingsCat('Ad blocker'); 0`); await wait(1500);
      results.push({ label: 'settings rows', rows: await js(`[...document.querySelectorAll('#settings-list .row')].map(r => r.innerText.replace(/\\n/g, ' | '))`) });
      fs.writeFileSync(path.join(OUT, 'settings.png'), (await wc.capturePage()).toPNG());
      await js(`actions.menu(); 0`); await wait(800);
      results.push({ label: 'menu row', text: await js(`document.getElementById('menu-adblock').textContent`) });
    } catch (e) { results.push({ label: 'error', detail: String(e.stack || e) }); console.log(e); }
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(results, null, 2));
    console.log(JSON.stringify(results.slice(-2), null, 1), '\nReport:', OUT);
    app.exit(0);
  });
});
process.argv.push('--windowed');
require('../src/main.js');
