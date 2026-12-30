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
    'HoT', 'UF', 'SoD', 'SoF', 'TBS', 'TSS', 'PoR', 'DoD', 'DoN', 'OoW', 'GoD', 'LDoN', 'PoP', 'SoL', 'SoV', 'RoK'];
  const ORDERS = ["HP","AC","Mana","End","1AC=15HP","1AC=10HP","1AC=5HP","1HDex=4AC=40HP","1HAgi=4AC=40HP","Regen","ManaRegen","EndRegen","Haste","Purity","Luck","Heroics","HSta","HStr","HAgi","HDex","HInt","HWis","HCha","Sta","Str","Agi","Dex","Int","Wis","Cha","Resists","Corrupt","ExtraDmg","SkillMod","Attack","Clairvoyance","HealAmt","SpellDmg","WeaponRatio","WeaponDamage","WeaponDelay","WeaponRange","BackstabDmg","Proc: Slow","Proc: Snare","Proc: Debuff","Proc: Rune","Proc: Stun","Proc: Lifetap","Proc: Heal","Proc: Recourse","Proc: Damage","Proc: Summon Pet","Worn: Skill Proc Slow","Worn: Skill Proc Cripple","Worn: Other","Worn: Critical Hit","Worn: Sharpshooting","Worn: Double Attack","Worn: Parry / Block","Worn: Dodge","Worn: Aggro Multiplier","Click: Any","Focus: Other","Focus: Increase Damage","Focus: Increase Healing","Focus: Increase Duration","Focus: Decrease Mana Cost","Focus: Increase Haste","Focus: Increase Pet Power","Bard: All"];

  const SLOTS = ['Ammo', 'Arms', 'Back', 'Charm', 'Chest', 'Ear', 'Face', 'Feet', 'Fingers', 'Hands', 'Head', 'Legs', 'Neck',
    'PowerSource', 'Primary', 'Range', 'Secondary', 'Shoulders', 'Waist', 'Wrist'];   // RaidLoot's slot filter values
  const DUAL_WIELD = ['Warrior', 'Monk', 'Rogue', 'Ranger', 'Bard', 'Beastlord', 'Berserker'];

  const PAGE_SIZE = 50;  // RaidLoot results per page
  const MAX_PAGES = 4;   // look at most 200 items deep

  const DEFAULTS = {
    era: 'HoT',                // compare against "<era> and older"
    prestige: 'Include',
    matchWeaponType: true,     // compare 1H vs 1H, 2H vs 2H, shields vs shields
    autoAuctions: true,        // look up new auction tabs automatically
    hideUnusable: false,       // hide auction chips your class can't use (and Dream Fragments)
    activeChar: '',            // character you're bidding as (follows OpenDKP's Character dropdown)
    charClass: {},             // remembered: character name -> RaidLoot class
    orders: { ShadowKnight: '1HAgi=4AC=40HP' }, // remembered: class -> RaidLoot sort for gear
    weaponOrders: {},
    enabled: true,             // master switch: off = no badges, no lookups, OpenDKP as normal
    badgeStyle: 'icon',        // 'icon' = the item's own icon from RaidLoot, 'slot' = slot-shaped badge          // remembered: class -> RaidLoot sort for weapons (default WeaponRatio)
    defaultClass: 'ShadowKnight',
  };

  // ---------------------------------------------------------------- settings
  // Each guild has its own OpenDKP address (<guild>.opendkp.com) and plays on one server, so everything about
  // characters and era is kept per site: the same character name on another server is a separate character.
  // Each site has its own storage key, so two guilds open in two tabs can't overwrite each other.
  const SITE = location.hostname.toLowerCase();
  const SITE_NAME = SITE.replace(/\.opendkp\.com$/, '');
  const SITE_KEYS = ['era', 'eraSet', 'prestige', 'activeChar', 'charClass', 'orders', 'weaponOrders', 'defaultClass'];
  const readJson = (key) => { try { return JSON.parse(GM_getValue(key, '{}')) || {}; } catch (e) { return {}; } };
  const shared = Object.assign(JSON.parse(JSON.stringify(DEFAULTS)), readJson('settings'));
  // Migrate the old multi-class list (v1.2 and earlier).
  if (Array.isArray(shared.chars)) {
    shared.chars.forEach((c) => { if (c.cls && c.order && !shared.orders[c.cls]) shared.orders[c.cls] = c.order; });
    if (shared.chars[0]) shared.defaultClass = shared.chars[0].cls;
    delete shared.chars;
  }
  // Settings from before v1.10 don't say which site they came from. They stay in 'settings' as the starting
  // point for every site; the classes in them are only suggestions until saved or learned on this site.
  const suggestedClass = shared.charClass || {};
  const S = Object.assign(JSON.parse(JSON.stringify(shared)), { charClass: {}, eraSet: false }, readJson('site:' + SITE));
  function saveSettings() {
    const all = {}, site = {};
    Object.keys(S).forEach((k) => { (SITE_KEYS.includes(k) ? site : all)[k] = S[k]; });
    SITE_KEYS.forEach((k) => { if (shared[k] !== undefined) all[k] = shared[k]; });
    GM_setValue('settings', JSON.stringify(all));
    GM_setValue('site:' + SITE, JSON.stringify(site));
  }

  // ---------------------------------------------------------------- character / class
  const TANKS = ['Warrior', 'Paladin', 'ShadowKnight'];
  const activeClass = () => S.charClass[S.activeChar] || suggestedClass[S.activeChar] || S.defaultClass;
  const activeOrder = () => S.orders[activeClass()] || (TANKS.includes(activeClass()) ? '1HAgi=4AC=40HP' : 'HP');
  const activeWeaponOrder = () => (S.weaponOrders || {})[activeClass()] || 'WeaponRatio';
  const activeProfile = () => ({ cls: activeClass(), order: activeOrder(), weaponOrder: activeWeaponOrder() });
  const isWeaponType = (type) => /^Weapon_/.test(type || '');
  // OpenDKP / EQ class names -> RaidLoot class keys
  function toRLClass(name) {
    const k = String(name || '').toLowerCase().replace(/[^a-z]/g, '');
    const alias = { shadowknight: 'ShadowKnight', sk: 'ShadowKnight', shd: 'ShadowKnight', necromancer: 'Necro', nec: 'Necro',
      magician: 'Mage', mag: 'Mage', war: 'Warrior', pal: 'Paladin', clr: 'Cleric', dru: 'Druid', shm: 'Shaman', enc: 'Enchanter',
      wiz: 'Wizard', mnk: 'Monk', rog: 'Rogue', rng: 'Ranger', bst: 'Beastlord', ber: 'Berserker', brd: 'Bard' };
    if (alias[k]) return alias[k];
    return Object.keys(CLASSES).find((c) => c.toLowerCase() === k) || '';
  }

  // ---------------------------------------------------------------- helpers
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => String(s || '').toLowerCase().replace(/[`’‘´]/g, "'").replace(/\s+/g, ' ').trim();
  const eraLabel = (era) => (era === 'RoK' ? 'RoK' : era + ' and older');   // RaidLoot has no "RoK and older"
  const eraSource = () => eraLabel(S.era);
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
    const info = { slot: '', slots: [], type: '', classes: '', level: '', flags: [], stats: '', effects: [], source: row.cells.Source || '' };
    info.tier = parseTier(info.source);
    if (!det) return info;
    const up = det.querySelector('a[href*="upgrade="]');
    if (up) {
      const p = new URLSearchParams(up.getAttribute('href').split('?')[1] || '');
      info.slot = p.get('slot') || '';
      info.type = p.get('type') || '';
    }
    if (!info.slot) info.slot = labelVal(det, 'Slot:');
    // "Ear, Fingers" -> ['Ear', 'Fingers']: RaidLoot filters one slot at a time (anything else means every slot).
    info.slots = SLOTS.filter((x) => info.slot.toLowerCase().split(/[\s,]+/).includes(x.toLowerCase()));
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

  // "Raid: X in House of Thule Tier 4" -> {kind:'Raid', n:4, short:'R4'}; group sources -> G; otherwise T
  function parseTier(source) {
    const first = String(source || '').split(';').find((x) => /\bTier\s*\d+/i.test(x));
    if (!first) return null;
    const n = +first.match(/\bTier\s*(\d+)/i)[1];
    const kind = /\bRaid\b/i.test(first) ? 'Raid' : /\bGroup\b/i.test(first) ? 'Group' : '';
    return { kind, n, short: (kind ? kind[0] : 'T') + n, label: (kind ? kind + ' ' : '') + 'Tier ' + n };
  }

  function canUse(classesStr, cls) {
    const s = String(classesStr || '').toUpperCase();
    if (!s) return null; // unknown
    const abbr = CLASSES[cls];
    if (/^ALL\b/.test(s)) return /EXCEPT/.test(s) ? !s.includes(abbr) : true;
    return s.split(/[^A-Z]+/).includes(abbr);
  }

  // ---- Close spellings: EQ and RaidLoot sometimes differ by a letter ("Mask of Judgment" / "Mask of Judgement").
  const wordsOf = (name) => norm(name).replace(/'/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  function editDistance(a, b) {
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = row;
    }
    return prev[b.length];
  }
  // Letters of difference, or Infinity if they look like different items. Only longer words may differ, and only
  // slightly, so "Ring of Fire" / "Ring of Fine" or "... II" / "... III" never count as the same item.
  function nameDistance(x, y) {
    const a = wordsOf(x), b = wordsOf(y);
    if (a.join('') === b.join('')) return 0;               // only spaces, hyphens or apostrophes differ
    if (a.length !== b.length) return Infinity;
    let total = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] === b[i]) continue;
      const len = Math.min(a[i].length, b[i].length);
      const d = editDistance(a[i], b[i]);
      if (/\d/.test(a[i] + b[i]) || a[i][0] !== b[i][0] || d > (len >= 7 ? 2 : len >= 5 ? 1 : 0)) return Infinity;
      total += d;
    }
    return total <= 2 ? total : Infinity;
  }
  // RaidLoot's name search takes % as a wildcard: try the starts of the longer words, then their ends.
  async function findClose(name) {
    const words = wordsOf(name);
    if (!words.some((w) => w.length >= 5)) return { hits: [], near: [] };
    const patterns = [(w) => w.slice(0, 4), (w) => w.slice(-4)]
      .map((cut) => words.map((w) => (w.length >= 5 ? cut(w) : w)).join('%'));
    const near = [];
    for (const pattern of patterns) {
      const path = searchPath({ name: pattern });
      for (let page = 0; page < MAX_PAGES; page++) {
        const rows = parseTable(await getDoc(path + (page ? '&page=' + page : ''))).rows;
        near.push(...rows);
        if (rows.length < PAGE_SIZE) break;
      }
      const scored = near.map((r) => ({ r, d: nameDistance(name, r.name) }));
      const best = Math.min(...scored.map((x) => x.d));
      if (best < Infinity) {
        const hits = scored.filter((x) => x.d === best).map((x) => x.r);
        // Two different names equally close: don't guess, let the user pick.
        return new Set(hits.map((r) => norm(r.name))).size === 1 ? { hits, near: [] } : { hits: [], near: hits };
      }
    }
    return { hits: [], near };
  }

  async function findItem(name) {
    let rows = parseTable(await getDoc(searchPath({ name, source: eraSource() }))).rows;
    let exact = rows.filter((r) => norm(r.name) === norm(name));
    let outOfEra = false;
    if (!exact.length) {
      const all = parseTable(await getDoc(searchPath({ name }))).rows;
      exact = all.filter((r) => norm(r.name) === norm(name));
      outOfEra = exact.length > 0;
      if (!exact.length) {
        rows = rows.length ? rows : all;
        const close = await findClose(name);
        exact = close.hits.map((r) => Object.assign(r, { askedFor: name }));
        rows = [...close.near, ...rows].filter((r, i, list) => list.findIndex((o) => o.id === r.id) === i);
      }
    }
    const seen = new Set();
    exact = exact.filter((r) => !seen.has(r.id) && seen.add(r.id));
    return { exact, partial: exact.length ? [] : rows.slice(0, 12), outOfEra };
  }

  // One ranking per slot the item fits in.
  async function ranksFor(item, ch) {
    const info = item.info;
    if (canUse(info.classes, ch.cls) === false) return [{ ch, usable: false }];
    let slots = info.slots;
    // An off-hand ranking for a weapon only matters to classes that dual wield.
    if (isWeaponType(info.type) && slots.includes('Primary') && !DUAL_WIELD.includes(ch.cls)) slots = slots.filter((x) => x !== 'Secondary');
    if (!slots.length) return [{ ch, error: 'No equip slot' }];
    return Promise.all(slots.map((slot) => rankFor(item, ch, slot).catch((e) => ({ ch, slot, error: e.message }))));
  }

  async function rankFor(item, ch, slot) {
    const info = item.info;
    const type = S.matchWeaponType && /^(Weapon|Shield)/.test(info.type) ? info.type : '';
    // Weapons rank by their own sort (ratio by default); everything else by the class's gear sort.
    ch = Object.assign({}, ch, { order: isWeaponType(info.type) ? (ch.weaponOrder || 'WeaponRatio') : ch.order });
    const path = searchPath({ class: ch.cls, slot, type, source: eraSource(), prestige: S.prestige, order: ch.order });
    // RaidLoot pages 50 results at a time (&page=1 is 51-100). Keep paging until the item turns up.
    const first = parseTable(await getDoc(path));
    const headers = first.headers, rows = first.rows.slice();
    let more = rows.length === PAGE_SIZE;
    for (let page = 1; more && page < MAX_PAGES && !rows.some((r) => r.id === item.id); page++) {
      const next = parseTable(await getDoc(path + '&page=' + page)).rows;
      rows.push(...next);
      more = next.length === PAGE_SIZE;
    }
    return { ch, slot, usable: true, path, headers, rows, more, idx: rows.findIndex((r) => r.id === item.id), type };
  }

  // ---------------------------------------------------------------- UI
  GM_addStyle(`
    #odr-toggle{position:fixed;right:0;top:0;width:30px;box-sizing:border-box;z-index:2147483000;writing-mode:vertical-rl;background:#2d6cdf;color:#fff;border:0;border-radius:0 0 0 8px;padding:12px 6px;font:600 13px system-ui,sans-serif;cursor:pointer;box-shadow:-2px 2px 8px #0008;max-height:100vh;overflow:hidden;white-space:nowrap}
    #odr-toggle:not(.off){width:30px!important;min-width:0!important;height:auto!important;margin:0!important;padding:12px 6px!important;text-transform:none!important;letter-spacing:normal!important;line-height:1.2!important;font:600 13px system-ui,sans-serif!important}
    #odr-toggle.off{margin:0!important;height:auto!important;min-width:0!important;text-transform:none!important;line-height:1.4!important}
    #odr-toggle.docked{display:none}
    #odr-toggle.off{writing-mode:horizontal-tb;width:auto;padding:2px 7px;font-size:11px;background:#3a4452;opacity:.55;border-radius:0 0 0 6px;box-shadow:none}
    #odr-toggle.off:hover{opacity:1}
    #odr-panel{position:fixed;right:0;top:0;bottom:0;width:440px;z-index:2147483000;background:#1b2129;color:#e3e7ec;border-left:1px solid #3a4452;box-shadow:-4px 0 14px #0007;font:13px/1.4 system-ui,sans-serif;display:none;flex-direction:column}
    #odr-panel.open{display:flex}
    .odr-grip{position:absolute;left:-4px;top:0;bottom:0;width:8px;cursor:ew-resize;z-index:1}
    .odr-grip:hover,.odr-grip.drag{background:#2d6cdf55}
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
    .odr-chip.odr-sel{background:#2d6cdf;border-color:#7fb3ff;color:#fff;opacity:1}.odr-chip.odr-sel b{color:#fff}
    .odr-btn.odr-badgebtn.odr-selbadge{outline:2px solid #7fb3ff;outline-offset:1px}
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
    .odr-who{display:flex;gap:6px;align-items:center;flex-wrap:wrap;padding:8px 10px 0}
    #odr-panel .odr-who label{display:inline-flex!important;gap:4px;align-items:center;margin:0!important;font-weight:normal!important;color:#9aa6b2;width:auto!important}
    .odr-who select{background:#0f1318;color:#e3e7ec;border:1px solid #3a4452;border-radius:5px;padding:3px}
    #odr-panel .odr-savebtn{background:#8a6d12;color:#fff;border:0;border-radius:5px;padding:3px 8px;cursor:pointer}
    .odr-who select.odr-attn{border-color:#f0c36b!important;box-shadow:0 0 0 1px #f0c36b}
    .odr-btn.odr-badgebtn{padding:0;margin-left:6px;vertical-align:middle;opacity:1;line-height:0;background:none;border-radius:4px}
    .odr-btn.odr-badgebtn:hover{filter:brightness(1.25)}
    .odr-ib{display:inline-block;position:relative;box-sizing:border-box;border:2px solid #6b7785;border-radius:5px;background:#0b0e12 center/cover no-repeat;vertical-align:middle;line-height:normal}
    .odr-ib-good{border-color:#2f9e52;box-shadow:0 0 0 1px #2f9e5288}.odr-ib-ok{border-color:#c9a227}.odr-ib-meh{border-color:#6b7785}
    .odr-ib-no{border-color:#d04848}.odr-ib-no::after{content:'';position:absolute;inset:0;border-radius:3px;background:#0b0e12aa}.odr-ib-pending,.odr-ib-unknown{border-color:#3a4452}
    .odr-ib b{z-index:1;position:absolute;right:-3px;bottom:-4px;font:800 12px/1 system-ui,sans-serif;color:#fff;text-shadow:0 0 2px #000,0 0 2px #000,0 0 3px #000,1px 1px 0 #000}
    .odr-ib-no b{color:#ff8a80}
    .odr-ib-ignored{border-color:#56606c}
    .odr-tabhost{position:relative!important;padding-right:42px!important}
    .odr-tabhost > .odr-btn.odr-badgebtn{position:absolute;right:6px;top:50%;transform:translateY(-50%);margin:0}
    .odr-mini{display:inline-block;vertical-align:-2px;margin-right:4px;line-height:0}

    .odr-btn{display:inline-block;margin-left:4px;cursor:pointer;font-size:12px;opacity:.75;user-select:none}
    .odr-btn:hover{opacity:1}
  `);

  const toggle = document.createElement('button');
  toggle.id = 'odr-toggle';
  toggle.textContent = '⚖ Loot check';
  const panel = document.createElement('div');
  panel.id = 'odr-panel';
  panel.innerHTML = `
    <div class="odr-grip" title="Drag to resize"></div>
    <div class="odr-head"><b>Loot check · RaidLoot</b>
      <button class="odr-iconbtn" data-act="settings" title="Settings">⚙</button>
      <button class="odr-iconbtn" data-act="off" title="Turn Loot check off: hide badges and stop lookups (OpenDKP as normal)">⏻</button>
      <button class="odr-iconbtn" data-act="close" title="Collapse (Alt+L toggles)">⟩</button></div>
    <div class="odr-set"></div>
    <div class="odr-who"></div>
    <div class="odr-search"><input placeholder="Item name (or select text + Alt+L)"><button data-act="go">Check</button></div>
    <div class="odr-chips"></div>
    <div class="odr-body"><div class="odr-muted">Click a badge on an auction (or 🔍 next to an item name), select an item name and press Alt+L, or type a name above.</div></div>`;
  document.body.append(toggle, panel);
  const input = panel.querySelector('input');
  const body = panel.querySelector('.odr-body');
  const chips = panel.querySelector('.odr-chips');
  const setBox = panel.querySelector('.odr-set');
  const whoBox = panel.querySelector('.odr-who');

  function knownChars() {
    // Your characters are the "Name [dkp]" links in OpenDKP's top bar; plus any remembered ones.
    const fromPage = [...document.querySelectorAll('a[href^="#/characters/"]')]
      .map((a) => (a.textContent.trim().match(/^(\S+)\s*\[\d+\]$/) || [])[1]).filter(Boolean);
    return [...new Set([...fromPage, ...Object.keys(S.charClass), S.activeChar].filter(Boolean))];
  }

  function renderWho() {
    const opt = (list, cur) => list.map((v) => `<option ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');
    const chars = knownChars();
    const cls = activeClass(), order = activeOrder(), wOrder = activeWeaponOrder();
    const unknown = S.activeChar && !S.charClass[S.activeChar];
    const unsaved = unknown || !S.eraSet;
    const html = `
      ${chars.length ? `<select data-who="char" title="Follows OpenDKP's Character dropdown">${S.activeChar ? '' : '<option value="">(character)</option>'}${opt(chars, S.activeChar)}</select>` : ''}
      <select data-who="cls" title="Class used for ranking${S.activeChar ? ' — remembered for ' + esc(S.activeChar) : ''}" class="${unknown ? 'odr-attn' : ''}">${opt(Object.keys(CLASSES), cls)}</select>
      <label title="Expansion this guild's server is on, remembered for ${esc(SITE)}">Era <select data-who="era" class="${S.eraSet ? '' : 'odr-attn'}">${ERAS.map((v) => `<option value="${v}" ${v === S.era ? 'selected' : ''}>${eraLabel(v)}</option>`).join('')}</select></label>
      <label title="Sort for armor and jewelry, remembered per class">Gear <select data-who="order">${opt(ORDERS.includes(order) ? ORDERS : [order, ...ORDERS], order)}</select></label>
      <label title="Sort for weapons, remembered per class">Weapons <select data-who="worder">${opt(ORDERS.includes(wOrder) ? ORDERS : [wOrder, ...ORDERS], wOrder)}</select></label>
      ${unsaved ? `<button data-who="save" class="odr-savebtn" title="Remember this ${unknown ? 'class and ' : ''}era for ${esc(SITE)} only">Save for ${esc(SITE_NAME)}</button>` : ''}`;
    if (whoBox.dataset.key !== html) { whoBox.innerHTML = html; whoBox.dataset.key = html; }
  }

  function profileChanged() {
    saveSettings();
    renderWho();
    resetChecks();
    if (lastName) lookup(lastName);
  }

  whoBox.addEventListener('click', (e) => {
    if (e.target.dataset.who !== 'save') return;
    if (S.activeChar) S.charClass[S.activeChar] = activeClass();
    S.eraSet = true;
    saveSettings();
    renderWho();
  });
  whoBox.addEventListener('change', (e) => {
    const t = e.target, w = t.dataset.who;
    if (w === 'char') S.activeChar = t.value;
    if (w === 'cls') { if (S.activeChar) S.charClass[S.activeChar] = t.value; else S.defaultClass = t.value; }
    if (w === 'era') { S.era = t.value; S.eraSet = true; }
    if (w === 'order') S.orders[activeClass()] = t.value;
    if (w === 'worder') { S.weaponOrders = S.weaponOrders || {}; S.weaponOrders[activeClass()] = t.value; }
    profileChanged();
  });

  // ---- Docked side panel: the page is narrowed by the panel's width instead of being covered.
  // Normal content is pushed with a right margin on <html>; fixed-position bars that reach the right
  // edge (OpenDKP's top bar, overlays) get their right edge moved in as well, and restored on collapse.
  const panelWidth = () => Math.max(300, Math.min(Math.round(window.innerWidth * 0.6), S.panelWidth || 440));
  const shifted = new Map(); // element -> original inline {left,right,width}
  let docked = false;
  function restoreShifted() {
    shifted.forEach((o, el) => { el.style.left = o.left; el.style.right = o.right; el.style.width = o.width; });
    shifted.clear();
  }
  function shiftFixedBars(w) {
    const edge = document.documentElement.clientWidth;
    for (const el of document.body.querySelectorAll('*')) {
      if (el === panel || el === toggle || panel.contains(el)) continue;
      if (getComputedStyle(el).position !== 'fixed') continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.right < edge - 2 || shifted.has(el)) continue;
      shifted.set(el, { left: el.style.left, right: el.style.right, width: el.style.width });
      el.style.left = r.left + 'px';
      el.style.right = w + 'px';
      el.style.width = 'auto';
    }
  }
  const STRIP = 30;   // collapsed: a slim strip on the right holds the tab, so it never covers the page
  const reservedWidth = () => (!S.enabled ? 0 : docked ? panelWidth() : STRIP);
  function applyDock() {
    const w = reservedWidth();
    panel.style.width = panelWidth() + 'px';
    restoreShifted();
    document.documentElement.style.marginRight = w ? w + 'px' : '';
    panel.classList.toggle('open', S.enabled && docked);
    toggle.classList.toggle('docked', S.enabled && docked);
    toggle.classList.toggle('off', !S.enabled);
    if (w) shiftFixedBars(w);
    if (typeof renderAuctions === 'function' && auctionTabs) renderAuctions();
  }
  function setDocked(on) {
    if (docked === on) return;
    docked = on;
    S.panelOpen = on;
    saveSettings();
    applyDock();
  }
  const openPanel = () => setDocked(true);
  toggle.addEventListener('click', () => (S.enabled ? setDocked(!docked) : setEnabled(true)));
  let resizeTimer = null;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => S.enabled && applyDock(), 200); });
  // New fixed bars can appear after navigation: re-check now and then (cheap; only adds).
  setInterval(() => { const w = reservedWidth(); if (w) shiftFixedBars(w); }, 3000);

  // ---- Master on/off. Off removes every badge, stops all lookups and gives the page back to OpenDKP.
  function setEnabled(on) {
    S.enabled = on;
    saveSettings();
    if (!on) {
      bgQueue.length = 0;
      document.querySelectorAll('.odr-btn').forEach((b) => { if (!panel.contains(b)) b.remove(); });
      document.querySelectorAll('.odr-tabhost').forEach((t) => t.classList.remove('odr-tabhost'));
      docked = false;
      toggle.textContent = '⚖ off';
      toggle.title = 'Loot check is off. Click to turn it back on.';
    } else {
      docked = !!S.panelOpen;
    }
    applyDock();
    if (on) scan();
  }
  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('Loot check: turn on / off', () => setEnabled(!S.enabled));
  }

  // Drag the left edge to resize; the width is remembered.
  const grip = panel.querySelector('.odr-grip');
  grip.addEventListener('mousedown', (e) => {
    e.preventDefault();
    grip.classList.add('drag');
    const move = (ev) => {
      S.panelWidth = Math.round(document.documentElement.clientWidth + (parseFloat(document.documentElement.style.marginRight) || 0) - ev.clientX);
      const w = panelWidth();
      panel.style.width = w + 'px';
      document.documentElement.style.marginRight = w + 'px';
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      grip.classList.remove('drag');
      saveSettings();
      applyDock();
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  });

  function renderSettings() {
    const opt = (list, cur) => list.map((v) => `<option ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');
    setBox.innerHTML = `
      <div class="row">Prestige <select data-k="prestige">${opt(['Include', 'Exclude'], S.prestige)}</select></div>
      <div class="row"><label><input type="checkbox" data-k="matchWeaponType" ${S.matchWeaponType ? 'checked' : ''}> Compare weapons/shields only against the same type</label></div>
      <div class="row">Auction badges <select data-k="badgeStyle">${['icon', 'slot'].map((v) => `<option value="${v}" ${S.badgeStyle === v ? 'selected' : ''}>${v === 'icon' ? 'Item icon' : 'Slot shape'}</option>`).join('')}</select></div>
      <div class="row"><label><input type="checkbox" data-k="autoAuctions" ${S.autoAuctions ? 'checked' : ''}> Check new auctions automatically</label></div>
      <div class="row"><label><input type="checkbox" data-k="hideUnusable" ${S.hideUnusable ? 'checked' : ''}> Hide auctions my class can't use, and Dream Fragments</label></div>
      <div class="odr-muted">Class, era and sorts are set at the top of the panel. They, your characters and Prestige are kept
        separately for each OpenDKP site (this one: ${esc(SITE)}), so the same character name on another server doesn't mix.
        Class follows OpenDKP's Character dropdown, and is learned when you open the character's OpenDKP page.</div>`;
  }

  setBox.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.k) S[t.dataset.k] = t.type === 'checkbox' ? t.checked : t.value;
    saveSettings();
    if (t.dataset.k === 'hideUnusable' || t.dataset.k === 'badgeStyle') { renderAuctions(); return; }
    resetChecks();
    if (lastName) lookup(lastName);
  });

  panel.addEventListener('click', (e) => {
    const t = e.target.closest('[data-act],[data-name]');
    if (!t) return;
    if (t.dataset.name) { lookup(t.dataset.name); return; }
    const act = t.dataset.act;
    if (act === 'close') setDocked(false);
    else if (act === 'off') setEnabled(false);
    else if (act === 'settings') { renderSettings(); setBox.classList.toggle('open'); }
    else if (act === 'go') lookup(input.value);
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') lookup(input.value); });

  document.addEventListener('keydown', (e) => {
    if (S.enabled && e.altKey && (e.key === 'l' || e.key === 'L')) {
      const sel = String(window.getSelection() || '').trim();
      if (sel) { e.preventDefault(); lookup(sel); } else if (docked) setDocked(false); else { openPanel(); input.focus(); }
    }
  });

  // ---------------------------------------------------------------- rendering
  const STAT_SKIP = new Set(['Icon', 'Name', 'Type', 'Score', 'Source']);

  function rankHtml(r, item) {
    const head = `<b>${esc(r.ch.cls)}</b> ${r.slot ? esc(r.slot) + ' ' : ''}<span class="odr-muted">(${esc(r.ch.order)})</span>`;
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
    const meta = [i.slot, i.type && i.type !== 'Armor' ? i.type.replace(/_/g, ' ') : '', i.level ? 'Lvl ' + i.level : '', i.tier ? i.tier.label : ''].filter(Boolean).join(' · ');
    return `<div class="odr-card">
      <div class="odr-title">${item.icon ? `<img src="${esc(item.icon.startsWith('//') ? 'https:' + item.icon : item.icon)}">` : ''}
        <a href="${esc(item.href)}" target="_blank">${esc(item.name)}</a> <span class="odr-muted">${esc(meta)}</span></div>
      ${item.askedFor ? `<div class="odr-warn">≈ Close match: RaidLoot has no “${esc(item.askedFor)}”, only this spelling.</div>` : ''}
      ${item.outOfEra ? `<div class="odr-warn">⚠ Not found in ${esc(eraSource())} — this item is from a later expansion.</div>` : ''}
      <div class="odr-muted">${esc(i.flags.join(' '))}${i.classes ? ' · ' + esc(i.classes) : ''}</div>
      <div class="odr-muted">${esc(i.source)}</div>
      <div>${esc(i.stats)}</div>
      ${i.effects.length ? `<div class="odr-muted">${i.effects.map(esc).join('<br>')}</div>` : ''}
      ${ranks.map((r) => rankHtml(r, item)).join('')}
    </div>`;
  }

  // ---------------------------------------------------------------- slot-shaped rank badges
  // Simple silhouettes (24x24), drawn after the common shapes of EQ's own icons for each slot
  // (pairs of gauntlets/boots/greaves, bent arm guard, bracer tube, ring and belt in perspective...).
  // rule = fill rule for cut-outs; t = transform (weapons lie diagonally, like EQ's icons).
  const SLOT_ICONS = {
    head: { d: 'M12 1C6.5 1 3.5 5 3.5 10v9l3 3h11l3-3v-9C20.5 5 17.5 1 12 1zM6.5 10.5h11v2h-4.5v6h-2v-6H6.5z', rule: 'evenodd' },   // full helm, T visor
    face: { d: 'M12 1.5c5 0 8 3 8 8.5 0 6-4 12.5-8 12.5S4 16 4 10c0-5.5 3-8.5 8-8.5zM6.6 9l3.8.7-.3 2-3.3-.6zM17.4 9l-3.8.7.3 2 3.3-.6zM10 16.8h4V18h-4z', rule: 'evenodd' },   // mask
    ear: { d: 'M12 .5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM12 2a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM11 5.4h2V10h-2zM12 9.8c3.4 0 6 2.8 6 6.2s-2.6 6.8-6 6.8-6-3.4-6-6.8 2.6-6.2 6-6.2z', rule: 'evenodd' },   // earring: hook + drop
    neck: { d: 'M2 4c2.6 4 6 6.2 10 6.2s7.4-2.2 10-6.2c-1.4 5.6-5.4 9.3-10 9.3S3.4 9.6 2 4zM12 13.6l2.3 3.3L12 21.4l-2.3-4.5z' },   // slim gorget + pendant
    shoulders: { d: 'M2 19C2 10.5 6.5 4.5 12.5 4.5S22.5 9 22.5 15v4zM5.2 16.2c.6-4.6 3.3-7.7 7.3-7.8v1.5c-3.1.1-5.2 2.5-5.8 6.3zM8.8 17c.4-2.6 1.9-4.3 4-4.4v1.4c-1.3.1-2.3 1.2-2.6 3z', rule: 'evenodd' },   // layered pauldron
    arms: { d: 'M8 1.9a3.7 3.7 0 1 1 0 7.4a3.7 3.7 0 1 1 0 -7.4zM4.6 5.5h6.8v8h-6.8zM8 9.75a3.45 3.45 0 1 1 0 6.9a3.45 3.45 0 1 1 0 -6.9zM5.67 15.53L16.57 25.03L19.83 21.77L10.33 10.87z', t: 'translate(22.5 -1.5) scale(-1 1)' },   // side view: shoulder, upper arm down, forearm at 45°
    back: { d: 'M8 1h8c1 0 1.5.8 2 2 1 4 3 10 5 17l-2.5 2-2.5-1.5L15.5 22 13 20.5 11 22l-2.5-1.5L6 22l-2.5-1.5L1 22C3 13 5 6 6 3c.5-1.2 1-2 2-2zM10 1h4l-2 3.2z', rule: 'evenodd' },   // cloak
    wrist: { d: 'M5.3 4.5c0-1.9 3-3.4 6.7-3.4s6.7 1.5 6.7 3.4L17 20c0 1.6-2.2 2.8-5 2.8s-5-1.2-5-2.8zM7.5 4.6c0 1 2 1.8 4.5 1.8s4.5-.8 4.5-1.8-2-1.8-4.5-1.8-4.5.8-4.5 1.8zM6.4 12h11.2l-.17 1.8H6.57z', rule: 'evenodd', t: 'rotate(35 12 12)' },   // bracer, tilted, open end top-right
    hands: { d: 'M1.2 10V6.7A0.95 0.95 0 0 1 3.1 6.7V10ZM3.5 10V5.7A1.2 1.2 0 0 1 5.9 5.7V10ZM6.3 10V6.7A1.05 1.05 0 0 1 8.4 6.7V10ZM1.2 9.4H8.4V19H1.2ZM0.6 18.6H9V23H0.6ZM8 13.2L10.6 10.8A1.25 1.25 0 0 1 12.3 12.6L8.4 17.2ZM22.8 10V6.7A0.95 0.95 0 0 0 20.9 6.7V10ZM20.5 10V5.7A1.2 1.2 0 0 0 18.1 5.7V10ZM17.7 10V6.7A1.05 1.05 0 0 0 15.6 6.7V10ZM22.8 9.4H15.6V19H22.8ZM23.4 18.6H15V23H23.4ZM16 16.6L13.4 14.2A1.25 1.25 0 0 0 11.7 16L15.6 20.6Z' },   // pair of gauntlets with thumbs
    fingers: { d: 'M12 7c6 0 10.5 3.6 10.5 8S18 23 12 23 1.5 19.4 1.5 15 6 7 12 7zM12 10.5c-4 0-6.8 2-6.8 4.5S8 19.5 12 19.5s6.8-2 6.8-4.5S16 10.5 12 10.5zM8.5 1h7l2 3-5.5 4.5L6.5 4z' },   // ring in perspective + gem
    chest: { d: 'M8 1l4 2 4-2 7 5-3 5-2-1v13H6V10l-2 1-3-5z' },   // tunic
    legs: { d: 'M3.5 1h7l-.3 8.5 1 2-1.2 10.5H5L4 11.5l.5-2zM20.5 1h-7l.3 8.5-1 2 1.2 10.5H19l1-10.5-.5-2z' },   // pair of greaves
    feet: { d: 'M1 3.5h5.5v10l4 2.3c.8.5 1.2 1.2 1.2 2.1V22.5H1zM12.3 1.5h5.5v10l4 2.3c.8.5 1.2 1.2 1.2 2.1V20.5H12.3z' },   // pair of boots
    waist: { d: 'M12 5.5c6.1 0 11 2.9 11 6.5s-4.9 6.5-11 6.5S1 15.6 1 12s4.9-6.5 11-6.5zM12 7.2c-5 0-9 1.7-9 3.8s4 3.8 9 3.8 9-1.7 9-3.8-4-3.8-9-3.8zM4.6 12.6h5.4v6.6H4.6zM6 14v3.8h2.6V14zM6.9 14h.8v3.8h-.8zM5.4 16.2L.4 20l1.1 1.6 5.1-3.2z', t: 'rotate(-20 12 12)' },   // angled belt loop, buckle + hanging tail
    sword: { d: 'M10.3 2.2L12 .2l1.7 2 .3 12.8h-4.3zM6 15h12v2.2H6zM11 17.2h2v4.3h-2zM12 21a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2z', t: 'rotate(45 12 12)' },   // 1H weapon
    twohand: { d: 'M11.2 2.5h1.6V25.5h-1.6zM12.8 3.2c4.2 0 7.4 2.6 7.4 5.8s-3.2 5.8-7.4 5.8c1.6-1.7 2.4-3.7 2.4-5.8s-.8-4.1-2.4-5.8zM11.2 7.3L7.4 9l3.8 1.7zM12 -1.2l1.3 3.8h-2.6z', t: 'rotate(45 12 12)' },   // 2H polearm
    claw: { d: 'M3.5 2.5c3.2 2.2 4.6 6 4.8 10.5H5.6C5.5 9 4.8 5.8 3.5 2.5zM10.5 1c2 3.4 2.6 7.6 2.5 12h-2.7c.1-4.4 0-8.4.2-12zM19.5 2.5c-1.5 3.6-2.4 7-2.5 10.5h-2.6c.4-4.5 1.9-8 5.1-10.5zM3.5 13.5h17v3.5c0 3.3-3.5 5.5-8.5 5.5s-8.5-2.2-8.5-5.5z' },   // hand-to-hand
    shield: { d: 'M12 1a11 11 0 1 1 0 22a11 11 0 1 1 0-22zM12 3.3a8.7 8.7 0 1 0 0 17.4a8.7 8.7 0 1 0 0-17.4zM12 4.5a7.5 7.5 0 1 1 0 15a7.5 7.5 0 1 1 0-15z' },   // round targe
    bow: { d: 'M5 1c6.3 2 9.3 6.5 9.3 11S11.3 21 5 23v-2.7c4.5-1.7 6.6-5 6.6-8.3S9.5 5.4 5 3.7zM5 3.4h1.1v17.2H5zM11.1 9.5h3.4v5h-3.4z', t: 'rotate(45 12 12) translate(2.7 0)' },   // bow
    wand: { d: 'M12 1a8 8 0 1 1 0 16 8 8 0 0 1 0-16zM7 18.5h10l1.8 4.5H5.2z' },   // range item: orb on stand
    charm: { d: 'M6 3h12l5 6-11 14L1 9zM6.8 9h10.4L12 16z', rule: 'evenodd' },   // charm gem
    power: { d: 'M12 1a11 11 0 1 1 0 22a11 11 0 1 1 0-22zM13.8 4.8L6.6 13.2h4.8l-1.8 6 7.8-9h-4.8z', rule: 'evenodd' },   // power source orb
    ammo: { d: 'M6.5 10h11l-1.4 13H7.9zM6 9h12v2.2H6zM8.2 4.2h1.6V9H8.2zM11.2 3.2h1.6V9h-1.6zM14.2 4.2h1.6V9h-1.6zM9 .8l1.7 2.3L9 5.6 7.3 3.1zM12 -.2l1.7 2.3L12 4.6 10.3 2.1zM15 .8l1.7 2.3L15 5.6 13.3 3.1z', t: 'rotate(18 12 12)' },   // quiver of arrows
    spell: { d: 'M4.5 2h15a1.8 1.8 0 0 1 0 3.6h-15a1.8 1.8 0 0 1 0-3.6zM6 5.6h12v12.8H6zM4.5 18.4h15a1.8 1.8 0 0 1 0 3.6h-15a1.8 1.8 0 0 1 0-3.6zM8.2 8.6h7.6v1.3H8.2zM8.2 11.6h7.6v1.3H8.2zM8.2 14.6h5v1.3h-5z', rule: 'evenodd' },   // spell scroll
    bag: { d: 'M9 1.5h6l-1.6 3.6c4.6 1.6 7.6 5.6 7.6 10.2 0 4.6-3.6 7.2-9 7.2s-9-2.6-9-7.2c0-4.6 3-8.6 7.6-10.2zM8.4 4.6h7.2v1.8H8.4z' },   // container / bag
    other: { d: 'M12 1a11 11 0 1 1 0 22 11 11 0 0 1 0-22z' },   // other
  };
  const STATE_FILL = { good: '#2f9e52', ok: '#c9a227', meh: '#6b7785', no: '#b04040', ignored: '#56606c', unknown: '#56606c', pending: '#3a4452', idle: '#3a4452' };
  // RaidLoot slot + type -> icon
  function iconKey(slot, type) {
    const sl = String(slot || '').toLowerCase();
    if (/^weapon_(range|throw)/i.test(type || '')) return 'bow';
    if (/^weapon_arrow/i.test(type || '') || sl === 'ammo') return 'ammo';
    if (/^weapon_2hand/i.test(type || '')) return 'twohand';
    if (/^weapon_h2h/i.test(type || '')) return 'claw';
    if (isWeaponType(type)) return 'sword';
    if (/shield/i.test(type || '')) return 'shield';
    if (sl === 'primary' || sl === 'secondary') return 'sword';
    if (sl === 'range') return 'wand';
    if (sl === 'powersource') return 'power';
    return SLOT_ICONS[sl] ? sl : 'other';
  }
  // Item-icon badge: the item's own picture, coloured border by verdict, rank in the corner like a stack count.
  function badgeHtml(s, size) {
    const text = s.state === 'pending' ? '…' : (s.num || '');
    if (S.badgeStyle !== 'slot' && s.img) {
      return `<span class="odr-ib odr-ib-${s.state}" style="width:${size}px;height:${size}px;background-image:url('${esc(s.img)}')">` +
        (text ? `<b>${esc(text)}</b>` : '') + `</span>`;
    }
    // Slot shape, with the number in the same bottom-right corner as the item-icon badges.
    return `<span class="odr-ib odr-ib-${s.state}" style="width:${size}px;height:${size}px">${shapeSvg(s.icon || 'other')}` +
      (text ? `<b>${esc(text)}</b>` : '') + `</span>`;
  }
  // Our own slot shapes: one colour for all; the verdict is shown by the badge border, like item icons.
  const SHAPE_FILL = '#b9c3cf';
  function shapeSvg(icon) {
    const ic = SLOT_ICONS[icon] || SLOT_ICONS.other;
    // Outline drawn underneath and the fill on top, so overlapping parts merge into one clean silhouette.
    const a = `d="${ic.d}"${ic.rule ? ` fill-rule="${ic.rule}"` : ''}${ic.t ? ` transform="${ic.t}"` : ''}`;
    return `<svg viewBox="-2 -2 28 28" width="100%" height="100%" aria-hidden="true" style="display:block">` +
      `<path ${a} fill="#0b0e12" stroke="#0b0e12" stroke-width="2" stroke-linejoin="round"/><path ${a} fill="${SHAPE_FILL}"/></svg>`;
  }
  function badgeSvg(icon, state, text, size) {
    const ic = SLOT_ICONS[icon] || SLOT_ICONS.other;
    const fill = STATE_FILL[state] || STATE_FILL.idle;
    const t = String(text == null ? '' : text);
    const fs = t.length >= 3 ? 8 : t.length === 2 ? 10.5 : 12.5;
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" style="display:block">` +
      `<rect x="0.5" y="0.5" width="23" height="23" rx="5" fill="${fill}" fill-opacity="0.3"/>` +   // tinted tile: colour reads even on thin shapes
      `<path d="${ic.d}" fill="${fill}" stroke="#0b0e12" stroke-width="1" stroke-linejoin="round"/>` +
      (t ? `<text x="12" y="${ic.ty || 12}" text-anchor="middle" dominant-baseline="central" font-family="system-ui,sans-serif" font-size="${fs}" font-weight="800" fill="#fff" stroke="#0b0e12" stroke-width="2.6" paint-order="stroke">${esc(t)}</text>` : '') +
      `</svg>`;
  }

  // ---------------------------------------------------------------- local rules (no RaidLoot calls)
  // HoT armor quest Remnants: "<Tier> Remnant of <Slot word>". Tier order lowest -> highest.
  const REMNANT_TIERS = [
    ['Abstruse', 'Group T1'], ['Recondite', 'Group T2'], ['Ambiguous', 'Group T3'], ['Lucid', 'Group T4'],
    ['Enigmatic', 'Raid T1'], ['Esoteric', 'Raid T2'], ['Obscure', 'Raid T3'], ['Perspicuous', 'Raid T4'],
  ];
  const REMNANT_SLOTS = { Truth: 'Wrist', Greed: 'Hands', Survival: 'Feet', Knowledge: 'Head', Devotion: 'Arms', Fear: 'Legs', Desire: 'Chest' };
  const REMNANT_RE = new RegExp(`^(${REMNANT_TIERS.map((t) => t[0]).join('|')}) Remnant of (${Object.keys(REMNANT_SLOTS).join('|')})$`, 'i');

  // HoT spell fragments: Minor..Glowing = level 86..90; Nebulous = Rank II, Tangible = Rank III.
  const DREAM_LEVELS = { minor: 86, lesser: 87, median: 88, greater: 89, glowing: 90 };
  // Containers (crates, boxes, bags…) aren't ranked gear, so they never need a RaidLoot lookup.
  const CONTAINER_RE = /\b(crate|box|coffer|rucksack|satchel|backpack|sack|bag|pouch|pack)\b/i;
  function localKind(name) {
    if (CONTAINER_RE.test(name)) return { type: 'container' };
    if (/\bDream Fragment$/i.test(name)) {
      const m = String(name).match(/^(Minor|Lesser|Median|Greater|Glowing)\s+(Nebulous|Tangible)\s+Dream Fragment$/i);
      return m ? { type: 'dream', level: DREAM_LEVELS[m[1].toLowerCase()], rank: /tangible/i.test(m[2]) ? 3 : 2 } : { type: 'dream' };
    }
    const m = String(name).match(REMNANT_RE);
    if (m) {
      const tier = REMNANT_TIERS.findIndex((t) => t[0].toLowerCase() === m[1].toLowerCase());
      const word = Object.keys(REMNANT_SLOTS).find((k) => k.toLowerCase() === m[2].toLowerCase());
      const label = REMNANT_TIERS[tier][1];                       // e.g. "Raid T3"
      const short = label[0] + label.slice(-1);                  // e.g. "R3"
      return { type: 'remnant', tier, tierWord: REMNANT_TIERS[tier][0], tierLabel: label, short, slot: REMNANT_SLOTS[word] };
    }
    return null;
  }

  // Highest-tier Remnant per slot among the open auctions is the one worth bidding on.
  function remnantSummary(name, kind) {
    const bestTier = Math.max(...currentAuctions.map(localKind).filter((k) => k && k.type === 'remnant' && k.slot === kind.slot).map((k) => k.tier), kind.tier);
    // Rank across all 8 tiers: Raid T4 = 1 … Raid T1 = 4, Group T4 = 5 … Group T1 = 8.
    const num = REMNANT_TIERS.length - kind.tier;
    const icon = kind.slot.toLowerCase();
    return kind.tier === bestTier
      ? { state: 'good', icon, num: String(num), label: `#${num} · ${kind.slot} ${kind.short} ★`, cls: `#${num} · ${kind.tierLabel} of 4 — best ${kind.slot} Remnant open` }
      : { state: 'meh', icon, num: String(num), label: `#${num} · ${kind.slot} ${kind.short} ↓`, cls: `#${num} · ${kind.tierLabel} of 4 — a higher ${kind.slot} Remnant is open` };
  }
  function localSummary(name) {
    const k = localKind(name);
    if (!k) return null;
    if (k.type === 'container') return { state: 'ignored', icon: 'bag', num: '', label: 'container', cls: 'Container / bag, not ranked' };
    if (k.type === 'dream') {
      return k.level
        ? { state: 'ignored', icon: 'spell', num: `L${k.level}`, label: `L${k.level} Rk${k.rank}`, cls: `Level ${k.level} Rank ${k.rank === 3 ? 'III' : 'II'} spell hand-in` }
        : { state: 'ignored', icon: 'spell', label: 'spell', cls: 'Spell hand-in' };
    }
    return remnantSummary(name, k);
  }

  function localCardHtml(name, k) {
    if (k.type === 'container') {
      return `<div class="odr-card"><div class="odr-title">${esc(name)}</div><div class="odr-muted">Container or bag, not ranked gear. Not looked up on RaidLoot.</div></div>`;
    }
    if (k.type === 'dream') {
      const what = k.level ? `Hand in for a level ${k.level} Rank ${k.rank === 3 ? 'III' : 'II'} spell of your choice.` : 'Spell hand-in item.';
      return `<div class="odr-card"><div class="odr-title">${esc(name)}</div><div class="odr-muted">${what} Not looked up on RaidLoot.</div></div>`;
    }
    const others = currentAuctions.map((n) => ({ n, k: localKind(n) }))
      .filter((o) => o.k && o.k.type === 'remnant' && o.k.slot === k.slot && norm(o.n) !== norm(name))
      .sort((a, b) => b.k.tier - a.k.tier);
    const s = remnantSummary(name, k);
    const ch = activeProfile();
    const setLinks = `<a href="${esc(RL + searchPath({ name: k.tierWord, class: ch.cls, slot: k.slot, source: eraSource() }))}" target="_blank">${esc(ch.cls)} ${esc(k.slot)} piece</a>`;
    return `<div class="odr-card">
      <div class="odr-title">${esc(name)} <span class="odr-muted">${esc(k.slot)} · ${esc(k.tierLabel)} armor</span></div>
      <div class="odr-muted">Armor quest Remnant: ${esc(k.tierLabel)} of 4 (${k.tier + 1} of ${REMNANT_TIERS.length} overall). Worked out locally, no RaidLoot lookup.</div>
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
        const ch = activeProfile();
        const ranks = await ranksFor(item, ch);
        return { item, ranks };
      }));
      return Object.assign({}, f, { items });
    })();
    evals.set(key, p);
    p.catch(() => evals.delete(key));
    return p;
  }

  // Best result across the item's slots: 'good' | 'ok' | 'meh' | 'no' (nobody can use) | 'unknown'
  function summarize(ev) {
    if (!ev.items.length) return { state: 'unknown', label: '?' };
    let best = null, anyUsable = false, anyError = false;
    ev.items.forEach(({ ranks }) => ranks.forEach((r) => {
      if (r.error) { anyError = true; return; }
      if (!r.usable) return;
      anyUsable = true;
      if (r.idx >= 0 && (!best || r.idx < best.idx)) best = { idx: r.idx, cls: r.ch.cls, slot: r.slot };
    }));
    const info0 = ev.items[0].item.info || {};
    const tier = info0.tier;
    const icon = iconKey(best ? best.slot : (info0.slots || [])[0], info0.type);
    // Several slots: the badge shows the best one, the tooltip lists them all ("Ear #12, Fingers #4").
    const ranked = ev.items[0].ranks.filter((r) => r.usable);
    const perSlot = ranked.length > 1 ? ranked.map((r) => r.slot + (r.idx >= 0 ? ' #' + (r.idx + 1) : ' unranked')).join(', ') : '';
    const partial = anyError;   // a slot's lookup failed: show what we have, but don't remember it
    const img0 = ev.items[0].item.icon || '';
    const img = img0 ? (img0.startsWith('//') ? 'https:' + img0 : img0) : '';
    const close = ev.items[0].item.askedFor ? ev.items[0].item.name : '';
    const t = (tier ? ' · ' + tier.short : '') + (close ? ' ≈' : '');
    const tip = (x) => [x, tier && tier.label, close && `matched to “${close}”`].filter(Boolean).join(' — ');
    if (!anyUsable) return anyError ? { state: 'unknown', icon, img, label: '?' } : { state: 'no', icon, img, num: '✗', label: '✗' + (close ? ' ≈' : ''), cls: tip(activeClass() + " can't use") };
    if (!best) return { state: 'meh', partial, icon, img, num: '—', label: '—' + t, cls: tip('Not in the ranked list') };
    return { state: best.idx < 3 ? 'good' : best.idx < 10 ? 'ok' : 'meh', partial, icon, img, num: String(best.idx + 1), label: '#' + (best.idx + 1) + (perSlot ? ' ' + best.slot : '') + t, cls: tip(best.cls + ' ' + (perSlot || 'rank #' + (best.idx + 1))) };
  }

  // Summaries are remembered across page loads (3 days), per class / sort / expansion, so a reload
  // or the next raid night shows known items instantly and only new ones go to RaidLoot.
  const PCACHE_TTL = 3 * 24 * 3600 * 1000, PCACHE_MAX = 600;
  let pcache = {};
  try { pcache = JSON.parse(GM_getValue('sumcache', '{}')) || {}; } catch (e) { pcache = {}; }
  const pkey = (name) => ['v2', norm(name), activeClass(), activeOrder(), activeWeaponOrder(), S.era, S.prestige, S.matchWeaponType ? 1 : 0].join('|');
  function pcacheGet(name) {
    const e = pcache[pkey(name)];
    return e && Date.now() - e.t < PCACHE_TTL ? e.s : null;
  }
  let pcacheTimer = null;
  function pcachePut(name, sum) {
    if (!sum || sum.partial || sum.state === 'pending' || sum.state === 'unknown') return;
    pcache[pkey(name)] = { t: Date.now(), s: sum };
    clearTimeout(pcacheTimer);
    pcacheTimer = setTimeout(() => {
      const now = Date.now();
      const keys = Object.keys(pcache).filter((k) => now - pcache[k].t < PCACHE_TTL).sort((a, b) => pcache[b].t - pcache[a].t);
      const kept = {}; keys.slice(0, PCACHE_MAX).forEach((k) => { kept[k] = pcache[k]; });
      pcache = kept;
      GM_setValue('sumcache', JSON.stringify(pcache));
    }, 1000);
  }

  // Background checks, two at a time with a short pause between, so a loot dump doesn't hammer RaidLoot.
  const bgQueue = [];
  let bgActive = 0;
  function bgCheck(name, start = true) {
    const key = norm(name);
    if (summaries.has(key)) return;
    const remembered = pcacheGet(name);
    if (remembered) { summaries.set(key, remembered); return; }   // known from an earlier visit: no request
    summaries.set(key, { state: 'pending', label: '…' });
    bgQueue.push(name);
    bgQueue.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));   // same order as the list
    if (start) pumpBg();
  }
  const BG_PAUSE = 400; // ms between lookups
  function pumpBg() {
    while (bgActive < 2 && bgQueue.length) {
      const name = bgQueue.shift();
      bgActive++;
      const key = pkey(name);                              // class/era may change while the lookup is running:
      const current = () => pkey(name) === key;            // then the answer is stale and a new lookup is queued
      evaluate(name)
        .then((ev) => { if (!current()) return; const sum = summarize(ev); summaries.set(norm(name), sum); pcachePut(name, sum); })
        .catch(() => { if (current()) summaries.set(norm(name), { state: 'unknown', label: '?' }); })
        .finally(() => { renderAuctions(); setTimeout(() => { bgActive--; pumpBg(); }, BG_PAUSE); });
    }
  }

  let seq = 0, lastName = '';
  async function lookup(name) {
    name = cleanName(name);
    if (!name) return;
    lastName = name;
    openPanel();
    input.value = name;
    renderAuctions();                                   // highlight it in the list + on its tab badge
    const selChip = chips.querySelector('.odr-sel');
    if (selChip && selChip.scrollIntoView) selChip.scrollIntoView({ block: "nearest" });
    body.scrollTop = 0;
    const my = ++seq;
    const local = localKind(name);
    if (local) { body.innerHTML = localCardHtml(name, local); return; }
    body.innerHTML = `<div class="odr-muted">Looking up “${esc(name)}” on RaidLoot…</div>`;
    try {
      const ev = await evaluate(name);
      if (my !== seq) return;
      summaries.set(norm(name), summarize(ev));
      pcachePut(name, summaries.get(norm(name)));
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
    currentAuctions.forEach((n) => { if (S.autoAuctions && !localKind(n)) bgCheck(n, false); });
    pumpBg();
    renderAuctions();
  }

  // ---------------------------------------------------------------- page hooks
  function addBtn(host, getName, text = '🔍') {
    if (host.querySelector(':scope > .odr-btn')) return;
    const b = document.createElement('span');
    b.className = 'odr-btn';
    b.title = 'Check on RaidLoot';
    b.textContent = text;
    const swallow = (e) => { e.preventDefault(); e.stopPropagation(); };
    ['pointerdown', 'mousedown', 'mouseup'].forEach((t) => b.addEventListener(t, swallow));
    b.addEventListener('click', (e) => { swallow(e); lookup(getName()); });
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
      const sel = norm(n) === norm(lastName) ? ' odr-sel' : '';
      const mini = (s.img && S.badgeStyle !== 'slot')
        ? `<span class="odr-mini"><span class="odr-ib odr-ib-${s.state}" style="width:16px;height:16px;border-width:1px;background-image:url('${esc(s.img)}')"></span></span>`
        : (s.icon ? `<span class="odr-mini"><span class="odr-ib odr-ib-${s.state}" style="width:16px;height:16px;border-width:1px">${shapeSvg(s.icon)}</span></span>` : '');
      return `<span class="odr-chip odr-c-${s.state}${sel}" data-name="${esc(n)}" title="${esc(s.cls || '')}">${mini}${esc(n)}${s.label ? ` <b>${esc(s.label)}</b>` : ''}</span>`;
    }).join('');
    const out = sorted.length
      ? `<div class="odr-muted odr-chiphead">Open auctions (${sorted.length}, A–Z)${hidden ? ` · ${hidden} hidden` : ''}</div>${html}`
      : '';
    // Compare with what we last wrote (not innerHTML, which the browser re-serialises), so chips
    // are only rebuilt when something changed and clicks aren't lost mid-rebuild.
    if (chips.dataset.key !== out) { chips.innerHTML = out; chips.dataset.key = out; }

    // Badge on each OpenDKP auction tab: rank / armor slot + tier / spell level.
    auctionTabs.forEach(({ tab, name }) => {
      const b = tab.querySelector(':scope > .odr-btn');
      if (!b) return;
      const s = summaryOf(name);
      const key = s ? `${S.badgeStyle}|${s.img || ''}|${s.icon || 'other'}|${s.state}|${s.num || ''}` : 'none';
      if (b.dataset.key !== key) {
        b.dataset.key = key;
        if (s) b.innerHTML = badgeHtml(s, 28);
        else b.textContent = '🔍';
      }
      const cls = 'odr-btn odr-badgebtn' + (s ? ' odr-c-' + s.state : '') + (docked && norm(name) === norm(lastName) ? ' odr-selbadge' : '');
      if (b.className !== cls) b.className = cls;
      const tip = (s && s.cls) || 'Check on RaidLoot';
      if (b.title !== tip) b.title = tip;
    });

    // Toggle button: who you're bidding as, and how many open auctions that class can use.
    const relevant = sorted.filter((n) => { const k = localKind(n); return !(k && (k.type === 'dream' || k.type === 'container')); });
    const usable = relevant.map(summaryOf).filter((s) => s && !['pending', 'no', 'unknown', 'ignored'].includes(s.state)).length;
    const who = (S.activeChar ? S.activeChar + ' ' : '') + '(' + CLASSES[activeClass()] + ')';
    const t = `⚖ ${who}` + (relevant.length ? ` · ${usable}/${relevant.length} usable` : '');
    if (S.enabled && toggle.textContent !== t) toggle.textContent = t;
  }

  // The character picked in OpenDKP's "Character Select" dropdown (a PrimeNG dropdown whose label is the name).
  let lastDropdownChar = null;
  function selectedChar() {
    const names = new Set(knownChars());
    for (const el of document.querySelectorAll('.p-dropdown-label, [role=combobox]')) {
      if (panel.contains(el)) continue;
      const t = el.textContent.trim();
      if (names.has(t)) return t;
    }
    return null;
  }
  function followCharacterDropdown() {
    const sel = selectedChar();
    if (!sel || sel === lastDropdownChar) return;
    lastDropdownChar = sel;
    if (sel !== S.activeChar) { S.activeChar = sel; profileChanged(); }
  }

  // On one of your own character pages (#/characters/<id>), remember that character's class.
  function learnClass() {
    if (!/^#\/characters\/\d+/.test(location.hash)) return;
    const name = (document.querySelector('input[placeholder="Enter name here..."]') || {}).value;
    const cls = toRLClass((document.querySelector('input[placeholder="Class"]') || {}).value);
    if (!name || !cls) return;
    const n = name.trim();
    if (!knownChars().includes(n) || S.charClass[n] === cls) return;
    S.charClass[n] = cls;
    if (n === S.activeChar) profileChanged(); else { saveSettings(); renderWho(); }
  }

  function scan() {
    if (!S.enabled) { toggle.textContent = '⚖ off'; toggle.title = 'Loot check is off. Click to turn it back on.'; return; }
    toggle.title = 'Show / hide the Loot check panel (Alt+L)';
    followCharacterDropdown();
    learnClass();
    renderWho();

    // 1) Auction tabs (PrimeNG tab view headers)
    const tabs = document.querySelectorAll('.p-tabview-nav li .p-tabview-nav-link, .p-tabview-nav li > a');
    const current = [], tabList = [];
    tabs.forEach((tab) => {
      const name = auctionName(tab);
      if (!name || /^welcome$/i.test(name) || name.length > 90) return;
      current.push(name);
      tabList.push({ tab, name });
      addBtn(tab, () => auctionName(tab), '…');
      if (!tab.classList.contains('odr-tabhost')) tab.classList.add('odr-tabhost');   // badge sits to the right of bar + name
    });
    currentAuctions = current;
    auctionTabs = tabList;
    // Classify first: Remnants, Dream Fragments, containers and remembered items are shown straight away
    // (renderAuctions draws them); only the rest is queued for RaidLoot, A–Z.
    renderAuctions();
    if (S.autoAuctions) {
      current.filter((n) => !localKind(n)).forEach((n) => bgCheck(n, false));   // queue everything, then start
      renderAuctions();
      pumpBg();
    }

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
  setInterval(() => { if (S.enabled) learnClass(); }, 1500);   // form values load without DOM changes
  docked = !!(S.enabled && S.panelOpen);
  applyDock();
  scan();
})();

})();
