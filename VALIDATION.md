# Validation

The builder's own record for the remix, dated 2026-12-25. It is not an independent certification. The record for the original game, Tiny Tow Truck, is in this repository's earlier commits.

## Scope

Changed: coins, a count of coins and rescued cars during play and on the end screen, the four `PlayToEarn` calls, the name, the pictures. Checked on the committed `dist/`: menu, round, pause, result and the no-WebGL message.

Not changed: driving, rope, water, cars, score, controls, sound and the two ways a round ends. Coins draw from their own random numbers. Cars and coils only avoid landing on a coin.

Choices made without asking:

- A task is one car delivered, so a tow of three is three tasks.
- "50 coins" for a delivery is read as the order's 50 per task, which the arcade counts. A delivery does not add 50 to the coin count in the game.
- Coins do not change the score.
- Start over from the pause panel leaves a round, so it calls `end()` and then `start()`.
- `package.json` keeps the original package name, because this order does not allow changes to it. Players never see it.

## Commands and results

Run on the final source after `npm ci`: Node 24.21, Chromium 161 headless with software rendering, Playwright 1.66.1.

| Command | Result |
| --- | --- |
| `npm run typecheck` | passes |
| `npm run build` | passes, with a notice that the one script is over 900 kB (935 kB, 285 kB gzipped, font and CSS inside) |
| `npm test` | 14 of 14 |
| `node tests/browser.mjs` | 121 of 121 |
| `taste.mjs` probe on `dist/` | 16 of 16 at 320, 390 and 1440 wide |

The browser check uses real keys, mouse and touch. The `earn` case is new. It puts a recording object on the page and plays a whole round with real keys to its own end. Four runs, the last on the final build:

| Ended by | Game time | Coins | Cars | Calls |
| --- | --- | --- | --- | --- |
| Flood | 179 s | 12 | 10 | 1 start, 12 coin, 10 task, 1 end |
| Flood | 158 s | 12 | 16 | 1 start, 12 coin, 16 task, 1 end |
| Rope | 160 s | 16 | 18 | 1 start, 16 coin, 18 task, 1 end |
| Flood | 50 s | 5 | 2 | 1 start, 5 coin, 2 task, 1 end (final build) |

It also checks that nothing is reported before Start, while waiting or when pausing; that a restart and Start over report in the right order; and that three cars in one tow make three `task()` calls. That last state is set up through the debug handle. Every other case runs without the object and passes, so the game plays without it.

The rules tests check that no coin appears within 12 m of the truck or inside a wall, that a parked truck never collects one, and that each counts once.

### What a round is worth

Simulated drivers, 40 towns each, at 10 for a coin and 50 for a car:

| Driver | Median coins | Median cars | Median total | Highest total |
| --- | --- | --- | --- | --- |
| Rescues, no detours for coins | 16 | 16 | 970 | 1,860 |
| Rescues, detours up to 10 m for a coin | 24 | 13 | 850 | 1,540 |
| Careful with rope, detours up to 14 m | 41 | 16 | 1,200 | 1,830 |
| Throws from far away, detours up to 14 m | 14 | 4 | 360 | 750 |
| Coins only, never rescues | 53 | 0 | 530 | 600 |

Medians are taken per column. The game does not cap anything; the limit of 1,000 a round is the arcade's.

## Better Interface review

Reviewed on the built export: the changed surfaces, and every size in the browser check.

| Domain | Status | Evidence |
| --- | --- | --- |
| Accessibility | Checked | Keyboard walk; focus viewed on Play again; counts are a `dl` with visible names; icons are `aria-hidden`; the counter hop runs only without reduced motion |
| Layout | Checked | Screenshots viewed at 320, 360, 390, 520, 568, 720, 768, 844, 900, 1040 and 2560 wide, most with the longest numbers and both warnings |
| Writing | Checked | One word for one thing: "Rescued" and "Cars rescued", "Coins" and "Coins collected" |
| Typography | Checked | No new size or weight; tabular figures; probe passes |
| Colors | Checked | Count text uses the existing text on surface pair. Coin and car icons are yellow inside a navy outline and always have a name beside them. Text over the canvas judged by eye |
| UI | Checked | Coin, burst, counter hop and end screen viewed |

### Findings, all fixed

| Severity | Where | Finding | Fix |
| --- | --- | --- | --- |
| Medium | `src/styles.css:169` | From 480 to 719px the rope gauge shrank to its text, and long counts could reach Pause | Own rows from 560px, the narrow stack below that |
| Medium | `src/styles.css:167` | At 360px "Engine water" wraps when its warning shows, and the hint touched the gauge. The original has this too | Hint sits lower up to 380px wide |
| Medium | `src/styles.css:176` | A third row of plates would cover the truck in short, narrow frames | Counts move to the free bottom corner |
| Low | `src/game/models.ts:128` | The drop on the coin looked like a dial needle | One flat drop shape |

## Not verified

- The arcade itself. The calls were checked against a recording object, not the real one.
- Frame rate on real hardware. Only software rendering was available.
- Physical phones and tablets, Safari and Firefox.
- How the coin sound is heard. It was not listened to.
- A screen reader session and native 200% zoom. Driving is visual and has no screen reader equivalent.
- Link previews: `og:image` is relative until the final address is known.

## Completion

Complete for the stated scope, with the limits above.
