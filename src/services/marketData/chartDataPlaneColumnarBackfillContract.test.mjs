import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./chartDataPlane.ts', import.meta.url), 'utf8');
const start = source.indexOf('private mergeOlder(');
const end = source.indexOf('private setColumnarHistory(', start);
assert.ok(start >= 0 && end > start,
  'older-history merge must remain a single data-plane lifecycle boundary');
const merge = source.slice(start, end);

assert.ok(merge.includes('const wasColumnar = Boolean(this.state.columns)'),
  'backfill must detect whether the authoritative chart data is columnar');
assert.ok(merge.includes('this.canonicalPlane.reconcileHistoricalCandleRows(merged)'),
  'columnar backfill must reconcile into the existing canonical data plane');
assert.ok(merge.includes('this.state.columns = this.columnarSnapshot()'),
  'columnar backfill must publish a new typed snapshot after reconciliation');
assert.ok(merge.includes('this.state.candles = []'),
  'columnar charts must not be demoted into the object-candle render path');
assert.ok(merge.includes('marketDataGraph.syncBase(this.instrumentKey, this.timeframe, merged)'),
  'secondary timeframe consumers must receive the reconciled candle timeline');

const columnarBranch = merge.slice(
  merge.indexOf('if (wasColumnar)'),
  merge.indexOf('} else {', merge.indexOf('if (wasColumnar)')),
);
assert.ok(columnarBranch.length > 0);
assert.ok(!columnarBranch.includes('this.state.columns = undefined'),
  'columnar state may only be cleared by the explicit compatibility fallback');

console.log('CHART_DATA_PLANE_COLUMNAR_BACKFILL_CONTRACT_OK');
