import assert from 'node:assert/strict';
import { SharedSecondaryMarketDataCache } from './sharedSecondaryMarketData.ts';

const bar = (time, close) => ({
  time,
  open: close - 1,
  high: close + 1,
  low: close - 2,
  close,
  volume: 100,
});

const cache = new SharedSecondaryMarketDataCache(1_000, 8, 4, 100, 6_400);
let calls = 0;
const provider = async (_symbol, _timeframe, range) => {
  calls += 1;
  assert.equal(range.signal instanceof AbortSignal, true);
  return [bar(1_700_000_000_000, 100), bar(1_700_000_060_000, 101)];
};

const [first, aliased] = await Promise.all([
  cache.fetch(provider, 'nse:nifty50-index', '5m', { to: 1_700_000_060_000, limit: 2 }),
  cache.fetch(provider, ' NSE:NIFTY50-INDEX ', '5', { to: 1_700_000_060_000, limit: 2 }),
]);
assert.equal(calls, 1, 'equivalent symbol/timeframe spellings share one provider fetch');
assert.equal(first, aliased, 'concurrent subscribers receive the same canonical history reference');
assert.ok(Object.isFrozen(first) && Object.isFrozen(first[0]),
  'the shared canonical history and each OHLCV row are immutable');
assert.throws(() => { first[0].close = -999; }, TypeError,
  'a script cannot mutate market history observed by another script');
const cachedCopy = await cache.fetch(provider, 'NSE:NIFTY50-INDEX', '5m', { to: 1_700_000_060_000, limit: 2 });
assert.equal(cachedCopy, first, 'short-TTL consumers reuse the same immutable canonical snapshot');
assert.equal(cachedCopy[0].close, 100); 
assert.equal(calls, 1, 'a recent completed snapshot is shared within the short cache TTL');
assert.equal(cache.stats().cachedBars, 2);

// One subscriber leaving must not abort a shared provider request still needed
// by another live script.
let resolveShared;
let providerSignal;
const slowProvider = (_symbol, _timeframe, range) => {
  providerSignal = range.signal;
  return new Promise((resolve, reject) => {
    resolveShared = resolve;
    range.signal.addEventListener('abort', () => {
      const error = new Error('provider aborted');
      error.name = 'AbortError';
      reject(error);
    }, { once: true });
  });
};
const firstConsumer = new AbortController();
const secondConsumer = new AbortController();
const firstPending = cache.fetch(slowProvider, 'NSE:BANKNIFTY-INDEX', '1m', { limit: 20 }, firstConsumer.signal);
const secondPending = cache.fetch(slowProvider, 'NSE:BANKNIFTY-INDEX', '1', { limit: 20 }, secondConsumer.signal);
await Promise.resolve();
await Promise.resolve();
assert.equal(cache.stats().inFlight, 1);
assert.equal(cache.stats().subscribers, 2);
firstConsumer.abort();
await assert.rejects(firstPending, error => error?.name === 'AbortError');
assert.equal(providerSignal.aborted, false, 'the first consumer cannot cancel another consumer\'s shared fetch');
resolveShared([bar(1_700_000_120_000, 102)]);
assert.equal((await secondPending)[0].close, 102);
assert.equal(cache.stats().inFlight, 0);

// When the final subscriber leaves, the underlying provider request is aborted
// and its pending entry is released instead of leaking.
let finalProviderSignal;
const neverProvider = (_symbol, _timeframe, range) => {
  finalProviderSignal = range.signal;
  return new Promise((_resolve, reject) => {
    range.signal.addEventListener('abort', () => {
      const error = new Error('aborted');
      error.name = 'AbortError';
      reject(error);
    }, { once: true });
  });
};
const finalConsumer = new AbortController();
const finalPending = cache.fetch(neverProvider, 'NSE:FINNIFTY-INDEX', '3m', { limit: 10 }, finalConsumer.signal);
await Promise.resolve();
await Promise.resolve();
finalConsumer.abort();
await assert.rejects(finalPending, error => error?.name === 'AbortError');
assert.equal(finalProviderSignal.aborted, true);
await Promise.resolve();
assert.equal(cache.stats().inFlight, 0);
assert.equal(cache.stats().subscribers, 0);

cache.clear();
assert.equal(cache.stats().entries, 0);
assert.equal(cache.stats().cachedBars, 0);

console.log('CORESPIRIT_SHARED_SECONDARY_MARKET_DATA_CONTRACT_OK');
