import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildShareResult, buildSharePreview, shareSummary } from '../../src/client/ts/share.ts';

const result = {
  mode: 'daily' as const,
  number: 3,
  size: 6,
  colours: 6,
  moves: 6,
  seconds: 42,
  hints: 0,
  url: 'https://pipes.example/',
};

const circles = new Set(['🔴', '🟡', '🔵', '🟣', '🟢', '🟠', '⚪', '⚫', '🟤']);
void test('compact results put the puzzle and score on the first line without a URL', () => {
  const text = buildShareResult(result);
  assert.equal(text.split('\n')[0], 'Pipes Puzzle #3 6/6');
  assert(text.includes('🕑 0:42'));
  assert(!text.includes('💡'));
  assert(!text.includes(result.url));
  assert(!/undefined|NaN|https?:| moves/.test(text));
});
void test('all twelve pipes use established circle emojis, including white and black', () => {
  const text = buildShareResult({ ...result, colours: 12, moves: 14, seconds: 34 });
  assert.deepEqual(text.split('\n').slice(1, 4), ['🔴🟡🔵🟣🟢', '🟠🔴🔵⚪⚫', '🔴🔵']);
  assert.equal(text.split('\n')[0], 'Pipes Puzzle #3 14/12');
  assert(text.includes('🕑 0:34'));
  assert(!text.includes('⭐'));
});
void test('hint bulbs precede the revealed pipe, and any hint removes the star', () => {
  const text = buildShareResult({ ...result, hints: 2, hintColours: [1, 4] });
  assert.deepEqual(text.split('\n').slice(1, 3), ['🔴💡🟡🔵🟣', '💡🟢🟠']);
  assert(!text.includes('⭐'));
  assert.equal(
    text.split('\n').find((line) => line.startsWith('🕑')),
    '🕑 0:42',
  );
  assert.equal(
    buildSharePreview({ ...result, hints: 3, hintColours: [2, 0, 2] }).replaceAll('\n', ''),
    '💡🔴🟡💡💡🔵🟣🟢🟠',
  );
  assert.equal(buildSharePreview({ ...result, hints: 2 }).replaceAll('\n', ''), '💡💡🔴🟡🔵🟣🟢🟠');
});
void test('compact rows contain every pipe and hint, with at most five emojis per line', () => {
  for (const colours of [4, 5, 6, 10, 11, 12, 16])
    for (const hints of [0, 1, 2, 5, 7, 12]) {
      const text = buildShareResult({ ...result, colours, hints, moves: colours + 2 }),
        lines = text.split('\n'),
        body = lines.slice(1, -1).join('');
      assert.equal([...body].filter((c) => circles.has(c)).length, colours);
      assert.equal((body.match(/💡/gu) || []).length, hints);
      for (const c of [...body]) assert(circles.has(c) || c === '💡');
      for (const line of lines)
        assert([...line.matchAll(/\p{Extended_Pictographic}/gu)].length <= 5);
    }
});
void test('perfect, hinted and extra-move outcomes share the correct star rule', () => {
  for (const [moves, hints, star] of [
    [6, 0, true],
    [6, 1, false],
    [9, 0, false],
    [9, 2, false],
  ] as const) {
    const text = buildShareResult({ ...result, moves, hints });
    assert.equal(text.includes('⭐'), star);
    assert.equal((text.match(/💡/gu) || []).length, hints);
    assert(text.split('\n')[0].includes(`${moves}/6`));
  }
});
void test('developer results remain identified without a URL or extra format choices', () => {
  const text = buildShareResult({ ...result, mode: 'dev', level: 9 });
  assert(text.startsWith('Pipes Puzzle Dev #9 6/6'));
  assert(!text.endsWith('\n'));
  assert(text.includes('🔴'));
  assert(!text.includes('day streak'));
});
void test('preview hides the headline and clock and puts the perfect star after the circles', () => {
  assert.equal(buildSharePreview({ ...result, colours: 4, moves: 4 }), '🔴🟡🔵🟣⭐');
  assert.equal(buildSharePreview(result), '🔴🟡🔵🟣🟢\n🟠⭐');
  const preview = buildSharePreview({ ...result, hints: 3 });
  assert(!/Pipes|🕑|0:42|⭐/.test(preview));
  assert(preview.startsWith('💡💡💡'));
  assert.equal(
    shareSummary({ colours: 4, moves: 4, hints: 3 }),
    'You connected 4 pipes 🔵, in 4 moves, and used 3 hints 💡',
  );
  assert.equal(
    shareSummary({ colours: 1, moves: 1, hints: 1 }),
    'You connected 1 pipe 🔵, in 1 move, and used 1 hint 💡',
  );
  assert(shareSummary({ colours: 4, moves: 4, hints: 0 }).includes('4 moves ⭐'));
  assert(!shareSummary({ colours: 4, moves: 5, hints: 0 }).includes('⭐'));
});
