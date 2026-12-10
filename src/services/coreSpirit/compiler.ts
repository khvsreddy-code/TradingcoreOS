import { CoreSpiritAstNode, CoreSpiritAst, annotateCoreSpiritAst, type CoreSpiritFrontendId } from './ast';
import { CoreSpiritParser } from './parser';
import { normalizeCoreSpiritSource } from './syntax';
import { CoreSpiritIrInstruction, CoreSpiritIrProgram, coreSpiritSourceMapFromInstructions } from './ir';
import { analyzeCoreSpirit, CoreSpiritDiagnostic } from './semanticAnalyzer';
import { CoreSpiritExecutableArtifact, makeExecutableArtifact } from './artifact';
import { resolveCoreSpiritNames } from './nameResolver';
import { optimizeCoreSpiritIr } from './optimizer';
import { validateCoreSpiritIr } from './irContract';
import type { CoreSpiritProgramLayer } from './layeredPlatformContract';
import { buildCoreSpiritGraphBundle } from './semanticGraph';
import { getCoreSpiritBuiltin } from './standardLibrary';
import { getCoreSpiritMemberContract, CORE_SPIRIT_ROOT_NAMESPACES } from './memberRegistry';
import { getPineV6BuiltinDefinition } from './pineBuiltinRegistry';
import { makeCoreSpiritSurfaceMetadata, extractCoreSpiritSurfaceMetadata } from './languageConcepts';
import type { CoreSpiritSurfaceMetadata } from './languageConcepts';
import { coreSpiritComponentRegistry, resolveCoreSpiritComponent } from './coreSpiritComponents';
import type { CoreSpiritComponentRegistryLike } from './coreSpiritComponents';
import { isCoreSpiritLibraryNamespace, resolveCoreSpiritLibraryCall } from './standardLibraryNamespaces';
import { makeCoreSpiritCompilerPipelineTrace } from './compilerPipeline';
import { buildCoreSpiritSemanticDependencyGraph } from './semanticDependencyGraph';
import { planCoreSpiritExecution } from './executionPlanner';
import { buildCoreSpiritSpecializedPlan } from './specializedPlan';
import { buildCoreSpiritTradingNativePlan } from './tradingNativePlan';
import { isPersistentStateType, isIntrabarStateType } from './typeSystem';
import { analyzeCoreSpiritRepaintSafety } from './repaintSafety';
import { analyzeCoreSpiritCausality } from './causalityAnalysis';
import { buildCoreSpiritExecutionPlanVisualization } from './executionPlanVisualizer';
import { buildCoreSpiritResearchPlan } from './researchSurface';
import { inferCoreSpiritRequiredLevel } from './coreSpiritExecutionModel';
import { validateCoreScriptCapabilityRequirementsFromAst, buildCoreScriptLanguagePolicy, type CoreScriptLanguageFeature } from './coreScriptLanguagePolicy';
import { buildCoreSpiritArtifactSemanticFingerprint } from './artifactLookupIdentity';
import { readCoreScriptEdition, type CoreScriptEdition } from './languageEdition.js';
import { parseWithCoreSpiritFrontend } from './frontends';
import { desugarCoreSpiritFunctions } from './functionDesugar';
import { CORE_SPIRIT_PROGRAM_EXECUTION_LAYERS } from './coreSpiritProgramPolicy';
export { buildCoreSpiritSemanticFingerprint } from './artifactLookupIdentity';

export type CoreSpiritCompileDiagnostic = CoreSpiritDiagnostic;
export type CoreSpiritCompileSymbol = Readonly<{name:string;type:string;kind:'variable'|'type'}>;
export type CoreSpiritCompileResult = {
  ir?: CoreSpiritIrProgram;
  diagnostics: CoreSpiritDiagnostic[];
  artifact?: CoreSpiritExecutableArtifact;
  /** Serializable semantic names for IDE completion/hover, never runtime authority. */
  symbols?: readonly CoreSpiritCompileSymbol[];
};

function symbolsFromSemantic(semantic: { symbols: ReadonlyMap<string, unknown>; udts: ReadonlyMap<string, unknown> }): CoreSpiritCompileSymbol[] {
  return [
    ...[...semantic.symbols.entries()].map(([name, type]) => ({ name, type: String(type), kind: 'variable' as const })),
    ...[...semantic.udts.keys()].map(name => ({ name, type: `type ${name}`, kind: 'type' as const })),
  ];
}
export type CoreSpiritCompilerOptions = {
  layer?: CoreSpiritProgramLayer;
  surface?: CoreSpiritSurfaceMetadata;
  components?: CoreSpiritComponentRegistryLike;
  artifactContext?: { source:string; normalizedSource:string; semanticFingerprint?:string };
  /** Original authoring source used for declarative research/model metadata. */
  researchSource?: string;
  languageEdition?: CoreScriptEdition;
  frontend?: CoreSpiritFrontendId;
};

export function parseModelFeatureExpression(source: string, languageEdition:CoreScriptEdition='1.0'): CoreSpiritAstNode {
  const wrapper = 'let __model_feature = ' + source;
  const parsed = new CoreSpiritParser(normalizeCoreSpiritSource(wrapper),{edition:languageEdition}).parse();
  const declaration = parsed.body[0];
  if (!declaration || declaration.type !== 'let') throw new Error(`Invalid model feature expression: ${source}`);
  return declaration.expression;
}

/**
 * A normal emitted trading signal is not a privileged system-event subscription.
 * Only non-signal event handlers raise the source authoring level; a signal handler
 * with automation is elevated independently by its automation semantic nodes.
 */
function containsCoreSpiritSystemEventHandler(nodes: readonly CoreSpiritAstNode[]): boolean {
  return nodes.some(node => {
    switch (node.type) {
      case 'onEvent':
        return !/^signal\s*\(/i.test(node.eventName.trim()) ||
          containsCoreSpiritSystemEventHandler(node.body);
      case 'program':
        return containsCoreSpiritSystemEventHandler(node.body);
      case 'if':
        return containsCoreSpiritSystemEventHandler(node.thenBranch) ||
          containsCoreSpiritSystemEventHandler(node.elseBranch ?? []);
      default:
        return false;
    }
  });
}

function traceSmcCompilerStage(sourceId: string, stage: string): void {
  if (sourceId === 'luxalgo-smc-port-contract') console.log('SMC_COMPILER_TRACE', stage);
}

export class CoreSpiritCompiler {
  compileSource(
    source: string,
    sourceId = 'coreSpirit',
    options: CoreSpiritCompilerOptions = {},
  ): CoreSpiritCompileResult {
    const original = String(source ?? '');
    traceSmcCompilerStage(sourceId, 'compileSource:start');
    const frontendId=options.frontend ?? 'corescript';
    const frontendResult=parseWithCoreSpiritFrontend(frontendId,original);
    if(!frontendResult.ast) return {diagnostics:frontendResult.diagnostics.map(d=>({
      severity:'error' as const,code:d.code,message:d.message,line:d.line,column:d.column,start:d.start,end:d.end,
    })),symbols:[]};
    const edition=readCoreScriptEdition(original);
    if(edition.diagnostics.length) return {diagnostics:edition.diagnostics.map(item=>({
      severity:'error' as const,code:item.code,message:item.message,line:item.line,column:item.column,start:item.start,end:item.end,
    })),symbols:[]};
    const normalizedSource=frontendResult.normalizedSource;
    const parsed={ast:frontendResult.ast,diagnostics:[] as Array<{message:string;line:number;column:number;start:number;end:number}>};
    traceSmcCompilerStage(sourceId,'compileSource:frontend:done');
    traceSmcCompilerStage(sourceId,'compileSource:parsed');
    traceSmcCompilerStage(sourceId, 'compileSource:surface:start');
    const extractedSurface = options.surface ?? extractCoreSpiritSurfaceMetadata(original);
    const frontendInputs = frontendResult.surfaceInputs ?? [];
    const surface = frontendInputs.length
      ? { ...extractedSurface, inputs:[...(extractedSurface.inputs ?? []), ...frontendInputs] }
      : extractedSurface;
    traceSmcCompilerStage(sourceId, 'compileSource:surface:done');
    traceSmcCompilerStage(sourceId, 'compileSource:compile:start');
    const result = this.compile(parsed.ast, sourceId, {
      ...options,
      surface,
      languageEdition: edition.edition,
      frontend: frontendId,
      researchSource: original,
      artifactContext: { source: original, normalizedSource, semanticFingerprint: this.semanticFingerprint(options, original) },
    });
    traceSmcCompilerStage(sourceId, 'compileSource:compile:done');
    return result;
  }

  compile(ast: CoreSpiritAst, sourceId = 'coreSpirit', options: CoreSpiritCompilerOptions = {}): CoreSpiritCompileResult {
    traceSmcCompilerStage(sourceId, 'compile:start');
    // The declaration selects the default execution policy. Callers may still
    // explicitly choose a stricter host layer, but omission must not downgrade
    // strategy/automation/prediction declarations into ordinary indicator scripts.
    const inferredLayer: CoreSpiritProgramLayer = CORE_SPIRIT_PROGRAM_EXECUTION_LAYERS[ast.programKind ?? 'script'];
    // Legacy/unwrapped source may carry an inferred programKind for
    // authoring metadata. Only an explicit titled declaration owns a fixed
    // execution lane; compatibility source keeps its host-selected lane.
    if(ast.programTitle && ast.programKind && options.layer && options.layer !== inferredLayer){
      return {
        diagnostics:[{
          severity:'error' as const,
          code:'PROGRAM_LAYER_MISMATCH',
          message:`Program '${ast.programTitle ?? ast.programKind}' is declared as ${ast.programKind} and must compile for the ${inferredLayer} execution layer (received ${options.layer}).`,
        }],
        symbols:[],
      };
    }
    const layer: CoreSpiritProgramLayer = ast.programTitle && ast.programKind ? inferredLayer : options.layer || inferredLayer;
    const componentSource = options.components ?? coreSpiritComponentRegistry;
    const frontendId=options.frontend ?? 'corescript';
    const lowered=desugarCoreSpiritFunctions(ast);
    if(lowered.diagnostics.length)return {diagnostics:lowered.diagnostics.map(d=>({severity:'error' as const,code:d.code,message:d.message,start:d.start,end:d.end,line:d.line,column:d.column})),symbols:[]};
    ast=lowered.ast;
    annotateCoreSpiritAst(ast,{sourceId,frontend:frontendId});
    traceSmcCompilerStage(sourceId, 'names:start');
    const names = resolveCoreSpiritNames(ast, { components: componentSource, frontend:frontendId });
    traceSmcCompilerStage(sourceId, 'names:done');
    traceSmcCompilerStage(sourceId, 'semantic:start');
    const semantic = analyzeCoreSpirit(ast, { layer, surface: options.surface, components: componentSource, sourceId, frontend: frontendId });
    traceSmcCompilerStage(sourceId, 'semantic:done');
    const symbols = symbolsFromSemantic(semantic);
    const stageDiagnostics = Array.from(new Map([...names.diagnostics.map(d => ({ ...d })), ...semantic.diagnostics].map(d => [`${d.code ?? ''}|${d.message}|${d.start ?? ''}`, d])).values());
    if (stageDiagnostics.some(d => d.severity === 'error')) return { diagnostics: stageDiagnostics, symbols };
    const surface = options.surface ?? makeCoreSpiritSurfaceMetadata([]);
    traceSmcCompilerStage(sourceId, 'semantic-graph:start');
    const semanticDependencyGraph = buildCoreSpiritSemanticDependencyGraph(ast, semantic, surface);
    traceSmcCompilerStage(sourceId, 'semantic-graph:done');
    const instructions: CoreSpiritIrInstruction[] = [];
    const locals: string[] = [];
    const callSiteKeyFor = (node:CoreSpiritAstNode,fallback:number):string =>
      node.metadata?.callSiteIdentity ?? String(node.span?.start ?? fallback);
    const originFor = (node: CoreSpiritAstNode) => node.span ? {
      sourceNodeId: node.metadata?.nodeId ?? node.type + ':' + node.span.start + ':' + node.span.end,
      start: node.span.start,
      end: node.span.end,
      line: node.span.line,
      column: node.span.column,
    } : undefined;
    const emitInstruction = (node: CoreSpiritAstNode, instruction: CoreSpiritIrInstruction): void => {
      const origin = originFor(node);
      instructions.push(origin ? ({ ...instruction, origin } as CoreSpiritIrInstruction) : instruction);
    };
    const dataRefRegisters = new Map<string, string>();
    const modelRefRegisters = new Map<string, string>();
    const componentRefRegisters = new Map<string, string>();
    const dataMemberSources = new Map<CoreSpiritAstNode, { ref: string; field: 'open'|'high'|'low'|'close'|'volume'|'time' }>();
    const isDataRefExpression = (node: CoreSpiritAstNode): boolean =>
      (node.type === 'call' && ['market','timeframe','series'].includes(node.name)) ||
      (node.type === 'memberCall' &&
        ['timeframe','tf','confirmed','developing','historical','realtime'].includes(node.member) &&
        ((node.target.type === 'call' && ['market','timeframe','series'].includes(node.target.name)) ||
         (node.target.type === 'identifier' && dataRefRegisters.has(node.target.name)) ||
         (node.target.type === 'memberCall' && ['timeframe','tf','confirmed','developing','historical','realtime'].includes(node.target.member))));
    let temp = 0;
    type LoopContext = { breakJumps:number[]; continueJumps:number[]; continueTarget:number };
    const loopStack:LoopContext[]=[];

    const expr = (n: CoreSpiritAstNode): string => {
      switch (n.type) {
        case 'number': case 'string': case 'boolean': case 'null': {
          const dest = `t${temp++}`;
          emitInstruction(n, { op: 'const', dest, value: n.value as number | string | boolean | null }); return dest;
        }
        case 'arrayLiteral': {
          const args=n.elements.map(expr); const dest=`t${temp++}`;
          emitInstruction(n,{op:'call',dest,name:'__array',args,callId:`array.literal:${callSiteKeyFor(n,temp)}`});
          return dest;
        }
        case 'mapLiteral': {
          const args:string[]=[];
          for(const entry of n.entries){const key=`t${temp++}`;emitInstruction(n,{op:'const',dest:key,value:entry.key});args.push(key,expr(entry.value));}
          const dest=`t${temp++}`;
          emitInstruction(n,{op:'call',dest,name:'__map',args,callId:`map.literal:${callSiteKeyFor(n,temp)}`});
          return dest;
        }
        case 'identifier': {
          const dest = `t${temp++}`;
          const semanticType=semantic.symbols.get(n.name);
          if (semanticType && (semanticType.startsWith('model<') || semanticType === 'model:ref')) {
            const modelName = semanticType.startsWith('model<') ? semanticType.slice(6,-1) : n.name;
            const modelNameDest = `t${temp++}`;
            emitInstruction(n, { op:'const', dest:modelNameDest, value:modelName });
            emitInstruction(n, { op:'call', dest, name:'model', args:[modelNameDest], callId:`model:${n.name}:${callSiteKeyFor(n,temp)}` });
          } else if (semanticType && isPersistentStateType(semanticType as any)) emitInstruction(n, { op:'loadState', dest, name:n.name, storage:isIntrabarStateType(semanticType as any) ? 'intrabar' : 'persistent' });
          else if (['open','high','low','close','volume','time'].includes(n.name)) emitInstruction(n, { op:'loadSeries', dest, name:n.name, offset:0 });
          else if (n.name === 'bar_index') emitInstruction(n, { op:'call', dest, name:'bar_index', args:[], callId:`bar_index:${callSiteKeyFor(n,temp)}` });
          else if (n.name === 'na') emitInstruction(n, { op:'const', dest, value:null });
          else emitInstruction(n, { op:'move', dest, source:n.name, sourceKind:'local' });
          return dest;
        }
        case 'switch': {
          const subject=n.subject ? expr(n.subject) : undefined;
          const dest=`t${temp++}`;
          const endJumps:number[]=[];
          for(const arm of n.arms){
            const falseJumps:number[]=[];
            const trueJumps:number[]=[];
            const nextPatternTargets:number[]=[];
            for(const match of arm.matches){
              nextPatternTargets.push(instructions.length);
              const matchRegister=expr(match);
              let condition=matchRegister;
              if(subject){
                condition=`t${temp++}`;
                emitInstruction(n,{op:'binary',dest:condition,operator:'==',left:subject,right:matchRegister});
              }
              falseJumps.push(instructions.length);
              emitInstruction(n,{op:'jumpIfFalse',condition,target:-1});
              trueJumps.push(instructions.length);
              emitInstruction(n,{op:'jump',target:-1});
            }
            const skipArmJump=instructions.length;
            emitInstruction(n,{op:'jump',target:-1});
            const caseBody=instructions.length;
            for(const jump of trueJumps) (instructions[jump] as Extract<CoreSpiritIrInstruction,{op:'jump'}>).target=caseBody;
            const branchValue=expr(arm.value);
            emitInstruction(n,{op:'move',dest,source:branchValue,sourceKind:'register'});
            endJumps.push(instructions.length);
            emitInstruction(n,{op:'jump',target:-1});
            const nextArm=instructions.length;
            for(let index=0;index<falseJumps.length;index++)
              (instructions[falseJumps[index]!] as Extract<CoreSpiritIrInstruction,{op:'jumpIfFalse'}>).target=nextPatternTargets[index+1] ?? nextArm;
            (instructions[skipArmJump] as Extract<CoreSpiritIrInstruction,{op:'jump'}>).target=nextArm;
          }
          if(n.defaultValue){
            const fallback=expr(n.defaultValue);
            emitInstruction(n,{op:'move',dest,source:fallback,sourceKind:'register'});
          } else emitInstruction(n,{op:'const',dest,value:null});
          const end=instructions.length;
          for(const jump of endJumps) (instructions[jump] as Extract<CoreSpiritIrInstruction,{op:'jump'}>).target=end;
          return dest;
        }
        case 'conditional': {
          const condition=expr(n.condition);
          const dest=`t${temp++}`;
          const falseJump=instructions.length;
          emitInstruction(n,{op:'jumpIfFalse',condition,target:-1});
          const whenTrue=expr(n.whenTrue);
          emitInstruction(n,{op:'move',dest,source:whenTrue,sourceKind:'register'});
          const endJump=instructions.length;
          emitInstruction(n,{op:'jump',target:-1});
          (instructions[falseJump] as Extract<CoreSpiritIrInstruction,{op:'jumpIfFalse'}>).target=instructions.length;
          const whenFalse=expr(n.whenFalse);
          emitInstruction(n,{op:'move',dest,source:whenFalse,sourceKind:'register'});
          (instructions[endJump] as Extract<CoreSpiritIrInstruction,{op:'jump'}>).target=instructions.length;
          return dest;
        }
        case 'unary': { const operand=expr(n.operand), dest=`t${temp++}`; emitInstruction(n, {op:'unary',dest,operator:n.operator,operand}); return dest; }
        case 'binary': { const left=expr(n.left),right=expr(n.right),dest=`t${temp++}`;emitInstruction(n, {op:'binary',dest,operator:n.operator,left,right});return dest; }
        case 'call': {
          const args=n.args.map(expr),dest=`t${temp++}`;
          const seriesArgs=n.args.filter(a=>a.type==='identifier'&&['open','high','low','close','volume','time'].includes(a.name)).map(a=>(a as any).name);
          const seriesSources = n.args.flatMap(arg => { const source = dataMemberSources.get(arg); return source ? [source] : []; });
          const component = resolveCoreSpiritComponent(componentSource,n.name);
          emitInstruction(n, {
            op:'call',
            dest,
            name:n.name,
            args,
            seriesArgs,
            seriesSources:seriesSources.length ? seriesSources : undefined,
            ...(component ? { componentId:component.id, componentPure:component.deterministic && !component.stateful, componentStateful:component.stateful, componentDeterministic:component.deterministic } : {}),
            callId:`${n.name}:${callSiteKeyFor(n,temp)}`,
          });
          if (component && component.outputs.length > 1) componentRefRegisters.set(dest,component.id);
          const builtin = getCoreSpiritBuiltin(n.name);
          if (builtin?.emitKind) {
            emitInstruction(n, {op:'emit',kind:builtin.emitKind,args:[dest,...args],outputId:`${builtin.emitKind}:${callSiteKeyFor(n,temp)}`});
          }
          if (n.name === 'market' || n.name === 'timeframe' || n.name === 'series') dataRefRegisters.set(n.span ? `${n.span.start}:${n.span.end}` : `temp:${dest}`, dest);
          return dest;
        }
        case 'memberCall': {
          if (frontendId === 'pine-v6' && n.target.type === 'identifier' && isCoreSpiritLibraryNamespace(n.target.name)) {
            const resolved = resolveCoreSpiritLibraryCall(n.target.name,n.member,componentSource);
            if (!resolved || resolved.entry.status !== 'builtin' || !resolved.builtin) {
              throw new Error("Pine v6 namespace call '" + n.target.name + "." + n.member + "' was not resolved to an executable builtin.");
            }
            const args = n.args.map(expr);
            const dest = 't' + temp++;
            emitInstruction(n,{
              op:'call',
              dest,
              name:resolved.builtin.name,
              args,
              callId:'pine-v6:' + n.target.name + '.' + n.member + ':' + (callSiteKeyFor(n,temp)),
            });
            const builtin=getCoreSpiritBuiltin(resolved.builtin.name);
            if(builtin?.emitKind){
              emitInstruction(n,{
                op:'emit',
                kind:builtin.emitKind,
                args:[dest,...args],
                outputId:`${builtin.emitKind}:${callSiteKeyFor(n,temp)}`,
              });
            }
            return dest;
          }
          const isTemporalDataReference =
            (n.target.type === 'call' && ['market','timeframe','series'].includes(n.target.name)) ||
            (n.target.type === 'identifier' && dataRefRegisters.has(n.target.name)) ||
            (n.target.type === 'memberCall' && ['timeframe','tf','confirmed','developing','historical','realtime'].includes(n.target.member));
          if (['confirmed','developing','historical','realtime'].includes(n.member) && isTemporalDataReference) {
            if (n.args.length !== 0) throw new Error(`market-data temporal selector .${n.member}() does not accept arguments.`);
            const target=expr(n.target);
            const phase=`t${temp++}`;
            emitInstruction(n,{op:'const',dest:phase,value:n.member});
            const dest=`t${temp++}`;
            emitInstruction(n,{op:'call',dest,name:'__market_alignment',args:[target,phase],callId:`market.alignment:${n.member}:${callSiteKeyFor(n,temp)}`});
            return dest;
          }
          const targetSemanticType = n.target.type === 'identifier' ? semantic.symbols.get(n.target.name) : undefined;
          if(targetSemanticType && /^(array|map|matrix|vector)</.test(String(targetSemanticType))){
            const target=expr(n.target); const method=`t${temp++}`;
            emitInstruction(n,{op:'const',dest:method,value:n.member});
            const args=[target,method,...n.args.map(expr)]; const dest=`t${temp++}`;
            emitInstruction(n,{op:'call',dest,name:'__collection_method',args,callId:`collection.method:${n.member}:${callSiteKeyFor(n,temp)}`});
            return dest;
          }
          const isModelTarget = targetSemanticType === 'model:ref' || targetSemanticType?.startsWith('model<') || (n.target.type === 'call' && n.target.name === 'model');
          if (isModelTarget && ['predict','prediction','probability','confidence'].includes(n.member)) {
            const target = expr(n.target);
            const directModelName = n.target.type === 'call' && n.target.name === 'model' && n.target.args[0]?.type === 'string'
              ? String(n.target.args[0].value)
              : undefined;
            const modelName = targetSemanticType?.startsWith('model<')
              ? targetSemanticType.slice(6,-1)
              : n.target.type === 'identifier'
                ? n.target.name
                : directModelName;
            const declaration = modelName ? options.surface?.declarations.find(item => item.kind === 'model' && item.name === modelName) : undefined;
            const featureArgs = n.args.length ? n.args.map(expr) : (declaration?.kind === 'model' ? declaration.inputs.flatMap(name => {
              const nameDest=`t${temp++}`;
              emitInstruction(n,{op:'const',dest:nameDest,value:name});
              const normalizedName=name.trim();
              const featureExpression=/^[A-Za-z_][A-Za-z0-9_]*$/.test(normalizedName)
                ? ({type:'identifier',name:normalizedName} as CoreSpiritAstNode)
                : parseModelFeatureExpression(normalizedName,options.languageEdition ?? '1.0');
              return [nameDest,expr(featureExpression)];
            }) : []);
            const dest=`t${temp++}`;
            emitInstruction(n,{op:'call',dest,name:n.member === 'probability' || n.member === 'confidence' ? '__model_probability' : '__model_predict',args:[target,...featureArgs],callId:`model.${n.member}:${callSiteKeyFor(n,temp)}`});
            return dest;
          }
          if (n.member === 'tf' && n.target.type === 'call' && n.target.name === 'market') {
            const target=expr(n.target); const timeframe=expr(n.args[0]!); const dest=`t${temp++}`;
            emitInstruction(n,{op:'call',dest,name:'__market_timeframe',args:[target,timeframe],callId:`market.tf:${callSiteKeyFor(n,temp)}`});
            return dest;
          }
          if (n.member === 'timeframe' && (
            (n.target.type === 'call' && n.target.name === 'market') ||
            (n.target.type === 'identifier' && dataRefRegisters.has(n.target.name))
          )) {
            if (n.args.length !== 1) throw new Error('market(...).timeframe(...) expects exactly one timeframe argument.');
            const target = expr(n.target);
            const timeframe = expr(n.args[0]!);
            const dest = `t${temp++}`;
            emitInstruction(n, {
              op:'call',
              dest,
              name:'__market_timeframe',
              args:[target,timeframe],
              callId:`market.timeframe:${callSiteKeyFor(n,temp)}`,
            });
            return dest;
          }
          if (n.target.type === 'identifier' && CORE_SPIRIT_ROOT_NAMESPACES.includes(n.target.name as typeof CORE_SPIRIT_ROOT_NAMESPACES[number])) {
            const contract = getCoreSpiritMemberContract(n.target.name, n.member);
            if (contract) {
              const actionPositions = new Set(contract.actionArgIndices || []);
              const args = n.args.map((arg, index) => {
                if (actionPositions.has(index) && arg.type === 'identifier' && !locals.includes(arg.name)) {
                  const actionDest = `t${temp++}`;
                  emitInstruction(n, { op:'const', dest:actionDest, value:arg.name });
                  return actionDest;
                }
                return expr(arg);
              });
              const dest=`t${temp++}`;
              emitInstruction(n, {op:'call', dest, name:contract.callName, args, callId:`${contract.callName}:${callSiteKeyFor(n,temp)}`});
              if (contract.emitKind) emitInstruction(n, {op:'emit',kind:contract.emitKind,args:[dest,...args],outputId:`${contract.emitKind}:${callSiteKeyFor(n,temp)}`});
              return dest;
            }
          }
          if (n.target.type === 'identifier' && isCoreSpiritLibraryNamespace(n.target.name)) {
            const resolved = resolveCoreSpiritLibraryCall(n.target.name, n.member, componentSource);
            if (!resolved) throw new Error(`Unknown standard-library member '${n.target.name}.${n.member}'.`);
            if (resolved.entry.status === 'catalog') throw new Error(`Standard-library member '${n.target.name}.${n.member}' is cataloged but not registered for execution.`);
            const args = n.args.map(expr);
            const dest = `t${temp++}`;
            if (resolved.component) {
              emitInstruction(n, {
                op:'call',
                dest,
                name:resolved.component.name,
                args,
                componentId:resolved.component.id,
                componentPure:resolved.component.deterministic && !resolved.component.stateful,
                componentStateful:resolved.component.stateful,
                componentDeterministic:resolved.component.deterministic,
                callId:`${resolved.entry.qualifiedName}:${callSiteKeyFor(n,temp)}`,
              });
              if (resolved.component.outputs.length > 1) componentRefRegisters.set(dest, resolved.component.id);
              return dest;
            }
            const builtinName = resolved.builtin?.name;
            if (!builtinName) throw new Error(`Standard-library member '${n.target.name}.${n.member}' has no executable lowering.`);
            const seriesArgs = n.args.filter(a => a.type === 'identifier' && ['open','high','low','close','volume','time','hl2','hlc3','hlcc4','ohlc4'].includes(a.name)).map(a => (a as any).name);
            emitInstruction(n, { op:'call', dest, name:builtinName, args, seriesArgs, callId:`${n.target.name}.${n.member}:${callSiteKeyFor(n,temp)}` });
            if (resolved.builtin?.emitKind) emitInstruction(n, { op:'emit', kind:resolved.builtin.emitKind, args:[dest,...args], outputId:`${resolved.builtin.emitKind}:${callSiteKeyFor(n,temp)}` });
            return dest;
          }
          const rootNamespace = n.target.type === 'identifier' && CORE_SPIRIT_ROOT_NAMESPACES.includes(n.target.name as any) ? n.target.name : undefined;
          const namespace = rootNamespace || 'panel';
          const contract = getCoreSpiritMemberContract(namespace, n.member);
          if (!contract) throw new Error(`Unknown member '${namespace}.${n.member}'.`);
          const target = rootNamespace ? undefined : expr(n.target);
          const actionPositions = new Set(contract.actionArgIndices || []);
          const args = n.args.map((arg, index) => {
            if (actionPositions.has(index) && arg.type === 'identifier' && !locals.includes(arg.name)) {
              const actionDest = `t${temp++}`;
              emitInstruction(n, { op:'const', dest:actionDest, value:arg.name });
              return actionDest;
            }
            return expr(arg);
          });
          const dest=`t${temp++}`;
          emitInstruction(n, {op:'call', dest, name:contract.callName, args:target ? [target,...args] : args, callId:`${contract.callName}:${callSiteKeyFor(n,temp)}`});
          if (contract.emitKind) {
            emitInstruction(n, {op:'emit',kind:contract.emitKind,args:[dest,...args],outputId:`${contract.emitKind}:${callSiteKeyFor(n,temp)}`});
          }
          return dest;
        }
        case 'member': {
          if(frontendId==='pine-v6'&&
            ((n.target.type==='identifier'&&['alert','strategy','order'].includes(n.target.name))||
             (n.target.type==='member'&&n.target.target.type==='identifier'&&n.target.target.name==='strategy'&&n.target.member==='oca'))){
            const enumValues:Readonly<Record<string,Readonly<Record<string,string>>>>={
              alert:{
                freq_all:'all',
                freq_once_per_bar:'once-per-bar',
                freq_once_per_bar_close:'once-per-bar-close',
              },
              strategy:{
                long:'long',short:'short',fixed:'fixed',cash:'cash',percent_of_equity:'percent_of_equity',
              },
              strategy_oca:{cancel:'cancel',reduce:'reduce',none:'none'},
              order:{ascending:'ascending',descending:'descending'},
            };
            const enumNamespace=n.target.type==='identifier'?n.target.name:'strategy_oca';
            const value=enumValues[enumNamespace]?.[n.member];
            if(value!==undefined){
              const dest='t'+temp++;
              emitInstruction(n,{op:'const',dest,value});
              return dest;
            }
          }
          if(n.target.type==='identifier'&&n.target.name==='timeframe'&&['period','multiplier','isseconds','isminutes','isintraday','isdaily','isweekly','ismonthly','isdwm'].includes(n.member)){
            const member=`t${temp++}`;emitInstruction(n,{op:'const',dest:member,value:n.member});
            const dest=`t${temp++}`;emitInstruction(n,{op:'call',dest,name:'__timeframe_value',args:[member],callId:`timeframe.value:${n.member}:${n.span?.start??temp}`});
            return dest;
          }
          if(frontendId==='pine-v6'&&n.target.type==='identifier'&&n.target.name==='barstate'){
            const definition=getPineV6BuiltinDefinition(n.target.name,n.member);
            if(definition?.executionBuiltin==='__pine_barstate_value'&&definition.status==='implemented'){ 
              const member=`t${temp++}`;emitInstruction(n,{op:'const',dest:member,value:n.member});
              const dest=`t${temp++}`;emitInstruction(n,{op:'call',dest,name:definition.executionBuiltin,args:[member],callId:`pine.${n.target.name}:${n.member}:${n.span?.start??temp}`});
              return dest;
            }
          }
          const memberTargetType=n.target.type==='identifier'?semantic.symbols.get(n.target.name):undefined;
          if(memberTargetType && /^(array|map|matrix|vector)</.test(String(memberTargetType))){
            const target=expr(n.target); const member=`t${temp++}`;
            emitInstruction(n,{op:'const',dest:member,value:n.member}); const dest=`t${temp++}`;
            emitInstruction(n,{op:'call',dest,name:'__collection_member',args:[target,member],callId:`collection.member:${n.member}:${callSiteKeyFor(n,temp)}`});
            return dest;
          }
          if (n.target.type === 'identifier' && n.target.name === 'bar' && ['confirmed','developing','realtime','historical','forecast'].includes(n.member)) {
            const phaseDest=`t${temp++}`;
            emitInstruction(n,{op:'const',dest:phaseDest,value:n.member});
            const memberDest=`t${temp++}`;
            emitInstruction(n,{op:'call',dest:memberDest,name:'__bar_phase',args:[phaseDest],callId:`bar.phase:${n.member}:${callSiteKeyFor(n,temp)}`});
            return memberDest;
          }
          if (n.target.type === 'identifier' && n.target.name === 'chart' && ['price','volume','indicator','custom'].includes(n.member)) {
            const memberDest=`t${temp++}`; const areaDest=`t${temp++}`;
            emitInstruction(n, { op:'const', dest:areaDest, value:n.member });
            emitInstruction(n, { op:'call', dest:memberDest, name:'visual.area', args:[areaDest], callId:`chart.area:${n.member}:${callSiteKeyFor(n,temp)}` });
            return memberDest;
          }
          const directComponent = n.target.type === 'call' ? resolveCoreSpiritComponent(componentSource,n.target.name) : undefined;
          const isComponentRef = directComponent && directComponent.outputs.length > 1 ||
            (n.target.type === 'identifier' && componentRefRegisters.has(n.target.name));
          if (isComponentRef) {
            const target = expr(n.target);
            const memberDest=`t${temp++}`; const memberName=`t${temp++}`;
            emitInstruction(n, { op:'const', dest:memberName, value:n.member });
            emitInstruction(n, { op:'call', dest:memberDest, name:'__component_get', args:[target,memberName], callId:`component:${n.member}:${callSiteKeyFor(n,temp)}` });
            return memberDest;
          }
          const isModelRef = (n.target.type === 'call' && n.target.name === 'model') ||
            (n.target.type === 'identifier' && modelRefRegisters.has(n.target.name));
          if (isModelRef) {
            const target = expr(n.target);
            const memberDest = `t${temp++}`;
            const memberName = `t${temp++}`;
            emitInstruction(n, { op:'const', dest:memberName, value:n.member });
            emitInstruction(n, { op:'call', dest:memberDest, name:'__model_get', args:[target,memberName], callId:`model:${n.member}:${callSiteKeyFor(n,temp)}` });
            return memberDest;
          }
          const target = expr(n.target);
          const isDataRef =
            (n.target.type === 'identifier' && dataRefRegisters.has(n.target.name)) ||
            (n.target.type === 'call' && (n.target.name === 'market' || n.target.name === 'timeframe' || n.target.name === 'series')) ||
            (n.target.type === 'memberCall' && ['timeframe','tf','confirmed','developing','historical','realtime'].includes(n.target.member));
          if (!isDataRef) throw new Error(`Member access '${n.member}' is only executable for market()/timeframe() references or chart areas.`);
          const memberDest=`t${temp++}`; const memberName=`t${temp++}`;
          emitInstruction(n, {op:'const',dest:memberName,value:n.member});
          emitInstruction(n, {op:'call',dest:memberDest,name:'__member_get',args:[target,memberName],callId:`member:${n.member}:${callSiteKeyFor(n,temp)}`});
          const refRegister = n.target.type === 'identifier' ? (dataRefRegisters.get(n.target.name) || target) : target;
          dataMemberSources.set(n,{ ref: refRegister, field: n.member as 'open'|'high'|'low'|'close'|'volume'|'time' });
          return memberDest;
        }
        case 'typeDeclaration': return '';
        case 'index': {
          const targetType=n.target.type==='identifier'?semantic.symbols.get(n.target.name):n.target.type==='arrayLiteral'?'array<unknown>':n.target.type==='mapLiteral'?'map<string,unknown>':undefined;
          const target=expr(n.target), index=expr(n.index), dest=`t${temp++}`;
          if(targetType && /^(array|map|matrix|vector)</.test(String(targetType))){
            emitInstruction(n,{op:'call',dest,name:'__collection_index',args:[target,index],callId:`collection.index:${callSiteKeyFor(n,temp)}`});
            return dest;
          }
          const marketSeriesNames=['open','high','low','close','volume','time'];
          // Literal offsets on canonical OHLCV columns use the direct market-data ABI.
          // Local CoreSpirit series must instead be read from the series registry; routing
          // every identifier through loadSeries silently returns null for local names.
          if(n.target.type==='identifier'&&marketSeriesNames.includes(n.target.name)&&n.index.type==='number'&&typeof n.index.value==='number'&&Number.isInteger(n.index.value)) {
            emitInstruction(n, {op:'loadSeries',dest,name:n.target.name,offset:n.index.value});
          } else if(n.target.type==='identifier') {
            emitInstruction(n, {op:'index',dest,target,index,seriesName:n.target.name});
          } else {
            emitInstruction(n, {op:'index',dest,target,index});
          }
          return dest;
        }
        default: throw new Error(`Unsupported expression node ${n.type}`);
      }
    };
    const stmt=(n:CoreSpiritAstNode):void=>{
      switch(n.type){
        case 'program': n.body.forEach(stmt); break;
        case 'typeDeclaration': break;
        case 'onEvent': {
          const gateIndex=instructions.length;
          emitInstruction(n,{op:'eventGate',eventName:n.eventName,target:-1});
          n.body.forEach(stmt);
          (instructions[gateIndex] as Extract<CoreSpiritIrInstruction,{op:'eventGate'}>).target=instructions.length;
          break;
        }
        case 'assignment': {
          const source=expr(n.expression);
          const targetType=semantic.symbols.get(n.name) as any;
          emitInstruction(n,{op:'setState',name:n.name,source,storage:isIntrabarStateType(targetType) ? 'intrabar' : 'persistent'});
          break;
        }
        case 'let': {
          const source=expr(n.expression);
          const isDataRef = isDataRefExpression(n.expression);
          const isModelRef = n.expression.type === 'call' && n.expression.name === 'model';
          if (isDataRef) dataRefRegisters.set(n.name, source);
          if (isModelRef) modelRefRegisters.set(n.name, source);
          const component = n.expression.type === 'call' ? resolveCoreSpiritComponent(componentSource,n.expression.name) : undefined;
          if (component && component.outputs.length > 1) componentRefRegisters.set(n.name, component.id);
          const declaredValueType=String(semantic.symbols.get(n.name) ?? '');
          const isCollectionValue=/^(?:array|map|matrix|vector|tensor)</.test(declaredValueType);
          const declaredType=semantic.symbols.get(n.name) as any;
          const isState=isPersistentStateType(declaredType);
          if(isState) emitInstruction(n,{op:'setState',name:n.name,source,initialize:true,storage:isIntrabarStateType(declaredType) ? 'intrabar' : 'persistent'});
          else emitInstruction(n,{op:'setLocal',name:n.name,source,series:!isDataRef && !isModelRef && !isCollectionValue});
          if(!locals.includes(n.name))locals.push(n.name);
          break;
        }
        case 'expressionStatement': expr(n.expression); break;
        case 'if': {
          const condition=expr(n.condition), jumpFalse=instructions.length; emitInstruction(n, {op:'jumpIfFalse',condition,target:-1});
          n.thenBranch.forEach(stmt);
          if(n.elseBranch?.length){const jumpEnd=instructions.length;emitInstruction(n, {op:'jump',target:-1});(instructions[jumpFalse] as any).target=instructions.length;n.elseBranch.forEach(stmt);(instructions[jumpEnd] as any).target=instructions.length;}
          else (instructions[jumpFalse] as any).target=instructions.length;
          break;
        }
        case 'while': {
          const loopStart=instructions.length;
          const condition=expr(n.condition);
          const jumpFalse=instructions.length;
          emitInstruction(n,{op:'jumpIfFalse',condition,target:-1});
          const context:LoopContext={breakJumps:[],continueJumps:[],continueTarget:loopStart};
          loopStack.push(context);
          n.body.forEach(stmt);
          emitInstruction(n,{op:'jump',target:loopStart});
          const loopEnd=instructions.length;
          (instructions[jumpFalse] as Extract<CoreSpiritIrInstruction,{op:'jumpIfFalse'}>).target=loopEnd;
          context.breakJumps.forEach(index=>(instructions[index] as Extract<CoreSpiritIrInstruction,{op:'jump'}>).target=loopEnd);
          context.continueJumps.forEach(index=>(instructions[index] as Extract<CoreSpiritIrInstruction,{op:'jump'}>).target=loopStart);
          loopStack.pop();
          break;
        }
        case 'forEach': {
          const iterable=expr(n.iterable);
          const iterableType=n.iterable.type==='identifier'?semantic.symbols.get(n.iterable.name):undefined;
          let source=iterable;
          if(String(iterableType).startsWith('map<')) {
            const method=`t${temp++}`; emitInstruction(n,{op:'const',dest:method,value:'keys'});
            const keys=`t${temp++}`; emitInstruction(n,{op:'call',dest:keys,name:'__collection_method',args:[iterable,method],callId:`for.keys:${callSiteKeyFor(n,temp)}`});
            source=keys;
          }
          const suffix=n.span?.start ?? temp;
          const sourceName=`__for_source_${suffix}`;
          const indexName=`__for_index_${suffix}`;
          emitInstruction(n,{op:'setLocal',name:sourceName,source,series:false});
          const zero=`t${temp++}`; emitInstruction(n,{op:'const',dest:zero,value:0});
          emitInstruction(n,{op:'setLocal',name:indexName,source:zero,series:false});
          if(!locals.includes(sourceName))locals.push(sourceName);
          if(!locals.includes(indexName))locals.push(indexName);
          const loopStart=instructions.length;
          const src=`t${temp++}`; emitInstruction(n,{op:'move',dest:src,source:sourceName,sourceKind:'local'});
          const lengthName=`t${temp++}`; const property=`t${temp++}`;
          emitInstruction(n,{op:'const',dest:property,value:'length'});
          emitInstruction(n,{op:'call',dest:lengthName,name:'__collection_member',args:[src,property],callId:`for.length:${suffix}`});
          const idx=`t${temp++}`; emitInstruction(n,{op:'move',dest:idx,source:indexName,sourceKind:'local'});
          const condition=`t${temp++}`; emitInstruction(n,{op:'binary',dest:condition,operator:'<',left:idx,right:lengthName});
          const jumpFalse=instructions.length; emitInstruction(n,{op:'jumpIfFalse',condition,target:-1});
          const sourceForItem=`t${temp++}`; emitInstruction(n,{op:'move',dest:sourceForItem,source:sourceName,sourceKind:'local'});
          const indexForItem=`t${temp++}`; emitInstruction(n,{op:'move',dest:indexForItem,source:indexName,sourceKind:'local'});
          const item=`t${temp++}`; emitInstruction(n,{op:'call',dest:item,name:'__collection_index',args:[sourceForItem,indexForItem],callId:`for.item:${suffix}`});
          emitInstruction(n,{op:'setLocal',name:n.name,source:item,series:false});
          if(!locals.includes(n.name))locals.push(n.name);
          const context:LoopContext={breakJumps:[],continueJumps:[],continueTarget:-1};
          loopStack.push(context);
          n.body.forEach(stmt);
          const incrementTarget=instructions.length;
          context.continueJumps.forEach(index=>(instructions[index] as Extract<CoreSpiritIrInstruction,{op:'jump'}>).target=incrementTarget);
          const oldIndex=`t${temp++}`; emitInstruction(n,{op:'move',dest:oldIndex,source:indexName,sourceKind:'local'});
          const one=`t${temp++}`; emitInstruction(n,{op:'const',dest:one,value:1});
          const nextIndex=`t${temp++}`; emitInstruction(n,{op:'binary',dest:nextIndex,operator:'+',left:oldIndex,right:one});
          emitInstruction(n,{op:'setLocal',name:indexName,source:nextIndex,series:false});
          emitInstruction(n,{op:'jump',target:loopStart});
          const loopEnd=instructions.length;
          (instructions[jumpFalse] as Extract<CoreSpiritIrInstruction,{op:'jumpIfFalse'}>).target=loopEnd;
          context.breakJumps.forEach(index=>(instructions[index] as Extract<CoreSpiritIrInstruction,{op:'jump'}>).target=loopEnd);
          loopStack.pop();
          break;
        }
        case 'break': {
          const loop=loopStack[loopStack.length-1];
          if(!loop) throw new Error('break is only valid inside a loop');
          const jump=instructions.length; emitInstruction(n,{op:'jump',target:-1}); loop.breakJumps.push(jump);
          break;
        }
        case 'continue': {
          const loop=loopStack[loopStack.length-1];
          if(!loop) throw new Error('continue is only valid inside a loop');
          const jump=instructions.length; emitInstruction(n,{op:'jump',target:loop.continueTarget});
          if(loop.continueTarget<0) loop.continueJumps.push(jump);
          break;
        }
        default: throw new Error(`Unsupported statement node ${n.type}`);
      }
    };
    try {
      traceSmcCompilerStage(sourceId, 'lowering:start');
      stmt(ast);
      traceSmcCompilerStage(sourceId, 'lowering:done');
      const rawIr:CoreSpiritIrProgram={
        version:1,
        sourceId,
        ...(ast.programKind ? {programKind:ast.programKind} : {}),
        ...(ast.programTitle ? {programTitle:ast.programTitle} : {}),
        programLayer:layer,
        ...(ast.pineDeclaration ? {pineDeclaration:ast.pineDeclaration} : {}),
        entry:{instructions},
        locals,
        maxLookback:semantic.maxLookback,
        semanticEnvironment:Object.freeze(Object.fromEntries([...semantic.semanticSymbols.entries()].map(([name,type]) => [name,Object.freeze({...type})]))),
        diagnostics:[],
        sourceMap:coreSpiritSourceMapFromInstructions(sourceId,instructions),
        surface,
        semanticDependencyGraph,
        compilerPipeline:makeCoreSpiritCompilerPipelineTrace(),
      };
      traceSmcCompilerStage(sourceId, 'optimizer:start');
      const optimized = optimizeCoreSpiritIr(rawIr);
      traceSmcCompilerStage(sourceId, 'optimizer:done');
      const graphInput = { ...optimized, sourceMap: coreSpiritSourceMapFromInstructions(sourceId, optimized.entry.instructions), semanticDependencyGraph } as CoreSpiritIrProgram;
      traceSmcCompilerStage(sourceId, 'execution-graph:start');
      const graphs = buildCoreSpiritGraphBundle(graphInput, { components: componentSource });
      traceSmcCompilerStage(sourceId, 'execution-graph:done');
      const specializedPlan = buildCoreSpiritSpecializedPlan(graphInput.entry.instructions);
      const tradingNativePlan = buildCoreSpiritTradingNativePlan(ast, surface);
      const researchPlan = buildCoreSpiritResearchPlan(options.researchSource ?? options.artifactContext?.source ?? '', surface);
      const capabilityCheck = validateCoreScriptCapabilityRequirementsFromAst(ast, surface, semanticDependencyGraph.nodes);
      const hasModel = researchPlan.models.length > 0 || semanticDependencyGraph.nodes.some(node => node.kind === 'model' || node.kind === 'model-output');
      const hasResearch = researchPlan.backtests.length > 0 || researchPlan.modelSpecs.length > 0;
      // Capability flags come from typed semantic values, not strings/comments in source.
      const semanticTypeNames = [
        ...[...semantic.symbols.values()].map(type => String(type)),
        ...[...semantic.udts.values()].flatMap(declaration => declaration.fields.map(field => String(field.type))),
      ];
      const semanticContainers = [...semantic.semanticSymbols.values()].map(type => type.container).filter(Boolean);
      const hasMatrix = semanticContainers.includes('matrix') || semanticTypeNames.some(type => /^matrix(?:<|$)/i.test(type));
      const hasTensor = semanticContainers.includes('tensor') || semanticTypeNames.some(type => /^tensor(?:<|$)/i.test(type));
      const hasMultiSymbol = tradingNativePlan.dataDependencies.map(dep => dep.symbol).filter(symbol => symbol !== 'current').filter((symbol, index, all) => all.indexOf(symbol) === index).length > 1;
      const hasMultiTimeframe = tradingNativePlan.dataDependencies.some(dep => dep.timeframe !== 'chart');
      const hasSystemEvent = containsCoreSpiritSystemEventHandler(ast.body);
      // `requires ai.invoke` is a host-job capability declaration, not a callable
      // function in the per-candle runtime. It still affects authoring level and
      // must be included in the canonical compiled capability manifest.
      const hasAiInvoke = (surface.requiredCapabilities ?? []).includes('ai.invoke');
      // The source determines its required level. Execution-layer selection is
      // separate policy context and must not silently rewrite authoring metadata.
      const hasAutomation = semanticDependencyGraph.nodes.some(node => node.kind === 'automation') ||
        surface.declarations.some(declaration => declaration.kind === 'automation');
      const hasOrderIntent = semanticDependencyGraph.nodes.some(node => node.kind === 'order-intent');
      const hasStrategy = surface.declarations.some(declaration => declaration.kind === 'indicator' && declaration.role === 'strategy') ||
        hasOrderIntent;
      const languageFeatures:CoreScriptLanguageFeature[] = ['beginner'];
      if (hasMultiSymbol) languageFeatures.push('trader','multi-symbol');
      if (hasMultiTimeframe) languageFeatures.push('trader','multi-timeframe');
      if (hasStrategy) languageFeatures.push('trader','strategy');
      if (hasModel) languageFeatures.push('quant','models');
      if (hasResearch) languageFeatures.push('quant','research');
      if (hasMatrix) languageFeatures.push('quant','matrix');
      if (hasTensor) languageFeatures.push('quant','tensor');
      if (hasOrderIntent) languageFeatures.push('trader','order-intent');
      if (hasSystemEvent) languageFeatures.push('system','system-events');
      if (hasAutomation) languageFeatures.push('system','automation');
      if (hasAiInvoke) languageFeatures.push('system','ai-invocation');
      const authoringLevel = inferCoreSpiritRequiredLevel({
        model:hasModel, research:hasResearch, matrix:hasMatrix, tensor:hasTensor,
        multiSymbol:hasMultiSymbol, multiTimeframe:hasMultiTimeframe, strategy:hasStrategy,
        systemEvent:hasSystemEvent, automation:hasAutomation, orderIntent:hasOrderIntent,
        aiInvoke:hasAiInvoke,
      });
      const capabilityRequirements = Object.freeze([
        ...capabilityCheck.requirements,
        ...(hasAiInvoke ? [Object.freeze({
          capability:'ai.invoke' as const,
          source:'requires ai.invoke',
          reason:'Asynchronous remote AI invocation is explicitly declared and is only available through the server automation job lane.',
        })] : []),
      ]);
      // Preserve declared capabilities as part of the immutable compiled artifact,
      // even when a capability has no synchronous AST call by design.
      const requiredCapabilities = Object.freeze([...new Set([
        ...capabilityCheck.requirements.map(item => item.capability),
        ...(surface.requiredCapabilities ?? []),
      ])]);
      const languageCapabilities = Object.freeze([...new Set([
        'core',
        ...(hasMultiSymbol ? ['multi-symbol'] : []),
        ...(hasMultiTimeframe ? ['multi-timeframe'] : []),
        ...(hasModel ? ['models','predictions'] : []),
        ...(hasResearch ? ['research','backtest'] : []),
        ...(hasMatrix ? ['matrix','linear-algebra'] : []),
        ...(hasTensor ? ['tensor'] : []),
        ...(hasOrderIntent ? ['strategy','order-intents'] : []),
        ...(hasSystemEvent ? ['events','system-events'] : []),
        ...(hasAutomation ? ['automation'] : []),
        ...(hasAiInvoke ? ['ai-invocation'] : []),
        ...(semanticDependencyGraph.nodes.some(node => node.kind === 'data-source') ? ['market-data'] : []),
        ...(semanticDependencyGraph.nodes.some(node => node.kind === 'visual') ? ['visualization'] : []),
      ])]);
      const repaintSafety = analyzeCoreSpiritRepaintSafety(ast);
      const repaintDiagnostics = [
        ...repaintSafety.warnings.map(message => ({severity:'warning' as const,message,code:'REPAINT_SAFETY'})),
        ...repaintSafety.errors.map(message => ({severity:'error' as const,message,code:'REPAINT_SAFETY_ASSERTION'})),
      ];
      // Causality is a compiler property, not an advisory Copilot-only heuristic.
      // Strict mode fails compilation before an artifact can be produced.
      const causalityReport = analyzeCoreSpiritCausality(ast);
      const causalityDiagnostics = causalityReport.diagnostics;
      const capabilityDiagnostics = capabilityCheck.errors.map(message => ({ severity:'error' as const, message, code:'CAPABILITY_REQUIRED' }));
      const allDiagnostics = [...stageDiagnostics,...capabilityDiagnostics,...repaintDiagnostics,...causalityDiagnostics];
      if (allDiagnostics.some(d => d.severity === 'error')) return { diagnostics: allDiagnostics };
      traceSmcCompilerStage(sourceId, 'backend-planner:start');
      const executionPlan = planCoreSpiritExecution({ ...graphInput, graphs, specializedPlan, tradingNativePlan });
      traceSmcCompilerStage(sourceId, 'backend-planner:done');
      const executionPlanVisualization = buildCoreSpiritExecutionPlanVisualization({ ...graphInput, graphs, executionPlan, specializedPlan, tradingNativePlan, repaintSafety } as CoreSpiritIrProgram);
      const uniqueLanguageFeatures = Object.freeze([...new Set(languageFeatures)]);
      const languagePolicy = buildCoreScriptLanguagePolicy({
        level:authoringLevel,
        features:uniqueLanguageFeatures,
        requiredCapabilities,
        capabilityRequirements,
      });
      const ir = { ...graphInput, graphs, executionPlan, specializedPlan, tradingNativePlan, researchPlan, authoringLevel, languageCapabilities, languageFeatures:uniqueLanguageFeatures, requiredCapabilities, capabilityRequirements, languagePolicy, language:'CoreScript' as const, languageVersion:1 as const, languageEdition:options.languageEdition ?? '1.0', repaintSafety, causalityAnalysis:causalityReport, executionPlanVisualization, compilerPipeline: makeCoreSpiritCompilerPipelineTrace() } as CoreSpiritIrProgram;
      if (!validateCoreSpiritIr(ir)) return { diagnostics:[...allDiagnostics,{severity:'error',message:'Generated CoreSpirit IR failed the stable VM contract.'}], symbols };
      return {ir,diagnostics:allDiagnostics,artifact:makeExecutableArtifact(ir, options.artifactContext),symbols};
    } catch(error) {
      return {diagnostics:[...stageDiagnostics,{severity:'error',message:error instanceof Error ? `${error.message}\\n${error.stack ?? ''}` : String(error)}], symbols};
    }
  }
  private semanticFingerprint(options: CoreSpiritCompilerOptions, source: string): string {
    return buildCoreSpiritArtifactSemanticFingerprint(options, source);
  }
}
