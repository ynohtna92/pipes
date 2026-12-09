import type { PuzzleMetadata, Attempt, Result } from '../../src/shared/types.ts';
import type { Page, BrowserContextOptions } from 'playwright';
import type { Catalog } from '../../src/shared/types.ts';
import { chromium } from './driver.ts';
import { createServer } from 'vite';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dailyPuzzle } from '../../src/client/ts/engine.ts';

process.env.TZ = 'UTC';
const url = process.env.PIPES_TEST_URL;
assert(url, 'An isolated test stack URL is required');
const browser = await chromium.launch({ headless: true }),
  errors: string[] = [];

const catalog = JSON.parse(fs.readFileSync('src/server/data/puzzles.json', 'utf8')) as Catalog;

const p = dailyPuzzle(catalog, new Date()),
  colours = p.solution.length;

async function fresh(options: BrowserContextOptions = {}) {
  const context = await browser.newContext({
    timezoneId: 'UTC',
    viewport: { width: 1366, height: 768 },
    ...options,
  });

  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (request) => {
    if (request.url().includes('/data/puzzles.json'))
      errors.push('Unexpected full catalog request');
    if (request.url().endsWith('/me')) errors.push('Unexpected /me request');
  });
  return { context, page };
}

async function chartSolves(page: Page) {
  const titles = await page.locator('[data-chart="moves"] .histogram-bar title').allTextContents();
  return titles.reduce((sum, title) => sum + Number.parseInt(title, 10), 0);
}

async function ready(page: Page) {
  await page.goto(url!);
  await page.locator('#loading').waitFor({ state: 'hidden' });
}

async function play(page: Page) {
  await page.locator('#board').focus();
  let focus = 0;

  const press = async (key: string) => {
    await page.keyboard.press(key);
    const delta: Record<string, number> = {
      ArrowDown: p.size,
      ArrowUp: -p.size,
      ArrowRight: 1,
      ArrowLeft: -1,
    };
    focus += delta[key] || 0;
  };
  for (const [i, route] of p.solution.entries()) {
    const path = route.map((v) => v % (p.size * p.size)),
      cell = path[0];
    while (Math.floor(focus / p.size) !== Math.floor(cell / p.size))
      await press(focus < cell ? 'ArrowDown' : 'ArrowUp');
    while (focus % p.size !== cell % p.size)
      await press(focus % p.size < cell % p.size ? 'ArrowRight' : 'ArrowLeft');
    await press('Space');
    for (const next of path.slice(1)) {
      const d = next - focus;
      await press(
        d === 1 ? 'ArrowRight' : d === -1 ? 'ArrowLeft' : d === p.size ? 'ArrowDown' : 'ArrowUp',
      );
      if (i === 0) await page.waitForTimeout(40);
    }
  }
  await page.locator('#share').waitFor();
}

const live = await fresh();

let starts = 0,
  finishes = 0,
  distributionReads = 0;

const empty = await fresh();
await empty.page.addInitScript(
  (p) =>
    localStorage.setItem(
      `pipes:${p.revision}:daily:${p.size}:${p.key}`,
      JSON.stringify({
        paths: p.solution,
        moves: p.solution.length,
        seconds: 34,
        hints: 0,
        started: true,
        won: true,
      }),
    ),
  p,
);
await ready(empty.page);
await empty.page.locator('#view-result').click();
await empty.page.locator('#leaderboard-charts[data-state="ready"]').waitFor();
assert((await empty.page.locator('.histogram-bar').count()) > 0);
assert.equal(await chartSolves(empty.page), 1);
assert.equal(await empty.page.locator('.statistics-context').count(), 0);
await empty.context.close();
live.page.on('request', (r) => {
  if (r.url().includes('/distribution?')) distributionReads++;
  if (r.method() === 'POST') {
    if (r.url().endsWith('/api/attempts')) starts++;
    if (r.url().endsWith('/finish')) finishes++;
  }
});
await ready(live.page);
assert.equal(starts, 0);
await play(live.page);
await live.page.locator('#leaderboard-charts[data-state="ready"]').waitFor();
assert.equal(starts, 1);
assert.equal(finishes, 1);
assert.equal(await chartSolves(live.page), 1);
assert.equal(await live.page.locator('.statistics-context').count(), 0);
assert.equal(await live.page.locator('.chart-rank').count(), 0);
assert.equal(distributionReads, 2);
await live.page.reload();
await live.page.locator('#loading').waitFor({ state: 'hidden' });
assert.equal(
  await live.page.locator('#modal').evaluate((e) => (e as HTMLDialogElement).open),
  false,
);
await live.page.locator('#view-result').click();
await live.page.locator('#leaderboard-charts[data-state="ready"]').waitFor();
assert.equal(starts, 1);
assert.equal(finishes, 1);
console.log(
  'Real browser solve → PostgreSQL → ranked histograms; reload does not resubmit or reopen results',
);

// Add two real independent HTTP players, including a separate assisted cohort.
for (const [extra, hints] of [
  [2, 0],
  [0, 1],
]) {
  const { context } = await fresh();

  const meta = (await (
    await context.request.get(url + '/api/puzzles/today?timeZone=UTC')
  ).json()) as PuzzleMetadata;

  const attempt = (await (
    await context.request.post(url + '/api/attempts', {
      data: { puzzleId: meta.id, timeZone: 'UTC' },
    })
  ).json()) as Attempt;

  const response = await context.request.post(url + `/api/attempts/${attempt.id}/finish`, {
    data: { moves: colours + extra, seconds: 0, hints, paths: p.solution },
  });
  assert.equal(response.status(), 201);
  await context.close();
}
await live.page.evaluate(() => {
  window.dispatchEvent(new Event('online'));
  window.dispatchEvent(new Event('focus'));
});
await live.page.waitForTimeout(200);
assert.equal(distributionReads, 4, 'Focus and reconnect must reuse the page-load distributions');
assert.equal(await chartSolves(live.page), 1);
await live.page.reload();
await live.page.locator('#loading').waitFor({ state: 'hidden' });
await live.page.locator('#view-result').click();
await live.page.waitForFunction(
  () => document.querySelector('.chart-rank')?.textContent === '#1/2',
);
assert.equal(await chartSolves(live.page), 2);
assert.equal(
  await live.page
    .locator('.chart-rank')
    .first()
    .textContent()
    .then((text) => text ?? ''),
  '#1/2',
);
assert(
  (await live.page.locator('.histogram-bar title').allTextContents()).some((t) =>
    t.startsWith('1 solves'),
  ),
);
console.log(
  'Distribution snapshots stay unchanged on focus/reconnect and update only after a page reload',
);

const queued = await fresh();

let reject = true,
  attempted = 0;
await queued.page.route('**/api/attempts/*/finish', (route) => {
  attempted++;
  return reject ? route.abort() : route.continue();
});
await ready(queued.page);
await play(queued.page);
await queued.page.waitForFunction(() =>
  Object.keys(localStorage).some(
    (k) =>
      k.startsWith('pipes:leaderboard:') &&
      (JSON.parse(localStorage.getItem(k)!) as { pending?: unknown }).pending,
  ),
);
await queued.page.waitForTimeout(400);
assert.equal(attempted, 1, 'Failed submissions must not spin in a retry loop');
assert.equal(
  await chartSolves(queued.page),
  3,
  'Include your pending result alongside the two loaded solves',
);
reject = false;
await queued.page.reload();
await queued.page.locator('#loading').waitFor({ state: 'hidden' });
await queued.page.waitForFunction(() =>
  Object.keys(localStorage).some(
    (k) =>
      k.startsWith('pipes:leaderboard:') &&
      (JSON.parse(localStorage.getItem(k)!) as { result?: unknown }).result,
  ),
);
assert.equal(attempted, 2);
assert.equal(
  await queued.page.locator('#modal').evaluate((e) => (e as HTMLDialogElement).open),
  false,
);
await queued.page.reload();
await queued.page.locator('#loading').waitFor({ state: 'hidden' });
await queued.page.locator('#view-result').click();
await queued.page.locator('#leaderboard-charts[data-state="ready"]').waitFor();
assert.equal(await chartSolves(queued.page), 3);
assert.equal(await queued.page.locator('.statistics-context').count(), 0);
console.log('Interrupted finish persists, retries once after reload, and counts exactly once');

const legacy = await fresh();

let writes = 0;
legacy.page.on('request', (r) => {
  if (r.method() === 'POST') writes++;
});
await legacy.page.addInitScript(
  (p) =>
    localStorage.setItem(
      `pipes:${p.revision}:daily:${p.size}:${p.key}`,
      JSON.stringify({
        paths: p.solution,
        moves: p.solution.length,
        seconds: 34,
        hints: 0,
        started: true,
        won: true,
      }),
    ),
  p,
);
await ready(legacy.page);
await legacy.page.locator('#view-result').click();
await legacy.page.locator('#leaderboard-charts[data-state="ready"]').waitFor();
assert.equal(await legacy.page.locator('.statistics-context').count(), 0);
assert.equal(writes, 0);
for (const [width, height] of [
  [1920, 1080],
  [1366, 768],
  [1280, 600],
  [1024, 768],
  [768, 1024],
  [430, 932],
  [390, 844],
  [375, 667],
  [320, 568],
  [320, 480],
  [844, 390],
  [667, 375],
  [568, 320],
]) {
  await legacy.page.setViewportSize({ width, height });
  await legacy.page.waitForTimeout(100);
  const fit = await legacy.page.evaluate(() => {
    const d = document.documentElement,
      m = document.querySelector('#modal')!;
    return {
      page: d.scrollWidth <= innerWidth && d.scrollHeight <= innerHeight,
      modal: m.scrollWidth <= m.clientWidth + 1 && m.scrollHeight <= m.clientHeight + 1,
    };
  });
  assert(fit.page && fit.modal, JSON.stringify({ width, height, fit }));
}
await legacy.page.setViewportSize({ width: 390, height: 844 });
await legacy.page.screenshot({ path: '.qa/live-leaderboard.png' });
console.log('Legacy saves stay local; real charts fit 13 desktop, phone and landscape viewports');
await legacy.page.locator('#result-stats').click();
assert.equal(await legacy.page.locator('#modal').getAttribute('data-kind'), 'statistics');
await legacy.page.locator('#close-modal').click();
await legacy.page.waitForTimeout(350);
await legacy.page.route('**/api/**', (r) => r.abort());
await legacy.page.locator('#view-result').click();
await legacy.page.locator('#leaderboard-charts[data-state="ready"]').waitFor();
assert(
  (await legacy.page.locator('.histogram-bar').count()) > 0,
  'Cached distributions remain usable offline',
);
await legacy.page.unroute('**/api/**');
assert.equal(writes, 0);

const offline = await fresh();

const cachedPuzzle = (await (
  await offline.context.request.get(
    url +
      '/api/puzzles/today?timeZone=' +
      encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone),
  )
).json()) as unknown;
await offline.page.addInitScript(
  (value) => localStorage.setItem('pipes:current-puzzle', JSON.stringify(value)),
  cachedPuzzle,
);
await offline.page.addInitScript(
  (p) =>
    localStorage.setItem(
      `pipes:${p.revision}:daily:${p.size}:${p.key}`,
      JSON.stringify({
        paths: p.solution,
        moves: p.solution.length,
        seconds: 34,
        hints: 0,
        started: true,
        won: true,
      }),
    ),
  p,
);
await offline.page.route('**/api/**', (route) => route.abort());
await ready(offline.page);
await offline.page.locator('#view-result').click();
await offline.page.locator('#leaderboard-charts[data-state="offline"]').waitFor();
assert.equal(await offline.page.locator('.histogram-bar').count(), 0);
await offline.page.unroute('**/api/**');
await offline.page.locator('#leaderboard-retry').click();
await offline.page.locator('#leaderboard-charts[data-state="ready"]').waitFor();
await offline.context.close();
const assisted = await fresh();
await ready(assisted.page);
await assisted.page.locator('#hint').click();
await assisted.page.locator('#confirm-hint').click();
await play(assisted.page);
await assisted.page.locator('#leaderboard-charts[data-state="ready"]').waitFor();
assert.equal(await chartSolves(assisted.page), 2);
assert.equal(await assisted.page.locator('.statistics-context').count(), 0);
assert.equal(
  await assisted.page
    .locator('.chart-rank')
    .first()
    .textContent()
    .then((text) => text ?? ''),
  '#1/2',
);
console.log(
  'Empty distributions show the local solve; offline charts remain honest; Retry and hint cohorts work',
);
await assisted.page.reload();
await assisted.page.locator('#loading').waitFor({ state: 'hidden' });
await assisted.page.locator('#view-result').click();
await assisted.page.locator('#leaderboard-charts[data-state="ready"]').waitFor();
assert.equal(
  await chartSolves(assisted.page),
  2,
  'Reload must not count your accepted result twice',
);
assert.deepEqual(errors, []);

// Exercise real browser Origin/cookie handling through Vite's API proxy.
const dev = await createServer({ server: { port: 0, strictPort: false }, logLevel: 'error' });

try {
  await dev.listen();
  const address = dev.httpServer?.address();
  assert(address && typeof address !== 'string');
  const devUrl = `http://127.0.0.1:${address.port}`;

  const { context, page } = await fresh();
  await page.goto(devUrl);
  await page.locator('#loading').waitFor({ state: 'hidden' });
  assert.equal((await page.request.get(devUrl + '/@vite/client')).status(), 200);
  assert(
    !(await (await page.request.get(devUrl + '/data/puzzles.json')).text()).includes(
      catalog.revision,
    ),
  );
  const response = await page.evaluate(async (paths) => {
    const meta = (await (await fetch('/api/puzzles/today?timeZone=UTC')).json()) as PuzzleMetadata;

    const options: RequestInit = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ puzzleId: meta.id, timeZone: 'UTC' }),
    };

    const first = await fetch('/api/attempts', options),
      attempt = (await first.json()) as Attempt;

    const again = await fetch('/api/attempts', options),
      resumed = (await again.json()) as Attempt;

    const finish = await fetch(`/api/attempts/${attempt.id}/finish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ moves: meta.colours, seconds: 0, hints: 0, paths }),
    });

    return {
      first: first.status,
      again: again.status,
      same: attempt.id === resumed.id,
      finish: finish.status,
      result: ((await finish.json()) as { result: Result }).result,
    };
  }, p.solution);
  assert.equal(response.first, 201);
  assert.equal(response.again, 200);
  assert(response.same);
  assert.equal(response.finish, 201);
  assert.equal(response.result.moves, colours);
  assert(
    (await context.cookies()).some((cookie) => cookie.name === 'pipes_player' && cookie.httpOnly),
  );
  await context.close();
  console.log(
    'Vite development assets, API proxy, browser Origin, signed cookie and score submission passed',
  );
} finally {
  await dev.close();
}

assert.deepEqual(errors, []);
await browser.close();
