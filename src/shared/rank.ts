import type { Bin } from './types.ts';

export function rank(bins: Bin[], value: number) {
  const total = bins.reduce((s, b) => s + b.count, 0),
    better = bins.filter((b) => b.value < value).reduce((s, b) => s + b.count, 0),
    tied = bins.filter((b) => b.value === value).reduce((sum, b) => sum + b.count, 0),
    worse = total - better - tied;
  return {
    rank: better + 1,
    tied,
    total,
    betterThanPercent: total > 1 ? Math.round((worse / (total - 1)) * 1000) / 10 : null,
  };
}
