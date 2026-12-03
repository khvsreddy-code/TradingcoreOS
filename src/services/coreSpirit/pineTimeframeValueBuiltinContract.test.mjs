import assert from 'node:assert/strict';
import { CoreSpiritCompiler } from './compiler.ts';
import { CoreSpiritRuntime } from './runtime.ts';
import { getPineV6BuiltinDefinition, pineV6BuiltinIsExecutable } from './pineBuiltinRegistry.ts';

const members=['period','multiplier','isseconds','isminutes','isintraday','isdaily','isweekly','ismonthly','isdwm'];
for(const member of members){
  const definition=getPineV6BuiltinDefinition('timeframe',member);
  assert.ok(definition,'timeframe.'+member+' must be in the v6 inventory');
  assert.equal(definition.status,'implemented','timeframe.'+member+' must be host-backed');
  assert.ok(pineV6BuiltinIsExecutable(definition));
}

const source=[
  '//@version=6',
  'indicator("Pine timeframe values")',
  'plot(timeframe.multiplier)',
  'plot(timeframe.period == "5" ? 1 : 0)',
  'plot(timeframe.period == "15S" ? 1 : 0)',
  'plot(timeframe.isseconds ? 1 : 0)',
  'plot(timeframe.isminutes ? 1 : 0)',
  'plot(timeframe.isintraday ? 1 : 0)',
  'plot(timeframe.isdaily ? 1 : 0)',
  'plot(timeframe.isweekly ? 1 : 0)',
  'plot(timeframe.ismonthly ? 1 : 0)',
  'plot(timeframe.isdwm ? 1 : 0)',
].join('\n');
const compiled=new CoreSpiritCompiler().compileSource(source,'pine-timeframe-values',{frontend:'pine-v6'});
assert.ok(compiled.ir,compiled.diagnostics.map(item=>item.code+': '+item.message).join('\n'));
const bar={
  timestamp:'2026-12-03T09:15:00.000Z',
  open:100,high:101,low:99,close:100,volume:100,
};
const values=result=>result.outputs.filter(item=>item.kind==='series').map(item=>Number(item.value));

for(const executionTier of ['reference','optimized']){
  const fiveMinuteRuntime=new CoreSpiritRuntime({
    sourceId:'pine-timeframe-values-5m-'+executionTier,timeframe:'5m',executionTier,
  });
  fiveMinuteRuntime.loadIr(compiled.ir);
  const fiveMinute=fiveMinuteRuntime.executeIr(compiled.ir,[bar]);
  assert.deepEqual(values(fiveMinute),[5,1,0,0,1,1,0,0,0,0],
    executionTier+': 5m timeframe values expose minute multiplier, canonical period and intraday classifications');

  const dailyRuntime=new CoreSpiritRuntime({
    sourceId:'pine-timeframe-values-1d-'+executionTier,timeframe:'1D',executionTier,
  });
  dailyRuntime.loadIr(compiled.ir);
  const daily=dailyRuntime.executeIr(compiled.ir,[bar]);
  assert.deepEqual(values(daily),[1,0,0,0,0,0,1,0,0,1],
    executionTier+': 1D timeframe values expose daily/dwm classifications without reporting an intraday period');

  const monthlyRuntime=new CoreSpiritRuntime({
    sourceId:'pine-timeframe-values-1M-'+executionTier,timeframe:'1M',executionTier,
  });
  monthlyRuntime.loadIr(compiled.ir);
  const monthly=monthlyRuntime.executeIr(compiled.ir,[bar]);
  assert.deepEqual(values(monthly),[1,0,0,0,0,0,0,0,1,1],
    executionTier+': 1M timeframe values preserve uppercase month semantics');
  const weeklyRuntime=new CoreSpiritRuntime({
    sourceId:'pine-timeframe-values-1W-'+executionTier,timeframe:'1W',executionTier,
  });
  weeklyRuntime.loadIr(compiled.ir);
  const weekly=weeklyRuntime.executeIr(compiled.ir,[bar]);
  assert.deepEqual(values(weekly),[1,0,0,0,0,0,0,1,0,1],
    executionTier+': 1W timeframe values recognize uppercase weekly suffixes');

  const secondsRuntime=new CoreSpiritRuntime({
    sourceId:'pine-timeframe-values-15S-'+executionTier,timeframe:'15S',executionTier,
  });
  secondsRuntime.loadIr(compiled.ir);
  const seconds=secondsRuntime.executeIr(compiled.ir,[bar]);
  assert.deepEqual(values(seconds),[15,0,1,0,1,0,0,0,0,0],
    executionTier+': 15S timeframe values preserve uppercase seconds and period suffixes');

  const hourlyRuntime=new CoreSpiritRuntime({
    sourceId:'pine-timeframe-values-1h-'+executionTier,timeframe:'1h',executionTier,
  });
  hourlyRuntime.loadIr(compiled.ir);
  const hourly=hourlyRuntime.executeIr(compiled.ir,[bar]);
  assert.deepEqual(values(hourly),[60,0,0,1,1,0,0,0,0,0],
    executionTier+': hourly aliases normalize to 60 minutes and retain intraday classifications');
}
console.log('PINE_TIMEFRAME_VALUE_BUILTINS_OK');
