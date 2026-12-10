// ==UserScript==
// @name         Cookie Clicker – Gardener Bot
// @namespace    https://example.local/
// @version      2.1
// @description  Manages the Farm garden: plans the best order to unlock every seed, times parent planting, switches soil, or keeps the plot planted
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
    plantKey: 'bakerWheat',  // seed used in 'plant' mode (and once nothing is left to breed)
    harvestMature: false,    // 'plant' mode: harvest plants as soon as they're mature (for harvest rewards)
    spendPct: 50,            // never let garden spending take the bank below (100 - this)% of its recent high
    autoSoil: true,          // fertilizer while parents grow, wood chips once mutations can happen
    skip: [],                // targets the player chose to skip (internal)
    tries: {},               // garden ticks spent on each target (internal)
    target: null,            // current breeding target (internal)
    log: [],                 // recent events (internal)
    adopted: false,          // has the bot taken stock of plants that were already in the garden (internal)
    protect: {},             // "x,y" → plant id of the player's own plants, left alone until they're gone (internal)
  };
  const S = Object.assign({}, defaults, JSON.parse(localStorage.getItem(KEY) || '{}'));
  delete S.maxSpendPct;      // replaced by spendPct
  const save = () => localStorage.setItem(KEY, JSON.stringify(S));

  // Breeding recipes. Each seed has one or more ways to get it:
  //   need: mature neighbours required around an empty tile, by plant key
  //   young: parents that count at any age (no need to wait for them to mature)
  //   chance: mutation chance per qualifying empty tile per garden tick
  //   weeds: the seed comes from weeds instead of parents ('spawn' = Meddleweed, 'uproot' = pulling up old Meddleweed)
  const RECIPES = {
    thumbcorn: [{ need: { bakerWheat: 2 }, chance: 0.05 }],
    cronerice: [{ need: { bakerWheat: 1, thumbcorn: 1 }, chance: 0.01 }],
    gildmillet: [{ need: { cronerice: 1, thumbcorn: 1 }, chance: 0.03 }],
    clover: [{ need: { bakerWheat: 1, gildmillet: 1 }, chance: 0.03 }],
    goldenClover: [{ need: { bakerWheat: 1, gildmillet: 1 }, chance: 0.0007 }, { need: { clover: 4 }, chance: 0.0007 }],
    shimmerlily: [{ need: { clover: 1, gildmillet: 1 }, chance: 0.02 }],
    elderwort: [{ need: { shimmerlily: 1, cronerice: 1 }, chance: 0.01 }, { need: { wrinklegill: 1, cronerice: 1 }, chance: 0.002 }],
    bakeberry: [{ need: { bakerWheat: 2 }, chance: 0.001 }],
    meddleweed: [{ weeds: 'spawn' }],
    brownMold: [{ weeds: 'uproot' }, { need: { whiteMildew: 1 }, chance: 0.5 }],
    crumbspore: [{ weeds: 'uproot' }, { need: { doughshroom: 2 }, chance: 0.005 }],
    whiteMildew: [{ need: { brownMold: 1 }, chance: 0.5 }],
    chocoroot: [{ need: { bakerWheat: 1, brownMold: 1 }, young: ['brownMold'], chance: 0.1 }],
    whiteChocoroot: [{ need: { chocoroot: 1, whiteMildew: 1 }, young: ['whiteMildew'], chance: 0.1 }],
    greenRot: [{ need: { whiteMildew: 1, clover: 1 }, chance: 0.05 }],
    keenmoss: [{ need: { greenRot: 1, brownMold: 1 }, chance: 0.1 }],
    wardlichen: [{ need: { cronerice: 1, keenmoss: 1 }, chance: 0.005 }, { need: { cronerice: 1, whiteMildew: 1 }, chance: 0.005 }],
    drowsyfern: [{ need: { chocoroot: 1, keenmoss: 1 }, chance: 0.005 }],
    queenbeet: [{ need: { chocoroot: 1, bakeberry: 1 }, chance: 0.01 }],
    duketater: [{ need: { queenbeet: 2 }, chance: 0.001 }],
    queenbeetLump: [{ need: { queenbeet: 8 }, chance: 0.001 }],
    whiskerbloom: [{ need: { shimmerlily: 1, whiteChocoroot: 1 }, chance: 0.01 }],
    chimerose: [{ need: { shimmerlily: 1, whiskerbloom: 1 }, chance: 0.05 }],
    nursetulip: [{ need: { whiskerbloom: 2 }, chance: 0.05 }],
    tidygrass: [{ need: { bakerWheat: 1, whiteChocoroot: 1 }, chance: 0.002 }],
    everdaisy: [{ need: { tidygrass: 3, elderwort: 3 }, chance: 0.002 }],
    glovemorel: [{ need: { crumbspore: 1, thumbcorn: 1 }, chance: 0.02 }],
    cheapcap: [{ need: { crumbspore: 1, shimmerlily: 1 }, chance: 0.04 }],
    doughshroom: [{ need: { crumbspore: 2 }, chance: 0.005 }],
    foolBolete: [{ need: { doughshroom: 1, greenRot: 1 }, chance: 0.04 }],
    wrinklegill: [{ need: { crumbspore: 1, brownMold: 1 }, chance: 0.06 }],
    shriekbulb: [{ need: { elderwort: 5 }, chance: 0.001 }, { need: { wrinklegill: 1, elderwort: 1 }, chance: 0.001 }],
    ichorpuff: [{ need: { elderwort: 1, crumbspore: 1 }, chance: 0.002 }],
  };

  // ---------- Game access ----------
  const G = () => window.Game;
  const garden = () => {
    const g = G();
    const farm = g && g.Objects && g.Objects['Farm'];
    return farm && farm.minigameLoaded ? farm.minigame : null;
  };
  const plantByKey = (M, k) => M.plants && M.plants[k];
  const nameOf = (M, k) => (plantByKey(M, k) || {}).name || k;
  const isUnlocked = (M, k) => !!(plantByKey(M, k) && plantByKey(M, k).unlocked);
  const ageRate = p => Math.max(0.5, (p.ageTick || 5) + (p.ageTickR || 0) / 2);   // average age gained per garden tick
  const ticksTo = (p, age) => Math.max(0, Math.ceil((p.mature - age) / ageRate(p)));
  let lastStep = null;
  let soilLine = '';
  let peaks = [];   // [time, cookies] samples for the spending floor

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

  // ---------- Layouts ----------
  // Candidate layouts for a recipe on this plot. Each maps "x,y" → plant key, or null for an empty (mutation) tile.
  function candidateLayouts(M, need) {
    const tiles = unlockedTiles(M);
    const xs = [...new Set(tiles.map(t => t[0]))].sort((a, b) => a - b);
    const ys = [...new Set(tiles.map(t => t[1]))].sort((a, b) => a - b);
    const keys = Object.keys(need);
    const out = [];
    const build = fn => {
      const plan = {};
      for (const [x, y] of tiles) plan[`${x},${y}`] = fn(xs.indexOf(x), ys.indexOf(y));
      out.push(plan);
    };
    for (const byRow of [true, false]) {
      for (const parity of [0, 1]) {
        // Parent lines alternate with empty lines.
        const line = (i, j) => (byRow ? j : i), along = (i, j) => (byRow ? i : j);
        if (keys.length === 1) {
          build((i, j) => (line(i, j) % 2 === parity ? keys[0] : null));
        } else {
          // Whole parent lines alternate between the parents…
          build((i, j) => (line(i, j) % 2 === parity ? keys[Math.floor(line(i, j) / 2) % keys.length] : null));
          // …or the parents alternate along each line.
          build((i, j) => (line(i, j) % 2 === parity ? keys[along(i, j) % keys.length] : null));
        }
      }
    }
    // Rings: a parent all around each empty center (3×3 blocks, every alignment).
    for (let ox = 0; ox < 3; ox++) {
      for (let oy = 0; oy < 3; oy++) {
        build((i, j) => ((i + ox) % 3 === 1 && (j + oy) % 3 === 1 ? null : keys[(i + j) % keys.length]));
      }
    }
    return out;
  }

  // Empty tiles whose neighbours meet every requirement.
  function qualifyingTiles(plan, need) {
    let n = 0;
    for (const k in plan) {
      if (plan[k] !== null) continue;
      const [x, y] = k.split(',').map(Number);
      const count = {};
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const v = plan[`${x + dx},${y + dy}`];
          if (v) count[v] = (count[v] || 0) + 1;
        }
      }
      if (Object.keys(need).every(p => (count[p] || 0) >= need[p])) n++;
    }
    return n;
  }

  function bestLayout(M, need) {
    let best = null, bestN = 0;
    for (const plan of candidateLayouts(M, need)) {
      const n = qualifyingTiles(plan, need);
      if (n > bestN) { best = plan; bestN = n; }
    }
    return best ? { plan: best, tiles: bestN } : null;
  }

  // ---------- Choosing what to breed ----------
  // How many locked seeds a seed helps breed (directly).
  function dependents(M, key) {
    let n = 0;
    for (const k in RECIPES) {
      if (isUnlocked(M, k)) continue;
      if (RECIPES[k].some(r => (r.need && key in r.need) || (r.weeds === 'uproot' && key === 'meddleweed'))) n++;
    }
    return n;
  }

  // Planning only changes when a seed is unlocked or skipped, or the plot grows: cache it.
  let planCache = { sig: null, options: null, small: null };
  function planSig(M) {
    const tiles = unlockedTiles(M);
    return M.plantsById.map(p => (p.unlocked ? 1 : 0)).join('') + '|' + S.skip.join(',') + '|' +
      tiles.length + ':' + (tiles[0] || []).join(',');
  }
  function options(M) {
    const sig = planSig(M);
    if (planCache.sig !== sig) planCache = { sig, options: computeOptions(M), small: computeTooSmall(M) };
    return planCache.options;
  }
  function tooSmallFor(M) {
    options(M);
    return planCache.small;
  }

  // Every way to breed a locked seed right now, with an estimate of how many garden ticks it takes.
  function computeOptions(M) {
    const res = [];
    for (const key in RECIPES) {
      const p = plantByKey(M, key);
      if (!p || p.unlocked || S.skip.includes(key)) continue;
      for (const r of RECIPES[key]) {
        if (r.weeds) {
          if (r.weeds === 'uproot' && !isUnlocked(M, 'meddleweed')) continue;
          const plan = {};
          for (const [x, y] of unlockedTiles(M)) plan[`${x},${y}`] = null;
          res.push({ key, recipe: r, plan, tiles: Object.keys(plan).length,
            eta: r.weeds === 'spawn' ? 150 : 250, value: 1 + dependents(M, key) });
          continue;
        }
        const parents = Object.keys(r.need);
        if (!parents.every(k => isUnlocked(M, k))) continue;
        const lay = bestLayout(M, r.need);
        if (!lay) continue;   // impossible on this plot size
        const grow = Math.max(...parents.filter(k => !(r.young || []).includes(k))
          .map(k => ticksTo(plantByKey(M, k), 0)), 0);
        const wait = 1 / (r.chance * lay.tiles);
        const eta = grow + wait + ticksTo(p, 0);
        res.push({ key, recipe: r, plan: lay.plan, tiles: lay.tiles, eta, value: 1 + dependents(M, key) });
      }
    }
    return res;
  }

  function pickTarget(M) {
    if (S.mode !== 'unlock') return null;
    const opts = options(M);
    // Stick with the current target while it can still be bred.
    if (S.target) {
      const same = opts.filter(o => o.key === S.target.key && JSON.stringify(o.recipe) === S.target.recipe);
      if (same.length) return same[0];
    }
    let best = null;
    for (const o of opts) if (!best || o.value / o.eta > best.value / best.eta) best = o;
    S.target = best ? { key: best.key, recipe: JSON.stringify(best.recipe) } : null;
    if (best) note(`Breeding ${nameOf(M, best.key)} next (~${Math.round(best.eta)} ticks)`);
    save();
    return best;
  }

  // Seeds that can't be bred on this plot even though their parents are unlocked.
  function computeTooSmall(M) {
    const out = [];
    for (const key in RECIPES) {
      if (isUnlocked(M, key) || S.skip.includes(key)) continue;
      const ready = RECIPES[key].filter(r => r.need && Object.keys(r.need).every(k => isUnlocked(M, k)));
      if (ready.length && ready.every(r => !bestLayout(M, r.need)) && !RECIPES[key].some(r => r.weeds)) out.push(key);
    }
    return out;
  }

  // ---------- Spending ----------
  function spendFloor() {
    const g = G(), now = Date.now();
    peaks.push([now, g.cookies]);
    peaks = peaks.filter(([t]) => now - t < 10 * 60 * 1000);
    const high = Math.max(...peaks.map(p => p[1]));
    return high * (1 - S.spendPct / 100);
  }

  function plantSeed(M, plant, x, y, floor) {
    const g = G();
    const cost = typeof M.getCost === 'function' ? M.getCost(plant) : 0;
    if (!plant.unlocked || g.cookies - cost < floor) return false;
    if (typeof M.useTool === 'function') M.useTool(plant.id, x, y);
    return M.plot[y][x][0] === plant.id + 1;
  }

  // ---------- Soil ----------
  function setSoil(M, key) {
    const soil = M.soils && M.soils[key];
    if (!soil) return;
    if (M.soil === soil.id) { soilLine = `Soil: ${soil.name}`; return; }
    const farms = G().Objects['Farm'].amount;
    if (farms < (soil.req || 0)) { soilLine = `Soil: wants ${soil.name}, needs ${soil.req} farms`; return; }
    if (M.nextSoil > Date.now()) {
      soilLine = `Soil: switching to ${soil.name} in ${Math.ceil((M.nextSoil - Date.now()) / 60000)} min`;
      return;
    }
    const el = document.getElementById && document.getElementById('gardenSoil-' + soil.id);
    if (el && typeof el.click === 'function') el.click();   // the game's own soil button
    if (M.soil !== soil.id) {   // button not available: do what it does
      const turbo = typeof G().Has === 'function' && G().Has('Turbo-charged soil');
      M.nextSoil = Date.now() + (turbo ? 1 : 1000 * 60 * 10);
      M.soil = soil.id;
      M.toCompute = true;
      if (typeof M.computeStepT === 'function') M.computeStepT();
    }
    if (M.soil === soil.id) note(`Soil → ${soil.name}`);
    soilLine = `Soil: ${soil.name}`;
  }

  // Fertilizer while nothing needed is mature; wood chips once every parent has a mature plant.
  function chooseSoil(M, target, plan) {
    if (!S.autoSoil) { soilLine = ''; return; }
    if (target && !target.recipe.weeds) {
      const needMature = Object.keys(target.recipe.need).filter(k => !(target.recipe.young || []).includes(k));
      const matureOf = k => Object.keys(plan).some(pos => {
        if (plan[pos] !== k) return false;
        const [x, y] = pos.split(',').map(Number);
        const t = M.plot[y][x];
        return t[0] === plantByKey(M, k).id + 1 && t[1] >= plantByKey(M, k).mature;
      });
      const parentTile = pos => {
        const k = plan[pos];
        if (!k || !needMature.includes(k)) return false;
        const [x, y] = pos.split(',').map(Number);
        const t = M.plot[y][x];
        return t[0] === plantByKey(M, k).id + 1 && t[1] >= plantByKey(M, k).mature;
      };
      // Wood chips once mutations can happen; fertilizer only when no parent is mature; otherwise leave it.
      if (needMature.every(matureOf)) setSoil(M, 'woodchips');
      else if (!Object.keys(plan).some(parentTile)) setSoil(M, 'fertilizer');
      else soilLine = soilLine || '';
      return;
    }
    // Weeds, or keeping the plot planted: fertilizer while nothing is mature.
    const anyMature = unlockedTiles(M).some(([x, y]) => {
      const t = M.plot[y][x];
      return t[0] > 0 && t[1] >= M.plantsById[t[0] - 1].mature;
    });
    if (!anyMature || (target && target.recipe.weeds)) setSoil(M, 'fertilizer');
  }

  // ---------- The player's own plants ----------
  // Everything in the garden when the bot first starts (or is switched back on) belongs to the player.
  function adoptGarden(M) {
    S.protect = {};
    for (const [x, y] of unlockedTiles(M)) {
      const t = M.plot[y][x];
      if (t[0] > 0) S.protect[`${x},${y}`] = t[0];
    }
    S.adopted = true;
    const n = Object.keys(S.protect).length;
    if (n) note(`Leaving your ${n} plant${n === 1 ? '' : 's'} alone until they're done`);
    save();
  }

  // Forget protected tiles whose plant has died or been harvested.
  function protectedTiles(M) {
    let changed = false;
    for (const pos in S.protect) {
      const [x, y] = pos.split(',').map(Number);
      if (M.plot[y][x][0] !== S.protect[pos]) { delete S.protect[pos]; changed = true; }
    }
    if (changed) save();
    return Object.keys(S.protect).length;
  }

  // Harvest a ripe Juicy Queenbeet (sugar lump) or an unlocked-by-harvest seed; never pull them early.
  function ripeOnly(M, x, y, plant, age) {
    if (age < plant.mature) return;
    const wasLocked = !plant.unlocked;
    M.harvest(x, y, 1);
    if (!wasLocked && plant.key !== 'queenbeetLump') return;
    note(wasLocked ? `Unlocked ${plant.name}!` : 'Harvested a Juicy Queenbeet');
    S.target = null;
    save();
  }

  // While the player's plants are in the garden: no planting, no soil changes, nothing of theirs is touched.
  // New seeds are harvested when ripe, and already-unlocked sprouts in empty tiles are pulled to keep
  // mutation spots open.
  function tendAroundPlayer(M) {
    for (const [x, y] of unlockedTiles(M)) {
      const tile = M.plot[y][x];
      if (!tile[0]) continue;
      const plant = M.plantsById[tile[0] - 1];
      const mine = S.protect[`${x},${y}`] === tile[0];
      if (!plant.unlocked || plant.key === 'queenbeetLump') { ripeOnly(M, x, y, plant, tile[1]); continue; }
      if (mine) continue;
      M.harvest(x, y, 1);
    }
    soilLine = 'Soil: left as you set it';
  }

  // ---------- Tending ----------
  function tend() {
    const M = garden();
    if (!M || !M.plot || M.freeze) return;
    if (!S.adopted) adoptGarden(M);
    if (protectedTiles(M)) { tendAroundPlayer(M); return; }

    const target = pickTarget(M);
    if (lastStep !== null && M.nextStep !== lastStep && target) {
      S.tries[target.key] = (S.tries[target.key] || 0) + 1;
      save();
    }
    lastStep = M.nextStep;

    let plan = target ? target.plan : null;
    if (!plan) {
      plan = {};
      for (const [x, y] of unlockedTiles(M)) plan[`${x},${y}`] = S.plantKey;
    }
    const floor = spendFloor();

    // Timing: how long until every planned tile of each parent is mature (unplanted ones counted as planted now).
    const young = target ? target.recipe.young || [] : [];
    const remaining = {};
    for (const pos in plan) {
      const k = plan[pos];
      if (!k || young.includes(k)) continue;
      const p = plantByKey(M, k);
      if (!p) continue;
      const [x, y] = pos.split(',').map(Number);
      const t = M.plot[y][x];
      const r = t[0] === p.id + 1 ? ticksTo(p, t[1]) : ticksTo(p, 0);
      remaining[k] = Math.max(remaining[k] || 0, r);
    }

    for (const [x, y] of unlockedTiles(M)) {
      const tile = M.plot[y][x];
      const plant = tile[0] > 0 ? M.plantsById[tile[0] - 1] : null;
      const age = tile[1];
      const want = plan[`${x},${y}`];

      if (plant) {
        const mature = age >= plant.mature;
        // A seed you don't have yet, or a Juicy Queenbeet: never pulled, harvested once ripe.
        if (!plant.unlocked || (plant.key === 'queenbeetLump' && want !== plant.key)) {
          ripeOnly(M, x, y, plant, age);
          continue;
        }
        if (want === plant.key) {
          if (!target && S.harvestMature && mature) M.harvest(x, y, 1);   // keep-planted rewards
          continue;
        }
        // Hunting Brown Mold / Crumbspore: pull Meddleweed up late, when it's most likely to drop them.
        if (target && target.recipe.weeds === 'uproot' && plant.key === 'meddleweed' && age < 80) continue;
        M.harvest(x, y, 1);
        const now = M.plot[y][x];
        const spawned = now[0] > 0 ? M.plantsById[now[0] - 1] : null;
        if (spawned && !spawned.unlocked) note(`${spawned.name} sprouted from ${plant.name}`);
        continue;
      }

      if (!want) continue;
      const p = plantByKey(M, want);
      if (!p) continue;
      // Hold back faster-growing parents so every parent matures at about the same time.
      if (target && !young.includes(want)) {
        const others = Math.max(0, ...Object.keys(remaining).filter(k => k !== want).map(k => remaining[k]));
        if (ticksTo(p, 0) < others) continue;
      }
      plantSeed(M, p, x, y, floor);
    }

    chooseSoil(M, target, plan);
  }

  // ---------- UI: section in the game's Options menu ----------
  function seedOptions(M) {
    if (!M) return `<option value="${S.plantKey}">${S.plantKey}</option>`;
    return M.plantsById.filter(p => p.unlocked).map(p =>
      `<option value="${p.key}" ${p.key === S.plantKey ? 'selected' : ''}>${p.name}</option>`).join('');
  }

  function optionsHTML() {
    const M = garden();
    const btn = attr => `<a class="smallFancyButton prefButton option" ${attr}></a>`;
    const field = 'margin-right:6px;background:#111;color:#fff;border:1px solid #666;padding:2px 4px';
    return `<div class="title">Gardener Bot</div>` +
      `<div class="listing">${btn('data-ccg-toggle="enabled" data-name="Gardener"')}<label>(Master switch for the garden bot.)</label></div>` +
      `<div class="listing">${btn('data-ccg-mode')}<label>(Unlock seeds: breed every seed you don't have. Keep planted: fill the plot with one seed.)</label></div>` +
      `<div class="listing"><select data-ccg-seed style="${field}">${seedOptions(M)}</select>` +
      `<label>Seed for Keep planted (also used when nothing is left to breed)</label></div>` +
      `<div class="listing">${btn('data-ccg-toggle="harvestMature" data-name="Harvest when mature"')}<label>(Keep planted: harvest plants as they mature, for harvest rewards.)</label></div>` +
      `<div class="listing">${btn('data-ccg-toggle="autoSoil" data-name="Auto soil"')}<label>(Fertilizer while parents grow, wood chips once mutations can happen.)</label></div>` +
      `<div class="listing"><input type="number" data-ccg-num="spendPct" value="${S.spendPct}" style="width:70px;${field}">` +
      `<label>Max % of bank the garden may spend</label></div>` +
      `<div class="listing">${btn('data-ccg-skip')}<label>(Move on if the current target never sprouts.)</label></div>` +
      `<div class="listing">${btn('data-ccg-takeover')}<label>(Let the bot manage plants that were already in the garden. ` +
      `Until then it leaves them alone; turning the bot off and on protects anything you planted meanwhile.)</label></div>` +
      `<div class="listing"><div id="ccg-status" style="line-height:1.6;opacity:.9"></div></div>`;
  }

  function paintOptions() {
    for (const a of document.querySelectorAll('[data-ccg-toggle]')) {
      const on = !!S[a.dataset.ccgToggle];
      a.textContent = `${a.dataset.name} ${on ? 'ON' : 'OFF'}`;
      a.classList.toggle('off', !on);
    }
    const tk = document.querySelector('[data-ccg-takeover]');
    if (tk) {
      const n = Object.keys(S.protect).length;
      tk.textContent = n ? `Take over now (${n} of your plants)` : 'Take over now';
      tk.classList.toggle('off', !n);
    }
    const m = document.querySelector('[data-ccg-mode]');
    if (m) m.textContent = `Mode: ${S.mode === 'unlock' ? 'Unlock seeds' : 'Keep planted'}`;
    const sk = document.querySelector('[data-ccg-skip]');
    const M = garden();
    if (sk) {
      const t = M && S.target;
      sk.textContent = t ? `Skip ${nameOf(M, t.key)}` : (S.skip.length ? 'Clear skipped targets' : 'Skip target');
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
      const a = e.target.closest('[data-ccg-toggle],[data-ccg-mode],[data-ccg-skip],[data-ccg-takeover]');
      if (!a) return;
      if (typeof window.PlaySound === 'function') window.PlaySound('snd/tick.mp3');
      if (a.dataset.ccgToggle) {
        S[a.dataset.ccgToggle] = !S[a.dataset.ccgToggle];
        if (a.dataset.ccgToggle === 'enabled' && S.enabled) S.adopted = false;   // protect anything planted meanwhile
      }
      if ('ccgTakeover' in a.dataset) { S.protect = {}; note('Took over the whole garden'); }
      if ('ccgMode' in a.dataset) { S.mode = S.mode === 'unlock' ? 'plant' : 'unlock'; S.target = null; }
      if ('ccgSkip' in a.dataset) {
        const M = garden();
        if (S.target) { S.skip.push(S.target.key); note(`Skipped ${nameOf(M, S.target.key)}`); S.target = null; }
        else S.skip = [];
        if (M) pickTarget(M);
      }
      if ('ccgMode' in a.dataset) { const M = garden(); if (M) pickTarget(M); }
      save();
      paintOptions();
      renderStatus();
    });
    sec.addEventListener('change', e => {
      if ('ccgSeed' in e.target.dataset) { S.plantKey = e.target.value; save(); return; }
      const k = e.target.dataset.ccgNum;
      if (!k) return;
      const v = Number(e.target.value);
      if (Number.isFinite(v)) { S[k] = Math.max(0, Math.min(100, v)); save(); } else e.target.value = S[k];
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
      const t = S.target && options(M).find(o => o.key === S.target.key && JSON.stringify(o.recipe) === S.target.recipe);
      if (t) {
        const r = t.recipe;
        const how = r.weeds === 'spawn' ? 'leaving the plot empty for weeds'
          : r.weeds === 'uproot' ? 'pulling up old Meddleweed'
            : `next to ${Object.entries(r.need).map(([k, n]) => (n > 1 ? `${n} ` : '') + nameOf(M, k)).join(' + ')}` +
              ` on ${t.tiles} tile${t.tiles === 1 ? '' : 's'}`;
        line = `Breeding <b>${nameOf(M, t.key)}</b> ${how} · ~${Math.round(t.eta)} ticks expected, ` +
          `${S.tries[t.key] || 0} so far`;
      } else {
        line = have >= total ? 'Every seed unlocked! Keeping the plot planted.'
          : 'Nothing can be bred with what you have right now. Keeping the plot planted.';
      }
      const small = tooSmallFor(M);
      if (small.length) line += `<br>Needs a bigger plot: ${small.map(k => nameOf(M, k)).join(', ')}`;
    } else {
      line = `Keeping the plot planted with ${nameOf(M, S.plantKey)}`;
    }
    el.innerHTML =
      (S.enabled ? '' : '<b>Gardener is OFF</b><br>') +
      (M.freeze ? 'Garden is frozen – nothing grows.<br>' : '') +
      (Object.keys(S.protect).length
        ? `<b>Leaving your ${Object.keys(S.protect).length} plants alone</b> – only harvesting new seeds when ripe ` +
          'and clearing sprouts from empty tiles. The bot takes over once they\'re gone.<br>' : '') +
      `Seeds unlocked: ${have}/${total}<br>${line}` +
      (soilLine ? `<br>${soilLine}` : '') +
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
