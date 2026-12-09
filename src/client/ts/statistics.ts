import type { Bin, Rank, ChartState, Comparison } from '../../shared/types.ts';

const clock = (v: number) => `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;

const niceStep = (value: number) => {
  if (value <= 1) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 5, 10].find((n) => n * power >= value)! * power;
};

const escape = (value: unknown) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

export function withinThreeSD(bins: Bin[]) {
  // Counts represent players, so weight each score rather than each distinct bin.
  let n = 0,
    mean = 0,
    m2 = 0;
  for (const { value, count } of bins) {
    const next = n + count,
      delta = value - mean;
    mean += (delta * count) / next;
    m2 += (delta * delta * n * count) / next;
    n = next;
  }
  const radius = n ? 3 * Math.sqrt(m2 / n) : 0,
    tolerance = Number.EPSILON * Math.max(1, Math.abs(mean), radius) * 8;
  return bins.filter((b) => Math.abs(b.value - mean) <= radius + tolerance);
}

export function histogram({
  metric,
  colours,
  value,
  bins = [],
  state = 'ready',
  rank = null,
}: {
  metric: string;
  colours: number;
  value: number;
  bins?: Bin[];
  state?: ChartState;
  rank?: Rank | null;
}) {
  bins = withinThreeSD(bins);
  const time = metric === 'time',
    empty = state !== 'ready' || !bins.length;
  if (empty) {
    const message =
      state === 'loading'
        ? 'Loading results…'
        : state === 'offline'
          ? 'No online data'
          : state === 'practice'
            ? 'Daily games only'
            : 'No solves yet';
    return `<svg class="statistics-histogram" viewBox="0 0 240 148" role="img" aria-label="${message}"><text x="120" y="83" text-anchor="middle" class="histogram-empty">${message}</text></svg>`;
  }
  const lo = Math.min(...bins.map((b) => b.value)),
    high = Math.max(...bins.map((b) => b.value)),
    step = Math.max(time ? 5 : 1, niceStep((high - lo + 1) / 12)),
    count = Math.max(6, Math.ceil((high - lo + 1) / step)),
    counts = Array<number>(count).fill(0);
  for (const bin of bins)
    counts[Math.min(count - 1, Math.floor((bin.value - lo) / step))] += bin.count;
  const min = lo - 0.5,
    max = lo + count * step - 0.5,
    yMax = niceStep(Math.max(...counts)),
    x = (v: number) => 30 + ((Math.max(min, Math.min(max, v)) - min) / (max - min)) * 200,
    y = (v: number) => 116 - (v / yMax) * 84,
    w = 200 / count,
    outside = value < lo || value > high,
    marker = x(value < lo ? min : value > high ? max : value),
    label = `${value < lo ? '← ' : ''}YOU · ${time ? clock(value) : value}${value > high ? ' →' : ''}`,
    lw = label.length * 7 + 14,
    lx = Math.max(30, Math.min(230 - lw, marker - lw / 2));

  const ticks = [lo, lo + Math.floor(count / 2) * step, lo + count * step - 1],
    rankText = rank
      ? ` Rank ${rank.rank} of ${rank.total}; ${rank.tied} tied.${rank.betterThanPercent === null ? '' : ` Better than ${rank.betterThanPercent}% of other solves.`}`
      : '';
  return `<svg class="statistics-histogram" viewBox="0 0 240 148" role="img" aria-label="${time ? 'Completion time' : 'Move count'} distribution. Your result: ${time ? clock(value) : value}.${escape(rankText)} Bars show results within three population standard deviations of the mean.${outside ? ' Your result is outside the displayed scores; its marker is at the chart edge.' : ''}">${[0, yMax].map((v) => `<line x1="30" x2="230" y1="${y(v)}" y2="${y(v)}" class="histogram-grid"/><text x="24" y="${y(v) + 4}" text-anchor="end" class="histogram-axis">${v}</text>`).join('')}${counts.map((v, i) => `<rect class="histogram-bar" x="${30 + i * w + 2}" y="${y(v)}" width="${w - 4}" height="${116 - y(v)}" rx="2"><title>${v} solves · ${time ? clock(lo + i * step) : lo + i * step}${step > 1 ? '–' + (time ? clock(lo + (i + 1) * step - 1) : lo + (i + 1) * step - 1) : ''}</title></rect>`).join('')}${ticks.map((v) => `<text x="${x(v)}" y="138" text-anchor="middle" class="histogram-axis">${time ? clock(v) : v}</text>`).join('')}<g><title>${escape(rankText || 'Your locally saved result')}</title><line class="histogram-marker" x1="${marker}" x2="${marker}" y1="29" y2="116"/><rect class="histogram-marker-tag" x="${lx}" y="1" width="${lw}" height="21" rx="7"/><text x="${lx + lw / 2}" y="16" text-anchor="middle" class="histogram-marker-label">${label}</text></g></svg>`;
}

export function resultCharts({
  state = 'loading',
  data,
  own = {},
  ranked = false,
  pending = false,
  firstSolve = false,
}: Partial<Comparison> = {}) {
  const cohort = data?.cohort === 'assisted' ? 'With hints' : 'No hints',
    n = data?.sampleSize || 0;

  const context =
    state === 'ready'
      ? `${cohort} · ${n} ${n === 1 ? 'solve' : 'solves'}`
      : state === 'practice'
        ? 'Practice level'
        : state === 'offline'
          ? pending
            ? 'Result queued for retry'
            : 'Online comparison unavailable'
          : 'Comparing your result';

  const badge =
    state === 'ready'
      ? pending
        ? 'Result queued'
        : firstSolve
          ? 'Your first solve'
          : ranked
            ? 'At page load'
            : 'Local result'
      : state === 'loading'
        ? 'Connecting…'
        : '';

  const retry = state === 'offline' || pending;

  const note = pending
    ? 'This result will be retried when you reconnect.'
    : !ranked
      ? 'This saved result is not included in the online counts.'
      : '';
  return `<div id="leaderboard-charts" class="result-distributions" data-state="${state}"><div class="statistics-context"><span>${context}</span>${retry ? '<button id="leaderboard-retry" class="leaderboard-retry" type="button">Retry</button>' : `<span class="statistics-preview" title="${note}">${badge}</span>`}</div><div class="statistics-charts">${[
    'moves',
    'time',
  ]
    .map((metric) => {
      const key: 'seconds' | 'moves' = metric === 'time' ? 'seconds' : 'moves',
        rank = ranked ? own.ranks?.[key] : null,
        r = rank && rank.total > 1 ? rank : null;
      return `<section class="statistics-chart" data-chart="${metric}" aria-label="${metric === 'moves' ? 'Moves' : 'Time'} chart"><h3>${metric === 'moves' ? 'Moves' : 'Time'}${r ? `<small class="chart-rank" title="Rank ${r.rank} of ${r.total}${r.betterThanPercent === null ? '' : `; better than ${r.betterThanPercent}% of other solves`}">#${r.rank}/${r.total}</small>` : ''}</h3>${histogram({ metric, colours: own.colours || 0, value: own[key] || 0, bins: data?.[key] || [], state, rank: r })}</section>`;
    })
    .join('')}</div></div>`;
}
