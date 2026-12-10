import assert from 'node:assert/strict';
import { CoreSpiritCompiler } from './compiler.ts';
import { CoreSpiritRuntime } from './runtime.ts';

const source=[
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
const compiled=new CoreSpiritCompiler().compileSource(source,'native-timeframe-values');
assert.ok(compiled.ir,compiled.diagnostics.map(item=>item.code+': '+item.message).join('\n'));
assert.deepEqual(compiled.diagnostics.filter(item=>item.severity==='error'),[]);
assert.equal(compiled.ir.entry.instructions.filter(item=>item.op==='call'&&item.name==='__timeframe_value').length,10,
  'native timeframe values must lower through the CoreSpirit timeframe ABI');
const bar={timestamp:'2026-12-03T09:15:00.000Z',open:100,high:101,low:99,close:100,volume:100};
const values=result=>result.outputs.filter(item=>item.kind==='series').map(item=>Number(item.value));

for(const executionTier of ['reference','optimized']){
  for(const [timeframe,expected] of [
    ['5m',[5,1,0,0,1,1,0,0,0,0]],
    ['1D',[1,0,0,0,0,0,1,0,0,1]],
    ['1W',[1,0,0,0,0,0,0,1,0,1]],
    ['1M',[1,0,0,0,0,0,0,0,1,1]],
    ['15S',[15,0,1,1,0,1,0,0,0,0]],
    ['1h',[60,0,0,0,1,1,0,0,0,0]],
  ]){
    const runtime=new CoreSpiritRuntime({sourceId:`native-timeframe-${timeframe}-${executionTier}`,timeframe,executionTier});
    runtime.loadIr(compiled.ir);
    assert.deepEqual(values(runtime.executeIr(compiled.ir,[bar])),expected,
      `${executionTier}: native timeframe metadata must classify ${timeframe} consistently`);
  }
}

const unsupported=new CoreSpiritCompiler().compileSource('plot(timeframe.unknown)','native-timeframe-unknown');
assert.ok(unsupported.diagnostics.some(item=>item.code==='UNKNOWN_TIMEFRAME_MEMBER'),
  'unknown timeframe values must fail during native semantic analysis');
console.log('CORESPIRIT_NATIVE_TIMEFRAME_NAMESPACE_OK');

