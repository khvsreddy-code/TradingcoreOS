import { normalizeCoreSpiritTimeframe } from '../core/data/marketDataGraph';
import { validateSynchronizedSnapshot } from './multiSymbolTimeframe';
import type {
  CoreSpiritDataAlignment, CoreSpiritDataRequest, CoreSpiritDataResolver,
  CoreSpiritDataResolutionContext, CoreSpiritDataSnapshot, CoreSpiritExecutionContext,
} from './types';

/** Host-owned market/data access. The VM asks; the host decides how data is fulfilled. */
export class CoreSpiritDataResolverService {
  constructor(
    private readonly resolver: CoreSpiritDataResolver | undefined,
    private readonly context: () => CoreSpiritExecutionContext,
    private readonly currentBarAt: (index: number) => { timestamp: string } | undefined,
    private readonly toEpoch: (timestamp: string) => number,
    private readonly dataMemo: Map<string, unknown>,
    private readonly revision: () => number,
    private readonly maxUniqueRequests = 40,
  ) {
    if (!Number.isSafeInteger(maxUniqueRequests) || maxUniqueRequests < 1 || maxUniqueRequests > 256) {
      throw new Error('CoreSpirit data request budget must be between 1 and 256.');
    }
  }

  private budgetRevision = -1;
  private readonly requestedKeys = new Set<string>();

  private canonicalIdentity(request: CoreSpiritDataRequest): { symbol: string; timeframe: string } {
    const execution = this.context();
    const rawSymbol = String(request.symbol ?? '').trim();
    const rawTimeframe = String(request.timeframe ?? '').trim();
    return {
      symbol: rawSymbol.toUpperCase() === 'CURRENT' ? execution.symbol.trim().toUpperCase() : rawSymbol.toUpperCase(),
      timeframe: rawTimeframe.toLowerCase() === 'chart'
        ? normalizeCoreSpiritTimeframe(execution.timeframe)
        : normalizeCoreSpiritTimeframe(rawTimeframe),
    };
  }

  private canonicalRequest(request: CoreSpiritDataRequest): CoreSpiritDataRequest {
    const identity=this.canonicalIdentity(request);
    return { ...request, symbol:identity.symbol, timeframe:identity.timeframe };
  }

  private requestKey(request: CoreSpiritDataRequest, alignment: CoreSpiritDataAlignment): string {
    const identity = this.canonicalIdentity(request);
    return JSON.stringify([identity.symbol, identity.timeframe, request.field, request.offset ?? 0, alignment]);
  }

  private admit(request: CoreSpiritDataRequest, alignment: CoreSpiritDataAlignment): boolean {
    const revision = this.revision();
    if (revision !== this.budgetRevision) {
      this.budgetRevision = revision;
      this.requestedKeys.clear();
    }
    const key = this.requestKey(request, alignment);
    if (this.requestedKeys.has(key)) return true;
    if (this.requestedKeys.size >= this.maxUniqueRequests) return false;
    this.requestedKeys.add(key);
    return true;
  }

  private eligible(
    snapshot: CoreSpiritDataSnapshot | undefined,
    context: CoreSpiritDataResolutionContext,
    request?: CoreSpiritDataRequest,
  ): boolean {
    if (!snapshot) return false;
    // Share one temporal validation policy across scalar, batch, and series reads.
    // A forming sample is valid only in an explicit realtime/developing context.
    const validated = validateSynchronizedSnapshot(snapshot, context);
    if (!validated) return false;
    if (request) {
      const expected = this.canonicalIdentity(request);
      if (validated.symbol.trim().toUpperCase() !== expected.symbol ||
          normalizeCoreSpiritTimeframe(validated.timeframe) !== expected.timeframe) return false;
    }
    return true;
  }

  private memoKey(
    request: CoreSpiritDataRequest,
    context: CoreSpiritDataResolutionContext,
    index: number,
  ): string | undefined {
    const identity = this.canonicalIdentity(request);
    let hostRevision: string | undefined;
    try {
      hostRevision = this.resolver?.cacheKey?.(this.canonicalRequest(request));
    } catch {
      // A host cache-key failure must not poison another request's result.
      return undefined;
    }
    if (typeof hostRevision !== 'string' || !hostRevision.length) return undefined;
    return JSON.stringify([
      'request', context.revision, index, identity.symbol, identity.timeframe,
      request.field, request.offset ?? 0, context.alignment,
      context.maxStalenessMs ?? null, hostRevision ?? null,
    ]);
  }

  get uniqueRequestCount(): number { return this.requestedKeys.size; }

  resolutionContext(index: number, alignment: CoreSpiritDataAlignment = 'last-confirmed', maxStalenessMs?: number): CoreSpiritDataResolutionContext {
    const bar = this.currentBarAt(index);
    return {
      asOfTimestamp: bar ? this.toEpoch(bar.timestamp) : 0,
      baseSymbol: this.context().symbol,
      baseTimeframe: this.context().timeframe,
      executionMode: this.context().mode,
      revision: this.revision(),
      alignment,
      ...(maxStalenessMs != null ? { maxStalenessMs } : {}),
    };
  }

  resolveBatch(requests: CoreSpiritDataRequest[], index: number): CoreSpiritDataSnapshot[] | null {
    const resolver = this.resolver;
    if (!resolver || !Array.isArray(requests) || requests.length === 0) return null;
    const canonicalRequests=requests.map(request=>this.canonicalRequest(request));
    const context = this.resolutionContext(index, 'last-confirmed');
    if (canonicalRequests.some(request => !request?.symbol || !request.timeframe ||
        !['open', 'high', 'low', 'close', 'volume', 'time'].includes(request.field) ||
        !this.admit(request, 'last-confirmed'))) return null;
    let value: CoreSpiritDataSnapshot[] | Promise<CoreSpiritDataSnapshot[]>;
    if (resolver.requestBatch) value = resolver.requestBatch(canonicalRequests, context);
    else {
      const snapshots = canonicalRequests.map(request => resolver.requestAt
        ? resolver.requestAt(request, context)
        : resolver.request?.(request));
      if (snapshots.some(snapshot => !snapshot || typeof (snapshot as any).then === 'function')) return null;
      value = snapshots as CoreSpiritDataSnapshot[];
    }
    if (value && typeof (value as any).then === 'function') return null;
    const snapshots = value as CoreSpiritDataSnapshot[];
    if (!Array.isArray(snapshots) || snapshots.length !== canonicalRequests.length ||
        snapshots.some((snapshot, index) => !this.eligible(snapshot, context, canonicalRequests[index]))) return null;
    return snapshots;
  }

  resolveValue(
    symbol: string, timeframe: string, field: CoreSpiritDataRequest['field'], index: number,
    offset = 0, alignment: CoreSpiritDataAlignment = 'last-confirmed', maxStalenessMs?: number,
  ): number | null {
    const requestAt = this.resolver?.requestAt;
    const resolver = this.resolver?.request;
    if ((!requestAt && !resolver) || !symbol || !timeframe || !Number.isSafeInteger(offset) || offset < 0) return null;
    const request=this.canonicalRequest({ symbol, timeframe, field, offset });
    if (!this.admit(request, alignment)) return null;
    const context = this.resolutionContext(index, alignment, maxStalenessMs);
    if (alignment === 'developing' && context.executionMode !== 'realtime') return null;
    const key = this.memoKey(request, context, index);
    if (key !== undefined && this.dataMemo.has(key)) return this.dataMemo.get(key) as number | null;
    const value = requestAt ? requestAt(request, context) : resolver!(request);
    if (value && typeof (value as any).then === 'function') return null;
    const snapshot = value as CoreSpiritDataSnapshot | undefined;
    if (!this.eligible(snapshot, context, request)) return null;
    const resolved = snapshot?.value ?? null;
    if (key !== undefined) this.dataMemo.set(key, resolved);
    return resolved;
  }

  resolveSeries(ref: any, field: CoreSpiritDataRequest['field'], index: number, length: number): number[] | null {
    const kind = String(ref?.kind ?? ref?.__coreSpiritDataRef ?? '');
    const symbol = kind === 'market' ? String(ref.symbol ?? this.context().symbol) : this.context().symbol;
    const timeframe = String(ref?.timeframe ?? this.context().timeframe);
    const alignment: CoreSpiritDataAlignment = ref && typeof ref === 'object' && ref.alignment === 'developing' ? 'developing' : 'last-confirmed';
    const requestContext = this.resolutionContext(index, alignment);
    if (alignment === 'developing' && requestContext.executionMode !== 'realtime') return null;
    const max = Math.max(1, Math.min(16_384, Math.floor(Number(length) || 1)));
    const request=this.canonicalRequest({ symbol, timeframe, field, offset:0 });
    const seriesResolver = this.resolver?.series;
    if (seriesResolver) {
      if (!this.admit(request, alignment)) return null;
      const values = seriesResolver(request, requestContext);
      if (values && typeof (values as any).then === 'function') return null;
      if (!Array.isArray(values)) return null;
      // Keep missing samples in their original time slots. Filtering NaN here
      // shifts every later output against its candle and creates false signals.
      const series = values.slice(-max).map(value => value == null ? Number.NaN : Number(value));
      return series.length ? series : null;
    }

    const resolverAt = this.resolver?.requestAt;
    const resolverCurrent = this.resolver?.request;
    if (!resolverAt && !resolverCurrent) return null;
    const values: number[] = [];
    for (let offset = 0; offset < max; offset += 1) {
      const itemRequest=this.canonicalRequest({ symbol:request.symbol, timeframe:request.timeframe, field, offset });
      if (!this.admit(itemRequest, alignment)) break;
      const context = this.resolutionContext(index, alignment);
      const snapshot = resolverAt
        ? resolverAt(itemRequest, context)
        : resolverCurrent!(itemRequest);
      if (snapshot && typeof (snapshot as any).then === 'function') return null;
      const resolved = snapshot as CoreSpiritDataSnapshot | undefined;
      values.push(this.eligible(resolved, context, itemRequest)
        ? (resolved?.value == null ? Number.NaN : Number(resolved.value))
        : Number.NaN);
    }
    return values.length ? values.reverse() : null;
  }

  seriesKey(ref: any, field: string): string {
    const kind = String(ref?.kind ?? ref?.__coreSpiritDataRef ?? '');
    const alignment = String(ref?.alignment ?? 'last-confirmed');
    const symbol = kind === 'market' ? String(ref.symbol ?? this.context().symbol) : this.context().symbol;
    const timeframe = String(ref?.timeframe ?? this.context().timeframe);
    const identity = this.canonicalIdentity({ symbol, timeframe, field: field as CoreSpiritDataRequest['field'] });
    if (kind === 'market') return `market:${identity.symbol}:${identity.timeframe}:${field}:${alignment}`;
    if (kind === 'timeframe' || kind === 'series') return `timeframe:${identity.symbol}:${identity.timeframe}:${field}:${alignment}`;
    return `data:${field}`;
  }

  getRuntimeRefFromCallArg(refRegister: string, locals: Record<string, unknown>, lastRuntimeCallRefs: Map<string, any>): any {
    const local = locals[refRegister];
    if ((local as any)?.__coreSpiritDataRef || ['market', 'timeframe', 'series'].includes(String((local as any)?.kind ?? ''))) return local;
    return lastRuntimeCallRefs.get(refRegister);
  }
}
