import assert from 'node:assert/strict';
import { CoreSpiritCompiler } from './compiler.ts';
import { CoreSpiritRuntime } from './runtime.ts';
import { getPineV6BuiltinDefinition, pineV6BuiltinIsExecutable } from './pineBuiltinRegistry.ts';

const names=['isfirst','islast','ishistory','isrealtime','isconfirmed','isnew'];
for(const name of names){
  const definition=getPineV6BuiltinDefinition('barstate',name);
  assert.ok(definition,name+' must exist in the v6 builtin manifest');
  assert.equal(definition.status,'implemented',name+' is backed by the VM host bar-state contract');
  assert.ok(pineV6BuiltinIsExecutable(definition),name+' must not remain catalogue-only');
}

const source=[
  '//@version=6',
  'indicator("Pine barstate values")',
  'plot(barstate.isfirst ? 1 : 0)',
  'plot(barstate.islast ? 1 : 0)',
  'plot(barstate.ishistory ? 1 : 0)',
  'plot(barstate.isrealtime ? 1 : 0)',
  'plot(barstate.isconfirmed ? 1 : 0)',
  'plot(barstate.isnew ? 1 : 0)',
].join('\n');
const compiled=new CoreSpiritCompiler().compileSource(source,'pine-barstate-values',{frontend:'pine-v6'});
assert.ok(compiled.ir,compiled.diagnostics.map(item=>item.code+': '+item.message).join('\n'));

const bar=(timestamp,close)=>({
  timestamp,open:close,high:close+1,low:close-1,close,volume:100,
});
const series=(result)=>result.outputs
  .filter(item=>item.kind==='series')
  .map(item=>Number(item.value));

const historicalRuntime=new CoreSpiritRuntime({
  sourceId:'pine-barstate-values-historical',
  executionTier:'reference',
});
historicalRuntime.loadIr(compiled.ir);
const history=historicalRuntime.executeIr(compiled.ir,[
  bar('2026-12-03T09:15:00.000Z',100),
  bar('2026-12-03T09:20:00.000Z',101),
]);
const historyValues=series(history);
assert.deepEqual(historyValues,[
  1,0,1,0,1,1,
  0,1,1,0,1,1,
], 'historical barstate values must follow index, final-bar, historical and confirmation semantics');

const realtimeRuntime=new CoreSpiritRuntime({
  sourceId:'pine-barstate-values-realtime',
  executionMode:'realtime',
  executionTier:'reference',
});
realtimeRuntime.loadIr(compiled.ir);
const firstTick=realtimeRuntime.executeBar(bar('2026-12-03T09:25:00.000Z',102),'realtime');
assert.deepEqual(series(firstTick),[1,1,0,1,0,1],
  'the first forming tick is first/last/realtime/new but neither historical nor confirmed');
const revisedTick=realtimeRuntime.executeBar(bar('2026-12-03T09:25:00.000Z',103),'realtime');
assert.deepEqual(series(revisedTick),[1,1,0,1,0,0],
  'a forming-bar revision is still realtime/last but is not a new bar');
const confirmedTick=realtimeRuntime.executeBar(bar('2026-12-03T09:25:00.000Z',103),'confirmed');
assert.deepEqual(series(confirmedTick),[1,1,0,1,1,0],
  'the host-confirmed tick changes isconfirmed without reverting isrealtime');

console.log('PINE_BARSTATE_VALUE_BUILTINS_OK');
