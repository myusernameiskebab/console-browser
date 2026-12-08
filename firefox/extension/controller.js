/* Console Browser — controller layer.
 * Runs in every web page (content script) and in the extension's own Start /
 * Welcome pages. Polls the Gamepad API and turns the controller into:
 *   - a virtual mouse on web pages (left stick moves, hold A = hold left button)
 *   - focus navigation on the Start / Welcome pages
 *   - an on-screen keyboard, a menu and a right-click menu drawn in a shadow root
 */
(() => {
  'use strict';
  if (window.__consoleBrowser) return;
  window.__consoleBrowser = true;

  const api = typeof browser !== 'undefined' ? browser : chrome;
  const send = msg => api.runtime.sendMessage(msg).catch(() => null);
  const FOCUS_MODE = document.documentElement.dataset.consoleNav === 'focus';
  const SPEEDS = { slow: 0.35, medium: 0.6, fast: 1 };
  const SPEED_NAMES = { slow: 'Slow', medium: 'Medium', fast: 'Fast' };

  const st = {
    x: innerWidth / 2, y: innerHeight / 2,
    speed: 'medium',
    overlay: null,          // 'osk' | 'menu' | 'ctx' | 'select'
    focused: null,
    drag: null,             // { target, x0, y0, moved, anchor }
    hover: null,
    lastClick: { t: 0, x: 0, y: 0 },
    osk: { target: null, text: '', shift: false, masked: false },
    lastActive: 0,
  };
  api.storage.local.get('cursorSpeed').then(r => { if (SPEEDS[r.cursorSpeed]) st.speed = r.cursorSpeed; });
  api.storage.onChanged.addListener(c => { if (c.cursorSpeed && SPEEDS[c.cursorSpeed.newValue]) st.speed = c.cursorSpeed.newValue; });

  /* ------------------------------------------------------------ UI host (shadow DOM) */
  const host = document.createElement('console-browser-ui');
  host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `
  <style>
    :host { all: initial; }
    * { box-sizing: border-box; font-family: "Segoe UI", "Selawik", "Noto Sans", Ubuntu, system-ui, sans-serif; }
    button { font: inherit; color: inherit; border: 0; background: none; cursor: pointer; }
    .cursor { position: fixed; left: 0; top: 0; width: 38px; height: 38px; margin: -19px 0 0 -19px; border-radius: 50%;
      border: 4px solid #fff; background: rgba(16, 99, 181, .5); box-shadow: 0 0 0 2px #000, 0 4px 14px rgba(0,0,0,.5);
      pointer-events: none; display: none; transition: transform .08s; }
    .cursor.on { display: block; }
    .cursor.down { transform: scale(.78); background: rgba(16, 99, 181, .85); }
    .ov { position: fixed; inset: 0; display: none; pointer-events: auto; background: rgba(0,0,0,.5); }
    .ov.open { display: flex; }
    .panel { background: #2b2b2b; color: #f2f2f2; display: flex; flex-direction: column; padding: 10px 0; box-shadow: 0 8px 40px rgba(0,0,0,.6); max-height: 90vh; overflow-y: auto; }
    .panel > button { min-height: 62px; text-align: left; padding: 0 30px; font-size: 24px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; outline: 4px solid transparent; outline-offset: -4px; }
    .panel h3 { margin: 10px 30px 6px; font-size: 22px; font-weight: 600; color: #bdbdbd; }
    .f { outline-color: #fff !important; box-shadow: 0 0 16px rgba(255,255,255,.35); }
    #menu { justify-content: flex-end; align-items: flex-start; }
    #menu .panel { width: 480px; margin-top: 8px; }
    #ctx { background: transparent; }
    #ctx .panel, #select .panel { position: absolute; min-width: 380px; max-width: 70vw; }
    #select { background: rgba(0,0,0,.3); }
    #osk { flex-direction: column; justify-content: flex-end; align-items: center; padding: 24px; }
    .osk { width: min(1500px, 100%); background: #1f1f1f; color: #f2f2f2; padding: 28px; }
    .label { color: #a6a6a6; font-size: 20px; margin-bottom: 10px; }
    .input { background: #fff; color: #000; height: 74px; font-size: 34px; display: flex; align-items: center; padding: 0 22px; margin-bottom: 20px; overflow: hidden; white-space: pre; }
    .caret { width: 3px; height: 42px; background: #000; animation: blink 1s steps(1) infinite; }
    @keyframes blink { 50% { opacity: 0; } }
    .rows { display: flex; flex-direction: column; gap: 10px; }
    .row { display: flex; gap: 10px; justify-content: center; }
    .key { flex: 1 1 0; max-width: 128px; height: 74px; background: #3b3b3b; font-size: 30px; font-weight: 600; outline: 4px solid transparent; outline-offset: -4px; }
    .key.wide { max-width: 250px; flex-grow: 2; font-size: 22px; }
    .key.space { max-width: 500px; flex-grow: 5; }
    .key.on, .key.enter { background: #1063b5; }
    .hint { text-align: center; color: #a6a6a6; font-size: 19px; margin-top: 16px; }
    .toast { position: fixed; left: 50%; bottom: 36px; transform: translateX(-50%); background: #fff; color: #000; padding: 14px 28px; font-size: 22px; display: none; box-shadow: 0 4px 20px rgba(0,0,0,.4); }
    .toast.on { display: block; }
  </style>
  <div class="cursor"></div>
  <div class="ov" id="menu"><div class="panel"></div></div>
  <div class="ov" id="ctx"><div class="panel"></div></div>
  <div class="ov" id="select"><div class="panel"></div></div>
  <div class="ov" id="osk"><div class="osk">
    <div class="label"></div>
    <div class="input"><span class="text"></span><span class="caret"></span></div>
    <div class="rows"></div>
    <div class="hint">A type · X backspace · Y space · LT shift · Menu enter · B close</div>
  </div></div>
  <div class="toast"></div>`;
  const $ = s => root.querySelector(s);
  const cursorEl = $('.cursor');
  const mount = () => { if (!host.isConnected) (document.body || document.documentElement).appendChild(host); };
  mount();
  new MutationObserver(mount).observe(document.documentElement, { childList: true });

  let toastTimer;
  function toast(msg) {
    const t = $('.toast');
    t.textContent = msg; t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('on'), 1800);
  }

  /* ------------------------------------------------------------ focus navigation (overlays + Start/Welcome pages) */
  function navRoot() {
    if (st.overlay) return $('#' + st.overlay);
    return FOCUS_MODE ? document : null;
  }
  function navItems() {
    const r = navRoot();
    if (!r) return [];
    return Array.from(r.querySelectorAll('[data-nav]')).filter(el => !el.disabled && el.getClientRects().length);
  }
  function setFocus(el) {
    if (st.focused) st.focused.classList.remove('f', 'focused');
    st.focused = el;
    if (!el) return;
    el.classList.add(st.overlay ? 'f' : 'focused');
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function focusDefault() {
    const items = navItems();
    if (!items.length) return setFocus(null);
    const pref = items.find(el => el.hasAttribute('data-default')) || items[0];
    setFocus(pref);
  }
  function moveFocus(dir) {
    const items = navItems();
    if (!st.focused || !items.includes(st.focused)) return focusDefault();
    const r = st.focused.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let best = null, bestScore = Infinity;
    for (const el of items) {
      if (el === st.focused) continue;
      const b = el.getBoundingClientRect();
      const dx = b.left + b.width / 2 - cx, dy = b.top + b.height / 2 - cy;
      let main, cross;
      if (dir === 'left') { if (b.right > r.left + 2) continue; main = -dx; cross = Math.abs(dy); }
      if (dir === 'right') { if (b.left < r.right - 2) continue; main = dx; cross = Math.abs(dy); }
      if (dir === 'up') { if (b.bottom > r.top + 2) continue; main = -dy; cross = Math.abs(dx) * 0.6; }
      if (dir === 'down') { if (b.top < r.bottom - 2) continue; main = dy; cross = Math.abs(dx) * 0.6; }
      const score = main + cross * 2.2;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (best) setFocus(best);
  }

  /* ------------------------------------------------------------ overlays */
  function openOverlay(name) {
    closeOverlay(true);
    st.overlay = name;
    $('#' + name).classList.add('open');
    cursorEl.classList.remove('on');
    focusDefault();
  }
  function closeOverlay(quiet) {
    if (!st.overlay) return;
    $('#' + st.overlay).classList.remove('open');
    st.overlay = null;
    setFocus(null);
    if (!quiet && FOCUS_MODE) focusDefault();
  }
  function fillPanel(panel, items) {
    panel.innerHTML = '';
    items.forEach(([label, fn, extra]) => {
      if (fn === null) { const h = document.createElement('h3'); h.textContent = label; return panel.appendChild(h); }
      const b = document.createElement('button');
      b.setAttribute('data-nav', '');
      if (extra === 'default') b.setAttribute('data-default', '');
      b.textContent = label;
      b._run = fn;
      panel.appendChild(b);
    });
  }

  function openMenu() {
    fillPanel($('#menu .panel'), [
      ['New tab', () => send({ cmd: 'newTab' })],
      ['Close tab', () => send({ cmd: 'closeTab' })],
      ['Reload', () => send({ cmd: 'reload' })],
      ['Add to favorites', addFavorite],
      ['Reset zoom', () => send({ cmd: 'zoom', dir: 0 }).then(() => toast('Zoom 100%'))],
      [`Cursor speed: ${SPEED_NAMES[st.speed]}`, cycleSpeed],
      ['Full screen on/off', () => send({ cmd: 'fullscreen' })],
      ['Get Firefox extensions', () => send({ cmd: 'newTab', url: 'https://addons.mozilla.org/firefox/' })],
      ['Controller guide', () => send({ cmd: 'welcome' })],
      ['Close browser', () => send({ cmd: 'quit' })],
    ]);
    openOverlay('menu');
  }
  function cycleSpeed() {
    const order = Object.keys(SPEEDS);
    st.speed = order[(order.indexOf(st.speed) + 1) % order.length];
    api.storage.local.set({ cursorSpeed: st.speed });
    toast(`Cursor speed: ${SPEED_NAMES[st.speed]}`);
  }
  async function addFavorite() {
    if (FOCUS_MODE) return toast('Open a web page first');
    const { favorites = null } = await api.storage.local.get('favorites');
    const list = favorites || (window.CB_DEFAULT_FAVORITES || []);
    if (list.some(f => f.url === location.href)) return toast('Already in favorites');
    list.push({ name: (document.title || location.hostname).slice(0, 40), url: location.href });
    await api.storage.local.set({ favorites: list });
    toast('Added to favorites');
  }

  function openContextMenu(target) {
    const link = target && target.closest && target.closest('a[href]');
    const img = target && target.closest && target.closest('img');
    const sel = String(getSelection() || '').trim();
    const items = [];
    if (link) {
      items.push(['Open link in new tab', () => send({ cmd: 'newTab', url: link.href, background: true }).then(() => toast('Opened in a new tab'))]);
      items.push(['Copy link', () => copy(link.href, 'Link copied')]);
    }
    if (img && img.src) items.push(['Open image in new tab', () => send({ cmd: 'newTab', url: img.src })]);
    if (sel) {
      items.push(['Copy', () => copy(sel, 'Copied')]);
      items.push([`Search for “${sel.slice(0, 24)}”`, () => send({ cmd: 'searchNewTab', text: sel })]);
    }
    items.push(['Back', () => send({ cmd: 'back' })], ['Reload', () => send({ cmd: 'reload' })], ['Add to favorites', addFavorite]);
    const panel = $('#ctx .panel');
    fillPanel(panel, items);
    openOverlay('ctx');
    placePanel(panel);
  }
  function placePanel(panel) {
    const w = panel.offsetWidth, h = panel.offsetHeight;
    panel.style.left = Math.max(8, Math.min(st.x + 22, innerWidth - w - 8)) + 'px';
    panel.style.top = Math.max(8, Math.min(st.y, innerHeight - h - 8)) + 'px';
  }
  function copy(text, msg) {
    navigator.clipboard.writeText(text).then(() => toast(msg), () => toast('Could not copy'));
  }

  // Native <select> dropdowns can't be driven by a controller, so show our own list.
  function openSelect(sel) {
    const panel = $('#select .panel');
    fillPanel(panel, Array.from(sel.options).map((o, i) => [o.text, () => {
      sel.selectedIndex = i;
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }, i === sel.selectedIndex ? 'default' : undefined]));
    openOverlay('select');
    placePanel(panel);
  }

  /* ------------------------------------------------------------ on-screen keyboard */
  const ROWS = [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', '@'],
    ['z', 'x', 'c', 'v', 'b', 'n', 'm', '.', '-', '/'],
    ['{shift}', ':', '_', '.com', '{space}', '?', '&', '{bksp}', '{enter}'],
  ];
  const KEY_LABEL = { '{shift}': '⇧ Shift', '{space}': 'Space', '{bksp}': '⌫', '{enter}': 'Enter ⏎' };
  (function buildOsk() {
    const rows = $('.rows');
    for (const row of ROWS) {
      const r = document.createElement('div');
      r.className = 'row';
      for (const k of row) {
        const b = document.createElement('button');
        b.className = 'key' + (k.startsWith('{') || k === '.com' ? ' wide' : '') + (k === '{space}' ? ' space' : '') + (k === '{enter}' ? ' enter' : '');
        b.setAttribute('data-nav', '');
        if (k === 'g') b.setAttribute('data-default', '');
        b.dataset.k = k;
        b.textContent = KEY_LABEL[k] || k;
        r.appendChild(b);
      }
      rows.appendChild(r);
    }
  })();
  function refreshOsk() {
    const o = st.osk;
    $('.text').textContent = o.masked ? '•'.repeat(o.text.length) : o.text;
    root.querySelectorAll('.key').forEach(b => {
      const k = b.dataset.k;
      if (k.length === 1 && /[a-z]/.test(k)) b.textContent = o.shift ? k.toUpperCase() : k;
      if (k === '{shift}') b.classList.toggle('on', o.shift);
    });
  }
  function openOsk(target, text, label, masked) {
    st.osk = { target, text: text || '', shift: false, masked: !!masked };
    $('.label').textContent = label || 'Search or enter web address';
    refreshOsk();
    openOverlay('osk');
  }
  function openAddress() {
    const here = FOCUS_MODE ? '' : location.href;
    openOsk('address', here, 'Search or enter web address');
  }
  function oskKey(k) {
    const o = st.osk;
    if (k === '{shift}') { o.shift = !o.shift; return refreshOsk(); }
    if (k === '{enter}') return oskSubmit();
    if (k === '{bksp}') o.text = o.text.slice(0, -1);
    else if (k === '{space}') o.text += ' ';
    else { o.text += o.shift && k.length === 1 ? k.toUpperCase() : k; o.shift = false; }
    refreshOsk();
    if (o.target && o.target !== 'address') setFieldValue(o.target, o.text);
  }
  function oskSubmit() {
    const o = st.osk;
    closeOverlay();
    if (o.target === 'address') { if (o.text.trim()) send({ cmd: 'go', text: o.text }); return; }
    pressEnterIn(o.target);
  }

  /* ------------------------------------------------------------ page fields */
  const TEXT_TYPES = /^(text|search|email|url|tel|password|number|)$/i;
  function editableOf(el) {
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    if (!el) return null;
    if (el.isContentEditable) return el;
    if (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && TEXT_TYPES.test(el.getAttribute('type') || ''))) {
      return el.readOnly || el.disabled ? null : el;
    }
    return null;
  }
  function setFieldValue(el, value) {
    if (el.isContentEditable) {
      el.focus();
      document.execCommand('selectAll');
      document.execCommand('insertText', false, value);
      return;
    }
    // Use the native setter so frameworks (React etc.) notice the change.
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new InputEvent('input', { bubbles: true, data: value, inputType: 'insertText' }));
  }
  function pressEnterIn(el) {
    if (!el || !el.isConnected) return;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    const o = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
    const ok = el.dispatchEvent(new KeyboardEvent('keydown', o));
    el.dispatchEvent(new KeyboardEvent('keypress', o));
    el.dispatchEvent(new KeyboardEvent('keyup', o));
    if (ok && el.form && el.tagName !== 'TEXTAREA') el.form.requestSubmit ? el.form.requestSubmit() : el.form.submit();
  }

  /* ------------------------------------------------------------ virtual mouse */
  // Element under a viewport point, looking inside open shadow roots and same-origin iframes.
  function hit(x, y) {
    let doc = document, el = null, ox = 0, oy = 0;
    for (let depth = 0; depth < 8; depth++) {
      let e = doc.elementFromPoint(x - ox, y - oy);
      while (e && e.shadowRoot) { const inner = e.shadowRoot.elementFromPoint(x - ox, y - oy); if (!inner || inner === e) break; e = inner; }
      if (!e) break;
      el = e;
      if (e.tagName === 'IFRAME') {
        try {
          const d = e.contentDocument; if (!d) break;
          const r = e.getBoundingClientRect(); ox += r.left + e.clientLeft; oy += r.top + e.clientTop; doc = d; continue;
        } catch { break; }
      }
      break;
    }
    return { el, x: x - ox, y: y - oy, doc };
  }
  function fire(type, h, extra = {}) {
    if (!h.el) return true;
    const view = h.el.ownerDocument.defaultView;
    const init = Object.assign({
      bubbles: true, cancelable: true, composed: true, view,
      clientX: h.x, clientY: h.y, screenX: h.x + (view.mozInnerScreenX || 0), screenY: h.y + (view.mozInnerScreenY || 0),
      button: 0, buttons: 0, detail: 1,
    }, extra);
    const Ctor = type.startsWith('pointer') ? view.PointerEvent || PointerEvent : view.MouseEvent || MouseEvent;
    if (type.startsWith('pointer')) Object.assign(init, { pointerId: 1, pointerType: 'mouse', isPrimary: true });
    return h.el.dispatchEvent(new Ctor(type, init));
  }
  function caretAt(h) {
    const d = h.doc;
    if (d.caretPositionFromPoint) { const c = d.caretPositionFromPoint(h.x, h.y); return c && { node: c.offsetNode, offset: c.offset }; }
    if (d.caretRangeFromPoint) { const r = d.caretRangeFromPoint(h.x, h.y); return r && { node: r.startContainer, offset: r.startOffset }; }
    return null;
  }

  function placeCursor() {
    cursorEl.style.left = st.x + 'px';
    cursorEl.style.top = st.y + 'px';
  }
  function moveCursor(dx, dy) {
    st.x = Math.max(0, Math.min(innerWidth - 1, st.x + dx));
    st.y = Math.max(0, Math.min(innerHeight - 1, st.y + dy));
    placeCursor();
    const h = hit(st.x, st.y);
    const buttons = st.drag ? 1 : 0;
    if (h.el !== st.hover) {
      if (st.hover && st.hover.isConnected) fire('mouseout', { el: st.hover, x: h.x, y: h.y }, { buttons, relatedTarget: h.el });
      if (h.el) { fire('pointerover', h, { buttons }); fire('mouseover', h, { buttons, relatedTarget: st.hover }); }
      st.hover = h.el;
    }
    fire('pointermove', h, { buttons });
    fire('mousemove', h, { buttons });
    const d = st.drag;
    if (d) {
      if (Math.hypot(st.x - d.x0, st.y - d.y0) > 8) d.moved = true;
      // Drag-select text, like holding the mouse button.
      if (d.moved && d.anchor && !editableOf(d.target)) {
        const c = caretAt(h);
        if (c) try { h.doc.getSelection().setBaseAndExtent(d.anchor.node, d.anchor.offset, c.node, c.offset); } catch {}
      }
      // Auto-scroll while dragging near the top/bottom edge.
      if (st.y < 40) scrollAt(0, -18); else if (st.y > innerHeight - 40) scrollAt(0, 18);
    }
  }

  function mouseDown() {
    const h = hit(st.x, st.y);
    if (!h.el) return;
    cursorEl.classList.add('down');
    fire('pointerdown', h, { buttons: 1 });
    const ok = fire('mousedown', h, { buttons: 1 });
    const focusable = h.el.closest('input, textarea, select, button, a[href], [tabindex], [contenteditable=""], [contenteditable="true"]');
    if (ok) {
      try { h.doc.getSelection().removeAllRanges(); } catch {}
      if (focusable && focusable.focus) focusable.focus(); else if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    }
    st.drag = { target: h.el, x0: st.x, y0: st.y, moved: false, anchor: ok ? caretAt(h) : null };
  }
  function mouseUp() {
    const d = st.drag;
    st.drag = null;
    cursorEl.classList.remove('down');
    if (!d) return;
    const h = hit(st.x, st.y);
    fire('pointerup', h, { buttons: 0 });
    fire('mouseup', h, { buttons: 0 });
    if (d.moved) return;   // that was a drag, not a click
    const now = performance.now();
    const dbl = now - st.lastClick.t < 400 && Math.hypot(st.x - st.lastClick.x, st.y - st.lastClick.y) < 12;
    st.lastClick = { t: now, x: st.x, y: st.y };
    fire('click', h, { detail: dbl ? 2 : 1 });
    if (dbl) fire('dblclick', h, { detail: 2 });
    // Follow-ups a real click would cause that we have to do ourselves.
    const t = h.el;
    if (!t) return;
    const sel = t.closest('select');
    if (sel && !sel.disabled) return openSelect(sel);
    const field = editableOf(t.closest('input, textarea, [contenteditable]') || null) || editableOf(document.activeElement);
    if (field && (field === t || field.contains(t) || t.contains(field))) {
      field.focus();
      const label = field.getAttribute('placeholder') || field.getAttribute('aria-label') || field.name || 'Type into page';
      openOsk(field, field.isContentEditable ? field.innerText : field.value, label, field.type === 'password');
    }
  }
  function rightClick() {
    const h = hit(st.x, st.y);
    if (!h.el) return;
    fire('pointerdown', h, { button: 2, buttons: 2 });
    fire('mousedown', h, { button: 2, buttons: 2 });
    fire('pointerup', h, { button: 2 });
    fire('mouseup', h, { button: 2 });
    const allowed = fire('contextmenu', h, { button: 2 });
    if (allowed) openContextMenu(h.el);   // if the page drew its own menu, use that instead
  }

  function scrollable(el) {
    for (; el && el !== document.documentElement && el !== document.body; el = el.parentElement || (el.getRootNode() && el.getRootNode().host)) {
      if (!(el instanceof Element)) break;
      const cs = getComputedStyle(el);
      if (/(auto|scroll|overlay)/.test(cs.overflowY + cs.overflowX) && (el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2)) return el;
    }
    return document.scrollingElement || document.documentElement;
  }
  function scrollAt(dx, dy, smooth) {
    const h = hit(st.x, st.y);
    let el = scrollable(h.el);
    const before = [el.scrollLeft, el.scrollTop];
    el.scrollBy({ left: dx, top: dy, behavior: smooth ? 'smooth' : 'instant' });
    if (!smooth && el.scrollLeft === before[0] && el.scrollTop === before[1] && el !== document.scrollingElement) {
      (document.scrollingElement || document.documentElement).scrollBy({ left: dx, top: dy, behavior: 'instant' });
    }
  }

  /* ------------------------------------------------------------ buttons */
  function activateFocused() {
    const el = st.focused;
    if (!el) return;
    if (el.dataset && el.dataset.k !== undefined && st.overlay === 'osk') return oskKey(el.dataset.k);
    if (el._run) { const fn = el._run; closeOverlay(); return fn(); }
    el.click();
  }

  function press(btn, repeat) {
    const ov = st.overlay;
    if (repeat && !(ov === 'osk' && btn === 'X') && !['up', 'down', 'left', 'right'].includes(btn)) return;
    switch (btn) {
      case 'A':
        if (ov || FOCUS_MODE) return activateFocused();
        return mouseDown();
      case 'B':
        if (ov) return closeOverlay();
        if (FOCUS_MODE) return;
        return send({ cmd: 'back' });
      case 'X':
        if (ov === 'osk') return oskKey('{bksp}');
        if (!ov && !FOCUS_MODE) return rightClick();
        if (!ov && FOCUS_MODE && st.focused && st.focused.dataset.fav !== undefined) return window.CB_removeFavorite && window.CB_removeFavorite(+st.focused.dataset.fav);
        return;
      case 'Y':
        if (ov === 'osk') return oskKey('{space}');
        if (!ov) return openAddress();
        return;
      case 'LB': if (!ov) send({ cmd: 'tab', dir: -1 }); return;
      case 'RB': if (!ov) send({ cmd: 'tab', dir: 1 }); return;
      case 'LT':
        if (ov === 'osk') { st.osk.shift = !st.osk.shift; return refreshOsk(); }
        if (!ov) send({ cmd: 'zoom', dir: -1 }).then(z => z && toast(`Zoom ${Math.round(z * 100)}%`));
        return;
      case 'RT': if (!ov) send({ cmd: 'zoom', dir: 1 }).then(z => z && toast(`Zoom ${Math.round(z * 100)}%`)); return;
      case 'VIEW': if (ov !== 'osk') send({ cmd: 'fullscreen' }); return;
      case 'MENU':
        if (ov === 'osk') return oskSubmit();
        return ov === 'menu' ? closeOverlay() : openMenu();
      case 'up': case 'down': case 'left': case 'right':
        if (ov || FOCUS_MODE) return moveFocus(btn);
        if (btn === 'up' || btn === 'down') return scrollAt(0, btn === 'up' ? -200 : 200, true);
        return moveCursor(btn === 'left' ? -50 : 50, 0);
    }
  }
  function release(btn) {
    if (btn === 'A' && st.drag) mouseUp();
  }

  /* ------------------------------------------------------------ gamepad loop */
  // Standard mapping: 0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 6 LT, 7 RT, 8 View, 9 Menu, 12-15 D-pad.
  const BTN = { 0: 'A', 1: 'B', 2: 'X', 3: 'Y', 4: 'LB', 5: 'RB', 6: 'LT', 7: 'RT', 8: 'VIEW', 9: 'MENU', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };
  const NAMES = [...new Set(Object.values(BTN))];
  const DEAD = 0.22;
  const dz = v => (Math.abs(v) < DEAD ? 0 : Math.sign(v) * (Math.abs(v) - DEAD) / (1 - DEAD));
  const prev = {}, repeatAt = {};
  let primed = false, stickDir = null, stickRepeatAt = 0, lastFrame = 0;

  function readPads() {
    let pads = [];
    try { pads = Array.from(navigator.getGamepads ? navigator.getGamepads() : []).filter(Boolean); } catch {}
    const s = { pressed: {}, lx: 0, ly: 0, rx: 0, ry: 0 };
    for (const p of pads) {
      p.buttons.forEach((b, i) => { if (BTN[i] && (b.pressed || b.value > 0.5)) s.pressed[BTN[i]] = true; });
      s.lx += dz(p.axes[0] || 0); s.ly += dz(p.axes[1] || 0);
      s.rx += dz(p.axes[2] || 0); s.ry += dz(p.axes[3] || 0);
    }
    return s;
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = lastFrame ? Math.min(now - lastFrame, 50) / 16.67 : 1;
    lastFrame = now;
    if (document.visibilityState !== 'visible') { primed = false; return; }
    const s = (window.__cbTestPad && window.__cbTestPad()) || readPads();

    // When this tab becomes active, ignore buttons that are already held (e.g. RB that switched here).
    if (!primed) { NAMES.forEach(n => (prev[n] = !!s.pressed[n])); primed = true; return; }

    const any = NAMES.some(n => s.pressed[n]) || s.lx || s.ly || s.rx || s.ry;
    if (any && !st.overlay && !FOCUS_MODE) cursorEl.classList.add('on');

    for (const n of NAMES) {
      const down = !!s.pressed[n];
      if (down && !prev[n]) { press(n, false); repeatAt[n] = now + 380; }
      else if (down && now >= repeatAt[n]) { press(n, true); repeatAt[n] = now + 110; }
      else if (!down && prev[n]) release(n);
      prev[n] = down;
    }

    if (!st.overlay && !FOCUS_MODE) {
      const mag = Math.hypot(s.lx, s.ly);
      if (mag > 0) {
        const speed = (2 + 24 * mag * mag) * SPEEDS[st.speed] * dt;
        const m = Math.min(mag, 1);
        moveCursor((s.lx / mag) * speed * m, (s.ly / mag) * speed * m);
      }
      if (Math.abs(s.ry) > 0.02 || Math.abs(s.rx) > 0.02) scrollAt(s.rx * 34 * dt, s.ry * 34 * dt);
    } else {
      let dir = null;
      if (Math.abs(s.lx) > 0.5 || Math.abs(s.ly) > 0.5) dir = Math.abs(s.lx) > Math.abs(s.ly) ? (s.lx > 0 ? 'right' : 'left') : (s.ly > 0 ? 'down' : 'up');
      if (dir && dir !== stickDir) { press(dir, false); stickRepeatAt = now + 380; }
      else if (dir && now >= stickRepeatAt) { press(dir, true); stickRepeatAt = now + 140; }
      stickDir = dir;
      if (FOCUS_MODE && !st.overlay && Math.abs(s.ry) > 0.02) (document.scrollingElement || document.documentElement).scrollBy(0, s.ry * 30 * dt);
    }
  }
  requestAnimationFrame(frame);

  // A real mouse hides the virtual cursor.
  addEventListener('mousemove', e => { if (e.isTrusted && !st.drag) { cursorEl.classList.remove('on'); st.x = e.clientX; st.y = e.clientY; placeCursor(); } }, true);

  // Keyboard on the OSK: let a physical keyboard type too.
  addEventListener('keydown', e => {
    if (st.overlay !== 'osk' || !e.isTrusted) return;
    if (e.key.length === 1 && !e.ctrlKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); oskKey(e.key === ' ' ? '{space}' : e.key); }
    else if (e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); oskKey('{bksp}'); }
    else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); oskSubmit(); }
    else if (e.key === 'Escape') { e.preventDefault(); closeOverlay(); }
  }, true);

  // Clicks with a real mouse inside our overlays.
  root.addEventListener('click', e => {
    const el = e.target.closest('[data-nav]');
    if (el) { setFocus(el); activateFocused(); }
    else if (e.target.classList.contains('ov')) closeOverlay();
  });

  placeCursor();
  if (FOCUS_MODE) requestAnimationFrame(focusDefault);

  // Hooks for the extension's own pages and for tests.
  window.CB = { openAddress, toast, press, release, state: st, focusDefault, setFocus };
})();
