import type { Repository, AttemptRow, StoredAttempt } from './database.ts';
import type { Catalog, Distribution, Cohort, Attempt, Result } from '../shared/types.ts';

interface AppOptions {
  repo: Repository;
  catalog: Catalog;
  secret: string;
  publicOrigin?: string;
  staticRoot?: string;
  cache?: DistributionCache<Distribution>;
  now?: () => Date;
  devTools?: boolean;
}
import { dailyPuzzle, practicePuzzle } from '../client/ts/engine.ts';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DistributionCache } from './cache.ts';
import {
  HttpError,
  localDate,
  puzzleDefinition,
  validateScore,
  playerIdentity,
  playerCookie,
  newPlayerCookie,
  distribution,
  rank,
  assertPuzzleActive,
} from './domain.ts';

const root = path.resolve(fileURLToPath(new URL('../../build/', import.meta.url)));

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const puzzleId = /^[0-9a-f]{64}$/;

const json = (body: unknown, status = 200, headers = {}) =>
  Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  });

function publicAttempt(a: AttemptRow): Attempt {
  return {
    id: a.id,
    puzzleId: a.puzzle_id,
    startedAt: new Date(a.started_at).toISOString(),
    completedAt: a.completed_at ? new Date(a.completed_at).toISOString() : null,
    moves: a.moves,
    seconds: a.seconds,
    hints: a.hints,
  };
}

export function createApp({
  repo,
  catalog,
  secret,
  publicOrigin = '',
  staticRoot = process.env.STATIC_ROOT || root,
  cache = new DistributionCache<Distribution>(),
  now = () => new Date(),
  devTools = false,
}: AppOptions) {
  const publicRoot = path.resolve(staticRoot);
  if (typeof secret !== 'string' || secret.length < 32)
    throw Error('SESSION_SECRET must contain at least 32 characters');
  const configuredOrigin = publicOrigin ? new URL(publicOrigin).origin : '';

  async function histogram(id: string, cohort: Cohort) {
    return cache.get(`${id}|${cohort}`, async () => ({
      puzzleId: id,
      cohort,
      ...distribution(await repo.distribution(id, cohort), now()),
    }));
  }

  async function personal(a: StoredAttempt, cohort?: Cohort): Promise<Result> {
    if (a.moves === null || a.seconds === null || a.hints === null || a.completed_at === null)
      throw Error('Incomplete stored result');
    cohort ??= a.hints === 0 ? 'unassisted' : 'assisted';
    const data = await histogram(a.puzzle_id, cohort),
      included = cohort === 'all' || (cohort === 'unassisted') === (a.hints === 0);
    return {
      ...publicAttempt(a),
      moves: a.moves,
      seconds: a.seconds,
      hints: a.hints,
      completedAt: a.completed_at.toISOString(),
      perfect: a.moves === a.definition.colours && a.hints === 0,
      cohort,
      ranks: included
        ? { moves: rank(data.moves, a.moves), seconds: rank(data.seconds, a.seconds) }
        : null,
    };
  }

  const cohort = (url: URL): Cohort => {
    const value = url.searchParams.get('cohort') || 'unassisted';
    if (!['all', 'assisted', 'unassisted'].includes(value))
      throw new HttpError(400, 'invalid_cohort');
    return value as Cohort;
  };

  const identity = (req: Request) => {
    const player = playerIdentity(req, secret);
    if (!player) throw new HttpError(401, 'player_session_required');
    return player;
  };

  async function body(req: Request): Promise<Record<string, unknown>> {
    if (!req.headers.get('content-type')?.toLowerCase().startsWith('application/json'))
      throw new HttpError(415, 'json_required');
    try {
      const value: unknown = await req.json();
      if (!value || Array.isArray(value) || typeof value !== 'object') throw Error();
      return value as Record<string, unknown>;
    } catch {
      throw new HttpError(400, 'invalid_json');
    }
  }

  async function handle(req: Request) {
    try {
      const url = new URL(req.url),
        route = url.pathname,
        method = req.method;
      if (method === 'POST') {
        const origin = req.headers.get('origin');
        if (origin && origin !== (configuredOrigin || url.origin))
          throw new HttpError(403, 'origin_not_allowed');
      }
      if (route === '/api/healthz' && method === 'GET') return json({ ok: true });
      if (route === '/api/readyz' && method === 'GET') {
        try {
          await repo.ready();
          return json({ ok: true });
        } catch {
          return json({ error: 'database_unavailable' }, 503);
        }
      }
      if (route === '/api/puzzles/today' && method === 'GET') {
        const at = now(),
          date = localDate(url.searchParams.get('timeZone') || 'UTC', at),
          puzzle = puzzleDefinition(catalog, date);
        assertPuzzleActive(date, at);
        await repo.ensurePuzzle(puzzle);
        return json({ ...puzzle, puzzle: dailyPuzzle(catalog, new Date(date + 'T12:00:00')) });
      }
      if (devTools && method === 'GET' && route.startsWith('/api/dev/')) {
        const size = Number(url.searchParams.get('size')),
          boards = catalog.boards[size];
        if (!Number.isInteger(size) || size < 5 || size > 10 || !boards)
          throw new HttpError(400, 'invalid_size');
        if (route === '/api/dev/levels')
          return json(
            boards.map((entry) => ({
              colours: (Array.isArray(entry) ? entry : entry.hints).length,
              bridges: Array.isArray(entry) ? 0 : entry.bridges?.length || 0,
            })),
          );
        if (route === '/api/dev/puzzle') {
          const level = Number(url.searchParams.get('level'));
          if (!Number.isInteger(level) || level < 1 || level > boards.length)
            throw new HttpError(400, 'invalid_level');
          return json(practicePuzzle(catalog, size, level));
        }
      }
      if (route === '/api/attempts' && method === 'POST') {
        const input = await body(req),
          at = now(),
          date = localDate(input.timeZone, at),
          puzzle = puzzleDefinition(catalog, date);
        assertPuzzleActive(date, at);
        if (input.puzzleId !== puzzle.id) throw new HttpError(409, 'puzzle_is_not_current');
        let player = playerIdentity(req, secret),
          cookie;
        if (!player) {
          const session = newPlayerCookie(secret, configuredOrigin.startsWith('https://'));
          player = session.id;
          cookie = session.cookie;
        }
        await repo.ensurePuzzle(puzzle);
        const result = await repo.start(player, puzzle.id);
        return json(
          {
            ...publicAttempt(result.attempt),
            ...(result.attempt.completed_at
              ? { result: await personal({ ...result.attempt, definition: puzzle }) }
              : {}),
          },
          result.created ? 201 : 200,
          cookie ? { 'Set-Cookie': cookie } : {},
        );
      }
      const finish = route.match(/^\/api\/attempts\/([^/]+)\/finish$/);
      if (finish && method === 'POST') {
        if (!uuid.test(finish[1])) throw new HttpError(400, 'invalid_attempt_id');
        const player = identity(req),
          input = await body(req),
          attempt = await repo.attempt(finish[1], player);
        if (!attempt) throw new HttpError(404, 'attempt_not_found');
        const at = now();
        if (!attempt.completed_at) assertPuzzleActive(attempt.definition.date, at);
        const score = validateScore(input, attempt.definition, attempt.started_at, at),
          result = await repo.finish(attempt.id, player, score);
        if (!result.attempt?.completed_at) throw new HttpError(410, 'puzzle_expired');
        if (result.attempt.submission_hash !== score.hash)
          return json(
            {
              error: 'first_result_already_recorded',
              result: await personal({ ...result.attempt, definition: attempt.definition }),
            },
            409,
          );
        cache.invalidate(attempt.puzzle_id);
        return json(
          {
            accepted: result.accepted,
            result: await personal({ ...result.attempt, definition: attempt.definition }),
          },
          result.accepted ? 201 : 200,
        );
      }
      const comparison = route.match(/^\/api\/puzzles\/([^/]+)\/(distribution|me)$/);
      if (comparison && method === 'GET') {
        const [id, view] = comparison.slice(1);
        if (!puzzleId.test(id)) throw new HttpError(400, 'invalid_puzzle_id');
        if (view === 'me') {
          const player = identity(req),
            score = await repo.score(id, player);
          if (!score) throw new HttpError(404, 'score_not_found');
          return json(
            await personal(score, url.searchParams.has('cohort') ? cohort(url) : undefined),
          );
        }
        if (!(await repo.puzzle(id))) throw new HttpError(404, 'puzzle_not_found');
        return json(await histogram(id, cohort(url)));
      }
      if (route.startsWith('/api/')) throw new HttpError(404, 'not_found');
      if (!['GET', 'HEAD'].includes(method))
        return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
      let decoded;
      try {
        decoded = decodeURIComponent(route);
      } catch {
        throw new HttpError(400, 'invalid_path');
      }
      const filePath = path.resolve(publicRoot, decoded === '/' ? 'index.html' : '.' + decoded);
      if (!filePath.startsWith(publicRoot + path.sep) || /\.(br|gz)$/.test(decoded))
        throw new HttpError(404, 'not_found');
      const file = Bun.file(filePath);
      if (!(await file.exists())) throw new HttpError(404, 'not_found');
      let content = file,
        encoding;

      const accepted = new Map(
        (req.headers.get('accept-encoding') || '')
          .toLowerCase()
          .split(',')
          .map((part) => {
            const [name, ...params] = part.trim().split(';'),
              q = params.find((p) => p.trim().startsWith('q=')),
              value = q ? Number(q.trim().slice(2)) : 1;
            return [name, Number.isFinite(value) && value >= 0 && value <= 1 ? value : 0];
          }),
      );

      const quality = (name: string) => accepted.get(name) ?? accepted.get('*') ?? 0;
      for (const name of ['br', 'gzip']
        .filter((name) => quality(name) > 0)
        .sort((a, b) => quality(b) - quality(a))) {
        const variant = Bun.file(filePath + (name === 'br' ? '.br' : '.gz'));
        if (await variant.exists()) {
          content = variant;
          encoding = name;
          break;
        }
      }
      return new Response(method === 'HEAD' ? null : content, {
        headers: {
          'Content-Type': file.type,
          'Content-Length': String(content.size),
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control':
            /\/assets\/[^/]+-[a-z0-9_-]{8,}\.(js|css|svg|png|jpe?g|webp|avif|gif|ico)$/i.test(
              decoded,
            )
              ? 'public, max-age=31536000, immutable'
              : decoded === '/social-preview.png'
                ? 'public, max-age=3600'
                : 'no-cache',
          Vary: 'Accept-Encoding',
          ...(encoding ? { 'Content-Encoding': encoding } : {}),
        },
      });
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.code }, error.status);
      console.error('API error:', error instanceof Error ? error.name : 'Unknown error');
      return json({ error: 'internal_error' }, 500);
    }
  }

  return async (req: Request) => {
    const response = await handle(req),
      route = new URL(req.url).pathname;
    if (
      response.ok &&
      !response.headers.has('Set-Cookie') &&
      (route.startsWith('/api/puzzles/') ||
        route === '/api/attempts' ||
        route.startsWith('/api/attempts/'))
    ) {
      const player = playerIdentity(req, secret);
      if (player)
        response.headers.set(
          'Set-Cookie',
          playerCookie(secret, player, configuredOrigin.startsWith('https://')),
        );
    }
    return response;
  };
}
