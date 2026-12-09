export type Route = number[];

export type Paths = Route[];

export type Pair = [number, number];

export type PuzzleMode = 'daily' | 'dev';

export interface Bridge {
  cell: number;
  over: 'h' | 'v';
}

export interface AuthoredMap {
  hints: Paths;
  bridges?: Bridge[];
  id?: string;
}

export interface PlanEntry {
  date: string;
  size: number;
  level: number;
  transform: number;
}

export interface Catalog {
  revision: string;
  boards: Record<number, (AuthoredMap | Paths)[]>;
  dailyPlan?: { entries: PlanEntry[] };
}

export interface DailyProfile {
  name: string;
  size: number;
  day: number;
  week: number;
  connections?: number;
  bridges?: number;
}

export interface BoardLayout {
  size: number;
  level: number;
  revision: string;
  bridges: Bridge[];
  solution: Paths;
}

export interface Puzzle extends BoardLayout {
  mode: PuzzleMode;
  number: number;
  key: string;
  schedule?: DailyProfile | null;
}

export interface Point {
  x: number;
  y: number;
}

export interface MoveScore {
  moves: number;
  lastColour: number | null;
}

export interface Score {
  moves: number;
  seconds: number;
  hints: number;
}

export interface Submission extends Score {
  paths: Paths;
}

export interface PuzzleMetadata {
  id: string;
  date: string;
  revision: string;
  number: number;
  size: number;
  colours: number;
  nodes: Pair[];
  bridges: Bridge[];
}

export type Cohort = 'assisted' | 'unassisted' | 'all';

export interface Bin {
  value: number;
  count: number;
}

export interface Rank {
  rank: number;
  tied: number;
  total: number;
  betterThanPercent: number | null;
}

export interface Distribution {
  puzzleId: string;
  cohort: Cohort;
  sampleSize: number;
  generatedAt: string;
  moves: Bin[];
  seconds: Bin[];
}

export interface Attempt {
  result?: Result;
  id: string;
  puzzleId: string;
  startedAt: string;
  completedAt: string | null;
  moves: number | null;
  seconds: number | null;
  hints: number | null;
}

export interface Result extends Score {
  id: string;
  puzzleId: string;
  startedAt: string;
  completedAt: string;
  perfect: boolean;
  cohort: Cohort;
  ranks: { moves: Rank; seconds: Rank } | null;
}

export interface ShareData {
  mode?: PuzzleMode;
  number?: number;
  level?: number;
  colours: number;
  moves: number;
  seconds?: number;
  hints?: number;
  hintColours?: number[];
}

export type ChartState = 'loading' | 'ready' | 'offline' | 'practice';

export interface Comparison {
  state: ChartState;
  data?: Distribution;
  own?: Partial<Result & { colours: number }>;
  ranked?: boolean;
  pending?: boolean;
  firstSolve?: boolean;
}

export interface SavedGame extends MoveScore {
  paths: Paths;
  hints: number;
  hintColours?: number[];
  started: boolean;
  revealed: boolean;
  seconds?: number;
  won?: boolean;
}

export interface DailyGame {
  started: boolean;
  completed: boolean;
}

export type GameLedger = Record<string, DailyGame>;

export interface Win {
  boards?: Record<string, Score & { colours?: number }>;
}

export interface LocalStatistics {
  wins: Record<string, Win>;
  games: GameLedger;
  perfects: Record<string, boolean>;
  unassisted: Record<string, boolean>;
}

export interface DailyPuzzleResponse extends PuzzleMetadata {
  puzzle: Puzzle;
}

export interface LevelSummary {
  colours: number;
  bridges: number;
}
