import assert from 'node:assert/strict';
import {
  chartPerformanceTelemetry,
  MAX_CHART_PERFORMANCE_METRIC_KEYS,
} from './chartPerformanceTelemetry.ts';

assert.ok(Number.isSafeInteger(MAX_CHART_PERFORMANCE_METRIC_KEYS));
assert.ok(MAX_CHART_PERFORMANCE_METRIC_KEYS > 0);

chartPerformanceTelemetry.reset();
const prefix = 'chart-performance-bounded-contract:';
for (let index = 0; index < MAX_CHART_PERFORMANCE_METRIC_KEYS + 24; index += 1) {
  chartPerformanceTelemetry.recordPacket(prefix + index);
}

const keys = chartPerformanceTelemetry.keys();
assert.equal(keys.length, MAX_CHART_PERFORMANCE_METRIC_KEYS,
  'per-dataset telemetry must remain within its explicit retention budget');
assert.equal(keys.includes(prefix + '0'), false,
  'oldest inactive metric entries must be evicted first');
assert.equal(keys.includes(prefix + (MAX_CHART_PERFORMANCE_METRIC_KEYS + 23)), true,
  'the newest active chart dataset must retain its metrics');

chartPerformanceTelemetry.recordPacket(prefix + '0');
assert.equal(chartPerformanceTelemetry.keys().length, MAX_CHART_PERFORMANCE_METRIC_KEYS,
  're-admitting an evicted dataset must not grow the registry beyond its cap');
assert.equal(chartPerformanceTelemetry.keys().at(-1), prefix + '0',
  're-admitted metrics must become the newest retained entry');

chartPerformanceTelemetry.reset();
console.log('CHART_PERFORMANCE_TELEMETRY_BOUNDED_CONTRACT_OK');
