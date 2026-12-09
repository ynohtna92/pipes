import { rank } from '../../shared/rank.ts';
import type {
  Puzzle,
  PuzzleMetadata,
  Pair,
  Bridge,
  PuzzleMode,
  Submission,
  Score,
  Attempt,
  Result,
  Distribution,
  Comparison,
  Cohort,
} from '../../shared/types.ts';

interface BoardIdentity {
  mode: PuzzleMode;
  key: string;
  revision: string;
  size: number;
  nodes: Pair[];
  bridges: Bridge[];
}
interface SessionRecord {
  schema: 1;
  puzzle: BoardIdentity;
  eligible: boolean;
  state: 'idle' | 'starting' | 'started' | 'pending' | 'submitted' | 'local' | 'practice';
  metadata?: PuzzleMetadata;
  attemptId?: string;
  startedAt?: string;
  pending?: Submission | null;
  result?: Result | null;
}
interface ClientOptions {
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  storage?: Storage | null;
  onChange?: (key: string) => void;
  timeZone?: () => string;
  timeoutMs?: number;
}
const prefix = 'pipes:leaderboard:';

const copy = <T>(value: T): T => structuredClone(value);

const savedKey = (p: BoardIdentity) => prefix + p.revision + ':' + p.size + ':' + p.key;

const boardMatches = (meta: PuzzleMetadata, p: BoardIdentity) =>
  meta.date === p.key &&
  meta.revision === p.revision &&
  meta.size === p.size &&
  JSON.stringify(meta.nodes) === JSON.stringify(p.nodes) &&
  JSON.stringify(meta.bridges || []) === JSON.stringify(p.bridges || []);

class ApiError extends Error {
  status: number;
  constructor(
    status: number,
    code: string,
    readonly result?: Result,
  ) {
    super(code);
    this.status = status;
  }
}

export class LeaderboardClient {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  storage: Storage | null | undefined;
  onChange: (key: string) => void;
  timeZone: () => string;
  timeoutMs: number;
  sessions = new Map<string, LeaderboardSession>();
  constructor({
    fetch: request = globalThis.fetch.bind(globalThis),
    storage,
    onChange = () => {},
    timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    timeoutMs = 6000,
  }: ClientOptions = {}) {
    if (storage === undefined) {
      try {
        storage = globalThis.localStorage;
      } catch {
        storage = null;
      }
    }
    this.fetch = request;
    this.storage = storage;
    this.onChange = onChange;
    this.timeZone = timeZone;
    this.timeoutMs = timeoutMs;
    this.sessions = new Map();
  }

  read(key: string): SessionRecord | null {
    try {
      const r = JSON.parse(this.storage?.getItem(key) || 'null') as SessionRecord | null;
      return r?.schema === 1 ? r : null;
    } catch {
      return null;
    }
  }

  save(session: LeaderboardSession, notify = true) {
    try {
      this.storage?.setItem(session.key, JSON.stringify(session.record));
    } catch {}
    if (notify) this.onChange(session.key);
  }

  async request<T>(path: string, body?: unknown): Promise<T> {
    const abort = new AbortController(),
      timer = setTimeout(() => abort.abort(), this.timeoutMs);
    try {
      const r = await this.fetch(path, {
        method: body ? 'POST' : 'GET',
        credentials: 'same-origin',
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
        signal: abort.signal,
        ...(body ? { keepalive: true } : {}),
      });

      let value: unknown;
      try {
        value = await r.json();
      } catch {
        throw new ApiError(r.status, 'invalid_api_response');
      }
      if (!r.ok)
        throw new ApiError(
          r.status,
          value && typeof value === 'object' && 'error' in value && typeof value.error === 'string'
            ? value.error
            : 'request_failed',
          value &&
            typeof value === 'object' &&
            'result' in value &&
            value.result &&
            typeof value.result === 'object' &&
            !Array.isArray(value.result)
            ? (value.result as Result)
            : undefined,
        );
      return value as T;
    } finally {
      clearTimeout(timer);
    }
  }

  session(puzzle: Puzzle, { started = false, won = false, revealed = false } = {}) {
    const p: BoardIdentity = {
        mode: puzzle.mode,
        key: puzzle.key,
        revision: puzzle.revision,
        size: puzzle.size,
        nodes: puzzle.solution.map((route) => [route[0], route.at(-1)!] as Pair),
        bridges: puzzle.bridges || [],
      },
      key = savedKey(p);
    if (this.sessions.has(key)) return this.sessions.get(key)!;
    const stored = this.read(key),
      record: SessionRecord = stored || {
        schema: 1,
        puzzle: p,
        eligible: p.mode === 'daily' && !started && !won && !revealed,
        state: p.mode !== 'daily' ? 'practice' : started || won || revealed ? 'local' : 'idle',
      };

    const session = new LeaderboardSession(this, key, record);
    this.sessions.set(key, session);
    return session;
  }

  async flush() {
    const keys = new Set(this.sessions.keys());
    try {
      for (let i = 0; i < (this.storage?.length ?? 0); i++) {
        const key = this.storage!.key(i);
        if (key?.startsWith(prefix)) keys.add(key);
      }
    } catch {}
    for (const key of keys) {
      let session = this.sessions.get(key);
      if (!session) {
        const r = this.read(key);
        if (!r?.pending || !r.attemptId || !r.puzzle) continue;
        session = new LeaderboardSession(this, key, r);
        this.sessions.set(key, session);
      }
      if (session.record.pending && session.record.attemptId) await session.retry();
    }
  }
}

export class LeaderboardSession {
  client: LeaderboardClient;
  key: string;
  record: SessionRecord;
  starting: Promise<void> | null = null;
  finishing: Promise<void> | null = null;
  preparing: Promise<PuzzleMetadata> | null = null;
  private distributions = new Map<Cohort, Distribution>();
  private distributionRequests = new Map<Cohort, Promise<Distribution>>();
  private preloading: Promise<void> | null = null;

  constructor(client: LeaderboardClient, key: string, record: SessionRecord) {
    this.client = client;
    this.key = key;
    this.record = record;
    this.starting = null;
    this.finishing = null;
    this.preparing = null;
  }

  save(notify = true) {
    this.client.save(this, notify);
  }

  async metadata(): Promise<PuzzleMetadata> {
    if (this.record.metadata) return this.record.metadata;
    if (!this.preparing)
      this.preparing = (async () => {
        const meta = await this.client.request<PuzzleMetadata>(
          '/api/puzzles/today?timeZone=' + encodeURIComponent(this.client.timeZone()),
        );
        if (!boardMatches(meta, this.record.puzzle)) throw new ApiError(409, 'puzzle_mismatch');
        this.record.metadata = meta;
        this.save(false);
        return meta;
      })().finally(() => {
        this.preparing = null;
      });
    return this.preparing;
  }

  start() {
    if (!this.record.eligible || this.record.attemptId || this.record.result)
      return this.starting || Promise.resolve();
    if (!this.starting)
      this.starting = (async () => {
        this.record.state = 'starting';
        this.save();
        try {
          const meta = await this.metadata(),
            attempt = await this.client.request<Attempt>('/api/attempts', {
              puzzleId: meta.id,
              timeZone: this.client.timeZone(),
            });
          this.record.attemptId = attempt.id;
          this.record.startedAt = attempt.startedAt;
          this.record.state = 'started';
          if (attempt.completedAt) {
            if (!attempt.result) throw Error('Missing accepted result');
            this.record.result = attempt.result;
            this.record.pending = null;
            this.record.state = 'submitted';
          }
        } catch {
          this.record.eligible = false;
          this.record.pending = null;
          this.record.state = 'local';
        }
        this.save();
      })();
    return this.starting;
  }

  submit(payload: Submission) {
    if (!this.record.eligible || this.record.result) return Promise.resolve();
    if (this.record.pending) return this.retry();
    // Persist before awaiting network work: closing the tab cannot lose an outbox item.
    this.record.pending = copy(payload);
    this.record.state = 'pending';
    this.save();
    return this.retry();
  }

  retry() {
    if (this.finishing) return this.finishing;
    if (!this.record.pending) return Promise.resolve();
    this.finishing = (async () => {
      await this.starting;
      if (!this.record.attemptId) {
        this.record.pending = null;
        this.record.eligible = false;
        this.record.state = 'local';
        this.save();
        return;
      }
      try {
        const response = await this.client.request<{ result: Result }>(
          `/api/attempts/${encodeURIComponent(this.record.attemptId)}/finish`,
          this.record.pending,
        );
        this.record.result = response.result;
        this.record.pending = null;
        this.record.state = 'submitted';
      } catch (error) {
        if (error instanceof ApiError && error.status === 409 && error.result) {
          this.record.result = error.result;
          this.record.pending = null;
          this.record.state = 'submitted';
        } else if (
          error instanceof ApiError &&
          error.status < 500 &&
          error.status !== 408 &&
          error.status !== 429
        ) {
          this.record.pending = null;
          this.record.eligible = false;
          this.record.state = 'local';
        } else this.record.state = 'pending';
      }
      this.save();
    })().finally(() => {
      this.finishing = null;
    });
    return this.finishing;
  }

  private loadDistribution(cohort: Cohort): Promise<Distribution> {
    const active = this.distributionRequests.get(cohort);
    if (active) return active;
    const cached = this.distributions.get(cohort);
    if (cached) return Promise.resolve(cached);

    const promise = (async () => {
      const meta = await this.metadata();

      const data = await this.client.request<Distribution>(
        `/api/puzzles/${meta.id}/distribution?cohort=${cohort}`,
      );

      const valid = (bins: Distribution['moves']) =>
        Array.isArray(bins) &&
        bins.every(
          (b) =>
            Number.isInteger(b.value) && b.value >= 0 && Number.isInteger(b.count) && b.count > 0,
        );
      if (
        !Number.isInteger(data.sampleSize) ||
        data.sampleSize < 0 ||
        !valid(data.moves) ||
        !valid(data.seconds) ||
        data.moves.reduce((s, b) => s + b.count, 0) !== data.sampleSize ||
        data.seconds.reduce((s, b) => s + b.count, 0) !== data.sampleSize
      )
        throw Error('Invalid distribution');

      if (data.puzzleId !== meta.id || data.cohort !== cohort)
        throw Error('Invalid distribution identity');
      this.distributions.set(cohort, data);
      return data;
    })().finally(() => {
      if (this.distributionRequests.get(cohort) === promise)
        this.distributionRequests.delete(cohort);
    });
    this.distributionRequests.set(cohort, promise);
    return promise;
  }

  preload(): Promise<void> {
    if (this.record.puzzle.mode !== 'daily') return Promise.resolve();
    this.preloading ??= Promise.allSettled([
      this.loadDistribution('unassisted'),
      this.loadDistribution('assisted'),
    ]).then(() => {
      this.client.onChange(this.key);
    });
    return this.preloading;
  }

  retryPreload(): Promise<void> {
    this.preloading = null;
    return this.preload();
  }

  private comparisonView(
    local: Score & { colours: number },
    data: Distribution,
    own = this.record.result,
  ): Comparison {
    const score = { ...local, ...own };

    const included = !!own && Date.parse(own.completedAt) <= Date.parse(data.generatedAt);

    if (!included && (own || this.record.pending)) {
      const addScore = (bins: Distribution['moves'], value: number) => {
        const next = bins.map((bin) => ({ ...bin })),
          matching = next.find((bin) => bin.value === value);
        if (matching) matching.count++;
        else next.push({ value, count: 1 });
        return next.sort((a, b) => a.value - b.value);
      };
      data = {
        ...data,
        sampleSize: data.sampleSize + 1,
        moves: addScore(data.moves, score.moves),
        seconds: addScore(data.seconds, score.seconds),
      };
    }

    const ranks = own
      ? {
          moves: rank(data.moves, score.moves),
          seconds: rank(data.seconds, score.seconds),
        }
      : null;
    return {
      state: 'ready',
      data,
      own: { ...score, ranks },
      ranked: !!own,
      pending: !!this.record.pending,
      firstSolve:
        !!own &&
        (own.moves !== local.moves || own.seconds !== local.seconds || own.hints !== local.hints),
    };
  }

  cachedComparison(local: Score & { colours: number }): Comparison | null {
    if (this.record.puzzle.mode !== 'daily') return { state: 'practice', own: local };
    const cohort = (this.record.result?.hints ?? local.hints) > 0 ? 'assisted' : 'unassisted';

    const data = this.distributions.get(cohort);
    return data ? this.comparisonView(local, data) : null;
  }

  async comparison(local: Score & { colours: number }): Promise<Comparison> {
    await this.preload();
    return (
      this.cachedComparison(local) ?? {
        state: 'offline',
        own: local,
        pending: !!this.record.pending,
      }
    );
  }
}
