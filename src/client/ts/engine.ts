import type {
  Bridge,
  Route,
  Paths,
  Pair,
  Catalog,
  BoardLayout,
  Puzzle,
  DailyProfile,
  MoveScore,
  Point,
} from '../../shared/types.ts';

export const SIZES = [5, 6, 7, 8, 9, 10];

export const PALETTE: { name: string; hex: string; outline?: string }[] = [
  { name: 'Coral', hex: '#f18b76' },
  { name: 'Gold', hex: '#eacb68' },
  { name: 'Blue', hex: '#7db9d2' },
  { name: 'Lilac', hex: '#bc9cde' },
  { name: 'Green', hex: '#a7cd8b' },
  { name: 'Orange', hex: '#f5a044' },
  { name: 'Pink', hex: '#e675c6' },
  { name: 'Turquoise', hex: '#56d3ca' },
  { name: 'White', hex: '#f5f5ec' },
  { name: 'Black', hex: '#111516' },
  { name: 'Crimson', hex: '#d64d67' },
  { name: 'Royal blue', hex: '#5b80ee' },
  { name: 'Olive', hex: '#a9b349' },
  { name: 'Sand', hex: '#d2aa82' },
  { name: 'Silver', hex: '#9aaeb5' },
  { name: 'Violet', hex: '#8b6ae0' },
];

export const adjacent = (a: number, b: number, size = 6) =>
  Math.abs((a % size) - (b % size)) + Math.abs(Math.floor(a / size) - Math.floor(b / size)) === 1;

export const physicalCell = (v: number, size: number) => v % (size * size);

export function routeAdjacent(a: number, b: number, size = 6, bridges: Bridge[] = []) {
  const total = size * size,
    pa = physicalCell(a, size),
    pb = physicalCell(b, size);
  if (!adjacent(pa, pb, size)) return false;
  const vertical = Math.abs(pa - pb) === size;
  return [a, b].every((v) => {
    const cell = physicalCell(v, size),
      bridge = bridges.some((b) => b.cell === cell);
    return bridge ? v >= total === vertical : v < total;
  });
}

export function routeCell(from: number, to: number, size = 6, bridges: Bridge[] = []) {
  const cell = physicalCell(to, size);
  return bridges.some((b) => b.cell === cell) && Math.abs(physicalCell(from, size) - cell) === size
    ? cell + size * size
    : cell;
}

export function boardGraph(size: number, bridges: Bridge[] = []) {
  const total = size * size,
    slots = [...Array.from({ length: total }, (_, v) => v), ...bridges.map((b) => b.cell + total)];

  const adj = Array.from({ length: total * 2 }, (): number[] => []);
  for (const v of slots)
    for (const w of [
      physicalCell(v, size) - size,
      physicalCell(v, size) + size,
      physicalCell(v, size) - 1,
      physicalCell(v, size) + 1,
    ]) {
      if (w < 0 || w >= total) continue;
      const next = routeCell(v, w, size, bridges);
      if (routeAdjacent(v, next, size, bridges)) adj[v].push(next);
    }
  return { slots, adj };
}

export function noSelfTouch(path: Route, size = 6, bridges: Bridge[] = []) {
  for (let i = 0; i < path.length; i++)
    for (let j = i + 2; j < path.length; j++)
      if (routeAdjacent(path[i], path[j], size, bridges)) return false;
  return true;
}

export const dayKey = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export const nextMidnight = (date = new Date()) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();

const mod = (a: number, n: number) => ((a % n) + n) % n;

export function getPuzzle(
  catalog: Catalog,
  size: number,
  level: number,
  transform = 0,
): BoardLayout {
  const list = catalog.boards[size],
    index = mod(level - 1, list.length),
    entry = list[index],
    hints = Array.isArray(entry) ? entry : entry.hints;

  const mapCell = (v: number) => {
      const base = physicalCell(v, size);

      let x = base % size,
        y = Math.floor(base / size);
      if (transform & 4) x = size - 1 - x;
      for (let r = 0; r < (transform & 3); r++) [x, y] = [size - 1 - y, x];
      return y * size + x;
    },
    sourceBridges = Array.isArray(entry) ? [] : entry.bridges || [],
    bridges: Bridge[] = sourceBridges.map((b) => ({
      cell: mapCell(b.cell),
      over: transform & 1 ? (b.over === 'h' ? 'v' : 'h') : b.over,
    }));
  return {
    size,
    level: index + 1,
    revision: catalog.revision,
    bridges,
    solution: hints.map((p) =>
      p.map((v) => {
        const crossing = sourceBridges.some((b) => b.cell === physicalCell(v, size));
        return mapCell(v) + (crossing && v >= size * size !== !!(transform & 1) ? size * size : 0);
      }),
    ),
  };
}

export const WEEKLY_SCHEDULE = [
  { name: 'Monday', size: 5 },
  { name: 'Tuesday', size: 6 },
  { name: 'Wednesday', size: 7 },
  { name: 'Thursday', size: 8 },
  { name: 'Friday', size: 9 },
  { name: 'Saturday', size: 10 },
  { name: 'Sunday', size: 6 },
];

export function dailyProfile(date = new Date()): DailyProfile {
  const key = dayKey(date),
    day = (new Date(key + 'T00:00:00Z').getUTCDay() + 6) % 7;
  return {
    ...WEEKLY_SCHEDULE[day],
    day,
    week: Math.floor((Date.parse(key) - Date.parse('2026-11-30')) / 604800000),
  };
}

export function dailyPuzzle(catalog: Catalog, date = new Date(), size?: number): Puzzle {
  let schedule = size === undefined ? dailyProfile(date) : null;
  size ??= schedule?.size ?? 6;
  const offset = Math.floor((Date.parse(dayKey(date)) - Date.parse('2026-12-09')) / 86400000),
    count = catalog.boards[size].length;

  let level = offset + 1,
    transform = mod(Math.floor(offset / count), 8);
  if (schedule) {
    const entries = catalog.dailyPlan?.entries || [],
      planned = entries.find((entry) => entry.date === dayKey(date));
    if (planned && planned.size === size) {
      level = planned.level;
      transform = planned.transform;
    } else if (entries.length) {
      // Beyond the authored year, reuse original verified maps deterministically
      // by local calendar date while retaining the weekday's board size.
      const pool = entries.filter((entry) => entry.size === size);

      let hash = 2166136261;
      for (const c of dayKey(date)) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
      const entry = pool[(hash >>> 0) % pool.length];
      level = entry.level;
      transform = entry.transform;
    } else {
      level = mod(schedule.week, count) + 1;
      transform = mod(Math.floor(schedule.week / count), 8);
    }
    const entry = catalog.boards[size][level - 1];
    schedule = {
      ...schedule,
      connections: (Array.isArray(entry) ? entry : entry.hints).length,
      bridges: Array.isArray(entry) ? 0 : entry.bridges?.length || 0,
    };
  }
  const puzzle = getPuzzle(catalog, size, level, transform);
  return {
    ...puzzle,
    revision: puzzle.revision + (schedule ? '-local-profile-v1' : ''),
    schedule,
    number: offset + 1,
    key: dayKey(date),
    mode: 'daily',
  };
}

export function practicePuzzle(catalog: Catalog, size: number, level: number): Puzzle {
  return {
    ...getPuzzle(catalog, size, level),
    number: level,
    key: `dev:${size}:${level}`,
    mode: 'dev',
  };
}

export function endpoints(solution: Paths): Pair[] {
  return solution.map((p) => [p[0], p.at(-1)!]);
}

export function connected(path: Route, ends: Pair) {
  return (
    path.length > 1 &&
    ends.includes(path[0]) &&
    ends.includes(path.at(-1)!) &&
    path[0] !== path.at(-1)!
  );
}

export function progress(paths: Paths, ends: Pair[], size = 6, bridges: Bridge[] = []) {
  const nodes = new Set(ends.flat()),
    occupied = new Set(paths.flat());

  const filled = [...occupied].filter((v) => !nodes.has(v)).length,
    total = size * size + bridges.length - nodes.size;

  const count = paths.filter((p, c) => connected(p, ends[c])).length;
  return {
    filled,
    total,
    percent: total ? (filled / total) * 100 : 100,
    count,
    won: filled === total && count === ends.length,
  };
}

export function validPaths(
  paths: unknown,
  ends: Pair[],
  size = 6,
  bridges: Bridge[] = [],
): paths is Paths {
  if (!Array.isArray(paths) || paths.length !== ends.length) return false;
  const used = new Set<number>();
  return (paths as unknown[]).every((candidate, c) => {
    if (!Array.isArray(candidate)) return false;
    const p: unknown[] = candidate;

    const first = p[0];
    if (p.length && (typeof first !== 'number' || !ends[c].includes(first))) return false;
    return p.every((v, i) => {
      const previous = p[i - 1];
      if (
        typeof v !== 'number' ||
        !Number.isInteger(v) ||
        v < 0 ||
        v >= size * size * 2 ||
        (v >= size * size && !bridges.some((b) => b.cell === v - size * size)) ||
        used.has(v) ||
        ends.some((e, k) => k !== c && e.includes(v)) ||
        (i > 0 && (typeof previous !== 'number' || !routeAdjacent(previous, v, size, bridges))) ||
        (i > 0 && i < p.length - 1 && ends[c].includes(v)) ||
        (ends[c].includes(v) && bridges.some((b) => b.cell === physicalCell(v, size)))
      )
        return false;
      used.add(v);
      return true;
    });
  });
}

// Keep an endpoint-connected remainder. A completed pipe can survive from
// either end; a partial pipe must remain attached to its existing endpoint.
export function cutPath(path: Route, occupied: Set<number>, pair: Pair): Route {
  const first = path.findIndex((v) => occupied.has(v));
  if (first < 0) return path.slice();
  let last = path.length - 1;
  while (last > first && !occupied.has(path[last])) last--;
  const prefix = path.slice(0, first),
    suffix = path.slice(last + 1).reverse();

  const candidates = [prefix, suffix].filter((p) => p.length && pair.includes(p[0]));
  return candidates.reduce((best, p) => (p.length > best.length ? p : best), []);
}

export function step(
  paths: Paths,
  ends: Pair[],
  c: number,
  cell: number,
  size = 6,
  allowCut = false,
  bridges: Bridge[] = [],
) {
  if (!Number.isInteger(cell) || cell < 0 || cell >= size * size * 2) return false;
  const p = paths[c];
  if (!p.length || cell === p.at(-1)!) return false;
  const direct = p.indexOf(cell);
  if (direct >= 0) {
    p.splice(direct + 1);
    return true;
  }
  if (cell < size * size && physicalCell(p.at(-1)!, size) !== cell)
    cell = routeCell(p.at(-1)!, cell, size, bridges);
  const old = p.indexOf(cell);
  if (old >= 0) {
    p.splice(old + 1);
    return true;
  }
  if (!routeAdjacent(p.at(-1)!, cell, size, bridges)) return false;
  if (connected(p, ends[c]) || ends.some((e, k) => k !== c && e.includes(cell))) return false;
  const other = paths.findIndex((q, k) => k !== c && q.includes(cell));
  if (other >= 0) {
    if (!allowCut) return false;
    paths[other] = cutPath(paths[other], new Set([cell]), ends[other]);
  }
  p.push(cell);
  return true;
}

export function restoreCuts(paths: Paths, original: Paths, c: number, ends: Pair[]) {
  const occupied = new Set(paths[c]);
  for (let k = 0; k < paths.length; k++)
    if (k !== c) paths[k] = cutPath(original[k], occupied, ends[k]);
}

// Endpoint selection alone isn't a move, but clearing a drawn route is.
export function sameRoutes(a: Paths, b: Paths) {
  return (
    a.length === b.length &&
    a.every((p, c) => {
      const q = b[c];
      if (p.length < 2 && q.length < 2) return true;
      return p.length === q.length && p.every((v, i) => v === q[i]);
    })
  );
}

export function registerMove(score: MoveScore, colour: number, changed = true) {
  return !changed
    ? { ...score }
    : { moves: score.moves + (score.lastColour === colour ? 0 : 1), lastColour: colour };
}

export const perfectScore = (moves: number, colours: number, won: boolean, hints = 0) =>
  won && moves === colours && hints === 0;

// Traverse grid boundaries rather than dropping events or finding routes around obstacles.
export function traceCells(from: Point, to: Point, size: number) {
  let x = Math.max(0, Math.min(size - 1, Math.floor(from.x))),
    y = Math.max(0, Math.min(size - 1, Math.floor(from.y)));

  const endX = Math.max(0, Math.min(size - 1, Math.floor(to.x))),
    endY = Math.max(0, Math.min(size - 1, Math.floor(to.y)));

  const dx = to.x - from.x,
    dy = to.y - from.y,
    sx = Math.sign(dx),
    sy = Math.sign(dy),
    out = [];

  let tx = dx ? ((sx > 0 ? x + 1 : x) - from.x) / dx : Infinity,
    ty = dy ? ((sy > 0 ? y + 1 : y) - from.y) / dy : Infinity;

  const dtx = dx ? Math.abs(1 / dx) : Infinity,
    dty = dy ? Math.abs(1 / dy) : Infinity;
  for (let i = 0; i < size * 2 + 2 && (x !== endX || y !== endY); i++) {
    if (tx <= ty) {
      x += sx;
      tx += dtx;
    } else {
      y += sy;
      ty += dty;
    }
    if (x < 0 || y < 0 || x >= size || y >= size) break;
    out.push(y * size + x);
  }
  return out;
}
