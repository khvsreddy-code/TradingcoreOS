import assert from 'node:assert/strict';
import { CoreSpiritCompiler } from './compiler.ts';
import { CoreSpiritRuntime } from './runtime.ts';

// Force a deterministic VM failure after the script has mutated persistent and
// intrabar state and emitted one retained output. This models a later builtin,
// collection, request, strategy, or drawing failure mid-evaluation.
const source = [
  '//@version=6',
  'indicator("Failed bar atomicity")',
  'var int committedCount = 0',
  'varip int tickCount = 0',
  'committedCount := committedCount + 1',
  'tickCount := tickCount + 1',
  'plot(committedCount)',
  'plot(tickCount)',
].join('\\n');
const compiled = new CoreSpiritCompiler().compileSource(source, 'failed-bar-atomicity', { frontend:'pine-v6' });
assert.ok(compiled.ir, compiled.diagnostics.map(item => item.code + ': ' + item.message).join('\\n'));

for (const executionTier of ['reference', 'optimized']) {
  const runtime = new CoreSpiritRuntime({
    sourceId:'failed-bar-atomicity-' + executionTier,
    executionTier,
    maxOutputsPerBar:1,
  });
  runtime.loadIr(compiled.ir);
  const before = runtime.exportCheckpoint();
  const result = runtime.executeBar({
    timestamp:'2026-12-03T09:15:00.000Z',
    open:100, high:102, low:99, close:101, volume:100,
  }, 'realtime');

  assert.ok(result.diagnostics.some(message => message.includes('output limit exceeded')),
    executionTier + ': the induced mid-bar failure must be observable');
  assert.deepEqual(result.outputs, [],
    executionTier + ': a failed revision must not expose partial plots or drawings');
  assert.deepEqual(runtime.exportCheckpoint(), before,
    executionTier + ': a failed revision must restore history, persistent/varip state, and kernel snapshots');
  assert.equal(runtime.getRealtimeLifecycle(), 'idle',
    executionTier + ': failed bar evaluation must leave no open realtime transaction');
}

console.log('CORESPIRIT_FAILED_EVALUATION_ROLLBACK_OK');
