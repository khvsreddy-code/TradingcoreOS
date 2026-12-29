import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root=process.cwd();
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const editor=read('src/pages/CoreSpiritEditorPage.tsx');
const runtimePanels=read('src/components/corespirit/CoreSpiritRuntimePanels.tsx');
const authoringTemplates=read('src/services/coreSpirit/coreSpiritStarterTemplates.ts');
const worker=read('src/services/coreSpirit/coreSpiritCompiler.worker.ts');
const replayWorker=read('src/services/coreSpirit/coreSpiritReplay.worker.ts');
const client=read('src/services/coreSpirit/coreSpiritCompilerClient.ts');
const model=read('src/services/coreSpirit/editorModel.ts');
const monaco=read('src/services/coreSpirit/monacoAdapter.ts');
const bridge=read('src/services/coreSpirit/ideRuntimeBridge.ts');
const chartRunner=read('src/services/coreSpirit/chartRunner.ts');
const target=read('src/services/coreSpirit/chartRegistry.ts');
const controller=read('src/services/core/chart/controllers/ChartCoreSpiritController.ts');
const lifecycle=read('src/services/coreSpirit/coreSpiritExecutionLifecycle.ts');
const cache=read('src/services/coreSpirit/artifactCache.ts');
const pool=read('src/services/coreSpirit/coreSpiritWorkerPool.ts');

assert.match(worker,/sourceVersion/,'compiler response must be bound to submitted source revision');
assert.match(worker,/diagnostics/,'compiler worker must return diagnostics on invalid drafts too');
assert.match(worker,/symbols/,'compiler worker must return serializable symbols and types');
assert.match(worker,/artifactHash/,'compiler worker must return an artifact hash when valid');
assert.match(client,/compileCoreSpiritSourceOffThread/,'editor must have a diagnostic-first worker compile API');
assert.match(client,/compileCoreSpiritArtifactOffThread/,'Vela/cache must retain artifact-only compile compatibility');
assert.match(client,/if\(typeof Worker!=='undefined'\)throw new Error/,'a blocked module worker must fail closed instead of running a long compile on the UI thread');
assert.match(editor,/setTimeout\(\(\)=>\{/,'editor compiler requests must debounce typing');
assert.match(editor,/void compileSource\(source\)/,'debounced typing must submit an immutable source snapshot to the worker');
assert.match(editor,/compileRequestRef\.current/,'editor must reject stale worker generations');
assert.match(editor,/editorModel\.getVersion\(\)!==sourceVersion/,'editor must guard against stale source versions');
assert.match(editor,/monacoAdapterRef\.current\?\.setDiagnostics/,'compiler diagnostics must become Monaco markers');
assert.match(editor,/monacoAdapterRef\.current\?\.setSymbolInfo/,'compiler symbols must feed IDE intelligence');
assert.match(monaco,/setModelMarkers/,'Monaco must receive compiler red-squiggle markers');
assert.match(monaco,/registerDefinitionProvider/,'IDE must expose definition navigation');
assert.match(model,/compiledSymbols/,'classic editor fallback must consume worker symbols');
assert.match(model,/kind:symbol.kind==='type'\?'type':'property'/,'classic fallback completions must preserve type/variable categories');
assert.match(model,/deferSemanticAnalysis/,'typing preview must skip synchronous semantic/repaint work');
assert.match(model,/getCoreSpiritEditorPreviewSnapshot/,'typing preview must avoid full compiler diagnostics');
assert.match(editor,/createCoreSpiritSandbox/,'editor compilation must apply chart sandbox policy');
assert.match(editor,/validateCoreScriptCapabilitiesAgainstSandbox/,'editor must reject ungranted CoreScript capabilities');
assert.match(editor,/copilotValidationPassRef\.current!==true/,'Copilot Run must fail closed unless server compiler/security validation passed');
assert.match(editor,/copilotReplayPassRef\.current!==true/,'Copilot Run must also require successful replay of the exact artifact');
assert.match(editor,/targetIdentityAtStart=\{chartId:targetAtStart\.chartId,symbol:targetAtStart\.symbol,timeframe:targetAtStart\.timeframe\}/,'Run must snapshot chart identity before asynchronous compilation');
assert.match(editor,/replayGateMatches\(latestReplayGate,source,copilotServerArtifactHashRef\.current,activeImmediatelyBeforeRun\)/,'Copilot must revalidate the exact approved history after compilation and immediately before Run');
assert.match(chartRunner,/compileInWorker:/,'chart artifacts must compile off the UI thread on cache miss');
assert.match(chartRunner,/runCoreSpiritArtifactInWorker/,'Run must accept a previously compiled artifact');
assert.match(cache,/validateCoreSpiritExecutableArtifactOffThread/,'persistent artifacts must be integrity-checked off the UI thread');
assert.match(client,/previewCoreSpiritArtifactOffThread/,'historical preflight must be run off the UI thread');
assert.doesNotMatch(worker,/CoreSpiritRuntime|replayPreview/,'compiler worker must not execute expensive replay requests');
assert.match(client,/getReplayWorker\(\)/,'historical preflight must route to its own worker');
assert.match(replayWorker,/executeIrReadOnly/,'historical preflight must suppress runtime side effects');
assert.match(replayWorker,/message\.bars\.length>3000/,'historical preflight must bound the replay dataset');
assert.match(pool,/Avoid hashing\/serializing a potentially large IR on the UI thread/,'execution worker dispatch must not re-validate large artifacts synchronously');
assert.match(target,/updateCode\?/,'active chart target must expose transactional source replacement');
assert.match(controller,/updateCode:\(source,artifact/,'chart controller must route artifact replacement directly to the worker');
assert.match(controller,/const fatalDiagnostic=diagnosticDetails\.find\(diagnostic=>diagnostic\.severity==='error'\)/,
  'worker runtime failures must be classified from typed diagnostics, with unclassified messages failing closed');
assert.match(controller,/if\(fatalDiagnostic\)\{[\s\S]{0,1100}throw new Error\('CoreSpirit replacement rejected/,
  'fatal worker diagnostics must reject the replacement before any chart output commit');
const catchStart=controller.indexOf('}catch(error){');
const catchEnd=controller.indexOf('\n    }\n  };',catchStart);
const catchBlock=catchStart>=0&&catchEnd>catchStart?controller.slice(catchStart,catchEnd):'';
assert.match(catchBlock,/if\(runId===coreSpiritRunId\.current\)\{/,
  'chart failures must be scoped to the currently active run');
assert.match(catchBlock,/publishLifecycle\('error'\)/,
  'the active run must publish its error lifecycle state');
assert.match(catchBlock,/else publishCoreSpiritLifecycle\(\{stage:'stale'/,
  'superseded worker failures must be classified as stale rather than marking the latest run failed');
assert.ok(controller.indexOf('const fatalDiagnostic=diagnosticDetails.find(diagnostic=>diagnostic.severity===\'error\')')<controller.indexOf('output.scheduleObjects('),'fatal diagnostics must be checked before Vela receives the transactional replacement snapshot');
assert.match(controller,/validateCoreSpiritChartCapabilities\(compilerResult\.ir\)/,
  'chart compile/deploy must validate required capabilities against the chart sandbox');
assert.match(lifecycle,/createCoreSpiritSandbox\(\{ layer: 'script', target: 'chart' \}\)/,
  'chart capability validation must use the script-layer chart sandbox');
assert.match(lifecycle,/validateCoreScriptCapabilitiesAgainstSandbox\(sandbox, ir\.requiredCapabilities \?\? \[\]\)/,
  'the chart sandbox must reject capabilities that are not granted to the chart host');
assert.match(controller,/CHART_CAPABILITY_DENIED/,'chart editor must report capability-policy failures before Run');
const runStart=editor.indexOf('const runOnChart=async()=>{');
const copilotStart=editor.indexOf('const generateCopilotDraft=async()=>{');
assert.ok(runStart>=0&&copilotStart>runStart,'editor Run/Copilot handlers must exist');
assert.doesNotMatch(editor.slice(runStart,copilotStart),/editorModel\.compile\(\)/,'Run must not recompile on the UI thread');
assert.match(editor,/ideBridge\.runActiveChart\(source,'coreSpirit-editor',result\)/,'Run must use the prepared artifact');
assert.match(bridge,/target\.updateCode && compiled\.artifact/,'bridge must use transactional artifact update seam');
assert.match(bridge,/source !== this\.editor\.getSource\(\)/,'Run must reject source that is not the current editor revision');
assert.match(bridge,/compiled\.artifact\.abi\.sourceHash !== expectedSourceHash/,'Run must reject a prepared artifact compiled from another source revision');
assert.match(bridge,/sourceVersion !== this\.editor\.getVersion\(\)/,'outputs must be discarded if the source changes during asynchronous execution');
assert.match(bridge,/artifactHash: compiled\.artifact\?\.abi\.artifactHash/,'runtime output must expose the exact artifact identity that produced it');
assert.match(runtimePanels,/Executed artifact/,'runtime inspector must surface the exact executed source and artifact revision');
assert.match(runtimePanels,/snapshot\.run\.sourceHash/,'runtime inspector must show the source hash associated with chart outputs');
assert.match(editor,/artifactHash/,'editor must retain/expose verified artifact identity');
console.log('CORESPIRIT_EDITOR_OFF_THREAD_PIPELINE_OK');

assert.match(editor,/FOUR LEVELS · ONE CORE SCRIPT/,
  'the editor must present four guided views over one CoreScript language');
assert.match(editor,/UI lens only/,
  'selected authoring view must be separate from required program level');
assert.match(editor,/compiledRequiredLevel/,
  'the required level must come from compiler output rather than the selected view');
assert.match(editor,/LEVEL_STARTERS/,
  'each view must offer a visible editable CoreScript starter');
assert.match(editor,/validateCoreScriptCapabilitiesAgainstSandbox/,
  'the selected authoring view must not replace host capability enforcement');
console.log('CORESPIRIT_FOUR_LEVEL_EDITOR_GUIDANCE_OK');

assert.match(authoringTemplates,/initialCapital = 100000/,
  'shared Trader starter must set explicit initial capital for backtest assumptions');
assert.match(authoringTemplates,/commission = 0\.05/,
  'shared Trader starter must include transaction commission');
assert.match(authoringTemplates,/slippage = 2/,
  'shared Trader starter must include an explicit slippage assumption');
assert.match(authoringTemplates,/processOrdersOnClose = true/,
  'shared Trader starter must make order-processing timing explicit');
console.log('CORESPIRIT_TRADER_STARTER_EXECUTION_ASSUMPTIONS_OK');
