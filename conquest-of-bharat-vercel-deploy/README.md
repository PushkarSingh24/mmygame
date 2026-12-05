# The Conquest of Bharat (improved build v0.4)

Alternate-history strategy RPG. A turn-based campaign map (96 provinces, 12 factions, 10 legendary commanders) with real-time battles, auto-resolve, formations and morale. Built with **Phaser 3** in plain JavaScript: no build step is needed for the website.

> **Art note:** `assets/maps/world_test.png` and `assets/regions/*` are placeholder images you supplied for testing. Several come from third-party sites or games and carry watermarks. Replace them with art you own or have licensed before you publish the game publicly.

## Run it

```bash
npm start            # serves the folder at http://localhost:3000   (needs Node)
# or: python3 -m http.server 3000
```
Open the page over http (not by double-clicking `index.html`): browsers block image loading from `file://`. The page loads Phaser from the cdnjs CDN, so it needs internet unless you run `npm run vendor`.

## Put it on Vercel (website test)

1. Push this folder to a GitHub repository (or use the Vercel CLI: `npx vercel`).
2. On vercel.com: **Add New > Project**, pick the repo.
3. Framework Preset: **Other**. Build Command: *empty*. Output Directory: *empty* (the repo root). Deploy.

`vercel.json` only adds cache headers. Saves use the browser's `localStorage`, so each player's save stays on their own device.

## Package it as an app (same source code)

```bash
npm install phaser@3.80.1 && npm run vendor   # bundle Phaser locally (offline)
npm run build                                 # copies the game into dist/
```
- **Desktop (Windows/macOS/Linux):** `npm i -D electron`, then `npm run electron`. Package with electron-builder or Tauri.
- **Android/iOS:** `npm i @capacitor/core @capacitor/cli`, `npx cap init`, `npx cap add android`, `npx cap copy`. `capacitor.config.json` already points at `dist`. The campaign map works with touch (drag, pinch); the battle scene still needs a keyboard and mouse.
- **PWA / any static host:** upload `dist/`.

I could not run the Electron or Capacitor wrappers here. Treat them as starting points.

## Controls

| Where | Input |
|---|---|
| Campaign | drag = pan, wheel / pinch = zoom (world, region, province views), click province, buttons on the left panel |
| Battle (third-person) | WASD move, mouse aim, left click attack, right click heavy, Space dodge, Q commander skill |
| Battle (both views) | Tab = tactical view, 1-5 select squad, Z X C V B = Standard / Shield Wall / Wedge / Ranged Line / Encirclement, H hold, R retreat, G follow, Esc withdraw |
| Battle (tactical) | left click select squad, right click move (ground) or attack-move (enemy), WASD / screen edge scroll, wheel zoom |

## Folder map

```
index.html                 page + script order
data/bharat_data.json      ALL game content (provinces, factions, units, generals, formations, rules)
data/gameData.js           generated copy of the JSON for the browser (npm run data)
src/sim/rules.js           pure battle maths (damage, morale states, formation slots)
src/sim/Battle.js          battle simulation (no Phaser): squads, AI, morale, arrows, skills, fort
src/campaign/Campaign.js   campaign logic (no Phaser): turns, economy, AI, diplomacy, events, saves
src/scenes/*.js            Phaser scenes: Boot, Menu, Campaign (map + panels), Battle (drawing + input)
src/ui/style.css           panels and menus
tests/                     node tests (npm test)
tools/                     make-data, vendor, build
electron/, capacitor.config.json   optional app wrappers
```
Edit **content** in `data/bharat_data.json`, then run `npm run data`. Balance numbers (morale, camera, arrows) live under `battleRules` and `campaignRules`.

## Phase map

| Phase | Status | Where |
|---|---|---|
| 0 Setup, data-driven content | done | `data/`, folder layout |
| 1 Core battle: movement, attacks, dodge, AI, health | done | `Battle.js`, `BattleScene.js` |
| 2 Tactical battle: Tab view, squads, formations, morale, skills, fort objective | done (no block, no order queues) | `Battle.js`, `rules.js` |
| 3 Campaign map, all 96 provinces, ownership, armies, recruitment, turns | done | `Campaign.js`, `CampaignScene.js` |
| 4 Campaign <-> battle link, auto-resolve | done | `battleSetup`, `autoResolve`, `applyBattleResult` |
| 5 Generals: XP, 30 levels, unlocks, commander assignment | done (no skill trees, no custom-character mode) | `Campaign.js` |
| 6 Upkeep, food, loyalty and rebellion, events, AI factions, diplomacy | done (simplified) | `Campaign.js` |
| 7 World expansion | all 96 provinces and 12 factions are in; no naval battles or per-region special rules yet | data |
| 8 UI, saving, polish | menu, panels, autosave, toasts; **no audio, no real sprites or animation** | `ui/`, scenes |
| 9 Test and publish | node tests + Vercel/app setup | `tests/`, `vercel.json` |

## v0.4 improvements

- Added a defensive save manager with automatic previous-save backup.
- Added portable campaign export (`.json`) and import from the main menu.
- Added clearer save failure messages and campaign autosave feedback.
- Improved touch/mobile layout, focus visibility, reduced-motion handling and panel readability.
- Added save/import/export regression tests.

## Tests

`npm test` runs four suites: battle maths and simulation (with bot-played balance snapshots), campaign rules plus a 150-turn all-AI simulation, and a smoke test that drives every scene with a fake Phaser. The smoke test cannot catch a wrong Phaser function name, so **play the game in a real browser** before deploying.

## Known simplifications

- Inter-region links are generated from the map layout (nearest provinces of neighbouring regions) plus the two you specified (N04-W12, N08-C01). Edit `provinces[*].neighbours` and `map.interRegionLinks` in the JSON.
- Province positions are tuned for `world_test.png`. A new map image means new `pos` values.
- Galleys and rocket corps fight like land units in battles. Ports only gate recruiting ships.
- AI factions do not use generals, fortify, or trade among themselves.


## v0.5 visual campaign-map pass

- Added a set of original isometric settlement illustrations for villages, trade towns, capitals, hill forts, monasteries, river towns, coastal villages and major seaports.
- Campaign map now places settlement art at province locations, with larger silhouettes for capitals and ports.
- Province ownership banners remain visible above settlements; selection and movement rings have been widened to frame the new artwork.
- Zoomed-in regional illustrations are less opaque so settlement art and strategic overlays remain readable.
- The existing 96-province campaign data, factions, economy, AI, battle simulation and save format remain unchanged.

This is the first visual-art pass. It does not yet replace the full world-map background or redesign the real-time battle scene; those are separate art and rendering milestones.
