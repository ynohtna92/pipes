import type { Paths, Bridge } from '../../src/shared/types.ts';
import type { AuthoringCatalog, Design } from './types.ts';
import { createHash } from 'node:crypto';
import {
  endpoints,
  noSelfTouch,
  validPaths,
  progress,
  getPuzzle,
} from '../../src/client/ts/engine.ts';
import { auditPuzzle } from './solver.ts';

export const bridgeLimit = (size: number) => [1, 2, 4, 4, 4, 4][size - 5];

export function variants(hints: Paths, size: number, bridges: Bridge[] = []) {
  const out = [],
    total = size * size;
  for (let c = 0; c < hints.length; c++)
    for (let i = 1; i < hints[c].length - 1; i++) {
      const cell = hints[c][i],
        x = cell % size,
        y = Math.floor(cell / size);
      if (
        cell >= total ||
        x < 1 ||
        y < 1 ||
        x >= size - 1 ||
        y >= size - 1 ||
        bridges.some(
          (b) => Math.abs((b.cell % size) - x) + Math.abs(Math.floor(b.cell / size) - y) < 2,
        )
      )
        continue;
      const vertical = Math.abs(hints[c][i - 1] - cell) === size;
      if (hints[c][i + 1] - cell !== cell - hints[c][i - 1]) continue;
      const a = cell - (vertical ? 1 : size),
        b = cell + (vertical ? 1 : size),
        ends = endpoints(hints),
        ca = ends.findIndex((p) => p.includes(a)),
        cb = ends.findIndex((p) => p.includes(b));
      if (ca < 0 || cb < 0 || ca === cb || ca === c || cb === c) continue;
      const next = hints.map((p) => p.slice());
      if (vertical) next[c][i] = cell + total;
      const first = next[ca].at(-1) === a ? next[ca] : next[ca].slice().reverse(),
        last = next[cb][0] === b ? next[cb] : next[cb].slice().reverse();

      const joined = [...first, cell + (vertical ? 0 : total), ...last],
        paths = next.filter((_, k) => k !== ca && k !== cb);
      paths.push(joined);
      const crossing: Bridge[] = [...bridges, { cell, over: vertical ? 'v' : 'h' }];
      if (
        paths.some((p) => !noSelfTouch(p, size, crossing)) ||
        !validPaths(paths, endpoints(paths), size, crossing) ||
        !progress(paths, endpoints(paths), size, crossing).won
      )
        continue;
      out.push({ hints: paths, bridges: crossing });
    }
  return out;
}

export function addBridgeLevels(catalog: AuthoringCatalog, { budget = 100000, every = 3 } = {}) {
  const baseFive = catalog.boards[5]?.filter((m) => !m.bridges?.length) || [];
  for (const [key, maps] of Object.entries(catalog.boards)) {
    const size = Number(key),
      cap = bridgeLimit(size),
      buckets: Design[][] = Array.from({ length: cap }, () => []),
      seen = new Set();

    let audits = 0;
    if (maps.some((m) => m.bridges?.length)) {
      console.log(`${size}x${size}: retaining existing bridge levels`);
      continue;
    }
    if (size === 10 && !baseFive.length)
      throw Error('10x10 bridge authoring requires 5x5 source maps in the same catalog.');

    function search(hints: Paths, bridges: Bridge[] = []) {
      for (const v of variants(hints, size, bridges)) {
        const id = JSON.stringify([
          v.bridges.map((b) => b.cell).sort((a, b) => a - b),
          endpoints(v.hints)
            .map((p) => p.slice().sort((a, b) => a - b))
            .sort((a, b) => a[0] - b[0]),
        ]);
        if (seen.has(id)) continue;
        seen.add(id);
        const depth = v.bridges.length;
        if (buckets[depth - 1].length < Math.ceil(maps.length / every / cap)) {
          const audit = auditPuzzle(v.hints, size, { bridges: v.bridges, limit: budget });
          audits++;
          if (audit.unique)
            buckets[depth - 1].push({
              ...v,
              nodes: endpoints(v.hints),
              proof: { full: 1, gapped: 0, nodes: audit.nodes },
            });
        }
        if (depth < cap) search(v.hints, v.bridges);
      }
    }

    if (size === 10 && baseFive.length) {
      // Compose four independently covered 5x5 regions, then audit the whole
      // board: open seams are still legal routes and must not add alternatives.
      const ordinary = baseFive.filter((m) => m.hints.length === 4),
        crossed = baseFive.flatMap((m) => variants(m.hints, 5)).filter((m) => m.hints.length === 4);

      let seed = 843612;

      const rand = (n: number) => {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        return (seed >>> 0) % n;
      };
      for (let count = 1; count <= 4; count++)
        for (
          let attempt = 0;
          attempt < 5000 && buckets[count - 1].length < Math.ceil(maps.length / every / cap);
          attempt++
        ) {
          const hints: Paths = [],
            bridges: Bridge[] = [];
          for (let k = 0; k < 4; k++) {
            const pool = k < count ? crossed : ordinary;
            if (!pool.length) throw Error('10x10 composition needs four-colour 5x5 tiles.');
            const tile = getPuzzle(
                { revision: catalog.revision, boards: { 5: [pool[rand(pool.length)]] } },
                5,
                1,
                rand(8),
              ),
              ox = (k % 2) * 5,
              oy = Math.floor(k / 2) * 5;

            const cell = (v: number) => (Math.floor((v % 25) / 5) + oy) * 10 + (v % 5) + ox,
              slot = (v: number) => cell(v) + (v >= 25 ? 100 : 0);
            hints.push(...tile.solution.map((p) => p.map(slot)));
            bridges.push(...tile.bridges.map((b) => ({ ...b, cell: cell(b.cell) })));
          }
          const id = JSON.stringify([endpoints(hints), bridges]);
          if (seen.has(id)) continue;
          seen.add(id);
          const audit = auditPuzzle(hints, 10, { bridges, limit: budget });
          audits++;
          if (audit.unique)
            buckets[count - 1].push({
              hints,
              bridges,
              nodes: endpoints(hints),
              proof: { full: 1, gapped: 0, nodes: audit.nodes },
            });
        }
    } else
      for (const map of maps) {
        search(map.hints || map);
        if (buckets.every((b) => b.length >= Math.ceil(maps.length / every / cap))) break;
      }
    if (buckets.some((b) => !b.length))
      throw Error(
        `${size}x${size}: no verified map for each crossing count (${buckets.map((b) => b.length).join(',')})`,
      );
    const cursor = buckets.map(() => 0);

    let inserted = 0;
    for (let i = every - 1; i < maps.length; i += every) {
      let count = inserted % cap;
      for (let j = 0; j < cap && cursor[count] >= buckets[count].length; j++)
        count = (count + 1) % cap;
      if (cursor[count] >= buckets[count].length) break;
      const entry = buckets[count][cursor[count]++];
      maps[i] = { ...entry, id: maps[i].id };
      inserted++;
    }
    console.log(
      `${size}x${size}: ${inserted} bridge levels, 1–${cap} crossings; ${buckets.map((b) => b.length).join('/')} verified designs (${audits} audits)`,
    );
  }
  catalog.schema = 3;
  catalog.revision =
    'pipes-v6-' +
    createHash('sha256').update(JSON.stringify(catalog.boards)).digest('hex').slice(0, 12);
  return catalog;
}
