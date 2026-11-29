import assert from 'node:assert/strict';
import { CoreSpiritCompiler } from './compiler.ts';
import { CoreSpiritRuntime } from './runtime.ts';
const source=['let total: state<float> = 0','on bar {','  total := total + close[0]','}','plot total'].join('\n');
const compiled=new CoreSpiritCompiler().compileSource(source,'state-checkpoint-contract');
assert.ok(compiled.ir,compiled.diagnostics.map(x=>x.message).join('; '));
const bars=[
 {timestamp:'2026-11-25T09:15:00.000Z',open:10,high:11,low:9,close:10,volume:100},
 {timestamp:'2026-11-25T09:20:00.000Z',open:20,high:21,low:19,close:20,volume:100},
 {timestamp:'2026-11-25T09:25:00.000Z',open:30,high:31,low:29,close:30,volume:100}
];
const original=new CoreSpiritRuntime({sourceId:'state-checkpoint-original'});
original.executeIr(compiled.ir,bars.slice(0,2));
const checkpoint=original.exportCheckpoint();
assert.equal(checkpoint.persistentState.total,30,'checkpoint must include persistent language state');
const resumed=new CoreSpiritRuntime({sourceId:'state-checkpoint-resumed'});
resumed.loadIr(compiled.ir);
assert.equal(resumed.restoreCheckpoint(checkpoint),true,'checkpoint must restore into a fresh runtime');
resumed.executeBar(bars[2],'confirmed');
resumed.confirmRealtimeBar();
const oracle=new CoreSpiritRuntime({sourceId:'state-checkpoint-oracle'});
oracle.executeIr(compiled.ir,bars);
assert.deepEqual(resumed.exportCheckpoint().persistentState,oracle.exportCheckpoint().persistentState,
 'restored persistent state must continue to the same value as clean chronological execution');


/** Stateful built-in kernel checkpoints must survive a process reconnect. */
const kernelSource = [
  '//@version=6',
  'indicator("Stateful kernel reconnect")',
  'plot(ta.rsi(close, 3))',
].join('\n');
const kernelCompiled = new CoreSpiritCompiler().compileSource(kernelSource, 'state-checkpoint-rsi', { frontend:'pine-v6' });
assert.ok(kernelCompiled.ir, kernelCompiled.diagnostics.map(item => item.code + ': ' + item.message).join('\n'));
const kernelBars = [
  { timestamp:'2026-11-25T09:15:00.000Z', open:10, high:12, low:9, close:11, volume:100 },
  { timestamp:'2026-11-25T09:20:00.000Z', open:11, high:13, low:10, close:12, volume:110 },
  { timestamp:'2026-11-25T09:25:00.000Z', open:12, high:14, low:11, close:13, volume:120 },
  { timestamp:'2026-11-25T09:30:00.000Z', open:13, high:15, low:12, close:14, volume:130 },
];
const kernelOriginal = new CoreSpiritRuntime({ sourceId:'state-checkpoint-kernel-original' });
kernelOriginal.loadIr(kernelCompiled.ir);
kernelOriginal.executeIr(kernelCompiled.ir, kernelBars.slice(0, 3));
const kernelCheckpoint = kernelOriginal.exportCheckpoint();
assert.ok(kernelCheckpoint.kernelSnapshots.length > 0,
  'checkpoint must persist warm stateful-kernel snapshots');

const kernelResumed = new CoreSpiritRuntime({ sourceId:'state-checkpoint-kernel-resumed' });
kernelResumed.loadIr(kernelCompiled.ir);
assert.equal(kernelResumed.restoreCheckpoint(kernelCheckpoint), true,
  'compatible stateful-kernel snapshots must restore into a fresh runtime');
kernelResumed.executeBar(kernelBars[3], 'confirmed');

const kernelOracle = new CoreSpiritRuntime({ sourceId:'state-checkpoint-kernel-oracle' });
kernelOracle.executeIr(kernelCompiled.ir, kernelBars);
assert.deepEqual(
  kernelResumed.getKernelStateSnapshots(),
  kernelOracle.getKernelStateSnapshots(),
  'a resumed RSI kernel must match uninterrupted chronological evaluation',
);

const developingCheckpoint = kernelOriginal.exportCheckpoint();
const developingRuntime = new CoreSpiritRuntime({ sourceId:'state-checkpoint-developing-resume' });
developingRuntime.loadIr(kernelCompiled.ir);
const developingBar = { timestamp:'2026-11-25T09:35:00.000Z', open:14, high:16, low:13, close:15, volume:140 };
developingRuntime.executeBar(developingBar, 'realtime');
const interruptedCheckpoint = developingRuntime.exportCheckpoint();
const interruptedRuntime = new CoreSpiritRuntime({ sourceId:'state-checkpoint-interrupted-resume' });
interruptedRuntime.loadIr(kernelCompiled.ir);
assert.equal(interruptedRuntime.restoreCheckpoint(interruptedCheckpoint), false,
  'a forming bar cannot be reattached without its open transaction journal');
assert.equal(developingCheckpoint.state.barState.isConfirmed, true,
  'the kernel checkpoint used for reconnect represents a confirmed bar');

console.log('CORESPIRIT_STATE_CHECKPOINT_OK');