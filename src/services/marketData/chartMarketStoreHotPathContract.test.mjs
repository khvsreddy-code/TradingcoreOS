import assert from 'node:assert/strict';
import { chartMarketStore, MAX_CHART_MARKET_STORE_ENTRIES } from './chartMarketStore.ts';

const key = 'chart-market-store-hot-path-contract:NSE:TEST';
chartMarketStore.clear(key);
const firstTrimPass = chartMarketStore.stats().trimPasses;
const tick = (index) => ({
  instrumentKey: 'NSE:TEST',
  source: 'fyers',
  ltp: 100 + index / 100,
  volume: 1,
  receivedAt: new Date(1_800_000_000_000 + index).toISOString(),
});

chartMarketStore.publish(key, tick(0));
const afterAdmission = chartMarketStore.stats();
assert.equal(afterAdmission.trimPasses, firstTrimPass + 1,
  'a new key must run bounded registry admission maintenance');
const admittedBytes = afterAdmission.estimatedBytes;
for (let index = 1; index <= 2_000; index += 1) {
  chartMarketStore.publish(key, tick(index));
}
const afterTicks = chartMarketStore.stats();
assert.equal(afterTicks.trimPasses, afterAdmission.trimPasses,
  'steady-state market ticks must not sort or scan the chart registry');
assert.equal(chartMarketStore.getSequence(key), 2_001,
  'skipping registry maintenance must not drop or reorder tick-ring writes');
assert.equal(chartMarketStore.getSnapshot(key).revision, 2_001);
assert.equal(afterTicks.estimatedBytes, admittedBytes,
  'the fixed-size typed tick ring must retain a constant memory footprint');
assert.ok(afterTicks.entries <= MAX_CHART_MARKET_STORE_ENTRIES,
  'idle entries must remain bounded by the registry admission policy');

let notifications = 0;
const unsubscribe = chartMarketStore.subscribe(key, () => { notifications += 1; });
chartMarketStore.publish(key, tick(2_001));
assert.equal(notifications, 1);
const beforeReleaseTrim = chartMarketStore.stats().trimPasses;
unsubscribe();
assert.equal(chartMarketStore.stats().trimPasses, beforeReleaseTrim + 1,
  'consumer release must trigger lifecycle cleanup outside the tick path');
chartMarketStore.clear(key);

console.log('CHART_MARKET_STORE_HOT_PATH_CONTRACT_OK');
