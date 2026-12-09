import type { Catalog } from '../../src/shared/types.ts';
import { chromium } from './driver.ts';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { dailyPuzzle } from '../../src/client/ts/engine.ts';
import { buildShareResult, buildSharePreview, shareSummary } from '../../src/client/ts/share.ts';

process.env.TZ = 'UTC';
const url = process.env.PIPES_TEST_URL || 'http://localhost:3000';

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
      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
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
  await page.goto(url);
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
  if (hints) assert.equal(await page.locator('.result-art').count(), 0);
  else assert.equal(await page.locator('.result-art').textContent(), '\u2605');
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
for (const { outcome, hints } of [
  { outcome: 'shared', hints: 0 },
  { outcome: 'shared', hints: 3 },
  { outcome: 'cancelled', hints: 0 },
  { outcome: 'failed', hints: 3 },
  { outcome: 'unavailable', hints: 0 },
]) {
  const context = await browser.newContext({
    timezoneId: 'UTC',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  const data = {
    ...puzzle,
    colours: puzzle.solution.length,
    moves: puzzle.solution.length,
    seconds: 34,
    hints,
  };
  await page.addInitScript(
    ({ puzzle, data, outcome }) => {
      localStorage.setItem(
        `pipes:${puzzle.revision}:daily:${puzzle.size}:${puzzle.key}`,
        JSON.stringify({
          paths: puzzle.solution,
          moves: data.moves,
          seconds: data.seconds,
          hints: data.hints,
          started: true,
          won: true,
        }),
      );
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value:
          outcome === 'unavailable'
            ? undefined
            : (data: ShareData) => {
                document.documentElement.dataset.sharePayload = JSON.stringify(data);
                document.documentElement.dataset.shareActivated = String(
                  navigator.userActivation.isActive,
                );
                if (outcome === 'cancelled')
                  return Promise.reject(new DOMException('Cancelled', 'AbortError'));
                if (outcome === 'failed')
                  return Promise.reject(new DOMException('Denied', 'NotAllowedError'));
                return Promise.resolve();
              },
      });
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
    { puzzle, data, outcome },
  );
  await page.goto(url);
  await page.locator('#loading').waitFor({ state: 'hidden' });
  await page.locator('#view-result').tap();
  await page.locator('#share').tap();
  if (outcome !== 'unavailable') {
    assert.deepEqual(
      await page.evaluate(
        () => JSON.parse(document.documentElement.dataset.sharePayload!) as ShareData,
      ),
      { text: buildShareResult(data) },
    );
    assert.equal(await page.locator('html').getAttribute('data-share-activated'), 'true');
  }
  if (outcome === 'failed' || outcome === 'unavailable') {
    await page.locator('#toast:popover-open').waitFor();
    assert.equal(await page.evaluate(() => window.copied), buildShareResult(data));
  } else {
    assert.equal(await page.evaluate(() => window.copied), undefined);
    assert.equal(await page.locator('#share-copy-fallback').count(), 0);
    assert.equal(await page.locator('#toast:popover-open').count(), 0);
  }
  assert(await page.locator('#modal').evaluate((element) => (element as HTMLDialogElement).open));
  await context.close();
}
await browser.close();
assert.deepEqual(errors, []);
console.log(
  'Native mobile sharing, cancellation, copy fallbacks, perfect/hinted results and 13 viewport layouts passed',
);
