import { element as $ } from './dom.ts';
import { fetchDailyPuzzle } from './puzzles.ts';
import type {
  Puzzle,
  DailyPuzzleResponse,
  LevelSummary,
  Pair,
  Paths,
  Point,
  SavedGame,
  LocalStatistics,
  Route,
} from '../../shared/types.ts';
import type { LeaderboardSession } from './leaderboard.ts';

interface Gesture {
  colour: number;
  cell: number;
  staged: Route;
  pending: boolean;
  inputType: string;
  before: SavedGame;
  lastPoint: Point;
  touchPoint: Point;
}
import {
  PALETTE,
  adjacent,
  physicalCell,
  routeCell,
  dayKey,
  nextMidnight,
  endpoints,
  connected,
  progress,
  validPaths,
  step,
  restoreCuts,
  sameRoutes,
  registerMove,
  perfectScore,
  traceCells,
} from './engine.ts';
import { buildShareResult, buildSharePreview, shareSummary } from './share.ts';
import { resultCharts } from './statistics.ts';
import { LeaderboardClient } from './leaderboard.ts';
import { recordDailyGame, gameTotals, recoverDailyGames } from './game-statistics.ts';

const board = $('board');

const clone = <T>(x: T): T => structuredClone(x);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') document.documentElement.dataset.focusMode = 'keyboard';
});
document.addEventListener('pointerdown', () => {
  document.documentElement.dataset.focusMode = 'pointer';
});
const read = <T>(key: string, fallback: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(key) || 'null') as T) ?? fallback;
  } catch {
    return fallback;
  }
};

let storageOK = true,
  toastTimer: ReturnType<typeof setTimeout> | undefined,
  resultTimer: ReturnType<typeof setTimeout> | undefined,
  dailyResponse: DailyPuzzleResponse,
  puzzle: Puzzle,
  ends: Pair[] = [],
  paths: Paths = [],
  history: SavedGame[] = [],
  gesture: Gesture | null = null;

let size = 6,
  focus = 0,
  keyboard = false,
  seconds = 0,
  moves = 0,
  lastColour: number | null = null,
  hints = 0,
  hintColours: number[] = [],
  started = false,
  won = false,
  revealed = false;

let stats = read<LocalStatistics>('daily-flow:stats', {
    wins: {},
    games: {},
    perfects: {},
    unassisted: {},
  }),
  lastTick = performance.now(),
  clockRemainder = 0;

let leaderboardSession: LeaderboardSession | null = null,
  chartRequest = 0;

const leaderboard = new LeaderboardClient({
  onChange: (key) => {
    if (leaderboardSession?.key === key) void refreshLeaderboardCharts();
  },
});

function restoreGameStatistics() {
  const savedGames: { key: string; state: SavedGame | null }[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)!;
      if (key.startsWith('pipes:') && key.includes(':daily:'))
        savedGames.push({ key, state: read<SavedGame | null>(key, null) });
    }
  } catch {}
  stats.games = recoverDailyGames({ games: stats.games, wins: stats.wins, savedGames });
}

function recordGame(completed = false) {
  if (puzzle?.mode === 'daily' && !revealed) void leaderboardSession?.start();
  if (
    puzzle?.mode === 'daily' &&
    !revealed &&
    recordDailyGame(stats.games, `${puzzle.key}:${size}`, completed)
  )
    write('daily-flow:stats', stats);
}

function restorePerfectScores() {
  if (!stats.perfects || typeof stats.perfects !== 'object' || Array.isArray(stats.perfects))
    stats.perfects = {};
  if (!stats.unassisted || typeof stats.unassisted !== 'object' || Array.isArray(stats.unassisted))
    stats.unassisted = {};
  // Recover proven perfect finishes from existing saved daily boards.
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)!,
        match = key.match(/^pipes:.*:daily:(5|6|7|8|9|10):(\d{4}-\d{2}-\d{2})$/);
      if (!match) continue;
      const saved = read<SavedGame | null>(key, null);
      if (
        saved?.won &&
        !saved.revealed &&
        Array.isArray(saved.paths) &&
        perfectScore(saved.moves, saved.paths.length, true, saved.hints || 0)
      )
        stats.perfects[`${match[2]}:${match[1]}`] = true;
      if (saved?.won && !saved.revealed && !(saved.hints || 0))
        stats.unassisted[`${match[2]}:${match[1]}`] = true;
    }
  } catch {}
  for (const [date, win] of Object.entries(stats.wins))
    for (const [boardSize, result] of Object.entries(win?.boards || {}))
      if (!(result.hints || 0)) stats.unassisted[`${date}:${boardSize}`] = true;
  for (const key of Object.keys(stats.perfects)) stats.unassisted[key] = true;
  write('daily-flow:stats', stats);
}

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)'),
  endpointAnimations = new Map<SVGElement, Animation>();

let completionAnimations: Animation[] = [],
  completionRun = 0,
  celebrating = false;

function cancelCompletion() {
  completionRun++;
  celebrating = false;
  for (const animation of completionAnimations) animation.cancel();
  completionAnimations = [];
  board.querySelector<SVGElement>('[data-layer="success"]')?.replaceChildren();
}

function mountPerfectStar() {
  if (!perfectScore(moves, colours(), won, hints) || revealed) return null;
  const layer = board.querySelector<SVGElement>('[data-layer="success"]'),
    points = Array.from({ length: 10 }, (_, i) => {
      const angle = ((i * 36 - 90) * Math.PI) / 180,
        r = i % 2 ? 44 : 100;
      return `${Math.cos(angle) * r},${Math.sin(angle) * r}`;
    }).join(' ');
  if (!layer) return null;
  layer.innerHTML = `<g transform="translate(${size * 50} ${size * 50}) scale(${size * 0.27})"><g class="perfect-star"><polygon points="${points}" fill="#f7dc70" stroke="none"/></g></g>`;
  return layer.querySelector<SVGElement>('.perfect-star');
}

function playCompletion() {
  cancelCompletion();
  clearTimeout(resultTimer);
  if (reducedMotion.matches) {
    const star = mountPerfectStar();
    if (star) star.style.opacity = '.55';
    resultTimer = setTimeout(showResults, 500);
    return;
  }
  celebrating = true;
  const run = completionRun;
  render();
  const start = document.timeline.currentTime as number,
    completionStarted = performance.now();
  paths.forEach((path, colour) => {
    // The first point reached by the diagonal wave triggers this whole pipe.
    const hit = Math.min(...path.map((v) => (base(v) % size) + Math.floor(base(v) / size))),
      delay = (hit / (2 * (size - 1))) * 750;
    board
      .querySelectorAll(`.pipe-stroke[data-colour="${colour}"],.endpoint[data-colour="${colour}"]`)
      .forEach((piece) => {
        const width = Number(piece.getAttribute('stroke-width'));

        const frames = piece.classList.contains('endpoint')
          ? [
              { transform: 'scale(1)' },
              { transform: 'scale(1.5)', offset: 0.5 },
              { transform: 'scale(1)' },
            ]
          : [
              { strokeWidth: `${width}px` },
              { strokeWidth: `${width * 1.5}px`, offset: 0.5 },
              { strokeWidth: `${width}px` },
            ];

        const animation = piece.animate(frames, {
          duration: 750,
          delay,
          iterations: 1,
          easing: 'ease-in-out',
        });
        animation.startTime = start;
        completionAnimations.push(animation);
      });
  });
  const star = mountPerfectStar();
  if (star) {
    const animation = star.animate(
      [
        { opacity: 0, transform: 'scale(.55) rotate(-14deg)' },
        { opacity: 0.65, transform: 'scale(1.08) rotate(2deg)', offset: 0.4 },
        { opacity: 0.55, transform: 'scale(1) rotate(0deg)', offset: 0.72 },
        { opacity: 0, transform: 'scale(1.1) rotate(0deg)' },
      ],
      { duration: 900, delay: 80, iterations: 1, easing: 'ease-in-out' },
    );
    animation.startTime = start;
    completionAnimations.push(animation);
  }
  Promise.all(completionAnimations.map((animation) => animation.finished))
    .then(() => {
      if (run !== completionRun) return;
      // Keep the animation window identical even when every pipe is hit early.
      resultTimer = setTimeout(
        () => {
          if (run !== completionRun) return;
          cancelCompletion();
          render();
          showResults();
        },
        Math.max(0, 1500 - (performance.now() - completionStarted)) + 500,
      );
    })
    .catch(() => {});
}

function clearEndpointAnimations() {
  for (const animation of endpointAnimations.values()) animation.cancel();
  endpointAnimations.clear();
}

function pulseEndpoints() {
  clearEndpointAnimations();
  if (reducedMotion.matches) return;
  board.querySelectorAll<SVGElement>('.endpoint.active-empty').forEach((dot) => {
    const animation = dot.animate(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(1.24)' },
        { transform: 'scale(1)' },
        { transform: 'scale(1.18)' },
        { transform: 'scale(1)' },
      ],
      { duration: 1000, easing: 'ease-in-out' },
    );
    endpointAnimations.set(dot, animation);
    animation.onfinish = () => {
      if (endpointAnimations.get(dot) === animation) endpointAnimations.delete(dot);
    };
  });
}

let statsFrame: number | null = null;

function animateStats() {
  if (statsFrame !== null) cancelAnimationFrame(statsFrame);
  const bars = [...$('stats').querySelectorAll('.stats-bar')],
    heights = [6, 16, 11];

  const paint = (progress: number) => {
    const wave = Math.sin(Math.PI * progress),
      offsets = [(heights[1] - heights[0]) * wave, -4 * wave, -3 * wave];
    bars.forEach((bar, i) => {
      const height = Math.round(heights[i] + offsets[i]);
      bar.setAttribute('height', String(height));
      bar.setAttribute('y', String(20 - height));
    });
  };
  paint(0);
  statsFrame = null;
  if (reducedMotion.matches) return;
  const start = performance.now();

  const frame = (now: number) => {
    const progress = Math.max(0, Math.min(1, (now - start) / 1000));
    paint(progress);
    if (progress < 1) statsFrame = requestAnimationFrame(frame);
    else statsFrame = null;
  };
  statsFrame = requestAnimationFrame(frame);
}

$('stats').addEventListener('pointerenter', (e) => {
  if (e.pointerType !== 'touch') animateStats();
});
const write = (key: string, val: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    if (storageOK) {
      storageOK = false;
      toast('Storage is unavailable. Keep this tab open to retain progress.');
    }
  }
};

const readyControls = [
  ...(__DEV_TOOLS__
    ? ([
        'dev-size',
        'dev-level',
        'dev-pipes',
        'dev-bridges',
        'dev-load',
        'dev-prev',
        'dev-next',
        'dev-reset',
        'dev-solve',
        'dev-daily',
      ] as const)
    : []),
  'help',
  'stats',
  'hint',
  'reset',
  'undo',
] as const;
for (const id of readyControls) $(id).disabled = true;
const format = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

const total = () => size * size,
  colours = () => ends.length;

const stateKey = () => `pipes:${puzzle.revision}:${puzzle.mode}:${size}:${puzzle.key}`;

const base = (v: number) => physicalCell(v, size),
  crossings = () => puzzle?.bridges || [];

const cx = (v: number) => (base(v) % size) * 100 + 50,
  cy = (v: number) => Math.floor(base(v) / size) * 100 + 50;

const bridgeSurface = 'M-49 -23 Q0 -32 49 -23 L49 23 Q0 32 -49 23 Z';

function bridgeDeck(vertical = false, transparent = false) {
  return `<g class="bridge-deck" transform="rotate(${vertical ? 90 : 0})">${transparent ? '' : `<path d="${bridgeSurface}" fill="#264e46" stroke="none"/>`}<path d="M-49 -23 Q0 -32 49 -23 M-49 23 Q0 32 49 23" fill="none" stroke="#97b6a0" stroke-width="3" stroke-linecap="round"/></g>`;
}

const snapshot = () => ({
  paths: clone(paths),
  moves,
  lastColour,
  hints,
  hintColours: hintColours.slice(),
  started,
  revealed,
});

const boardSlot = document.querySelector<HTMLElement>('.board-slot')!;

function fitBoard() {
  const bounds = boardSlot.getBoundingClientRect();
  document
    .querySelector<HTMLElement>('.game')!
    .style.setProperty(
      '--board-size',
      `${Math.max(0, Math.floor(Math.min(bounds.width, bounds.height - 34)))}px`,
    );
}

new ResizeObserver(fitBoard).observe(boardSlot);
fitBoard();

function save() {
  if (puzzle)
    write(stateKey(), { ...(gesture ? gesture.before : snapshot()), started, seconds, won });
}

function status(text: string) {
  $('status').textContent = text;
}

function toast(text: string) {
  const message = $('toast');
  message.textContent = text;
  if (message.matches(':popover-open')) message.hidePopover();
  message.showPopover();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => message.hidePopover(), 3500);
}

function pushHistory(state: SavedGame) {
  history.push(state);
  if (history.length > 100) history.shift();
}

function restore(state: SavedGame, { preserveMoves = false } = {}) {
  paths = clone(state.paths);
  if (!preserveMoves) {
    moves = state.moves;
    lastColour = state.lastColour;
    started = state.started;
    hints = state.hints;
    hintColours = (state.hintColours || []).slice();
  }
  revealed = !!state.revealed;
}

function renderTouchHead() {
  let cursor = $('touch-cursor');
  if (gesture?.inputType !== 'touch') {
    cursor?.remove();
    return;
  }
  if (!cursor) {
    cursor = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    cursor.id = 'touch-cursor';
    cursor.setAttribute('aria-hidden', 'true');
    cursor.innerHTML = '<circle class="touch-head" cx="0" cy="0" r="90"/>';
    document.body.append(cursor);
  }
  const dot = cursor.firstElementChild!,
    point = gesture.touchPoint,
    bounds = board.getBoundingClientRect();
  dot.setAttribute(
    'transform',
    `translate(${bounds.left + (point.x * bounds.width) / size} ${bounds.top + (point.y * bounds.height) / size}) scale(${bounds.width / (size * 100)})`,
  );
  dot.setAttribute('fill', PALETTE[gesture.colour].hex);
}

function render() {
  if (!puzzle) return;
  if (!board.querySelector<SVGElement>('[data-layer="grid"]')) {
    let grid = '',
      dots = '';
    for (let r = 0; r < size; r++)
      for (let c = 0; c < size; c++)
        grid += `<rect x="${c * 100 + 3}" y="${r * 100 + 3}" width="94" height="94" rx="5" fill="#1b423b"/>`;
    ends.forEach((pair, c) =>
      pair.forEach((v) => {
        const paint = PALETTE[c];
        dots += `<circle class="endpoint" data-colour="${c}" data-cell="${v}" cx="${cx(v)}" cy="${cy(v)}" r="28" fill="${paint.hex}" ${paint.outline ? `stroke="${paint.outline}" stroke-width="3"` : ''}/>`;
      }),
    );
    // Keep endpoint nodes mounted so grow/shrink transitions survive pointer moves.
    board.innerHTML = `<g data-layer="grid">${grid}</g><g data-layer="pipes"></g><g data-layer="bridges"></g><g data-layer="ends">${dots}</g><g data-layer="head"></g><g data-layer="success" pointer-events="none" aria-hidden="true"></g><g data-layer="focus"></g>`;
  }
  let svg = '';
  paths.forEach((p, c) => {
    if (p.length < 2) return;
    const paint = PALETTE[c];

    const stroke = (d: string) =>
      `${paint.outline ? `<path class="pipe-stroke" data-colour="${c}" d="${d}" stroke="${paint.outline}" stroke-width="36" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` : ''}<path class="pipe-stroke" data-colour="${c}" d="${d}" stroke="${paint.hex}" stroke-width="30" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    svg += stroke(p.map((v, i) => `${i ? 'L' : 'M'}${cx(v)} ${cy(v)}`).join(' '));
  });
  board.querySelector<SVGElement>('[data-layer="pipes"]')!.innerHTML = svg;
  board.querySelector<SVGElement>('[data-layer="bridges"]')!.innerHTML = crossings()
    .map((b) => {
      const slot = b.cell + (b.over === 'v' ? total() : 0),
        colour = paths.findIndex((p) => p.includes(slot)),
        path = paths[colour],
        i = path?.indexOf(slot),
        vertical = b.over === 'v';

      let pipe = '';
      if (colour >= 0) {
        const neighbours = [path[i - 1], path[i + 1]].filter((v) => v !== undefined);
        pipe = neighbours
          .map((v) => {
            const sign = Math.sign(vertical ? cy(v) - cy(slot) : cx(v) - cx(slot));
            return `<path class="pipe-stroke" data-colour="${colour}" d="M0 0 L${vertical ? 0 : sign * 50} ${vertical ? sign * 50 : 0}" stroke="${PALETTE[colour].hex}" stroke-width="30" stroke-linecap="round"/>`;
          })
          .join('');
      }
      return `<g class="bridge" data-cell="${b.cell}" data-over="${b.over}" transform="translate(${cx(b.cell)} ${cy(b.cell)})"><title>Bridge: ${vertical ? 'vertical' : 'horizontal'} overpass, ${vertical ? 'horizontal' : 'vertical'} tunnel. Fill both straight lanes.</title>${bridgeDeck(vertical)}${pipe}</g>`;
    })
    .join('');
  board.querySelectorAll<SVGElement>('.endpoint').forEach((dot) => {
    const c = Number(dot.dataset.colour),
      v = Number(dot.dataset.cell);

    const path = paths[c],
      hasStem = path.length > 1 && (path[0] === v || path.at(-1)! === v);
    if (hasStem && endpointAnimations.has(dot)) {
      endpointAnimations.get(dot)!.cancel();
      endpointAnimations.delete(dot);
    }
    dot.classList.toggle('active-empty', !!gesture && gesture.colour === c && !hasStem);
  });
  renderTouchHead();
  board.querySelector<SVGElement>('[data-layer="focus"]')!.innerHTML =
    keyboard && !won
      ? `<rect x="${(focus % size) * 100 + 9}" y="${Math.floor(focus / size) * 100 + 9}" width="82" height="82" rx="8" fill="none" stroke="#f4f8dd" stroke-width="3" stroke-dasharray="7 5"/>`
      : '';
  const p = progress(paths, ends, size, crossings()),
    perfect = perfectScore(moves, colours(), won, hints) && !revealed;
  $('fill').textContent = Math.round(p.percent) + '%';
  $('progress').style.width = p.percent + '%';
  $('flow-count').innerHTML =
    ends
      .map(
        (_, c) =>
          `<i style="--dot:${PALETTE[c].hex};--edge:${c === 8 ? '#9da99a' : PALETTE[c].hex}" class="${connected(paths[c], ends[c]) ? 'done' : ''}" title="${PALETTE[c].name}"></i>`,
      )
      .join('') + `<small>${p.count}/${colours()}</small>`;
  $('flow-count').setAttribute('aria-label', `${p.count} of ${colours()} pairs connected`);
  $('moves').textContent = String(moves);
  $('score-badge').classList.toggle('hidden', !perfect);
  $('undo').disabled = !history.length || won;
  $('reset').disabled = won || !started;
  $('hint').disabled = won;
  board.setAttribute('aria-disabled', String(won));
  board.tabIndex = won ? -1 : 0;
  document.querySelector<HTMLElement>('.game')!.dataset.complete = String(won);
  $('view-result').classList.toggle('hidden', !won || revealed || celebrating);
  $('timer').textContent = format(seconds);
  if (p.won && !won && !gesture) complete();
}

function begin(cell: number, inputType = 'keyboard', point: Point | null = null) {
  if (won) return;
  const bridge = crossings().find((b) => b.cell === cell);
  if (bridge) {
    const dx = point ? Math.abs(point.x - ((cell % size) + 0.5)) : 0,
      dy = point ? Math.abs(point.y - (Math.floor(cell / size) + 0.5)) : 0,
      vertical = Math.abs(dx - dy) < 0.12 ? bridge.over === 'v' : dy > dx,
      preferred = cell + (vertical ? total() : 0),
      other = cell + (vertical ? 0 : total());
    cell = paths.some((p) => p.includes(preferred)) ? preferred : other;
  }
  let colour = ends.findIndex((p) => p.includes(cell));

  const isEndpoint = colour >= 0;
  if (colour < 0) colour = paths.findIndex((p) => p.includes(cell));
  if (colour < 0) return;
  const before = snapshot();

  let staged = [cell];

  const path = paths[colour];
  if (!isEndpoint) {
    const i = path.indexOf(cell);
    // A finished pipe can be edited from the nearer of its two ends.
    staged =
      connected(path, ends[colour]) && i >= (path.length - 1) / 2
        ? path.slice(i).reverse()
        : path.slice(0, i + 1);
  }
  if (isEndpoint) {
    // Reset both sides immediately, even for a click without a subsequent drag.
    paths[colour] = [cell];
    won = false;
    revealed = false;
    clearTimeout(resultTimer);
    document.querySelector<HTMLElement>('.board-wrap')!.classList.remove('success-board');
    if (!sameRoutes(paths, before.paths)) {
      started = true;
      recordGame();
    }
  }
  const origin = { x: (base(cell) % size) + 0.5, y: Math.floor(base(cell) / size) + 0.5 };
  gesture = {
    colour,
    cell,
    staged,
    pending: !isEndpoint,
    inputType,
    before,
    lastPoint: origin,
    touchPoint: point || origin,
  };
  status(`Drawing ${PALETTE[colour].name}. Drag to its matching dot.`);
  render();
  pulseEndpoints();
}

function advance(cell: number) {
  if (!gesture || won) return false;
  const g = gesture,
    c = g.colour,
    candidate = clone(paths);
  if (g.pending) candidate[c] = g.staged.slice();
  if (
    !step(candidate, ends, c, cell, size, __DEV_TOOLS__ ? $('cutting').checked : true, crossings())
  )
    return false;
  restoreCuts(candidate, g.before.paths, c, ends);
  const cut = candidate.some(
    (path, k) => k !== c && paths[k].length > 1 && path.length < paths[k].length,
  );
  if (cut && g.inputType === 'touch') {
    try {
      navigator.vibrate?.(20);
    } catch {}
  }
  paths = candidate;
  g.pending = false;
  started = true;
  recordGame();
  return true;
}

function finish() {
  if (!gesture) return;
  const g = gesture;

  const changed = !g.pending && !sameRoutes(paths, g.before.paths);
  if (changed) {
    pushHistory(g.before);
    const score = registerMove(g.before, g.colour);
    moves = score.moves;
    lastColour = score.lastColour;
  } else restore(g.before);
  gesture = null;
  save();
  render();
  if (!won)
    status(
      `${progress(paths, ends, size, crossings()).count} of ${colours()} pairs connected. Drag through a pipe to cut it.`,
    );
}

function pointerPosition(e: PointerEvent) {
  const r = board.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * size, y: ((e.clientY - r.top) / r.height) * size };
}

const clampPoint = (point: Point) => ({
  x: Math.max(0.001, Math.min(size - 0.001, point.x)),
  y: Math.max(0.001, Math.min(size - 0.001, point.y)),
});

function pointerPoint(e: PointerEvent) {
  return clampPoint(pointerPosition(e));
}

function trackPointer(e: PointerEvent, force = false) {
  if (!gesture || keyboard || won) return;
  const position = pointerPosition(e),
    point = clampPoint(position),
    g = gesture;
  if (g.inputType === 'touch') {
    g.touchPoint = position;
    renderTouchHead();
  }
  // A release at the same position must not undo an endpoint snap by
  // interpreting its unchanged hit cell as a new retracing gesture.
  if (Math.abs(point.x - g.lastPoint.x) < 0.001 && Math.abs(point.y - g.lastPoint.y) < 0.001)
    return;
  const head = base(g.pending ? g.cell : paths[g.colour].at(-1)!),
    target = Math.floor(point.y) * size + Math.floor(point.x);

  const current = g.pending ? g.staged : paths[g.colour];
  // Keep a snapped connection through small boundary wobbles. Releasing it
  // takes a clearer retreat than acquiring it, so nearby samples cannot
  // alternate between snapping and backtracking.
  if (
    !g.pending &&
    (!__DEV_TOOLS__ || $('snapping').checked) &&
    connected(current, ends[g.colour]) &&
    Math.hypot(point.x - ((head % size) + 0.5), point.y - (Math.floor(head / size) + 0.5)) < 0.85
  ) {
    g.lastPoint = point;
    return;
  }
  const targetSlot =
    current.find((v) => base(v) === target) ??
    routeCell(current.at(-1)!, target, size, crossings());
  if (target !== head && current.includes(targetSlot)) {
    advance(targetSlot);
    g.lastPoint = point;
    render();
    return;
  }
  // Resist tiny wobbles over a cell boundary while retaining skipped samples.
  if (
    !force &&
    target !== head &&
    adjacent(head, target, size) &&
    Math.max(
      Math.abs(point.x - ((head % size) + 0.5)),
      Math.abs(point.y - (Math.floor(head / size) + 0.5)),
    ) < 0.59
  )
    return;
  let cells = traceCells(g.lastPoint, point, size);
  if (!cells.length && target !== head && adjacent(head, target, size)) cells = [target];
  for (let i = 0; i < cells.length; i++) {
    if (advance(cells[i])) continue;
    // At a sampled diagonal corner, try the other adjacent cell before stopping.
    const tail = base(g.pending ? g.cell : paths[g.colour].at(-1)!),
      next = cells[i + 1];
    if (
      next === undefined ||
      Math.abs((next % size) - (tail % size)) !== 1 ||
      Math.abs(Math.floor(next / size) - Math.floor(tail / size)) !== 1
    )
      break;
    const alternative = tail + next - cells[i];
    if (!advance(alternative) || !advance(next)) break;
    i++;
  }
  if ((!__DEV_TOOLS__ || $('snapping').checked) && !g.pending) {
    const p = paths[g.colour],
      tail = base(p.at(-1)!),
      end = ends[g.colour].find((v) => v !== p[0])!;
    if (
      !connected(p, ends[g.colour]) &&
      adjacent(tail, end, size) &&
      Math.hypot(point.x - ((end % size) + 0.5), point.y - (Math.floor(end / size) + 0.5)) < 0.67
    )
      advance(end);
  }
  if (gesture) gesture.lastPoint = point;
  render();
}

let pointerId: number | null = null;
board.addEventListener('pointerdown', (e) => {
  if (!puzzle || won || e.button !== 0 || pointerId !== null) return;
  e.preventDefault();
  keyboard = false;
  const point = pointerPoint(e),
    cell = Math.floor(point.y) * size + Math.floor(point.x);
  focus = cell;
  board.dataset.input = e.pointerType || 'mouse';
  board.focus({ preventScroll: true });
  begin(cell, e.pointerType || 'mouse', point);
  if (gesture) {
    pointerId = e.pointerId;
    gesture.lastPoint = point;
    board.setPointerCapture(e.pointerId);
  }
});
board.addEventListener('pointermove', (e) => {
  if (e.pointerId !== pointerId) return;
  e.preventDefault();
  const samples = e.getCoalescedEvents?.();
  for (const sample of samples?.length ? samples : [e]) trackPointer(sample);
});
board.addEventListener('pointerup', (e) => {
  if (e.pointerId !== pointerId) return;
  trackPointer(e, true);
  pointerId = null;
  finish();
});

function cancelPointer() {
  pointerId = null;
  finish();
}

board.addEventListener('pointercancel', cancelPointer);
board.addEventListener('lostpointercapture', cancelPointer);
board.addEventListener('keydown', (e) => {
  if (!puzzle || won) return;
  keyboard = true;
  board.dataset.input = 'keyboard';
  const dirs: Record<string, number> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -size,
    ArrowDown: size,
  };
  if (e.key in dirs) {
    e.preventDefault();
    const next = focus + dirs[e.key];
    if (next >= 0 && next < total() && adjacent(focus, next, size)) {
      focus = next;
      if (gesture && advance(focus) && connected(paths[gesture.colour], ends[gesture.colour]))
        finish();
    }
    render();
    announceCell();
  } else if (e.key === ' ' || e.key === 'Enter') {
    e.preventDefault();
    if (won) return;
    if (gesture) finish();
    else begin(focus);
  } else if (e.key === 'Escape') finish();
  else if (e.key.toLowerCase() === 'h') showHelp();
  else if (e.key.toLowerCase() === 'z' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    undo();
  }
});

function announceCell() {
  if (won) return;
  const c = ends.findIndex((p) => p.includes(focus)),
    bridge = crossings().find((b) => b.cell === focus);
  status(
    `Row ${Math.floor(focus / size) + 1}, column ${(focus % size) + 1}. ${bridge ? `Bridge: ${bridge.over === 'h' ? 'horizontal' : 'vertical'} over, straight lanes.` : c >= 0 ? PALETTE[c].name + ' dot.' : paths.some((p) => p.includes(focus)) ? 'Pipe.' : 'Empty.'}${gesture ? ' Drawing.' : ' Space to start.'}`,
  );
}

function undo() {
  finish();
  if (!history.length || won) return;
  restore(history.pop()!, { preserveMoves: true });
  save();
  render();
  status('Last edit undone.');
}

$('undo').onclick = undo;

function modal(html: string, kind = 'standard') {
  finish();
  if ($('modal').open) $('modal').close();
  $('modal').dataset.kind = kind;
  $('modal-body').innerHTML = html;
  $('modal').showModal();
}

$('close-modal').onclick = () => $('modal').close();
$('modal').addEventListener('click', (e) => {
  if (e.target === $('modal')) {
    const r = $('modal').getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      $('modal').close();
  }
});

function showHelp() {
  const icons = {
    join: '<path d="M8 10h17a7 7 0 0 1 7 7v6a7 7 0 0 1-7 7H8" stroke="#7d9f65" stroke-width="5"/><circle cx="8" cy="10" r="5" fill="#7d9f65"/><circle cx="8" cy="30" r="5" fill="#7d9f65"/>',
    edit: '<path d="M7 30h12V11h14" stroke="#7db9d2" stroke-width="5"/><path d="M19 21V11h14" stroke="#7db9d2" stroke-opacity=".35" stroke-width="5" stroke-dasharray="2 6"/><circle cx="7" cy="30" r="5" fill="#7db9d2"/><circle cx="33" cy="11" r="4" fill="#7db9d2" opacity=".4"/>',
    bridge: `<defs><clipPath id="guide-bridge-cell"><rect x="-50" y="-50" width="100" height="100"/></clipPath><mask id="guide-bridge-under" maskUnits="userSpaceOnUse" x="-50" y="-50" width="100" height="100"><rect x="-50" y="-50" width="100" height="100" fill="white"/><path d="${bridgeSurface}" fill="black" stroke="black" stroke-width="3"/></mask></defs><g transform="translate(20 20) scale(.34)"><g clip-path="url(#guide-bridge-cell)"><path d="M0 -50 V50" stroke="#7db9d2" stroke-width="30" mask="url(#guide-bridge-under)"/>${bridgeDeck(false, true)}<path d="M-50 0 H50" stroke="#a7cd8b" stroke-width="30"/></g></g>`,
    cut: '<path d="M6 20h12m8 0h8" stroke="#f18b76" stroke-width="5"/><path d="M22 7v26" stroke="#7db9d2" stroke-width="5"/><circle cx="22" cy="7" r="4" fill="#7db9d2"/>',
    star: '<path d="m20 4 5 10 11 2-8 8 2 12-10-6-10 6 2-12-8-8 11-2Z" fill="#eacb68" stroke="none"/>',
    keys: '<rect x="3" y="9" width="34" height="24" rx="4" stroke="currentColor" stroke-width="1.8"/><path d="M9 16h2m5 0h2m5 0h2m5 0h1M9 22h2m5 0h2m5 0h2m5 0h1M11 28h18" stroke="currentColor" stroke-width="2"/>',
  };

  const cards: { icon: keyof typeof icons; title: string; text: string }[] = [
    {
      icon: 'join',
      title: 'Connect',
      text: 'Connect matching dots with pipes and fill every square.',
    },
    {
      icon: 'edit',
      title: 'Adjust a pipe',
      text: 'Retrace a pipe to shorten it, or select either endpoint to clear it.',
    },
    {
      icon: 'bridge',
      title: 'Bridges',
      text: 'Pass straight over or under a bridge to cross another pipe.',
    },
    {
      icon: 'cut',
      title: 'Reroute',
      text: 'Drawing through another pipe removes its shorter section, keeping the longer section in place.',
    },
    {
      icon: 'star',
      title: 'Perfect score',
      text: 'Solve in one move per colour, without hints, for a perfect score.',
    },
    {
      icon: 'keys',
      title: 'Keyboard',
      text: 'Use arrow keys to navigate. Press Space or Enter to start or finish a pipe, and Ctrl/Cmd+Z to undo.',
    },
  ];

  let page = 0,
    perPage = cards.length;

  function show(focusButton: 'help-back' | 'help-next' | null = null) {
    const pages = Math.ceil(cards.length / perPage),
      single = pages === 1;
    $('modal-body').innerHTML = `<h2>How to play</h2><div class="guide-cards">${cards
      .slice(page * perPage, (page + 1) * perPage)
      .map(
        (card) =>
          `<article class="guide-card"><svg viewBox="0 0 40 40" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[card.icon]}</svg><div><h3>${card.title}</h3><p>${card.text}</p></div></article>`,
      )
      .join(
        '',
      )}</div><p class="guide-note">Undoing or restarting keeps your move and hint counts.</p><div class="help-nav"><button class="secondary ${single ? 'hidden' : ''}" id="help-back" ${page === 0 ? 'disabled' : ''}>Back</button><span class="help-step ${single ? 'hidden' : ''}" aria-live="polite">${page + 1} / ${pages}</span><button class="primary" id="help-next">${page === pages - 1 ? 'Play' : 'Next'}</button></div>`;
    $('help-back').onclick = () => {
      page--;
      show('help-back');
    };
    $('help-next').onclick = () => {
      if (page === pages - 1) $('modal').close();
      else {
        page++;
        show('help-next');
      }
    };
    if (focusButton && document.documentElement.dataset.focusMode === 'keyboard') {
      if ($(focusButton).disabled) $('help-next').focus();
      else $(focusButton).focus();
    }
  }

  function fit() {
    const first = page * perPage;
    page = 0;
    perPage = cards.length;
    show();
    while (perPage > 1 && $('modal').scrollHeight > $('modal').clientHeight + 1) {
      perPage--;
      show();
    }
    perPage = Math.ceil(cards.length / Math.ceil(cards.length / perPage));
    page = Math.min(Math.floor(first / perPage), Math.ceil(cards.length / perPage) - 1);
    show();
  }

  modal('', 'help');
  fit();
  const resize = () => {
    if ($('modal').open && $('modal').dataset.kind === 'help') fit();
  };
  window.addEventListener('resize', resize);
  $('modal').addEventListener('close', () => window.removeEventListener('resize', resize), {
    once: true,
  });
}

$('help').onclick = showHelp;

function resetLevel() {
  cancelCompletion();
  clearTimeout(resultTimer);
  clearEndpointAnimations();
  gesture = null;
  pointerId = null;
  paths = ends.map(() => []);
  history = [];
  seconds = 0;
  clockRemainder = 0;
  lastTick = performance.now();
  started = moves > 0;
  won = false;
  revealed = false;
  document.querySelector<HTMLElement>('.board-wrap')!.classList.remove('success-board');
  save();
  render();
  refreshReturnMessage();
  status('Board reset. Moves and hints kept.');
}

$('reset').onclick = () => {
  modal(
    '<div class="eyebrow">RESTART LEVEL</div><h2>Start again?</h2><p>This clears the board and resets the timer. Your moves and hints stay.</p><button class="primary" id="confirm-reset">Restart this level</button><button class="secondary" id="cancel-reset">Keep playing</button>',
  );
  $('confirm-reset').onclick = () => {
    $('modal').close();
    resetLevel();
  };
  $('cancel-reset').onclick = () => $('modal').close();
};
$('hint').onclick = () => {
  if (won) return;
  modal(
    '<div class="eyebrow">HINT</div><h2>Reveal one pipe?</h2><p>Any pipes in its way will be cleared. This counts as moving that colour, and the hint is included in your result.</p><button class="primary" id="confirm-hint">Reveal a pipe</button><button class="secondary" id="cancel-hint">Keep playing</button>',
  );
  $('confirm-hint').onclick = () => {
    const c = paths.findIndex(
      (p, i) =>
        p.join(',') !== puzzle.solution[i].join(',') &&
        p.slice().reverse().join(',') !== puzzle.solution[i].join(','),
    );
    if (c < 0) return;
    pushHistory(snapshot());
    const solution = puzzle.solution[c];
    paths = paths.map((p, i) =>
      i === c ? solution.slice() : p.some((v) => solution.includes(v)) ? [] : p,
    );
    hints++;
    hintColours.push(c);
    started = true;
    recordGame();
    const score = registerMove({ moves, lastColour }, c);
    moves = score.moves;
    lastColour = score.lastColour;
    $('modal').close();
    render();
    save();
    if (!won) status(`${PALETTE[c].name} revealed.`);
  };
  $('cancel-hint').onclick = () => $('modal').close();
};

function streaks() {
  const keys = Object.keys(stats.wins).sort();

  let best = 0,
    run = 0,
    prev = -Infinity;
  for (const k of keys) {
    const d = Date.parse(k) / 86400000;
    run = d === prev + 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  let now = Date.parse(dayKey()) / 86400000;
  if (!stats.wins[dayKey()]) now--;
  let current = 0;
  while (stats.wins[new Date(now * 86400000).toISOString().slice(0, 10)]) {
    current++;
    now--;
  }
  return { best, current, total: keys.length, perfects: Object.keys(stats.perfects).length };
}

function showStatistics() {
  finish();
  const s = streaks(),
    games = gameTotals(stats.games);
  modal(
    `<div class="statistics-header"><h2>Statistics</h2></div><div class="stat-grid statistics-totals" aria-label="Your saved statistics"><div data-stat="completed"><b>${games.completed}</b><span>Completed</span></div><div data-stat="solved"><b>${games.solved}%</b><span>Solve %</span></div><div data-stat="current"><b>${s.current}</b><span>Current streak</span></div><div data-stat="max"><b>${s.best}</b><span>Max streak</span></div><hr class="statistics-divider"><div class="statistics-achievement" data-stat="perfected"><div class="stat-value"><svg viewBox="0 0 40 40" aria-hidden="true"><path d="m20 4 5 10 11 2-8 8 2 12-10-6-10 6 2-12-8-8 11-2Z" fill="currentColor" stroke="none"/></svg><b>${s.perfects}</b></div><span>Perfected</span></div><div class="statistics-achievement" data-stat="unassisted"><div class="stat-value"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 14c0-3-3-3-3-7a6 6 0 0 1 12 0c0 4-3 4-3 7zM7 17h6"/></svg><b>${Object.keys(stats.unassisted).length}</b></div><span>Solved without hints</span></div></div><p class="statistics-storage-note">Game data saved on this device.</p>`,
    'statistics',
  );
}

$('stats').onclick = showStatistics;

function complete() {
  if (gesture) return;
  won = true;
  pointerId = null;
  clearEndpointAnimations();
  if (puzzle.mode === 'daily') {
    const best = stats.wins[puzzle.key]?.boards || {},
      old = best[size];
    if (
      !old ||
      moves < old.moves ||
      (moves === old.moves &&
        (hints < (old.hints || 0) || (hints === (old.hints || 0) && seconds < old.seconds)))
    )
      best[size] = { seconds, moves, hints, colours: colours() };
    if (perfectScore(moves, colours(), true, hints)) stats.perfects[`${puzzle.key}:${size}`] = true;
    if (hints === 0) stats.unassisted[`${puzzle.key}:${size}`] = true;
    stats.wins[puzzle.key] = { ...(stats.wins[puzzle.key] || {}), boards: best };
    write('daily-flow:stats', stats);
    recordGame(true);
  }
  save();
  status(perfectScore(moves, colours(), true, hints) ? 'Perfect!' : 'All connected.');
  void leaderboardSession?.submit({ moves, seconds, hints, paths: clone(paths) });
  render();
  refreshReturnMessage();
  playCompletion();
}

function showResults() {
  if (celebrating) return;
  clearTimeout(resultTimer);
  if (!won || revealed) return;
  board.querySelector<SVGElement>('[data-layer="success"]')?.replaceChildren();
  const perfect = perfectScore(moves, colours(), won, hints),
    daily = puzzle.mode === 'daily',
    currentStreak = streaks().current;

  const data = {
    mode: puzzle.mode,
    number: puzzle.number,
    level: puzzle.level,
    size,
    colours: colours(),
    moves,
    seconds,
    hints,
    hintColours: hintColours.slice(),
  };
  modal(
    `<div class="result-text"><div class="result-summary"><div class="result-art" aria-hidden="true">${perfect ? '★' : '✳'}</div><div class="eyebrow" style="justify-content:center;margin-top:15px">${daily ? 'PIPES #' + puzzle.number : 'DEVELOPER LEVEL ' + puzzle.level} · ${size} × ${size}</div><h2>${perfect ? 'Perfect pipes!' : 'All connected.'}</h2><div class="result-metrics"><div><strong>${moves}</strong><span>Moves</span></div><div><strong>${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}</strong><span>Time</span></div><div><strong>${hints}</strong><span>Hints</span></div>${daily ? `<div class="result-streak" aria-label="Current streak: ${currentStreak} day${currentStreak === 1 ? '' : 's'}"><strong>${currentStreak}</strong><span>Streak</span></div>` : ''}<button id="result-stats" class="result-stats" aria-label="View statistics" title="View statistics"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button></div></div>${resultCharts(leaderboardSession?.cachedComparison(data) ?? { state: daily ? 'loading' : 'practice', own: data })}<div class="result-share"><pre id="share-preview" class="share-preview" tabindex="0" aria-label="Emoji result"></pre><p id="share-summary" class="share-summary"></p><button class="primary" id="share">Share results</button></div>${daily ? '<p class="key-tip result-next">Next daily puzzle in<br><strong id="countdown" class="countdown"></strong></p>' : ''}</div>`,
    'results',
  );
  const heading = $('modal-body').querySelector('h2')!,
    title = heading.textContent;
  heading.setAttribute('aria-label', title);
  heading.innerHTML = title
    .split(' ')
    .map(
      (word) =>
        `<span class="result-word" aria-hidden="true">${[...word].map((letter) => `<span class="result-letter">${letter}</span>`).join('')}</span>`,
    )
    .join(' ');
  if (!reducedMotion.matches) {
    const start = document.timeline.currentTime as number;
    heading.querySelectorAll('.result-letter').forEach((letter, i) => {
      const animation = letter.animate(
        [
          { transform: 'translateY(0)' },
          { transform: 'translateY(-.28em)', offset: 0.45 },
          { transform: 'translateY(0)' },
        ],
        { duration: 420, delay: i * 40, iterations: 1, easing: 'ease-in-out' },
      );
      animation.startTime = start;
    });
  }
  $('share-preview').textContent = buildSharePreview(data);
  $('share-summary').textContent = shareSummary(data);
  $('result-stats').onclick = showStatistics;
  updateCountdown();
  void refreshLeaderboardCharts();
  $('share').onclick = async () => {
    const message = buildShareResult(data);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text: message });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(message);
      toast('Result copied!');
    } catch {
      let field = $('share-copy-fallback');
      if (!field) {
        field = document.createElement('textarea');
        field.id = 'share-copy-fallback';
        field.className = 'share-copy-fallback';
        field.readOnly = true;
        field.setAttribute('aria-label', 'Full share message');
        $('share').before(field);
      }
      field.value = message;
      field.focus({ preventScroll: true });
      field.select();
      toast('Result selected. Copy it to share.');
    }
  };
}

$('view-result').onclick = showResults;

async function refreshLeaderboardCharts() {
  if (!$('modal').open || $('modal').dataset.kind !== 'results' || !leaderboardSession) return;
  const session = leaderboardSession,
    request = ++chartRequest;

  const view = await session.comparison({ colours: colours(), moves, seconds, hints });
  if (
    request !== chartRequest ||
    session !== leaderboardSession ||
    !$('modal').open ||
    $('modal').dataset.kind !== 'results' ||
    !$('leaderboard-charts')
  )
    return;
  const retryFocused = document.activeElement?.id === 'leaderboard-retry';
  $('leaderboard-charts')!.outerHTML = resultCharts(view);
  if ($('leaderboard-retry')) {
    $('leaderboard-retry')!.onclick = () => {
      void leaderboard.flush();
      void session.retryPreload();
      void refreshLeaderboardCharts();
    };
    if (retryFocused) $('leaderboard-retry')!.focus({ preventScroll: true });
  }
}

function refreshReturnMessage() {
  const message = $('daily-return');
  if (puzzle?.mode !== 'daily') {
    message.replaceChildren();
    return;
  }
  if (won && !revealed) {
    message.innerHTML =
      '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 10 4 4 8-8"/></svg><span>Solved. Next puzzle in <strong id="next-puzzle" class="countdown"></strong></span>';
    updateCountdown();
  } else {
    const current = streaks().current;
    message.innerHTML = current
      ? `<svg viewBox="0 0 20 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3c1 4-2 5-2 8 0 1 1 2 2 2 2 0 3-2 3-4 2 2 3 4 3 6a6 6 0 0 1-12 0c0-4 5-7 6-12Z"/></svg><span>${current}-day streak. Keep it going.</span>`
      : '';
  }
}

function updateCountdown() {
  const counters = [$('countdown'), $('next-puzzle')].filter(
    (counter): counter is HTMLElement => counter !== null,
  );
  if (!counters.length) return;
  const now = new Date(),
    s = Math.max(0, Math.ceil((nextMidnight(now) - now.getTime()) / 1000)),
    text = `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  for (const counter of counters) counter.textContent = text;
}

const developerLevels = new Map<number, LevelSummary[]>();

async function refreshDeveloperOptions() {
  const n = Number($('dev-size').value),
    previous = Number($('dev-pipes').value);
  if (!developerLevels.has(n))
    developerLevels.set(n, await leaderboard.request<LevelSummary[]>('/api/dev/levels?size=' + n));
  if (Number($('dev-size').value) !== n) return;
  const counts = [
    ...new Set(
      developerLevels
        .get(n)!
        .filter((p) => !$('dev-bridges').checked || p.bridges)
        .map((p) => p.colours),
    ),
  ].sort((a, b) => a - b);
  $('dev-pipes').innerHTML =
    '<option value="0">Any</option>' +
    counts.map((c) => `<option value="${c}">${c} pipes</option>`).join('');
  if (counts.includes(previous)) $('dev-pipes').value = String(previous);
  $('dev-level').max = String(developerLevels.get(n)!.length);
}

function matchingLevel(n: number, start: number, direction = 1) {
  const count = Number($('dev-pipes').value),
    list = developerLevels.get(n) || [];
  for (let k = 0; k < list.length; k++) {
    const level = ((((start - 1 + k * direction) % list.length) + list.length) % list.length) + 1,
      entry = list[level - 1];
    if ((!count || entry.colours === count) && (!$('dev-bridges').checked || entry.bridges))
      return level;
  }
  return 1;
}

if (__DEV_TOOLS__) {
  $('dev-size').onchange = () => {
    void refreshDeveloperOptions().catch(() => toast('Unable to load levels.'));
  };
  $('dev-pipes').onchange = () => {
    $('dev-level').value = String(matchingLevel(Number($('dev-size').value), 1));
  };
  $('dev-bridges').onchange = async () => {
    await refreshDeveloperOptions();
    $('dev-pipes').value = '0';
    $('dev-level').value = String(matchingLevel(Number($('dev-size').value), 1));
  };
  $('dev-load').onclick = () => {
    const n = Number($('dev-size').value),
      l = Math.max(
        1,
        Math.min(
          developerLevels.get(n)?.length || 1,
          Math.floor(Number($('dev-level').value) || 1),
        ),
      );
    void loadDeveloperPuzzle(n, matchingLevel(n, l));
  };

  function devStep(direction: number) {
    const n = Number($('dev-size').value),
      start =
        (puzzle.mode === 'dev' && puzzle.size === n
          ? puzzle.level
          : Math.floor(Number($('dev-level').value) || 1)) + direction;
    void loadDeveloperPuzzle(n, matchingLevel(n, start, direction));
  }

  $('dev-prev').onclick = () => devStep(-1);
  $('dev-next').onclick = () => devStep(1);
  $('dev-reset').onclick = resetLevel;
  $('dev-solve').onclick = async () => {
    if (puzzle.mode !== 'dev' && !(await loadDeveloperPuzzle(size, puzzle.level))) return;
    finish();
    cancelCompletion();
    clearTimeout(resultTimer);
    paths = clone(puzzle.solution);
    history = [];
    started = false;
    won = true;
    revealed = true;
    save();
    render();
    status('Solution preview. Reset this level to play it.');
  };
  $('dev-daily').onclick = () => {
    void init();
  };
  $('dev-palette').onclick = () => {
    const panel = document.querySelector<HTMLElement>('.dev-panel')!,
      open = panel.classList.toggle('palette-mode');
    $('dev-palette').textContent = open ? 'Levels' : 'Palette';
    $('dev-palette').setAttribute('aria-pressed', String(open));
  };
  $('dev-close').onclick = () => {
    $('developer').open = false;
    $('developer').querySelector('summary')!.focus();
  };
  document.addEventListener('pointerdown', (e) => {
    if ($('developer').open && e.target instanceof Node && !$('developer').contains(e.target))
      $('developer').open = false;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('developer').open && !$('modal').open) {
      finish();
      $('developer').open = false;
      $('developer').querySelector('summary')!.focus();
    }
  });
  for (const id of ['cutting', 'snapping'] as const) {
    $(id).checked = read<boolean>('pipes:' + id, true) !== false;
    $(id).onchange = () => write('pipes:' + id, $(id).checked);
  }
}

function loadPuzzle(next: Puzzle) {
  finish();
  save();
  cancelCompletion();
  clearTimeout(resultTimer);
  if ($('modal').open) $('modal').close();
  puzzle = next;
  size = puzzle.size;
  ends = endpoints(puzzle.solution);
  paths = ends.map(() => []);
  history = [];
  gesture = null;
  pointerId = null;
  focus = 0;
  keyboard = false;
  seconds = 0;
  moves = 0;
  lastColour = null;
  hints = 0;
  hintColours = [];
  started = false;
  won = false;
  revealed = false;
  clockRemainder = 0;
  lastTick = performance.now();
  const saved = read<SavedGame | null>(stateKey(), null);
  if (
    saved &&
    validPaths(saved.paths, ends, size, crossings()) &&
    Number.isInteger(saved.moves) &&
    saved.moves >= 0
  ) {
    paths = saved.paths;
    moves = saved.moves;
    lastColour =
      typeof saved.lastColour === 'number' &&
      Number.isInteger(saved.lastColour) &&
      saved.lastColour >= 0 &&
      saved.lastColour < colours()
        ? saved.lastColour
        : null;
    hints = Math.max(0, Number(saved.hints) || 0);
    hintColours = (Array.isArray(saved.hintColours) ? saved.hintColours : [])
      .filter((c) => Number.isInteger(c) && c >= 0 && c < colours())
      .slice(0, hints);
    seconds = Math.max(0, Number(saved.seconds) || 0);
    started = !!saved.started;
    won = progress(paths, ends, size, crossings()).won;
    revealed = !!saved.revealed;
  }
  leaderboardSession = leaderboard.session(puzzle, { started, won, revealed });
  if (puzzle.mode === 'daily') {
    const { puzzle: currentPuzzle, ...metadata } = dailyResponse;
    void currentPuzzle;
    leaderboardSession.record.metadata = metadata;
  }
  void leaderboardSession.preload();
  clearEndpointAnimations();
  board.innerHTML = '';
  board.removeAttribute('data-input');
  board.setAttribute('viewBox', `0 0 ${size * 100} ${size * 100}`);
  board.setAttribute(
    'aria-label',
    `Pipes ${size} by ${size} puzzle, ${colours()} colours. Arrow keys select a cell. Space starts a pipe. Enter stops. H opens instructions.`,
  );
  if (__DEV_TOOLS__) {
    $('dev-size').value = String(size);
    void refreshDeveloperOptions().catch(() => toast('Unable to load levels.'));
    $('dev-level').value = String(puzzle.level);
  }
  $('difficulty').textContent =
    `${colours()} pipes${crossings().length ? ` · ${crossings().length} bridge${crossings().length === 1 ? '' : 's'}` : ''}`;
  $('board-dimensions').textContent = `${size}×${size}`;
  $('puzzle-number').textContent =
    puzzle.mode === 'daily' ? `PUZZLE #${puzzle.number}` : `DEV LEVEL ${puzzle.level}`;
  $('puzzle-date').textContent =
    puzzle.mode === 'daily'
      ? new Date(puzzle.key + 'T12:00:00Z').toLocaleDateString('en-AU', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          timeZone: 'UTC',
        })
      : `${size} × ${size} · Practice`;
  if (puzzle.mode === 'daily') $('puzzle-date').dateTime = puzzle.key;
  else $('puzzle-date').removeAttribute('datetime');
  $('intro-rule').textContent = `${colours()} pairs.`;
  for (const id of ['puzzle-date', 'intro-rule'] as const) {
    $(id).classList.remove('loading-skeleton');
    $(id).removeAttribute('aria-hidden');
  }
  if (__DEV_TOOLS__) {
    $('dev-note').textContent =
      puzzle.mode === 'dev'
        ? `Testing ${size} × ${size}, level ${puzzle.level} of ${developerLevels.get(size)?.length ?? '?'}. Daily stats are unchanged.`
        : 'Test levels without changing your daily streak.';
    $('palette').innerHTML = PALETTE.map(
      (p, i) =>
        `<span class="palette-colour ${i < colours() ? 'in-use' : ''}" title="${p.name}${i < colours() ? ' · in this level' : ''}"><i style="background:${p.hex};border-color:${i === 8 ? '#9da99a' : p.outline || p.hex}"></i>${p.name}</span>`,
    ).join('');
  }
  $('loading').classList.add('hidden');
  document.querySelector<HTMLElement>('.board-wrap')!.classList.remove('success-board');
  render();
  status(
    revealed
      ? 'Solution preview. Reset this level to play it.'
      : won
        ? 'Level completed.'
        : 'Start at a dot. Drag to its matching colour.',
  );
  fitBoard();
  refreshReturnMessage();
}

function refreshDaily() {
  if (puzzle?.mode === 'daily' && dayKey() !== puzzle.key) void init();
}

setInterval(() => {
  const now = performance.now();
  refreshDaily();
  if (started && !won && !document.hidden && !$('modal').open) {
    clockRemainder += Math.min(2000, now - lastTick);
    seconds += Math.floor(clockRemainder / 1000);
    clockRemainder %= 1000;
    $('timer').textContent = format(seconds);
  }
  lastTick = now;
  updateCountdown();
  if (started && !won) save();
}, 1000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) finish();
  else refreshOnlineResults();
  lastTick = performance.now();
  save();
});

function refreshOnlineResults() {
  refreshDaily();
  void leaderboard.flush();
  void refreshLeaderboardCharts();
}

window.addEventListener('focus', refreshOnlineResults);
window.addEventListener('online', refreshOnlineResults);
window.addEventListener('pagehide', () => {
  finish();
  save();
});

const loadingMarkup = $('loading').innerHTML;

let loadingDaily = false;

async function loadDeveloperPuzzle(size: number, level: number) {
  try {
    const next = await leaderboard.request<Puzzle>(`/api/dev/puzzle?size=${size}&level=${level}`);
    loadPuzzle(next);
    return true;
  } catch {
    toast('Unable to load level.');
    return false;
  }
}

async function init() {
  if (loadingDaily) return;
  loadingDaily = true;
  $('loading').innerHTML = loadingMarkup;
  $('loading').setAttribute('aria-label', 'Loading puzzle');
  try {
    dailyResponse = await fetchDailyPuzzle();
    if (!stats?.wins || typeof stats.wins !== 'object')
      stats = { wins: {}, games: {}, perfects: {}, unassisted: {} };
    restoreGameStatistics();
    restorePerfectScores();
    for (const id of readyControls) $(id).disabled = false;
    loadPuzzle(dailyResponse.puzzle);
    void leaderboard.flush();
  } catch (error) {
    $('loading').setAttribute('aria-label', 'Puzzle unavailable');
    $('loading').innerHTML =
      '<button id="retry" style="color:inherit">Couldn’t load the puzzle. Tap to retry.</button>';
    $('retry').onclick = init;
    console.error(error);
  } finally {
    loadingDaily = false;
  }
}

void init();
