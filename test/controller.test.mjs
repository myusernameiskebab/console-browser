// Drives firefox/extension/controller.js with a fake gamepad in headless Chromium.
// The controller only uses standard DOM APIs, so this checks its logic; Firefox-only
// parts (theme, userChrome.css, web-ext) are checked by running the real browser.
//   node test/controller.test.mjs   (needs playwright)
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = process.env.OUT || '/tmp/cb-ff-test';
fs.mkdirSync(OUT, { recursive: true });

const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(ROOT) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  const type = p.endsWith('.html') ? 'text/html' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/javascript';
  res.writeHead(200, { 'content-type': type }); fs.createReadStream(p).pipe(res);
}).listen(8766);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const wait = ms => page.waitForTimeout(ms);
const report = {};
const pad = async o => page.evaluate(o => Object.assign(window.__pad, o), o);
const tap = async (b) => { await pad({ pressed: { [b]: true } }); await wait(60); await pad({ pressed: {} }); await wait(60); };
const cursorTo = async (x, y) => page.evaluate(([x, y]) => { CB.state.x = x; CB.state.y = y; }, [x, y]);

try {
  await page.addInitScript({ path: path.join(ROOT, 'test', 'shim.js') });
  await page.goto('http://localhost:8766/test/page.html');
  await page.addScriptTag({ path: path.join(ROOT, 'firefox', 'extension', 'controller.js') });
  await wait(300);

  // Hold A and drag across the paragraph: should select text.
  const p = await page.locator('#para').boundingBox();
  await cursorTo(p.x + 2, p.y + p.height / 2);
  await pad({ lx: 0.001 }); await wait(50);
  await pad({ pressed: { A: true }, lx: 0 }); await wait(80);
  await pad({ pressed: { A: true }, lx: 0.9 }); await wait(500);
  await pad({ pressed: { A: true }, lx: 0 }); await wait(50);
  report.dragDown = await page.evaluate(() => !!CB.state.drag);
  await pad({ pressed: {} }); await wait(80);
  report.selection = await page.evaluate(() => String(getSelection()));
  await page.screenshot({ path: `${OUT}/1-drag-select.png` });

  // Tap A on the link.
  const l = await page.locator('#lnk').boundingBox();
  await cursorTo(l.x + 10, l.y + 10); await tap('A'); await wait(100);
  report.linkHash = await page.evaluate(() => location.hash);

  // Tap A on the input: on-screen keyboard opens; type "hi" and submit.
  const q = await page.locator('#q').boundingBox();
  await cursorTo(q.x + 20, q.y + 10); await tap('A'); await wait(150);
  report.overlayAfterInput = await page.evaluate(() => CB.state.overlay);
  await page.evaluate(() => { CB.press('A'); });             // "g" is focused by default
  await tap('right'); await tap('A');                         // "h"
  await page.screenshot({ path: `${OUT}/2-osk.png` });
  report.inputValue = await page.evaluate(() => q.value);
  await tap('MENU'); await wait(100);
  report.title = await page.title();

  // Select element -> our own list.
  const s = await page.locator('#s').boundingBox();
  await cursorTo(s.x + 10, s.y + 10); await tap('A'); await wait(100);
  report.selectOverlay = await page.evaluate(() => CB.state.overlay);
  await tap('down'); await tap('A'); await wait(50);
  report.selectValue = await page.evaluate(() => document.getElementById('s').value);

  // Right stick scrolls.
  await pad({ ry: 1 }); await wait(400); await pad({ ry: 0 });
  report.scrollY = await page.evaluate(() => scrollY);

  // X = right-click menu; LT/RT/LB/RB/View go to the background script.
  await cursorTo(700, 400); await tap('X'); await wait(100);
  report.ctxOverlay = await page.evaluate(() => CB.state.overlay);
  await page.screenshot({ path: `${OUT}/3-ctx.png` });
  await tap('B'); await tap('RT'); await tap('RB'); await tap('VIEW');
  await tap('MENU'); await wait(100);
  await page.screenshot({ path: `${OUT}/4-menu.png` });
  await tap('B');
  report.sent = await page.evaluate(() => __sent.map(m => m.cmd + (m.dir !== undefined ? m.dir : '')));

  // Start and Welcome pages.
  for (const name of ['start', 'welcome']) {
    await page.goto(`http://localhost:8766/firefox/extension/pages/${name}.html`);
    await wait(400);
    await page.screenshot({ path: `${OUT}/5-${name}.png` });
    report[name + 'Focused'] = await page.evaluate(() => document.querySelector('.focused')?.textContent.trim().slice(0, 20));
  }
} catch (e) { report.error = String(e.stack || e); }
console.log(JSON.stringify(report, null, 2));
await browser.close();
server.close();
