import type { Bridge, Pair } from '../../src/shared/types.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  boardGraph,
  step,
  restoreCuts,
  validPaths,
  progress,
  getPuzzle,
  physicalCell,
} from '../../src/client/ts/engine.ts';
import { auditPuzzle } from '../../tools/puzzles/solver.ts';

const bridges: Bridge[] = [{ cell: 4, over: 'h' }];
void test('crossing graph has two independent straight lanes and no turns', () => {
  const { adj, slots } = boardGraph(3, bridges);
  assert.equal(slots.length, 10);
  assert.deepEqual(adj[4].sort(), [3, 5]);
  assert.deepEqual(adj[13].sort(), [1, 7]);
  const ends: Pair[] = [
      [3, 5],
      [1, 7],
    ],
    paths = [[3], []];
  assert(step(paths, ends, 0, 4, 3, true, bridges));
  assert(!step(paths, ends, 0, 7, 3, true, bridges));
  assert(step(paths, ends, 0, 5, 3, true, bridges));
  paths[1] = [1];
  assert(step(paths, ends, 1, 4, 3, true, bridges));
  assert.deepEqual(paths[1], [1, 13]);
  assert(step(paths, ends, 1, 7, 3, true, bridges));
  assert.deepEqual(paths[0], [3, 4, 5]);
  assert(validPaths(paths, ends, 3, bridges));
});
void test('only the occupied lane is cut and backtracking restores it', () => {
  const crossings: Bridge[] = [{ cell: 12, over: 'h' }],
    ends: Pair[] = [
      [10, 14],
      [2, 22],
      [6, 8],
    ],
    paths = [[10, 11, 12, 13, 14], [2, 7, 37, 17, 22], [6]],
    original = structuredClone(paths);
  assert(step(paths, ends, 2, 7, 5, true, crossings));
  assert(step(paths, ends, 2, 12, 5, true, crossings));
  assert.deepEqual(paths[0], original[0]);
  assert.deepEqual(paths[1], [22, 17]);
  assert(step(paths, ends, 2, 6, 5, true, crossings));
  restoreCuts(paths, original, 2, ends);
  assert.deepEqual(paths[0], original[0]);
  assert.deepEqual(paths[1], original[1]);
});
void test('fill counts both crossing lanes and excludes nodes', () => {
  const ends: Pair[] = [
      [3, 5],
      [1, 7],
    ],
    paths = [[3, 4, 5], []];
  assert.deepEqual(progress(paths, ends, 3, bridges), {
    filled: 1,
    total: 6,
    percent: (1 / 6) * 100,
    count: 1,
    won: false,
  });
  paths[1] = [1, 13, 7];
  assert.equal(progress(paths, ends, 3, bridges).filled, 2);
});
void test('all eight transforms preserve lane directions and overpass orientation', () => {
  const hints = [
      [0, 1, 2],
      [3, 4, 5],
      [6, 7, 8],
      [10, 13, 16],
    ],
    catalog = { revision: 'fixture', boards: { 3: [{ hints, bridges }] } };
  // Transform a real valid crossing fragment; endpoints here are only for geometry.
  for (let t = 0; t < 8; t++) {
    const p = getPuzzle(catalog, 3, 1, t);
    for (const pipe of p.solution) for (const v of pipe) assert(physicalCell(v, 3) < 9);
    assert.equal(p.bridges[0].over, t & 1 ? 'v' : 'h');
    assert.equal(p.bridges[0].cell, 4);
    assert.equal(p.solution[1][1], t & 1 ? 13 : 4);
    assert.equal(p.solution[3][1], t & 1 ? 4 : 13);
  }
});
void test('crossing solver agrees with independent exhaustive enumeration', () => {
  const size = 3,
    { slots, adj } = boardGraph(size, bridges),
    pairs = [
      [0, 8],
      [2, 6],
      [1, 7],
    ],
    nodes = new Set(pairs.flat()),
    choices = pairs.map(([start, end]) => {
      const routes: Set<number>[] = [];

      function walk(v: number, used: Set<number>) {
        if (v === end) {
          routes.push(new Set(used));
          return;
        }
        for (const w of adj[v])
          if (!used.has(w) && (!nodes.has(w) || w === end)) {
            used.add(w);
            walk(w, used);
            used.delete(w);
          }
      }

      walk(start, new Set([start]));
      return routes;
    });

  let full = 0,
    gapped = 0;

  function combine(c: number, used: Set<number>) {
    if (c === pairs.length) {
      if (used.size === slots.length) full++;
      else gapped++;
      return;
    }
    for (const route of choices[c])
      if ([...route].every((v) => !used.has(v))) combine(c + 1, new Set([...used, ...route]));
  }

  combine(0, new Set());
  const r = auditPuzzle(pairs, size, { bridges });
  assert(!r.aborted);
  assert.equal(r.unique, full === 1 && gapped === 0);
  if (r.gapped) assert(gapped > 0);
  if (r.full > 1) assert(full > 1);
});
void test('crossing audit rejects both multiple full solutions and gapped pairings', () => {
  const ambiguous = auditPuzzle(
    [
      [0, 8],
      [6, 2],
    ],
    3,
    { bridges },
  );
  assert(!ambiguous.unique);
  assert(ambiguous.full > 1 || ambiguous.gapped > 0);
  const gapped = auditPuzzle(
    [
      [0, 2],
      [6, 8],
    ],
    3,
    { bridges },
  );
  assert(!gapped.unique);
  assert(gapped.gapped > 0);
  assert(
    auditPuzzle(
      [
        [0, 8],
        [6, 2],
      ],
      3,
      { bridges, limit: 1 },
    ).aborted,
  );
});
