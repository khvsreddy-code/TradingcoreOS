import type { CoreSpiritMarketBar } from './marketData';

export const CORE_SPIRIT_SHARED_MARKET_VERSION = 1 as const;
export const CORE_SPIRIT_SHARED_HEADER_BYTES = 32;
export const CORE_SPIRIT_SHARED_MAX_CHART_BARS = 250_000;

export type CoreSpiritSharedMarketDescriptor = Readonly<{
  version: typeof CORE_SPIRIT_SHARED_MARKET_VERSION;
  buffer: SharedArrayBuffer | ArrayBuffer;
  capacity: number;
  length: number;
  datasetVersion: number;
  dirtyFrom: number;
  dirtyTo: number;
  sequence: number;
  shared: boolean;
}>;

type BufferLike = SharedArrayBuffer | ArrayBuffer;

type Views = {
  header: Int32Array;
  time: Float64Array;
  open: Float64Array;
  high: Float64Array;
  low: Float64Array;
  close: Float64Array;
  volume: Float64Array;
};

function supportsSharedArrayBuffer(): boolean {
  return typeof SharedArrayBuffer !== 'undefined'
    && (typeof globalThis.crossOriginIsolated !== 'boolean' || globalThis.crossOriginIsolated);
}

function nextPowerOfTwo(value: number): number {
  let result = 1;
  while (result < value) result *= 2;
  return result;
}

function allocateBuffer(capacity: number, shared: boolean): BufferLike {
  const bytes = CORE_SPIRIT_SHARED_HEADER_BYTES + capacity * Float64Array.BYTES_PER_ELEMENT * 6;
  return shared ? new SharedArrayBuffer(bytes) : new ArrayBuffer(bytes);
}

function views(buffer: BufferLike, capacity: number): Views {
  let offset = CORE_SPIRIT_SHARED_HEADER_BYTES;
  return {
    header: new Int32Array(buffer, 0, CORE_SPIRIT_SHARED_HEADER_BYTES / Int32Array.BYTES_PER_ELEMENT),
    time: new Float64Array(buffer, offset, capacity),
    open: new Float64Array(buffer, offset += capacity * Float64Array.BYTES_PER_ELEMENT, capacity),
    high: new Float64Array(buffer, offset += capacity * Float64Array.BYTES_PER_ELEMENT, capacity),
    low: new Float64Array(buffer, offset += capacity * Float64Array.BYTES_PER_ELEMENT, capacity),
    close: new Float64Array(buffer, offset += capacity * Float64Array.BYTES_PER_ELEMENT, capacity),
    volume: new Float64Array(buffer, offset += capacity * Float64Array.BYTES_PER_ELEMENT, capacity),
  };
}

export class CoreSpiritSharedMarketBuffer {
  private readonly shared: boolean;
  private capacity: number;
  private buffer: BufferLike;
  private columns: Views;

  constructor(initialCapacity = 65_536, preferShared = true) {
    if (!Number.isSafeInteger(initialCapacity) || initialCapacity < 1 || initialCapacity > CORE_SPIRIT_SHARED_MAX_CHART_BARS) {
      throw new RangeError('CoreSpirit shared market buffer initial capacity must be an integer between 1 and '+CORE_SPIRIT_SHARED_MAX_CHART_BARS+'.');
    }
    this.shared = preferShared && supportsSharedArrayBuffer();
    this.capacity = Math.max(256, nextPowerOfTwo(initialCapacity));
    this.buffer = allocateBuffer(this.capacity, this.shared);
    this.columns = views(this.buffer, this.capacity);
    this.columns.header[0] = CORE_SPIRIT_SHARED_MARKET_VERSION;
    this.columns.header[2] = 0;
    this.columns.header[3] = 0;
    this.columns.header[4] = -1;
    this.columns.header[5] = 0;
  }

  getDescriptor(): CoreSpiritSharedMarketDescriptor {
    return Object.freeze({
      version: CORE_SPIRIT_SHARED_MARKET_VERSION,
      buffer: this.buffer,
      capacity: this.capacity,
      length: this.shared && typeof Atomics !== 'undefined' ? Atomics.load(this.columns.header,1) : this.columns.header[1]!,
      datasetVersion: this.shared && typeof Atomics !== 'undefined' ? Atomics.load(this.columns.header,2) : this.columns.header[2]!,
      dirtyFrom: this.shared && typeof Atomics !== 'undefined' ? Atomics.load(this.columns.header,3) : this.columns.header[3]!,
      dirtyTo: this.shared && typeof Atomics !== 'undefined' ? Atomics.load(this.columns.header,4) : this.columns.header[4]!,
      sequence: this.shared && typeof Atomics !== 'undefined' ? Atomics.load(this.columns.header,5) : this.columns.header[5]!,
      shared: this.shared,
    });
  }

  writeBars(
    bars: readonly CoreSpiritMarketBar[],
    datasetVersion: number,
    dirtyFrom = 0,
    dirtyTo = bars.length,
  ): CoreSpiritSharedMarketDescriptor {
    if (!Array.isArray(bars)) throw new TypeError('CoreSpirit shared market buffer requires a candle array.');
    if (bars.length > CORE_SPIRIT_SHARED_MAX_CHART_BARS) {
      throw new RangeError('CoreSpirit shared market buffer exceeds the maximum of '+CORE_SPIRIT_SHARED_MAX_CHART_BARS+' chart bars.');
    }
    if (!Number.isSafeInteger(datasetVersion) || datasetVersion < 0 || datasetVersion > 2_147_483_647) {
      throw new RangeError('CoreSpirit shared market datasetVersion must be a non-negative 32-bit integer.');
    }
    if (!Number.isFinite(dirtyFrom) || !Number.isFinite(dirtyTo) || dirtyTo < dirtyFrom) {
      throw new RangeError('CoreSpirit shared market dirty range must be finite and ordered.');
    }
    const resized = bars.length > this.capacity;
    if (resized) {
      // SharedArrayBuffer cannot be grown in place. Replace it before publishing
      // the descriptor and seed its header so sequence/version stay monotonic.
      const previousHeader = this.columns.header;
      const readHeader = (index: number): number =>
        this.shared && typeof Atomics !== 'undefined'
          ? Atomics.load(previousHeader, index)
          : previousHeader[index]!;
      this.capacity = nextPowerOfTwo(bars.length);
      this.buffer = allocateBuffer(this.capacity, this.shared);
      this.columns = views(this.buffer, this.capacity);
      this.columns.header[0] = CORE_SPIRIT_SHARED_MARKET_VERSION;
      this.columns.header[1] = readHeader(1);
      this.columns.header[2] = readHeader(2);
      this.columns.header[3] = readHeader(3);
      this.columns.header[4] = readHeader(4);
      this.columns.header[5] = readHeader(5);
    }

    // A replacement buffer has no valid old columns. Re-publish the complete
    // frame on growth even when the caller supplied only a tail dirty range.
    const start = resized ? 0 : Math.max(0, Math.min(bars.length, Math.floor(dirtyFrom)));
    const end = resized ? bars.length : Math.max(start, Math.min(bars.length, Math.ceil(dirtyTo)));

    for (let i = start; i < end; i += 1) {
      const bar = bars[i]!;
      this.columns.time[i] = Date.parse(String(bar.timestamp)) / 1000;
      this.columns.open[i] = Number(bar.open);
      this.columns.high[i] = Number(bar.high);
      this.columns.low[i] = Number(bar.low);
      this.columns.close[i] = Number(bar.close);
      this.columns.volume[i] = Number(bar.volume) || 0;
    }

    const nextSequence=(typeof Atomics !== 'undefined' ? Atomics.load(this.columns.header,5) : this.columns.header[5]!) + 1;
    if (this.shared && typeof Atomics !== 'undefined') {
      Atomics.store(this.columns.header,1,bars.length);
      Atomics.store(this.columns.header,2,Math.max(0,Math.floor(datasetVersion)));
      Atomics.store(this.columns.header,3,start);
      Atomics.store(this.columns.header,4,end);
      Atomics.store(this.columns.header,5,nextSequence);
    } else {
      this.columns.header[1]=bars.length;
      this.columns.header[2]=Math.max(0,Math.floor(datasetVersion));
      this.columns.header[3]=start;
      this.columns.header[4]=end;
      this.columns.header[5]=nextSequence;
    }

    return this.getDescriptor();
  }
}

export function readCoreSpiritSharedMarketDescriptor(
  descriptor: CoreSpiritSharedMarketDescriptor,
): { header: Int32Array; time: Float64Array; open: Float64Array; high: Float64Array; low: Float64Array; close: Float64Array; volume: Float64Array } {
  if (descriptor.version !== CORE_SPIRIT_SHARED_MARKET_VERSION) throw new Error('Unsupported CoreSpirit shared market version');
  return views(descriptor.buffer, descriptor.capacity);
}

export function descriptorTransferables(descriptor: CoreSpiritSharedMarketDescriptor): Transferable[] {
  return descriptor.shared ? [] : [descriptor.buffer];
}

export function canUseCoreSpiritSharedMarketBuffer(length: number): boolean {
  return supportsSharedArrayBuffer()
    && Number.isSafeInteger(length)
    && length >= 0
    && length <= CORE_SPIRIT_SHARED_MAX_CHART_BARS;
}
