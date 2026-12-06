import assert from 'node:assert/strict';
import { PineV6Frontend } from './pineV6Frontend.ts';
import { CoreSpiritCompiler } from '../compiler.ts';
import { CoreSpiritRuntime } from '../runtime.ts';
import { getPineV6BuiltinDefinition, pineV6BuiltinIsExecutable } from '../pineBuiltinRegistry.ts';

const frontend=new PineV6Frontend();
for(const kind of ['indicator','strategy','library'] as const){
  const result=frontend.parse(`//@version=6\n${kind}("Pine ${kind} fixture", overlay=true)\nplot(close)`);
  assert.ok(result.ast,result.diagnostics.map(item=>item.message).join('; '));
  assert.equal(result.ast.programKind,kind);
  assert.equal(result.ast.pineDeclaration?.kind,kind);
  assert.equal(result.ast.pineDeclaration?.title,`Pine ${kind} fixture`);
  assert.equal(result.ast.pineDeclaration?.version,6);
  assert.equal(result.ast.pineDeclaration?.arguments[0]?.value,'"Pine '+kind+' fixture"');
}
const compiled=new CoreSpiritCompiler().compileSource('//@version=6\nindicator("Pine compile fixture")\nplot(close)','pine-v6-compile-fixture',{frontend:'pine-v6'});
assert.ok(compiled.ir,compiled.diagnostics.map(item=>item.code+': '+item.message).join('\n'));
assert.equal(compiled.ir?.programKind,'indicator');
assert.equal(compiled.ir?.pineDeclaration?.title,'Pine compile fixture');
assert.equal(frontend.parse('//@version=5\nindicator("old")\nplot(close)').diagnostics[0]?.code,'PINE_VERSION_UNSUPPORTED');
assert.equal(frontend.parse('//@version=6\nplot(close)').diagnostics[0]?.code,'PINE_MISSING_DECLARATION');
assert.equal(frontend.parse('//@version=6\nindicator("one")\nstrategy("two")').diagnostics[0]?.code,'PINE_DUPLICATE_OR_SCOPED_DECLARATION');

const alertSource = `//@version=6
indicator("Alert semantics")
alert("tick", alert.freq_all)`;
const alertIndicator = frontend.parse(alertSource);
assert.ok(alertIndicator.ast,alertIndicator.diagnostics.map(item=>item.message).join('; '));
const alertCompiled = new CoreSpiritCompiler().compileSource(alertSource,'pine-alert-semantics',{frontend:'pine-v6'});
assert.ok(alertCompiled.ir,alertCompiled.diagnostics.map(item=>item.code+': '+item.message).join('\n'));
assert.ok(alertCompiled.ir!.entry.instructions.some(item=>item.op==='const'&&item.value==='all'),
  'alert.freq_all must lower to its Pine frequency enum value');
const alertConditionSource = `//@version=6
indicator("Alert condition declaration")
alertcondition(close > open, "Bullish", "Bullish candle")`;
const alertConditionParsed = frontend.parse(alertConditionSource);
assert.ok(alertConditionParsed.ast,alertConditionParsed.diagnostics.map(item=>item.code+': '+item.message).join('; '));
const alertConditionCompiled = new CoreSpiritCompiler().compileSource(alertConditionSource,'pine-alertcondition-semantics',{frontend:'pine-v6'});
assert.ok(alertConditionCompiled.ir,alertConditionCompiled.diagnostics.map(item=>item.code+': '+item.message).join('\\n'));
assert.ok(alertConditionCompiled.ir!.entry.instructions.some(item=>item.op==='emit'&&item.kind==='alertcondition'),
  'alertcondition() must remain a distinct Pine indicator event declaration');
const strategyAlertCondition = frontend.parse(`//@version=6
strategy("Alertcondition is not strategy API")
alertcondition(close > open, "Bullish", "Bullish candle")`);
assert.equal(strategyAlertCondition.diagnostics[0]?.code,'PINE_ALERTCONDITION_INDICATOR_ONLY');
const indicatorStrategyApi = frontend.parse([
  '//@version=6',
  'indicator("No strategy API")',
  'strategy.entry("Long", strategy.long)',
].join('\n'));
assert.equal(indicatorStrategyApi.diagnostics[0]?.code,'PINE_STRATEGY_NAMESPACE_REQUIRES_STRATEGY');

const strategySource = [
  '//@version=6',
  'strategy("Simulation only", pyramiding=1)',
  'strategy.entry("Long", strategy.long, 2)',
  'strategy.entry("Long OCA", strategy.long, 1, 100, 101, "entry-group", strategy.oca.reduce)',
  'strategy.order("Scale", strategy.short, 1, 105, 106)',
  'strategy.order("OCA", strategy.long, 1, 105, 106, "entry-group", strategy.oca.reduce)',
  'strategy.exit("Exit", "Long", 1, 50, 5, 105, 5, 98)',
  'strategy.close("Long", "manual", 1)',
  'strategy.close_all()',
  'strategy.cancel("Scale")',
  'strategy.cancel_all()',
].join('\n');
const strategyParsed = frontend.parse(strategySource);
assert.ok(strategyParsed.ast,strategyParsed.diagnostics.map(item=>item.message).join('; '));
const strategyCompiled = new CoreSpiritCompiler().compileSource(strategySource,'pine-strategy-simulation',{frontend:'pine-v6'});
assert.ok(strategyCompiled.ir,strategyCompiled.diagnostics.map(item=>item.code+': '+item.message).join('\n'));
for(const kind of ['strategyEntry','strategyOrder','strategyExit','strategyClose','strategyCloseAll','strategyCancel','strategyCancelAll']){
  assert.ok(strategyCompiled.ir!.entry.instructions.some(item=>item.op==='emit'&&item.kind===kind),
    'Pine '+kind+' should compile to a dedicated simulation-only command');
}



const varSource = [
  '//@version=6',
  'indicator("Pine var modes")',
  'var int barCount = 0',
  'varip int tickCount = 0',
  'barCount := barCount + 1',
  'tickCount := tickCount + 1',
  'plot(barCount)',
  'plot(tickCount)',
].join('\n');
const varCompiled = new CoreSpiritCompiler().compileSource(varSource, 'pine-var-modes', { frontend:'pine-v6' });
assert.ok(varCompiled.ir, varCompiled.diagnostics.map(item => item.code + ': ' + item.message).join('\n'));
const stateInstructions = varCompiled.ir!.entry.instructions.filter(item => item.op === 'setState');
assert.ok(stateInstructions.some(item => item.op === 'setState' && item.name === 'barCount' && item.storage === 'persistent'));
assert.ok(stateInstructions.some(item => item.op === 'setState' && item.name === 'tickCount' && item.storage === 'intrabar'));

const normalDeclarations = [
  '//@version=6',
  'indicator("Pine declarations")',
  'float currentClose = close',
  'int sampleCount = 1',
  'latest = close',
  'plot(currentClose)',
  'plot(sampleCount)',
  'plot(latest)',
].join('\n');
const normalCompiled = new CoreSpiritCompiler().compileSource(normalDeclarations, 'pine-normal-declarations', { frontend:'pine-v6' });
assert.ok(normalCompiled.ir, normalCompiled.diagnostics.map(item => item.code + ': ' + item.message).join('\n'));
const normalSets = normalCompiled.ir!.entry.instructions.filter(item => item.op === 'setLocal');
assert.ok(normalSets.some(item => item.op === 'setLocal' && item.name === 'currentClose'));
assert.ok(normalSets.some(item => item.op === 'setLocal' && item.name === 'sampleCount'));
assert.ok(normalSets.some(item => item.op === 'setLocal' && item.name === 'latest'));

for (const inputName of ['int','float','bool','string','source','color','timeframe','symbol','session','price','time','text_area']) {
  const definition=getPineV6BuiltinDefinition('input',inputName);
  assert.ok(definition,'input.'+inputName+' must be present in the Pine v6 input inventory');
  assert.equal(definition.status,'partial','input.'+inputName+' must accurately report partial host/settings conformance');
  assert.ok(pineV6BuiltinIsExecutable(definition),'input.'+inputName+' declaration lowering must be registered as executable');
}

const inputSource = [
  '//@version=6',
  'indicator("Pine inputs")',
  'length = input.int(14, "Length", minval=1, maxval=200, step=1, group="Calculation", tooltip="Moving average length")',
  'source = input.source(close, "Source")',
  'mode = input.string("fast", "Mode", options=["fast", "slow"])',
  'enabled = input.bool(true, "Enabled")',
  'plot(length)',
  'plot(source)',
  'plot(enabled ? 1 : 0)',
  'plot(mode == "fast" ? 1 : 0)',
].join('\n');
const inputParsed = frontend.parse(inputSource);
assert.ok(inputParsed.ast,inputParsed.diagnostics.map(item=>item.code+': '+item.message).join('\n'));
assert.equal(inputParsed.surfaceInputs?.length,4,
  'Pine input calls must be extracted into typed settings metadata before AST parsing');
const inputCompiled = new CoreSpiritCompiler().compileSource(
  inputSource,'pine-input-settings',{frontend:'pine-v6'}
);
assert.ok(inputCompiled.ir,inputCompiled.diagnostics.map(item=>item.code+': '+item.message).join('\n'));
const surfaceInputs = inputCompiled.ir!.surface?.inputs ?? [];
assert.deepEqual(surfaceInputs.map(item=>[item.key,item.type,item.defval]),[
  ['length','int',14],
  ['source','source','close'],
  ['mode','string','fast'],
  ['enabled','bool',true],
], 'compiled artifact must retain input key/type/default metadata');
assert.equal(surfaceInputs[0]?.min,1);
assert.equal(surfaceInputs[0]?.max,200);
assert.equal(surfaceInputs[0]?.step,1);
assert.equal(surfaceInputs[0]?.group,'Calculation');
assert.equal(surfaceInputs[0]?.tooltip,'Moving average length');
assert.deepEqual(surfaceInputs[2]?.options,['fast','slow']);
const inputCalls=inputCompiled.ir!.entry.instructions.filter(item=>item.op==='call'&&item.name==='__input');
assert.equal(inputCalls.length,4,'every Pine input declaration must lower through the existing native __input ABI');
assert.ok(inputCalls.every(item=>item.op==='call'&&item.args.length===3),'the native input ABI receives key, default and declared kind');
const inputRuntime=new CoreSpiritRuntime({
  sourceId:'pine-input-settings-runtime',
  executionTier:'reference',
  inputValues:{length:21,source:'open',mode:'slow',enabled:false},
});
inputRuntime.loadIr(inputCompiled.ir!);
const inputExecution=inputRuntime.executeIr(inputCompiled.ir!,[{
  timestamp:'2026-12-03T09:15:00.000Z',
  open:98,high:103,low:97,close:101,volume:1_000,
}]);
assert.deepEqual(inputExecution.diagnostics,[],
  'valid host input overrides must execute without runtime diagnostics');
const inputValues=inputExecution.outputs.filter(item=>item.kind==='series').map(item=>Number(item.value));
assert.deepEqual(inputValues,[21,98,0,0],
  'typed overrides must reach the VM, and input.source must resolve through the selected chart series');
const defaultInputRuntime=new CoreSpiritRuntime({sourceId:'pine-input-default-runtime',executionTier:'reference'});
defaultInputRuntime.loadIr(inputCompiled.ir!);
const defaultInputExecution=defaultInputRuntime.executeIr(inputCompiled.ir!,[{
  timestamp:'2026-12-03T09:15:00.000Z',
  open:98,high:103,low:97,close:101,volume:1_000,
}]);
assert.deepEqual(defaultInputExecution.diagnostics,[]);
assert.deepEqual(defaultInputExecution.outputs.filter(item=>item.kind==='series').map(item=>Number(item.value)),[14,101,1,1],
  'compiled defaults must remain executable when the host does not override input values');
const invalidRangeRuntime=new CoreSpiritRuntime({
  sourceId:'pine-input-invalid-range-runtime',
  inputValues:{length:201},
});
invalidRangeRuntime.loadIr(inputCompiled.ir!);
const invalidRangeExecution=invalidRangeRuntime.executeIr(inputCompiled.ir!,[{
  timestamp:'2026-12-03T09:15:00.000Z',
  open:98,high:103,low:97,close:101,volume:1_000,
}]);
assert.ok(invalidRangeExecution.diagnostics.some(message=>message.includes('above its maximum 200')),
  'host-provided numeric input overrides must be checked against the compiled schema');
assert.deepEqual(invalidRangeExecution.outputs,[],
  'invalid host input must not leak partial plotted output from a failed execution');
const invalidOptionRuntime=new CoreSpiritRuntime({
  sourceId:'pine-input-invalid-option-runtime',
  inputValues:{mode:'turbo'},
});
invalidOptionRuntime.loadIr(inputCompiled.ir!);
const invalidOptionExecution=invalidOptionRuntime.executeIr(inputCompiled.ir!,[{
  timestamp:'2026-12-03T09:15:00.000Z',
  open:98,high:103,low:97,close:101,volume:1_000,
}]);
assert.ok(invalidOptionExecution.diagnostics.some(message=>message.includes('must be one of: fast, slow')),
  'host-provided selector values must remain inside the compiled static option set');
const unsupportedDynamicInput=frontend.parse([
  '//@version=6',
  'indicator("Unsupported dynamic input")',
  'length = input.int(14, "Length", active=close > open)',
].join('\n'));
assert.equal(unsupportedDynamicInput.diagnostics[0]?.code,'PINE_INPUT_UNSUPPORTED',
  'dynamic active/confirm/display callbacks must fail explicitly instead of being silently dropped');

console.log('CORESPIRIT_PINE_V6_FRONTEND_OK');
