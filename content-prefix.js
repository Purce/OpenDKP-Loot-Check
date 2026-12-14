// Built from opendkp-raidloot-rank.user.js — the userscript body runs unchanged on top of these shims.
(async () => {
  'use strict';
  const store = await browser.storage.local.get(null);
  const GM_getValue = (k, d) => (store[k] !== undefined ? store[k] : d);
  const GM_setValue = (k, v) => { store[k] = v; browser.storage.local.set({ [k]: v }); };
  const GM_addStyle = (css) => {
    const s = document.createElement('style');
    s.textContent = css;
    (document.head || document.documentElement).appendChild(s);
  };
  // Tampermonkey menu command -> the add-on's toolbar button (background.js sends {type:'toggle'}).
  const GM_registerMenuCommand = (label, fn) => {
    browser.runtime.onMessage.addListener((m) => { if (m && m.type === 'toggle') fn(); });
  };
  const GM_xmlhttpRequest = (o) => {
    browser.runtime.sendMessage({ type: 'fetch', url: o.url }).then(
      (r) => (r && !r.error ? o.onload({ status: r.status, responseText: r.text }) : (o.onerror && o.onerror())),
      () => o.onerror && o.onerror(),
    );
  };

