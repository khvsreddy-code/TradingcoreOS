import type { HistoricalCandle } from '../brokers/BrokerAdapter';
import { columnarHistoryToCandles, normalizeHistory } from './chartHistoryNormalization';
export type { HistoricalCandle } from '../brokers/BrokerAdapter';
import type { MarketFeedStatus, NormalizedMarketTick } from '../../types/market';
import { LiveCandleStateMachine, liveTradeTimestampMs, type LiveCandleTransitionKind } from './liveCandleStateMachine';
import { tradingCoreRuntime } from '../runtime/TradingCoreRuntime';
import { getCanonicalDataPlane, releaseCanonicalDataPlane, trimCanonicalDataPlaneRegistry, type CanonicalDataPlane } from '../core/data/canonicalDataPlane';
import { chartMarketKey, chartMarketStore } from './chartMarketStore';
import { historyStore } from './HistoryStore';
import { acquireSharedChartMarketFeed } from './sharedChartMarketFeed';
import { chartHistoryCoordinator, historyPageCandles, historyDemandPageCandles, historyWarmTarget, initialHistoryCandles, shouldLoadOlderHistory } from './chartHistoryCoordinator';
import { marketDataGraph } from '../core/data/marketDataGraph';
import { chartPerformanceTelemetry } from './chartPerformanceTelemetry';
import { marketLatencyTrace } from '../core/performance/marketLatencyTrace';
import { createCandleDatasetChange, type CandleDatasetChange, type CandleMutationKind } from './chartCandleEvents';
import { chartComputeCoordinator } from './chartComputeCoordinator';
import { patchImmutableArrayLike } from './persistentArrayLike';
import { hasUnexpectedIntradayGap } from './liveGapPolicy';
import { getChartSessionCalendar } from './sessionCalendarStore';

export const CHART_TIMEFRAME_INTERVALS: Record<string, string> = {
  '1m': '1minute',
  '3m': '3minute',
  '5m': '5minute',
  '10m': '10minute',
  '15m': '15minute',
  '30m': '30minute',
  '45m': '45minute',
  '60m': '60minute',
  '120m': '120minute',
  '240m': '240minute',
  '1H': '60minute',
  '2H': '120minute',
  '4H': '240minute',
  '1D': 'day',
  '1W': 'week',
  '1M': 'month',
};

export const CHART_TIMEFRAME_SECONDS: Record<string, number> = {
  '1m': 60,
  '3m': 180,
  '5m': 300,
  '10m': 600,
  '15m': 900,
  '30m': 1800,
  '45m': 2700,
  '60m': 3600,
  '120m': 7200,
  '240m': 14400,
  '1H': 3600,
  '2H': 7200,
  '4H': 14400,
  '1D': 86400,
  '1W': 604800,
  '1M': 2592000,
};

const INTRADAY_TIMEFRAME_MINUTES: Readonly<Record<string, number>> = Object.freeze({
  '1': 1, '3': 3, '5': 5, '10': 10, '15': 15, '30': 30,
  '45': 45, '60': 60, '120': 120, '240': 240,
});

export function intradayGapTimeframeSeconds(timeframe: string): number | null {
  const raw = String(timeframe ?? '').trim();
  if (!raw || raw === 'D' || raw === '1D' || raw === 'W' || raw === '1W'
    || raw === 'M' || raw === '1M') return null;

  // Workspace defaults use minute counts ("1", "5", "60"). Some provider
  // adapters use lowercase m suffixes. Keep case significant so "1M" remains
  // a monthly interval rather than being misread as one minute.
  const minutes = INTRADAY_TIMEFRAME_MINUTES[raw]
    ?? (/^\d+m$/.test(raw) ? Number(raw.slice(0, -1)) : undefined);
  if (minutes !== undefined && Number.isFinite(minutes) && minutes > 0 && minutes <= 240) {
    return minutes * 60;
  }

  const hours: Record<string, number> = { '1H': 3600, '2H': 7200, '4H': 14400 };
  return hours[raw.toUpperCase()] ?? null;
}

const MAX_HISTORY_CANDLES = 50_000;
const IDLE_HOLD_MS = 30_000;
const MAX_IDLE_CHART_PLANE_MS = 10 * 60_000;
export const MAX_CHART_DATA_PLANES = 48;
export const MAX_CHART_DATA_PLANE_BYTES = 256 * 1024 * 1024;
const CANONICAL_MAX = 50_000;

export type ChartDataPlaneKey = string;

const CHART_COLUMNAR_KEYS = [
  'time','open','high','low','close','volume','source','phase','confirmed',
  'availableAt','revision','exchangeTime','ingestedAt',
] as const;
const CHART_COLUMNAR_ESTIMATED_BYTES: Readonly<Record<(typeof CHART_COLUMNAR_KEYS)[number], number>> = Object.freeze({
  time:8,open:8,high:8,low:8,close:8,volume:8,source:16,phase:16,confirmed:8,
  availableAt:8,revision:8,exchangeTime:8,ingestedAt:8,
});

type ChartColumnarSnapshot = Readonly<{
  time: ArrayLike<number>; open: ArrayLike<number>; high: ArrayLike<number>; low: ArrayLike<number>; close: ArrayLike<number>; volume: ArrayLike<number>; timeUnit?: 'milliseconds' | 'seconds';
  source?: ArrayLike<string>; phase?: ArrayLike<string>; confirmed?: ArrayLike<boolean>; availableAt?: ArrayLike<number>; revision?: ArrayLike<number>; exchangeTime?: ArrayLike<number>; ingestedAt?: ArrayLike<number>; timeframe?: string;
}>;
export type ChartDataPlaneSnapshot = Readonly<{
  key: ChartDataPlaneKey;
  brokerId: string;
  instrumentKey: string;
  timeframe: string;
  candles: HistoricalCandle[];
  /** Native Vela render data; compatibility candle objects are lazy. */
  columns?: ChartColumnarSnapshot;
  latestTick?: NormalizedMarketTick;
  revision: number;
  historyReady: boolean;
  historyLoading: boolean;
  olderHistoryLoading: boolean;
  marketDataRevision: number;
  datasetGeneration: number;
  dirtyRange: Readonly<{ from: number; to: number }>;
  feedStatus?: MarketFeedStatus;
  recovering: boolean;
}>;

export type DataPlaneEvent =
  | { type: 'snapshot'; reason: 'cache' | 'history' | 'older-history' | 'recovery'; snapshot: ChartDataPlaneSnapshot; change?: CandleDatasetChange; olderAdded?: number; requestedLimit?: number; correctedBars?: number }
  | { type: 'tick'; bucketChanged: boolean; snapshot: ChartDataPlaneSnapshot; change?: CandleDatasetChange; transition?: LiveCandleTransitionKind }
  /** A quote whose exchange trade time is unknown. Consumers may update quote UI, but must not mutate candles. */
  | { type: 'quote'; snapshot: ChartDataPlaneSnapshot }
  | { type: 'status'; status: 'loading' | 'ready' | 'error'; error?: string; snapshot: ChartDataPlaneSnapshot };

type Subscriber = (event: DataPlaneEvent) => void;

type PlaneState = {
  candles: HistoricalCandle[];
  columns?: ChartColumnarSnapshot;
  compatibilityCandles: HistoricalCandle[];
  compatibilityRevision: number;
  latestTick?: NormalizedMarketTick;
  /** Latest accepted exchange trade time; blocks out-of-order forming-bar regressions. */
  lastAcceptedTradeTimestampMs?: number;
  revision: number;
  historyReady: boolean;
  historyLoading: boolean;
  olderHistoryLoading: boolean;
  historyPromise?: Promise<HistoricalCandle[]>;
  historyPromiseLimit?: number;
  olderHistoryPromise?: Promise<HistoricalCandle[]>;
  olderHistoryRequestKey?: string;
  olderHistoryPriority?: 'visible' | 'warm';
  feedStop?: () => void;
  marketStop?: () => void;
  idleTimer?: ReturnType<typeof setTimeout>;
  evictionTimer?: ReturnType<typeof setTimeout>;
  subscribers: Set<Subscriber>;
  consumers: number;
  lastHistoryLoadAt: number;
  olderHistoryExhausted: boolean;
  warmHistoryRequested: boolean;
  lastOlderRequestKey?: string;
  olderRequestCooldownUntil: number;
  feedStatus?: MarketFeedStatus;
  marketStatusRevision: number;
  recoveryPending: boolean;
  recoveryInFlight: boolean;
  lastRecoveryAt: number;
  recoveryRetryTimer?: ReturnType<typeof setTimeout>;
};

const registry = new Map<ChartDataPlaneKey, ChartDataPlane>();
const registryLastUsedAt = new Map<ChartDataPlaneKey, number>();
let registryTrimPromise: Promise<number> | undefined;

export type ChartDataPlaneRegistryStats = Readonly<{
  entries: number;
  active: number;
  warm: number;
  estimatedBytes: number;
  maxEntries: number;
  maxBytes: number;
}>;

/** Only a valid exchange trade timestamp may create or advance a candle. Packet arrival time is not trade time. */
function tradeTimestamp(tick: NormalizedMarketTick): string | undefined {
  const raw = tick.lastTradeTimestamp ?? tick.brokerTimestamp ?? (
    tick.source === 'paper' || tick.source === 'replay' || tick.source === 'backtest' || tick.source === 'simulator'
      ? tick.timestamp ?? tick.receivedAtEpoch ?? tick.receivedAt
      : undefined
  );
  if (raw == null || raw === '') return undefined;
  const numeric = typeof raw === 'number' ? raw : Number(String(raw).trim());
  const milliseconds = Number.isFinite(numeric)
    ? (numeric > 1e12 ? numeric : numeric * 1000)
    : Date.parse(String(raw));
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return undefined;
  return new Date(milliseconds).toISOString();
}

export class ChartDataPlane {
  readonly key: ChartDataPlaneKey;
  private readonly canonicalPlane: CanonicalDataPlane;
  private readonly liveCandle: LiveCandleStateMachine;
  private disposed = false;
  private readonly state: PlaneState = {
    candles: [], columns: undefined, compatibilityCandles: [], compatibilityRevision: -1, revision: 0, historyReady: false, historyLoading: false,
    olderHistoryLoading: false, subscribers: new Set(), consumers: 0, lastHistoryLoadAt: 0, olderHistoryExhausted: false, warmHistoryRequested: false, olderRequestCooldownUntil: 0,
    marketStatusRevision: 0, recoveryPending: false, recoveryInFlight: false, lastRecoveryAt: 0,
  };
  

  private readonly canonicalConsumerId: string;

  constructor(
    readonly brokerId: string,
    readonly instrumentKey: string,
    readonly timeframe: string,
  ) {
    this.key = chartDataPlaneKey(brokerId, instrumentKey, timeframe);
    this.canonicalPlane = getCanonicalDataPlane(this.key);
    this.canonicalConsumerId = `chart-data-plane:${this.key}`;
    this.canonicalPlane.attachConsumer(this.canonicalConsumerId, 'chart');
    this.liveCandle = new LiveCandleStateMachine(this.instrumentKey, this.timeframe);
  }

  get consumerCount(): number { return this.state.consumers; }
  get isDisposed(): boolean { return this.disposed; }
  get estimatedBytes(): number {
    const candleRows = this.state.candles;
    const compatibilityRows = this.state.compatibilityCandles;
    const compatibilityBytes = candleRows.length * 112
      + (compatibilityRows === candleRows ? 0 : compatibilityRows.length * 112);

    // Canonical borrowed OHLCV views are already accounted in the shared
    // CanonicalDataPlane. Check backing-buffer identity directly; do not build
    // a second MarketDataSnapshot/Object.values/Set on every live tick.
    let columnBytes = 0;
    const retainedBuffers = new Set<ArrayBufferLike>();
    const retainedColumns = new Set<object>();
    const columns = this.state.columns;
    if (columns) {
      const canonicalMarket = this.canonicalPlane.market;
      for (const key of CHART_COLUMNAR_KEYS) {
        const values = columns[key];
        if (!values || typeof values !== 'object') continue;
        const view = values as ArrayLike<unknown> & { byteLength?: number; buffer?: ArrayBufferLike };
        if (view.buffer) {
          if (canonicalMarket.ownsBackingBuffer(view.buffer) || retainedBuffers.has(view.buffer)) continue;
          retainedBuffers.add(view.buffer);
          columnBytes += view.buffer.byteLength;
          continue;
        }
        if (retainedColumns.has(values as object)) continue;
        retainedColumns.add(values as object);
        columnBytes += view.length * CHART_COLUMNAR_ESTIMATED_BYTES[key];
      }
    }
    return this.canonicalPlane.estimatedBytes + compatibilityBytes + columnBytes;
  }

  /** Persist the confirmed tail before releasing live/canonical memory. */
  async persistConfirmedHistoryForEviction(): Promise<boolean> {
    if (this.disposed || this.state.consumers > 0) return false;
    // Quiesce this timeframe before taking the persistence snapshot. Another
    // timeframe may still own the shared symbol ring/feed, so those are only
    // removed later by chartMarketStore.evictIfUnused().
    if (this.state.idleTimer) clearTimeout(this.state.idleTimer);
    if (this.state.evictionTimer) clearTimeout(this.state.evictionTimer);
    if (this.state.recoveryRetryTimer) clearTimeout(this.state.recoveryRetryTimer);
    this.state.idleTimer = undefined;
    this.state.evictionTimer = undefined;
    this.state.recoveryRetryTimer = undefined;
    this.state.marketStop?.();
    this.state.marketStop = undefined;
    this.state.feedStop?.();
    this.state.feedStop = undefined;

    const pending = [this.state.historyPromise, this.state.olderHistoryPromise].filter(
      (task): task is Promise<HistoricalCandle[]> => Boolean(task),
    );
    if (pending.length) await Promise.allSettled(pending);
    if (this.disposed || this.state.consumers > 0) return false;

    const interval = CHART_TIMEFRAME_INTERVALS[this.timeframe] || this.timeframe;
    let rows = historyStore.getStale(this.brokerId, this.instrumentKey, interval);
    if (!rows?.length) rows = this.getCompatibilityCandles(MAX_HISTORY_CANDLES);
    if (rows.length) historyStore.set(this.brokerId, this.instrumentKey, interval, rows, MAX_HISTORY_CANDLES);
    return historyStore.persistConfirmedNow(this.brokerId, this.instrumentKey, interval);
  }

  private snapshot(): ChartDataPlaneSnapshot {
    // Read only the authoritative revision/range metadata on the hot path. Building
    // every column view for each quote/tick used to allocate a dozen ArrayBuffer
    // views even when no candle changed.
    const market = this.canonicalPlane.market;
    const dirty = market.dirtyRange;
    return Object.freeze({
      key: this.key,
      brokerId: this.brokerId,
      instrumentKey: this.instrumentKey,
      timeframe: this.timeframe,
      candles: this.state.candles,
      ...(this.state.columns ? { columns: this.state.columns } : {}),
      latestTick: this.state.latestTick,
      revision: this.state.revision,
      historyReady: this.state.historyReady,
      historyLoading: this.state.historyLoading,
      olderHistoryLoading: this.state.olderHistoryLoading,
      marketDataRevision: market.revision,
      datasetGeneration: this.liveCandle.generation,
      dirtyRange: Object.freeze({ from: dirty.from, to: dirty.to }),
      feedStatus: this.state.feedStatus,
      recovering: this.state.recoveryPending || this.state.recoveryInFlight,
    });
  }

  /** Return the latest immutable snapshot so late subscribers can replay cached history. */
  getSnapshot(): ChartDataPlaneSnapshot {
    return this.snapshot();
  }

  private makeCandleChange(kind: CandleMutationKind, previousRevision: number, from: number, to: number, startedAt = globalThis.performance?.now?.() ?? Date.now(), timestampMs?: number): CandleDatasetChange {
    const change = createCandleDatasetChange({
      datasetKey: this.key, datasetGeneration: this.liveCandle.generation,
      previousRevision, revision: this.state.revision, kind, from, to,
      candleCount: this.canonicalPlane.length, timestampMs,
    });
    chartPerformanceTelemetry.recordCandleChange(this.key, kind,
      Math.max(0, (globalThis.performance?.now?.() ?? Date.now()) - startedAt));
    const interval = CHART_TIMEFRAME_INTERVALS[this.timeframe] || this.timeframe;
    chartPerformanceTelemetry.recordCacheMemory(this.key, historyStore.estimatedBytesFor(this.brokerId, this.instrumentKey, interval));
    chartComputeCoordinator.applyCandleChange(change);
    return change;
  }

  private emit(event: DataPlaneEvent): void {
    const snapshot = event.snapshot || this.snapshot();
    const normalized = { ...event, snapshot } as DataPlaneEvent;
    this.state.subscribers.forEach(listener => {
      try { listener(normalized); } catch { /* a single chart must not break the shared plane */ }
    });
  }

  private syncCanonical(): void {
    const from = Math.max(0, this.state.candles.length - CANONICAL_MAX);
    this.canonicalPlane.replaceHistoricalCandleRows(this.state.candles, from);
  }

  private setCandles(rows: HistoricalCandle[], reason: 'cache' | 'history' | 'older-history'): void {
    const startedAt = globalThis.performance?.now?.() ?? Date.now();
    const previousRevision = this.state.revision;
    this.state.candles = normalizeHistory(rows);
    this.state.columns = undefined;
    this.state.compatibilityCandles = this.state.candles;
    if (this.state.candles.length) {
      marketDataGraph.syncBase(this.instrumentKey, this.timeframe, this.state.candles);

      this.state.revision += 1;
      this.state.compatibilityRevision = this.state.revision;
      this.syncCanonical();
      const change = this.makeCandleChange(reason === 'older-history' ? 'backfill' : 'reset', previousRevision, 0, this.canonicalPlane.length, startedAt);
      this.emit({ type: 'snapshot', reason, snapshot: this.snapshot(), change });
    }
  }

  /** Activate a validated cached history snapshot and replay any pre-history trades in time order. */
  private activateCachedHistory(): void {
    const activation = this.liveCandle.activateCachedHistory();
    this.state.lastAcceptedTradeTimestampMs = undefined;
    this.replayBufferedTicks(activation.ticks);
  }

  private columnarSnapshot(latest?: HistoricalCandle, bucketChanged = false): ChartColumnarSnapshot {
    const market = this.canonicalPlane.market;
    const previous = this.state.columns;
    const count = market.time.length;
    if (!latest) {
      // Historical correction/reconciliation can rebuild the canonical OHLCV
      // arrays without a new live tick. Re-align existing provenance by candle
      // timestamp instead of dropping it or attaching it to the wrong bar.
      const align = <T,>(values: ArrayLike<T> | undefined, fallback: (index: number, timestampMs: number) => T): T[] | undefined => {
        if (!values) return undefined;
        const byTimestamp = new Map<number, T>();
        const previousTime = previous?.time;
        if (previousTime) {
          const length = Math.min(previousTime.length, values.length);
          for (let index = 0; index < length; index += 1) {
            const timestampMs = Number(previousTime[index]) * (previous?.timeUnit === 'seconds' ? 1000 : 1);
            if (Number.isFinite(timestampMs)) byTimestamp.set(timestampMs, values[index]);
          }
        }
        return Array.from({ length: count }, (_, index) => {
          const timestampMs = Number(market.time[index]) * 1000;
          return byTimestamp.get(timestampMs) ?? fallback(index, timestampMs);
        });
      };
      return Object.freeze({
        time: market.time, open: market.open, high: market.high, low: market.low, close: market.close, volume: market.volume,
        timeUnit: 'seconds',
        ...(previous?.source ? { source: align(previous.source, () => 'unknown') } : {}),
        exchangeTime: align(previous?.exchangeTime, (_index, timestampMs) => timestampMs) || Array.from(market.time, value => Number(value) * 1000),
        ...(previous?.ingestedAt ? { ingestedAt: align(previous.ingestedAt, () => Number.NaN) } : {}),
        ...(previous?.phase ? { phase: align(previous.phase, () => 'historical') } : {}),
        ...(previous?.confirmed ? { confirmed: align(previous.confirmed, () => true) } : {}),
        ...(previous?.availableAt ? { availableAt: align(previous.availableAt, () => Number.NaN) } : {}),
        ...(previous?.revision ? { revision: align(previous.revision, () => Number.NaN) } : {}),
        ...(previous?.timeframe ? { timeframe: previous.timeframe } : {}),
      });
    }
    const previousCount = Math.max(0, count - (bucketChanged ? 1 : 0));
    const latestIndex = count - 1;
    const previousTailIndex = previousCount - 1;
    const previousTailWasDeveloping = bucketChanged && previousTailIndex >= 0
      && previous?.phase?.[previousTailIndex] === 'developing';
    const exchangeTimestamp = Date.parse(String(latest.exchangeTimestamp ?? latest.timestamp));
    const ingestedAt = Date.parse(String(latest.ingestedAt ?? ''));
    const exchangeTime = patchImmutableArrayLike(previous?.exchangeTime, count, [
      { index: latestIndex, value: Number.isFinite(exchangeTimestamp) ? exchangeTimestamp : Number.NaN },
    ], index => Number(market.time[index]) * 1000);
    const ingestedTimes = patchImmutableArrayLike(previous?.ingestedAt, count, [
      { index: latestIndex, value: Number.isFinite(ingestedAt) ? ingestedAt : Number.NaN },
    ], () => Number.NaN);
    const phasePatches: Array<{ index: number; value: string }> = [];
    const confirmationPatches: Array<{ index: number; value: boolean }> = [];
    if (previousTailWasDeveloping) {
      phasePatches.push({ index: previousTailIndex, value: 'confirmed' });
      confirmationPatches.push({ index: previousTailIndex, value: true });
    }
    phasePatches.push({ index: latestIndex, value: latest.phase ?? 'developing' });
    confirmationPatches.push({ index: latestIndex, value: latest.confirmed ?? false });
    const phases = patchImmutableArrayLike(previous?.phase, count, phasePatches, () => 'historical');
    const confirmations = patchImmutableArrayLike(previous?.confirmed, count, confirmationPatches, () => true);
    const source = previous?.source
      ? patchImmutableArrayLike(previous.source, count, [
          { index: latestIndex, value: latest.source ?? 'unknown' },
        ], () => 'unknown')
      : undefined;
    const availableAt = previous?.availableAt
      ? patchImmutableArrayLike(previous.availableAt, count, [
          { index: latestIndex, value: Number.NaN },
        ], () => Number.NaN)
      : undefined;
    const revision = previous?.revision
      ? patchImmutableArrayLike(previous.revision, count, [
          { index: latestIndex, value: Number(latest.revision ?? Number.NaN) },
        ], () => Number.NaN)
      : undefined;
    return Object.freeze({ time: market.time, open: market.open, high: market.high, low: market.low, close: market.close, volume: market.volume,
      timeUnit: 'seconds', exchangeTime, ingestedAt: ingestedTimes, phase: phases, confirmed: confirmations,
      timeframe: latest.timeframe || CHART_TIMEFRAME_INTERVALS[this.timeframe] || this.timeframe,
      ...(source ? { source } : {}), ...(availableAt ? { availableAt } : {}), ...(revision ? { revision } : {}) });
  }

  private latestCanonicalCandle(): HistoricalCandle | undefined {
    const view = this.canonicalPlane.read();
    const index = view.length - 1;
    if (index < 0) return undefined;
    return {
      timestamp: new Date(Number(view.time[index]) * 1000).toISOString(),
      open: Number(view.open[index]),
      high: Number(view.high[index]),
      low: Number(view.low[index]),
      close: Number(view.close[index]),
      volume: Number(view.volume[index]) || 0,
    };
  }

  private updateCompatibilityTail(bar: HistoricalCandle, bucketChanged: boolean, previousRevision: number): boolean {
    const hasColumnarHistory = Boolean(this.state.columns);
    const compatibleCacheIsCurrent = this.state.compatibilityCandles.length > 0
      && this.state.compatibilityRevision === previousRevision;

    if (this.state.candles.length > 0) {
      const rows = this.state.candles;
      const last = rows[rows.length - 1];
      if (bucketChanged || !last || Date.parse(last.timestamp) !== Date.parse(bar.timestamp)) rows.push(bar);
      else rows[rows.length - 1] = bar;
      if (rows.length > MAX_HISTORY_CANDLES) rows.splice(0, rows.length - MAX_HISTORY_CANDLES);
      this.state.compatibilityCandles = rows;
      return true;
    }

    if (hasColumnarHistory && !compatibleCacheIsCurrent) {
      // A one-candle tail is not a valid full-history compatibility mirror.
      // Invalidate it instead of letting object consumers mistake it for history.
      this.state.compatibilityCandles = [];
      this.state.compatibilityRevision = -1;
      return false;
    }

    const rows = this.state.compatibilityCandles;
    if (rows.length > 0 && compatibleCacheIsCurrent) {
      const last = rows[rows.length - 1];
      if (bucketChanged || !last || Date.parse(last.timestamp) !== Date.parse(bar.timestamp)) rows.push(bar);
      else rows[rows.length - 1] = bar;
      if (rows.length > MAX_HISTORY_CANDLES) rows.splice(0, rows.length - MAX_HISTORY_CANDLES);
      return true;
    }

    if (!hasColumnarHistory) {
      // Defensive recovery for a typed canonical timeline whose compatibility
      // owner has not yet been materialized.
      this.state.compatibilityCandles = [bar];
      this.state.compatibilityRevision = -1;
    }
    return false;
  }

  private replayBufferedTicks(ticks: readonly NormalizedMarketTick[]): void {
    if (!ticks.length) return;
    // The state machine drains in exchange-time order and resets its ordering
    // watermark, so the accepted post-history deltas can rebuild the forming bar.
    this.state.lastAcceptedTradeTimestampMs = undefined;
    for (const tick of ticks) this.handleTick(tick, true);
    this.state.lastAcceptedTradeTimestampMs = this.liveCandle.lastAcceptedTimestampMs;
  }

  private onTick = (tick: NormalizedMarketTick): void => this.handleTick(tick, false);

  private rememberLatestTick(tick: NormalizedMarketTick, tradeTimeMs?: number): boolean {
    const previousTimeMs = this.state.latestTick
      ? liveTradeTimestampMs(this.state.latestTick)
      : undefined;
    if (tradeTimeMs != null && previousTimeMs != null && tradeTimeMs < previousTimeMs) return false;
    this.state.latestTick = tick;
    return true;
  }

  private handleTick(tick: NormalizedMarketTick, replaying: boolean): void {
    const ingressStartedAt = globalThis.performance?.now?.() ?? Date.now();
    if (String(tick.instrumentKey || '') !== String(this.instrumentKey)) return;
    if (!replaying) chartPerformanceTelemetry.recordPacket(this.key);

    const normalizationStartedAt = globalThis.performance?.now?.() ?? Date.now();
    const price = Number(tick.ltp);
    const tradeTimeMs = liveTradeTimestampMs(tick);
    if (!replaying) {
      const normalizedAt = globalThis.performance?.now?.() ?? Date.now();
      chartPerformanceTelemetry.recordStage(this.key, 'transport', Math.max(0, normalizationStartedAt - ingressStartedAt));
      chartPerformanceTelemetry.recordStage(this.key, 'normalization', Math.max(0, normalizedAt - normalizationStartedAt));
    }
    const hasHistory = this.state.historyReady && this.canonicalPlane.length > 0;
    const lifecyclePending = !this.state.historyReady
      || this.state.historyLoading
      || this.state.recoveryPending
      || this.state.recoveryInFlight;

    // A healthy websocket can still miss an intraday bar without disconnecting.
    // Use exchange timestamps for NSE/BSE same-session gaps; never infer a broker
    // sequence gap from the transport's local receive counter. Resolve the calendar
    // and timeframe once per tick; no network/database work occurs on this path.
    const gapTimeframeSeconds = intradayGapTimeframeSeconds(this.timeframe);
    const sessionCalendar = gapTimeframeSeconds !== null
      ? getChartSessionCalendar(this.instrumentKey)
      : undefined;
    if (!replaying && hasHistory && !lifecyclePending && this.state.feedStatus === 'connected'
      && gapTimeframeSeconds !== null
      && hasUnexpectedIntradayGap({
        instrumentKey: this.instrumentKey,
        previousTradeTimeMs: this.state.lastAcceptedTradeTimestampMs,
        currentTradeTimeMs: tradeTimeMs,
        timeframeSeconds: gapTimeframeSeconds,
        ...(sessionCalendar ? {
          sessionOpenMinute: sessionCalendar.sessionOpenMinute,
          sessionCloseMinute: sessionCalendar.sessionCloseMinute,
          calendarHolidays: sessionCalendar.calendarHolidays,
          specialSessions: sessionCalendar.specialSessions,
        } : {}),
      })) {
      this.state.recoveryPending = true;
      this.liveCandle.bufferTick(tick);
      this.maybeRecoverAfterReconnect();
      if (Number.isFinite(price) && this.rememberLatestTick(tick, tradeTimeMs)) {
        this.emit({ type: 'quote', snapshot: this.snapshot() });
      }
      return;
    }

    if (!replaying && lifecyclePending) this.liveCandle.bufferTick(tick);

    // A quote may update the header while history is cold/recovering, but it must
    // never become a candle until a canonical historical baseline is available.
    if (!hasHistory || (!replaying && (this.state.historyLoading || this.state.recoveryPending || this.state.recoveryInFlight))) {
      if (Number.isFinite(price) && this.rememberLatestTick(tick, tradeTimeMs)) {
        this.emit({ type: 'quote', snapshot: this.snapshot() });
      }
      return;
    }
    if (!Number.isFinite(price) || tradeTimeMs == null) {
      if (this.rememberLatestTick(tick, tradeTimeMs)) this.emit({ type: 'quote', snapshot: this.snapshot() });
      return;
    }

    const computeStartedAt = globalThis.performance?.now?.() ?? Date.now();
    const market = this.canonicalPlane.market;
    const index = market.length - 1;
    const latestPoint = index < 0 ? undefined : market.get(index);
    const latest: HistoricalCandle | undefined = latestPoint ? {
      timestamp: new Date(Number(latestPoint.time) * 1000).toISOString(),
      open: Number(latestPoint.open),
      high: Number(latestPoint.high),
      low: Number(latestPoint.low),
      close: Number(latestPoint.close),
      volume: Number(latestPoint.volume) || 0,
    } : undefined;
    const transition = this.liveCandle.transition(
      tick,
      latest,
      CHART_TIMEFRAME_SECONDS[this.timeframe] || 300,
    );
    chartPerformanceTelemetry.recordCompute(
      this.key,
      Math.max(0, (globalThis.performance?.now?.() ?? Date.now()) - computeStartedAt),
      this.state.revision + 1,
    );
    this.state.lastAcceptedTradeTimestampMs = this.liveCandle.lastAcceptedTimestampMs;

    if (transition.kind === 'out-of-order') return;
    if (transition.kind === 'invalid') {
      if (this.rememberLatestTick(tick, tradeTimeMs)) this.emit({ type: 'quote', snapshot: this.snapshot() });
      return;
    }
    if (!transition.accepted || !transition.changed || !transition.bar) {
      if (this.rememberLatestTick(tick, tradeTimeMs)) this.emit({ type: 'quote', snapshot: this.snapshot() });
      return;
    }

    const ingestionStartedAt = globalThis.performance?.now?.() ?? Date.now();
    const previousRevision = this.state.revision;
    const rawReceivedAt = tick.receivedAtEpoch ?? tick.receivedAt;
    const receivedAtNumber = typeof rawReceivedAt === 'number' ? rawReceivedAt : Number(rawReceivedAt);
    const receivedAtParsed = Number.isFinite(receivedAtNumber) ? (receivedAtNumber > 1e12 ? receivedAtNumber : receivedAtNumber * 1000) : Date.parse(String(rawReceivedAt ?? ''));
    const bar: HistoricalCandle = { ...transition.bar, ...(tick.source === 'fyers' ? { source: 'fyers' as const } : {}),
      exchangeTimestamp: new Date(transition.timestampMs ?? tradeTimeMs).toISOString(),
      ingestedAt: new Date(Number.isFinite(receivedAtParsed) && receivedAtParsed > 0 ? receivedAtParsed : Date.now()).toISOString(),
      timeframe: CHART_TIMEFRAME_INTERVALS[this.timeframe] || this.timeframe, phase: 'developing', confirmed: false,
      ...(Number.isSafeInteger(tick.revision) && Number(tick.revision) >= 0 ? { revision: Number(tick.revision) } : {}) };
    const previousRows = this.state.candles.length ? this.state.candles : this.state.compatibilityCandles;
    const previousTail = previousRows[previousRows.length - 1] || (this.state.columns ? columnarHistoryToCandles(this.state.columns, 1)[0] : undefined);
    if (transition.bucketChanged && previousTail?.phase === 'developing') {
      const confirmedPrevious = { ...previousTail, phase: 'confirmed' as const, confirmed: true };
      for (const rows of [this.state.candles, this.state.compatibilityCandles]) {
        if (rows.length && rows[rows.length - 1]?.timestamp === previousTail.timestamp) rows[rows.length - 1] = confirmedPrevious;
      }
      historyStore.upsertLatest(this.brokerId, this.instrumentKey, CHART_TIMEFRAME_INTERVALS[this.timeframe] || this.timeframe, confirmedPrevious);
    }
    const traceSequence = this.state.revision + 1;
    const canonicalStartedAt = globalThis.performance?.now?.() ?? Date.now();
    marketLatencyTrace.record(this.key, traceSequence, 'feed', ingressStartedAt, canonicalStartedAt);
    const canonicalPoint = {
      time: Math.floor(Date.parse(bar.timestamp) / 1000),
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
      volume: Number(bar.volume) || 0,
    };
    if (transition.bucketChanged || this.canonicalPlane.length === 0) this.canonicalPlane.market.append(canonicalPoint);
    else this.canonicalPlane.market.updateLast(canonicalPoint);
    marketLatencyTrace.record(
      this.key,
      traceSequence,
      'canonical',
      canonicalStartedAt,
      globalThis.performance?.now?.() ?? Date.now(),
    );

    const wasColumnar = Boolean(this.state.columns);
    this.rememberLatestTick(tick, tradeTimeMs);
    const fullCompatibility = this.updateCompatibilityTail(bar, transition.bucketChanged, previousRevision);

    if (wasColumnar) {
      this.state.columns = this.columnarSnapshot(bar, transition.bucketChanged);
      this.state.candles = [];
    } else {
      this.state.columns = undefined;
      if (this.state.candles.length > 0) this.state.compatibilityCandles = this.state.candles;
    }

    this.state.revision += 1;
    this.state.compatibilityRevision = fullCompatibility ? this.state.revision : -1;
    if (!transition.bucketChanged) chartPerformanceTelemetry.recordFormingBarReplaceLast(this.key);
    marketDataGraph.updateBaseLast(this.instrumentKey, this.timeframe, bar);
    historyStore.upsertLatest(
      this.brokerId,
      this.instrumentKey,
      CHART_TIMEFRAME_INTERVALS[this.timeframe] || this.timeframe,
      bar,
    );
    const change = this.makeCandleChange(transition.bucketChanged ? 'append' : 'replace', previousRevision, Math.max(0, this.canonicalPlane.length - 1), this.canonicalPlane.length, ingestionStartedAt, Date.parse(bar.timestamp));
    this.emit({ type: 'tick', bucketChanged: transition.bucketChanged, transition: transition.kind, snapshot: this.snapshot(), change });
    chartPerformanceTelemetry.recordStage(
      this.key,
      'ingestion',
      Math.max(0, (globalThis.performance?.now?.() ?? Date.now()) - ingestionStartedAt),
    );
  }

  private onFeedStatus(status: MarketFeedStatus): void {
    const previous = this.state.feedStatus;
    if (previous === status) return;
    this.state.feedStatus = status;
    if (previous === 'connected' && status !== 'connected') this.state.recoveryPending = true;
    if (status === 'connected' && this.state.recoveryPending) this.maybeRecoverAfterReconnect();
    this.emit({
      type: 'status',
      status: status === 'connected' && !this.state.recoveryPending && !this.state.recoveryInFlight ? 'ready' : 'loading',
      snapshot: this.snapshot(),
    });
  }

  private maybeRecoverAfterReconnect(): void {
    if (!this.state.recoveryPending || this.state.recoveryInFlight || this.disposed) return;
    if (this.state.consumers <= 0 || this.state.feedStatus !== 'connected') return;
    if (this.state.recoveryRetryTimer) return;
    if (!this.state.historyReady || this.state.historyLoading || this.canonicalPlane.length === 0) return;

    // A flapping socket must not turn every reconnect into another history request.
    // Keep the recovery pending and retry once the bounded cooldown expires.
    const retryDelay = Math.max(0, 5_000 - (Date.now() - this.state.lastRecoveryAt));
    if (this.state.lastRecoveryAt > 0 && retryDelay > 0) {
      this.state.recoveryRetryTimer = setTimeout(() => {
        this.state.recoveryRetryTimer = undefined;
        this.maybeRecoverAfterReconnect();
      }, retryDelay);
      return;
    }

    this.state.recoveryPending = false;
    this.state.recoveryInFlight = true;
    this.state.lastRecoveryAt = Date.now();
    const generation = this.liveCandle.beginHistoryLoad('recovery');
    const interval = CHART_TIMEFRAME_INTERVALS[this.timeframe] || this.timeframe;
    const requested = Math.max(100, Math.min(2_000, initialHistoryCandles(this.timeframe)));
    this.emit({ type: 'status', status: 'loading', snapshot: this.snapshot() });

    void tradingCoreRuntime.getHistoricalDataColumns(this.instrumentKey, interval, undefined, requested)
      .then(columns => {
        if (this.disposed || !this.liveCandle.isCurrentGeneration(generation)) return;
        const correctedBars = columns?.time.length ? this.reconcileRecentColumnarHistory(columns) : 0;
        const reconciled = Boolean(columns?.time.length);
        const pending = this.liveCandle.drainPendingTicks(generation);
        this.state.recoveryInFlight = false;
        this.state.historyReady = this.canonicalPlane.length > 0;
        this.state.lastAcceptedTradeTimestampMs = undefined;
        // An empty/invalid response is not proof that the gap was repaired. Keep the
        // last valid candles and retry after the existing five-second recovery cooldown.
        this.state.recoveryPending = !reconciled;
        this.replayBufferedTicks(pending);
        this.emit({ type: 'snapshot', reason: 'recovery', correctedBars, snapshot: this.snapshot() });
        this.emit({ type: 'status', status: reconciled ? 'ready' : 'loading', snapshot: this.snapshot() });
        if (!reconciled) this.maybeRecoverAfterReconnect();
      })
      .catch(() => {
        if (this.disposed || !this.liveCandle.isCurrentGeneration(generation)) return;
        const pending = this.liveCandle.drainPendingTicks(generation);
        this.state.recoveryInFlight = false;
        this.state.recoveryPending = true;
        this.state.lastAcceptedTradeTimestampMs = undefined;
        this.replayBufferedTicks(pending);
        // Keep the last valid canonical snapshot. Recovery failure must not blank
        // the chart or replace it with an LTP-only candle. Retry within cooldown.
        this.emit({ type: 'snapshot', reason: 'recovery', correctedBars: 0, snapshot: this.snapshot() });
        this.emit({ type: 'status', status: 'loading', snapshot: this.snapshot() });
        this.maybeRecoverAfterReconnect();
      })
      .finally(() => {
        if (this.liveCandle.isCurrentGeneration(generation)) this.state.recoveryInFlight = false;
      });
  }

  /** Reconcile recent broker corrections directly into canonical columns, preserving the live tail. */
  private reconcileRecentColumnarHistory(columns: {
    time: ArrayLike<number>;
    open: ArrayLike<number>;
    high: ArrayLike<number>;
    low: ArrayLike<number>;
    close: ArrayLike<number>;
    volume: ArrayLike<number>;
    timeUnit?: 'milliseconds' | 'seconds';
  }): number {
    const incoming = normalizeHistory(columnarHistoryToCandles(columns, 500));
    if (!incoming.length) return 0;
    const startedAt = globalThis.performance?.now?.() ?? Date.now();
    const previousChartRevision = this.state.revision;
    const before = this.canonicalPlane.revision;
    const view = this.canonicalPlane.read();
    const tailIndex = view.length - 1;
    const tailTimeSeconds = tailIndex >= 0 ? Number(view.time[tailIndex]) : Number.NaN;
    let correctedBars = 0;
    const reconciled = incoming.map(row => {
      const timestampSeconds = Math.floor(Date.parse(row.timestamp) / 1000);
      let lo = 0, hi = view.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (Number(view.time[mid]) < timestampSeconds) lo = mid + 1;
        else hi = mid;
      }
      if (lo >= view.length || Number(view.time[lo]) !== timestampSeconds) {
        // Backfill may recover bars entirely missed during a websocket outage,
        // not just corrections to timestamps already present in the chart.
        correctedBars += 1;
        return row;
      }

      const isTail = lo === tailIndex && timestampSeconds === tailTimeSeconds;
      const old = {
        open: Number(view.open[lo]), high: Number(view.high[lo]), low: Number(view.low[lo]),
        close: Number(view.close[lo]), volume: Number(view.volume[lo]) || 0,
      };
      if (isTail) {
        return {
          ...row,
          open: old.open,
          high: Math.max(old.high, row.high),
          low: Math.min(old.low, row.low),
          close: old.close,
          volume: Math.max(old.volume, row.volume),
        };
      }
      if (old.open !== row.open || old.high !== row.high || old.low !== row.low
        || old.close !== row.close || old.volume !== row.volume) correctedBars += 1;
      return row;
    });

    const priorOldestTime = view.length ? Number(view.time[0]) * 1000 : Number.POSITIVE_INFINITY;
    const incomingOldestTime = incoming.reduce((min, row) => Math.min(min, Date.parse(row.timestamp)), Number.POSITIVE_INFINITY);
    const mutationKind: CandleMutationKind = incomingOldestTime < priorOldestTime ? 'backfill' : 'correction';
    this.canonicalPlane.reconcileHistoricalCandleRows(reconciled);
    if (this.canonicalPlane.revision === before) return 0;

    this.state.columns = this.columnarSnapshot();
    this.state.candles = [];
    this.state.compatibilityCandles = [];
    this.state.compatibilityRevision = -1;
    this.state.revision += 1;
    const interval = CHART_TIMEFRAME_INTERVALS[this.timeframe] || this.timeframe;
    historyStore.mergeInto(this.brokerId, this.instrumentKey, interval, reconciled, MAX_HISTORY_CANDLES);
    const latest = this.latestCanonicalCandle();
    if (latest) historyStore.upsertLatest(this.brokerId, this.instrumentKey, interval, latest);

    // Secondary-timeframe/CoreSpirit graph consumers have an object-row bridge.
    // Rebuild it once for a recovery revision, not on each live tick; immediately
    // discard the compatibility mirror so the canonical typed tape stays primary.
    const mirror = this.getCompatibilityCandles(MAX_HISTORY_CANDLES);
    marketDataGraph.syncBase(this.instrumentKey, this.timeframe, mirror);
    this.state.compatibilityCandles = [];
    this.state.compatibilityRevision = -1;
    const change = this.makeCandleChange(mutationKind, previousChartRevision, 0, this.canonicalPlane.length, startedAt);
    this.emit({ type: 'snapshot', reason: 'recovery', correctedBars, snapshot: this.snapshot(), change });
    return correctedBars;
  }

  private start(): void {
    if (this.state.idleTimer) { clearTimeout(this.state.idleTimer); this.state.idleTimer = undefined; }
    if (this.state.evictionTimer) { clearTimeout(this.state.evictionTimer); this.state.evictionTimer = undefined; }
    if (this.disposed) return;
    if (!this.state.marketStop) {
      const marketKey = chartMarketKey(this.brokerId, this.instrumentKey);
      const syncMarketSnapshot = () => {
        const marketSnapshot = chartMarketStore.getSnapshot(marketKey);
        const statusRevision = Number(marketSnapshot.statusRevision) || 0;
        // The shared store can be cleared/recreated when a broker session changes.
        // Accept a lower positive revision as a new status epoch instead of silently
        // ignoring every status from the replacement entry.
        if (
          marketSnapshot.status &&
          statusRevision > 0 &&
          (statusRevision !== this.state.marketStatusRevision || marketSnapshot.status !== this.state.feedStatus)
        ) {
          this.state.marketStatusRevision = statusRevision;
          this.onFeedStatus(marketSnapshot.status);
        }
        const tick = chartMarketStore.getTick(marketKey);
        if (tick) this.onTick(tick);
      };
      this.state.marketStop = chartMarketStore.subscribe(marketKey, syncMarketSnapshot);
      // Attach the listener before acquiring the socket so synchronous connection
      // status and the most recent tick cannot be lost during subscription setup.
      syncMarketSnapshot();
      this.state.feedStop = acquireSharedChartMarketFeed(this.brokerId, this.instrumentKey);
      if (this.state.recoveryPending) this.maybeRecoverAfterReconnect();
      const cachedTick = chartMarketStore.getTick(marketKey) ?? tradingCoreRuntime.getMarketSnapshot(this.instrumentKey);
      if (cachedTick) this.onTick(cachedTick);
    }
    // Do not start object history here. The chart runtime and Vela provider explicitly
    // call ensureReady(), which tries typed columnar data first and falls back only
    // when the compact endpoint is unsupported. This avoids a first-load race.
  }

  private stopAfterIdle(): void {
    if (this.state.idleTimer) clearTimeout(this.state.idleTimer);
    this.state.idleTimer = setTimeout(() => {
      if (this.state.consumers > 0) return;
      if (this.state.recoveryRetryTimer) clearTimeout(this.state.recoveryRetryTimer);
      this.state.recoveryRetryTimer = undefined;
      this.state.marketStop?.();
      this.state.marketStop = undefined;
      this.state.feedStop?.();
      this.state.feedStop = undefined;
      if (this.state.evictionTimer) clearTimeout(this.state.evictionTimer);
      this.state.evictionTimer = setTimeout(() => {
        this.state.evictionTimer = undefined;
        void trimChartDataPlaneRegistry({ maxEntries: MAX_CHART_DATA_PLANES, maxIdleMs: MAX_IDLE_CHART_PLANE_MS });
      }, MAX_IDLE_CHART_PLANE_MS);
      void trimChartDataPlaneRegistry({ maxEntries: MAX_CHART_DATA_PLANES });
    }, IDLE_HOLD_MS);
  }

  /** Hold dataset memory without starting a market transport subscription. */
  retain(): () => void {
    if (this.disposed) throw new Error(`ChartDataPlane '${this.key}' has been evicted`);
    this.state.consumers += 1;
    const releaseGraphPin = marketDataGraph.retainSymbol(this.instrumentKey);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      releaseGraphPin();
      this.state.consumers = Math.max(0, this.state.consumers - 1);
      registryLastUsedAt.set(this.key, Date.now());
      if (this.state.consumers === 0) this.stopAfterIdle();
    };
  }

  acquire(): () => void {
    const release = this.retain();
    try {
      this.start();
      return release;
    } catch (error) {
      release();
      throw error;
    }
  }

  subscribe(listener: Subscriber): () => void {
    this.state.subscribers.add(listener);
    const release = this.acquire();
    listener({ type: 'snapshot', reason: 'cache', snapshot: this.snapshot() });
    return () => {
      this.state.subscribers.delete(listener);
      release();
    };
  }

  private activeWindow(rows: HistoricalCandle[], limitOverride?: number): HistoricalCandle[] {
    const limit = Math.max(initialHistoryCandles(this.timeframe), Math.min(MAX_HISTORY_CANDLES, Math.floor(Number(limitOverride) || initialHistoryCandles(this.timeframe))));
    return rows.length > limit ? rows.slice(-limit) : rows;
  }

  private mergeOlder(rows: HistoricalCandle[], reason: 'older-history', requestedLimit?: number): HistoricalCandle[] {
    const startedAt = globalThis.performance?.now?.() ?? Date.now();
    const previousRevision = this.state.revision;
    const wasColumnar = Boolean(this.state.columns);
    const currentRows = this.state.candles.length
      ? this.state.candles
      : this.getCompatibilityCandles(MAX_HISTORY_CANDLES);
    const previousLength = currentRows.length;
    const merged = normalizeHistory([...rows, ...currentRows]);
    if (!merged.length) return this.state.candles;
    this.state.revision += 1;

    if (wasColumnar) {
      // Backfill changes the canonical timeline, not the chart's storage contract.
      // Reconcile the prepend into the existing typed tape and keep Vela on its
      // columnar snapshot; do not demote every chart to the object-row fallback.
      this.canonicalPlane.reconcileHistoricalCandleRows(merged);
      this.state.columns = this.columnarSnapshot();
      this.state.candles = [];
      this.state.compatibilityCandles = merged;
      this.state.compatibilityRevision = this.state.revision;
    } else {
      this.state.candles = merged;
      this.state.columns = undefined;
      this.state.compatibilityCandles = merged;
      this.state.compatibilityRevision = -1;
      this.syncCanonical();
    }
    marketDataGraph.syncBase(this.instrumentKey, this.timeframe, merged);
    const olderAdded = Math.max(0, merged.length - previousLength);
    const change = this.makeCandleChange('backfill', previousRevision, 0, this.canonicalPlane.length, startedAt);
    this.emit({ type: 'snapshot', reason, snapshot: this.snapshot(), change, olderAdded, requestedLimit });
    return merged;
  }

  private setColumnarHistory(columns: { time: ArrayLike<number>; open: ArrayLike<number>; high: ArrayLike<number>; low: ArrayLike<number>; close: ArrayLike<number>; volume: ArrayLike<number>; timeUnit?: 'milliseconds' | 'seconds'; source?: ArrayLike<string>; phase?: ArrayLike<string>; confirmed?: ArrayLike<boolean>; availableAt?: ArrayLike<number>; revision?: ArrayLike<number>; exchangeTime?: ArrayLike<number>; ingestedAt?: ArrayLike<number>; timeframe?: string }, requestedLimit: number, reason: 'cache' | 'history'): HistoricalCandle[] {
    const startedAt = globalThis.performance?.now?.() ?? Date.now();
    const previousRevision = this.state.revision;
    const candlesForCache = columnarHistoryToCandles(columns, Math.min(MAX_HISTORY_CANDLES, requestedLimit));
    if (!candlesForCache.length) return [];
    const retainedForCache = candlesForCache.slice(-MAX_HISTORY_CANDLES);

    // Critical render path: keep Vela on the typed columnar representation. The
    // OHLCV object array is retained only as a cold compatibility cache.
    this.state.columns = columns;
    this.state.candles = [];
    this.state.compatibilityCandles = retainedForCache;
    this.state.compatibilityRevision = this.state.revision + 1;
    this.state.revision += 1;
    this.canonicalPlane.replaceColumns(columns, Math.max(0, columns.time.length - retainedForCache.length));

    const interval = CHART_TIMEFRAME_INTERVALS[this.timeframe] || this.timeframe;
    historyStore.set(this.brokerId, this.instrumentKey, interval, retainedForCache, Math.min(MAX_HISTORY_CANDLES, Math.max(requestedLimit, retainedForCache.length)));
    this.state.lastHistoryLoadAt = Date.now();
    this.state.olderHistoryExhausted = false;
    this.state.historyReady = true;
    const change = this.makeCandleChange('reset', previousRevision, 0, this.canonicalPlane.length, startedAt);
    this.emit({ type: 'snapshot', reason, snapshot: this.snapshot(), change });
    return retainedForCache;
  }

  /** Materialize the compatibility object view once per columnar revision. Vela rendering never needs this. */
  getCompatibilityCandles(limitOverride?: number): HistoricalCandle[] {
    if (this.state.candles.length) return this.activeWindow(this.state.candles, limitOverride);
    if (this.state.compatibilityCandles.length && this.state.compatibilityRevision === this.state.revision) {
      return this.activeWindow(this.state.compatibilityCandles, limitOverride);
    }
    if (!this.state.columns) return [];
    const materialized=columnarHistoryToCandles(this.state.columns, Math.min(MAX_HISTORY_CANDLES, Number(limitOverride)||MAX_HISTORY_CANDLES));
    this.state.compatibilityCandles=materialized;
    this.state.compatibilityRevision=this.state.revision;
    return this.activeWindow(materialized, limitOverride);
  }

  /**
   * Compatibility entry point retained for Vela call sites. Always try the typed
   * columnar path first; the shared loader falls back to object candles only when
   * the provider cannot serve columns.
   */
  ensureReadyHistory(limitOverride?: number): Promise<HistoricalCandle[]> {
    return this.ensureReady(limitOverride);
  }

  /**
   * Warm a rarely-used dataset without competing with a selected chart. If the user
   * selects it while queued, the foreground request promotes this same single-flight.
   */
  prewarmHistory(limitOverride?: number): Promise<number> {
    const interval = CHART_TIMEFRAME_INTERVALS[this.timeframe] || this.timeframe;
    const baseLimit = initialHistoryCandles(this.timeframe);
    const requestedLimit = Number.isFinite(Number(limitOverride))
      ? Math.max(baseLimit, Math.min(2_000, Math.floor(Number(limitOverride))))
      : baseLimit;
    const residentCount = () => Math.max(
      historyStore.get(this.brokerId, this.instrumentKey, interval)?.length ?? 0,
      this.state.columns?.time.length ?? 0,
      this.state.candles.length,
      this.canonicalPlane.length,
    );
    const ensureRequestedHistory = (): Promise<number> => {
      const cachedCount = residentCount();
      if (cachedCount >= requestedLimit) return Promise.resolve(cachedCount);
      const requestKey = `${this.key}:initial:${requestedLimit}`;
      const generation = this.liveCandle.generation;
      return chartHistoryCoordinator.request(requestKey, async () => {
        const rows = await tradingCoreRuntime.getHistoricalData(this.instrumentKey, interval, undefined, requestedLimit);
        const normalized = normalizeHistory(rows);
        if (this.disposed || !this.liveCandle.isCurrentGeneration(generation)) {
          chartPerformanceTelemetry.recordStaleResponse(this.key);
          return [];
        }
        if (normalized.length) historyStore.set(this.brokerId, this.instrumentKey, interval, normalized, requestedLimit);
        chartPerformanceTelemetry.recordCacheMemory(this.key, historyStore.estimatedBytesFor(this.brokerId, this.instrumentKey, interval));
        return normalized;
      }, 'warm').then(rows => rows.length);
    };
    // If a visible chart is still loading its small first window, let that request finish
    // and then fetch the larger background window only if it is not already cached.
    if (this.state.historyPromise) return this.state.historyPromise.then(() => ensureRequestedHistory());
    return ensureRequestedHistory();
  }
  /** Cold-start columnar loader used by Vela's native renderer. Falls back to the ordinary broker path when unsupported. */
  async ensureReadyColumns(limitOverride?: number): Promise<HistoricalCandle[]> {
    const interval = CHART_TIMEFRAME_INTERVALS[this.timeframe] || this.timeframe;
    const baseLimit = initialHistoryCandles(this.timeframe);
    const requestedLimit = Number.isFinite(Number(limitOverride)) ? Math.max(baseLimit, Math.min(MAX_HISTORY_CANDLES, Math.floor(Number(limitOverride)))) : baseLimit;
    const inFlight = this.state.historyPromise;
    if (inFlight) {
      const inFlightLimit = this.state.historyPromiseLimit ?? baseLimit;
      if (inFlightLimit >= requestedLimit) return inFlight;
      return inFlight.catch(() => []).then(() => {
        const resident = Math.max(this.state.candles.length, this.state.columns?.time.length ?? 0, this.state.compatibilityCandles.length);
        if (resident >= requestedLimit) return this.state.candles.length
          ? this.activeWindow(this.state.candles, requestedLimit)
          : this.getCompatibilityCandles(requestedLimit);
        return this.ensureReadyColumns(requestedLimit);
      });
    }
    if (this.state.historyReady && (this.state.candles.length || this.state.columns?.time.length)) {
      const residentCount = Math.max(this.state.candles.length, this.state.columns?.time.length ?? 0, this.state.compatibilityCandles.length);
      if (!this.state.historyLoading && !this.state.recoveryPending && !this.state.recoveryInFlight && this.liveCandle.buffering) {
        this.activateCachedHistory();
      }
      if (residentCount >= requestedLimit) {
        if (this.state.candles.length) return this.activeWindow(this.state.candles, requestedLimit);
        if (this.state.columns?.time.length) return this.getCompatibilityCandles(requestedLimit);
      }
      // A short cache is valid for first paint, not proof that the 2,000-bar
      // request is complete. Keep it visible while the missing range is fetched.
    }
    await historyStore.hydrate(this.brokerId, this.instrumentKey, interval);
    const fresh = historyStore.get(this.brokerId, this.instrumentKey, interval);
    if (fresh?.length) {
      const active = this.activeWindow(fresh, requestedLimit);
      const residentCount = Math.max(this.state.candles.length, this.state.columns?.time.length ?? 0, this.state.compatibilityCandles.length);
      if (!this.state.historyReady || active.length > residentCount || !this.canonicalPlane.length) {
        this.state.olderHistoryExhausted = false;
        this.setCandles(active, 'cache');
      }
      this.state.historyReady = this.canonicalPlane.length > 0;
      if (this.state.historyReady) this.activateCachedHistory();
      if (fresh.length >= requestedLimit) return this.state.candles.length ? this.state.candles : active;
      // Don't return a three-session cache as though it fulfilled the target window.
    }
    const stale = historyStore.getStale(this.brokerId, this.instrumentKey, interval);
    if (stale?.length) {
      const active = this.activeWindow(stale, requestedLimit);
      this.state.historyReady = true;
      this.state.olderHistoryExhausted = false;
      this.setCandles(active, 'cache');
      this.activateCachedHistory();
      // SWR: stale candles paint immediately; network refresh proceeds in the same single-flight.
    }
    this.state.historyLoading = true;
    const generation = this.liveCandle.beginHistoryLoad('history');
    this.emit({ type: 'status', status: 'loading', snapshot: this.snapshot() });
    const requestKey = `${this.key}:initial-columns:${requestedLimit}`;
    const historyStartedAt = globalThis.performance?.now?.() ?? Date.now();
    const promise = chartHistoryCoordinator.request(requestKey, () => tradingCoreRuntime.getHistoricalDataColumns(this.instrumentKey, interval, undefined, requestedLimit), 'initial')
      .then(columns => {
        if (this.disposed || !this.liveCandle.isCurrentGeneration(generation)) {
          chartPerformanceTelemetry.recordStaleResponse(this.key);
          return this.getCompatibilityCandles(requestedLimit);
        }
        if (!columns || columns.time.length === 0) {
          // Let the object-history fallback own its own generation. The outer
          // finally block is generation-guarded and cannot clear the new request.
          this.state.historyPromise = undefined;
          this.state.historyPromiseLimit = undefined;
          return this.ensureHistory(requestedLimit);
        }
        const active = this.setColumnarHistory(columns, requestedLimit, 'history');
        if (!active.length) throw new Error('No historical candles available');
        const buffered = this.liveCandle.drainPendingTicks(generation);
        this.state.lastAcceptedTradeTimestampMs = undefined;
        this.replayBufferedTicks(buffered);
        chartPerformanceTelemetry.recordHistoryLoad(this.key, 'initial', Math.max(0, (globalThis.performance?.now?.() ?? Date.now()) - historyStartedAt), active.length);
        this.emit({ type: 'status', status: 'ready', snapshot: this.snapshot() });
        return active;
      })
      .catch(error => {
        if (this.disposed || !this.liveCandle.isCurrentGeneration(generation)) {
          return this.getCompatibilityCandles(requestedLimit);
        }
        const message = String((error as any)?.message || error || 'Historical candles unavailable');
        this.liveCandle.failHistoryLoad(generation, true);
        this.emit({ type: 'status', status: 'error', error: message, snapshot: this.snapshot() });
        throw error;
      })
      .finally(() => {
        if (!this.liveCandle.isCurrentGeneration(generation)) return;
        this.state.historyLoading = false;
        if (this.state.historyPromise === promise) {
          this.state.historyPromise = undefined;
          this.state.historyPromiseLimit = undefined;
        }
        if (this.state.historyReady) this.emit({ type: 'status', status: 'ready', snapshot: this.snapshot() });
        if (this.state.recoveryPending && this.state.feedStatus === 'connected') this.maybeRecoverAfterReconnect();
      });
    this.state.historyPromise = promise;
    this.state.historyPromiseLimit = requestedLimit;
    return promise;
  }
  private async ensureHistory(limitOverride?: number): Promise<HistoricalCandle[]> {
    const interval = CHART_TIMEFRAME_INTERVALS[this.timeframe] || this.timeframe;
    const baseLimit = initialHistoryCandles(this.timeframe);
    const requestedLimit = Number.isFinite(Number(limitOverride)) ? Math.max(baseLimit, Math.min(MAX_HISTORY_CANDLES, Math.floor(Number(limitOverride)))) : baseLimit;
    const inFlight = this.state.historyPromise;
    if (inFlight) {
      const inFlightLimit = this.state.historyPromiseLimit ?? baseLimit;
      if (inFlightLimit >= requestedLimit) return inFlight;
      return inFlight.catch(() => []).then(() => {
        const resident = Math.max(this.state.candles.length, this.state.columns?.time.length ?? 0, this.state.compatibilityCandles.length);
        if (resident >= requestedLimit) return this.state.candles.length
          ? this.activeWindow(this.state.candles, requestedLimit)
          : this.getCompatibilityCandles(requestedLimit);
        return this.ensureHistory(requestedLimit);
      });
    }
    const initialLimit = requestedLimit;
    const residentCount = Math.max(this.state.candles.length, this.state.columns?.time.length ?? 0, this.state.compatibilityCandles.length);
    if (this.state.historyReady && residentCount >= requestedLimit) {
      if (this.state.candles.length) return this.activeWindow(this.state.candles, requestedLimit);
      return this.getCompatibilityCandles(requestedLimit);
    }
    await historyStore.hydrate(this.brokerId, this.instrumentKey, interval);
    const fresh = historyStore.get(this.brokerId, this.instrumentKey, interval);
    const stale = historyStore.getStale(this.brokerId, this.instrumentKey, interval);
    if (fresh?.length) {
      const active = this.activeWindow(fresh, requestedLimit);
      if (!this.state.historyReady || this.state.candles.length < active.length || !this.canonicalPlane.length) {
        this.state.olderHistoryExhausted = false;
        this.setCandles(active, 'cache');
      }
      this.state.historyReady = this.canonicalPlane.length > 0;
      if (this.state.historyReady) {
        this.activateCachedHistory();
        this.emit({ type: 'status', status: 'ready', snapshot: this.snapshot() });
      }
      if (fresh.length >= requestedLimit) return this.state.candles.length ? this.state.candles : active;
      // Keep partial cache on-screen but continue to request the complete window.
    }
    if (stale?.length && !this.state.candles.length) {
      this.state.olderHistoryExhausted = false;
      this.setCandles(this.activeWindow(stale, requestedLimit), 'cache');
      this.state.historyReady = this.canonicalPlane.length > 0;
      if (this.state.historyReady) this.activateCachedHistory();
    }

    this.state.historyLoading = true;
    const generation = this.liveCandle.beginHistoryLoad('history');
    this.emit({ type: 'status', status: 'loading', snapshot: this.snapshot() });
    const requestKey = `${this.key}:initial:${initialLimit}`;
    const historyStartedAt = globalThis.performance?.now?.() ?? Date.now();
    const promise = chartHistoryCoordinator.request(requestKey, () => tradingCoreRuntime.getHistoricalData(this.instrumentKey, interval, undefined, initialLimit), 'initial')
      .then(rows => {
        if (this.disposed || !this.liveCandle.isCurrentGeneration(generation)) {
          chartPerformanceTelemetry.recordStaleResponse(this.key);
          return this.getCompatibilityCandles(initialLimit);
        }
        const normalized = normalizeHistory(rows);
        if (!normalized.length) throw new Error('No historical candles available');
        historyStore.set(this.brokerId, this.instrumentKey, interval, normalized, Math.min(MAX_HISTORY_CANDLES, Math.max(initialLimit, normalized.length)));
        this.state.lastHistoryLoadAt = Date.now();
        this.state.olderHistoryExhausted = false;
        const active = this.activeWindow(normalized);
        this.setCandles(active, 'history');
        this.state.historyReady = this.canonicalPlane.length > 0;
        const buffered = this.liveCandle.drainPendingTicks(generation);
        this.state.lastAcceptedTradeTimestampMs = undefined;
        this.replayBufferedTicks(buffered);
        chartPerformanceTelemetry.recordHistoryLoad(this.key, 'initial', Math.max(0, (globalThis.performance?.now?.() ?? Date.now()) - historyStartedAt), active.length);
        this.emit({ type: 'status', status: 'ready', snapshot: this.snapshot() });
        return active;
      })
      .catch(error => {
        if (this.disposed || !this.liveCandle.isCurrentGeneration(generation)) {
          return this.getCompatibilityCandles(initialLimit);
        }
        const message = String((error as any)?.message || error || 'Historical candles unavailable');
        if (this.state.historyReady && this.canonicalPlane.length > 0) {
          const buffered = this.liveCandle.drainPendingTicks(generation);
          this.state.lastAcceptedTradeTimestampMs = undefined;
          this.replayBufferedTicks(buffered);
          this.emit({ type: 'status', status: 'ready', snapshot: this.snapshot() });
          return this.state.candles.length ? this.state.candles : this.getCompatibilityCandles(initialLimit);
        }
        this.state.historyReady = false;
        this.liveCandle.failHistoryLoad(generation, true);
        this.emit({ type: 'status', status: 'error', error: message, snapshot: this.snapshot() });
        throw error;
      })
      .finally(() => {
        if (!this.liveCandle.isCurrentGeneration(generation)) return;
        this.state.historyLoading = false;
        if (this.state.historyPromise === promise) {
          this.state.historyPromise = undefined;
          this.state.historyPromiseLimit = undefined;
        }
        if (this.state.historyReady) this.emit({ type: 'status', status: 'ready', snapshot: this.snapshot() });
        if (this.state.recoveryPending && this.state.feedStatus === 'connected') this.maybeRecoverAfterReconnect();
      });
    this.state.historyPromise = promise;
    this.state.historyPromiseLimit = initialLimit;
    return promise;
  }

  /** Cold-start contract: use the compact columnar path first, then fall back to object history. */
  ensureReady(limit?: number): Promise<HistoricalCandle[]> {
    return this.ensureReadyColumns(limit).catch(() => this.ensureHistory(limit));
  }

  private retainedHistoryCount(): number {
    return Math.max(this.state.candles.length, this.state.columns?.time.length ?? 0,
      this.state.compatibilityCandles.length);
  }

  /** Load a declared study lookback using bounded, low-priority older pages. */
  async ensureHistoryDepth(requiredBars: number): Promise<number> {
    const target = Math.max(initialHistoryCandles(this.timeframe),
      Math.min(MAX_HISTORY_CANDLES, Math.ceil(Number(requiredBars) || 0)));
    await this.ensureReadyHistory(Math.min(MAX_HISTORY_CANDLES, target));
    let available = this.retainedHistoryCount();
    let pages = 0;
    const maxPages = Math.min(192, Math.ceil(Math.max(0, target - available) / 250) + 4);
    while (available < target && !this.state.olderHistoryExhausted && pages < maxPages) {
      const before = available;
      await this.loadOlderHistory('warm', { visibleBars: Math.min(375, target - available) });
      available = this.retainedHistoryCount();
      pages += 1;
      if (available <= before) break;
    }
    return available;
  }

  /** True once the requested history is resident or the source confirms exhaustion. */
  isHistoryDepthSatisfied(requiredBars: number): boolean {
    const target = Math.max(0, Math.ceil(Number(requiredBars) || 0));
    return this.retainedHistoryCount() >= target || this.state.olderHistoryExhausted;
  }

  isOlderHistoryExhausted(): boolean {
    return this.state.olderHistoryExhausted;
  }

  /** Borrow the shared typed-array market view. No candle objects are created. */
  readCanonical() {
    return this.canonicalPlane.read();
  }

  /** The shared canonical data plane for advanced TCO consumers. */
  canonicalDataPlane(): CanonicalDataPlane {
    return this.canonicalPlane;
  }

  async loadOlderHistory(priority: 'visible' | 'warm' = 'visible', demand?: { visibleBars?: number }): Promise<HistoricalCandle[]> {
    const currentRows = this.state.candles.length
      ? this.state.candles
      : this.getCompatibilityCandles(MAX_HISTORY_CANDLES);
    if (this.state.olderHistoryPromise) {
      if (priority === 'visible' && this.state.olderHistoryPriority === 'warm' && this.state.olderHistoryRequestKey) {
        chartHistoryCoordinator.promote(this.state.olderHistoryRequestKey, 'visible');
        this.state.olderHistoryPriority = 'visible';
      }
      return this.state.olderHistoryPromise;
    }
    if (!this.state.historyReady || this.state.olderHistoryExhausted || currentRows.length >= MAX_HISTORY_CANDLES) {
      return currentRows;
    }
    const oldest = currentRows[0];
    if (!oldest?.timestamp) return currentRows;
    const interval = CHART_TIMEFRAME_INTERVALS[this.timeframe] || this.timeframe;
    const visibleBars = Math.max(1, Math.ceil(Number(demand?.visibleBars) || historyPageCandles(this.timeframe)));
    const limit = demand?.visibleBars ? historyDemandPageCandles(this.timeframe, visibleBars) : historyPageCandles(this.timeframe);
    const requestKey = `${this.key}:older:${oldest.timestamp}:${limit}`;
    const now = Date.now();
    if (this.state.lastOlderRequestKey === requestKey && now < this.state.olderRequestCooldownUntil) return this.state.candles;
    this.state.lastOlderRequestKey = requestKey;
    this.state.olderRequestCooldownUntil = now + 300;
    const cachedOlder = historyStore.getBefore(this.brokerId, this.instrumentKey, interval, oldest.timestamp, limit);
    if (cachedOlder.length) return this.mergeOlder(cachedOlder, 'older-history', limit);

    if (priority === 'visible') {
      this.state.olderHistoryLoading = true;
      this.emit({ type: 'status', status: 'loading', snapshot: this.snapshot() });
    }
    const historyStartedAt = globalThis.performance?.now?.() ?? Date.now();
    const generation = this.liveCandle.generation;
    this.state.olderHistoryRequestKey = requestKey;
    this.state.olderHistoryPriority = priority;
    const promise = chartHistoryCoordinator.request(requestKey, () => tradingCoreRuntime.getHistoricalDataBefore(this.instrumentKey, interval, oldest.timestamp, limit), priority)
      .then(rows => {
        if (this.disposed || !this.liveCandle.isCurrentGeneration(generation)) {
          chartPerformanceTelemetry.recordStaleResponse(this.key);
          return this.state.candles.length ? this.state.candles : this.getCompatibilityCandles(MAX_HISTORY_CANDLES);
        }
        const older = normalizeHistory(rows).filter(row => Date.parse(row.timestamp) < Date.parse(oldest.timestamp));
        if (!older.length) { this.state.olderHistoryExhausted = true; return currentRows; }
        historyStore.mergeInto(this.brokerId, this.instrumentKey, interval, older, MAX_HISTORY_CANDLES);
        this.state.olderHistoryExhausted = false;
        const merged = this.mergeOlder(older, 'older-history', limit);
        chartPerformanceTelemetry.recordHistoryLoad(this.key, 'older', Math.max(0, (globalThis.performance?.now?.() ?? Date.now()) - historyStartedAt), older.length);
        return merged;
      })
      .finally(() => {
        // A stale page may settle after another request has replaced it. Only the
        // owning request may clear the in-flight state or publish a ready transition.
        if (this.state.olderHistoryRequestKey !== requestKey) return;
        this.state.olderHistoryLoading = false;
        this.state.olderHistoryPromise = undefined;
        this.state.olderHistoryRequestKey = undefined;
        this.state.olderHistoryPriority = undefined;
        if (!this.disposed && this.liveCandle.isCurrentGeneration(generation)
          && (priority === 'visible' || this.state.historyReady)) {
          this.emit({ type: 'status', status: 'ready', snapshot: this.snapshot() });
        }
      });
    this.state.olderHistoryPromise = promise;
    return promise;
  }

  requestWarmHistory(visibleBars?: number): void {
    const retainedLength = this.state.candles.length || this.state.columns?.time.length || this.state.compatibilityCandles.length;
    if (this.state.warmHistoryRequested || !this.state.historyReady || this.state.olderHistoryExhausted || retainedLength >= historyWarmTarget(this.timeframe)) return;
    this.state.warmHistoryRequested = true;
    void this.loadOlderHistory('warm', visibleBars ? { visibleBars } : undefined).catch(() => {
      // Warm history is opportunistic. A failed request must not permanently
      // disable warming for the active dataset.
      this.state.warmHistoryRequested = false;
    });
  }

  extendHistoryInBackground(): void {
    // Retained as a compatibility marker. Background work is explicitly demand-
    // driven: requestWarmHistory() may add one low-priority warm page, while deep
    // history remains tied to the user's visible left-edge movement. There is no
    // target-sized multi-page crawl.
  }

  dispose(): boolean {
    if (this.state.consumers > 0 || this.disposed) return false;
    this.state.subscribers.clear();
    if (this.state.idleTimer) clearTimeout(this.state.idleTimer);
    if (this.state.evictionTimer) clearTimeout(this.state.evictionTimer);
    if (this.state.recoveryRetryTimer) clearTimeout(this.state.recoveryRetryTimer);
    this.state.idleTimer = undefined;
    this.state.evictionTimer = undefined;
    this.state.recoveryRetryTimer = undefined;
    this.disposed = true;
    // Invalidate every in-flight load/recovery before tearing down subscriptions.
    this.liveCandle.beginHistoryLoad('recovery');
    this.state.marketStop?.();
    this.state.feedStop?.();
    this.state.marketStop = undefined;
    this.state.feedStop = undefined;
    this.state.historyPromise = undefined;
    this.state.olderHistoryPromise = undefined;
    this.state.candles = [];
    this.state.compatibilityCandles = [];
    this.state.columns = undefined;
    this.state.latestTick = undefined;
    this.state.lastAcceptedTradeTimestampMs = undefined;
    this.canonicalPlane.detachConsumer(this.canonicalConsumerId);
    releaseCanonicalDataPlane(this.key, this.canonicalPlane);
    return true;
  }
}

export function chartDataPlaneKey(brokerId: string, instrumentKey: string, timeframe: string): ChartDataPlaneKey {
  return `${String(brokerId || 'unknown').toLowerCase()}:${String(instrumentKey || '').trim()}:${String(timeframe || '5m')}`;
}

export function getChartDataPlane(brokerId: string, instrumentKey: string, timeframe: string): ChartDataPlane {
  const key = chartDataPlaneKey(brokerId, instrumentKey, timeframe);
  let plane = registry.get(key);
  if (!plane || plane.isDisposed) {
    plane = new ChartDataPlane(
      String(brokerId || 'unknown').toLowerCase(),
      String(instrumentKey || '').trim(),
      String(timeframe || '5m'),
    );
    registry.set(key, plane);
  }
  // The explicit timestamp is the sole LRU ordering source; avoid redundant
  // Map delete/set churn when existing chart owners resolve the same dataset.
  registryLastUsedAt.set(key, Date.now());
  return plane;
}

function evictUnownedGraphSymbol(instrumentKey: string): void {
  const normalized = String(instrumentKey || '').trim().toUpperCase();
  if (!normalized) return;
  const retainedChartDataset = [...registry.values()].some(plane =>
    !plane.isDisposed && plane.instrumentKey.trim().toUpperCase() === normalized
  );
  // A graph symbol is shared across broker/timeframe chart datasets. Retire its
  // complete base+derived family only after the final chart dataset is gone;
  // independent CoreSpirit graph leases still make evictSymbol fail closed.
  if (!retainedChartDataset) marketDataGraph.evictSymbol(instrumentKey);
}

export async function trimChartDataPlaneRegistry(options: {
  maxEntries?: number;
  maxBytes?: number;
  maxIdleMs?: number;
  now?: number;
} = {}): Promise<number> {
  if (registryTrimPromise) return registryTrimPromise;
  registryTrimPromise = (async () => {
    const maxEntries = Math.max(1, Math.floor(options.maxEntries ?? MAX_CHART_DATA_PLANES));
    const maxBytes = Math.max(0, options.maxBytes ?? MAX_CHART_DATA_PLANE_BYTES);
    const maxIdleMs = Math.max(0, options.maxIdleMs ?? Number.POSITIVE_INFINITY);
    const now = Number.isFinite(options.now) ? Number(options.now) : Date.now();
    const candidates = [...registry.entries()]
      .filter(([, plane]) => plane.consumerCount === 0)
      .sort((a, b) => (registryLastUsedAt.get(a[0]) ?? 0) - (registryLastUsedAt.get(b[0]) ?? 0));
    let totalBytes = [...registry.values()].reduce((sum, plane) => sum + plane.estimatedBytes, 0);
    let excess = Math.max(0, registry.size - maxEntries);
    let removed = 0;
    for (const [key, plane] of candidates) {
      const idleFor = now - (registryLastUsedAt.get(key) ?? 0);
      if (excess <= 0 && totalBytes <= maxBytes && idleFor < maxIdleMs) continue;
      if (registry.get(key) !== plane || plane.consumerCount > 0) continue;
      const persisted = await plane.persistConfirmedHistoryForEviction();
      if (!persisted || registry.get(key) !== plane || plane.consumerCount > 0) continue;
      const bytes = plane.estimatedBytes;
      if (!plane.dispose()) continue;
      registry.delete(key);
      registryLastUsedAt.delete(key);
      chartMarketStore.evictIfUnused(chartMarketKey(plane.brokerId, plane.instrumentKey));
      evictUnownedGraphSymbol(plane.instrumentKey);
      totalBytes = Math.max(0, totalBytes - bytes);
      removed += 1;
      if (excess > 0) excess -= 1;
    }
    trimCanonicalDataPlaneRegistry();
    marketDataGraph.trimIdleSymbols();
    return removed;
  })().finally(() => { registryTrimPromise = undefined; });
  return registryTrimPromise;
}

export function chartDataPlaneRegistryStats(): ChartDataPlaneRegistryStats {
  let active = 0;
  let estimatedBytes = 0;
  for (const plane of registry.values()) {
    if (plane.consumerCount > 0) active += 1;
    estimatedBytes += plane.estimatedBytes;
  }
  return Object.freeze({
    entries: registry.size,
    active,
    warm: registry.size - active,
    estimatedBytes,
    maxEntries: MAX_CHART_DATA_PLANES,
    maxBytes: MAX_CHART_DATA_PLANE_BYTES,
  });
}

export function chartDataPlaneRegistrySize(): number { return registry.size; }

export async function clearChartDataPlaneRegistry(): Promise<void> {
  for (const [key, plane] of [...registry.entries()]) {
    if (plane.consumerCount > 0) continue;
    await plane.persistConfirmedHistoryForEviction();
    if (!plane.dispose()) continue;
    registry.delete(key);
    registryLastUsedAt.delete(key);
    chartMarketStore.evictIfUnused(chartMarketKey(plane.brokerId, plane.instrumentKey));
    evictUnownedGraphSymbol(plane.instrumentKey);
  }
  trimCanonicalDataPlaneRegistry();
}
