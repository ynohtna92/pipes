import { expectRejection } from './assertions.ts';
import { test, expect } from 'bun:test';
import { DistributionCache } from '../../src/server/cache.ts';

test('coalesces concurrent reads, expires, and bounds its LRU memory', async () => {
  let now = 0,
    calls = 0;

  const cache = new DistributionCache({ ttlMs: 100, maxEntries: 2, now: () => now });

  const read = () =>
    cache.get('a|all', async () => {
      calls++;
      await Promise.resolve();
      return calls;
    });
  expect(await Promise.all(Array.from({ length: 20 }, read))).toEqual(Array(20).fill(1));
  expect(calls).toBe(1);
  now = 101;
  expect(await read()).toBe(2);
  await cache.get('b|all', () => 3);
  await read();
  await cache.get('c|all', () => 4);
  expect(cache.entries.has('b|all')).toBe(false);
  expect(cache.entries.size).toBe(2);
});
test('an invalidated in-flight query cannot overwrite fresh cached results', async () => {
  const cache = new DistributionCache();

  let finish!: (value: number) => void;

  const old = cache.get(
    'p|all',
    () =>
      new Promise<number>((resolve) => {
        finish = resolve;
      }),
  );
  await Promise.resolve();
  cache.invalidate('p');
  expect(await cache.get('p|all', () => 2)).toBe(2);
  finish(1);
  expect(await old).toBe(1);
  expect(await cache.get('p|all', () => 3)).toBe(2);
});
test('query failures are retryable rather than cached', async () => {
  const cache = new DistributionCache();
  await expectRejection(
    cache.get('p|all', () => {
      throw Error('db down');
    }),
    'db down',
  );
  expect(await cache.get('p|all', () => 5)).toBe(5);
});
