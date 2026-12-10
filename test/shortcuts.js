// Dev-only test: boots the real app with a throwaway profile, presses Chrome's
// keyboard shortcuts as real key events (once with focus in the browser UI and
// once with focus inside the web page), checks the window buttons for the
// controller cursor and the download bubble, and writes a JSON report + screenshots.
//   npx electron test/shortcuts.js
const { app, BrowserWindow, webContents } = require('electron');
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http');
const OUT = process.env.OUT || path.join(os.tmpdir(), 'cb-shortcuts');
fs.mkdirSync(OUT, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'cb-profile-')));
app.setPath('downloads', fs.mkdtempSync(path.join(os.tmpdir(), 'cb-dl-')));

const PAGE = n => `<!doctype html><title>Page ${n}</title><body style="font:20px sans-serif;height:3000px"><h1>Page ${n}</h1>
<p>apple banana apple cherry</p><input id="q" placeholder="type here"><a id="dl" href="/report.pdf">report.pdf</a></body>`;
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/report.pdf')) {
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="report.pdf"' });
    return res.end(Buffer.alloc(224, 65));
  }
  const n = (/\/p(\d)/.exec(req.url) || [0, 1])[1];
  res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(PAGE(n));
}).listen(8766);
const URL1 = 'http://localhost:8766/p1', URL2 = 'http://localhost:8766/p2';

let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return;
  started = true;
  win.webContents.once('did-finish-load', async () => {
    const wc = win.webContents;
    const js = c => wc.executeJavaScript(`try{${c}}catch(e){'ERR '+e.stack}`).then(r => { if (typeof r === 'string' && r.startsWith('ERR')) throw new Error(c + ' -> ' + r); return r; });
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const shot = async n => fs.writeFileSync(path.join(OUT, n + '.png'), (await wc.capturePage()).toPNG());
    const pageWc = async () => webContents.fromId(await js('activeTab().wcId'));
    // Real key press, delivered to the browser UI ('ui') or to the web page ('page').
    async function key(where, keyCode, modifiers = []) {
      let target = wc;
      if (where === 'page') { target = await pageWc(); target.focus(); await wait(80); }
      else { wc.focus(); await js(`document.getElementById('focus-sink').focus()`); }
      target.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      target.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
      await wait(350);
    }
    const results = [];
    const check = (name, where, ok, detail) => { results.push({ name, where, pass: !!ok, detail }); console.log(ok ? 'PASS' : 'FAIL', where, name, detail || ''); };
    // Fresh state: one web tab on page 1, nothing open.
    async function reset(url = URL1) {
      await js(`closeOverlay(); closeFind && closeFind(); while (state.tabs.length > 1) closeTab(state.tabs.length - 1); navigate(activeTab(), ${JSON.stringify(url)}); state.mode='cursor'; setFocus(null); render()`);
      await wait(1200);
    }
    try {
      await wait(800);
      await js(`closeOverlay(); setSetting('lastTabClose','keep')`);
      for (const where of process.env.ONLY_CONTROLLER ? [] : ['ui', 'page']) {
        await reset();
        let n = await js('state.tabs.length');
        await key(where, 'T', ['control']);
        check('Ctrl+T new tab', where, await js('state.tabs.length') === n + 1 && await js('state.active') === n);
        await reset(); await js(`newTab(${JSON.stringify(URL2)}); 0`); await wait(1200);
        n = await js('state.tabs.length');
        await key(where, 'W', ['control']);
        check('Ctrl+W close tab', where, await js('state.tabs.length') === n - 1);
        await key(where, 'T', ['control', 'shift']); await wait(800);
        check('Ctrl+Shift+T reopen closed tab', where, await js('activeTab().url') === URL2 && await js('state.tabs.length') === n, await js('activeTab().url'));
        await js(`newTab(${JSON.stringify(URL1)}); newTab(${JSON.stringify(URL2)}); switchTab(0); 0`); await wait(1200);
        await key(where, 'Tab', ['control']);
        check('Ctrl+Tab next tab', where, await js('state.active') === 1);
        await key(where, 'Tab', ['control', 'shift']);
        check('Ctrl+Shift+Tab previous tab', where, await js('state.active') === 0);
        await key(where, '3', ['control']);
        check('Ctrl+3 jump to tab 3', where, await js('state.active') === 2);
        await key(where, '1', ['control']);
        check('Ctrl+1 jump to tab 1', where, await js('state.active') === 0);
        await key(where, '9', ['control']);
        check('Ctrl+9 last tab', where, await js('state.active === state.tabs.length - 1'));
        await key(where, 'PageUp', ['control']);
        check('Ctrl+PageUp previous tab', where, await js('state.active === state.tabs.length - 2'));

        await reset();
        let wins = BrowserWindow.getAllWindows().length;
        await key(where, 'N', ['control']); await wait(1200);
        const w2 = BrowserWindow.getAllWindows().find(w => w !== win);
        check('Ctrl+N new window', where, BrowserWindow.getAllWindows().length === wins + 1 && w2 && /fresh=1/.test(w2.webContents.getURL()));
        if (w2) { w2.close(); await wait(400); }
        await key(where, 'N', ['control', 'shift']); await wait(1500);
        const w3 = BrowserWindow.getAllWindows().find(w => w !== win);
        let priv = w3 && await w3.webContents.executeJavaScript(`JSON.stringify({p: PRIVATE, part: activeTab().view ? activeTab().view.getAttribute('partition') : document.body.className})`);
        check('Ctrl+Shift+N private window', where, w3 && /private=1/.test(w3.webContents.getURL()) && /"p":true/.test(priv), priv);
        if (w3 && where === 'ui') { await w3.webContents.executeJavaScript(`navigate(activeTab(), ${JSON.stringify(URL1)})`); await wait(1200); fs.writeFileSync(path.join(OUT, 'private-window.png'), (await w3.webContents.capturePage()).toPNG()); }
        if (w3) { w3.close(); await wait(400); }

        await reset();
        await key(where, 'L', ['control']);
        check('Ctrl+L address bar', where, /entry|osk/.test(await js('state.overlay')) && await js('state.osk.target') === 'address', await js('state.overlay'));
        await js('closeOverlay()');

        await reset(); await js(`navigate(activeTab(), ${JSON.stringify(URL2)})`); await wait(1200);
        await key(where, 'Left', ['alt']); await wait(900);
        check('Alt+Left back', where, await js('activeTab().view.getURL()') === URL1, await js('activeTab().view.getURL()'));
        await key(where, 'Right', ['alt']); await wait(900);
        check('Alt+Right forward', where, await js('activeTab().view.getURL()') === URL2, await js('activeTab().view.getURL()'));

        await reset();
        await key(where, 'F', ['control']);
        const findVisible = await js(`!document.getElementById('findbar').hidden && document.activeElement.id`);
        await js(`const i=document.getElementById('find-input'); i.value='apple'; i.dispatchEvent(new Event('input'))`); await wait(600);
        const count = await js(`document.getElementById('find-count').textContent`);
        // 2 matches of "apple" (which one is current depends on where the last search stopped)
        check('Ctrl+F find on page', where, findVisible === 'find-input' && /^[12]\/2$/.test(count), `focus=${findVisible} count=${count}`);
        if (where === 'ui') await shot('find-bar');
        await js(`closeFind()`);

        await reset();
        await key(where, 'D', ['control']);
        check('Ctrl+D bookmark page', where, await js('state.overlay') === 'bmadd');
        await js('closeOverlay()');

        await reset(); await js('setZoom(1)');
        await key(where, '=', ['control']);
        const zin = await js('activeTab().zoom');
        await key(where, '-', ['control']); await key(where, '-', ['control']);
        const zout = await js('activeTab().zoom');
        await key(where, '0', ['control']);
        const z0 = await js('activeTab().zoom');
        check('Ctrl+= / Ctrl+- / Ctrl+0 zoom', where, zin > 1 && zout < 1 && z0 === 1, `${zin} ${zout} ${z0}`);
        if (where === 'page') {
          const pw = await pageWc();
          pw.sendInputEvent({ type: 'mouseWheel', x: 200, y: 200, deltaY: 120, wheelTicksY: 1, canScroll: true, modifiers: ['control'] }); await wait(500);
          const wz1 = await js('activeTab().zoom');
          pw.sendInputEvent({ type: 'mouseWheel', x: 200, y: 200, deltaY: -120, wheelTicksY: -1, canScroll: true, modifiers: ['control'] }); await wait(300);
          pw.sendInputEvent({ type: 'mouseWheel', x: 200, y: 200, deltaY: -120, wheelTicksY: -1, canScroll: true, modifiers: ['control'] }); await wait(500);
          const wz2 = await js('activeTab().zoom');
          check('Ctrl+wheel zoom in / out', where, wz1 > 1 && wz2 < 1, `${wz1} ${wz2}`);
          await js('setZoom(1)');
        }

        for (const [k, page, name] of [['H', 'history', 'Ctrl+H history'], ['J', 'downloads', 'Ctrl+J downloads']]) {
          await reset(); await key(where, k, ['control']);
          check(name, where, await js('activeTab().page') === page);
        }
        await reset(); await key(where, 'O', ['control', 'shift']);
        check('Ctrl+Shift+O bookmarks manager', where, await js('activeTab().page') === 'bookmarks');
        if (where === 'ui') await shot('bookmarks-manager');

        await reset();
        const bm0 = await js('settings.bookmarksBar');
        await key(where, 'B', ['control', 'shift']);
        const bm1 = await js(`settings.bookmarksBar + ' ' + document.body.classList.contains('bm-visible')`);
        await key(where, 'B', ['control', 'shift']);
        check('Ctrl+Shift+B toggle bookmarks bar', where, bm1 === 'never false' && await js('settings.bookmarksBar') === bm0, bm1);

        await reset(); await key(where, 'Delete', ['control', 'shift']);
        check('Ctrl+Shift+Delete clear browsing data', where, await js('state.overlay') === 'cleardata');
        if (where === 'ui') await shot('clear-data');
        await js('closeOverlay()');

        await reset(); await key(where, 'Escape', ['shift']); await wait(600);
        const rows = await js(`state.overlay + ' rows=' + document.querySelectorAll('#taskmgr-list .tm-row').length + ' ' + document.getElementById('taskmgr-total').textContent`);
        check('Shift+Esc task manager', where, /^taskmgr rows=[2-9]/.test(rows), rows);
        if (where === 'ui') await shot('task-manager');
        await js('closeOverlay()');

        for (const [k, mods, name] of [['F12', [], 'F12 developer tools'], ['J', ['control', 'shift'], 'Ctrl+Shift+J developer tools']]) {
          await reset(); await key(where, k, mods); await wait(800);
          const open = await js('activeTab().view.isDevToolsOpened()');
          check(name, where, open);
          await js('activeTab().view.closeDevTools()'); await wait(300);
        }
      }

      // Controller cursor on the window buttons (minimise / maximise / close). The buttons
      // move when the window is maximised, so their spot is measured again before each press.
      await reset();
      await js(`controllerUsed(); state.mouse=false; state.mode='cursor'; render()`);
      const aim = async i => {
        const r = JSON.parse(await js(`JSON.stringify(navigator.windowControlsOverlay.getTitlebarAreaRect())`));
        const left = r.x + r.width, bw = (await js('innerWidth') - left) / 3;
        await js(`state.cursor={x:${left + bw * (i + 0.5)},y:${r.height / 2}}; moveCursor(0,0)`); await wait(150);
        return js('windowControlAt(state.cursor.x, state.cursor.y)');
      };
      const click = async () => { await js(`press('A'); release('A')`); await wait(900); };
      const hit1 = await aim(1);
      const hover = await js(`!document.getElementById('wco-hover').hidden && document.getElementById('wco-hover').className`);
      await shot('window-button-hover');
      await click();
      const maxed = win.isMaximized();
      await aim(1); await click();
      const restored = !win.isMaximized();
      check('Controller cursor: maximise / restore button', 'controller', hit1 === 'maximize' && hover === 'maximize' && maxed && restored, `hit=${hit1} hover=${hover} maxed=${maxed} restored=${restored}`);
      const hit0 = await aim(0); await click();
      const mini = win.isMinimized();
      win.restore(); await wait(600);
      check('Controller cursor: minimise button', 'controller', hit0 === 'minimize' && mini);
      check('Controller cursor: close button is hit', 'controller', await aim(2) === 'close');

      // Download: bubble under the toolbar button, then the Download history page.
      await reset(); await js(`lastInput='mouse'; state.mouse=true; render(); navigate(activeTab(), 'http://localhost:8766/report.pdf')`); await wait(1800);
      const bubble = await js(`JSON.stringify({peek: dlPeeking(), btn: !document.getElementById('dl-btn').hidden, text: document.getElementById('dlbubble-list').innerText})`);
      check('Download bubble appears', 'download', /"peek":true/.test(bubble) && /report\.pdf/.test(bubble) && /224 B • Done/.test(bubble), bubble);
      await shot('download-bubble');
      await js(`closeDlBubble(); actions.downloads()`); await wait(500);
      await shot('download-history');
      check('Download history page', 'download', await js(`document.querySelectorAll('.dlcard').length >= 1 && !!document.querySelector('.dl-day')`));
    } catch (e) { results.push({ name: 'error', pass: false, detail: String(e.stack || e) }); console.log(e); }
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(results, null, 2));
    console.log(`\n${results.filter(r => r.pass).length}/${results.length} passed. Report: ${OUT}`);
    server.close();
    app.exit(0);
  });
});
process.argv.push('--windowed');
require('../src/main.js');
