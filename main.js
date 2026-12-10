// ==UserScript==
// @name         Cookie Clicker – Gardener Bot
// @namespace    https://example.local/
// @version      1.0
// @description  Manages the Farm garden: breeds and unlocks every seed, or keeps the plot planted with a chosen seed
// @match        https://orteil.dashnet.org/cookieclicker/*
// @match        http://orteil.dashnet.org/cookieclicker/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==
// Works as a Tampermonkey userscript, a Cookie Clicker Mod Manager mod (load by URL),
// or a Steam local mod (mods/local/gardener/main.js + info.txt). Settings live in Options.

(function () {
  'use strict';

  // ---------- Settings (persisted) ----------
  const KEY = 'ccGardener.v1';
  const defaults = {
    enabled: true,
    mode: 'unlock',          // 'unlock': breed and unlock seeds · 'plant': keep the plot filled with plantKey
    plantKey: 'bakerWheat',  // seed used in 'plant' mode (and once every seed is unlocked)
    harvestMature: false,    // 'plant' mode: harvest plants as soon as they're mature (for harvest rewards)
    maxSpendPct: 1,          // never spend more than this % of the bank on a single seed
    skip: [],                // targets the player chose to skip (internal)
    tries: {},               // garden ticks spent on each target (internal)
    log: [],                 // recent events (internal)
  };
  const S = Object.assign({}, defaults, JSON.parse(localStorage.getItem(KEY) || '{}'));
  const save = () => localStorage.setItem(KEY, JSON.stringify(S));

  // How to breed each seed, in the order the bot works through them.
  // parents: plant keys that must be next to an empty tile (one key = several of that plant).
  // layout: 'rows' (default), 'ring' (8 around one empty tile) or 'weeds' (leave the plot empty).
  const RECIPES = [
    { key: 'thumbcorn', parents: ['bakerWheat'] },
    { key: 'cronerice', parents: ['bakerWheat', 'thumbcorn'] },
    { key: 'gildmillet', parents: ['cronerice', 'thumbcorn'] },
    { key: 'clover', parents: ['bakerWheat', 'gildmillet'] },
    { key: 'shimmerlily', parents: ['clover', 'gildmillet'] },
    { key: 'elderwort', parents: ['shimmerlily', 'cronerice'] },
    { key: 'bakeberry', parents: ['bakerWheat'] },
    { key: 'meddleweed', layout: 'weeds', parents: [] },
    { key: 'brownMold', layout: 'weeds', parents: [], needs: ['meddleweed'] },
    { key: 'crumbspore', layout: 'weeds', parents: [], needs: ['meddleweed'] },
    { key: 'whiteMildew', parents: ['brownMold'] },
    { key: 'chocoroot', parents: ['bakerWheat', 'brownMold'] },
    { key: 'whiteChocoroot', parents: ['chocoroot', 'whiteMildew'] },
    { key: 'greenRot', parents: ['whiteMildew', 'clover'] },
    { key: 'keenmoss', parents: ['greenRot', 'brownMold'] },
    { key: 'wardlichen', parents: ['cronerice', 'whiteMildew'] },
    { key: 'drowsyfern', parents: ['chocoroot', 'keenmoss'] },
    { key: 'queenbeet', parents: ['chocoroot', 'bakeberry'] },
    { key: 'duketater', parents: ['queenbeet'] },
    { key: 'queenbeetLump', layout: 'ring', parents: ['queenbeet'] },
    { key: 'whiskerbloom', parents: ['shimmerlily', 'whiteChocoroot'] },
    { key: 'chimerose', parents: ['shimmerlily', 'whiskerbloom'] },
    { key: 'nursetulip', parents: ['whiskerbloom'] },
    { key: 'tidygrass', parents: ['bakerWheat', 'whiteChocoroot'] },
    { key: 'everdaisy', parents: ['tidygrass', 'elderwort'] },
    { key: 'glovemorel', parents: ['crumbspore', 'thumbcorn'] },
    { key: 'cheapcap', parents: ['crumbspore', 'shimmerlily'] },
    { key: 'doughshroom', parents: ['crumbspore'] },
    { key: 'foolBolete', parents: ['doughshroom', 'greenRot'] },
    { key: 'wrinklegill', parents: ['crumbspore', 'brownMold'] },
    { key: 'shriekbulb', parents: ['elderwort'] },
    { key: 'ichorpuff', parents: ['elderwort', 'crumbspore'] },
    { key: 'goldenClover', parents: ['bakerWheat', 'gildmillet'] },
  ];

  // ---------- Game access ----------
  const G = () => window.Game;
  const garden = () => {
    const g = G();
    const farm = g && g.Objects && g.Objects['Farm'];
    return farm && farm.minigameLoaded ? farm.minigame : null;
  };
  const plantByKey = (M, k) => M.plants && M.plants[k];
  const nameOf = (M, k) => (plantByKey(M, k) || {}).name || k;
  let lastStep = null;

  function note(text) {
    S.log.unshift(text);
    S.log.length = Math.min(S.log.length, 6);
    save();
  }

  function unlockedTiles(M) {
    const tiles = [];
    for (let y = 0; y < 6; y++) {
      for (let x = 0; x < 6; x++) {
        if (typeof M.isTileUnlocked !== 'function' || M.isTileUnlocked(x, y)) tiles.push([x, y]);
      }
    }
    return tiles;
  }

  // ---------- Planning ----------
  function currentTarget(M) {
    if (S.mode !== 'unlock') return null;
    for (const r of RECIPES) {
      const p = plantByKey(M, r.key);
      if (!p || p.unlocked || S.skip.includes(r.key)) continue;
      const deps = [...r.parents, ...(r.needs || [])];
      if (deps.every(k => plantByKey(M, k) && plantByKey(M, k).unlocked)) return r;
    }
    return null;
  }

  // What each tile should hold: a plant key, or null for "keep empty for mutations".
  function layout(M, recipe) {
    const tiles = unlockedTiles(M);
    const plan = {};
    if (!recipe) {   // plant mode
      for (const [x, y] of tiles) plan[`${x},${y}`] = S.plantKey;
      return plan;
    }
    if (recipe.layout === 'weeds') {
      for (const [x, y] of tiles) plan[`${x},${y}`] = null;
      return plan;
    }
    const xs = [...new Set(tiles.map(t => t[0]))].sort((a, b) => a - b);
    const ys = [...new Set(tiles.map(t => t[1]))].sort((a, b) => a - b);
    if (recipe.layout === 'ring') {
      // 3×3 blocks: parents all around, the center left empty.
      for (const [x, y] of tiles) {
        const cx = (x - xs[0]) % 3 === 1, cy = (y - ys[0]) % 3 === 1;
        plan[`${x},${y}`] = cx && cy ? null : recipe.parents[0];
      }
      return plan;
    }
    // Rows: parent rows with empty rows between them.
    const parentRows = ys.filter((y, i) => i % 2 === 0);
    const two = recipe.parents.length > 1;
    for (const [x, y] of tiles) {
      const ri = parentRows.indexOf(y);
      if (ri < 0) { plan[`${x},${y}`] = null; continue; }
      let k = recipe.parents[0];
      if (two) {
        // Whole rows alternate when there are 2+ parent rows; otherwise alternate within the row.
        k = parentRows.length >= 2 ? recipe.parents[ri % 2] : recipe.parents[xs.indexOf(x) % 2];
      }
      plan[`${x},${y}`] = k;
    }
    return plan;
  }

  // ---------- Acting ----------
  function plantSeed(M, plant, x, y) {
    const g = G();
    const cost = typeof M.getCost === 'function' ? M.getCost(plant) : 0;
    if (!plant.unlocked || cost > g.cookies * S.maxSpendPct / 100) return false;
    if (typeof M.useTool === 'function') M.useTool(plant.id, x, y);
    const tile = M.plot[y][x];
    return tile[0] === plant.id + 1;
  }

  function uproot(M, x, y) {
    M.harvest(x, y, 1);
    return M.plot[y][x][0] === 0;
  }

  function tend() {
    const M = garden();
    if (!M || !M.plot || M.freeze) return;

    // Count garden ticks spent on the current target.
    const target = currentTarget(M);
    if (lastStep !== null && M.nextStep !== lastStep && target) {
      S.tries[target.key] = (S.tries[target.key] || 0) + 1;
      save();
    }
    lastStep = M.nextStep;

    const plan = layout(M, target);
    for (const [x, y] of unlockedTiles(M)) {
      const tile = M.plot[y][x];
      const plant = tile[0] > 0 ? M.plantsById[tile[0] - 1] : null;
      const age = tile[1];
      const want = plan[`${x},${y}`];

      if (plant) {
        const mature = age >= plant.mature;
        // A seed you don't have yet: protect it, harvest when mature to unlock it.
        if (!plant.unlocked) {
          if (mature) {
            M.harvest(x, y, 1);
            if (plant.unlocked) note(`Unlocked ${plant.name}!`);
          }
          continue;
        }
        if (want === plant.key) {
          if (!target && S.harvestMature && mature) M.harvest(x, y, 1);   // plant mode rewards
          continue;
        }
        // Meddleweed hunting Brown Mold / Crumbspore: pull it up late, when it's most likely to drop them.
        if (target && target.layout === 'weeds' && plant.key === 'meddleweed' && age < 80) continue;
        if (uproot(M, x, y)) {
          const spawned = M.plot[y][x][0] > 0 ? M.plantsById[M.plot[y][x][0] - 1] : null;
          if (spawned && !spawned.unlocked) note(`${spawned.name} sprouted from ${plant.name}`);
        }
        continue;
      }

      if (want) {
        const p = plantByKey(M, want);
        if (p) plantSeed(M, p, x, y);
      }
    }
  }

  // ---------- UI: section in the game's Options menu ----------
  function seedOptions(M) {
    if (!M) return `<option value="${S.plantKey}">${S.plantKey}</option>`;
    return M.plantsById.filter(p => p.unlocked).map(p =>
      `<option value="${p.key}" ${p.key === S.plantKey ? 'selected' : ''}>${p.name}</option>`).join('');
  }

  function optionsHTML() {
    const M = garden();
    const btn = (attr, extra = '') => `<a class="smallFancyButton prefButton option" ${attr}${extra}></a>`;
    const field = 'style="margin-right:6px;background:#111;color:#fff;border:1px solid #666;padding:2px 4px"';
    return `<div class="title">Gardener Bot</div>` +
      `<div class="listing">${btn('data-ccg-toggle="enabled" data-name="Gardener"')}<label>(Master switch for the garden bot.)</label></div>` +
      `<div class="listing">${btn('data-ccg-mode')}<label>(Unlock seeds: breed every seed you don't have. Keep planted: fill the plot with one seed.)</label></div>` +
      `<div class="listing"><select data-ccg-seed ${field}>${seedOptions(M)}</select>` +
      `<label>Seed for Keep planted (also used once every seed is unlocked)</label></div>` +
      `<div class="listing">${btn('data-ccg-toggle="harvestMature" data-name="Harvest when mature"')}<label>(Keep planted: harvest plants as they mature, for harvest rewards.)</label></div>` +
      `<div class="listing"><input type="number" data-ccg-num="maxSpendPct" value="${S.maxSpendPct}" ${field} style="width:70px">` +
      `<label>Max % of bank per seed</label></div>` +
      `<div class="listing">${btn('data-ccg-skip')}<label>(Move on if the current target never sprouts.)</label></div>` +
      `<div class="listing"><div id="ccg-status" style="line-height:1.6;opacity:.9"></div></div>`;
  }

  function paintOptions() {
    for (const a of document.querySelectorAll('[data-ccg-toggle]')) {
      const on = !!S[a.dataset.ccgToggle];
      a.textContent = `${a.dataset.name} ${on ? 'ON' : 'OFF'}`;
      a.classList.toggle('off', !on);
    }
    const m = document.querySelector('[data-ccg-mode]');
    if (m) m.textContent = `Mode: ${S.mode === 'unlock' ? 'Unlock seeds' : 'Keep planted'}`;
    const sk = document.querySelector('[data-ccg-skip]');
    const M = garden(), t = M && currentTarget(M);
    if (sk) {
      sk.textContent = t ? `Skip ${t ? nameOf(M, t.key) : ''}` : (S.skip.length ? 'Clear skipped targets' : 'Skip target');
      sk.classList.toggle('off', !t && !S.skip.length);
    }
  }

  function injectOptions() {
    const g = G();
    const menu = document.getElementById('menu');
    if (g.onMenu !== 'prefs' || !menu || document.getElementById('ccg-options')) return;
    const sec = document.createElement('div');
    sec.className = 'subsection';
    sec.id = 'ccg-options';
    sec.innerHTML = optionsHTML();
    const first = menu.querySelector('.subsection');
    if (first) first.parentNode.insertBefore(sec, first); else menu.appendChild(sec);
    sec.addEventListener('click', e => {
      const a = e.target.closest('[data-ccg-toggle],[data-ccg-mode],[data-ccg-skip]');
      if (!a) return;
      if (typeof window.PlaySound === 'function') window.PlaySound('snd/tick.mp3');
      if (a.dataset.ccgToggle) S[a.dataset.ccgToggle] = !S[a.dataset.ccgToggle];
      if ('ccgMode' in a.dataset) S.mode = S.mode === 'unlock' ? 'plant' : 'unlock';
      if ('ccgSkip' in a.dataset) {
        const M = garden(), t = M && currentTarget(M);
        if (t) { S.skip.push(t.key); note(`Skipped ${nameOf(M, t.key)}`); } else S.skip = [];
      }
      save();
      paintOptions();
      renderStatus();
    });
    sec.addEventListener('change', e => {
      if ('ccgSeed' in e.target.dataset) { S.plantKey = e.target.value; save(); return; }
      const k = e.target.dataset.ccgNum;
      if (!k) return;
      const v = Number(e.target.value);
      if (Number.isFinite(v)) { S[k] = v; save(); } else e.target.value = S[k];
    });
    paintOptions();
    renderStatus();
  }

  // The game rebuilds the Options menu from scratch whenever it redraws it, so re-add our section each time.
  function hookMenu() {
    const g = G();
    if (g.__ccgMenuHooked || typeof g.UpdateMenu !== 'function') return;
    const orig = g.UpdateMenu;
    g.UpdateMenu = function () {
      const out = orig.apply(this, arguments);
      try { injectOptions(); } catch (e) { /* never break the game's menu */ }
      return out;
    };
    g.__ccgMenuHooked = true;
    if (g.onMenu === 'prefs') g.UpdateMenu();
  }

  function renderStatus() {
    const el = document.getElementById('ccg-status');
    if (!el) return;
    const M = garden();
    if (!M || !M.plot) { el.innerHTML = 'Garden not unlocked (needs a Farm at level 1+).'; return; }
    const total = M.plantsById.length;
    const have = M.plantsById.filter(p => p.unlocked).length;
    let line;
    if (S.mode === 'unlock') {
      const t = currentTarget(M);
      if (t) {
        const how = t.layout === 'weeds'
          ? (t.key === 'meddleweed' ? 'leaving the plot empty for weeds' : 'pulling up old Meddleweed')
          : `next to ${t.parents.map(k => nameOf(M, k)).join(' + ')}` + (t.layout === 'ring' ? ' (ring of 8)' : '');
        line = `Breeding <b>${nameOf(M, t.key)}</b> ${how} · ${S.tries[t.key] || 0} garden ticks so far`;
      } else {
        line = have >= total ? 'Every seed unlocked! Keeping the plot planted.'
          : 'No seed can be bred with what you have' + (S.skip.length ? ' (some targets skipped)' : '') + '. Keeping the plot planted.';
      }
    } else {
      line = `Keeping the plot planted with ${nameOf(M, S.plantKey)}`;
    }
    el.innerHTML =
      (S.enabled ? '' : '<b>Gardener is OFF</b><br>') +
      (M.freeze ? 'Garden is frozen – nothing grows.<br>' : '') +
      `Seeds unlocked: ${have}/${total}<br>${line}` +
      (S.log.length ? `<br>Recent: ${S.log.join(' · ')}` : '');
  }

  // ---------- Main loop ----------
  function tick() {
    const g = G();
    if (!g || !g.ready) return;
    hookMenu();
    if (S.enabled) tend();
    renderStatus();
  }

  if (window.__ccgLoaded) return;   // don't start twice
  window.__ccgLoaded = true;
  if (window.Game && Game.registerMod) {
    Game.registerMod('gardener', { init() { setInterval(tick, 2000); } });
  } else {
    setInterval(tick, 2000);
  }
})();
