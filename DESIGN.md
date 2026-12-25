# Design

Describes what is implemented. Sources: `src/styles.css` (tokens and interface), `src/game/palette.ts` (scene colours), `src/ui/App.tsx` (components), `src/game/overlay.ts` (canvas markers).

## Overview

A game for all ages with the look of a hand-inked toy town: flat colour, dark navy outlines, chunky rounded shapes, one hard step of shadow. The 3D scene is the page. The interface sits on it as cream plates with the same navy outline, so scene and controls read as one drawing.

System rules: information is on cream (`--surface`), the one action per view is yellow (`--action`), and text never sits directly on the scene except short outlined canvas labels.

## Colors

Interface tokens are in `:root` in `src/styles.css`, in two tiers. Components use only the role tier. The one exception is the page background behind the canvas, a literal `#174f93` that matches `C.abyss` and the `theme-color` meta tag.

| Role | Value | Job |
| --- | --- | --- |
| `--surface` | `#fff7e4` | Plates, panels, neutral buttons |
| `--surface-sunk` | `#ead9b4` | Gauge tracks, hover on neutral buttons |
| `--text`, `--line` | `#1d2445` | Text; outlines; hint background |
| `--text-quiet` | `#4a5178` | Control descriptions, end-of-round tip |
| `--action`, `--action-hover` | `#ffc632`, `#ffd65f` | The primary button; the Hook button when a throw is possible and leaves some rope |
| `--sign`, `--sign-text` | `#b93a14`, `#fff7e4` | Title sign |
| `--danger` | `#c92a42` | Low rope, high engine water, warning hint. Always with a "!" or a sentence |
| `--coin` | `#ffc632` | Fill of the coin and car icons beside the counts, always inside a navy outline |
| `--gauge-rope`, `--gauge-water` | `#b93a14`, `#1f64ad` | Gauge fills |
| `--focus` | `#fff7e4` | Inner focus ring, inside a 7px `--line` ring |

Contrast, computed with the WCAG 2 formula from these values: text on surface 14.2, quiet text on surface 7.2, text on action 9.6, sign text on sign 5.3, danger on surface 5.1 (same reversed), rope fill on track 4.1, water fill on track 4.3.

Scene colours are the `C` object in `src/game/palette.ts`. Water carries meaning: `shallow` and `mid` are safe, `deep` to `abyss` floods the engine, and a broken white line marks the change so it does not rely on colour. Orange is the truck and its garage; vehicles to rescue never use it (`C.cars`). `gold` and `goldLight` are only for coins and their burst. The palette repeats a few token values for the canvas; change both together.

## Typography

One family, Grandstander, a variable font at `src/assets/grandstander-latin-wght-normal.woff2`, inlined into the build. Fallbacks: Trebuchet MS, Verdana, sans-serif. Two weights: 500 for reading, 800 for names, numbers, buttons and headings.

| Token | Size | Use |
| --- | --- | --- |
| `--type-label` | 14px | Gauge names, key caps |
| `--type-body` | 16px | Body, controls, hints |
| `--type-value` | 20px (18px in short frames) | Lead sentence, score, counts, panel buttons |
| `--type-heading` | 28px | Panel titles |
| `--type-title` | 44 to 88px, fluid (36px in short frames) | Title sign, final score. The sign uses `--type-heading` up to 400px high, and up to 420px in both directions |

Line height is 1.5 for body, 1.4 for the lead and 0.95 to 1.2 for short display text. Changing numbers use `.number` (tabular figures). Headings and hints use `text-wrap: balance`; the lead and tip use `pretty`. Canvas labels use the same family at 800 (`CANVAS_FONT` in `src/game/overlay.ts`).

## Layout

Spacing tokens `--s1` to `--s5`: 4, 8, 12, 16, 24px. `.stage` is fixed to the window and never scrolls. `.view` (3D) and `.flat` (markers) fill it, and interface elements are placed on top, at least 12px from the edges or the safe area, whichever is larger.

- **Narrow:** title sign at the top, panel at the bottom, truck between them. During play the score is on the first row beside Pause and Sound, both gauges are on the second and both counts on the third, in the same two columns. Up to 380px wide the hint sits lower because a gauge label can wrap.
- **Up to 559px wide and 520px high:** the counts leave the stack for the bottom leading corner, across from the Hook button, so the truck stays in view.
- **560 to 719px:** score and counts share the first row, gauges the second.
- **720 to 1039px:** score and gauges share the first row, counts the second.
- **From 1040px:** everything is on one row.
- **From 760px, or any landscape frame:** the menu moves to the leading side and the camera shifts the truck into the free part (`placeCamera` in `src/game/scene.ts`).
- **Up to 480px high:** smaller title and tighter panels. In portrait the menu panel keeps the full width, up to 420px. Only in landscape does it take 56% of the row, between 320 and 420px.
- **Up to 400px high:** the smallest title sign, 8px veil padding, and the result shows the score and the stats side by side, so its heading and button are both in view.
- **Up to 420px in both directions:** the title sign sits beside the Sound button.
- **Camera:** at least 19.5m of street across and 23m down are in view at every shape.
- **Markers:** elements with `data-cover` are measured, and edge markers move out from under them. Edge markers also keep off each other: one that would cover another slides along its edge to the next free place, and its pointer still aims at its own car (`settle` in `src/game/overlay.ts`). Timers above a car in view stay on that car.

## Elevation & Depth

The interface has no shadows. Buttons get depth from a 7px bottom border. Dialogs sit on `.veil`, a 45% navy layer. In the scene depth comes from one shadow-casting sun, three-step toon shading and ink outlines (`src/game/kit.ts`). When a building hides the truck, a flat orange silhouette shows through.

## Shapes

3px navy outline on every plate and button (4px on the title sign). Radii: 16px controls and plates (`--r-control`), 24px panels (`--r-card`), 32px Hook button. The title sign tilts 2 degrees; nothing else is rotated. Icons are in `src/ui/icons.tsx`: 24px box, 2.5px round stroke, `currentColor`.

## Components

- **Primary and secondary buttons** (`.primary`, `.secondary`): 56px high. One primary per view.
- **Round buttons** (`.round`): 48px, icon only, always with an `aria-label`.
- **Hook button** (`.hook`): 96px, acts on press. `data-ready="true"` turns it yellow. A throw that would take the last rope ends the round, so the button stays cream, the throw line says "Last rope" and the hint warns. Shows the Space key cap when the last input was not touch.
- **Plate and gauge** (`.plate`, `Gauge`): name, value, track. `data-low="true"` switches value and fill to danger and adds "!".
- **Counts** (`.tally`, `Tally`): two plates with icon, name and number, for coins collected and cars rescued in this round. A new number hops from 1.4 to 1 over 240ms, and not with reduced motion. The end screen lists the same two numbers.
- **Hint** (`.hint`): one line of advice, a polite live region that stays mounted. `data-tone="warn"` for danger.
- **Coin** (`makeCoin` in `src/game/models.ts`): a gold disc on its edge with a navy water drop on both faces, 1.6m across. It swings from side to side so a face always shows, stands still with reduced motion, and blinks for its last 5 seconds. Collecting it gives two high pings, a gold burst (`glitter`) and a "+1 coin" label.
- **Dialog** (`Dialog`): cream card on the veil, `aria-modal`, focus goes to its primary button, the rest of the interface is `inert`.
- **Controls list** (`Controls`): switches between touch and keyboard wording.

States: hover changes background only, on devices with hover. Press scales to 0.96 over 120ms. Focus is a cream ring inside a navy ring. With reduced motion there is no press scale, rain, camera drift, camera shake or label movement, and ripples, bobbing, waving and the beacon stand still (`idle` in `src/game/scene.ts`). The water level still rises.

## Do's and Don'ts

- Do put new information on a `.plate` or `.card`, and give it `data-cover` if it stays up during play.
- Do keep one yellow action per view. Don't use yellow for plain text or decoration in the interface.
- Do pair `--danger` with words or "!".
- Don't add shadows to interface elements, or a third font weight.
- Don't paint anything to be rescued in truck orange, or safe water in `deep`.
- To add a panel: render `<Dialog title="…">` in `App.tsx`, put actions in `.actions` with the primary first and `autoFocus`, and add its phase to `covered`.
- To add a model: build it with `Kit` in `src/game/models.ts`, facing +x, using `C` colours. Outlines come with it.
