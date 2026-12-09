import type { GameLedger, SavedGame, Score } from '../../shared/types.ts';

// One daily board is one game. Replays, undo and resets keep its identity.
export function recordDailyGame(games: GameLedger, key: string, completed = false) {
  const old = games[key];
  if (old?.started && (!completed || old.completed)) return false;
  games[key] = { started: true, completed: !!completed || !!old?.completed };
  return true;
}

export function gameTotals(games: GameLedger = {}) {
  const played = Object.values(games).filter((game) => game?.started),
    completed = played.filter((game) => game.completed).length;
  return {
    started: played.length,
    completed,
    unfinished: played.length - completed,
    solved: played.length ? Math.round((completed / played.length) * 100) : 0,
  };
}

export function recoverDailyGames({
  games = {},
  wins = {},
  savedGames = [],
}: {
  games?: GameLedger;
  wins?: Record<string, { boards?: Record<string, Partial<Score>> }>;
  savedGames?: { key: string; state: Partial<SavedGame> | null }[];
} = {}) {
  const recovered: GameLedger =
    games && typeof games === 'object' && !Array.isArray(games) ? { ...games } : {};
  for (const { key, state } of savedGames) {
    const match = key.match(/^pipes:.*:daily:(5|6|7|8|9|10):(\d{4}-\d{2}-\d{2})$/);
    if (!match || !state || state.revealed) continue;
    if (
      state.started ||
      (state.moves ?? 0) > 0 ||
      (state.hints ?? 0) > 0 ||
      state.won ||
      state.paths?.some((path) => path?.length > 1)
    )
      recordDailyGame(recovered, `${match[2]}:${match[1]}`, !!state.won);
  }
  for (const [date, win] of Object.entries(wins)) {
    const boards = Object.keys(win?.boards || {}).filter((size) =>
      ['5', '6', '7', '8', '9', '10'].includes(size),
    );
    for (const size of boards) recordDailyGame(recovered, `${date}:${size}`, true);
    const exact = Object.entries(recovered).some(
      ([key, game]) => key.startsWith(date + ':') && !key.endsWith(':legacy') && game.completed,
    );
    if (exact) delete recovered[`${date}:legacy`];
    else if (!boards.length) recordDailyGame(recovered, `${date}:legacy`, true);
  }
  return recovered;
}
