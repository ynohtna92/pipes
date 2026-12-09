import type { PuzzleMetadata } from '../../src/shared/types.ts';
import { test, expect } from 'bun:test';
import {
  localDate,
  validateScore,
  distribution,
  rank,
  newPlayerCookie,
  playerIdentity,
  puzzleDefinition,
  submissionWindow,
  assertPuzzleActive,
} from '../../src/server/domain.ts';

const secret = 'a'.repeat(64);
test('submission window opens at UTC+14 midnight and closes at UTC-12 midnight', () => {
  for (const date of ['2026-12-07', '2027-01-01', '2028-02-29']) {
    const { opens, closes } = submissionWindow(date);
    expect(closes - opens).toBe(50 * 3600000);
    expect(() => assertPuzzleActive(date, new Date(opens - 1))).toThrow('puzzle_not_active');
    expect(() => assertPuzzleActive(date, new Date(opens))).not.toThrow();
    expect(() => assertPuzzleActive(date, new Date(closes - 1))).not.toThrow();
    expect(() => assertPuzzleActive(date, new Date(closes))).toThrow('puzzle_expired');
  }
  const dates = ['2026-12-06', '2026-12-07', '2026-12-08'];

  const active = (at: string) =>
    dates.filter((date) => {
      try {
        assertPuzzleActive(date, new Date(at));
        return true;
      } catch {
        return false;
      }
    });
  expect(active('2026-12-07T09:59:59.999Z')).toEqual(dates.slice(0, 2));
  expect(active('2026-12-07T10:00:00.000Z')).toEqual(dates);
  expect(active('2026-12-07T11:59:59.999Z')).toEqual(dates);
  expect(active('2026-12-07T12:00:00.000Z')).toEqual(dates.slice(1));
  expect(() => submissionWindow('2026-02-30')).toThrow();
});
test('local calendar identities agree across time zones without merging different days', () => {
  const now = new Date('2026-12-06T04:00:00Z');
  expect(localDate('Australia/Sydney', now)).toBe('2026-12-06');
  expect(localDate('America/Los_Angeles', now)).toBe('2026-12-05');
  expect(() => localDate('bad/zone', now)).toThrow('invalid_time_zone');
});
test('cookie signatures reject tampering', () => {
  const session = newPlayerCookie(secret, true),
    req = (cookie: string) => new Request('http://localhost/api/attempts', { headers: { cookie } }),
    cookie = session.cookie.split(';')[0];
  expect(playerIdentity(req(cookie), secret)).toBe(session.id);
  expect(playerIdentity(req(cookie + 'x'), secret)).toBe(null);
  expect(playerIdentity(req(cookie), 'b'.repeat(64))).toBe(null);
  expect(session.cookie).toContain('HttpOnly');
  expect(session.cookie).toContain('Secure');
});
test('solution validation checks routes, full coverage, move floor and plausible time', () => {
  const puzzle: Pick<PuzzleMetadata, 'size' | 'colours' | 'nodes' | 'bridges'> = {
      size: 3,
      colours: 3,
      nodes: [
        [0, 2],
        [3, 5],
        [6, 8],
      ],
      bridges: [],
    },
    score = {
      moves: 3,
      seconds: 5,
      hints: 0,
      paths: [
        [0, 1, 2],
        [3, 4, 5],
        [6, 7, 8],
      ],
    },
    now = new Date('2026-12-06T00:00:10Z'),
    start = new Date('2026-12-06T00:00:00Z');
  expect(validateScore(score, puzzle, start, now).hash).toHaveLength(64);
  expect(() => validateScore({ ...score, moves: 2 }, puzzle, start, now)).toThrow('invalid_moves');
  expect(() => validateScore({ ...score, seconds: 99 }, puzzle, start, now)).toThrow(
    'time_exceeds_attempt_age',
  );
  expect(() =>
    validateScore({ ...score, paths: [[0, 1, 2], [3, 4, 5], []] }, puzzle, start, now),
  ).toThrow('invalid_solution');
});
test('score fields reject negative, fractional, coerced, missing and oversized values', () => {
  const puzzle: Pick<PuzzleMetadata, 'size' | 'colours' | 'nodes' | 'bridges'> = {
      size: 3,
      colours: 99,
      nodes: [
        [0, 2],
        [3, 5],
        [6, 8],
      ],
      bridges: [],
    },
    score = {
      moves: 3,
      seconds: 0,
      hints: 0,
      paths: [
        [0, 1, 2],
        [3, 4, 5],
        [6, 7, 8],
      ],
    },
    now = new Date('2026-12-06T00:00:10Z'),
    start = new Date('2026-12-06T00:00:00Z');
  expect(validateScore(score, puzzle, start, now).moves).toBe(3); // Derive the minimum from stored endpoints.
  for (const key of ['moves', 'seconds', 'hints'])
    for (const value of [
      -1,
      1.5,
      '4',
      null,
      undefined,
      true,
      NaN,
      Infinity,
      Number.MAX_SAFE_INTEGER + 1,
    ])
      expect(() => validateScore({ ...score, [key]: value }, puzzle, start, now)).toThrow(
        'invalid_' + key,
      );
  for (const [key, value] of [
    ['moves', 2],
    ['moves', 10001],
    ['seconds', 86401],
    ['hints', 1001],
  ])
    expect(() => validateScore({ ...score, [key]: value }, puzzle, start, now)).toThrow(
      'invalid_' + key,
    );
  expect(() => validateScore(score, puzzle, 'invalid', now)).toThrow('invalid_attempt_time');
  expect(() => validateScore(score, puzzle, new Date(now.getTime() + 1), now)).toThrow(
    'invalid_attempt_time',
  );
  expect(() => validateScore({ ...score, seconds: 13 }, puzzle, start, now)).toThrow(
    'time_exceeds_attempt_age',
  );
  expect(validateScore({ ...score, seconds: 12 }, puzzle, start, now).seconds).toBe(12);
});
test('separate distributions and tie-aware ranks are derived from exact integer scores', () => {
  const data = distribution([
    { moves: 5, seconds: 30, count: 2 },
    { moves: 6, seconds: 20, count: 1 },
    { moves: 5, seconds: 40, count: 1 },
  ]);
  expect(data.sampleSize).toBe(4);
  expect(data.moves).toEqual([
    { value: 5, count: 3 },
    { value: 6, count: 1 },
  ]);
  expect(rank(data.moves, 5)).toEqual({ rank: 1, tied: 3, total: 4, betterThanPercent: 33.3 });
  expect(rank(data.seconds, 30).rank).toBe(2);
  expect(rank([{ value: 5, count: 1 }], 5).betterThanPercent).toBe(null);
});
test('puzzle identities include the revision and calendar date', () => {
  const catalog = {
    revision: 'test',
    boards: Object.fromEntries(
      [5, 6, 7, 8, 9, 10].map((n) => [
        n,
        [
          {
            hints: Array.from({ length: n }, (_, r) =>
              Array.from({ length: n }, (_, c) => r * n + c),
            ),
          },
        ],
      ]),
    ),
  };
  expect(puzzleDefinition(catalog, '2026-12-06').id).not.toBe(
    puzzleDefinition(catalog, '2026-12-13').id,
  );
  expect(puzzleDefinition(catalog, '2026-12-06').id).not.toBe(
    puzzleDefinition({ ...catalog, revision: 'new' }, '2026-12-06').id,
  );
});
