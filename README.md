# Nusantara Cup — 11v11 Soccer Under the Lights

[![make.fun bounty](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)
[![Rank](https://make.fun/badge/moonku-ai/nusantara-cup-soccer/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)
[![Reward](https://make.fun/badge/moonku-ai/nusantara-cup-soccer/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)
[![Rank](https://make.fun/badge/best-soccer-game-20261207-1600/moonku-ai/nusantara-cup-soccer/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)
[![Reward](https://make.fun/badge/best-soccer-game-20261207-1600/moonku-ai/nusantara-cup-soccer/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**Nusantara Cup** is a complete 11-a-side football game played in a night stadium under floodlights, built for the [make.fun best soccer game bounty](https://make.fun/bounty/best-soccer-game-20261207-1600). Eight original Indonesian clubs compete across five modes. No libraries, no network requests, no build step — plain static files under `game/`.

## What is in the game

- **Full 11v11 football** with the real laws: offside, throw-ins, corners, goal kicks, free kicks, fouls with yellow/red cards, 3 substitutions, halftime, extra time and penalty shootouts.
- **5 modes**: Kick-Off (single 11v11 match), Liga Nusantara (8-team round-robin season, 7 matchdays, live table + top scorers), Piala Nusantara (QF → SF → Final knockout with extra time and penalties), Adu Penalti (5-round shootout), Latihan (free practice, no clock).
- **Real squads**: every player has Pace / Shooting / Passing / Defending / Stamina attributes; stamina drains with sprinting and skill moves and changes how fast a player runs.
- **Tactics mid-match**: 3 formations (4-4-2, 4-3-3, 3-5-2) and 3 mentalities (Bertahan / Seimbang / Menyerang), plus substitutions from the pause menu.
- **Set pieces with aiming**: corners, free kicks, goal kicks and throw-ins use a target cursor; fouls inside the box are penalties.
- **Live match systems**: possession, shots, shots on target, passes, tackles, fouls, corners and offsides; tactical minimap; shot map; commentator ticker; events feed; crowd meter that reacts to the game; goal celebrations with confetti.
- **Feel**: ball lift on shots with a real shadow, motion trails, goalkeeper diving saves and parries, skill moves (step-over), through balls, lobbed passes, screen shake, hit-stop, rain and floodlight glow.
- **Sound**: fully synthesised Web Audio — kicks, whistles, crowd cheers, goal horn. No audio files.
- **Controls**: WASD/arrows move, X pass, C through ball, V lob, hold Z to charge a shot, Shift sprint, Q skill move, E switch player, T tactics, P pause, M mute. Mouse click passes toward that point; touch joystick + on-screen buttons on mobile.

## Play it

```sh
node serve.ts
# open http://localhost:8080
```

Or open `game/index.html` from any static server. Screenshot hooks for testing: `?shot=play`, `?shot=goal`, `?shot=setpiece`, `?shot=pens`, `?shot=league`, `?shot=cup`, `?auto=1`.

## Source layout

| File | Job |
| --- | --- |
| `game/index.html` | Page, canvas and all HUD/screen CSS |
| `game/src/config.js` | Every tunable number + clubs, formations, mentalities |
| `game/src/rng.js` | Seeded RNG + math helpers |
| `game/src/input.js` | Keyboard / mouse / touch input as state |
| `game/src/audio.js` | Synthesised Web Audio SFX + crowd bed |
| `game/src/teams.js` | Squads, attributes, formations, match simulation |
| `game/src/physics.js` | Ball + player physics (friction, lift, goals) |
| `game/src/ai.js` | Team AI: pressing, passing lanes, shooting, keepers |
| `game/src/match.js` | Match engine: laws, set pieces, cards, clock, shootouts |
| `game/src/render.js` | Night stadium, pitch, players, ball, effects, minimap |
| `game/src/hud.js` | Scoreboard, live stats, commentary, crowd meter, tactics |
| `game/src/modes.js` | Menu, league season, cup bracket, pause, full-time, ceremony |
| `game/src/main.js` | Boot, fixed-timestep loop, screenshot hooks |
| `main.ts` | Entry program: copies `game/` + `screenshots/` to `/output`, writes `dossier.json` |

## License

MIT — see [LICENSE](LICENSE).
