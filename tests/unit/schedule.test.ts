import type { AuthoringCatalog } from '../../tools/puzzles/types.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  dayKey,
  nextMidnight,
  WEEKLY_SCHEDULE,
  dailyProfile,
  dailyPuzzle,
  practicePuzzle,
  endpoints,
  progress,
  validPaths,
} from '../../src/client/ts/engine.ts';

const catalog: AuthoringCatalog = JSON.parse(
  fs.readFileSync(new URL('../../src/server/data/puzzles.json', import.meta.url), 'utf8'),
) as AuthoringCatalog;
void test('puzzle numbering starts on December 9, 2026 and advances by local calendar day', () => {
  assert.equal(dailyPuzzle(catalog, new Date(2026, 11, 9)).number, 1);
  assert.equal(dailyPuzzle(catalog, new Date(2026, 11, 9, 23, 59, 59)).number, 1);
  assert.equal(dailyPuzzle(catalog, new Date(2026, 11, 10)).number, 2);
  assert.equal(dailyPuzzle(catalog, new Date(2027, 11, 8)).number, 365);
});
void test('365 authored dates retain weekday sizes and match their statistical quotas', () => {
  const plan = catalog.dailyPlan!;
  assert.equal(plan.entries.length, 365);
  assert.equal(new Set(plan.entries.map((e) => e.date)).size, 365);
  const sizes = [5, 6, 7, 8, 9, 10, 6],
    actual: Record<string, Record<string, number>> = {};
  for (const entry of plan.entries) {
    const date = new Date(entry.date + 'T12:00:00'),
      p = dailyPuzzle(catalog, date),
      ends = endpoints(p.solution);
    assert.equal(p.size, sizes[(date.getDay() + 6) % 7]);
    assert.equal(p.size, entry.size);
    assert.equal(p.level, entry.level);
    assert.equal(p.solution.length, entry.connections);
    assert.equal(p.bridges.length, entry.bridges);
    assert(validPaths(p.solution, ends, p.size, p.bridges));
    assert(progress(p.solution, ends, p.size, p.bridges).won);
    assert(p.revision.endsWith('-local-profile-v1'));
    const key = `${p.solution.length}:${p.bridges.length}`;
    actual[p.size] ??= {};
    actual[p.size][key] = (actual[p.size][key] || 0) + 1;
  }
  for (const [size, target] of Object.entries(plan.targets)) {
    assert.deepEqual(
      actual[size],
      Object.fromEntries(target.joint.map((j) => [`${j.connections}:${j.bridges}`, j.count])),
    );
    const entries = plan.entries.filter((e) => e.size === Number(size));
    assert.equal(new Set(entries.map((e) => e.level)).size, entries.length);
  }
});
void test('local dates roll over at midnight, preserving the weekly size cycle outside the authored year', () => {
  for (const year of [2025, 2026, 2027, 2030])
    for (let day = 0; day < 7; day++) {
      const date = new Date(year, 11, 7 + day, 23, 59, 59),
        key = dayKey(date),
        midnight = new Date(nextMidnight(date));
      assert.notEqual(dayKey(midnight), key);
      assert.equal(midnight.getHours(), 0);
      assert.deepEqual(
        dailyPuzzle(catalog, new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0)),
        dailyPuzzle(catalog, date),
      );
      assert.equal(dailyPuzzle(catalog, date).size, WEEKLY_SCHEDULE[(date.getDay() + 6) % 7].size);
    }
});
void test('local-date keys and DST countdowns use civil time, rather than fixed 24-hour durations', () => {
  const original = process.env.TZ;

  let shared;
  try {
    for (const zone of [
      'Australia/Sydney',
      'America/Los_Angeles',
      'Europe/Berlin',
      'Asia/Kolkata',
      'UTC',
    ]) {
      process.env.TZ = zone;
      const before = new Date(2026, 11, 6, 23, 59, 59),
        after = new Date(2026, 11, 7, 0, 0, 0);
      assert.equal(dayKey(before), '2026-12-06');
      assert.equal(dayKey(after), '2026-12-07');
      assert.equal(dailyProfile(before).size, 6);
      assert.equal(dailyProfile(after).size, 5);
      assert.equal(nextMidnight(before) - before.getTime(), 1000);
      const puzzle = dailyPuzzle(catalog, new Date(2026, 11, 8, 12));
      if (shared) assert.deepEqual(puzzle, shared);
      else shared = puzzle;
    }
    process.env.TZ = 'America/Los_Angeles';
    assert.equal(
      (nextMidnight(new Date(2027, 2, 14)) - new Date(2027, 2, 14).getTime()) / 3600000,
      23,
    );
    assert.equal(
      (nextMidnight(new Date(2027, 10, 7)) - new Date(2027, 10, 7).getTime()) / 3600000,
      25,
    );
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});
void test('legacy saves have a separate identity and developer sizes remain available', () => {
  const date = new Date(2026, 11, 5, 12),
    scheduled = dailyPuzzle(catalog, date),
    old = dailyPuzzle(catalog, date, 10);
  assert.notEqual(scheduled.revision, old.revision);
  for (const size of [5, 6, 7, 8, 9, 10]) assert.equal(practicePuzzle(catalog, size, 1).size, size);
});
