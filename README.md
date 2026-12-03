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
It does not create maps.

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
