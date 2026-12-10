# Cookie Clicker – Gardener Bot

Runs the Farm garden for you. Settings and a live status are in the game's **Options** menu, in the
"Gardener Bot" section.

## Modes

**Unlock seeds** (default) breeds every seed you don't have:

- **Order:** for each seed it could breed now, it estimates the garden ticks needed (parents growing
  to maturity, the expected wait for the mutation given its chance and the number of usable empty
  tiles, and the seed's own growth), weighs that against how many other seeds it leads to, and goes
  for the best one. Seeds with several recipes use whichever suits the plot best.
- **Layout:** it tries rows, columns and rings in every alignment and uses the one with the most
  empty tiles that meet the recipe on your plot size. Seeds that can't be bred on your plot are
  listed as needing a bigger plot and retried once the Farm levels up.
- **Timing:** the slowest-growing parent is planted first and faster ones are held back, so every
  parent matures at about the same time (also when a parent dies and is replanted).
- **New seeds** are protected and harvested as soon as they're mature, which unlocks them. Anything
  else that sprouts in a mutation spot is pulled up.
- **Weeds:** Meddleweed is bred by leaving the plot empty; Brown Mold and Crumbspore by pulling up
  old Meddleweed.

If a seed never sprouts, press **Skip** in Options.

**Keep planted** fills the plot with one seed you choose, optionally harvesting each plant as soon
as it's mature (for harvest rewards like Bakeberry's). Unlock mode switches to this once it has
nothing left to breed.

## Plants you already have

Whatever is in the garden when the bot first starts is yours and is left alone: nothing of yours is
pulled or harvested, so a mutation setup you built keeps working. While your plants are there the bot
doesn't plant or change soil; it only harvests new seeds once they're ripe (unlocking them) and
clears already-unlocked sprouts from empty tiles so mutation spots stay open. It takes over each tile
once your plant there is gone, or straight away with **Take over now** in Options.

To plant something by hand later, turn the bot off, plant, and turn it back on: everything in the
garden is protected again. Juicy Queenbeets are never pulled early, only harvested when ripe.

## Soil and spending

- **Auto soil:** fertilizer while no parent is mature (faster growth), wood chips once every parent
  has a mature plant (more mutations). Respects the game's 10-minute soil cooldown and farm
  requirements.
- **Spending:** garden spending never takes your bank below 50% of its high over the last 10 minutes
  (adjustable).

## Install (pick one)

**Cookie Clicker Mod Manager (browser):** add this URL as a mod:

    https://cdn.jsdelivr.net/gh/jacksonjhorwath-code/Cookie-Clicker-Gardener@main/main.js

jsDelivr caches `@main`; after an update, use a commit hash instead of `main` to get it right away.

**Steam:** copy `main.js` and `info.txt` into
`<Cookie Clicker install>/resources/app/mods/local/gardener/`, then enable it in Options → Mods.

**Tampermonkey:** paste `main.js` into a new userscript.

Runs alongside the FtHoF Combo Bot and the Stock Broker Bot; each adds its own section to Options.

## Tips

- A bigger plot (higher Farm level) gives more empty tiles and more chances per tick. Juicy
  Queenbeet and Everdaisy need at least a 3×3 plot.
