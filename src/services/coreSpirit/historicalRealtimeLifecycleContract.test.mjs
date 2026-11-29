import assert from 'node:assert/strict';
import { CoreSpiritCompiler } from './compiler.ts';
import { CoreSpiritRuntime } from './runtime.ts';

const source = [
  '//@version=6',
  'indicator("Historical realtime parity")',
  'var int barCount = 0',
  'varip int tickCount = 0',
  'barCount := barCount + 1',
  'tickCount := tickCount + 1',
  'plot(barCount)',
  'plot(tickCount)',
].join('\n');
const compiled = new CoreSpiritCompiler().compileSource(source, 'historical-realtime-lifecycle', { frontend:'pine-v6' });
assert.ok(compiled.ir, compiled.diagnostics.map(item => item.code + ': ' + item.message).join('\n'));

const history = [
  { timestamp:'2026-11-25T09:15:00.000Z', open:100, high:102, low:99, close:101, volume:100 },
  { timestamp:'2026-11-25T09:20:00.000Z', open:101, high:103, low:100, close:102, volume:110 },
];
const baseBar = { timestamp:'2026-11-25T09:25:00.000Z', open:102, high:102, low:102, close:102, volume:10 };
const ticks = [
  { timestamp:Date.parse('2026-11-25T09:25:01.000Z'), price:103, volume:5, sequence:1 },
  { timestamp:Date.parse('2026-11-25T09:25:02.000Z'), price:104, volume:7, sequence:2 },
];
const runtime = mode => {
  const instance = new CoreSpiritRuntime({ sourceId:'historical-realtime-lifecycle-' + mode, executionMode:mode });
  instance.loadIr(compiled.ir);
  instance.executeIr(compiled.ir, history);
  return instance;
};

// Invalid historical input must be rejected before runtime state is reset.
const validationRuntime = runtime('realtime');
const beforeInvalidHistory = validationRuntime.exportCheckpoint();
assert.throws(
  () => validationRuntime.executeIr(compiled.ir, [history[0], { ...history[1], timestamp:history[0].timestamp }]),
  /strictly increasing timestamps/,
);
assert.deepEqual(validationRuntime.exportCheckpoint(), beforeInvalidHistory,
  'historical preflight must leave the prior runtime intact on invalid chronology');

// A closed historical candle cannot silently become a duplicate realtime bar.
assert.throws(
  () => validationRuntime.executeBar({ ...history[1], close:104, high:104 }, 'realtime'),
  /committed candle/,
);
assert.deepEqual(validationRuntime.exportCheckpoint(), beforeInvalidHistory,
  'late live-tail revisions must not append duplicate timestamp bars');

// Full-bar cancellation restores the pre-bar locals and intrabar persistent state.
const cancelled = runtime('realtime');
const beforeCancelledBar = cancelled.exportCheckpoint();
cancelled.executeTick(ticks[0], baseBar, false);
cancelled.rollbackRealtimeBar();
assert.deepEqual(cancelled.exportCheckpoint(), beforeCancelledBar,
  'rolling back a whole forming bar must restore its pre-bar runtime and varip state');

// Streaming and tick replay use identical candle identity and transaction semantics.
const live = runtime('realtime');
let workingBar = { ...baseBar };
for (const tick of ticks) {
  live.executeTick(tick, workingBar, false);
  workingBar = {
    ...workingBar,
    high:Math.max(workingBar.high, tick.price),
    low:Math.min(workingBar.low, tick.price),
    close:tick.price,
    volume:workingBar.volume + (tick.volume ?? 0),
  };
}
const liveOpenState = live.getState();
assert.equal(liveOpenState.barIndex, 2);
assert.equal(liveOpenState.time, Math.floor(Date.parse(baseBar.timestamp) / 1000));
assert.equal(liveOpenState.barState.isConfirmed, false);

const replay = runtime('replay');
const replayTicks = replay.executeHistoricalTicks(ticks, baseBar);
assert.equal(replayTicks.length, 2);
assert.ok(replayTicks.every(result => result.state.barIndex === 2),
  'every trade tick must revise one candle index');
assert.ok(replayTicks.every(result => result.state.barState.barPhase === 'replay' && !result.state.barState.isConfirmed),
  'intrabar replay observations must remain unconfirmed until explicit bar close');
assert.equal(replay.exportCheckpoint().history.length, history.length + 1,
  'one tick sequence must append exactly one candle');
assert.equal(replay.exportCheckpoint().history.at(-1).timestamp, baseBar.timestamp,
  'tick timestamps must never replace the candle-open timestamp');

live.confirmRealtimeBar();
replay.confirmRealtimeBar();
const liveCheckpoint = live.exportCheckpoint();
const replayCheckpoint = replay.exportCheckpoint();
assert.deepEqual(liveCheckpoint.persistentState, replayCheckpoint.persistentState,
  'live streaming and tick replay must commit identical var state for the same event sequence');
assert.deepEqual(liveCheckpoint.intrabarState, replayCheckpoint.intrabarState,
  'live streaming and tick replay must commit identical varip state for the same event sequence');
assert.deepEqual(liveCheckpoint.history, replayCheckpoint.history,
  'live streaming and tick replay must build the same canonical OHLCV candle');
assert.equal(liveCheckpoint.history.length, history.length + 1);
assert.equal(liveCheckpoint.history.at(-1).timestamp, baseBar.timestamp);
assert.equal(liveCheckpoint.persistentState.barCount, 3);
assert.equal(liveCheckpoint.intrabarState.tickCount, 5,
  'two historical bars, two intrabar updates and the final confirmation must produce five varip executions');
assert.equal(replay.getState().barState.barPhase, 'replay');
assert.equal(replay.getState().barState.isConfirmed, true);
assert.equal(replay.getState().barState.isRealtime, false);
assert.equal(live.getState().barState.barPhase, 'confirmed');
assert.equal(live.getState().barState.isConfirmed, true);

console.log('CORESPIRIT_HISTORICAL_REALTIME_LIFECYCLE_OK');
