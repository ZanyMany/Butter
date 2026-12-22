# Butter

A daily airliner landing game in the browser. Everyone flies the same short approach each day — same runway, turn onto final, wind, gusts and time of day — and the landing is scored on **smoothness** (sink rate), **centreline** and the **touchdown zone**.

## Play

Open `index.html` through any static web server (the sounds are loaded with `fetch`, so opening the file directly from disk will run silent):

```sh
python3 -m http.server 8000
# then visit http://localhost:8000
```

It also works as-is on GitHub Pages.

## Aircraft

| | Engines | Controls |
|---|---|---|
| A320-class | 2 × CFM56-5B, 120 kN | Fly-by-wire, A/THR with CL / FLX / TOGA detents |
| 737-800-class | 2 × CFM56-7B, 117 kN | Direct control, yaw damper, autothrottle |
| Cessna 172-class | Lycoming IO-360, 180 hp, fixed-pitch prop | Direct control, no yaw damper |

Proportions come from Boeing's 737NG Airport Planning document and Airbus A320 Aircraft Characteristics. Liveries are fictional.

## Under the hood

- 6-DOF flight model at 240 Hz with published stability derivatives (Boeing 747 power-approach set, NASA CR-2144, adapted per type; UIUC/FlightGear C172 model), ground effect, wind shear and turbulence.
- Turbofan spool dynamics with flight / approach / ground idle, ram drag and reversers; propeller model with advance-ratio thrust and power coefficients.
- Oleo-pneumatic gear with polytropic gas spring, orifice damping and seal friction; tyre spin-up; concrete slab runway profile.
- Procedural models, terrain, airport and flight deck; three.js r128.

## Controls

- **Phone:** right thumb is the stick; left thumb slides up/down for thrust and sideways for rudder.
- **Keyboard:** W A S D / arrows stick, Q E rudder, Shift / Ctrl thrust, G gear, F / V flaps, T autothrust, Space brakes, C view, R retry, Esc close menus.
- **Gamepad:** mode-2 sticks.

## Credits

Sounds are real recordings from [Freesound.org](https://freesound.org) released under CC0 (public domain).
