# Lantern Loop Grand Prix

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/nuraliana/drowsy-lantern-47/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/nuraliana/drowsy-lantern-47/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)

Eight karts. Three laps of a dusk harbour circuit. One chequered flag.

**Lantern Loop Grand Prix** is a complete top-down kart racer that runs from
static files in a desktop browser — no build step, no network requests, no
assets to download. You start sixth on the grid under the paper lanterns and
fight seven named rivals through the Pier Sweep, the Bridge Climb, the
Firefly Esses and the Harbour Hairpin. Drift the bends to charge a boost,
grab the glowing `?` boxes, and spend what you find: a Turbo Lantern boost,
a Glass Shield, an Oil Slick for whoever is tailgating you, or a Homing
Firefly that hunts the kart ahead. First across the line after three laps
takes the Grand Prix.

## How to play

Open `game/index.html` in a browser (or serve the `game/` folder with any
static file server) and press **Enter**.

| Input | Action |
| --- | --- |
| `W A S D` / arrow keys | Accelerate, brake/reverse, steer |
| `Space` (hold in a bend) | Drift — release to fire the charged boost |
| `E` or `Shift` | Use the held item |
| `P` | Pause |
| `R` | Restart the race |
| `M` | Mute |
| Mouse click | Start / race again / use item |

Tips from the pit wall:

- A long drift pays double: hold the slide until the sparks turn blue, then
  let go on the exit.
- Time your throttle press to the last countdown beat for a launch boost.
- The item draw favours the back of the pack — leaders find shields and
  oil, trailers find fireflies. Nobody is ever out of the race.
- Grass and gravel scrub your speed; the racing line is painted in dashes
  if you need a hint, but the inside of every bend is where races are won.

## What's in the race

- **A full Grand Prix loop** — title screen, starting grid with 3-2-1-GO
  lights, three laps, live positions, final-lap banner, results table with
  times and best laps, and instant rematches.
- **Seven AI rivals** (Miko, Sable, Pico, Juno, Rafi, Tila, Bruno), each
  with their own kart colours, lane preference and aggression. They take a
  racing line, brake for bends, drift the hairpin, hunt item boxes and use
  what they pick up. Gentle rubber-banding keeps the pack honest without
  ever teleporting anyone back into contention.
- **Kart physics with feel** — velocity-vector driving, lateral grip,
  drift charging with two boost tiers, off-road slowdown, soft kart-to-kart
  contact and barrier scrub instead of dead stops.
- **Four items** with position-weighted draws, homing projectiles, oil
  hazards, shield blocks and spin-outs.
- **A living harbour circuit** — grandstand crowd, market stalls, a pier
  with sailboats, a lighthouse whose beam sweeps the north straight,
  red-and-white kerbs, tyre stacks, skid marks, drift smoke, boost flames
  and lanterns all the way round.
- **A proper HUD** — big lap counter, position, race clock and best lap,
  live standings tower, item slot, speedometer and a minimap tracking all
  eight karts.
- **Synthesised sound** — an engine whose pitch follows your speed,
  countdown beeps, pickup arpeggios, boost whooshes and a finish fanfare,
  all generated with WebAudio. No audio files.

## How it's built

Plain HTML, CSS and ES modules — the simulation is deliberately separated
from the presentation so the exact code that runs in the browser can also
be fast-forwarded headlessly in Node to prove whole races finish cleanly.

```
game/
  index.html        page shell
  style.css         framing and scaling
  src/
    track.js        circuit geometry: centreline, arc-length table, corners
    karts.js        roster and the driving model (grip, drift, collisions)
    items.js        item boxes, weighted draws, fireflies and oil
    ai.js           rival drivers: racing line, braking, item tactics
    race.js         grid, countdown, laps, standings, finish (pure sim)
    render.js       pre-rendered scenery, karts, particles, HUD
    audio.js        WebAudio engine and one-shot sounds
    main.js         input, fixed-step loop, camera, staged states
screenshots/        1280x720 captures of real race moments
main.ts             assembles game/ + screenshots/ + dossier.json
```

The screenshots are staged through URL hashes — `#grid`, `#race`, `#final`
and `#finish` each fast-forward the genuine simulation under an autopilot
driver and freeze on a moment that really happens in a race, so what you
see is exactly what you get.

## Running the builder

```sh
node main.ts                                # writes to /output
MAKEFUN_OUTPUT_DIR=/tmp/out node main.ts     # or anywhere else
```

This copies `game/` and `screenshots/` into the output directory and writes
`dossier.json` next to them. Output is deterministic: two runs produce a
byte-identical dossier.

## License

MIT — see `LICENSE`. All artwork, names, track layout and code are original
to this entry.
