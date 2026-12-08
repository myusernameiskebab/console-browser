// Console Browser launcher: starts your installed Firefox with the Console
// Browser profile (big console-style toolbar) and the controller add-on.
//
//   node scripts/launch.mjs            full screen
//   node scripts/launch.mjs --windowed in a normal window
//   FIREFOX=/path/to/firefox node scripts/launch.mjs
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import webExt from 'web-ext';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXT = path.join(ROOT, 'firefox', 'extension');
const TEMPLATE = path.join(ROOT, 'firefox', 'profile-template');
const PROFILE = process.env.CONSOLE_BROWSER_PROFILE || path.join(ROOT, 'firefox', 'profile');
const windowed = process.argv.includes('--windowed');

function findFirefox() {
  if (process.env.FIREFOX) return process.env.FIREFOX;
  const candidates = [];
  if (process.platform === 'win32') {
    for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]) {
      if (!base) continue;
      candidates.push(path.join(base, 'Mozilla Firefox', 'firefox.exe'), path.join(base, 'Firefox Developer Edition', 'firefox.exe'));
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Firefox.app/Contents/MacOS/firefox');
  } else {
    for (const name of ['firefox', 'firefox-esr']) {
      try { candidates.push(execFileSync('which', [name]).toString().trim()); } catch {}
    }
    candidates.push('/usr/lib/firefox/firefox', '/opt/firefox/firefox');
  }
  return candidates.find(p => p && fs.existsSync(p));
}

function readPrefs(file) {
  const prefs = {};
  for (const m of fs.readFileSync(file, 'utf8').matchAll(/user_pref\("([^"]+)",\s*(.+?)\);/g)) {
    prefs[m[1]] = JSON.parse(m[2]);
  }
  return prefs;
}

const firefox = findFirefox();
if (!firefox) {
  console.error('Firefox was not found. Install it from https://www.mozilla.org/firefox/ or set FIREFOX to its path.');
  process.exit(1);
}
if (/\/snap\//.test(firefox)) console.warn('Note: the Snap version of Firefox may not allow custom profiles. The .deb or Mozilla tarball works best.');

// Profile: copy our userChrome.css in every launch so updates apply.
fs.mkdirSync(path.join(PROFILE, 'chrome'), { recursive: true });
fs.copyFileSync(path.join(TEMPLATE, 'chrome', 'userChrome.css'), path.join(PROFILE, 'chrome', 'userChrome.css'));

// Launch options the add-on reads at startup.
fs.writeFileSync(path.join(EXT, 'config.json'), JSON.stringify({ fullscreen: !windowed }));

const pref = {
  ...readPrefs(path.join(TEMPLATE, 'user.js')),
  'dom.disable_open_during_load': true,        // keep the pop-up blocker on (web-ext turns it off)
  'devtools.debugger.prompt-connection': false,
};

console.log(`Starting ${firefox}`);
console.log(`Profile: ${PROFILE}`);
await webExt.cmd.run({
  sourceDir: EXT,
  firefox,
  firefoxProfile: PROFILE,
  profileCreateIfMissing: true,
  keepProfileChanges: true,
  noReload: true,
  noInput: true,
  pref,
  args: [],
}, { shouldExitProgram: true });
