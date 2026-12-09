import { expectRejection } from './assertions.ts';
import type { PuzzleMetadata, Attempt, Result } from '../../src/shared/types.ts';
import type { Catalog, Distribution } from '../../src/shared/types.ts';
import { test, expect, describe, beforeAll, afterAll } from 'bun:test';
import { createApp } from '../../src/server/app.ts';
import { connectDatabase, migrate, repository } from '../../src/server/database.ts';
import {
  dailyPuzzle,
  practicePuzzle as importedPracticePuzzle,
} from '../../src/client/ts/engine.ts';
import { DistributionCache } from '../../src/server/cache.ts';
import { puzzleDefinition, validateScore, newPlayerCookie } from '../../src/server/domain.ts';

const execute = async (query: PromiseLike<unknown>) => await query;
describe.skipIf(process.env.RUN_DB_TESTS !== '1')('real PostgreSQL REST integration', () => {
  let sql: ReturnType<typeof connectDatabase>,
    repo: ReturnType<typeof repository>,
    server: ReturnType<typeof Bun.serve>,
    base: string,
    catalog: Catalog;

  const players = new Set<string>(),
    puzzles = new Set<string>();
  beforeAll(async () => {
    if (!process.env.PGDATABASE?.endsWith('_test'))
      throw Error('Integration tests require a *_test database');
    sql = connectDatabase();
    await Promise.all([migrate(sql), migrate(sql)]);
    repo = repository(sql);
    catalog = (await Bun.file(
      new URL('../../src/server/data/puzzles.json', import.meta.url),
    ).json()) as Catalog;
    server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      maxRequestBodySize: 65536,
      fetch: createApp({ repo, catalog, secret: 'test-secret-'.repeat(6) }),
    });
    base = server.url.origin;
  });
  afterAll(async () => {
    if (sql) {
      for (const player of players) await sql`DELETE FROM attempts WHERE player_id=${player}::uuid`;
      for (const id of puzzles)
        await sql`DELETE FROM puzzles WHERE id=${id} AND NOT EXISTS (SELECT 1 FROM attempts WHERE puzzle_id=${id})`;
      await sql.close();
    }
    if (server) await server.stop(true);
  });
  test('cookie security follows the public origin even over an internal HTTP connection', async () => {
    for (const publicOrigin of ['', 'http://localhost:3000', 'https://pipes.example.com']) {
      const app = createApp({ repo, catalog, secret: 'test-secret-'.repeat(6), publicOrigin }),
        metadata = puzzleDefinition(catalog, new Date().toISOString().slice(0, 10));
      puzzles.add(metadata.id);
      const response = await app(
        new Request('http://internal:3000/api/attempts', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: publicOrigin || 'http://internal:3000',
          },
          body: JSON.stringify({ puzzleId: metadata.id, timeZone: 'UTC' }),
        }),
      );
      expect(response.status).toBe(201);
      const cookie = response.headers.get('set-cookie')!;
      players.add(cookie.slice(13).split('.')[0]);
      expect(cookie.includes('; Secure')).toBe(publicOrigin.startsWith('https://'));
      expect(cookie).toContain('HttpOnly; SameSite=Lax');
      expect(cookie).toContain('Max-Age=31536000');
      const first = (await response.json()) as Attempt,
        credentials = cookie.split(';')[0];
      for (const route of ['/api/puzzles/today?timeZone=UTC', '/api/attempts']) {
        const resumed = await app(
          new Request('http://internal:3000' + route, {
            method: route === '/api/attempts' ? 'POST' : 'GET',
            headers: {
              Cookie: credentials,
              'Content-Type': 'application/json',
              Origin: publicOrigin || 'http://internal:3000',
            },
            ...(route === '/api/attempts'
              ? { body: JSON.stringify({ puzzleId: metadata.id, timeZone: 'UTC' }) }
              : {}),
          }),
        );
        expect(resumed.status).toBe(200);
        expect(resumed.headers.get('set-cookie')).toBe(cookie);
        if (route === '/api/attempts')
          expect(((await resumed.json()) as Attempt).id).toBe(first.id);
      }
      const invalid = await app(
        new Request('http://internal:3000/api/puzzles/today?timeZone=UTC', {
          headers: { Cookie: credentials + 'tampered' },
        }),
      );
      expect(invalid.headers.get('set-cookie')).toBeNull();
    }
  });
  test('developer endpoints are opt-in and return one requested level', async () => {
    const app = createApp({ repo, catalog, secret: 'test-secret-'.repeat(6), devTools: true });

    const call = (path: string) => app(new Request('http://localhost' + path));

    const response = await call('/api/dev/puzzle?size=5&level=2');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(importedPracticePuzzle(catalog, 5, 2));
    const summaries = (await (await call('/api/dev/levels?size=5')).json()) as {
      colours: number;
      bridges: number;
    }[];
    expect(summaries).toHaveLength(catalog.boards[5].length);
    expect(Object.keys(summaries[0]).sort()).toEqual(['bridges', 'colours']);
    expect((await call('/api/dev/puzzle?size=4&level=1')).status).toBe(400);
    expect((await call('/api/dev/puzzle?size=5&level=0')).status).toBe(400);
    expect((await call('/api/dev/puzzle?size=5&level=999999')).status).toBe(400);
  });
  test('full HTTP lifecycle, atomic first-result semantics, privacy, cohorts and durable cache rebuilding', async () => {
    const request = (path: string, body?: unknown, cookie?: string, method?: string) =>
      fetch(base + path, {
        method: method || (body ? 'POST' : 'GET'),
        headers: {
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(cookie ? { cookie } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    expect((await request('/api/readyz')).status).toBe(200);
    const home = await request('/');
    expect(home.status).toBe(200);
    const html = await home.text();
    expect(home.headers.get('cache-control')).toBe('no-cache');
    const images = [...html.matchAll(/href="([^"]+\.(?:svg|png))"/g)].map((match) => match[1]);
    expect(images).toHaveLength(3);
    for (const image of images) {
      const response = await request(new URL(image, base).pathname);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    }
    expect((await request('/social-preview.png')).headers.get('cache-control')).toBe(
      'public, max-age=3600',
    );
    expect((await request('/ts/engine.ts')).status).toBe(404);
    expect((await request('/social-preview.png')).headers.get('content-type')).toContain(
      'image/png',
    );
    expect((await request('/%2e%2e/src/server/server.ts')).status).toBe(404);
    {
      const scripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]),
        styles = [...html.matchAll(/<link[^>]+href="([^"]+\.css)"/g)].map((m) => m[1]);
      expect(scripts).toHaveLength(1);
      expect(styles).toHaveLength(1);
      const bundle = await request('/' + scripts[0].replace(/^\.\//, ''));
      expect(bundle.status).toBe(200);
      expect(bundle.headers.get('cache-control')).toContain('immutable');
      expect((await request('/ts/app.ts')).status).toBe(404);
      expect((await request('/css/style.css')).status).toBe(404);
      expect((await request('/social-preview.svg')).status).toBe(404);
      for (const [accepted, encoding] of [
        ['br', 'br'],
        ['gzip', 'gzip'],
        ['br;q=0,gzip;q=0', null],
        ['br;q=0,gzip;q=1', 'gzip'],
        ['br;q=0.5,gzip;q=1', 'gzip'],
      ] as const) {
        const response = await fetch(base + '/' + styles[0].replace(/^\.\//, ''), {
          headers: { 'Accept-Encoding': accepted },
        });
        expect(response.headers.get('content-encoding')).toBe(encoding);
        expect(response.headers.get('vary')).toBe('Accept-Encoding');
        expect(await response.text()).toContain('board');
      }
      const head = await fetch(base + '/' + styles[0].replace(/^\.\//, ''), {
        method: 'HEAD',
        headers: { 'Accept-Encoding': 'gzip' },
      });
      expect(head.status).toBe(200);
      expect(head.headers.get('content-encoding')).toBe('gzip');
      expect(Number(head.headers.get('content-length'))).toBeGreaterThan(0);
      expect(await head.text()).toBe('');
      expect((await request('/data/puzzles.json.br')).status).toBe(404);
    }
    expect((await request('/data/puzzles.json')).status).toBe(404);
    expect((await request('/api/dev/levels?size=5')).status).toBe(404);
    const puzzle = (await (
      await request('/api/puzzles/today?timeZone=UTC')
    ).json()) as PuzzleMetadata & {
      solution?: unknown;
      puzzle: import('../../src/shared/types.ts').Puzzle;
    };
    puzzles.add(puzzle.id);
    expect(puzzle.nodes).toHaveLength(puzzle.colours);
    expect(puzzle.solution).toBeUndefined();
    expect(puzzle.puzzle.solution).toHaveLength(puzzle.colours);
    expect(puzzle.puzzle.key).toBe(puzzle.date);
    expect(puzzle.puzzle).not.toHaveProperty('boards');
    const begin = async () => {
      const response = await request('/api/attempts', { puzzleId: puzzle.id, timeZone: 'UTC' });
      expect(response.status).toBe(201);
      const cookie = response.headers.get('set-cookie')!.split(';')[0];
      players.add(cookie.slice(13).split('.')[0]);
      return { cookie, attempt: (await response.json()) as Attempt };
    };

    const a = await begin(),
      b = await begin();

    const resumed = await request(
      '/api/attempts',
      { puzzleId: puzzle.id, timeZone: 'UTC' },
      a.cookie,
    );
    expect(resumed.status).toBe(200);
    expect(((await resumed.json()) as Attempt).startedAt).toBe(a.attempt.startedAt);
    const starts = await Promise.all(
      Array.from({ length: 12 }, () =>
        request('/api/attempts', { puzzleId: puzzle.id, timeZone: 'UTC' }, a.cookie),
      ),
    );
    for (const response of starts) {
      expect(response.status).toBe(200);
      expect(((await response.json()) as Attempt).id).toBe(a.attempt.id);
    }
    const empty = (await (
      await request(`/api/puzzles/${puzzle.id}/distribution`)
    ).json()) as Distribution;
    expect(empty.sampleSize).toBe(0);
    const designed = dailyPuzzle(catalog, new Date()),
      payload = { moves: puzzle.colours, seconds: 0, hints: 0, paths: designed.solution };
    for (const patch of [
      { moves: puzzle.colours - 1 },
      { moves: -1 },
      { moves: 0, colours: 0 },
      { moves: 2.5 },
      { moves: String(puzzle.colours) },
      { moves: 10001 },
      { seconds: -1 },
      { seconds: 0.5 },
      { seconds: '0' },
      { seconds: null },
      { seconds: 86401 },
      { seconds: 5000 },
      { hints: -1 },
      { hints: 0.5 },
      { hints: 1001 },
      { paths: null },
    ]) {
      const response = await request(
        `/api/attempts/${a.attempt.id}/finish`,
        { ...payload, ...patch },
        a.cookie,
      );
      expect(response.status).toBe(422);
    }
    expect(
      (await repo.attempt(a.attempt.id, a.cookie.slice(13).split('.')[0]))!.completed_at,
    ).toBeNull();
    expect(
      (await request(`/api/attempts/${a.attempt.id}/finish`, payload, a.cookie + 'tampered'))
        .status,
    ).toBe(401);
    expect(
      (
        await request(
          `/api/attempts/${a.attempt.id}/finish`,
          payload,
          `pipes_player=${crypto.randomUUID()}.fake-signature`,
        )
      ).status,
    ).toBe(401);
    const invalidJSON = await fetch(base + `/api/attempts/${a.attempt.id}/finish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: a.cookie },
      body: '{"moves":NaN}',
    });
    expect(invalidJSON.status).toBe(400);
    // Storage independently enforces the floor, bounds, ownership and first result.
    const hash = 'a'.repeat(64),
      bPlayer = b.cookie.slice(13).split('.')[0];
    for (const score of [
      { moves: puzzle.colours - 1, seconds: 0, hints: 0 },
      { moves: puzzle.colours, seconds: -1, hints: 0 },
      { moves: puzzle.colours, seconds: 86400, hints: 0 },
      { moves: puzzle.colours, seconds: 0, hints: -1 },
    ]) {
      await expectRejection(
        execute(
          sql`UPDATE attempts SET completed_at=now(),moves=${score.moves},seconds=${score.seconds},hints=${score.hints},submission_hash=${hash} WHERE id=${b.attempt.id}::uuid`,
        ),

        score.moves < puzzle.colours
          ? 'moves cannot be below the number of pipes'
          : 'violates check constraint',
      );
    }
    await expectRejection(
      execute(
        sql`UPDATE attempts SET started_at=started_at-interval '1 hour' WHERE id=${b.attempt.id}::uuid`,
      ),
      'attempt identity and start time are immutable',
    );
    await expectRejection(
      execute(
        sql`INSERT INTO attempts(id,player_id,puzzle_id) VALUES (${crypto.randomUUID()}::uuid,${bPlayer}::uuid,${puzzle.id})`,
      ),
      'duplicate key value violates unique constraint',
    );
    expect((await request(`/api/attempts/${a.attempt.id}/finish`, payload, b.cookie)).status).toBe(
      404,
    );
    expect(
      (await request(`/api/attempts/${a.attempt.id}/finish`, { ...payload, paths: [] }, a.cookie))
        .status,
    ).toBe(422);
    expect((await request(`/api/attempts/${a.attempt.id}/finish`, payload)).status).toBe(401);
    const parallel = await Promise.all(
      Array.from({ length: 12 }, () =>
        request(`/api/attempts/${a.attempt.id}/finish`, payload, a.cookie),
      ),
    );
    expect(parallel.filter((r) => r.status === 201)).toHaveLength(1);
    expect(parallel.filter((r) => r.status === 200)).toHaveLength(11);
    const conflicting = await request(
      `/api/attempts/${a.attempt.id}/finish`,
      { ...payload, moves: puzzle.colours + 1 },
      a.cookie,
    );
    expect(conflicting.status).toBe(409);
    const accepted = (await conflicting.json()) as { error: string; result: Result };
    expect(accepted.error).toBe('first_result_already_recorded');
    expect(accepted.result.moves).toBe(payload.moves);
    const resumedCompleted = await request(
      '/api/attempts',
      { puzzleId: puzzle.id, timeZone: 'UTC' },
      a.cookie,
    );
    expect(((await resumedCompleted.json()) as Attempt).result?.moves).toBe(payload.moves);
    await expectRejection(
      execute(sql`UPDATE attempts SET moves=moves+1 WHERE id=${a.attempt.id}::uuid`),
      'first completed result is immutable',
    );
    await expectRejection(
      execute(
        sql`UPDATE attempts SET completed_at=NULL,moves=NULL,seconds=NULL,hints=NULL,submission_hash=NULL WHERE id=${a.attempt.id}::uuid`,
      ),
      'first completed result is immutable',
    );
    const racing = await Promise.all([
      request(
        `/api/attempts/${b.attempt.id}/finish`,
        { ...payload, moves: puzzle.colours + 1, hints: 1 },
        b.cookie,
      ),
      request(
        `/api/attempts/${b.attempt.id}/finish`,
        { ...payload, moves: puzzle.colours + 2, hints: 1 },
        b.cookie,
      ),
    ]);
    expect(racing.map((r) => r.status).sort()).toEqual([201, 409]);
    const own = (await (
      await request(`/api/puzzles/${puzzle.id}/me`, undefined, a.cookie)
    ).json()) as Result & { ranks: NonNullable<Result['ranks']> };
    expect(own.perfect).toBe(true);
    expect(own.ranks.moves.total).toBe(1);
    expect(own.ranks.moves.rank).toBe(1);
    for (const [cohort, n] of [
      ['all', 2],
      ['unassisted', 1],
      ['assisted', 1],
    ] as const) {
      const response = await request(`/api/puzzles/${puzzle.id}/distribution?cohort=${cohort}`);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(((await response.json()) as Distribution).sampleSize).toBe(n);
    }
    const cache = new DistributionCache<Distribution>(),
      restarted = createApp({ repo, catalog, secret: 'test-secret-'.repeat(6), cache });

    const fresh = await restarted(
      new Request(base + `/api/puzzles/${puzzle.id}/distribution?cohort=all`),
    );
    expect(((await fresh.json()) as Distribution).sampleSize).toBe(2);
    expect((await request(`/api/puzzles/${puzzle.id}/distribution?cohort=invalid`)).status).toBe(
      400,
    );
    expect((await request('/api/puzzles/today?timeZone=bad')).status).toBe(400);
    expect(
      (await request('/api/attempts', { puzzleId: 'old', timeZone: 'UTC' }, a.cookie)).status,
    ).toBe(409);
    const forbidden = await fetch(base + '/api/attempts', {
      method: 'POST',
      headers: { Origin: 'https://elsewhere.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ puzzleId: puzzle.id, timeZone: 'UTC' }),
    });
    expect(forbidden.status).toBe(403);
    const rows = await sql<
      { n: number }[]
    >`SELECT count(*)::integer AS n FROM attempts WHERE puzzle_id=${puzzle.id} AND completed_at IS NOT NULL AND player_id IN (${a.cookie.slice(13).split('.')[0]}::uuid,${b.cookie.slice(13).split('.')[0]}::uuid)`;
    expect(rows[0].n).toBe(2);
    const later = createApp({
      repo,
      catalog,
      secret: 'test-secret-'.repeat(6),
      now: () => new Date(Date.now() + 4 * 86400000),
    });

    const retry = await later(
      new Request(base + `/api/attempts/${a.attempt.id}/finish`, {
        method: 'POST',
        headers: { cookie: a.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    );
    expect(retry.status).toBe(200);
    expect(((await retry.json()) as { accepted: boolean }).accepted).toBe(false);
    const historical = await later(
      new Request(base + `/api/puzzles/${puzzle.id}/me`, { headers: { cookie: a.cookie } }),
    );
    expect(historical.status).toBe(200);
  }, 30000);
  test('expired and future puzzles cannot record new scores through API or database writer', async () => {
    for (const [offset, status, code] of [
      [-3, 410, 'puzzle_expired'],
      [3, 409, 'puzzle_not_active'],
    ] as const) {
      const date = new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10),
        puzzle = puzzleDefinition(catalog, date),
        session = newPlayerCookie('test-secret-'.repeat(6)),
        cookie = session.cookie.split(';')[0];
      players.add(session.id);
      puzzles.add(puzzle.id);
      await repo.ensurePuzzle(puzzle);
      const { attempt } = await repo.start(session.id, puzzle.id);

      const designed = dailyPuzzle(catalog, new Date(date + 'T12:00:00')),
        payload = { moves: puzzle.colours, seconds: 0, hints: 0, paths: designed.solution };

      const response = await fetch(base + `/api/attempts/${attempt.id}/finish`, {
        method: 'POST',
        headers: { cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          date: new Date().toISOString().slice(0, 10),
          timeZone: 'UTC',
        }),
      });
      expect(response.status).toBe(status);
      expect(((await response.json()) as { error: string }).error).toBe(code);
      const blocked = await repo.finish(
        attempt.id,
        session.id,
        validateScore(payload, puzzle, attempt.started_at),
      );
      expect(blocked.accepted).toBe(false);
      expect(blocked.attempt.completed_at).toBeNull();
      expect((await repo.distribution(puzzle.id, 'all')).length).toBe(0);
    }
  });
});
