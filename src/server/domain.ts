import type { Catalog, PuzzleMetadata } from '../shared/types.ts';
import type { ScoreRow } from './database.ts';

export interface ValidatedScore {
  moves: number;
  seconds: number;
  hints: number;
  hash: string;
}

import { createHash, createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { dailyPuzzle, endpoints, validPaths, progress } from '../client/ts/engine.ts';

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}

export function submissionWindow(date: string) {
  const midnight = Date.parse(date + 'T00:00:00Z');
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(midnight) ||
    new Date(midnight).toISOString().slice(0, 10) !== date
  )
    throw Error('Invalid stored puzzle date');
  return { opens: midnight - 14 * 3600000, closes: midnight + 36 * 3600000 };
}

export function assertPuzzleActive(date: string, now = new Date()) {
  const { opens, closes } = submissionWindow(date),
    time = now.getTime();
  if (!Number.isFinite(time)) throw Error('Invalid server clock');
  if (time < opens) throw new HttpError(409, 'puzzle_not_active');
  if (time >= closes) throw new HttpError(410, 'puzzle_expired');
}

export function localDate(timeZone: unknown, now = new Date()) {
  if (typeof timeZone !== 'string' || timeZone.length > 100)
    throw new HttpError(400, 'invalid_time_zone');
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(now),
      p = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${p.year}-${p.month}-${p.day}`;
  } catch {
    throw new HttpError(400, 'invalid_time_zone');
  }
}

export function puzzleDefinition(catalog: Catalog, date: string): PuzzleMetadata {
  const p = dailyPuzzle(catalog, new Date(date + 'T12:00:00'));

  const id = createHash('sha256')
    .update(`${p.revision}|${date}|${p.size}|${p.level}|${JSON.stringify(endpoints(p.solution))}`)
    .digest('hex');
  return {
    id,
    date,
    revision: p.revision,
    number: p.number,
    size: p.size,
    colours: p.solution.length,
    nodes: endpoints(p.solution),
    bridges: p.bridges,
  };
}

export function validateScore(
  body: unknown,
  puzzle: Pick<PuzzleMetadata, 'size' | 'colours' | 'nodes' | 'bridges'>,
  startedAt: Date | string,
  now = new Date(),
) {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new HttpError(400, 'invalid_body');
  const input = body as Record<string, unknown>;

  const field = (key: string, min: number, max: number): number => {
    const value = input[key];
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max)
      throw new HttpError(422, 'invalid_' + key);
    return value;
  };

  const moves = field('moves', puzzle.nodes.length, 10000);

  const seconds = field('seconds', 0, 86400);

  const hints = field('hints', 0, 1000);

  const age = now.getTime() - new Date(startedAt).getTime();
  if (!Number.isFinite(age) || age < 0) throw new HttpError(422, 'invalid_attempt_time');
  if (seconds > Math.ceil(age / 1000) + 2) throw new HttpError(422, 'time_exceeds_attempt_age');
  if (
    !validPaths(input.paths, puzzle.nodes, puzzle.size, puzzle.bridges) ||
    !progress(input.paths, puzzle.nodes, puzzle.size, puzzle.bridges).won
  )
    throw new HttpError(422, 'invalid_solution');
  const paths = input.paths;
  return {
    moves,
    seconds,
    hints,
    hash: createHash('sha256')
      .update(JSON.stringify({ moves, seconds, hints, paths }))
      .digest('hex'),
  };
}

export function playerIdentity(request: Request, secret: string) {
  const raw = request.headers
    .get('cookie')
    ?.split(';')
    .map((v) => v.trim())
    .find((v) => v.startsWith('pipes_player='))
    ?.slice(13);
  if (!raw) return null;
  const [id, signature, ...extra] = raw.split('.');
  if (
    extra.length ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id) ||
    !signature
  )
    return null;
  const expected = createHmac('sha256', secret).update(id).digest('base64url'),
    a = Buffer.from(signature),
    b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b) ? id : null;
}

export function playerCookie(secret: string, id: string, secure = false) {
  const sig = createHmac('sha256', secret).update(id).digest('base64url');
  return `pipes_player=${id}.${sig}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=31536000${secure ? '; Secure' : ''}`;
}

export function newPlayerCookie(secret: string, secure = false) {
  const id = randomUUID();
  return {
    id,
    cookie: playerCookie(secret, id, secure),
  };
}

export function distribution(rows: ScoreRow[], generatedAt = new Date()) {
  const moves = new Map<number, number>(),
    seconds = new Map<number, number>();

  let sampleSize = 0;
  for (const row of rows) {
    const count = Number(row.count);
    sampleSize += count;
    moves.set(row.moves, (moves.get(row.moves) || 0) + count);
    seconds.set(row.seconds, (seconds.get(row.seconds) || 0) + count);
  }
  const bins = (m: Map<number, number>) =>
    [...m].sort((a, b) => a[0] - b[0]).map(([value, count]) => ({ value, count }));
  return {
    sampleSize,
    generatedAt: generatedAt.toISOString(),
    moves: bins(moves),
    seconds: bins(seconds),
  };
}

export { rank } from '../shared/rank.ts';
