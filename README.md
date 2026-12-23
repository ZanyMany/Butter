# Butter

Quick approaches and landings in the browser. Each one is a new mix of airport, aircraft, wind, weather and light. The landing is scored on **smoothness** (sink rate), **centreline** and the **touchdown zone**, and lands you somewhere between Survived and Butter.

## Play

Serve the folder with any static web server. There is no build step and nothing is loaded from another site.

```sh
python3 -m http.server 8000
# then visit http://localhost:8000
```

It works as it is on GitHub Pages.

- **Quick approaches.** Straight in, about a minute each. Land, then go straight to the next one.
- **Today's challenge.** One approach a day that is the same for everyone. Seven fictional airports, six times of day, many kinds of weather. The draw depends only on your local calendar date.
- **Flight school.** In Settings. Six short steps, ending in a landing.
- **Free flight.** Any aircraft, airport, weather, wind and time. Start on final, downwind, on the runway or at a height and distance you choose. Touch-and-goes are scored one by one.
- **Three flying modes.** Assisted (steadier controls and a marked landing zone, with optional hints), Realistic, and Expert (no gates, path marker or autothrust). Wind and weather are identical in all three. Assisted results are labelled and never replace an unassisted best.
- **Flight display.** Simple by default: speed, height and controls. Full adds the path marker, glideslope diamonds, gates and landing box. Off leaves only the controls.
- **Storms.** Settings, Weather makes quick approaches Normal, Rough or Extreme. Custom flights have a Severe storm. The daily is never affected.
- **Crashes.** The aircraft breaks up, live and in the replay. A tap skips to the result.
- **Results.** A replay, what went well, what to change, a share card, a text version and a short video clip.
- **Statistics.** Streaks, score history, calendar and distribution, stored in your browser. Save a backup to move them.

## Aircraft

| | Engines | Controls |
|---|---|---|
| A320-class | 2 × CFM56-5B, 120 kN | Fly-by-wire, A/THR with CL / FLX / TOGA detents |
| A330-300-class | 2 × CF6-80E1, 316 kN | Fly-by-wire widebody, 180 t, slower to roll, long body to keep off the runway. In quick approaches and free flight |
| 737-800-class | 2 × CFM56-7B, 117 kN | Direct control, yaw damper, autothrottle |
| Cessna 172-class | Lycoming IO-360, 180 hp, fixed-pitch prop | Direct control, no yaw damper |

Proportions come from Boeing's 737NG Airport Planning document, Airbus A320 Aircraft Characteristics and Airbus's published A330-300 dimensions. Liveries are fictional.

## Under the hood

- 6-DOF flight model at 240 Hz with published stability derivatives (Boeing 747 power-approach set, NASA CR-2144, adapted per type; UIUC/FlightGear C172 model), ground effect, wind shear and turbulence.
- Turbofan spool dynamics with flight / approach / ground idle, ram drag and reversers; propeller model with advance-ratio thrust and power coefficients.
- Oleo-pneumatic gear with polytropic gas spring, orifice damping and seal friction; tyre spin-up; concrete slab runway profile.
- Procedural models, terrain, airport and flight deck; three.js r128.

## Controls

- **Touch:** the right half of the screen is the stick, and it centres wherever the thumb lands. On the left are two separate sliders: thrust (upright, stays where it is put) and rudder (across, springs back). Each answers only to a finger that starts on it. The aircraft holds its angle when the stick is let go; nothing levels the wings for you. The panel in the middle works the flaps; flick it sideways for gear and autothrust.
- **Mouse:** the aircraft follows the cursor: up raises the nose, sideways banks, and the middle of the screen holds the angle. W S is thrust, A D is rudder, B brakes. M (or Settings) turns it off.
- **Keyboard alone:** W A S D or arrows fly, Q E rudder, Shift more thrust, Z (or Ctrl) less thrust, Space brakes, T autothrust, F / V flaps, G gear, C view, R start again, Esc or P pause. Hold the right mouse button to look around; in the cockpit your head turns and the flight deck stays put. By touch, drag on the free area at the left of the cockpit view. Prefer Z over Ctrl: browsers do not let a page block Ctrl+W.
- **Controller (PS5, Xbox):** laid out like Flight Simulator. Left stick flies, right stick looks around, L2 / R2 rudder, Cross / Circle thrust, Square brakes, L1 / R1 flaps, Triangle gear, d-pad up view, d-pad left autothrust, Options pauses. RC transmitters and other unknown pads keep the mode-2 layout with an absolute throttle.

## Code

| | |
|---|---|
| `js/core/` | Simulation, aircraft, airports, weather, daily challenge, scoring, saved records. No page or graphics code, so it runs in Node. |
| `js/world/` | Scenery, sky, aircraft models, flight deck, cameras and film look |
| `js/world/fx.js` | Lighting: ambient occlusion (GTAO), soft shadows (PCSS), planar reflection, volumetric light, bloom, and the levels they step down through |
| `js/world/flora.js`, `js/world/drift.js` | Fractal trees and grass with alpha-masked leaves; particles carried by a flow map |
| `js/game.js`, `js/replay.js` | One flight from set-up to result, and the flight recorder |
| `js/audio.js`, `js/input.js`, `js/share.js`, `js/tutorial.js`, `js/coach.js` | What they say |
| `js/ui/` | Screens, in-flight display, statistics |
| `tests/` | `npm test` (Node 20 or later, nothing to install) |

The tests compare the flight model with 72 runs recorded from the first release, check that a date gives the same challenge in every time zone, cover scoring, streaks and storage, and have a scripted pilot land sixty dailies under two control systems.

Changing anything in `js/core/challenge.js`, or the order of the airports, aircraft or weather lists, changes future challenges. A test holds a fingerprint of the draw so that this cannot happen by accident.

Adding `?debug` to the address exposes the game's modules as `__b` in the console.

A global leaderboard is not included. [docs/leaderboard.md](docs/leaderboard.md) compares the options.

## Credits

Sounds are real recordings from [Freesound.org](https://freesound.org) released under CC0 (public domain). The spoken callouts were generated with [Flite](http://cmuflite.org) and its rms voice.

The 737 cockpit panels are adapted from a photograph by Cory W. Watts, CC BY-SA 2.0. See [img/README.md](img/README.md).

[three.js](https://threejs.org) r128 is included under the MIT licence. Archivo and B612 are included under the SIL Open Font License, see `fonts/`.
