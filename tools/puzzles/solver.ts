import type { Paths, Bridge } from '../../src/shared/types.ts';
import { boardGraph } from '../../src/client/ts/engine.ts';

// Offline only. Enumerates the same simple orthogonal paths the client permits.
// Unlike a full-cover-only solver, it also finds pairings that leave gaps.
export function auditPuzzle(
  solution: Paths,
  size: number,
  { limit = 500000, bridges = [] }: { limit?: number; bridges?: Bridge[] } = {},
) {
  const total = size * size + bridges.length,
    ends = solution.map((p) => [p[0], p.at(-1)!]),
    colours = ends.length,
    all = (1 << colours) - 1;

  const { adj } = boardGraph(size, bridges),
    capacity = size * size * 2;

  const board = new Int8Array(capacity).fill(-1),
    routes: Paths = ends.map(() => []);
  ends.forEach((pair, c) => pair.forEach((v) => (board[v] = c)));
  const seen = new Int32Array(capacity),
    queue = new Int16Array(capacity);

  let generation = 0,
    nodes = 0,
    full = 0,
    gapped = 0,
    aborted = false,
    witness: Paths | null = null;

  const stop = () => aborted || gapped > 0 || full > 1;

  function reachable(start: number, target: number) {
    const mark = ++generation;

    let head = 0,
      tail = 1;
    queue[0] = start;
    seen[start] = mark;
    while (head < tail) {
      const v = queue[head++];
      for (const w of adj[v]) {
        if (w === target) return true;
        if (board[w] === -1 && seen[w] !== mark) {
          seen[w] = mark;
          queue[tail++] = w;
        }
      }
    }
    return false;
  }

  function search(done: number, occupied: number) {
    if (++nodes > limit) {
      aborted = true;
      return;
    }
    if (stop()) return;
    if (done === all) {
      if (occupied === total) full++;
      else {
        gapped++;
        witness = routes.map((p) => p.slice());
      }
      return;
    }
    let best = -1,
      score = Infinity,
      reverse = false;
    for (let c = 0; c < colours; c++)
      if (!((done >> c) & 1)) {
        const [a, b] = ends[c],
          na = adj[a].filter((v) => board[v] === -1 || v === b).length,
          nb = adj[b].filter((v) => board[v] === -1 || v === a).length;
        if (!na || !nb || !reachable(a, b)) return;
        const s =
          Math.min(na, nb) * 100 +
          Math.abs((a % size) - (b % size)) +
          Math.abs(Math.floor(a / size) - Math.floor(b / size));
        if (s < score) {
          best = c;
          score = s;
          reverse = nb < na;
        }
      }
    const c = best,
      [a, b] = reverse ? ends[c].slice().reverse() : ends[c],
      route = [a];

    function walk(v: number, used: number) {
      if (++nodes > limit) {
        aborted = true;
        return;
      }
      if (stop()) return;
      // Shorter routes first so gap-producing alternatives are rejected quickly.
      const options = adj[v]
        .slice()
        .sort(
          (x, y) =>
            Math.abs((x % size) - (b % size)) +
            Math.abs(Math.floor(x / size) - Math.floor(b / size)) -
            (Math.abs((y % size) - (b % size)) +
              Math.abs(Math.floor(y / size) - Math.floor(b / size))),
        );
      for (const w of options) {
        if (w === b) {
          routes[c] = [...route, b];
          search(done | (1 << c), used);
          if (stop()) return;
          continue;
        }
        if (board[w] !== -1) continue;
        board[w] = c;
        route.push(w);
        let ok = reachable(w, b);
        for (let k = 0; k < colours && ok; k++)
          if (k !== c && !((done >> k) & 1)) ok = reachable(ends[k][0], ends[k][1]);
        if (ok) walk(w, used + 1);
        route.pop();
        board[w] = -1;
        if (stop()) return;
      }
    }

    walk(a, occupied);
  }

  search(0, colours * 2);
  return { unique: !aborted && full === 1 && gapped === 0, full, gapped, nodes, aborted, witness };
}
