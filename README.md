# Cookie Clicker – Gardener Bot

Runs the Farm garden for you. Settings and a live status are in the game's **Options** menu, in the
"Gardener Bot" section.

## Modes

**Unlock seeds** (default): works through every seed in order. For each one it plants the parent
plants in rows with empty rows between them, so every empty tile touches both parents. When a seed
you don't have yet sprouts, it's protected and harvested as soon as it's mature, which unlocks it.
Anything else that sprouts in an empty row (weeds, extra parents) is pulled up so the spot stays
free. Special cases:

- **Meddleweed** – the plot is left empty for weeds to appear.
- **Brown Mold / Crumbspore** – old Meddleweed is pulled up, which can drop them.
- **Juicy Queenbeet** – rings of 8 Queenbeets around an empty center.

If a seed never sprouts (some need a bigger plot), press **Skip** in Options.

**Keep planted**: fills the plot with one seed you choose, optionally harvesting each plant as soon
as it's mature (for harvest rewards like Bakeberry's). Unlock mode switches to this once it has
nothing left to breed.

The bot never spends more than 1% of your bank on a single seed (adjustable).

## Install (pick one)

**Cookie Clicker Mod Manager (browser):** add this URL as a mod:

    https://cdn.jsdelivr.net/gh/jacksonjhorwath-code/Cookie-Clicker-Gardener@main/main.js

jsDelivr caches `@main`; after an update, use a commit hash instead of `main` to get it right away.

**Steam:** copy `main.js` and `info.txt` into
`<Cookie Clicker install>/resources/app/mods/local/gardener/`, then enable it in Options → Mods.

**Tampermonkey:** paste `main.js` into a new userscript.

Runs alongside the FtHoF Combo Bot and the Stock Broker Bot; each adds its own section to Options.

## Tips

- Wood chips soil makes mutations happen more often; fertilizer makes plants grow faster.
- A bigger plot (higher Farm level) gives more empty tiles and more chances per tick.
