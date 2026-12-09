import type { SavedGame } from '../../src/shared/types.ts';
import { chromium } from './driver.ts';
import assert from 'node:assert/strict';
import { buildSharePreview } from '../../src/client/ts/share.ts';

const browser = await chromium.launch({ headless: true }),
  page = await browser.newPage(),
  errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://localhost:3000');
await page.locator('#loading').waitFor({ state: 'hidden' });
const load = async () => {
  await page.locator('#developer>summary').click();
  await page.locator('#dev-size').selectOption('5');
  await page.locator('#dev-level').fill('1');
  await page.locator('#dev-load').click();
  await page.locator('#dev-close').click();
};

const hint = async () => {
  await page.locator('#hint').click();
  await page.locator('#confirm-hint').click();
};

const saved = () =>
  page.evaluate(
    () =>
      Object.keys(localStorage)
        .filter((k) => k.includes(':dev:5:dev:5:1'))
        .map((k) => JSON.parse(localStorage.getItem(k)!) as SavedGame)[0],
  );
await load();
await hint();
assert.deepEqual((await saved()).hintColours, [0]);
await page.locator('#undo').click();
assert.deepEqual((await saved()).hintColours, [0]);
assert.equal((await saved()).hints, 1);
await page.reload();
await page.locator('#loading').waitFor({ state: 'hidden' });
await load();
await hint();
assert.deepEqual((await saved()).hintColours, [0, 0]);
await page.locator('#reset').click();
await page.locator('#confirm-reset').click();
assert.deepEqual((await saved()).hintColours, [0, 0]);
let state = await saved();

const n = state.paths.length;
for (let i = 0; i < n; i++) await hint();
await page.locator('#share').waitFor();
state = await saved();
assert.deepEqual(state.hintColours, [0, 0, ...Array.from({ length: n }, (_, i) => i)]);
const expected = buildSharePreview({
  colours: n,
  moves: state.moves,
  hints: state.hints,
  hintColours: state.hintColours,
});
assert.equal(
  await page
    .locator('#share-preview')
    .textContent()
    .then((text) => text ?? ''),
  expected,
);
await page.evaluate(() =>
  Object.defineProperty(navigator, 'clipboard', {
    value: {
      writeText(text: string) {
        window.copied = text;
        return Promise.resolve();
      },
    },
  }),
);
await page.locator('#share').click();
assert.equal(
  (await page.evaluate(() => window.copied)).split('\n').slice(1, -1).join('\n'),
  expected,
);
await page.reload();
await page.locator('#loading').waitFor({ state: 'hidden' });
await load();
await page.locator('#view-result').click();
assert.equal(
  await page
    .locator('#share-preview')
    .textContent()
    .then((text) => text ?? ''),
  expected,
);
assert.deepEqual(errors, []);
await browser.close();
console.log('Hint positions survive undo/reset/reload and match the copied result');
