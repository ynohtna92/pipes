import type { ShareData } from '../../shared/types.ts';
import { perfectScore } from './engine.ts';

// Unicode has fewer circle colours than our palette; reuse the closest colour
// rather than introducing newer hearts or unsupported square characters.
const EMOJI = [
  '🔴',
  '🟡',
  '🔵',
  '🟣',
  '🟢',
  '🟠',
  '🔴',
  '🔵',
  '⚪',
  '⚫',
  '🔴',
  '🔵',
  '🟢',
  '🟤',
  '⚪',
  '🟣',
];

const rows = (items: string[], width: number) =>
  Array.from({ length: Math.ceil(items.length / width) }, (_, r) =>
    items.slice(r * width, (r + 1) * width).join(''),
  );

export function buildSharePreview({ colours, moves, hints = 0, hintColours = [] }: ShareData) {
  const perfect = perfectScore(moves, colours, true, hints);

  const count = Math.max(0, Math.floor(hints)),
    known = (Array.isArray(hintColours) ? hintColours : [])
      .filter((c) => Number.isInteger(c) && c >= 0 && c < colours)
      .slice(0, count),
    perColour = Array<number>(colours).fill(0);
  for (const colour of known) perColour[colour]++;
  // Older saves only have a hint count; retain those bulbs before the pipe row.
  const items = Array<string>(count - known.length).fill('💡');
  EMOJI.slice(0, colours).forEach((emoji, c) =>
    items.push(...Array<string>(perColour[c]).fill('💡'), emoji),
  );
  return rows([...items, ...(perfect ? ['⭐'] : [])], 5).join('\n');
}

export function buildShareResult(data: ShareData) {
  const { mode = 'daily', number, level, colours, moves, seconds = 0 } = data;

  const header = `Pipes Puzzle ${mode === 'daily' ? '#' + number : 'Dev #' + level} ${moves}/${colours}`;

  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return [header, buildSharePreview(data), `🕑 ${time}`].join('\n');
}

export function shareSummary({ colours, moves, hints = 0 }: ShareData) {
  return `You connected ${colours} ${colours === 1 ? 'pipe' : 'pipes'} 🔵, in ${moves} ${moves === 1 ? 'move' : 'moves'}${perfectScore(moves, colours, true, hints) ? ' ⭐' : ''}, and used ${hints} ${hints === 1 ? 'hint' : 'hints'} 💡`;
}
