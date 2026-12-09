interface Elements {
  'touch-cursor': SVGSVGElement;
  'share-copy-fallback': HTMLTextAreaElement;
  'leaderboard-charts': HTMLElement;
  'leaderboard-retry': HTMLButtonElement;
  board: SVGSVGElement;
  'board-dimensions': HTMLElement;
  'cancel-hint': HTMLButtonElement;
  'cancel-reset': HTMLButtonElement;
  'close-modal': HTMLButtonElement;
  'confirm-hint': HTMLButtonElement;
  'confirm-reset': HTMLButtonElement;
  countdown: HTMLElement;
  cutting: HTMLInputElement;
  'daily-return': HTMLElement;
  'dev-bridges': HTMLInputElement;
  'dev-close': HTMLButtonElement;
  'dev-daily': HTMLButtonElement;
  'dev-level': HTMLInputElement;
  'dev-load': HTMLButtonElement;
  'dev-next': HTMLButtonElement;
  'dev-note': HTMLElement;
  'dev-palette': HTMLButtonElement;
  'dev-pipes': HTMLSelectElement;
  'dev-prev': HTMLButtonElement;
  'dev-reset': HTMLButtonElement;
  'dev-size': HTMLSelectElement;
  'dev-solve': HTMLButtonElement;
  'dev-title': HTMLElement;
  developer: HTMLDetailsElement;
  difficulty: HTMLElement;
  fill: HTMLElement;
  'flow-count': HTMLElement;
  headline: HTMLElement;
  help: HTMLButtonElement;
  'help-back': HTMLButtonElement;
  'help-next': HTMLButtonElement;
  hint: HTMLButtonElement;
  'intro-rule': HTMLElement;
  loading: HTMLElement;
  modal: HTMLDialogElement;
  'modal-body': HTMLElement;
  moves: HTMLElement;
  'next-puzzle': HTMLElement;
  palette: HTMLElement;
  progress: HTMLElement;
  'puzzle-date': HTMLTimeElement;
  'puzzle-number': HTMLElement;
  reset: HTMLButtonElement;
  'result-stats': HTMLButtonElement;
  retry: HTMLButtonElement;
  'score-badge': HTMLElement;
  share: HTMLButtonElement;
  'share-preview': HTMLPreElement;
  'share-summary': HTMLElement;
  snapping: HTMLInputElement;
  stats: HTMLButtonElement;
  status: HTMLElement;
  timer: HTMLElement;
  toast: HTMLElement;
  undo: HTMLButtonElement;
  'view-result': HTMLButtonElement;
}

type OptionalId =
  | 'countdown'
  | 'next-puzzle'
  | 'leaderboard-retry'
  | 'leaderboard-charts'
  | 'share-copy-fallback'
  | 'touch-cursor';
const optional = new Set<string>([
  'countdown',
  'next-puzzle',
  'leaderboard-retry',
  'leaderboard-charts',
  'share-copy-fallback',
  'touch-cursor',
]);

export function element<K extends keyof Elements>(
  id: K,
): K extends OptionalId ? Elements[K] | null : Elements[K];

export function element(id: string): Element | null {
  const found = document.getElementById(id);
  if (!found && !optional.has(id)) throw new Error(`Missing UI element: ${id}`);
  return found;
}
