import type { Submission } from '../../src/shared/types.ts';
import type { Puzzle, PuzzleMetadata, Distribution } from '../../src/shared/types.ts';
import { test, expect } from 'bun:test';
import { LeaderboardClient } from '../../src/client/ts/leaderboard.ts';
import { resultCharts, histogram, withinThreeSD } from '../../src/client/ts/statistics.ts';

const puzzle: Puzzle = {
  number: 1,
  level: 1,
  mode: 'daily',
  key: '2026-12-06',
  revision: 'test',
  size: 5,
  solution: [
    [0, 1, 2],
    [3, 4],
  ],
  bridges: [],
};

const meta: PuzzleMetadata = {
  number: 1,
  colours: 2,
  id: 'puzzle-id',
  date: puzzle.key,
  revision: puzzle.revision,
  size: 5,
  nodes: [
    [0, 2],
    [3, 4],
  ],
  bridges: [],
};

const payload = { moves: 2, seconds: 9, hints: 0, paths: puzzle.solution };

const result = {
  completedAt: '2026-12-05T23:59:59Z',
  moves: 2,
  seconds: 9,
  hints: 0,
  ranks: {
    moves: { rank: 1, total: 1, tied: 1, betterThanPercent: null },
    seconds: { rank: 1, total: 1, tied: 1, betterThanPercent: null },
  },
};

const distribution: Distribution = {
  puzzleId: meta.id,
  generatedAt: '2026-12-06T00:00:00Z',
  cohort: 'unassisted',
  sampleSize: 1,
  moves: [{ value: 2, count: 1 }],
  seconds: [{ value: 9, count: 1 }],
};

function fixture() {
  const entries = new Map<string, string>(),
    calls: { path: string; body: unknown }[] = [];

  let failFinish = false,
    failStart = false,
    finished = false,
    finishStatus = 0;

  const storage: Storage = {
    clear: () => entries.clear(),
    removeItem: (k) => {
      entries.delete(k);
    },
    getItem: (k) => entries.get(k) || null,
    setItem: (k, v) => entries.set(k, v),
    key: (i) => [...entries.keys()][i] ?? null,
    get length() {
      return entries.size;
    },
  };

  const fetch = (path: string, options?: RequestInit): Promise<Response> => {
    calls.push({
      path,
      body: typeof options?.body === 'string' ? (JSON.parse(options.body) as unknown) : undefined,
    });
    if (path.includes('/finish')) {
      if (failFinish) return Promise.reject(Error('Offline'));
      if (finishStatus)
        return Promise.resolve(
          Response.json({ error: 'puzzle_expired' }, { status: finishStatus }),
        );
      finished = true;
      return Promise.resolve(Response.json({ result }));
    }
    if (path === '/api/attempts') {
      if (failStart) return Promise.reject(Error('Offline'));
      return Promise.resolve(
        Response.json({ id: 'attempt-id', startedAt: '2026-12-06T00:00:00Z' }),
      );
    }
    if (path.includes('/today')) return Promise.resolve(Response.json(meta));
    if (path.endsWith('/me'))
      return Promise.resolve(
        finished ? Response.json(result) : Response.json({ error: 'not_found' }, { status: 404 }),
      );
    return Promise.resolve(
      Response.json({
        ...distribution,
        cohort: path.endsWith('cohort=assisted') ? 'assisted' : 'unassisted',
      }),
    );
  };

  const client = () => new LeaderboardClient({ fetch, storage, timeZone: () => 'UTC' });
  return {
    client,
    storage,
    calls,
    setFailFinish: (v: boolean) => (failFinish = v),
    setFailStart: (v: boolean) => (failStart = v),
    setFinishStatus: (v: number) => (finishStatus = v),
  };
}

test('first edit starts once, immutable first solve supplies live ranks and histogram', async () => {
  const f = fixture(),
    session = f.client().session(puzzle);
  expect(f.calls).toHaveLength(0);
  await Promise.all([session.start(), session.start()]);
  expect(f.calls.filter((c) => c.path === '/api/attempts')).toHaveLength(1);
  await session.submit(payload);
  await session.submit({ ...payload, moves: 4 });
  expect(f.calls.filter((c) => c.path.includes('/finish'))).toHaveLength(1);
  const view = await session.comparison({ colours: 2, ...payload });
  expect(view.ranked).toBe(true);
  expect(view.own!.colours).toBe(2);
  expect(view.data!.sampleSize).toBe(1);
  const html = resultCharts(view);
  expect(html).not.toContain('#1/1');
  expect(html).not.toContain('statistics-context');
  expect(html).not.toContain('At page load');
  expect(html).not.toContain('Example');
  expect(html).not.toContain('NaN');
  const populated = {
    ...view,
    own: {
      ...view.own,
      ranks: {
        moves: { rank: 1, total: 2, tied: 1, betterThanPercent: 100 },
        seconds: { rank: 2, total: 2, tied: 1, betterThanPercent: 0 },
      },
    },
  };
  expect(resultCharts(populated)).toContain('#1/2');
  expect(resultCharts(populated)).toContain('#2/2');
});
test('failed submission survives reload and retries the original payload exactly once', async () => {
  const f = fixture(),
    s = f.client().session(puzzle);
  await s.start();
  f.setFailFinish(true);
  await s.submit(payload);
  payload.paths[0].push(5);
  const persisted = JSON.parse(f.storage.getItem(s.key)!) as { pending: Submission };
  expect(persisted.pending.paths[0]).toEqual([0, 1, 2]);
  payload.paths[0].pop();
  await s.submit({ ...payload, moves: 8 });
  expect(s.record.pending!.moves).toBe(2);
  const restored = f.client();
  f.setFailFinish(false);
  await restored.flush();
  await restored.flush();
  const session = restored.session(puzzle, { started: true, won: true });
  expect(session.record.result!.moves).toBe(2);
  expect(session.record.pending).toBeNull();
  expect(f.calls.filter((c) => c.path === '/api/attempts')).toHaveLength(1);
  expect(f.calls.filter((c) => c.path.includes('/finish'))).toHaveLength(3);
});
test('old saves, offline starts and practice games cannot upload fabricated attempts', async () => {
  const f = fixture();
  for (const flags of [{ started: true }, { won: true }, { revealed: true }]) {
    const s = f.client().session(puzzle, flags);
    await s.start();
    await s.submit(payload);
  }
  const practice = f.client().session({ ...puzzle, mode: 'dev' });
  await practice.start();
  await practice.submit(payload);
  expect((await practice.comparison({ ...payload, colours: 2 })).state).toBe('practice');
  expect(f.calls).toHaveLength(0);
  f.setFailStart(true);
  const offline = f.client().session(puzzle);
  await offline.start();
  await offline.submit(payload);
  f.setFailStart(false);
  await offline.start();
  expect(f.calls.filter((c) => c.path === '/api/attempts')).toHaveLength(1);
  expect(f.calls.filter((c) => c.path.includes('/finish'))).toHaveLength(0);
});
test('an expired queued completion stops retrying while the saved game remains local', async () => {
  const f = fixture(),
    s = f.client().session(puzzle);
  await s.start();
  f.setFailFinish(true);
  await s.submit(payload);
  expect(s.record.pending).not.toBeNull();
  f.setFailFinish(false);
  f.setFinishStatus(410);
  await s.retry();
  expect(s.record.pending).toBeNull();
  expect(s.record.state).toBe('local');
  expect(s.record.result).toBeUndefined();
  const before = f.calls.length;
  await f.client().flush();
  expect(f.calls).toHaveLength(before);
});
test('rendered bars aggregate real counts and unavailable states never fabricate bars', () => {
  const html = histogram({
    metric: 'moves',
    colours: 2,
    value: 3,
    bins: [
      { value: 2, count: 3 },
      { value: 3, count: 1 },
    ],
  });
  expect(html).toContain('3 solves');
  expect(html).toContain('1 solves');
  expect(html).toContain('YOU · 3');
  expect(html).not.toContain('NaN');
  for (const state of ['loading', 'offline', 'practice'] as const)
    expect(resultCharts({ state })).not.toContain('histogram-bar');
  expect(
    resultCharts({
      state: 'ready',
      data: { ...distribution, sampleSize: 0, moves: [], seconds: [] },
    }),
  ).toContain('No solves yet');
});
test('empty loaded distributions show the actual local score without changing online counts', () => {
  const data = { ...distribution, sampleSize: 0, moves: [], seconds: [] };

  const own = { colours: 2, moves: 2, seconds: 34 };
  for (const pending of [false, true]) {
    const html = resultCharts({ state: 'ready', data, own, pending });
    expect(html).not.toContain('No solves yet');
    expect(html).toContain('YOU \u00b7 2');
    expect(html).toContain('YOU \u00b7 0:34');
    expect(html.match(/<title>1 solves/g)).toHaveLength(2);
    expect(html).not.toContain('statistics-context');
    expect(html.includes('leaderboard-retry')).toBe(pending);
  }
  expect(data.sampleSize).toBe(0);
  expect(data.moves).toEqual([]);
  expect(data.seconds).toEqual([]);
  for (const state of ['loading', 'offline', 'practice'] as const)
    expect(resultCharts({ state, data, own })).not.toContain('histogram-bar');
  expect(resultCharts({ state: 'ready', data, own: { ...own, seconds: -1 } })).toContain(
    'No solves yet',
  );
});

test('charts exclude weighted three-SD outliers independently without stretching for your result', () => {
  const bins = [
    { value: 0, count: 1 },
    { value: 98, count: 50 },
    { value: 102, count: 50 },
    { value: 10000, count: 1 },
  ];
  expect(withinThreeSD(bins)).toEqual(bins.slice(0, 3));
  const balanced = [
    { value: 0, count: 1 },
    { value: 98, count: 500 },
    { value: 102, count: 500 },
    { value: 200, count: 1 },
  ];
  expect(withinThreeSD(balanced)).toEqual(balanced.slice(1, 3));
  for (const metric of ['moves', 'time']) {
    const html = histogram({ metric, colours: 5, value: 10000, bins });
    expect(html).not.toContain('10000</text>');
    expect(html).toContain('→');
    expect(html).toContain('chart edge');
    expect(html).not.toContain('NaN');
  }
  expect(withinThreeSD([{ value: 7, count: 100 }])).toEqual([{ value: 7, count: 100 }]);
  expect(withinThreeSD([])).toEqual([]);
  expect(
    withinThreeSD([
      { value: 1, count: 1 },
      { value: 100, count: 1 },
    ]),
  ).toHaveLength(2);
  const view = resultCharts({
    state: 'ready',
    ranked: true,
    data: {
      puzzleId: meta.id,
      generatedAt: '2026-12-06T00:00:00Z',
      cohort: 'unassisted',
      sampleSize: 1002,
      moves: balanced,
      seconds: [{ value: 15, count: 1002 }],
    },
    own: {
      colours: 5,
      moves: 200,
      seconds: 15,
      ranks: {
        moves: { rank: 1002, total: 1002, tied: 1, betterThanPercent: 0 },
        seconds: { rank: 1, total: 1002, tied: 1002, betterThanPercent: 0 },
      },
    },
  });
  expect(view).toContain('#1002/1002');
  expect(view).toContain('1002 solves');
  expect(view).toContain('YOU · 200 →');
});

test('preloading coalesces both cohorts without starting an attempt and exposes immediate cached charts', async () => {
  const f = fixture(),
    session = f.client().session(puzzle);
  expect(session.cachedComparison({ ...payload, colours: 2 })).toBeNull();
  await Promise.all([session.preload(), session.preload()]);
  expect(f.calls.filter((call) => call.path.includes('/today'))).toHaveLength(1);
  expect(f.calls.filter((call) => call.path.includes('/distribution?'))).toHaveLength(2);
  expect(f.calls.some((call) => call.path === '/api/attempts')).toBe(false);
  expect(session.record.state).toBe('idle');
  const before = f.calls.length;

  const normal = session.cachedComparison({ ...payload, colours: 2, moves: 4 });

  const hinted = session.cachedComparison({ ...payload, colours: 2, hints: 1 });
  expect(normal?.state).toBe('ready');
  expect(normal?.data?.cohort).toBe('unassisted');
  expect(normal?.own?.moves).toBe(4);
  expect(normal?.ranked).toBe(false);
  expect(hinted?.data?.cohort).toBe('assisted');
  expect(f.calls).toHaveLength(before);
});

test('failed preloading does not disable score submission and practice levels make no preload requests', async () => {
  const client = new LeaderboardClient({
    storage: null,
    fetch: () => Promise.reject(Error('Offline')),
  });

  const session = client.session(puzzle);
  await session.preload();
  expect(session.record.eligible).toBe(true);
  expect(session.record.state).toBe('idle');
  expect(session.cachedComparison({ ...payload, colours: 2 })).toBeNull();
  const f = fixture(),
    practice = f.client().session({ ...puzzle, mode: 'dev' });
  await practice.preload();
  expect(f.calls).toHaveLength(0);
});

test('successful distributions are fetched once per page and results never request /me', async () => {
  const f = fixture(),
    session = f.client().session(puzzle);
  await session.preload();
  await session.start();
  await session.submit(payload);
  for (let i = 0; i < 3; i++) {
    await session.preload();
    const view = await session.comparison({ ...payload, colours: 2 });
    expect(view.state).toBe('ready');
    expect(view.own?.moves).toBe(2);
  }
  await session.retryPreload();
  expect(f.calls.filter((call) => call.path.includes('/distribution?'))).toHaveLength(2);
  expect(f.calls.some((call) => call.path.endsWith('/me'))).toBe(false);
});

test('an existing accepted result is recovered from start/finish responses without /me', async () => {
  for (const completed of [false, true]) {
    const calls: string[] = [];

    const client = new LeaderboardClient({
      storage: null,
      fetch: (path) => {
        calls.push(path);
        if (path.includes('/today')) return Promise.resolve(Response.json(meta));
        if (path === '/api/attempts')
          return Promise.resolve(
            Response.json({
              id: 'attempt-id',
              startedAt: '2026-12-06T00:00:00Z',
              completedAt: completed ? '2026-12-06T00:00:09Z' : null,
              ...(completed ? { result } : {}),
            }),
          );
        if (path.endsWith('/finish'))
          return Promise.resolve(
            Response.json({ error: 'first_result_already_recorded', result }, { status: 409 }),
          );
        throw Error('Unexpected API request: ' + path);
      },
    });

    const session = client.session(puzzle);
    await session.start();
    await session.submit({ ...payload, moves: 4 });
    expect(session.record.result?.moves).toBe(2);
    expect(session.record.state).toBe('submitted');
    expect(session.record.pending).toBeNull();
    expect(calls.some((path) => path.endsWith('/me'))).toBe(false);
  }
});

test('local ranks use the loaded histogram rather than saved ranks and include a new solve once', async () => {
  const f = fixture(),
    session = f.client().session(puzzle);
  await session.preload();
  session.record.result = {
    ...result,
    id: 'attempt-id',
    puzzleId: meta.id,
    startedAt: '2026-12-05T23:59:00Z',
    completedAt: '2026-12-05T23:59:09Z',
    perfect: true,
    cohort: 'unassisted',
    ranks: {
      moves: { rank: 99, total: 100, tied: 1, betterThanPercent: 1 },
      seconds: { rank: 99, total: 100, tied: 1, betterThanPercent: 1 },
    },
  };
  const existing = session.cachedComparison({ ...payload, colours: 2 });
  expect(existing?.own?.ranks?.moves).toEqual({
    rank: 1,
    total: 1,
    tied: 1,
    betterThanPercent: null,
  });
  session.record.result.completedAt = '2026-12-06T00:00:09Z';
  const newSolve = session.cachedComparison({ ...payload, colours: 2 });
  expect(newSolve?.own?.ranks?.moves).toEqual({ rank: 1, total: 2, tied: 2, betterThanPercent: 0 });
  expect(newSolve?.data?.sampleSize).toBe(2);
  expect(newSolve?.data?.moves).toEqual([{ value: 2, count: 2 }]);
  expect(newSolve?.data?.seconds).toEqual([{ value: 9, count: 2 }]);
  expect(session.cachedComparison({ ...payload, colours: 2 })?.data).toEqual(newSolve?.data);
  expect(existing?.data?.sampleSize).toBe(1);
  expect(existing?.data?.moves).toEqual([{ value: 2, count: 1 }]);
  session.record.result.moves = 3;
  session.record.result.seconds = 12;
  const different = session.cachedComparison({ ...payload, colours: 2 });
  expect(different?.data?.moves).toEqual([
    { value: 2, count: 1 },
    { value: 3, count: 1 },
  ]);
  expect(different?.data?.seconds).toEqual([
    { value: 9, count: 1 },
    { value: 12, count: 1 },
  ]);
  session.record.result = null;
  session.record.pending = { ...payload, moves: 4, seconds: 16 };
  const pending = session.cachedComparison({ ...payload, colours: 2, moves: 4, seconds: 16 });
  expect(pending?.pending).toBe(true);
  expect(pending?.ranked).toBe(false);
  expect(pending?.data?.sampleSize).toBe(2);
  expect(pending?.data?.moves).toEqual([
    { value: 2, count: 1 },
    { value: 4, count: 1 },
  ]);
  expect(f.calls.filter((call) => call.path.includes('/distribution?'))).toHaveLength(2);
});
