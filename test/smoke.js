// Dev-only smoke test: boots the real app, drives it through the shell's
// logical-button API, and writes screenshots + a JSON report.
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path');
const OUT = process.env.OUT || '/tmp/cb-smoke';
fs.mkdirSync(OUT, { recursive: true });
app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (e) => console.log('[shell]', e.message));
  win.webContents.once('did-finish-load', async () => {
    const wc = win.webContents, js = c => wc.executeJavaScript(`try{${c}}catch(e){'ERR '+e.stack}`).then(r=>{ if(typeof r==='string'&&r.startsWith('ERR')) throw new Error(c+' -> '+r); return r; });
    wc.on('console-message', (e) => console.log('[shell]', e.message));
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const shot = async n => fs.writeFileSync(path.join(OUT, n + '.png'), (await wc.capturePage()).toPNG());
    const report = {};
    try {
      await wait(800); await shot('1-welcome');
      report.firstTabs = await js(`state.tabs.map(t=>t.page) + ' overlay=' + state.overlay`);
      await js(`closeOverlay(); newTab('start', false)`);
      await js(`press('RB')`); await wait(300); await shot('2-start');
      await js(`press('Y')`); await wait(300);
      await js(`'localhost:8765/page.html'.split('').forEach(c=>oskKey(c))`); await wait(200); await shot('3-osk');
      await js(`oskKey('{enter}')`); await wait(2500);
      report.url = await js(`activeTab().url`);
      await js(`state.cursor={x:200,y:65+stageRect().top}; placeCursor(); press('A'); release('A')`); await wait(800);
      report.overlayAfterClick = await js(`state.overlay`);
      await js(`'hllo'.split('').forEach(c=>oskKey(c)); oskKey('{left}'); oskKey('{left}'); oskKey('{left}'); oskKey('e'); oskKey('{right}'); oskKey('{right}'); oskKey('{right}')`); await wait(300); await shot('4b-osk-page');
      report.pageValue = await js(`activeTab().view.executeJavaScript('q.value')`);
      await js(`oskKey('{enter}')`); await wait(800);
      report.title = await js(`activeTab().view.getTitle()`);
      report.extLoaded = await js(`activeTab().view.executeJavaScript('document.documentElement.dataset.testext || null')`);
      // Hold A and drag across text: should select it.
      const pr = await js(`activeTab().view.executeJavaScript('JSON.stringify(para.getBoundingClientRect())')`); report.para = pr;
      const prr = JSON.parse(pr);
      await js(`state.cursor={x:${prr.x + 3},y:${prr.y + prr.height / 2}+stageRect().top}; placeCursor(); press('A')`); await wait(100);
      await js(`for(let i=0;i<12;i++) moveCursor(20,0)`); await wait(100);
      await js(`release('A')`); await wait(200);
      report.dragSelection = await js(`activeTab().view.executeJavaScript('String(getSelection())')`);
      await js(`for(let i=0;i<10;i++) pageScroll(0,100)`); await wait(800);
      report.scrollY = await js(`activeTab().view.executeJavaScript('scrollY')`);
      await js(`closeOverlay(); press('RT'); press('RT')`); await wait(500);
      report.zoom = await js(`activeTab().zoom`);
      report.layout = await js(`JSON.stringify({stageTop: Math.round(stageRect().top), barsBottom: Math.round(document.getElementById(document.body.classList.contains('bm-visible') ? 'bmbar' : 'toolbar').getBoundingClientRect().bottom), docScroll: [document.documentElement.scrollLeft, document.documentElement.scrollTop, document.body.scrollLeft, document.body.scrollTop]})`);
      await shot('4-page');
      await js(`state.cursor={x:700,y:300+stageRect().top}; placeCursor(); press('X')`); await wait(800);
      report.ctxOverlay = await js(`state.overlay`); await shot('5-ctx');
      await js(`press('B'); press('MENU')`); await wait(300); await shot('6-menu');
      // Settings, history, downloads, permissions
      await js(`press('B'); actions.settings()`); await wait(400); await shot('9-settings');
      report.settingsRows = await js(`document.querySelectorAll('#settings-list .row').length`);
      report.settingsCats = await js(`[...document.querySelectorAll('.scat')].map(e=>e.dataset.scat)`);
      await js(`selectSettingsCat('Search')`); await wait(200); await shot('9a-settings-privacy');
      await js(`activateSettingRow(document.querySelector('[data-setting="search"]'))`);
      report.searchAfterCycle = await js(`settings.search + ' ' + toUrl('hello world')`);
      await js(`selectSettingsCat('Controller'); setSetting('cursorSpeed','advanced'); renderSettingsPage()`); await wait(200);
      report.advancedRows = await js(`[...document.querySelectorAll('#settings-list .setting .t')].map(e=>e.textContent).filter(t=>/Cursor/.test(t))`);
      report.curves = await js(`['standard','dynamic','linear'].map(c => { settings.cursorCurve=c; stickHeldSince=0; return [0.3,1].map(m=>cursorSpeedFor(m, 1000).toFixed(1)).join('/') })`);
      await js(`setFocus(document.querySelector('[data-setting="cursorCurve"]'))`); await wait(200); await shot('9b-settings-advanced');
      await js(`settingsQuery='cursor'; renderSettingsPage()`); await wait(200); await shot('9c-settings-search');
      report.searchRows = await js(`[...document.querySelectorAll('#settings-list .setting .t')].map(e=>e.textContent)`);
      await js(`selectSettingsCat('Profiles'); activateSettingRow(document.querySelector('[data-setting="profileName"]')); 'André'.split('').forEach(c=>oskKey(c)); oskKey('{done}')`); await wait(200);
      report.profile = await js(`settings.profileName + ' | ' + document.querySelector('#start-page h1').textContent`);
      await js(`selectSettingsCat('Start, home, and new tabs'); setSetting('newTabPage','url'); renderSettingsPage(); activateSettingRow(document.querySelector('[data-setting="newTabUrl"]'))`); await wait(200);
      report.textOsk = await js(`state.overlay + ' ' + state.osk.target`);
      await js(`'localhost:8765/page.html'.split('').forEach(c=>oskKey(c)); oskKey('{done}')`); await wait(200);
      report.newTabUrl = await js(`settings.newTabUrl + ' | ' + document.querySelector('[data-setting="newTabUrl"] .v').textContent`);
      await js(`actions.newtab()`); await wait(1200);
      report.newTabOpened = await js(`activeTab().url`);
      await js(`setSetting('newTabPage','start'); closeTab(state.active)`); await wait(200);
      await js(`actions.history()`); await wait(300); await shot('10-history');
      report.historyRows = await js(`document.querySelectorAll('#history-list .row').length`);
      await js(`switchTab(1)`); await wait(200);
      await js(`navigate(activeTab(), 'http://localhost:8765/file.bin')`); await wait(2500);
      await js(`actions.downloads()`); await wait(300); await shot('11-downloads');
      report.downloads = await js(`downloads.map(d => d.filename + ':' + d.state)`);
      await js(`switchTab(1)`); await js(`navigate(activeTab(), 'http://localhost:8765/page.html')`); await wait(1500);
      await js(`activeTab().view.executeJavaScript('navigator.geolocation.getCurrentPosition(()=>{},()=>{}); 1')`); await wait(800);
      report.permOverlay = await js(`state.overlay + ' ' + document.getElementById('perm-text').textContent`); await shot('12-perm');
      await js(`actions.permblock()`);
      report.sitePerms = await js(`JSON.stringify(settings.sitePermissions)`);
      await js(`detectedPad='ps'; applyGlyphs(); actions.welcome()`); await wait(300); await shot('13-welcome-ps');
      await js(`actions.extensions()`); await wait(400); await shot('8-extensions');
      report.extList = await js(`window.host.extList()`);
      await js(`press('B')`); await js(`actions.cursorspeed()`); report.speed = await js(`settings.cursorSpeed + ' ' + document.getElementById('menu-speed').textContent`);
      // Video full screen: fills the app, cursor stays on top, B only exits full screen.
      await js(`switchTab(1)`); await wait(300);
      const urlBefore = await js(`activeTab().url`);
      await js(`activeTab().view.executeJavaScript('document.body.style.background="#000"; document.body.requestFullscreen().then(()=>1)', true)`); await wait(1200);
      report.videoFs = await js(`JSON.stringify({fs: !!document.fullscreenElement, tag: document.fullscreenElement && document.fullscreenElement.tagName, tabFs: activeTab().videoFs, cursorTop: document.getElementById('cursor').matches(':popover-open')})`);
      await js(`controllerUsed(); state.mode='cursor'; state.cursor={x:640,y:450}; moveCursor(0,0); render()`); await wait(200); await shot('15-video-fs');
      await js(`press('B')`); await wait(1000);
      report.afterB = await js(`JSON.stringify({fs: !!document.fullscreenElement, tabFs: activeTab().videoFs, sameUrl: activeTab().url === ${JSON.stringify(urlBefore)}})`);
      // Search shortcuts, search terms, Firefox-style settings categories
      report.shortcuts = await js(`[toUrl('@wikipedia xbox'), toUrl('@ddg cats'), searchTermsOf('https://duckduckgo.com/?q=hello%20there&ia=web'), searchTermsOf('https://en.wikipedia.org/w/index.php?search=xbox')].join(' | ')`);
      await js(`runLocalShortcut('% settings')`); await wait(200);
      report.tabShortcut = await js(`activeTab().page`);
      await js(`switchTab(1)`);
      report.tracker = await js(`activeTab().view.executeJavaScript("fetch('https://www.google-analytics.com/collect').then(()=>'loaded',()=>'blocked')").then(async r => r + ' count=' + await window.host.trackerCount())`);
      await js(`actions.settings()`); await wait(200);
      for (const c of ['Privacy and security', 'Search', 'Tabs and browsing']) {
        await js(`selectSettingsCat(${JSON.stringify(c)})`); await wait(300);
        await shot('16-settings-' + c.split(' ')[0].toLowerCase());
        report['rows_' + c.split(' ')[0]] = await js(`document.querySelectorAll('#settings-list .row').length + ' rows, ' + document.querySelectorAll('#settings-list h3').length + ' groups'`);
      }
      await js(`selectSettingsCat('Privacy and security'); state.mode='cursor'; const r=document.getElementById('settings-content').getBoundingClientRect(); state.cursor={x:r.left+200,y:r.top+200}; internalScroll(300)`); await wait(300);
      report.settingsScroll = await js(`document.getElementById('settings-content').scrollTop`);
      await js(`lastInput='mouse'; actions.address()`); await wait(200);
      report.entry = await js(`state.overlay + ' focus=' + (document.activeElement && document.activeElement.id)`); await shot('18-entry-address');
      await js(`const i=document.getElementById('entry-input'); i.value='localhost:8765/page.html?typed'; i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`); await wait(1200);
      report.entryNav = await js(`state.overlay + ' ' + activeTab().url`);
      await js(`lastInput='pad'`);
      await js(`setSetting('tabLayout','vertical')`); await wait(300); await shot('17-vertical-tabs');
      await js(`setSetting('tabLayout','horizontal')`);
      await js(`actions.quit()`); await wait(200);
      report.quitConfirm = await js(`state.overlay + ' | ' + document.getElementById('confirm-text').textContent`);
      await js(`press('B')`);
      // Cursor over the toolbar: A clicks the address bar.
      await js(`const r=document.getElementById('address').getBoundingClientRect(); state.cursor={x:r.left+200,y:r.top+r.height/2+400}; moveCursor(0,-400)`); await wait(200); await shot('7-bar');
      report.hoverAddress = await js(`hovered && hovered.id`);
      await js(`press('A')`); await wait(200);
      report.addressOsk = await js(`state.overlay + ' ' + state.osk.target`);
      await js(`press('B')`);
      // Cursor on the Settings page: A on a sidebar category opens it.
      await js(`actions.settings()`); await wait(300);
      await js(`const r=document.querySelector('[data-scat="Languages"]').getBoundingClientRect(); state.cursor={x:r.left+60,y:r.top+20}; moveCursor(0,0); press('A')`); await wait(300);
      report.cursorCat = await js(`settingsCat + ' cursorHidden=' + document.getElementById('cursor').hidden`); await shot('9d-settings-cursor');
      await js(`press('down')`); await wait(100);
      report.dpadMode = await js(`state.mode + ' ' + (focused && (focused.dataset.scat || focused.id))`);
      await js(`state.mode='cursor'; render()`);
      await js(`actions.newtab()`); await wait(300);
      const before = await js(`state.tabs.length`);
      await js(`const r=document.querySelector('.tab:last-child .x').getBoundingClientRect(); state.cursor={x:r.left+r.width/2,y:r.top+r.height/2}; moveCursor(0,0); press('A'); release('A')`); await wait(200);
      report.closeX = before + ' -> ' + await js(`state.tabs.length`);
      await js(`setSetting('cursorSize', 1.3); switchTab(1); state.mode='cursor'; setFocus(null); render(); state.cursor={x:600,y:300}; placeCursor()`); await wait(300); await shot('14-cursor-large');
      // Bookmarks, themes, guide popup, last tab
      await js(`switchTab(1); closeOverlay(); actions.fav()`); await wait(200);
      report.bmAdd = await js(`state.overlay + ' ' + [...document.querySelectorAll('#bmadd-list button')].map(b=>b.textContent).join('|')`); await shot('19-bm-add');
      await js(`[...document.querySelectorAll('#bmadd-list button')].find(b=>b.textContent==='📁 Entertainment')._run()`); await wait(200);
      await js(`[...document.querySelectorAll('#bmbar .bm')].find(b=>b.textContent==='Entertainment')._run()`); await wait(200);
      report.bmFolder = await js(`state.overlay + ' ' + [...document.querySelectorAll('#bmfolder-panel button')].map(b=>b.textContent).join('|')`); await shot('20-bm-folder');
      await js(`closeOverlay(); setSetting('theme','black')`); await wait(300); await shot('21-theme-black');
      await js(`setSetting('theme','midnight'); showPage('start')`); await wait(300); await shot('22-theme-midnight');
      await js(`press('L3')`); await wait(300);
      report.guide = await js(`state.overlay`); await shot('23-guide');
      await js(`press('L3')`); report.guideClosed = await js(`String(state.overlay)`);
      await js(`while (state.tabs.length > 1) closeTab(state.tabs.length - 1)`); await wait(200);
      await js(`closeTab(0)`); await wait(200);
      report.lastTab = await js(`state.overlay + ' tabs=' + state.tabs.length`); await shot('24-last-tab');
      await js(`actions.lastremember(); actions.lastcancel(); closeTab(0)`);
      report.lastTabKeep = await js(`settings.lastTabClose + ' overlay=' + state.overlay + ' tabs=' + state.tabs.length`);
    } catch (e) { report.error = String(e.stack || e); }
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
    app.quit();
  });
});
process.argv.push('--windowed');
require('../src/main.js');
