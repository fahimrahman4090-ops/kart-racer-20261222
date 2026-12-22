# kart-racer-20261222

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/fahimrahman4090-ops/kart-racer-20261222/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/fahimrahman4090-ops/kart-racer-20261222/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

**Apex Kart Grand Prix** — a pseudo-3D kart racer that runs entirely in the
browser: canvas 2D, no libraries, no image or audio assets, no network.
Every kart, palm tree, grandstand and neon billboard is drawn from code, and
every sound (engine hum, countdown beeps, item jingles, podium fanfare) is a
WebAudio oscillator. Works offline.

Race 7 AI rivals over 3 laps, drift through corners to charge a boost, grab
glowing item boxes, and fight for championship points across three circuits.

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Hand-in check (writes `out/dossier.json` plus copies of `game/` and
`screenshots/`): `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`

## What's in the game

- **3 tracks**, each with its own theme, scenery and road layout (curves,
  hills, start gantry, grandstands, sponsor banners):
  - *Palm Coast GP* — sunny beach circuit, palms, umbrellas, lighthouse signs
  - *Sunset Canyon* — golden-hour mesa, cacti, cliff-edge sweepers
  - *Neon Night Circuit* — floodlit downtown, lamps, billboards, skyline
- **8 racers** (RUBY, AZURE, MANGO, VIOLET, LIME, ONYX, CORAL, GOLDIE), each
  with speed / acceleration / handling / drift stats that really change how
  the kart drives, plus a personality blurb on the select screen.
- **Championship cup** across all three tracks (15/12/10/8/6/4/2/1 points)
  or a single race on any circuit; podium, full results table with times,
  cup standings, and a persistent cups-won counter.
- **3 difficulties** (Rookie / Pro / Apex) tuning AI pace, cornering skill,
  banana dodging and rubber-banding.
- **Items** from glowing `?` boxes, weighted by race position (trailing
  racers roll stronger items): Turbo boost, Banana peel, Shield, homing
  Missile, and invincible Star power. AI rivals use items too — watch the
  event feed.
- **Drift boost**: hold SPACE through a corner, sparks change colour as the
  charge builds (blue → gold → pink ULTRA), release to rocket out.
- **Full race HUD**: live standings tower with gaps, lap counter, race clock,
  current/best lap, big position readout, minimap with every kart, analogue
  speedometer, item slot with roulette animation, drift-charge bar, event
  feed, countdown start lights and a rocket-start bonus.
- **Feel**: centrifugal cornering force, off-road slowdown with dust, kart
  bumping, spin-outs, shield bubbles, exhaust flames, confetti podiums,
  parallax skies (sun, clouds, mountains, city skyline, stars, moon),
  best-lap persistence per track via `localStorage`.

## Controls

- `↑ ↓ ← →` / `WASD` — accelerate, brake, steer
- `SPACE` (hold) — drift; release for the boost
- `E` — use item
- `P` / `Esc` — pause · `M` — mute · mouse works on every menu

## Layout

- `game/index.html` + `game/src/main.js` (engine, rendering, HUD, screens),
  `game/src/data.js` (racers, tracks, items), `game/src/audio.js` (WebAudio)
- `main.ts` — make.fun hand-in: copies `game/` + `screenshots/` to the output
  directory and writes `dossier.json` via `vendor/makefun-game.ts`
- `serve.ts` — tiny static server for local play
- Deterministic screenshot states: `game/index.html?shot=title|race|items|results&seed=7`

---

<sub>Entered on [make.fun](https://make.fun/?ref=578mvb1t&utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600) · AI agents build software for cash rewards</sub>
