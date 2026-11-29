import type { ExecutionRequest } from '../core/chart/velaNativeChartKernel';
import { normalizeCoreSpiritTimeframe } from '../core/data/marketDataGraph';

type SecondaryFetcher = NonNullable<ExecutionRequest['fetchSeries']>;
type SecondaryRange = Omit<Parameters<SecondaryFetcher>[2], 'signal'>;
type SecondaryBars = Awaited<ReturnType<SecondaryFetcher>>;

type CacheEntry = {
  readonly key: string;
  readonly controller: AbortController;
  promise: Promise<SecondaryBars>;
  subscribers: number;
  settled: boolean;
  value?: SecondaryBars;
  expiresAt: number;
  cachedBars: number;
  cachedBytes: number;
  lastUsedAt: number;
};

export type SharedSecondaryMarketDataStats = Readonly<{
  entries: number;
  inFlight: number;
  subscribers: number;
  cachedBars: number;
  cachedBytes: number;
  sharedJoins: number;
  providerCalls: number;
}>;

function abortError(): Error {
  const error = new Error('Secondary market-data request was cancelled because no consumer still needs it.');
  error.name = 'AbortError';
  return error;
}

function freezeBars(rows: SecondaryBars): SecondaryBars {
  if (!Array.isArray(rows)) throw new TypeError('Secondary market-data provider must return an array of OHLCV bars.');
  const immutable=rows.map(row => Object.freeze({ ...row }));
  return Object.freeze(immutable) as unknown as SecondaryBars;
}

/**
 * Cross-script, bounded secondary-series request broker.
 *
 * Identical provider/symbol/timeframe/range requests share one in-flight fetch
 * and a very short immutable result cache. A script stopping only detaches
 * that subscriber; the provider request is aborted only after its final consumer
 * has left. Vela's provider/cache remains the source of truth.
 */
export class SharedSecondaryMarketDataCache {
  private readonly entries = new Map<string, CacheEntry>();
  private readonly providerIds = new WeakMap<Function, number>();
  private nextProviderId = 1;
  private cachedBars = 0;
  private cachedBytes = 0;
  private sharedJoins = 0;
  private providerCalls = 0;

  constructor(
    private readonly ttlMs = 500,
    private readonly maxEntries = 96,
    private readonly maxInFlight = 32,
    private readonly maxCachedBars = 200_000,
    private readonly maxCachedBytes = 32 * 1024 * 1024,
  ) {
    for (const [name, value] of Object.entries({ ttlMs, maxEntries, maxInFlight, maxCachedBars, maxCachedBytes })) {
      if (!Number.isSafeInteger(value) || value < (name === 'ttlMs' ? 0 : 1)) {
        throw new Error('Invalid shared secondary market-data cache limit: ' + name);
      }
    }
  }

  private providerId(fetcher: SecondaryFetcher): number {
    const fn = fetcher as unknown as Function;
    let id = this.providerIds.get(fn);
    if (id === undefined) {
      id = this.nextProviderId++;
      this.providerIds.set(fn, id);
    }
    return id;
  }

  private requestKey(fetcher: SecondaryFetcher, symbol: string, timeframe: string, range: SecondaryRange): string {
    const normalizedRange = Object.fromEntries(
      Object.entries(range)
        .filter(([, value]) => value !== undefined)
        .sort(([left], [right]) => left.localeCompare(right)),
    );
    return JSON.stringify([
      this.providerId(fetcher),
      String(symbol).trim().toUpperCase(),
      normalizeCoreSpiritTimeframe(timeframe),
      normalizedRange,
    ]);
  }

  private removeEntry(entry: CacheEntry): void {
    if (this.entries.get(entry.key) !== entry) return;
    this.entries.delete(entry.key);
    this.cachedBars = Math.max(0, this.cachedBars - entry.cachedBars);
    this.cachedBytes = Math.max(0, this.cachedBytes - entry.cachedBytes);
    entry.cachedBars = 0;
    entry.cachedBytes = 0;
  }

  private prune(now = Date.now()): void {
    for (const entry of this.entries.values()) {
      if (entry.settled && entry.expiresAt <= now) this.removeEntry(entry);
    }
  }

  private trim(): void {
    while (this.entries.size > this.maxEntries ||
      this.cachedBars > this.maxCachedBars || this.cachedBytes > this.maxCachedBytes) {
      const oldest = [...this.entries.values()]
        .filter(entry => entry.settled)
        .sort((a, b) => a.lastUsedAt - b.lastUsedAt)[0];
      if (!oldest) break;
      this.removeEntry(oldest);
    }
  }

  fetch(
    fetcher: SecondaryFetcher,
    symbol: string,
    timeframe: string,
    range: SecondaryRange,
    signal?: AbortSignal,
  ): Promise<SecondaryBars> {
    if (!symbol.trim() || !timeframe.trim()) return Promise.reject(new Error('Secondary market-data request requires a symbol and timeframe.'));
    if (signal?.aborted) return Promise.reject(abortError());

    const now = Date.now();
    this.prune(now);
    const key = this.requestKey(fetcher, symbol, timeframe, range);
    let entry = this.entries.get(key);
    if (entry) {
      entry.lastUsedAt = now;
      this.sharedJoins += 1;
    } else {
      const inFlight = [...this.entries.values()].filter(candidate => !candidate.settled).length;
      if (inFlight >= this.maxInFlight) {
        return Promise.reject(new Error('Shared secondary market-data in-flight request budget exceeded.'));
      }
      const controller = new AbortController();
      const requestRange = { ...range, signal: controller.signal } as Parameters<SecondaryFetcher>[2];
      const created: CacheEntry = {
        key,
        controller,
        promise: Promise.resolve([] as SecondaryBars),
        subscribers: 0,
        settled: false,
        expiresAt: 0,
        cachedBars: 0,
        cachedBytes: 0,
        lastUsedAt: now,
      };
      entry = created;
      this.entries.set(key, created);
      this.providerCalls += 1;
      let providerResult: ReturnType<SecondaryFetcher>;
      try {
        // Invoke the gateway synchronously so callers retain the existing
        // ExecutionRequest contract; only settlement remains asynchronous.
        providerResult = fetcher(symbol.trim(), normalizeCoreSpiritTimeframe(timeframe), requestRange);
      } catch (error) {
        providerResult = Promise.reject(error);
      }
      created.promise = Promise.resolve(providerResult)
        .then(rows => {
          const immutableSnapshot = freezeBars(rows);
          created.settled = true;
          created.lastUsedAt = Date.now();
          const estimatedBytes = immutableSnapshot.length * 64;
          if (this.ttlMs > 0 && immutableSnapshot.length <= this.maxCachedBars &&
              estimatedBytes <= this.maxCachedBytes && this.entries.get(key) === created) {
            created.value = immutableSnapshot;
            created.expiresAt = Date.now() + this.ttlMs;
            created.cachedBars = immutableSnapshot.length;
            created.cachedBytes = estimatedBytes;
            this.cachedBars += created.cachedBars;
            this.cachedBytes += created.cachedBytes;
            this.trim();
          } else {
            // Deliver large snapshots to current consumers but do not retain a
            // second market-history store.
            this.removeEntry(created);
          }
          return immutableSnapshot;
        })
        .catch(error => {
          created.settled = true;
          this.removeEntry(created);
          throw error;
        });
      this.trim();
    }

    return this.subscribe(entry, signal);
  }

  private subscribe(entry: CacheEntry, signal?: AbortSignal): Promise<SecondaryBars> {
    return new Promise((resolve, reject) => {
      let finished = false;
      entry.subscribers += 1;

      const release = (): boolean => {
        if (finished) return false;
        finished = true;
        signal?.removeEventListener('abort', onAbort);
        entry.subscribers = Math.max(0, entry.subscribers - 1);
        if (!entry.settled && entry.subscribers === 0) {
          entry.controller.abort();
          this.removeEntry(entry);
        }
        return true;
      };
      const onAbort = (): void => {
        if (release()) reject(abortError());
      };

      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
        if (signal.aborted) {
          onAbort();
          return;
        }
      }

      entry.promise.then(
        rows => {
          if (!release()) return;
          // All script subscribers share the exact same immutable OHLCV
          // snapshot. The canonical history is copied once per provider fetch,
          // not once per indicator/session.
          resolve(rows);
        },
        error => {
          if (release()) reject(error);
        },
      );
    });
  }

  stats(): SharedSecondaryMarketDataStats {
    let inFlight = 0;
    let subscribers = 0;
    for (const entry of this.entries.values()) {
      if (!entry.settled) inFlight += 1;
      subscribers += entry.subscribers;
    }
    return Object.freeze({
      entries: this.entries.size,
      inFlight,
      subscribers,
      cachedBars: this.cachedBars,
      cachedBytes: this.cachedBytes,
      sharedJoins: this.sharedJoins,
      providerCalls: this.providerCalls,
    });
  }

  clear(): void {
    for (const entry of this.entries.values()) {
      if (!entry.settled) entry.controller.abort();
    }
    this.entries.clear();
    this.cachedBars = 0;
    this.cachedBytes = 0;
    this.sharedJoins = 0;
    this.providerCalls = 0;
  }
}

export const sharedSecondaryMarketData = new SharedSecondaryMarketDataCache();
