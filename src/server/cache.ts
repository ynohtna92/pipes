// One process, bounded memory, coalesced misses. PostgreSQL owns all durable data.
interface Entry<T> {
  pending: boolean;
  expires: number;
  promise: Promise<T>;
}

export class DistributionCache<T = unknown> {
  ttlMs: number;
  maxEntries: number;
  now: () => number;
  entries = new Map<string, Entry<T>>();
  constructor({ ttlMs = 30000, maxEntries = 128, now = Date.now } = {}) {
    if (!Number.isFinite(ttlMs) || ttlMs < 0 || !Number.isInteger(maxEntries) || maxEntries < 1)
      throw Error('Invalid cache limits');
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
    this.now = now;
    this.entries = new Map();
  }

  get(key: string, load: () => PromiseLike<T> | T): Promise<T> {
    const found = this.entries.get(key);
    if (found && (found.pending || found.expires > this.now())) {
      this.entries.delete(key);
      this.entries.set(key, found);
      return found.promise;
    }
    this.entries.delete(key);
    while (this.entries.size >= this.maxEntries)
      this.entries.delete(this.entries.keys().next().value!);
    const entry: Entry<T> = { pending: true, expires: 0, promise: Promise.resolve().then(load) };
    entry.promise = entry.promise.then(
      (value) => {
        entry.pending = false;
        entry.expires = this.now() + this.ttlMs;
        return value;
      },
      (error) => {
        if (this.entries.get(key) === entry) this.entries.delete(key);
        throw error;
      },
    );
    this.entries.set(key, entry);
    return entry.promise;
  }

  invalidate(puzzleId: string) {
    for (const key of this.entries.keys())
      if (key.startsWith(puzzleId + '|')) this.entries.delete(key);
  }
}
