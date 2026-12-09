import type { Catalog } from '../../src/shared/types.ts';
import { chromium } from './driver.ts';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { dailyPuzzle } from '../../src/client/ts/engine.ts';
import { buildShareResult, buildSharePreview, shareSummary } from '../../src/client/ts/share.ts';

process.env.TZ = 'UTC';
const puzzle = dailyPuzzle(
  JSON.parse(fs.readFileSync('src/server/data/puzzles.json', 'utf8')) as Catalog,
  new Date(),
);

const browser = await chromium.launch({ headless: true }),
  errors: string[] = [];
for (const hints of [0, 3]) {
  const context = await browser.newContext({ timezoneId: 'UTC' }),
    page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  const data = {
    ...puzzle,
    colours: puzzle.solution.length,
    moves: puzzle.solution.length,
    seconds: 34,
    hints,
  };
  await page.addInitScript(
    ({ p, data }) => {
      localStorage.setItem(
        `pipes:${p.revision}:daily:${p.size}:${p.key}`,
        JSON.stringify({
          paths: p.solution,
          moves: data.moves,
          seconds: data.seconds,
          hints: data.hints,
          started: true,
          won: true,
        }),
      );
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText(text: string) {
            window.copied = text;
            return Promise.resolve();
          },
        },
      });
    },
    { p: puzzle, data },
  );
  await page.goto('http://localhost:3000');
  await page.locator('#loading').waitFor({ state: 'hidden' });
  await page.locator('#view-result').click();
  assert.equal(
    await page
      .locator('#share')
      .textContent()
      .then((text) => text ?? ''),
    'Share results',
  );
  assert.match(
    await page
      .locator('.result-summary>.eyebrow')
      .textContent()
      .then((text) => text ?? ''),
    / · \d+ × \d+/,
  );
  assert.equal(
    await page
      .locator('.result-art')
      .textContent()
      .then((text) => text ?? ''),
    hints ? '✳' : '★',
  );
  assert.equal(
    await page
      .locator('#share-preview')
      .textContent()
      .then((text) => text ?? ''),
    buildSharePreview(data),
  );
  assert.equal(
    await page
      .locator('#share-summary')
      .textContent()
      .then((text) => text ?? ''),
    shareSummary(data),
  );
  await page.locator('#share').click();
  await page.locator('#toast:popover-open').waitFor();
  assert.equal(await page.locator('#toast').getAttribute('popover'), 'manual');
  assert.equal(
    await page.locator('#modal').evaluate((element) => (element as HTMLDialogElement).open),
    true,
  );
  assert.equal(await page.evaluate(() => window.copied), buildShareResult(data));
  assert((await page.evaluate(() => window.copied)).startsWith('Pipes Puzzle #'));
  assert((await page.evaluate(() => window.copied)).includes('🕑 0:34'));
  assert(
    !/Pipes|🕑|0:34/.test(
      await page
        .locator('#share-preview')
        .textContent()
        .then((text) => text ?? ''),
    ),
  );
  assert.deepEqual(
    await page.locator('#share-preview').evaluate((e) => {
      const s = getComputedStyle(e);
      return [s.backgroundColor, s.textAlign, s.borderTopWidth];
    }),
    ['rgba(0, 0, 0, 0)', 'center', '0px'],
  );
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
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(100);
    const fit = await page.evaluate(() => {
      const d = document.documentElement,
        m = document.querySelector('#modal')!;
      return {
        page: d.scrollWidth <= innerWidth && d.scrollHeight <= innerHeight,
        modal: m.scrollWidth <= m.clientWidth + 1 && m.scrollHeight <= m.clientHeight + 1,
      };
    });
    assert(fit.page && fit.modal, JSON.stringify({ hints, width, height, fit }));
  }
  await page.setViewportSize({ width: 390, height: 844 });
  if (hints) await page.screenshot({ path: '.qa/share-refresh.png' });
  await page.evaluate(() => {
    Object.assign(navigator.clipboard, {
      writeText() {
        return Promise.reject(Error('Denied'));
      },
    });
  });
  await page.locator('#share').click();
  assert.equal(await page.locator('#share-copy-fallback').inputValue(), buildShareResult(data));
  await context.close();
}
await browser.close();
assert.deepEqual(errors, []);
console.log(
  'Perfect/hinted previews, full clipboard message, denied-clipboard fallback and 13 viewport layouts passed',
);
