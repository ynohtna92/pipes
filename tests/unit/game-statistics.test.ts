import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  recordDailyGame,
  gameTotals,
  recoverDailyGames,
} from '../../src/client/ts/game-statistics.ts';

void test('daily participation includes unfinished games and records each completion once', () => {
  const games = {};
  assert(recordDailyGame(games, '2026-12-04:9'));
  assert(!recordDailyGame(games, '2026-12-04:9'));
  recordDailyGame(games, '2026-12-05:10', true);
  assert.deepEqual(gameTotals(games), { started: 2, completed: 1, unfinished: 1, solved: 50 });
  assert(recordDailyGame(games, '2026-12-04:9', true));
  assert(!recordDailyGame(games, '2026-12-04:9', true));
  assert(!recordDailyGame(games, '2026-12-04:9'));
  assert.deepEqual(gameTotals(games), { started: 2, completed: 2, unfinished: 0, solved: 100 });
  assert.equal(gameTotals().solved, 0);
});
void test('migration recovers unfinished daily games across revisions without counting previews or unopened games', () => {
  const savedGames = [
    { key: 'pipes:old:daily:9:2026-12-04', state: { moves: 2 } },
    { key: 'pipes:new:daily:9:2026-12-04', state: { started: true } },
    { key: 'pipes:new:daily:10:2026-12-05', state: { hints: 1 } },
    { key: 'pipes:new:dev:5:dev:5:1', state: { moves: 4 } },
    { key: 'pipes:new:daily:7:2026-12-02', state: { won: true, revealed: true } },
    { key: 'pipes:new:daily:6:2026-12-01', state: { moves: 0, paths: [[1]] } },
  ];

  const games = recoverDailyGames({
    savedGames,
    wins: { '2026-12-03': {}, '2026-11-30': { boards: { 5: { moves: 5 } } } },
  });
  assert.deepEqual(gameTotals(games), { started: 4, completed: 2, unfinished: 2, solved: 50 });
  const migrated = recoverDailyGames({ games, wins: { '2026-12-03': { boards: { 8: {} } } } });
  assert(!migrated['2026-12-03:legacy']);
  assert.equal(gameTotals(migrated).started, 4);
});
