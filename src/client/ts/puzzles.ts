import type { DailyPuzzleResponse } from '../../shared/types.ts';
import { dayKey, endpoints, validPaths, progress } from './engine.ts';

const cacheKey = 'pipes:current-puzzle';

function valid(value: DailyPuzzleResponse, date: string): boolean {
  const p = value?.puzzle;
  return (
    !!p &&
    p.mode === 'daily' &&
    p.key === date &&
    value.date === date &&
    p.size >= 5 &&
    p.size <= 10 &&
    Number.isInteger(p.size) &&
    p.size === value.size &&
    p.revision === value.revision &&
    Array.isArray(p.solution) &&
    p.solution.length === value.colours &&
    p.solution.every((route) => Array.isArray(route) && route.length >= 2) &&
    JSON.stringify(endpoints(p.solution)) === JSON.stringify(value.nodes) &&
    JSON.stringify(p.bridges) === JSON.stringify(value.bridges) &&
    validPaths(p.solution, value.nodes, p.size, p.bridges) &&
    progress(p.solution, value.nodes, p.size, p.bridges).won
  );
}

export async function fetchDailyPuzzle(): Promise<DailyPuzzleResponse> {
  const date = dayKey();
  try {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

    const response = await fetch('/api/puzzles/today?timeZone=' + encodeURIComponent(timeZone), {
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw Error('Unable to load puzzle');
    const value = (await response.json()) as DailyPuzzleResponse;
    if (!valid(value, date)) throw Error('Invalid puzzle response');
    try {
      localStorage.setItem(cacheKey, JSON.stringify(value));
    } catch {}
    return value;
  } catch (error) {
    try {
      const saved = JSON.parse(localStorage.getItem(cacheKey) || 'null') as DailyPuzzleResponse;
      if (valid(saved, date)) return saved;
    } catch {}
    throw error;
  }
}
