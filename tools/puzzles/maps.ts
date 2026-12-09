import type { AuthoringCatalog } from './types.ts';
import fs from 'node:fs';
import path from 'node:path';
import { generateCatalog } from './generate.ts';
import { auditPuzzle } from './solver.ts';
import { addBridgeLevels, bridgeLimit } from './bridges.ts';
import {
  SIZES,
  PALETTE,
  endpoints,
  validPaths,
  progress,
  noSelfTouch,
} from '../../src/client/ts/engine.ts';

const [command, ...args] = process.argv.slice(2),
  options: Record<string, string> = {};

const help = `Offline Pipes map tools

  npm run maps:generate -- [--sizes 5,6,7,8,9,10] [--count 365]
       [--seed 843612] [--budget 100000] [--reuse src/server/data/puzzles.json]
       [--output src/server/data/puzzles.json]
  npm run maps:validate -- [--input src/server/data/puzzles.json] [--budget 500000]
  npm run maps:bridges -- [--input src/server/data/puzzles.json] [--output src/server/data/puzzles.json]
       [--budget 100000] [--every 3]

Generation writes static maps containing endpoint pairs, complete per-pipe
hints, and audit results. It never runs in the browser or on a hosted server.
Validation exhaustively checks every simple route permitted by the client:
exactly one way to join every pair, and that way must fill all cells. A second
full routing, any routing with gaps, or an exhausted search budget rejects
the map. No file is written until all requested maps pass.
`;
if (!command || command === '--help' || command === 'help') {
  console.log(help);
  process.exit(0);
}
for (let i = 0; i < args.length; i += 2) {
  if (!args[i].startsWith('--') || !args[i + 1])
    throw Error('Options need --name value. Use --help.');
  options[args[i].slice(2)] = args[i + 1];
}
const positive = (key: string, fallback: number) => {
  const n = Number(options[key] ?? fallback);
  if (!Number.isInteger(n) || n < 1) throw Error(`Invalid --${key}`);
  return n;
};

function read(file: string): AuthoringCatalog {
  return JSON.parse(fs.readFileSync(path.resolve(file), 'utf8')) as AuthoringCatalog;
}

if (command === 'generate') {
  const sizes = (options.sizes || SIZES.join(',')).split(',').map(Number);
  if (
    !sizes.length ||
    sizes.some((n) => !SIZES.includes(n)) ||
    new Set(sizes).size !== sizes.length
  )
    throw Error('Sizes must be distinct integers from 5 to 10.');
  generateCatalog({
    sizes,
    count: positive('count', 365),
    seed: positive('seed', 843612),
    budget: positive('budget', 100000),
    output: options.output || 'src/server/data/puzzles.json',
    reuse: options.reuse ? read(options.reuse) : null,
  });
} else if (command === 'bridges') {
  const catalog = addBridgeLevels(read(options.input || 'src/server/data/puzzles.json'), {
    budget: positive('budget', 100000),
    every: positive('every', 3),
  });

  const output = path.resolve(options.output || 'src/server/data/puzzles.json');
  fs.writeFileSync(output + '.tmp', JSON.stringify(catalog));
  fs.renameSync(output + '.tmp', output);
} else if (command === 'validate') {
  const catalog = read(options.input || 'src/server/data/puzzles.json');

  let count = 0;
  for (const [key, entries] of Object.entries(catalog.boards)) {
    const size = Number(key);
    if (!SIZES.includes(size) || !Array.isArray(entries) || !entries.length)
      throw Error(`Invalid size ${key}`);
    for (const [index, entry] of entries.entries()) {
      const hints = entry.hints || entry,
        pairs = endpoints(hints),
        bridges = entry.bridges || [];

      const identity = `${size}x${size} level ${index + 1}`;
      if (
        bridges.length > bridgeLimit(size) ||
        new Set(bridges.map((b) => b.cell)).size !== bridges.length ||
        bridges.some(
          (b) =>
            !Number.isInteger(b.cell) ||
            b.cell < size ||
            b.cell >= size * (size - 1) ||
            b.cell % size === 0 ||
            b.cell % size === size - 1 ||
            !['h', 'v'].includes(b.over),
        )
      )
        throw Error(`${identity}: invalid bridges`);
      if (
        hints.length > PALETTE.length ||
        !validPaths(hints, pairs, size, bridges) ||
        !progress(hints, pairs, size, bridges).won ||
        hints.some((p) => !noSelfTouch(p, size, bridges))
      )
        throw Error(`${identity}: invalid designed cover/hints`);
      if (entry.nodes && JSON.stringify(entry.nodes) !== JSON.stringify(pairs))
        throw Error(`${identity}: nodes do not match hints`);
      const audit = auditPuzzle(hints, size, { limit: positive('budget', 500000), bridges });
      if (!audit.unique)
        throw Error(
          `${identity}: rejected (${audit.full} full, ${audit.gapped} gapped, budget exhausted: ${audit.aborted})`,
        );
      count++;
    }
    console.log(`${size}x${size}: ${entries.length} maps validated`);
  }
  console.log(`${count} maps passed strict validation.`);
} else throw Error(`Unknown command ${command}. Use --help.`);
