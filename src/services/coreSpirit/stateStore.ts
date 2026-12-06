import { CoreSpiritSeriesRegistry, type CoreSpiritSeriesId, type CoreSpiritStoredValue } from './seriesRegistry';

type TransactionalCollection = unknown[] | Map<unknown, unknown> | Set<unknown> | Readonly<Record<string, unknown>>;

function isTransactionalCollection(value: unknown): value is TransactionalCollection {
  if (Array.isArray(value) || value instanceof Map || value instanceof Set) return true;
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  if ((record.kind === 'matrix' || record.kind === 'vector' || record.kind === 'tensor') &&
      ArrayBuffer.isView(record.data)) return true;
  // CoreSpirit UDT/record values are plain data objects. Clone those as well,
  // while leaving class instances and host-owned objects outside state journaling.
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Copy only mutable CoreScript collection values, not arbitrary host objects.
 * A shared transaction WeakMap preserves aliasing across distinct persistent
 * variables and nested array/map values.
 */
function cloneTransactionalCollection<T>(value: T, clones: WeakMap<object, unknown>): T {
  if (!isTransactionalCollection(value)) return value;
  const source = value as object;
  const existing = clones.get(source);
  if (existing !== undefined) return existing as T;

  if (Array.isArray(value)) {
    const copy: unknown[] = new Array(value.length);
    clones.set(source, copy);
    clones.set(copy, copy);
    for (let index = 0; index < value.length; index += 1) {
      if (index in value) copy[index] = cloneTransactionalCollection(value[index], clones);
    }
    return copy as T;
  }

  if (value instanceof Map) {
    const copy = new Map<unknown, unknown>();
    clones.set(source, copy);
    clones.set(copy, copy);
    for (const [key, entry] of value) {
      copy.set(key, cloneTransactionalCollection(entry, clones));
    }
    return copy as T;
  }

  if (value instanceof Set) {
    const copy = new Set<unknown>();
    clones.set(source, copy);
    clones.set(copy, copy);
    for (const entry of value) copy.add(cloneTransactionalCollection(entry, clones));
    return copy as T;
  }

  const record = value as Record<string, unknown>;
  const isTypedCollection = (record.kind === 'matrix' || record.kind === 'vector' || record.kind === 'tensor') &&
    ArrayBuffer.isView(record.data);
  const copy: Record<string, unknown> = Object.create(Object.getPrototypeOf(record)) as Record<string, unknown>;
  clones.set(source, copy);
  clones.set(copy, copy);
  for (const key of Object.keys(record)) {
    if (key === 'data' && record[key] instanceof Float64Array) {
      copy[key] = (record[key] as Float64Array).slice();
    } else {
      copy[key] = cloneTransactionalCollection(record[key], clones);
    }
  }
  // Typed collection descriptors are immutable; user-defined CoreSpirit records
  // remain writable copy-on-write values inside the active transaction.
  return (isTypedCollection ? Object.freeze(copy) : copy) as T;
}

export type CoreSpiritCrossState = Record<string, { a: number; b: number }>;
export type CoreSpiritPersistentState = Map<string, CoreSpiritStoredValue>;

/** Clone a runtime-local record of CoreScript mutable values without losing aliases. */
export function cloneCoreSpiritMutableRecord<T extends Record<string, unknown>>(value: T): T {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('CoreSpirit mutable state snapshot must be a record');
  }
  const clones = new WeakMap<object, unknown>();
  const copy: Record<string, unknown> = {};
  clones.set(value, copy);
  clones.set(copy, copy);
  for (const [key, entry] of Object.entries(value)) {
    copy[key] = cloneTransactionalCollection(entry, clones);
  }
  return copy as T;
}

export class CoreSpiritStateStore {
  readonly series: CoreSpiritSeriesRegistry;
  private crossState: CoreSpiritCrossState = {};
  private readonly persistentState: CoreSpiritPersistentState = new Map();
  /** varip-equivalent storage: deliberately excluded from realtime rollback journals. */
  private readonly intrabarState: CoreSpiritPersistentState = new Map();
  private persistentJournal?: Map<string, CoreSpiritStoredValue | undefined>;
  private transactionClones = new WeakMap<object, unknown>();

  constructor(registry = new CoreSpiritSeriesRegistry()) {
    this.series = registry;
  }

  bind(crossState: CoreSpiritCrossState): void {
    this.crossState = crossState;
  }

  clear(): void {
    this.persistentState.clear();
    this.intrabarState.clear();
    this.persistentJournal?.clear();
    this.persistentJournal = undefined;
    this.transactionClones = new WeakMap();
  }

  beginRealtimeTransaction(): void {
    if (this.persistentJournal !== undefined || this.series.hasActiveTransaction()) {
      throw new Error('CoreSpirit realtime state transaction is already active; nested begin is not allowed.');
    }
    this.series.begin();
    this.persistentJournal = new Map();
    this.transactionClones = new WeakMap();
  }

  commitRealtimeTransaction(): void {
    this.series.commit();
    this.persistentJournal?.clear();
    this.persistentJournal = undefined;
    this.transactionClones = new WeakMap();
    this.seriesCrossJournal?.clear();
  }

  rollbackRealtimeTransaction(): void {
    this.series.rollback();
    if (this.seriesCrossJournal) {
      for (const [key, value] of this.seriesCrossJournal) {
        if (value) this.crossState[key] = value;
        else delete this.crossState[key];
      }
      this.seriesCrossJournal.clear();
    }
    if (this.persistentJournal) {
      for (const [key, value] of this.persistentJournal) {
        if (value === undefined) this.persistentState.delete(key);
        else this.persistentState.set(key, value);
      }
      this.persistentJournal.clear();
    }
    this.commit();
    this.transactionClones = new WeakMap();
  }

  hasRealtimeTransaction(): boolean {
    return this.series.hasActiveTransaction();
  }

  pushSeries(id: CoreSpiritSeriesId, value: number, limit: number): void {
    this.series.pushNumber(id, value, limit);
  }

  pushLocal(id: CoreSpiritSeriesId, value: CoreSpiritStoredValue, limit: number): void {
    this.series.pushValue(id, value, limit);
  }

  replaceSeries(id: CoreSpiritSeriesId, values: number[]): void {
    this.series.replaceNumber(id, values);
  }

  getState(key: string): CoreSpiritStoredValue {
    const current = this.persistentState.get(key) ?? null;
    if (!this.persistentJournal || !isTransactionalCollection(current)) return current;
    const previous = current as CoreSpiritStoredValue;
    if (!this.persistentJournal.has(key)) this.persistentJournal.set(key, previous);
    const writable = cloneTransactionalCollection(current, this.transactionClones) as CoreSpiritStoredValue;
    this.persistentState.set(key, writable);
    return writable;
  }

  setState(key: string, value: CoreSpiritStoredValue, initializeIfAbsent = false): void {
    if (initializeIfAbsent && this.persistentState.has(key)) return;
    if (this.persistentJournal && !this.persistentJournal.has(key)) {
      this.persistentJournal.set(key, this.persistentState.has(key) ? this.persistentState.get(key) : undefined);
    }
    this.persistentState.set(key, value);
  }

  getIntrabarState(key: string): CoreSpiritStoredValue {
    return this.intrabarState.get(key) ?? null;
  }

  setIntrabarState(key: string, value: CoreSpiritStoredValue, initializeIfAbsent = false): void {
    if (initializeIfAbsent && this.intrabarState.has(key)) return;
    this.intrabarState.set(key, value);
  }

  intrabarStateSnapshot(): Record<string, CoreSpiritStoredValue> {
    const clones = new WeakMap<object, unknown>();
    return Object.fromEntries([...this.intrabarState.entries()].map(([key, value]) =>
      [key, cloneTransactionalCollection(value, clones)]));
  }

  restoreIntrabarStateSnapshot(snapshot: Readonly<Record<string, CoreSpiritStoredValue>>): void {
    this.intrabarState.clear();
    const clones = new WeakMap<object, unknown>();
    for (const [key, value] of Object.entries(snapshot)) {
      if (!key) throw new Error('Intrabar state snapshot contains an empty key.');
      this.intrabarState.set(key, cloneTransactionalCollection(value, clones));
    }
  }

  stateSnapshot(): Record<string, CoreSpiritStoredValue> {
    const clones = new WeakMap<object, unknown>();
    return Object.fromEntries([...this.persistentState.entries()].map(([key, value]) =>
      [key, cloneTransactionalCollection(value, clones)]));
  }

  restoreStateSnapshot(snapshot: Readonly<Record<string, CoreSpiritStoredValue>>): void {
    this.persistentState.clear();
    this.persistentJournal?.clear();
    this.persistentJournal = undefined;
    this.transactionClones = new WeakMap();
    const clones = new WeakMap<object, unknown>();
    for (const [key, value] of Object.entries(snapshot)) {
      if (!key) throw new Error('Persistent state snapshot contains an empty key.');
      this.persistentState.set(key, cloneTransactionalCollection(value, clones));
    }
  }

  setCross(key: string, value: { a: number; b: number }): void {
    this.seriesCrossJournal ??= new Map();
    if (this.series.hasActiveTransaction() && !this.seriesCrossJournal.has(key)) {
      const previous = this.crossState[key];
      this.seriesCrossJournal.set(key, previous ? { ...previous } : null);
    }
    this.crossState[key] = value;
  }

  private seriesCrossJournal?: Map<string, { a: number; b: number } | null>;

  private commit(): void {
    this.series.commit();
    this.persistentJournal?.clear();
    this.persistentJournal = undefined;
    this.transactionClones = new WeakMap();
  }
}
