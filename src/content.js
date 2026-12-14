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
  const GM_xmlhttpRequest = (o) => {
    browser.runtime.sendMessage({ type: 'fetch', url: o.url }).then(
      (r) => (r && !r.error ? o.onload({ status: r.status, responseText: r.text }) : (o.onerror && o.onerror())),
      () => o.onerror && o.onerror(),
    );
  };


(function () {
  'use strict';

  // ---------------------------------------------------------------- constants
  const RL = 'https://raidloot.com';
  const CLASSES = {
    Bard: 'BRD', Beastlord: 'BST', Berserker: 'BER', Cleric: 'CLR', Druid: 'DRU',
    Enchanter: 'ENC', Mage: 'MAG', Monk: 'MNK', Necro: 'NEC', Paladin: 'PAL',
    Ranger: 'RNG', Rogue: 'ROG', ShadowKnight: 'SHD', Shaman: 'SHM', Warrior: 'WAR', Wizard: 'WIZ',
  };
  const ERAS = ['TOB', 'LS', 'NoS', 'ToL', 'CoV', 'ToV', 'TBL', 'RoS', 'EoK', 'TBM', 'TDS', 'CoF', 'RoF', 'VoA',
    'HoT', 'UF', 'SoD', 'SoF', 'TBS', 'TSS', 'PoR', 'DoD', 'DoN', 'OoW', 'GoD', 'LDoN', 'PoP', 'SoL', 'SoV'];
  const ORDERS = ["HP","AC","Mana","End","1AC=15HP","1AC=10HP","1AC=5HP","1HDex=4AC=40HP","1HAgi=4AC=40HP","Regen","ManaRegen","EndRegen","Haste","Purity","Luck","Heroics","HSta","HStr","HAgi","HDex","HInt","HWis","HCha","Sta","Str","Agi","Dex","Int","Wis","Cha","Resists","Corrupt","ExtraDmg","SkillMod","Attack","Clairvoyance","HealAmt","SpellDmg","WeaponRatio","WeaponDamage","WeaponDelay","WeaponRange","BackstabDmg","Proc: Slow","Proc: Snare","Proc: Debuff","Proc: Rune","Proc: Stun","Proc: Lifetap","Proc: Heal","Proc: Recourse","Proc: Damage","Proc: Summon Pet","Worn: Skill Proc Slow","Worn: Skill Proc Cripple","Worn: Other","Worn: Critical Hit","Worn: Sharpshooting","Worn: Double Attack","Worn: Parry / Block","Worn: Dodge","Worn: Aggro Multiplier","Click: Any","Focus: Other","Focus: Increase Damage","Focus: Increase Healing","Focus: Increase Duration","Focus: Decrease Mana Cost","Focus: Increase Haste","Focus: Increase Pet Power","Bard: All"];

  const PAGE_SIZE = 50;  // RaidLoot results per page
  const MAX_PAGES = 4;   // look at most 200 items deep

  const DEFAULTS = {
    era: 'HoT',                // compare against "<era> and older"
    prestige: 'Include',
    matchWeaponType: true,     // compare 1H vs 1H, 2H vs 2H, shields vs shields
    autoAuctions: true,        // look up new auction tabs automatically
    hideUnusable: false,       // hide auction chips none of your classes can use
    chars: [{ cls: 'ShadowKnight', order: '1HAgi=4AC=40HP' }],
  };

  // ---------------------------------------------------------------- settings
  function loadSettings() {
    try { return Object.assign({}, DEFAULTS, JSON.parse(GM_getValue('settings', '{}'))); }
    catch (e) { return JSON.parse(JSON.stringify(DEFAULTS)); }
  }
  let S = loadSettings();
  const saveSettings = () => GM_setValue('settings', JSON.stringify(S));

  // ---------------------------------------------------------------- helpers
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => String(s || '').toLowerCase().replace(/[`’‘´]/g, "'").replace(/\s+/g, ' ').trim();
  const eraSource = () => S.era + ' and older';
  // OpenDKP decorates auction names: "Tpain - 55 Xaendar's Brain x 1" -> "Xaendar's Brain"
  const cleanName = (s) => String(s || '').replace(/\s+/g, ' ').trim()
    .replace(/^[A-Za-z]+\s*-\s*\d+\s+/, '')   // "<bidder> - <bid> " prefix
    .replace(/\s*[x×]\s*\d+$/i, '')            // " x <qty>" suffix
    .trim();

  function searchPath(params) {
    const base = { name: '', class: '', slot: '', type: '', augslot: '', level: '', source: '', prestige: 'Include', order: 'HP', view: 'Table' };
    return '/items?' + new URLSearchParams(Object.assign(base, params)).toString();
  }

  const cache = new Map(); // url -> Promise<Document>, lives for the page session
  function getDoc(path) {
    const url = RL + path;
    if (cache.has(url)) return cache.get(url);
    const p = new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET', url, timeout: 20000,
        onload: (r) => (r.status >= 200 && r.status < 300)
          ? resolve(new DOMParser().parseFromString(r.responseText, 'text/html'))
          : reject(new Error('RaidLoot returned HTTP ' + r.status)),
        onerror: () => reject(new Error('Could not reach RaidLoot')),
        ontimeout: () => reject(new Error('RaidLoot timed out')),
      });
    });
    cache.set(url, p);
    p.catch(() => cache.delete(url));
    return p;
  }

  // ---------------------------------------------------------------- RaidLoot parsing
  function parseTable(doc) {
    const table = doc.querySelector('table');
    if (!table || !table.querySelector('tr.link')) {
      // RaidLoot shows a single item card instead of a table when a search has exactly one hit.
      const card = doc.querySelector('div.item[data-id]');
      if (!card) return { headers: [], rows: [] };
      const id = card.getAttribute('data-id');
      return {
        headers: [],
        rows: [{
          id, name: card.querySelector('.itemname')?.textContent.trim() || '', href: RL + '/items/' + id, pct: 100,
          icon: card.querySelector('img.itemicon')?.getAttribute('src') || '',
          cells: { Source: card.querySelector('.itemdrop')?.textContent.trim() || '' }, det: card,
        }],
      };
    }
    const headers = [...table.querySelectorAll('tr th')].map((th) => th.textContent.trim());
    const rows = [...table.querySelectorAll('tr.link')].map((tr) => {
      const tds = [...tr.children];
      const a = tr.querySelector('td.itemname a');
      const bar = tr.querySelector('.bar');
      const cells = {};
      headers.forEach((h, i) => { if (tds[i]) cells[h] = tds[i].textContent.replace(/\s+/g, ' ').trim(); });
      const next = tr.nextElementSibling;
      return {
        id: (tr.id.match(/\d+/) || [])[0],
        name: a ? a.textContent.trim() : '',
        href: a ? RL + a.getAttribute('href') : '',
        pct: bar ? parseInt((bar.getAttribute('title') || '').match(/(\d+)%/)?.[1] || '', 10) : null,
        icon: tr.querySelector('img')?.getAttribute('src') || '',
        cells,
        det: next && next.classList.contains('details') ? next : null,
      };
    });
    return { headers, rows };
  }

  function labelVal(det, label) {
    const l = [...det.querySelectorAll('label')].find((x) => x.textContent.trim() === label);
    if (!l) return '';
    let s = '', n = l.nextSibling;
    while (n && n.nodeName !== 'BR' && n.nodeName !== 'LABEL') { s += n.textContent; n = n.nextSibling; }
    return s.replace(/\s+/g, ' ').trim();
  }

  function parseInfo(row) {
    const det = row.det;
    const info = { slot: '', type: '', classes: '', level: '', flags: [], stats: '', effects: [], source: row.cells.Source || '' };
    if (!det) return info;
    const up = det.querySelector('a[href*="upgrade="]');
    if (up) {
      const p = new URLSearchParams(up.getAttribute('href').split('?')[1] || '');
      info.slot = p.get('slot') || '';
      info.type = p.get('type') || '';
    }
    if (!info.slot) info.slot = (labelVal(det, 'Slot:').split(/[ ,]+/)[0] || '');
    info.classes = labelVal(det, 'Class:');
    const lvl = [...det.querySelectorAll('label')].map((l) => l.textContent).find((t) => /Required level/.test(t));
    info.level = lvl ? (lvl.match(/\d+/) || [''])[0] : '';
    info.flags = [...det.querySelectorAll('.itemflag')].map((f) => f.textContent.trim()).filter((f) => f !== 'MAGIC');

    const base = [];
    const first = (sel) => det.querySelector(sel)?.textContent.trim();
    [['AC', '.ac'], ['HP', '.hp'], ['Mana', '.mana'], ['End', '.end'], ['Atk', '.atk']].forEach(([k, sel]) => {
      const v = first(sel); if (v) base.push(k + ' ' + v);
    });
    const heroics = [];
    det.querySelectorAll('label').forEach((l) => {
      const m = l.textContent.trim().match(/^(STA|STR|AGI|DEX|WIS|INT|CHA):$/);
      if (!m) return;
      let n = l.nextSibling; let h = null;
      while (n && n.nodeName !== 'LABEL' && n.nodeName !== 'BR') {
        if (n.nodeType === 1 && n.classList.contains('heroic')) h = n.textContent.replace(/[+\s]/g, '');
        n = n.nextSibling;
      }
      if (h) heroics.push('H' + m[1][0] + m[1].slice(1).toLowerCase() + ' ' + h);
    });
    info.stats = base.join(' · ') + (heroics.length ? '  |  ' + heroics.join(' ') : '');
    ['Worn Effect:', 'Focus Effect:', 'Click Effect:', 'Combat Effect:', 'Proc Effect:'].forEach((lab) => {
      const v = labelVal(det, lab);
      if (v) info.effects.push(lab.replace(' Effect:', '') + ': ' + v.replace(/\s*\(.*$/, ''));
    });
    return info;
  }

  function canUse(classesStr, cls) {
    const s = String(classesStr || '').toUpperCase();
    if (!s) return null; // unknown
    const abbr = CLASSES[cls];
    if (/^ALL\b/.test(s)) return /EXCEPT/.test(s) ? !s.includes(abbr) : true;
    return s.split(/[^A-Z]+/).includes(abbr);
  }

  async function findItem(name) {
    let rows = parseTable(await getDoc(searchPath({ name, source: eraSource() }))).rows;
    let exact = rows.filter((r) => norm(r.name) === norm(name));
    let outOfEra = false;
    if (!exact.length) {
      const all = parseTable(await getDoc(searchPath({ name }))).rows;
      exact = all.filter((r) => norm(r.name) === norm(name));
      outOfEra = exact.length > 0;
      if (!exact.length) rows = rows.length ? rows : all;
    }
    const seen = new Set();
    exact = exact.filter((r) => !seen.has(r.id) && seen.add(r.id));
    return { exact, partial: exact.length ? [] : rows.slice(0, 12), outOfEra };
  }

  async function rankFor(item, ch) {
    const info = item.info;
    const usable = canUse(info.classes, ch.cls);
    if (usable === false) return { ch, usable: false };
    if (!info.slot) return { ch, error: 'No equip slot' };
    const type = S.matchWeaponType && /^(Weapon|Shield)/.test(info.type) ? info.type : '';
    const path = searchPath({ class: ch.cls, slot: info.slot, type, source: eraSource(), prestige: S.prestige, order: ch.order });
    // RaidLoot pages 50 results at a time (&page=1 is 51-100). Keep paging until the item turns up.
    const first = parseTable(await getDoc(path));
    const headers = first.headers, rows = first.rows.slice();
    let more = rows.length === PAGE_SIZE;
    for (let page = 1; more && page < MAX_PAGES && !rows.some((r) => r.id === item.id); page++) {
      const next = parseTable(await getDoc(path + '&page=' + page)).rows;
      rows.push(...next);
      more = next.length === PAGE_SIZE;
    }
    return { ch, usable: true, path, headers, rows, more, idx: rows.findIndex((r) => r.id === item.id), type };
  }

  // ---------------------------------------------------------------- UI
  GM_addStyle(`
    #odr-toggle{position:fixed;right:16px;bottom:16px;z-index:2147483000;background:#2d6cdf;color:#fff;border:0;border-radius:20px;padding:8px 14px;font:600 13px system-ui,sans-serif;cursor:pointer;box-shadow:0 2px 8px #0008}
    #odr-panel{position:fixed;right:16px;top:64px;bottom:64px;width:520px;max-width:calc(100vw - 32px);z-index:2147483000;background:#1b2129;color:#e3e7ec;border:1px solid #3a4452;border-radius:10px;box-shadow:0 6px 24px #000a;font:13px/1.4 system-ui,sans-serif;display:none;flex-direction:column}
    #odr-panel.open{display:flex}
    #odr-panel *{box-sizing:border-box}
    #odr-panel a{color:#7fb3ff;text-decoration:none} #odr-panel a:hover{text-decoration:underline}
    .odr-head{display:flex;align-items:center;gap:6px;padding:8px 10px;border-bottom:1px solid #3a4452}
    .odr-head b{flex:1;font-size:14px}
    .odr-iconbtn{background:none;border:1px solid #3a4452;color:#e3e7ec;border-radius:6px;padding:2px 8px;cursor:pointer}
    .odr-search{display:flex;gap:6px;padding:8px 10px}
    .odr-search input{flex:1;background:#0f1318;color:#e3e7ec;border:1px solid #3a4452;border-radius:6px;padding:6px 8px}
    .odr-search button,.odr-set button{background:#2d6cdf;color:#fff;border:0;border-radius:6px;padding:6px 10px;cursor:pointer}
    .odr-chips{padding:0 10px 6px;display:flex;flex-wrap:wrap;gap:4px;max-height:30vh;overflow:auto}
    .odr-chiphead{width:100%}
    .odr-chip.odr-c-good{border-color:#2f9e52}.odr-chip.odr-c-good b{color:#5fd68a}
    .odr-chip.odr-c-ok{border-color:#b08d1e}.odr-chip.odr-c-ok b{color:#f0c36b}
    .odr-chip.odr-c-no{opacity:.55}.odr-chip.odr-c-no b{color:#ff8a80}
    .odr-chip.odr-c-ignored{opacity:.45}.odr-chip.odr-c-ignored b{color:#9aa6b2}
    .odr-chip.odr-c-pending b,.odr-chip.odr-c-meh b,.odr-chip.odr-c-unknown b{color:#9aa6b2}
    .odr-btn.odr-c-good{color:#2f9e52;font-weight:700}.odr-btn.odr-c-ok{color:#b08d1e;font-weight:700}.odr-btn.odr-c-no{color:#c0504d}
    .odr-chip{background:#26303b;border:1px solid #3a4452;border-radius:12px;padding:2px 9px;cursor:pointer;font-size:12px}
    .odr-chip:hover{background:#33404e}
    .odr-body{overflow:auto;padding:4px 10px 12px;flex:1}
    .odr-set{padding:8px 10px;border-bottom:1px solid #3a4452;display:none;gap:6px;flex-direction:column}
    .odr-set.open{display:flex}
    .odr-set select{background:#0f1318;color:#e3e7ec;border:1px solid #3a4452;border-radius:5px;padding:3px}
    .odr-set .row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
    .odr-card{border:1px solid #3a4452;border-radius:8px;padding:8px 10px;margin:8px 0;background:#212a34}
    .odr-title{display:flex;align-items:center;gap:6px;font-size:14px;font-weight:600}
    .odr-title img{width:24px;height:24px}
    .odr-muted{color:#9aa6b2;font-size:12px}
    .odr-warn{color:#f0c36b;font-size:12px}
    .odr-err{color:#ff8a80}
    .odr-rank{margin-top:8px;padding-top:6px;border-top:1px dashed #3a4452}
    .odr-badge{display:inline-block;border-radius:10px;padding:1px 8px;font-weight:700;font-size:12px;margin:0 4px}
    .odr-good{background:#1f7a3a;color:#fff}.odr-ok{background:#8a6d12;color:#fff}.odr-meh{background:#4a5562;color:#fff}.odr-no{background:#7a2a2a;color:#fff}
    .odr-tbl{width:100%;border-collapse:collapse;margin-top:4px;font-size:11.5px}
    .odr-tbl th,.odr-tbl td{padding:2px 4px;text-align:right;border-bottom:1px solid #2c3540;white-space:nowrap}
    .odr-tbl th:nth-child(2),.odr-tbl td:nth-child(2){text-align:left;white-space:normal}
    .odr-tbl tr.me td{background:#2f5a2c;font-weight:700}
    .odr-tbl tr.gap td{text-align:center;color:#6c7886}
    #odr-panel table,#odr-panel tr,#odr-panel td,#odr-panel th{background:transparent!important;color:inherit!important;opacity:1!important;border-color:#2c3540!important;height:auto!important;font-size:11.5px!important}
    #odr-panel .odr-tbl tr.me td{background:#2f5a2c!important}
    #odr-panel button{width:auto!important;height:auto!important;margin:0!important;font:inherit!important;text-transform:none!important;line-height:1.3!important;min-width:0!important}
    #odr-panel input,#odr-panel select{height:auto!important;font:inherit!important;margin:0!important;width:auto}
    #odr-panel .odr-search input{flex:1!important}
    .odr-btn{display:inline-block;margin-left:4px;cursor:pointer;font-size:12px;opacity:.75;user-select:none}
    .odr-btn:hover{opacity:1}
  `);

  const toggle = document.createElement('button');
  toggle.id = 'odr-toggle';
  toggle.textContent = '⚖ Loot check';
  const panel = document.createElement('div');
  panel.id = 'odr-panel';
  panel.innerHTML = `
    <div class="odr-head"><b>Loot check · RaidLoot</b>
      <button class="odr-iconbtn" data-act="settings" title="Settings">⚙</button>
      <button class="odr-iconbtn" data-act="close" title="Close">✕</button></div>
    <div class="odr-set"></div>
    <div class="odr-search"><input placeholder="Item name (or select text + Alt+L)"><button data-act="go">Check</button></div>
    <div class="odr-chips"></div>
    <div class="odr-body"><div class="odr-muted">Click 🔍 next to an auction or item name, select an item name and press Alt+L, or type a name above.</div></div>`;
  document.body.append(toggle, panel);
  const input = panel.querySelector('input');
  const body = panel.querySelector('.odr-body');
  const chips = panel.querySelector('.odr-chips');
  const setBox = panel.querySelector('.odr-set');

  const openPanel = () => panel.classList.add('open');
  toggle.addEventListener('click', () => panel.classList.toggle('open'));

  function renderSettings() {
    const opt = (list, cur) => list.map((v) => `<option ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');
    setBox.innerHTML = `
      <div class="row">Compare against <select data-k="era">${opt(ERAS, S.era)}</select> and older ·
        Prestige <select data-k="prestige">${opt(['Include', 'Exclude'], S.prestige)}</select></div>
      <div class="row"><label><input type="checkbox" data-k="matchWeaponType" ${S.matchWeaponType ? 'checked' : ''}> Compare weapons/shields only against the same type</label></div>
      <div class="row"><label><input type="checkbox" data-k="autoAuctions" ${S.autoAuctions ? 'checked' : ''}> Check new auctions automatically</label></div>
      <div class="row"><label><input type="checkbox" data-k="hideUnusable" ${S.hideUnusable ? 'checked' : ''}> Hide auctions none of my classes can use, and Dream Fragments</label></div>
      <div class="odr-muted">Classes to rank for (one per character you bid with):</div>
      ${S.chars.map((c, i) => `<div class="row">
        <select data-ci="${i}" data-ck="cls">${opt(Object.keys(CLASSES), c.cls)}</select>
        sorted by <select data-ci="${i}" data-ck="order">${opt(ORDERS.includes(c.order) ? ORDERS : [c.order, ...ORDERS], c.order)}</select>
        <button data-act="delchar" data-ci="${i}" title="Remove">✕</button></div>`).join('')}
      <div class="row"><button data-act="addchar">+ Add class</button></div>`;
  }

  setBox.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.k) S[t.dataset.k] = t.type === 'checkbox' ? t.checked : t.value;
    if (t.dataset.ci != null && t.dataset.ck) S.chars[+t.dataset.ci][t.dataset.ck] = t.value;
    saveSettings();
    if (t.dataset.k === 'hideUnusable') { renderAuctions(); return; }
    resetChecks();
    if (lastName) lookup(lastName);
  });

  panel.addEventListener('click', (e) => {
    const t = e.target.closest('[data-act],[data-name]');
    if (!t) return;
    if (t.dataset.name) { lookup(t.dataset.name); return; }
    const act = t.dataset.act;
    if (act === 'close') panel.classList.remove('open');
    else if (act === 'settings') { renderSettings(); setBox.classList.toggle('open'); }
    else if (act === 'go') lookup(input.value);
    else if (act === 'addchar') { S.chars.push({ cls: 'Warrior', order: '1AC=10HP' }); saveSettings(); renderSettings(); }
    else if (act === 'delchar') { S.chars.splice(+t.dataset.ci, 1); saveSettings(); renderSettings(); resetChecks(); if (lastName) lookup(lastName); }
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') lookup(input.value); });

  document.addEventListener('keydown', (e) => {
    if (e.altKey && (e.key === 'l' || e.key === 'L')) {
      const sel = String(window.getSelection() || '').trim();
      if (sel) { e.preventDefault(); lookup(sel); } else { openPanel(); input.focus(); }
    }
  });

  // ---------------------------------------------------------------- rendering
  const STAT_SKIP = new Set(['Icon', 'Name', 'Type', 'Score', 'Source']);

  function rankHtml(r, item) {
    const head = `<b>${esc(r.ch.cls)}</b> <span class="odr-muted">(${esc(r.ch.order)})</span>`;
    if (r.error) return `<div class="odr-rank">${head} <span class="odr-err">${esc(r.error)}</span></div>`;
    if (!r.usable) return `<div class="odr-rank">${head} <span class="odr-badge odr-no">can't use</span></div>`;
    const full = RL + r.path;
    let badge;
    if (r.idx >= 0) {
      const cls = r.idx < 3 ? 'odr-good' : r.idx < 10 ? 'odr-ok' : 'odr-meh';
      const pct = r.rows[r.idx].pct;
      badge = `<span class="odr-badge ${cls}">#${r.idx + 1} of ${r.rows.length}${r.more ? '+' : ''}</span>` +
        (pct != null ? `<span class="odr-muted">${pct}% of best</span>` : '');
    } else {
      const why = r.more ? `not in top ${r.rows.length}` : (item.outOfEra ? 'outside this era' : (S.prestige === 'Exclude' && item.info.flags.includes('PRESTIGE') ? 'prestige excluded' : 'not in list'));
      badge = `<span class="odr-badge odr-no">${why}</span>`;
    }
    const statCols = r.headers.filter((h) => !STAT_SKIP.has(h));
    const show = new Set();
    for (let i = 0; i < Math.min(3, r.rows.length); i++) show.add(i);
    if (r.idx >= 0) for (let i = r.idx - 2; i <= r.idx + 2; i++) if (i >= 0 && i < r.rows.length) show.add(i);
    const idxs = [...show].sort((a, b) => a - b);
    let rowsHtml = '', prev = -1;
    idxs.forEach((i) => {
      if (i > prev + 1) rowsHtml += `<tr class="gap"><td colspan="${statCols.length + 3}">…</td></tr>`;
      const row = r.rows[i];
      rowsHtml += `<tr class="${i === r.idx ? 'me' : ''}"><td>${i + 1}</td><td><a href="${esc(row.href)}" target="_blank">${esc(row.name)}</a></td>` +
        `<td>${row.pct != null ? row.pct + '%' : ''}</td>${statCols.map((h) => `<td>${esc(row.cells[h] || '')}</td>`).join('')}</tr>`;
      prev = i;
    });
    const typeNote = r.type ? ` · ${esc(r.type.replace(/_/g, ' '))} only` : '';
    return `<div class="odr-rank">${head}${badge} · <a href="${esc(full)}" target="_blank">full list</a><span class="odr-muted">${typeNote}</span>
      ${idxs.length ? `<table class="odr-tbl"><tr><th>#</th><th>Item</th><th>Score</th>${statCols.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>${rowsHtml}</table>` : ''}</div>`;
  }

  function cardHtml(item, ranks) {
    const i = item.info;
    const meta = [i.slot, i.type && i.type !== 'Armor' ? i.type.replace(/_/g, ' ') : '', i.level ? 'Lvl ' + i.level : ''].filter(Boolean).join(' · ');
    return `<div class="odr-card">
      <div class="odr-title">${item.icon ? `<img src="${esc(item.icon.startsWith('//') ? 'https:' + item.icon : item.icon)}">` : ''}
        <a href="${esc(item.href)}" target="_blank">${esc(item.name)}</a> <span class="odr-muted">${esc(meta)}</span></div>
      ${item.outOfEra ? `<div class="odr-warn">⚠ Not found in ${esc(eraSource())} — this item is from a later expansion.</div>` : ''}
      <div class="odr-muted">${esc(i.flags.join(' '))}${i.classes ? ' · ' + esc(i.classes) : ''}</div>
      <div class="odr-muted">${esc(i.source)}</div>
      <div>${esc(i.stats)}</div>
      ${i.effects.length ? `<div class="odr-muted">${i.effects.map(esc).join('<br>')}</div>` : ''}
      ${ranks.map((r) => rankHtml(r, item)).join('')}
    </div>`;
  }

  // ---------------------------------------------------------------- local rules (no RaidLoot calls)
  // HoT armor quest Remnants: "<Tier> Remnant of <Slot word>". Tier order lowest -> highest.
  const REMNANT_TIERS = [
    ['Abstruse', 'Group T1'], ['Recondite', 'Group T2'], ['Ambiguous', 'Group T3'], ['Lucid', 'Group T4'],
    ['Enigmatic', 'Raid T1'], ['Esoteric', 'Raid T2'], ['Obscure', 'Raid T3'], ['Perspicuous', 'Raid T4'],
  ];
  const REMNANT_SLOTS = { Truth: 'Wrist', Greed: 'Hands', Survival: 'Feet', Knowledge: 'Head', Devotion: 'Arms', Fear: 'Legs', Desire: 'Chest' };
  const REMNANT_RE = new RegExp(`^(${REMNANT_TIERS.map((t) => t[0]).join('|')}) Remnant of (${Object.keys(REMNANT_SLOTS).join('|')})$`, 'i');

  function localKind(name) {
    if (/\bDream Fragment$/i.test(name)) return { type: 'dream' };
    const m = String(name).match(REMNANT_RE);
    if (m) {
      const tier = REMNANT_TIERS.findIndex((t) => t[0].toLowerCase() === m[1].toLowerCase());
      const word = Object.keys(REMNANT_SLOTS).find((k) => k.toLowerCase() === m[2].toLowerCase());
      return { type: 'remnant', tier, tierWord: REMNANT_TIERS[tier][0], tierLabel: REMNANT_TIERS[tier][1], slot: REMNANT_SLOTS[word] };
    }
    return null;
  }

  // Highest-tier Remnant per slot among the open auctions is the one worth bidding on.
  function remnantSummary(name, kind) {
    const bestTier = Math.max(...currentAuctions.map(localKind).filter((k) => k && k.type === 'remnant' && k.slot === kind.slot).map((k) => k.tier), kind.tier);
    return kind.tier === bestTier
      ? { state: 'good', label: `★ ${kind.slot}`, cls: `${kind.tierLabel} — best ${kind.slot} Remnant open` }
      : { state: 'meh', label: `${kind.slot} ↓`, cls: `${kind.tierLabel} — a higher ${kind.slot} Remnant is open` };
  }
  function localSummary(name) {
    const k = localKind(name);
    if (!k) return null;
    if (k.type === 'dream') return { state: 'ignored', label: 'spell', cls: 'Spell hand-in — ignored' };
    return remnantSummary(name, k);
  }

  function localCardHtml(name, k) {
    if (k.type === 'dream') {
      return `<div class="odr-card"><div class="odr-title">${esc(name)}</div><div class="odr-muted">Spell hand-in item — ignored, not looked up.</div></div>`;
    }
    const others = currentAuctions.map((n) => ({ n, k: localKind(n) }))
      .filter((o) => o.k && o.k.type === 'remnant' && o.k.slot === k.slot && norm(o.n) !== norm(name))
      .sort((a, b) => b.k.tier - a.k.tier);
    const s = remnantSummary(name, k);
    const setLinks = S.chars.map((ch) => `<a href="${esc(RL + searchPath({ name: k.tierWord, class: ch.cls, slot: k.slot, source: eraSource() }))}" target="_blank">${esc(ch.cls)} ${esc(k.slot)} piece</a>`).join(' · ');
    return `<div class="odr-card">
      <div class="odr-title">${esc(name)} <span class="odr-muted">${esc(k.slot)} · ${esc(k.tierLabel)} armor</span></div>
      <div class="odr-muted">Armor quest Remnant (tier ${k.tier + 1} of ${REMNANT_TIERS.length}) — worked out locally, no RaidLoot lookup.</div>
      <div class="odr-rank"><span class="odr-badge ${s.state === 'good' ? 'odr-good' : 'odr-meh'}">${s.state === 'good' ? 'Best ' + esc(k.slot) + ' Remnant open' : 'Higher ' + esc(k.slot) + ' Remnant open'}</span></div>
      ${others.length ? `<div class="odr-muted" style="margin-top:4px">Other ${esc(k.slot)} Remnants open: ${others.map((o) => `<span class="odr-chip" data-name="${esc(o.n)}">${esc(o.n)} (${esc(o.k.tierLabel)})</span>`).join(' ')}</div>` : ''}
      <div class="odr-muted" style="margin-top:4px">See the armor it makes: ${setLinks}</div>
    </div>`;
  }

  // ---------------------------------------------------------------- evaluation (shared by panel + auction chips)
  const evals = new Map();     // norm(name) -> Promise<{exact, partial, outOfEra, items:[{item, ranks}]}>
  const summaries = new Map(); // norm(name) -> {state, label}
  function evaluate(name) {
    const key = norm(name);
    if (evals.has(key)) return evals.get(key);
    const p = (async () => {
      const f = await findItem(name);
      const items = await Promise.all(f.exact.slice(0, 3).map(async (item) => {
        item.info = parseInfo(item);
        item.outOfEra = f.outOfEra;
        const ranks = await Promise.all(S.chars.map((ch) => rankFor(item, ch).catch((e) => ({ ch, error: e.message }))));
        return { item, ranks };
      }));
      return Object.assign({}, f, { items });
    })();
    evals.set(key, p);
    p.catch(() => evals.delete(key));
    return p;
  }

  // Best result across all your classes: 'good' | 'ok' | 'meh' | 'no' (nobody can use) | 'unknown'
  function summarize(ev) {
    if (!ev.items.length) return { state: 'unknown', label: '?' };
    let best = null, anyUsable = false, anyError = false;
    ev.items.forEach(({ ranks }) => ranks.forEach((r) => {
      if (r.error) { anyError = true; return; }
      if (!r.usable) return;
      anyUsable = true;
      if (r.idx >= 0 && (!best || r.idx < best.idx)) best = { idx: r.idx, cls: r.ch.cls };
    }));
    if (!anyUsable) return anyError ? { state: 'unknown', label: '?' } : { state: 'no', label: '✗' };
    if (!best) return { state: 'meh', label: '—' };
    return { state: best.idx < 3 ? 'good' : best.idx < 10 ? 'ok' : 'meh', label: '#' + (best.idx + 1), cls: best.cls };
  }

  // Background checks, two at a time, so a loot dump doesn't hammer RaidLoot.
  const bgQueue = [];
  let bgActive = 0;
  function bgCheck(name) {
    const key = norm(name);
    if (summaries.has(key)) return;
    summaries.set(key, { state: 'pending', label: '…' });
    bgQueue.push(name);
    pumpBg();
  }
  function pumpBg() {
    while (bgActive < 2 && bgQueue.length) {
      const name = bgQueue.shift();
      bgActive++;
      evaluate(name)
        .then((ev) => summaries.set(norm(name), summarize(ev)))
        .catch(() => summaries.set(norm(name), { state: 'unknown', label: '?' }))
        .finally(() => { bgActive--; renderAuctions(); pumpBg(); });
    }
  }

  let seq = 0, lastName = '';
  async function lookup(name) {
    name = cleanName(name);
    if (!name) return;
    lastName = name;
    openPanel();
    input.value = name;
    const my = ++seq;
    const local = localKind(name);
    if (local) { body.innerHTML = localCardHtml(name, local); return; }
    body.innerHTML = `<div class="odr-muted">Looking up “${esc(name)}” on RaidLoot…</div>`;
    try {
      const ev = await evaluate(name);
      if (my !== seq) return;
      summaries.set(norm(name), summarize(ev));
      renderAuctions();
      if (!ev.items.length) {
        body.innerHTML = `<div class="odr-warn">No exact match for “${esc(name)}”.</div>` +
          (ev.partial.length ? `<div class="odr-muted" style="margin:6px 0">Did you mean:</div><div style="display:flex;flex-wrap:wrap;gap:4px">${ev.partial.map((r) => `<span class="odr-chip" data-name="${esc(r.name)}">${esc(r.name)}</span>`).join('')}</div>` : '');
        return;
      }
      body.innerHTML = (ev.items.length > 1 ? `<div class="odr-muted">${ev.items.length} items share this name.</div>` : '') +
        ev.items.map(({ item, ranks }) => cardHtml(item, ranks)).join('');
    } catch (e) {
      if (my === seq) body.innerHTML = `<div class="odr-err">${esc(e.message)}</div>`;
    }
  }

  function resetChecks() {
    evals.clear();
    summaries.clear();
    bgQueue.length = 0;
    currentAuctions.forEach((n) => { if (S.autoAuctions && !localKind(n)) bgCheck(n); });
    renderAuctions();
  }

  // ---------------------------------------------------------------- page hooks
  function addBtn(host, getName) {
    if (host.querySelector(':scope > .odr-btn')) return;
    const b = document.createElement('span');
    b.className = 'odr-btn';
    b.title = 'Check on RaidLoot';
    b.textContent = '🔍';
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); lookup(getName()); });
    host.appendChild(b);
  }
  const textWithout = (el, sel) => {
    const c = el.cloneNode(true);
    c.querySelectorAll(sel).forEach((n) => n.remove());
    return c.textContent.replace(/\s+/g, ' ').trim();
  };

  function auctionName(tab) {
    // Auction tab header: progress bar (with high bidder inside) then the item name.
    return cleanName(textWithout(tab, '.p-progressbar, [role=progressbar], .odr-btn'));
  }

  let currentAuctions = [];
  let auctionTabs = [];   // [{tab, name}]
  let shownAutoFirst = false;

  function renderAuctions() {
    // Chips in the panel: A–Z, coloured by your best rank, optionally hiding items nobody can use.
    const sorted = [...new Set(currentAuctions)].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    let hidden = 0;
    const summaryOf = (n) => localSummary(n) || summaries.get(norm(n));
    const html = sorted.map((n) => {
      const s = summaryOf(n) || { state: 'idle', label: '' };
      if (S.hideUnusable && (s.state === 'no' || s.state === 'ignored')) { hidden++; return ''; }
      return `<span class="odr-chip odr-c-${s.state}" data-name="${esc(n)}" title="${esc(s.cls ? 'Best: ' + s.cls : '')}">${esc(n)}${s.label ? ` <b>${esc(s.label)}</b>` : ''}</span>`;
    }).join('');
    const out = sorted.length
      ? `<div class="odr-muted odr-chiphead">Open auctions (${sorted.length}, A–Z)${hidden ? ` · ${hidden} hidden` : ''}</div>${html}`
      : '';
    if (chips.innerHTML !== out) chips.innerHTML = out;

    // Badge on each OpenDKP auction tab's 🔍 so you can see the verdict without opening the panel.
    auctionTabs.forEach(({ tab, name }) => {
      const b = tab.querySelector(':scope > .odr-btn');
      if (!b) return;
      const s = summaryOf(name);
      const txt = '🔍' + (s && s.label ? ' ' + s.label : '');
      if (b.textContent !== txt) b.textContent = txt;
      const cls = 'odr-btn' + (s ? ' odr-c-' + s.state : '');
      if (b.className !== cls) b.className = cls;
    });

    // Toggle button shows how many open auctions at least one of your classes can use.
    const relevant = sorted.filter((n) => !(localKind(n) && localKind(n).type === 'dream'));
    const usable = relevant.map(summaryOf).filter((s) => s && !['pending', 'no', 'unknown', 'ignored'].includes(s.state)).length;
    const t = '⚖ Loot check' + (relevant.length ? ` · ${usable}/${relevant.length} usable` : '');
    if (toggle.textContent !== t) toggle.textContent = t;
  }

  function scan() {
    // 1) Auction tabs (PrimeNG tab view headers)
    const tabs = document.querySelectorAll('.p-tabview-nav li .p-tabview-nav-link, .p-tabview-nav li > a');
    const current = [], tabList = [];
    tabs.forEach((tab) => {
      const name = auctionName(tab);
      if (!name || /^welcome$/i.test(name) || name.length > 90) return;
      current.push(name);
      tabList.push({ tab, name });
      addBtn(tab, () => auctionName(tab));
      if (S.autoAuctions && !localKind(name)) {   // Remnants and Dream Fragments need no lookup
        bgCheck(name);
        // Show the first auction's details automatically if the panel isn't already showing something.
        if (!shownAutoFirst && !lastName) { shownAutoFirst = true; lookup(name); }
      }
    });
    currentAuctions = current;
    auctionTabs = tabList;
    renderAuctions();

    // 2) Any table with an "Item Name" column (Bidding Results, Items, character loot)
    document.querySelectorAll('table').forEach((t) => {
      if (panel.contains(t)) return;
      const ths = [...t.querySelectorAll('thead th')];
      const col = ths.findIndex((th) => /^item\s*(name)?$/i.test(th.textContent.trim()));
      if (col < 0) return;
      t.querySelectorAll('tbody tr').forEach((tr) => {
        const td = tr.children[col];
        if (!td || !td.textContent.trim()) return;
        addBtn(td, () => textWithout(td, '.odr-btn'));
      });
    });
  }

  let timer = null;
  new MutationObserver((muts) => {
    if (muts.every((m) => panel.contains(m.target))) return;
    clearTimeout(timer);
    timer = setTimeout(scan, 400);
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  scan();
})();

})();
