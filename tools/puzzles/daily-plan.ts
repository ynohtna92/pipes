import type {
  AuthoringCatalog,
  Design,
  VerifiedDesign,
  Proof,
  DailyPlan,
  Survey,
} from './types.ts';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { variants } from './bridges.ts';
import { auditPuzzle } from './solver.ts';
import { endpoints, noSelfTouch, physicalCell } from '../../src/client/ts/engine.ts';

const args = process.argv.slice(2),
  option: Record<string, string> = {};
for (let i = 0; i < args.length; i += 2) option[args[i].replace(/^--/, '')] = args[i + 1];
const source = JSON.parse(
  fs.readFileSync(option.input || 'src/server/data/puzzles.json', 'utf8'),
) as AuthoringCatalog;

const survey = JSON.parse(
  fs.readFileSync(option.profile || 'tools/puzzles/profile.json', 'utf8'),
) as Survey;

const start = option.start || '2026-12-06',
  seed = Number(option.seed || 20261206),
  days = 365,
  budget = Number(option.budget || 10000);

const sizes = [5, 6, 7, 8, 9, 10, 6],
  random = (initial: number) => {
    let s = initial >>> 0;
    return () => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return (s >>> 0) / 4294967296;
    };
  };

let rand = random(seed);

const shuffle = <T>(a: T[]): T[] => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const dates = Array.from({ length: days }, (_, i) => {
  const d = new Date(Date.parse(start) + i * 86400000);
  return { date: d.toISOString().slice(0, 10), size: sizes[(d.getUTCDay() + 6) % 7] };
});

const identity = (m: Design) =>
  JSON.stringify([
    endpoints(m.hints)
      .map((p) => p.slice().sort((a, b) => a - b))
      .sort((a, b) => a[0] - b[0]),
    (m.bridges || []).map((b) => [b.cell, b.over] as [number, string]).sort((a, b) => a[0] - b[0]),
  ]);

function quality(m: Design, n: number) {
  let turns = 0,
    detour = 0;
  for (const p of m.hints) {
    const route = p.map((v) => physicalCell(v, n)),
      a = route[0],
      b = route.at(-1)!,
      distance = Math.abs((a % n) - (b % n)) + Math.abs(Math.floor(a / n) - Math.floor(b / n));
    detour += (p.length - 1) / Math.max(1, distance);
    for (let i = 1; i < route.length - 1; i++)
      if (route[i] - route[i - 1] !== route[i + 1] - route[i]) turns++;
  }
  return (turns / (n * n)) * 3 + detour / m.hints.length + Math.log1p(m.proof?.nodes || 0) / 8;
}

function merges(m: Design, n: number) {
  const out = [],
    paths = m.hints,
    bridges = m.bridges || [];
  for (let a = 0; a < paths.length; a++)
    for (let b = a + 1; b < paths.length; b++)
      for (const pa of [paths[a], paths[a].slice().reverse()])
        for (const pb of [paths[b], paths[b].slice().reverse()]) {
          const x = pa.at(-1)!,
            y = pb[0];
          if (
            x >= n * n ||
            y >= n * n ||
            Math.abs((x % n) - (y % n)) + Math.abs(Math.floor(x / n) - Math.floor(y / n)) !== 1
          )
            continue;
          const p = [...pa, ...pb];
          if (noSelfTouch(p, n, bridges))
            out.push({ hints: [...paths.filter((_, i) => i !== a && i !== b), p], bridges });
        }
  return out;
}

function splits(m: Design, n: number) {
  const out = [];
  for (const [c, p] of m.hints.entries())
    for (let i = 3; i <= p.length - 3; i++) {
      if (
        [p[i - 1], p[i]].some((v) => (m.bridges || []).some((b) => b.cell === physicalCell(v, n)))
      )
        continue;
      out.push({
        hints: [...m.hints.filter((_, k) => k !== c), p.slice(0, i), p.slice(i)],
        bridges: m.bridges,
      });
    }
  return out;
}

const catalog = structuredClone(source),
  plan: DailyPlan = {
    schema: 1,
    start,
    days,
    seed,
    searchBudget: budget,
    sourceProfileSha256: createHash('sha256').update(JSON.stringify(survey)).digest('hex'),
    policy:
      'Joint empirical counts, central 80% of connections and bridges; no coordinate/layout copying. Exact size quotas by largest remainder. Strict unique full cover, including rejection of gapped alternatives.',
    targets: {},
    entries: [],
  };
for (const n of [5, 6, 7, 8, 9, 10]) {
  rand = random(seed ^ n);
  const data = survey.sizes[n],
    count = dates.filter((d) => d.size === n).length;

  const eligible = data.counts
      .map(([connections, bridges, count]) => ({ connections, bridges, count }))
      .filter(
        (j) =>
          j.connections >= data.minConnections &&
          j.connections <= data.maxConnections &&
          j.bridges <= data.maxBridges,
      ),
    total = eligible.reduce((s, j) => s + j.count, 0);

  const targets = eligible.map((j) => ({
    ...j,
    quota: Math.floor((j.count / total) * count),
    remainder: ((j.count / total) * count) % 1,
  }));

  let extra = count - targets.reduce((s, j) => s + j.quota, 0);
  for (const j of targets
    .slice()
    .sort(
      (a, b) => b.remainder - a.remainder || a.connections - b.connections || a.bridges - b.bridges,
    )) {
    if (!extra--) break;
    j.quota++;
  }
  const wanted = new Map(
    targets.filter((j) => j.quota).map((j) => [`${j.connections}:${j.bridges}`, j.quota]),
  );
  plan.targets[n] = {
    sampleSize: data.sampleSize,
    eligibleSampleSize: total,
    days: count,
    joint: targets
      .filter((j) => j.quota)
      .map(({ connections, bridges, quota }) => ({ connections, bridges, count: quota })),
  };
  const banks = new Map<string, VerifiedDesign[]>(),
    seen = new Set(),
    accepted = new Map<string, VerifiedDesign>(),
    maxBridge = data.maxBridges,
    minColour = Math.min(...targets.filter((j) => j.quota).map((j) => j.connections)),
    maxColour = Math.max(...targets.filter((j) => j.quota).map((j) => j.connections));

  let audits = 0;

  const key = (m: Design) => `${m.hints.length}:${m.bridges?.length || 0}`;

  const missing = () => [...wanted].filter(([k, v]) => (banks.get(k)?.length || 0) < v);

  const potential = (m: Design) =>
    missing().some(([k]) => {
      const [c, b] = k.split(':').map(Number),
        dc = m.hints.length - c,
        db = b - (m.bridges?.length || 0),
        extra = m.hints.reduce((s, p) => s + Math.max(0, Math.floor(p.length / 3) - 1), 0);
      return db >= 0 && m.hints.length <= maxColour + maxBridge && dc + extra >= db;
    });

  function add(m: Design, proof: Proof | null | undefined = null) {
    const k = key(m),
      id = identity(m);
    if (seen.has(id)) return false;
    seen.add(id);
    if (m.hints.length < minColour || (m.bridges?.length || 0) > maxBridge || !potential(m))
      return false;
    const bank = banks.get(k) || [];
    if (bank.length >= Math.max(500, (wanted.get(k) || 0) * 12)) return false;
    if (!proof) {
      const a = auditPuzzle(m.hints, n, { bridges: m.bridges || [], limit: budget });
      audits++;
      if (!a.unique) return false;
      proof = { full: 1, gapped: 0, nodes: a.nodes };
    }
    const state = { hints: m.hints, bridges: m.bridges || [], nodes: endpoints(m.hints), proof };
    accepted.set(id, state);
    bank.push(state);
    banks.set(k, bank);
    return state;
  }

  let frontier: VerifiedDesign[] = [];
  for (const m of shuffle(
    source.boards[n].slice().filter((m) => m.hints.length <= Math.max(maxColour + 3, n + 2)),
  )) {
    const state = add(m, m.proof);
    if (state) frontier.push(state);
  }
  console.log(
    `${n}x${n}: need ${count}, target ${JSON.stringify([...wanted])}, roots ${frontier.length}`,
  );
  for (let depth = 0; missing().length && frontier.length && depth < 6; depth++) {
    const next: VerifiedDesign[] = [];
    for (const m of shuffle(frontier)) {
      if (!potential(m)) continue;
      const needsSplits = missing().some(([k]) => {
        const [c, b] = k.split(':').map(Number);
        return b > m.bridges.length && m.hints.length - c < b - m.bridges.length;
      });

      const candidates = [
        ...variants(m.hints, n, m.bridges),
        ...merges(m, n),
        ...(needsSplits ? splits(m, n) : []),
      ];
      shuffle(candidates);
      for (const candidate of candidates) {
        const state = add(candidate);
        if (state) next.push(state);
        if (!missing().length) break;
      }
      if (!missing().length) break;
    }
    frontier = next;
    console.log(
      `${n}x${n}: round ${depth + 1}, ${audits} audits, ${next.length} new, missing ${JSON.stringify(missing().map(([k, v]) => [k, v - (banks.get(k)?.length || 0)]))}`,
    );
  }
  // Strict uniqueness/no-self-touch can make a reference bucket unavailable.
  // Keep its bridge count where possible and use the nearest observed joint
  // bucket with a proved original design. Record every projection explicitly.
  const chosen: VerifiedDesign[] = [],
    used = new Set(),
    projections = [];

  const take = (k: string) => {
    const bank = (banks.get(k) || [])
      .filter((m) => !used.has(identity(m)))
      .sort((a, b) => quality(b, n) - quality(a, n));

    const m = bank[0];
    if (m) {
      chosen.push(m);
      used.add(identity(m));
    }
    return m;
  };

  const deficits = [];
  for (const [k, quota] of wanted) for (let i = 0; i < quota; i++) if (!take(k)) deficits.push(k);
  for (const from of deficits) {
    const [c, b] = from.split(':').map(Number),
      alternatives = eligible
        .map((j) => ({
          key: `${j.connections}:${j.bridges}`,
          distance: Math.abs(c - j.connections) + Math.abs(b - j.bridges) * 2,
        }))
        .sort((a, b) => a.distance - b.distance || a.key.localeCompare(b.key));

    let to = null;
    for (const a of alternatives)
      if (take(a.key)) {
        to = a.key;
        break;
      }
    if (!to) throw Error(`${n}x${n}: no proved empirical bucket available; output not changed`);
    projections.push({ from, to });
  }
  const actual = new Map<string, number>();
  for (const m of chosen) actual.set(key(m), (actual.get(key(m)) || 0) + 1);
  plan.targets[n].requestedJoint = plan.targets[n].joint;
  plan.targets[n].joint = [...actual].sort().map(([k, count]) => {
    const [connections, bridges] = k.split(':').map(Number);
    return { connections, bridges, count };
  });
  plan.targets[n].projections = projections;
  console.log(
    `${n}x${n}: ${projections.length}/${count} nearest-bucket projections: ${JSON.stringify(projections)}`,
  );
  const existing = new Map(catalog.boards[n].map((m, i) => [identity(m), i + 1]));
  shuffle(chosen);
  for (const [i, d] of dates.filter((d) => d.size === n).entries()) {
    const m = chosen[i],
      id = identity(m);

    let level = existing.get(id);
    if (!level) {
      level = catalog.boards[n].length + 1;
      catalog.boards[n].push({ ...m, id: `profile-${n}-${level}` });
      existing.set(id, level);
    }
    plan.entries.push({
      date: d.date,
      size: n,
      level,
      connections: m.hints.length,
      bridges: m.bridges.length,
      transform: Math.floor(rand() * 8),
      difficultyProxy: Number(quality(m, n).toFixed(4)),
    });
  }
  console.log(
    `${n}x${n}: authored ${chosen.length}, selected means ${chosen.reduce((s, m) => s + m.hints.length, 0) / count} connections / ${chosen.reduce((s, m) => s + m.bridges.length, 0) / count} bridges`,
  );
}
plan.entries.sort((a, b) => a.date.localeCompare(b.date));
catalog.revision =
  'pipes-v7-' +
  createHash('sha256')
    .update(JSON.stringify({ boards: catalog.boards, entries: plan.entries }))
    .digest('hex')
    .slice(0, 12);
catalog.dailyPlan = plan;
const output = option.output || 'src/server/data/puzzles.json';
fs.writeFileSync(output + '.tmp', JSON.stringify(catalog));
fs.renameSync(output + '.tmp', output);

console.log(
  'Saved',
  plan.entries.length,
  'original verified daily boards; no source-game layouts exported.',
);
