# Pipes

A static daily puzzle game with 5×5 through 10×10 boards. The browser loads
prebuilt maps and their hints from `dist/puzzles.json`. There is no puzzle
generator, solver, or generation endpoint in the published site.

## Run locally

Requires Node.js 20 or later. No application dependencies are needed.

```powershell
npm run dev
```

Open `http://127.0.0.1:4173`. The floating Dev tools overlay selects existing
maps, resets them, filters by pipe count, and previews their bundled hints.
Use **Bridges only** in the overlay to jump to crossing levels.
It does not create maps.

## Weekly daily puzzles

Players receive the same puzzle for the same **local calendar date**. The
board and countdown reset at local midnight, including 23/25-hour DST days.
The page checks on its timer and when it regains focus or visibility.

| Day | Size |
| --- | --- |
| Monday | 5x5 |
| Tuesday | 6x6 |
| Wednesday | 7x7 |
| Thursday | 8x8 |
| Friday | 9x9 |
| Saturday | 10x10 |
| Sunday | 6x6 |

Connections and bridges come from the empirical joint profile in
`research/flow-bridges-profile.json`. See `research/difficulty-profile.md`
for the source, sampling scope, constraints and achieved distribution.
The embedded `dailyPlan` covers 365 dates from 2026-12-06. It selects original,
strictly verified maps and bundled hints; nothing is generated in the client.
Beyond the authored year, a calendar-date hash selects from that size's
profiled maps deterministically, retaining weekday sizes.

Rebuild offline with the pinned original Pipes authoring base:

```powershell
python tools/survey-flow.py <path-to-supplied-apk>
node tools/daily-plan.mjs --budget 10000 --output dist/puzzles.json
```

The supplied APK is used only for aggregate measurements. Its layouts and
assets are never exported into Pipes. `research/authoring-base.json` contains
our original maps, not source-game maps. The new save revision isolates the
new daily layouts; historical achievements and participation remain saved.

## Local results and feedback

Return visits show a live next-puzzle countdown for completed daily boards,
or an active streak for unfinished boards. The reserved message row keeps
the board stable when the message changes. Results include a right-chevron
button that opens Statistics, with keyboard and screen-reader labels.

## Branding and social previews

`dist/icon.svg` uses the header's exact pipe mark in black on white. PNG
favicon and Apple touch-icon variants accompany it. `dist/social-preview.png`
is a 1200x630 preview, with its editable source in `social-preview.svg`.
Open Graph, Twitter large-image cards and the canonical URL are declared
statically in `dist/index.html`, including image type, dimensions and alt text.
External preview crawlers remain subject to the site's access settings.

To rebuild the assets with an available local Playwright installation:

```powershell
node tools/brand-assets.mjs <path-to-playwright-index.mjs>
```

The preview uses an original developer board that is absent from the daily
schedule; it does not reveal an upcoming daily solution.

## Saved results

The Statistics icon shows Completed, Solve %, Current streak and Max streak,
then Perfected and Solved without hints. Unassisted achievements persist once
per daily date/size in `daily-flow:stats.unassisted`, recovered from saved wins,
completed boards and perfect achievements. Daily participation is saved by local calendar
date and size in `daily-flow:stats.games`, including games left unfinished.
The first actual pipe edit or hint starts a game. Existing saves are migrated;
replays and resets do not create additional games. Developer games are excluded.
Moves commit when a drag is released; a final connection is confirmed then too.
`dist/statistics.js` renders side-by-side SVG move/time distributions beneath
the results score, with explicitly labelled example data and real result markers.
There is no online score submission or population database yet.

Perfect daily boards are stored once per local date and board size in
`daily-flow:stats.perfects` and shown in Statistics. A perfect finish uses
exactly one move per colour and no hints. Saved completed daily boards can
recover earlier perfect achievements; developer previews do not count.

Touch indicators track the finger at 50% opacity. Cutting another pipe
requests a 20 ms vibration on devices supporting the Vibration API. A
perfect finish adds a translucent centre star to the completion animation;
reduced motion uses a static star instead.

Share text begins `Pipes Puzzle #<number> <moves>/<colours>` (plus a star
for perfect), followed by circle/hint rows of at most five emojis and the
clock. It contains no URL or separate score line.

## Generate maps offline

```powershell
npm run maps:generate -- --sizes 5,6,7,8,9,10 --count 365 --seed 843612 --output dist/puzzles.json
```

`--count` is the number of maps per size. Generation can take several minutes
for larger boards. Use `--reuse dist/puzzles.json` to keep existing maps that
pass the current audit and generate replacements for rejected maps.

For a small experimental catalog, write to a separate file:

```powershell
npm run maps:generate -- --sizes 5 --count 10 --seed 123 --output sample-maps.json
```

The deployed client catalog should include all six sizes. Do not replace it
with a single-size experimental file.

## Validate maps offline

Add bridge/tunnel levels to an ordinary catalog before validation:

```powershell
npm run maps:bridges -- --input dist/puzzles.json --output dist/puzzles.json
```

This replaces up to every third level with a distinct verified crossing map.
Size limits are one crossing on 5×5, two on 6×6, and four on 7×7–10×10.
Existing mixed catalogs are retained. Generating a new
ordinary catalog first lets you reauthor the mix. A 10×10 map is composed
from four 5×5 tiles, then audited as one open board, including all seam routes.
Catalogs generated for 10×10 composition must also contain the 5×5 source maps.

Each crossing has separate horizontal and vertical slots. A slot's ID is
the physical cell for horizontal travel, and `cell + size²` for vertical
travel. `bridges: [{cell, over: 'h' | 'v'}]` specifies the visual overpass.
Pipes continue straight through; both slots count toward fill, with nodes
excluded as before. Hints, cuts, undo, save/restore and daily rotations use
the same slots. The strict solver audits the same expanded graph as play.

```powershell
npm run maps:validate -- --input dist/puzzles.json
npm test
```

The strict audit enumerates all simple orthogonal routes permitted during
play, including routes touching themselves along an edge. A map is accepted
only when there is exactly one way to connect every pair and that routing
fills every cell. Any alternative that leaves gaps also rejects the map.
Designed hints additionally obey the no-self-touch design rule.

A search budget limits work per map (`--budget 100000` during generation;
`--budget 500000` during validation). Exhausting the budget rejects the map;
it never counts as proof of uniqueness. The output is replaced atomically
only after every requested map passes. Seeds make runs reproducible.

Each map contains an ID, `nodes` (endpoint pairs), `hints` (one complete route
per colour), and a validation summary. Catalog revisions are derived from
their content so saved routes from a different map catalog are not reused.
Daily streak history remains separate.

Only `dist/` is deployed. `generate.mjs`, `tools/maps.mjs`, and
`tools/solver.mjs` remain offline authoring tools. Run `node tools/maps.mjs
--help` for the available commands and options.
