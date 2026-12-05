# Pipes difficulty profile

Survey: **2,912 full square levels** from the supplied **Flow Free: Bridges 5.3 (50301)** APK. Survey date: 2026-12-06.

This is the Bridges edition, not a representative sample of every Flow Free edition. The [official product description](https://play.google.com/store/apps/details?id=com.bigduckgames.flowbridges) distinguishes its crossing mechanic. The statistics below were measured directly from the supplied local APK, not inferred from screenshots or the store listing.

APK SHA-256: `231a63f421761e807c29e2cb16320dfdd39b3a9aee5faa398c383b132995e5ec`.

## Measured reference

| Board | Levels | Connections: median (mean) | Connection range | Bridges: median (mean) | Bridge range |
| --- | ---: | ---: | ---: | ---: | ---: |
| 5×5 | 284 | 4 (4.30) | 3–6 | 1 (1.00) | 1–1 |
| 6×6 | 456 | 5 (5.17) | 3–7 | 1 (1.14) | 1–2 |
| 7×7 | 506 | 6 (6.16) | 4–8 | 1 (1.62) | 1–4 |
| 8×8 | 587 | 7 (6.94) | 3–9 | 1 (1.78) | 1–4 |
| 9×9 | 614 | 8 (8.00) | 4–11 | 2 (2.13) | 1–10 |
| 10×10 | 465 | 9 (8.97) | 5–12 | 2 (2.42) | 1–12 |

Each record is a bundled authored level. Packs receive weight in proportion to their eligible level counts; layouts repeated across packs are not deduplicated. Only numbered packs with ordinary full square boards from 5×5 to 10×10 are included. Daily/weekly pools, other sizes, blocked cells, special board geometry, warps and nonstandard crossings are excluded. Coverage and each bridge's horizontal/vertical straight lanes are verified. Only aggregate counts, route-length summaries and turn summaries are exported; no source-game layouts or art are used.

The complete joint histogram of **connections AND bridges**, and every included pack's sample size, are in [flow-bridges-profile.json](flow-bridges-profile.json). A connection is one colour pair, not two endpoints.

## Daily production policy

- Keep weekday sizes: Monday 5, Tuesday 6, Wednesday 7, Thursday 8, Friday 9, Saturday 10, Sunday 6.
- Start from each size's observed joint histogram, retaining connection counts between its 10th and 90th percentiles and bridge counts up to its 90th percentile. This avoids rare extremes of 10–12 bridges while retaining ordinary four-bridge levels.
- Allocate the year's per-size counts by the largest-remainder method, then deterministically shuffle with seed **20261206**. Connections and bridge counts are not chosen independently.
- Because this reference edition uses bridges throughout, the profiled daily plan also uses at least one bridge. Plain original maps remain available in the developer overlay. A mixed classic/bridge season would need an explicitly chosen mixture or a separate classic-game survey.
- Author original Pipes maps by splitting/joining our existing paths and introducing crossings. Full coverage, no same-pipe edge contact in the design, and exactly one legal solution are mandatory. Alternate pairings with empty cells are rejected too.
- Select longer detours, more turns and greater solver effort within each available count bucket as a **difficulty proxy**, not a claim of measured human difficulty. Fewer connections alone do not guarantee a harder puzzle.
- If the offline search cannot prove a requested bucket, use the nearest observed feasible bucket, preferring the same bridge count. Record each adjustment in the plan; never relax the correctness audit.

The fixed plan covers **2026-12-06 through 2027-12-05** (365 days), with no repeated map level within a size. Its requested and achieved counts are in [daily-plan.json](daily-plan.json). The game bundles only our maps, hints and schedule. There is no client-side puzzle generator.

## Achieved daily plan

| Board | Days | Connections: range (mean) | Bridges: range (mean) | Nearest-bucket adjustments |
| --- | ---: | ---: | ---: | ---: |
| 5×5 | 52 | 3–5 (4.23) | 1–1 (1.00) | 0 |
| 6×6 | 105 | 4–6 (5.08) | 1–2 (1.14) | 0 |
| 7×7 | 52 | 5–7 (6.13) | 1–4 (1.56) | 0 |
| 8×8 | 52 | 5–8 (6.96) | 1–4 (1.77) | 4 |
| 9×9 | 52 | 7–9 (8.12) | 1–4 (1.98) | 10 |
| 10×10 | 52 | 9–11 (9.98) | 1–4 (2.33) | 25 |

326/365 dates match their requested empirical bucket exactly; 39 use recorded nearest-bucket adjustments. These are disclosed feasibility adjustments, not additional observations from Flow Free.

## Reproduce and extend

```powershell
python tools/survey-flow.py <supplied-apk-path>
node tools/daily-plan.mjs --budget 10000 --output dist/puzzles.json
node tools/profile-report.mjs
npm test
```

The authoring base is pinned in [authoring-base.json](authoring-base.json), containing our earlier independently generated boards. Randomness is seeded, integer quotas are stable, and output is written only after the full plan is available. Increasing the offline search budget or adding independently authored maps can reduce future projection counts.

## Calendar behavior

The same **local calendar date** selects the same puzzle regardless of time zone. Midnight is constructed in the user's local calendar, so the countdown handles 23-hour and 25-hour DST days. Open pages check rollover once per second and on focus/visibility return. Streaks use consecutive civil-date keys. Historical statistics retain their recorded date keys; UTC-era dates are not guessed or rewritten.

Beyond the authored year, a stable calendar-date hash selects from the profiled size's verified maps. This keeps weekday sizes intact rather than shifting them through a 365-day loop. A new explicit year can be authored with `--start YYYY-MM-DD --seed INTEGER`.
