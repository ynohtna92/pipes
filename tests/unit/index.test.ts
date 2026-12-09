import type { Pair, Paths, MoveScore } from '../../src/shared/types.ts';
import type { AuthoringCatalog } from '../../tools/puzzles/types.ts';
import { test } from 'node:test';
import './share.test.ts';
import './game-statistics.test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  SIZES,
  PALETTE,
  adjacent,
  noSelfTouch,
  getPuzzle,
  dailyPuzzle,
  practicePuzzle,
  endpoints,
  connected,
  progress,
  validPaths,
  step,
  cutPath,
  restoreCuts,
  sameRoutes,
  registerMove,
  perfectScore,
  traceCells,
} from '../../src/client/ts/engine.ts';
import './bridges.test.ts';
import './schedule.test.ts';
import { auditPuzzle } from '../../tools/puzzles/solver.ts';

const catalog: AuthoringCatalog = JSON.parse(
  fs.readFileSync(new URL('../../src/server/data/puzzles.json', import.meta.url), 'utf8'),
) as AuthoringCatalog;
void test('mixed catalog scales crossing counts with size and has distinct bridge designs', () => {
  for (const size of SIZES) {
    const maps = catalog.boards[size],
      crossed = maps.filter((m) => m.bridges?.length),
      cap = [1, 2, 4, 4, 4, 4][size - 5];
    assert(crossed.length > 0 && crossed.length < maps.length);
    assert.equal(Math.max(...crossed.map((m) => m.bridges!.length)), cap);
    for (const map of crossed) {
      assert(
        map.bridges!.every(
          (b) =>
            b.cell >= size &&
            b.cell < size * (size - 1) &&
            b.cell % size > 0 &&
            b.cell % size < size - 1 &&
            ['h', 'v'].includes(b.over),
        ),
      );
      assert.equal(new Set(map.bridges!.map((b) => b.cell)).size, map.bridges!.length);
    }
    assert.equal(
      new Set(crossed.map((m) => JSON.stringify([m.nodes, m.bridges]))).size,
      crossed.length,
    );
  }
});
void test('every bundled map and all eight transformations fill every cell without self-touching', () => {
  for (const size of SIZES) {
    assert(catalog.boards[size].length >= 365);
    for (let d = 0; d < catalog.boards[size].length * 8; d++) {
      const p = getPuzzle(
          catalog,
          size,
          (d % catalog.boards[size].length) + 1,
          Math.floor(d / catalog.boards[size].length),
        ),
        ends = endpoints(p.solution);
      assert(validPaths(p.solution, ends, size, p.bridges));
      assert(progress(p.solution, ends, size, p.bridges).won);
      assert(p.solution.length <= PALETTE.length);
      assert.equal(new Set(p.solution.flat()).size, size * size + p.bridges.length);
      for (const pipe of p.solution) assert(noSelfTouch(pipe, size, p.bridges));
    }
  }
});
void test('every bundled map has exactly one routing, filling all cells, and no gapped alternative', () => {
  for (const size of SIZES)
    for (const map of catalog.boards[size]) {
      const r = auditPuzzle(map.hints, size, { limit: 100000, bridges: map.bridges || [] });
      assert(r.unique, `${size}x${size} ${map.id}`);
      assert(!r.aborted);
      assert.equal(r.full, 1);
      assert.equal(r.gapped, 0);
      assert.deepEqual(map.nodes, endpoints(map.hints));
    }
});

void test('strict audit rejects the old generator regression that connects every pair with gaps', () => {
  const bad = JSON.parse(
    fs.readFileSync(new URL('../fixtures/gapped-map.json', import.meta.url), 'utf8'),
  ) as { alternative: Paths; hints: Paths; size: number };
  assert(validPaths(bad.alternative, endpoints(bad.hints), bad.size));
  const p = progress(bad.alternative, endpoints(bad.hints), bad.size);
  assert.equal(p.count, bad.hints.length);
  assert(!p.won);
  assert(p.filled < p.total);
  const r = auditPuzzle(bad.hints, bad.size);
  assert(!r.unique);
  assert(r.gapped > 0);
  assert(auditPuzzle(bad.hints, bad.size, { limit: 1 }).aborted);
});
void test('strict solver agrees with independent exhaustive path combinations on small boards', () => {
  const size = 3,
    all = (1 << 9) - 1;
  for (const pairs of [
    [
      [0, 2],
      [3, 5],
      [6, 8],
    ],
    [[0, 8]],
    [
      [0, 2],
      [6, 8],
    ],
    [
      [0, 6],
      [2, 8],
    ],
    [
      [0, 4],
      [2, 6],
    ],
    [
      [0, 1],
      [7, 8],
    ],
    [
      [1, 7],
      [3, 5],
    ],
    [
      [0, 8],
      [1, 2],
      [3, 6],
    ],
  ]) {
    const nodes = new Set(pairs.flat());

    let full = 0,
      gapped = 0;

    const choices = pairs.map(([start, end]) => {
      const masks: number[] = [];

      function walk(v: number, mask: number) {
        if (v === end) {
          masks.push(mask);
          return;
        }
        for (let w = 0; w < 9; w++)
          if (adjacent(v, w, size) && !((mask >> w) & 1) && (!nodes.has(w) || w === end))
            walk(w, mask | (1 << w));
      }

      walk(start, 1 << start);
      return masks;
    });

    function combine(c: number, mask: number) {
      if (c === pairs.length) {
        if (mask === all) full++;
        else gapped++;
        return;
      }
      for (const next of choices[c]) if (!(mask & next)) combine(c + 1, mask | next);
    }

    combine(0, 0);
    const result = auditPuzzle(pairs, size);
    assert.equal(result.aborted, false);
    assert.equal(result.unique, full === 1 && gapped === 0);
    if (result.gapped) assert(gapped > 0);
    if (result.full > 1) assert(full > 1);
  }
});
void test('palette has 16 distinct named colours, with black completely unoutlined', () => {
  assert.equal(new Set(PALETTE.map((p) => p.hex)).size, 16);
  assert(PALETTE.some((p) => p.name === 'White'));
  assert.equal(PALETTE.find((p) => p.name === 'Black')!.outline, undefined);
  assert(catalog.boards[10].some((p) => p.hints.length >= 12));
});
void test('same-colour drags stay one move, another selected-but-unmoved colour does not count', () => {
  let score: MoveScore = { moves: 0, lastColour: null };
  score = registerMove(score, 0);
  assert.equal(score.moves, 1);
  score = registerMove(score, 0);
  score = registerMove(score, 1, false);
  score = registerMove(score, 0);
  assert.equal(score.moves, 1);
  score = registerMove(score, 1);
  assert.equal(score.moves, 2);
  score = registerMove(score, 0);
  assert.equal(score.moves, 3);
  assert(!perfectScore(5, 5, false));
  assert(perfectScore(5, 5, true));
  assert(!perfectScore(6, 5, true));
  assert(!perfectScore(5, 5, true, 1));
  assert(!perfectScore(5, 5, true, 2));
  assert(perfectScore(5, 5, true, 0));
});
void test('all designed solutions can be drawn one colour at a time and earn perfect moves', () => {
  for (const size of SIZES)
    for (const map of catalog.boards[size]) {
      const solution = map.hints;

      const ends = endpoints(solution),
        paths: Paths = ends.map(() => []);

      let score: MoveScore = { moves: 0, lastColour: null };
      for (let c = 0; c < solution.length; c++) {
        paths[c] = [solution[c][0]];
        for (const cell of solution[c].slice(1)) {
          assert(step(paths, ends, c, cell, size, true, map.bridges || []));
          score = registerMove(score, c);
        }
      }
      assert(progress(paths, ends, size, map.bridges || []).won);
      assert(perfectScore(score.moves, ends.length, true));
    }
});
void test('players can double back alongside themselves and save routes outside the designed solution', () => {
  const ends: Pair[] = [
      [0, 35],
      [5, 11],
      [12, 17],
      [18, 23],
      [24, 29],
    ],
    paths = [[0], [], [], [], []];
  assert(step(paths, ends, 0, 1));
  assert(step(paths, ends, 0, 7));
  assert(step(paths, ends, 0, 6));
  assert.deepEqual(paths[0], [0, 1, 7, 6]);
  assert(validPaths(paths, ends));
  assert(step(paths, ends, 0, 7));
  assert(step(paths, ends, 0, 1));
  assert.deepEqual(paths[0], [0, 1]);
});
void test('crossing cuts another pipe and retracing restores the original pipe within the gesture', () => {
  const ends: Pair[] = [
      [0, 35],
      [6, 11],
    ],
    paths = [
      [0, 1],
      [6, 7, 8, 9, 10, 11],
    ],
    original = structuredClone(paths);
  assert(!step(paths, ends, 0, 7, 6, false));
  assert(step(paths, ends, 0, 7, 6, true));
  assert.deepEqual(paths[1], [11, 10, 9, 8]);
  assert(validPaths(paths, ends));
  assert(step(paths, ends, 0, 1, 6, true));
  restoreCuts(paths, original, 0, ends);
  assert.deepEqual(paths[1], original[1]);
  assert(
    !step(
      [[30], []],
      [
        [30, 35],
        [0, 5],
      ],
      0,
      36,
      6,
      true,
    ),
  );
});
void test('cuts retain the longer anchored side regardless of drawing direction, with stable ties', () => {
  const pipe = [6, 7, 8, 9, 10, 11],
    pair: Pair = [6, 11];
  assert.deepEqual(cutPath(pipe, new Set([7]), pair), [11, 10, 9, 8]);
  assert.deepEqual(cutPath(pipe, new Set([10]), pair), [6, 7, 8, 9]);
  assert.deepEqual(cutPath(pipe.slice().reverse(), new Set([7]), pair), [11, 10, 9, 8]);
  assert.deepEqual(cutPath(pipe, new Set([8, 9]), pair), [6, 7]);
  assert.deepEqual(cutPath(pipe, new Set([7, 9]), pair), [11, 10]);
  assert.deepEqual(cutPath([6, 7, 8, 9], new Set([7]), pair), [6]);
  assert.deepEqual(cutPath(pipe, new Set(), pair), pipe);
});
void test('selecting a zero-length endpoint is not a move; clearing a route is an edit', () => {
  assert(sameRoutes([[], [5]], [[0], []]));
  assert(!sameRoutes([[0, 1, 2], []], [[0], []]));
  assert(!sameRoutes([[0, 1, 2], []], [[2, 1, 0], []]));
});
void test('pointer interpolation fills skipped cells, includes diagonal turns and never wraps rows', () => {
  assert.deepEqual(traceCells({ x: 0.5, y: 0.5 }, { x: 4.5, y: 0.5 }, 10), [1, 2, 3, 4]);
  for (const size of SIZES) {
    const cells = traceCells({ x: 0.5, y: 0.5 }, { x: size - 0.5, y: size - 0.5 }, size);

    let last = 0;
    for (const cell of cells) {
      assert(adjacent(last, cell, size));
      last = cell;
    }
    assert.equal(last, size * size - 1);
  }
  assert.deepEqual(traceCells({ x: 2.5, y: 2.5 }, { x: 2.5, y: 2.5 }, 6), []);
});
void test('retracing jumps directly to any earlier cell of the same pipe', () => {
  const ends: Pair[] = [
      [0, 35],
      [5, 11],
    ],
    paths = [[0, 1, 2, 8, 14, 13, 12], []];
  assert(step(paths, ends, 0, 2));
  assert.deepEqual(paths[0], [0, 1, 2]);
  assert(step(paths, ends, 0, 0));
  assert.deepEqual(paths[0], [0]);
});
void test('fill percentage counts only non-node cells, including at start and completion', () => {
  const ends: Pair[] = [
      [0, 4],
      [5, 9],
      [10, 14],
      [15, 19],
      [20, 24],
    ],
    empty = ends.map(() => []);
  assert.deepEqual(progress(empty, ends, 5), {
    filled: 0,
    total: 15,
    percent: 0,
    count: 0,
    won: false,
  });
  const paths: Paths = ends.map(() => []);
  paths[0] = [0, 1];
  assert.equal(progress(paths, ends, 5).percent, 100 / 15);
  paths[0] = [0, 1, 2, 3, 4];
  assert.equal(progress(paths, ends, 5).percent, 20);
  const complete = ends.map((pair, r) => [r * 5, r * 5 + 1, r * 5 + 2, r * 5 + 3, r * 5 + 4]);
  assert.equal(progress(complete, ends, 5).percent, 100);
  assert(progress(complete, ends, 5).won);
});
void test('players can move past a matching endpoint without being forced to connect', () => {
  const ends: Pair[] = [
      [0, 8],
      [5, 11],
      [12, 17],
      [18, 23],
      [24, 29],
    ],
    paths = [[0, 1, 2], [], [], [], []];
  assert(validPaths(paths, ends));
  assert(step(paths, ends, 0, 3));
  assert(validPaths(paths, ends));
  assert(step(paths, ends, 0, 2));
  assert(step(paths, ends, 0, 8));
  assert(connected(paths[0], ends[0]));
});
void test('daily boards are shared by local calendar date and size, and dev levels have separate identity', () => {
  assert.equal(dailyPuzzle(catalog, new Date(2026, 11, 2, 10)).key, '2026-12-02');
  for (const size of SIZES) {
    assert.deepEqual(
      dailyPuzzle(catalog, new Date(2026, 11, 2, 0), size),
      dailyPuzzle(catalog, new Date(2026, 11, 2, 23, 59, 59), size),
    );
  }
  assert.equal(practicePuzzle(catalog, 10, 3).mode, 'dev');
  assert.notEqual(practicePuzzle(catalog, 10, 3).key, practicePuzzle(catalog, 5, 3).key);
});
void test('invalid saved paths, overlaps, disconnected paths and false completion are rejected', () => {
  const solution = catalog.boards[6][0].hints,
    ends = endpoints(solution),
    bad = structuredClone(solution);
  bad[0].push(bad[1][0]);
  assert(!validPaths(bad, ends));
  assert(!validPaths([[99], [], [], [], []], ends));
  assert(
    !validPaths(
      ends.map(() => null),
      ends,
    ),
  );
  const pairs: Pair[] = [
    [0, 1],
    [2, 3],
    [4, 5],
    [6, 7],
    [8, 9],
  ];
  assert(!progress(pairs, pairs, 6).won);
});
