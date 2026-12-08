// Minimal stand-in for the WebExtension API so the controller can run in a plain test page.
window.__sent = [];
window.__pad = { pressed: {}, lx: 0, ly: 0, rx: 0, ry: 0 };
window.__cbTestPad = () => window.__pad;
const store = {};
window.browser = {
  runtime: { sendMessage: async m => { window.__sent.push(m); return m.cmd === 'zoom' ? 1.1 : null; }, getURL: p => p },
  storage: { local: { get: async k => ({ [k]: store[k] }), set: async o => Object.assign(store, o) }, onChanged: { addListener() {} } },
};
