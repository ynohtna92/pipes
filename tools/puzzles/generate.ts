import type { Paths, Bridge } from '../../src/shared/types.ts';
import type { AuthoringCatalog, Design } from './types.ts';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { noSelfTouch, validPaths, endpoints, progress, SIZES } from '../../src/client/ts/engine.ts';
import { auditPuzzle } from './solver.ts';

const neighbours = (size: number) =>
  Array.from({ length: size * size }, (_, v) =>
    [v - size, v + size, v - 1, v + 1].filter(
      (w) =>
        w >= 0 &&
        w < size * size &&
        Math.abs((w % size) - (v % size)) +
          Math.abs(Math.floor(w / size) - Math.floor(v / size)) ===
          1,
    ),
  );

export function countDesignedSolutions(paths: Paths, size = 6, limit = 250000) {
  const total = size * size,
    adj = neighbours(size),
    colours = paths.length,
    all = (1 << colours) - 1;

  const board = new Int8Array(total).fill(-1),
    ends = endpoints(paths);
  ends.forEach((p, c) => p.forEach((v) => (board[v] = c)));
  let count = 0,
    nodes = 0,
    aborted = false;

  function search(done: number) {
    if (++nodes > limit) {
      aborted = true;
      return;
    }
    if (count >= 2 || aborted) return;
    if (done === all) {
      if (!board.includes(-1)) count++;
      return;
    }
    let best = -1,
      choices = 100;
    for (let c = 0; c < colours; c++)
      if (!((done >> c) & 1)) {
        const [a, b] = ends[c],
          n = adj[a].filter((v) => board[v] === -1 || v === b).length;
        if (!n) return;
        if (n < choices) {
          best = c;
          choices = n;
        }
      }
    const c = best,
      [a, b] = ends[c];

    function walk(v: number) {
      if (++nodes > limit) {
        aborted = true;
        return;
      }
      if (count >= 2 || aborted) return;
      for (const w of adj[v]) {
        if (w === b) {
          search(done | (1 << c));
          continue;
        }
        if (board[w] !== -1) continue;
        if (adj[v].includes(b) || adj[w].some((x) => board[x] === c && x !== v && x !== b))
          continue;
        board[w] = c;
        let ok = true;

        const availableEndpoints = new Set([w, b]);
        for (let k = 0; k < colours; k++)
          if (k !== c && !((done >> k) & 1)) {
            availableEndpoints.add(ends[k][0]);
            availableEndpoints.add(ends[k][1]);
          }
        for (let x = 0; x < total && ok; x++)
          if (board[x] === -1) {
            let degree = 0;
            for (const y of adj[x]) if (board[y] === -1 || availableEndpoints.has(y)) degree++;
            if (degree < 2) ok = false;
          }
        if (ok)
          for (let k = 0; k < colours && ok; k++)
            if (!((done >> k) & 1)) {
              const start = k === c ? w : ends[k][0],
                target = ends[k][1],
                seen = new Set([start]),
                q = [start];
              for (let i = 0; i < q.length && !seen.has(target); i++)
                for (const y of adj[q[i]])
                  if (!seen.has(y) && (board[y] === -1 || y === target)) {
                    seen.add(y);
                    q.push(y);
                  }
              if (!seen.has(target)) ok = false;
            }
        if (ok) walk(w);
        board[w] = -1;
      }
    }

    walk(a);
  }

  search(0);
  return { count, nodes, aborted };
}

export function generateCatalog({
  sizes = SIZES,
  count = 365,
  seed: initialSeed = 843612,
  budget = 100000,
  output = new URL('../../src/server/data/puzzles.json', import.meta.url),
  reuse = null,
}: {
  sizes?: number[];
  count?: number;
  seed?: number;
  budget?: number;
  output?: URL | string;
  reuse?: AuthoringCatalog | null;
} = {}) {
  let seed = initialSeed;

  const rand = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };

  const catalog: AuthoringCatalog = {
    revision: 'pipes-v6',
    schema: 3,
    validation: 'one-complete-routing-no-gapped-alternatives',
    boards: {},
  };
  for (const size of sizes) {
    const total = size * size,
      adj = neighbours(size),
      puzzles: Design[] = [],
      keys = new Set();

    let tries = 0;

    const routeKey = (paths: Paths) =>
      paths
        .map((p) => [p[0], p.at(-1)!].sort((a, b) => a - b).join(','))
        .sort()
        .join(';');

    const accept = (paths: Paths, bridges: Bridge[] = []) => {
      const key = routeKey(paths) + JSON.stringify(bridges);
      if (keys.has(key)) return false;
      if (
        !validPaths(paths, endpoints(paths), size, bridges) ||
        !progress(paths, endpoints(paths), size, bridges).won ||
        paths.some((p) => !noSelfTouch(p, size, bridges))
      )
        return false;
      const proof = auditPuzzle(paths, size, { limit: budget, bridges });
      if (!proof.unique) return false;
      keys.add(key);
      puzzles.push({
        id: `${size}-${String(puzzles.length + 1).padStart(3, '0')}`,
        nodes: endpoints(paths),
        hints: paths,
        ...(bridges.length ? { bridges } : {}),
        proof: { full: 1, gapped: 0, nodes: proof.nodes },
      });
      return true;
    };
    for (const entry of reuse?.boards?.[size] || []) {
      if (puzzles.length >= count) break;
      accept(entry.hints || entry, entry.bridges || []);
    }
    console.log(`${size}x${size}: ${puzzles.length} reusable maps passed strict validation`);
    let snake = Array.from({ length: total }, (_, i) => {
      const r = Math.floor(i / size);
      return r * size + (r % 2 ? size - 1 - (i % size) : i % size);
    });
    while (puzzles.length < count && tries++ < 1000000) {
      for (let j = 0; j < total * 2; j++) {
        if (rand() < 0.5) snake.reverse();
        const opts = adj[snake[0]].filter((v) => v !== snake[1]),
          w = opts[Math.floor(rand() * opts.length)],
          i = snake.indexOf(w);
        snake = [...snake.slice(0, i).reverse(), ...snake.slice(i)];
      }
      const colours = Math.max(4, size - 1) + Math.floor(rand() * 4);

      const maxEnds = snake.map((_, start) => {
        let end = start + 3;
        while (end <= total && noSelfTouch(snake.slice(start, end), size)) end++;
        return end - 1;
      });

      const memo = new Map<string, boolean>();

      function possible(start: number, left: number): boolean {
        if (!left) return start === total;
        if (total - start < left * 3) return false;
        const key = start + ':' + left;
        if (memo.has(key)) return memo.get(key)!;
        for (let end = start + 3; end <= Math.min(maxEnds[start], total - 3 * (left - 1)); end++)
          if (possible(end, left - 1)) {
            memo.set(key, true);
            return true;
          }
        memo.set(key, false);
        return false;
      }

      if (!possible(0, colours)) continue;
      const paths = [];

      let start = 0;
      for (let left = colours; left > 0; left--) {
        const options = [];
        for (let end = start + 3; end <= Math.min(maxEnds[start], total - 3 * (left - 1)); end++)
          if (possible(end, left - 1)) options.push(end);
        const end = options[Math.floor(rand() * options.length)];
        paths.push(snake.slice(start, end));
        start = end;
      }
      if (keys.has(routeKey(paths))) continue;
      const result = countDesignedSolutions(paths, size, 40000);
      if (result.count !== 1 || result.aborted) continue;
      if (!accept(paths)) continue;
      if (puzzles.length % 100 === 0)
        console.log(`${size}x${size}: ${puzzles.length} verified levels (${tries} candidates)`);
    }
    if (puzzles.length !== count)
      throw Error(
        `Only generated ${puzzles.length} levels for ${size}x${size}; catalog not replaced.`,
      );
    catalog.boards[size] = puzzles;
    console.log(
      `${size}x${size}: complete, ${Math.min(...puzzles.map((p) => p.hints.length))}–${Math.max(...puzzles.map((p) => p.hints.length))} pipes`,
    );
  }
  catalog.revision =
    'pipes-v6-' +
    createHash('sha256').update(JSON.stringify(catalog.boards)).digest('hex').slice(0, 12);
  const target = output instanceof URL ? output : path.resolve(output),
    temporary = target instanceof URL ? new URL(target.href + '.tmp') : target + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(catalog));
  fs.renameSync(temporary, target);
  console.log(`Saved ${sizes.length * count} strictly verified levels.`);
  return catalog;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url)
  generateCatalog();
