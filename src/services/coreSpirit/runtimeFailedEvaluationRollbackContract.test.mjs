import assert from 'node:assert/strict';
import { CoreSpiritCompiler } from './compiler.ts';
import { CoreSpiritRuntime } from './runtime.ts';
import { CoreEventBus } from '../core/event/eventBus.ts';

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
].join('\n');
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

// Historical execution uses the same fail-closed contract. A late failure must
// invalidate the whole pass rather than commit the failed bar and continue.
const historicalSource = [
  '//@version=6',
  'indicator("Failed historical pass atomicity")',
  'var int committedCount = 0',
  'committedCount := committedCount + 1',
  'if (bar_index == 2) {',
  '  array.get(array.from(1), 5)',
  '}',
  'plot(committedCount)',
].join('\n');
const historicalCompiled = new CoreSpiritCompiler().compileSource(
  historicalSource,'failed-historical-pass-atomicity',{frontend:'pine-v6'}
);
assert.ok(historicalCompiled.ir,
  historicalCompiled.diagnostics.map(item=>item.code+': '+item.message).join('\n'));

const historicalBars = [0,1,2,3].map(index=>({
  timestamp:new Date(Date.parse('2026-12-03T09:15:00.000Z')+index*300_000).toISOString(),
  open:100+index,high:102+index,low:99+index,close:101+index,volume:100,
}));
for (const executionTier of ['reference','optimized']) {
  const runtime = new CoreSpiritRuntime({
    sourceId:'failed-historical-pass-'+executionTier,
    executionTier,
  });
  runtime.loadIr(historicalCompiled.ir);
  const result = runtime.executeIr(historicalCompiled.ir,historicalBars);
  assert.ok(result.diagnostics.some(message=>message.includes('bar 2')&&/array\.get index is outside/.test(message)),
    executionTier+': the late historical failure must be attached to its bar');
  assert.deepEqual(result.outputs,[],
    executionTier+': an aborted historical pass must not leak plots from earlier bars or the failing bar');
  assert.equal(result.state.barIndex,-1,
    executionTier+': failed historical execution must leave a clean initial runtime state');
  assert.equal(runtime.exportCheckpoint().history.length,0,
    executionTier+': failed historical execution must not retain partial history');
  assert.deepEqual(runtime.exportCheckpoint().persistentState,{},
    executionTier+': failed historical execution must not retain partial persistent state');
  assert.equal(runtime.getExecutionStateMachineSnapshot().phase,'initialized',
    executionTier+': failed historical execution must not leave an active lifecycle phase');
}
console.log('CORESPIRIT_FAILED_HISTORICAL_PASS_ATOMICITY_OK');

const visualStateSource = [
  'edition@1.2',
  'indicator "Failed visual state rollback" {',
  '  let panel = ui.panel("Rollback UI");',
  '  panel.number("ATR", 14);',
  '  let workspace = app.create("Rollback App");',
  '  app.chart("main");',
  '  visual.line("line-1", time, close, time, close);',
  '  plot(1);',
  '  plot(2);',
  '}',
].join('\n');
const visualStateCompiled = new CoreSpiritCompiler().compileSource(
  visualStateSource,'failed-visual-state-rollback'
);
assert.ok(visualStateCompiled.ir,
  visualStateCompiled.diagnostics.map(item=>item.code+': '+item.message).join('\n'));
const pineNativeVisualRejected = new CoreSpiritCompiler().compileSource([
  '//@version=6',
  'indicator("Pine cannot call native visual API")',
  'visual.line("line-1", time, close, time, close)',
].join('\n'),'pine-native-visual-isolation',{frontend:'pine-v6'});
assert.ok(pineNativeVisualRejected.diagnostics.some(item=>item.code==='PINE_BUILTIN_UNKNOWN'),
  'the native visual member fix must not leak CoreSpirit-only APIs into the Pine v6 builtin namespace');
const visualRuntime = new CoreSpiritRuntime({
  sourceId:'failed-visual-state-rollback',
  executionTier:'reference',
  maxOutputsPerBar:1,
});
visualRuntime.loadIr(visualStateCompiled.ir);
const visualFailure = visualRuntime.executeBar({
  timestamp:'2026-12-03T09:15:00.000Z',
  open:100,high:102,low:99,close:101,volume:100,
},'realtime');
assert.ok(visualFailure.diagnostics.some(message=>message.includes('output limit exceeded')),
  'the visual-state rollback fixture must fail after UI, app and drawing mutation');
assert.deepEqual(visualRuntime.getWorkspaceState(),{
  ui:{version:1,revision:0,panels:[]},
  app:null,
  visuals:{version:1,revision:0,specs:[]},
},'failed realtime bars must roll back UI controls, app widgets and retained visual specifications');

console.log('CORESPIRIT_FAILED_VISUAL_STATE_ROLLBACK_OK');

const conditionalVisualSource = [
  'edition@1.2',
  'indicator "Forming visual revision rollback" {',
  '  if (close > 100) {',
  '    let panel = ui.panel("Conditional UI");',
  '    panel.number("ATR", 14);',
  '    let workspace = app.create("Conditional App");',
  '    app.chart("conditional");',
  '    visual.line("conditional-line", time, close, time, close);',
  '  }',
  '  plot(close);',
  '}',
].join('\n');
const conditionalVisualCompiled = new CoreSpiritCompiler().compileSource(
  conditionalVisualSource,'forming-visual-revision-rollback'
);
assert.ok(conditionalVisualCompiled.ir,
  conditionalVisualCompiled.diagnostics.map(item=>item.code+': '+item.message).join('\n'));
const conditionalVisualRuntime = new CoreSpiritRuntime({
  sourceId:'forming-visual-revision-rollback',
  executionTier:'reference',
});
conditionalVisualRuntime.loadIr(conditionalVisualCompiled.ir);
const firstVisualRevision = conditionalVisualRuntime.executeBar({
  timestamp:'2026-12-03T09:15:00.000Z',
  open:100,high:102,low:99,close:101,volume:100,
},'realtime');
assert.equal(firstVisualRevision.diagnostics.length,0);
assert.equal(conditionalVisualRuntime.getWorkspaceState().ui.panels.length,1);
assert.equal(conditionalVisualRuntime.getWorkspaceState().app?.title,'Conditional App');
assert.equal(conditionalVisualRuntime.getWorkspaceState().visuals.specs.length,1);
const secondVisualRevision = conditionalVisualRuntime.executeBar({
  timestamp:'2026-12-03T09:15:00.000Z',
  open:100,high:102,low:98,close:99,volume:110,
},'realtime');
assert.equal(secondVisualRevision.diagnostics.length,0);
assert.deepEqual(conditionalVisualRuntime.getWorkspaceState(),{
  ui:{version:1,revision:0,panels:[]},
  app:null,
  visuals:{version:1,revision:0,specs:[]},
},'a later forming revision must remove UI/app/drawing objects no longer emitted by the source');

console.log('CORESPIRIT_FORMING_VISUAL_REVISION_ROLLBACK_OK');

const alertFailureSource = [
  '//@version=6',
  'indicator("Failed alert emission")',
  'alert("must-not-leak", alert.freq_once_per_bar)',
  'plot(1)',
  'plot(2)',
].join('\n');
const alertFailureCompiled = new CoreSpiritCompiler().compileSource(
  alertFailureSource,'failed-alert-emission',{frontend:'pine-v6'}
);
assert.ok(alertFailureCompiled.ir,
  alertFailureCompiled.diagnostics.map(item=>item.code+': '+item.message).join('\n'));
const alertBus = new CoreEventBus();
const leakedAlerts = [];
alertBus.on('script.alert',event=>leakedAlerts.push(event));
const alertRuntime = new CoreSpiritRuntime({
  sourceId:'failed-alert-emission',
  executionMode:'realtime',
  executionTier:'reference',
  maxOutputsPerBar:1,
},alertBus);
alertRuntime.loadIr(alertFailureCompiled.ir);
const failedAlertResult = alertRuntime.executeBar({
  timestamp:'2026-12-03T09:15:00.000Z',
  open:100,high:102,low:99,close:101,volume:100,
},'realtime');
assert.ok(failedAlertResult.diagnostics.some(message=>message.includes('output limit exceeded')));
assert.equal(leakedAlerts.length,0,
  'an alert queued before a later VM error must not escape the failed bar evaluation');

const successfulAlertSource = [
  '//@version=6',
  'indicator("Successful alert emission")',
  'alert("committed-tick", alert.freq_once_per_bar)',
  'plot(close)',
].join('\n');
const successfulAlertCompiled = new CoreSpiritCompiler().compileSource(
  successfulAlertSource,'successful-alert-emission',{frontend:'pine-v6'}
);
assert.ok(successfulAlertCompiled.ir,
  successfulAlertCompiled.diagnostics.map(item=>item.code+': '+item.message).join('\n'));
const successfulAlertBus = new CoreEventBus();
const successfulAlerts = [];
successfulAlertBus.on('script.alert',event=>successfulAlerts.push(event));
const successfulAlertRuntime = new CoreSpiritRuntime({
  sourceId:'successful-alert-emission',
  executionMode:'realtime',
  executionTier:'reference',
},successfulAlertBus);
successfulAlertRuntime.loadIr(successfulAlertCompiled.ir);
const successfulAlertResult = successfulAlertRuntime.executeBar({
  timestamp:'2026-12-03T09:15:00.000Z',
  open:100,high:102,low:99,close:101,volume:100,
},'realtime');
assert.equal(successfulAlertResult.diagnostics.length,0);
assert.equal(successfulAlerts.length,1,
  'a successful forming-bar evaluation must still dispatch alert.freq_once_per_bar immediately after it completes');

console.log('CORESPIRIT_FAILED_ALERT_SIDE_EFFECT_ROLLBACK_OK');
