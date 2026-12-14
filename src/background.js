// Fetches RaidLoot pages for the content script (content scripts can't make cross-site requests themselves).
browser.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== 'fetch') return undefined;
  let url;
  try { url = new URL(msg.url); } catch (e) { return Promise.resolve({ error: 'bad url' }); }
  if (url.protocol !== 'https:' || !/^(www\.)?raidloot\.com$/.test(url.hostname)) {
    return Promise.resolve({ error: 'Only raidloot.com may be fetched' });
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  return fetch(url.href, { signal: ctl.signal, credentials: 'omit' })
    .then(async (r) => ({ ok: r.ok, status: r.status, text: await r.text() }))
    .catch((e) => ({ error: String(e) }))
    .finally(() => clearTimeout(timer));
});

// Toolbar button: turn Loot check on/off on the OpenDKP tab you're looking at.
browser.action.onClicked.addListener((tab) => {
  if (tab && tab.id != null) browser.tabs.sendMessage(tab.id, { type: 'toggle' }).catch(() => {});
});
