import type { CoreSpiritSurfaceMetadata } from './languageConcepts';
import type { CoreSpiritSemanticResult } from './semanticAnalyzer';
import type { CoreSpiritAst } from './ast';
import { CoreSpiritParser } from './parser';
import { analyzeCoreSpirit } from './semanticAnalyzer';
import { normalizeCoreSpiritSource } from './syntax';
import { readCoreScriptEdition } from './languageEdition.js';
import { desugarCoreSpiritFunctions } from './functionDesugar';
import type { CoreSpiritProgramLayer } from './layeredPlatformContract';
import type { CoreSpiritComponentRegistryLike } from './coreSpiritComponents';

/** Editor-only result. This value may contain a recovered/partial AST and is never executable. */
export type CoreSpiritCompilationUnit = {
  kind: 'partial-diagnostics';
  executable: false;
  source: string;
  normalizedSource: string;
  ast: CoreSpiritAst;
  semantic: CoreSpiritSemanticResult | null;
  syntaxDiagnostics: Array<{message:string; line:number; column:number; start:number; end:number; code?:string}>;
  diagnostics: Array<{
    severity:'error'|'warning';
    message:string;
    line?:number;
    column?:number;
    start?:number;
    end?:number;
    code?:string;
  }>;
};

export function createCoreSpiritCompilationUnit(
  source: string,
  options: { layer?: CoreSpiritProgramLayer; surface?: CoreSpiritSurfaceMetadata; components?: CoreSpiritComponentRegistryLike } = {},
): CoreSpiritCompilationUnit {
  const original = String(source ?? '');
  const edition = readCoreScriptEdition(original);
  const normalizedSource = normalizeCoreSpiritSource(original);
  const parsed = new CoreSpiritParser(normalizedSource,{edition:edition.edition}).parseDetailed();
  const syntaxDiagnostics: CoreSpiritCompilationUnit['syntaxDiagnostics'] = [
    ...edition.diagnostics.map(item => ({ code:item.code, message:item.message, line:item.line, column:item.column, start:item.start, end:item.end })), 
    ...parsed.diagnostics,
  ];
  const lowered=syntaxDiagnostics.length ? null : desugarCoreSpiritFunctions(parsed.ast);
  const functionDiagnostics=(lowered?.diagnostics ?? []).map(d=>({severity:'error' as const,code:d.code,message:d.message,line:d.line,column:d.column,start:d.start,end:d.end}));
  const semantic=syntaxDiagnostics.length || functionDiagnostics.length ? null : analyzeCoreSpirit(lowered!.ast,options);
  const finalAst=lowered?.ast ?? parsed.ast;
  const diagnostics=[
    ...syntaxDiagnostics.map(d=>({severity:'error' as const,code:d.code,message:d.message,line:d.line,column:d.column,start:d.start,end:d.end})),
    ...functionDiagnostics,
    ...(semantic?.diagnostics ?? []),
  ];
  return {kind:'partial-diagnostics',executable:false,source:original,normalizedSource,ast:finalAst,semantic,syntaxDiagnostics:[...syntaxDiagnostics,...functionDiagnostics],diagnostics};
}


export const CORE_SPIRIT_COMPILER_PIPELINE_VERSION = 5 as const;
const CORE_SPIRIT_COMPILER_STAGE_ORDER_V1 = Object.freeze([
  'source','cst','ast','semantic-analysis','semantic-graph','typed-ir','dependency-graph','optimizer','execution-plan',
] as const);
const CORE_SPIRIT_COMPILER_STAGE_ORDER_V2 = Object.freeze([
  'source','lexer','parser','typed-ast','name-resolution','semantic-analysis','semantic-graph',
  'dependency-graph','core-ir','optimizer','backend-planner','execution-plan',
] as const);
const CORE_SPIRIT_COMPILER_STAGE_ORDER_V3 = Object.freeze([
  'source','lexer','parser','name-resolution','semantic-analysis','semantic-graph','core-ir',
  'optimizer','dependency-graph','specialized-planner','trading-native-planner','research-analysis',
  'safety-analysis','backend-planner','execution-plan',
] as const);
const CORE_SPIRIT_COMPILER_STAGE_ORDER_V4 = Object.freeze([
  'source','frontend','lexer','parser','ast-metadata','name-resolution','semantic-analysis',
  'semantic-graph','core-ir','optimizer','dependency-graph','specialized-planner',
  'trading-native-planner','research-analysis','safety-analysis','backend-planner','execution-plan',
] as const);
export const CORE_SPIRIT_COMPILER_STAGE_ORDER = Object.freeze([
  'source','frontend','lexer','parser','desugaring','ast-metadata','name-resolution','semantic-analysis',
  'semantic-graph','core-ir','optimizer','dependency-graph','specialized-planner',
  'trading-native-planner','research-analysis','safety-analysis','backend-planner','execution-plan',
] as const);
export type CoreSpiritCompilerStage =
  | typeof CORE_SPIRIT_COMPILER_STAGE_ORDER[number]
  | typeof CORE_SPIRIT_COMPILER_STAGE_ORDER_V1[number]
  | typeof CORE_SPIRIT_COMPILER_STAGE_ORDER_V2[number]
  | typeof CORE_SPIRIT_COMPILER_STAGE_ORDER_V3[number]
  | typeof CORE_SPIRIT_COMPILER_STAGE_ORDER_V4[number];
export type CoreSpiritCompilerPipelineTrace = Readonly<{
  version: 1 | 2 | 3 | 4 | typeof CORE_SPIRIT_COMPILER_PIPELINE_VERSION;
  stages: readonly CoreSpiritCompilerStage[];
  runtimeBoundary: 'CoreSpiritExecutionVM';
}>;
export function makeCoreSpiritCompilerPipelineTrace(): CoreSpiritCompilerPipelineTrace {
  return Object.freeze({version:CORE_SPIRIT_COMPILER_PIPELINE_VERSION,stages:CORE_SPIRIT_COMPILER_STAGE_ORDER,runtimeBoundary:'CoreSpiritExecutionVM' as const});
}
function sameStages(actual: readonly string[], expected: readonly string[]): boolean {
  return actual.length===expected.length && actual.every((stage,index)=>stage===expected[index]);
}
export function validateCoreSpiritCompilerPipelineTrace(value: unknown): value is CoreSpiritCompilerPipelineTrace {
  const trace=value as CoreSpiritCompilerPipelineTrace|undefined;
  if(!trace || trace.runtimeBoundary!=='CoreSpiritExecutionVM' || !Array.isArray(trace.stages)) return false;
  if(trace.version===1) return sameStages(trace.stages,CORE_SPIRIT_COMPILER_STAGE_ORDER_V1);
  if(trace.version===2) return sameStages(trace.stages,CORE_SPIRIT_COMPILER_STAGE_ORDER_V2);
  if(trace.version===3) return sameStages(trace.stages,CORE_SPIRIT_COMPILER_STAGE_ORDER_V3);
  if(trace.version===4) return sameStages(trace.stages,CORE_SPIRIT_COMPILER_STAGE_ORDER_V4);
  if(trace.version===CORE_SPIRIT_COMPILER_PIPELINE_VERSION) return sameStages(trace.stages,CORE_SPIRIT_COMPILER_STAGE_ORDER);
  return false;
}
