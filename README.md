# Soggy Haul

A remix of [Tiny Tow Truck](https://github.com/identity-md-launches/launch-3867-do-imd-game-order), with coins to collect and calls for a play-to-earn arcade.

A cartoon browser game. Drive a tow truck through a flooded town, hook stuck cars, tow them to the garage and pick up gold coins while the water rises. The round ends when the truck floods or the rope is gone.

It is one static site: no server, no accounts, no network requests after the page has loaded.

## Controls

| Action | Keyboard | Mouse | Touch |
| --- | --- | --- | --- |
| Drive | Arrow keys or WASD | Hold the button and point | Drag anywhere |
| Throw the hook | Space, Enter or E | Click a car in range, right-click, or the Hook button | Tap Hook, or tap a car in range |
| Pause and resume | P or Escape | Pause button, Resume | Pause button, Resume |
| Restart | R when paused or after a round | Start over, Play again | Start over, Play again |
| Mute | M | Sound button | Sound button |

## Rules

- **Rope.** You start with 26 m. A throw uses as many metres as it flies, so closer is cheaper. At 0 m the round is over at once, even with a car on the hook. Each rescue returns 1 m, and a floating coil gives 6 m.
- **Water.** Pale water is safe. Dark water, past the broken white line, fills the engine. Leave it and the engine drains.
- **Time.** Each car shows its seconds left. At zero its driver leaves by balloon and the car is lost.
- **Score.** Each car is worth 100 plus 5 per second left, times the number of cars in the tow, up to three.
- **Coins.** Gold coins turn up in random places on the streets. Drive through one to collect it. A new one appears about every 4 seconds, at least 12 m from the truck, up to eight at a time, and each stays 36 seconds. Coins do not change the score.
- **Counts.** Coins collected and cars rescued in this round are on screen during play and on the end screen.
- **Difficulty.** Every 30 seconds the storm level goes up: water rises faster, cars wait for less time and get stuck deeper, and more wait at once. Each rescue pumps a little water out.
- Every round after the first builds a new town. The best score and the mute choice are kept in this browser.

## Play to earn

An arcade that shows this game can put an object on the page. The game then reports what happens, and does nothing else. It holds no address or money and makes no request. Without the object it plays the same.

| Call | When |
| --- | --- |
| `window.PlayToEarn?.start()` | A round starts, also after a restart |
| `window.PlayToEarn?.coin()` | Once for each coin collected |
| `window.PlayToEarn?.task()` | Once for each car delivered to the garage, so a tow of three makes three calls |
| `window.PlayToEarn?.end()` | The round ends: truck flooded, rope gone, or Start over from the pause panel |

All four are in `src/game/game.ts`. Coin numbers are in `RULES` in `src/game/sim.ts`. They are set so that a good round is worth about 1,000 at 10 for a coin and 50 for a car: a simple automated driver has a median of 970 over 40 towns.

## Install, preview and rebuild

Needs Node 22.18 or newer.

```sh
npm ci            # install from the lockfile
npm run dev       # work on it with live reload
npm run build     # typecheck, then write dist/
npm run preview   # serve dist/ locally
npm run typecheck # tsc --noEmit
npm test          # rules tests on the simulation
```

`dist/` is committed and ready to host. All URLs in it are relative, so it works in any folder, in a sandboxed frame, or opened as a file. Upload the contents of `dist/` to any static host.

The browser check plays the built export with real key, mouse and touch input. Playwright is not a dependency, so point to a copy:

```sh
PLAYWRIGHT=/path/to/node_modules/playwright/index.mjs node tests/browser.mjs
```

It takes case names (`keyboard`, `earn`, `mouse`, `touch`, `sizes`, `rope`, `tabs`, `markers`, `motion`, `webgl`, `frame`) to run only some. It opens the page with `#debug`, which exposes the running game as `window.gameDebug`; without that hash nothing is exposed.

## Where things are

| Path | What |
| --- | --- |
| `src/game/sim.ts` | Rules and numbers (`RULES`), no DOM |
| `src/game/town.ts` | Town generator and terrain |
| `src/game/scene.ts`, `models.ts`, `kit.ts`, `ground.ts` | three.js view, models, painted ground |
| `src/game/overlay.ts` | Timers, arrows, throw line, rain |
| `src/game/audio.ts` | All sound and music, synthesised |
| `src/game/game.ts` | Loop, input, state for the interface |
| `src/ui/App.tsx`, `src/styles.css` | Interface |
| `src/game/bot.ts` | Simple driver used only by the tests |

[DESIGN.md](DESIGN.md) describes the design system. [VALIDATION.md](VALIDATION.md) records what was checked, the results and the limits.

`public/cover.webp` is the 1280x800 picture for an arcade's list, and `public/og.png` the one for shared links. Both are captures of the built game.

## Known limits

- `og:image` is a relative URL because the final address is not known here. Some link previews need an absolute one: once the address is fixed, change it in `index.html` and rebuild.
- The game needs WebGL 2. Without it the first screen says what to turn on.

## License

Game code, art, sound and music: MIT, see [LICENSE](LICENSE). Bundled third-party work keeps its own license, copied in `public/licenses/`: three.js and React (MIT) and the Grandstander typeface (SIL OFL 1.1).
