import type {CoreSpiritLanguageConformanceStatus} from './coreSpiritLanguageDefinition';
import {CORE_SPIRIT_LIBRARY_ROOT_NAMESPACES,CORE_SPIRIT_LIBRARY_NAMESPACE_ENTRIES} from './standardLibraryNamespaces';

export const CORE_SPIRIT_SEMANTIC_CONFORMANCE_DIMENSIONS=Object.freeze([
  'canonical-signature-and-qualifiers',
  'historical-warmup-and-first-valid-value',
  'missing-value-propagation',
  'conditional-and-nested-scope-call-identity',
  'historical-realtime-revision-parity',
  'rollback-commit-and-reload-determinism',
  'resource-bounds-and-diagnostic-behavior',
] as const);

export type CoreSpiritNativeSurfaceRequirement=Readonly<{
  id:string;
  namespace:string;
  purpose:string;
  status:CoreSpiritLanguageConformanceStatus;
  implementationFiles:readonly string[];
  referenceTests:readonly string[];
  runtimeTests:readonly string[];
  documentation:readonly string[];
  requiredEvidence:readonly ('compile'|'reference-vm'|'optimized-vm'|'historical'|'realtime'|'replay'|'reload'|'benchmark'|'host')[];
  semanticDimensions:typeof CORE_SPIRIT_SEMANTIC_CONFORMANCE_DIMENSIONS;
  knownGaps:readonly string[];
}>;

const sharedReferenceTests=Object.freeze([
  'src/services/coreSpirit/coreSpiritLanguageDefinitionContract.test.mjs',
  'src/services/coreSpirit/coreSpiritBuiltinManifestContract.test.mjs',
]);
const sharedRuntimeTests=Object.freeze([
  'src/services/coreSpirit/numericalKernelsContract.test.mjs',
  'src/services/coreSpirit/coreSpiritExecutionLifecycleContract.test.mjs',
]);
const sharedDocumentation=Object.freeze(['docs/CORESPIRIT_LANGUAGE_SPEC.md']);
const differentialEvidence=Object.freeze([
  'compile','reference-vm','optimized-vm','historical','realtime','replay','reload','benchmark',
] as const);
const req=(
  id:string,
  namespace:string,
  purpose:string,
  status:CoreSpiritLanguageConformanceStatus,
  implementationFiles:readonly string[],
  runtimeTests:readonly string[],
  knownGaps:readonly string[],
  evidence:CoreSpiritNativeSurfaceRequirement['requiredEvidence']=differentialEvidence,
):CoreSpiritNativeSurfaceRequirement=>Object.freeze({
  id,namespace,purpose,status,
  implementationFiles:Object.freeze([...implementationFiles]),
  referenceTests:sharedReferenceTests,
  runtimeTests:Object.freeze([...runtimeTests]),
  documentation:sharedDocumentation,
  requiredEvidence:evidence,
  semanticDimensions:CORE_SPIRIT_SEMANTIC_CONFORMANCE_DIMENSIONS,
  knownGaps:Object.freeze([...knownGaps]),
});

/**
 * Native CoreSpirit namespace maturity, kept separate from the Pine v6
 * compatibility inventory. "builtin" registration is not proof of
 * historical/realtime semantic conformance; catalog entries stay catalog-only.
 */
export const CORE_SPIRIT_NATIVE_NAMESPACE_REQUIREMENTS:readonly CoreSpiritNativeSurfaceRequirement[]=Object.freeze([
  req('native-ta','ta','Technical analysis, rolling indicators, trend, momentum, volatility, extrema and crossover operations.','partially_conformant',
    ['src/services/coreSpirit/standardLibrary.ts','src/services/coreSpirit/standardLibraryNamespaces.ts','src/services/marketData/coreIndicatorKernel.ts','src/services/marketData/incrementalIndicatorEngine.ts'],
    ['src/services/coreSpirit/numericalKernelsContract.test.mjs','src/services/coreSpirit/optimizerDifferentialPropertyContract.test.mjs'],
    ['Tuple-return overloads and their typed IR representation are incomplete.','Several documented functions remain catalog-only; no namespace-wide conformance claim is made.','Conditional invocation, warmup and realtime revision parity need per-builtin differential fixtures.']),
  req('native-math','math','Deterministic scalar mathematics, constants, numeric conversion and bounded numeric operations.','partially_conformant',
    ['src/services/coreSpirit/standardLibrary.ts','src/services/coreSpirit/runtime.ts','src/services/coreSpirit/semanticTypeSystem.ts'],
    ['src/services/coreSpirit/numericalKernelsContract.test.mjs','src/services/coreSpirit/optimizerDifferentialPropertyContract.test.mjs'],
    ['The complete trigonometric, logarithmic, rounding, random and constant overload inventory is not yet proven.','Numeric edge cases and missing-value behavior need a namespace-wide reference matrix.']),
  req('native-array','array','Typed mutable arrays with checked access, iteration, sorting, searching, slicing and mutation.','partially_conformant',
    ['src/services/coreSpirit/coreSpiritArrayBuiltins.ts','src/services/coreSpirit/coreScriptCollections.ts','src/services/coreSpirit/runtime.ts'],
    ['src/services/coreSpirit/numericalKernelsContract.test.mjs','src/services/coreSpirit/coreSpiritExecutionSafetyContract.test.mjs'],
    ['Full generic constraints and stable reference identity across rollback are incomplete.','The full method/overload set and mutation ordering need differential coverage.']),
  req('native-matrix','matrix','Bounded matrix construction, shape validation, indexing, mutation, arithmetic and statistics.','partially_conformant',
    ['src/services/coreSpirit/coreSpiritMatrixBuiltins.ts','src/services/coreSpirit/coreScriptCollections.ts','src/services/coreSpirit/runtime.ts'],
    ['src/services/coreSpirit/numericalKernelsContract.test.mjs','src/services/coreSpirit/coreSpiritExecutionSafetyContract.test.mjs'],
    ['Advanced decomposition and numerical conditioning guarantees are incomplete.','Shape/error behavior and optimized/reference parity need broader fixtures.']),
  req('native-map','map','Insertion-ordered typed key/value collections with deterministic lookup, mutation and copying.','partially_conformant',
    ['src/services/coreSpirit/coreSpiritMapBuiltins.ts','src/services/coreSpirit/coreScriptCollections.ts','src/services/coreSpirit/runtime.ts'],
    ['src/services/coreSpirit/numericalKernelsContract.test.mjs','src/services/coreSpirit/coreSpiritExecutionSafetyContract.test.mjs'],
    ['Key coercion and object-reference rollback semantics need complete specification.','Nested map/array identity and mutation ordering need historical/realtime tests.']),
  req('native-string','str','String conversion, formatting, parsing, comparison, slicing, replacement and splitting.','partially_conformant',
    ['src/services/coreSpirit/standardLibrary.ts','src/services/coreSpirit/standardLibraryNamespaces.ts','src/services/coreSpirit/runtime.ts'],
    ['src/services/coreSpirit/numericalKernelsContract.test.mjs'],
    ['Date/time formatting token parity and regular-expression matching are catalog-only.','Unicode boundary, formatting failure and maximum-output cases need explicit contracts.']),
  req('native-color','color','Color construction, channel extraction, transparency and gradient interpolation.','partially_conformant',
    ['src/services/coreSpirit/standardLibrary.ts','src/services/coreSpirit/standardLibraryNamespaces.ts','src/services/coreSpirit/runtime.ts'],
    ['src/services/coreSpirit/numericalKernelsContract.test.mjs','src/services/coreSpirit/visualPrimitivesContract.test.mjs'],
    ['Color channel bounds, alpha/transparency conversions and every gradient overload need broader reference tests.']),
  req('native-input','input','Typed interactive settings, defaults, constraints, choices, symbols, timeframes, sessions and colors.','catalog_only',
    ['src/services/coreSpirit/indicatorSettingsSchema.ts','src/services/coreSpirit/languageConcepts.ts','src/services/coreSpirit/pine/pineV6Frontend.ts'],
    ['src/services/coreSpirit/pine/pineV6FrontendContract.test.ts','src/services/coreSpirit/coreSpiritOptimizedExecutionContract.test.mjs'],
    ['The CoreSpirit-native input declaration/host ABI is not complete; many namespace entries are discovery-only.','Saved presets, dependencies, migration and user-facing setting generation require end-to-end host contracts.']),
  req('native-request','request','Causal multi-symbol/timeframe access, lower-timeframe arrays, alignment, caching, quotas and provider provenance.','host_limited',
    ['src/services/coreSpirit/dataResolver.ts','src/services/coreSpirit/requestExecutionEngine.ts','src/services/coreSpirit/multiSymbolTimeframe.ts','src/services/coreSpirit/runtime.ts'],
    ['src/services/coreSpirit/requestSecurityCompatibilityContract.test.mjs','src/services/coreSpirit/dataResolverTemporalBudgetContract.test.mjs','src/services/coreSpirit/timeframeAlignmentTemporalContract.test.mjs'],
    ['Financial, corporate-action, economic and fundamental datasets depend on licensed host providers.','Dynamic expression evaluation and complete gaps/lookahead/session compatibility remain open.','Host capabilities and freshness differ by provider and dataset.'],
    ['compile','reference-vm','optimized-vm','historical','realtime','replay','reload','benchmark','host']),
  req('native-time','time','UTC timestamps, timezone-aware calendar values, sessions, exchange calendars and timeframe conversion.','partially_conformant',
    ['src/services/coreSpirit/runtime.ts','src/services/coreSpirit/standardLibraryNamespaces.ts','src/services/marketData/sessionCalendarStore.ts','src/services/coreSpirit/requestExecutionEngine.ts'],
    ['src/velaTimeZoneTicksContract.test.ts','src/services/marketData/sessionCalendarStore.test.ts','src/services/coreSpirit/requestSecurityCompatibilityContract.test.mjs'],
    ['The complete IANA timezone/session edge-case matrix and every timeframe calendar conversion are not yet verified.','Provider/exchange holiday data and daylight-saving transitions require explicit host fixtures.']),
  req('native-syminfo','syminfo','Canonical instrument identity, venue, currency, tick/contract size and exchange metadata.','host_limited',
    ['src/services/coreSpirit/runtime.ts','src/services/coreSpirit/marketData.ts','src/services/coreSpirit/dataResolver.ts'],
    ['src/instrumentIdentityContract.test.ts','src/services/coreSpirit/dataResolverTemporalBudgetContract.test.mjs'],
    ['Metadata depth depends on instrument master and provider entitlements.','Corporate classification and contract metadata can be missing or stale and need explicit provenance.','Host instrument-master and market-data capabilities determine available fields.'],
    ['compile','reference-vm','optimized-vm','historical','realtime','replay','reload','host']),
  req('native-timeframe','timeframe','Chart/request timeframe identity, classification and conversion.','partially_conformant',
    ['src/services/coreSpirit/compiler.ts','src/services/coreSpirit/semanticAnalyzer.ts','src/services/coreSpirit/runtime.ts','src/services/coreSpirit/requestExecutionEngine.ts','src/services/coreSpirit/multiSymbolTimeframe.ts'],
    ['src/services/coreSpirit/nativeTimeframeNamespaceContract.test.mjs','src/services/coreSpirit/timeframeAlignmentTemporalContract.test.mjs','src/services/coreSpirit/requestSecurityCompatibilityContract.test.mjs'],
    ['Native chart values period, multiplier and second/minute/intraday/day/week/month classifications execute in both VMs.','Calendar-aware conversions, invalid timeframe policy and requested-vs-chart timeframe metadata remain incomplete.']),
  req('native-barstate','barstate','Historical, realtime, confirmed, first/last and new-bar execution state.','partially_conformant',
    ['src/services/coreSpirit/runtime.ts','src/services/coreSpirit/executionSemantics.ts','src/services/coreSpirit/executionStateMachine.ts','src/services/coreSpirit/pineBuiltinRegistry.ts'],
    ['src/services/coreSpirit/executionStateMachineContract.test.mjs','src/services/coreSpirit/coreSpiritExecutionLifecycleContract.test.mjs'],
    ['Some bar-state access is currently exposed through Pine compatibility lowering rather than the complete native namespace dispatcher.','Last-confirmed-history and nested execution/replay combinations need expanded parity tests.']),
  req('native-strategy','strategy','Broker-neutral strategy commands, simulated orders, positions, fills, costs and feedback.','partially_conformant',
    ['src/services/coreSpirit/strategyContract.ts','src/services/coreSpirit/pineStrategySimulationAdapter.ts','src/services/coreSpirit/executionHost.ts','src/services/core/replay/strategySimulator.ts'],
    ['src/services/coreSpirit/pineStrategySimulationAdapterContract.test.mjs','src/services/coreSpirit/pineStrategyBacktestHostContract.test.mjs','src/services/core/replay/strategySimulatorEnhancementsContract.test.mjs'],
    ['Strategy position/open-trade/closed-trade feedback is not yet fed to the VM at each bar boundary.','Pyramided per-entry lots, trailing stops, same-bar ambiguity and exact OCA/partial-exit semantics remain incomplete.','Simulation commands are not live broker authority.']),
  req('native-log','log','Structured diagnostics, trace records, profiling and debug output.','catalog_only',
    ['src/services/coreSpirit/runtime.ts','src/services/coreSpirit/standardLibrary.ts','src/services/coreSpirit/coreSpiritExecutionModel.ts'],
    ['src/services/coreSpirit/coreSpiritExecutionSafetyContract.test.mjs'],
    ['The log namespace is currently catalog-only; structured source-level log dispatch, severity filtering and bounded retention are not complete.']),
]);

export type CoreSpiritDrawingNamespaceRequirement=Readonly<{
  namespace:'line'|'box'|'label'|'table'|'polyline'|'linefill';
  status:CoreSpiritLanguageConformanceStatus;
  owner:'Vela';
  implementationFiles:readonly string[];
  knownGaps:readonly string[];
}>;

export const CORE_SPIRIT_DRAWING_NAMESPACE_REQUIREMENTS:readonly CoreSpiritDrawingNamespaceRequirement[]=Object.freeze(
  (['line','box','label','table','polyline','linefill'] as const).map(namespace=>Object.freeze({
    namespace,
    status:'catalog_only' as const,
    owner:'Vela' as const,
    implementationFiles:Object.freeze([
      'src/services/coreSpirit/outputCollector.ts',
      'src/services/core/chart/coreSpiritSceneDiff.ts',
      'src/services/core/chart/ChartRuntimeController.ts',
    ]),
    knownGaps:Object.freeze([
      'The source namespace constructor/mutation/deletion ABI is catalog-only; typed declarative visuals do not imply Pine-style drawing-reference parity.',
      'Vela remains the sole owner of retained drawing identity, object limits, garbage collection and rendering.',
    ]),
  })),
);

export function validateCoreSpiritNativeLanguageSurface():readonly string[]{
  const errors:string[]=[];
  const seen=new Set<string>();
  for(const requirement of CORE_SPIRIT_NATIVE_NAMESPACE_REQUIREMENTS){
    if(seen.has(requirement.namespace))errors.push('Duplicate native namespace requirement: '+requirement.namespace);
    seen.add(requirement.namespace);
    if(!(CORE_SPIRIT_LIBRARY_ROOT_NAMESPACES as readonly string[]).includes(requirement.namespace)){
      errors.push('Native namespace is not registered: '+requirement.namespace);
    }
    const entries=CORE_SPIRIT_LIBRARY_NAMESPACE_ENTRIES.filter(entry=>entry.namespace===requirement.namespace);
    if(!entries.length)errors.push('Native namespace has no registry inventory: '+requirement.namespace);
    if(!requirement.purpose.trim()||!requirement.knownGaps.length||!requirement.semanticDimensions.length){
      errors.push('Native namespace requirement is incomplete: '+requirement.namespace);
    }
    if(!requirement.implementationFiles.length||!requirement.referenceTests.length||!requirement.runtimeTests.length||!requirement.documentation.length){
      errors.push('Native namespace lacks implementation/test/spec evidence: '+requirement.namespace);
    }
    if(requirement.status==='conformant'&&(!requirement.requiredEvidence.includes('reference-vm')||!requirement.requiredEvidence.includes('optimized-vm')||!requirement.requiredEvidence.includes('historical')||!requirement.requiredEvidence.includes('realtime')||!requirement.requiredEvidence.includes('reload'))){
      errors.push('Native namespace cannot be conformant without cross-mode evidence: '+requirement.namespace);
    }
  }
  for(const required of ['ta','math','array','matrix','map','str','color','input','request','time','syminfo','timeframe','barstate','strategy','log']){
    if(!seen.has(required))errors.push('Missing required native namespace inventory: '+required);
  }
  for(const drawing of CORE_SPIRIT_DRAWING_NAMESPACE_REQUIREMENTS){
    if(drawing.owner!=='Vela'||drawing.status!=='catalog_only'||!drawing.knownGaps.length){
      errors.push('Drawing namespace owner/maturity contract changed without a compatibility review: '+drawing.namespace);
    }
  }
  return Object.freeze(errors);
}
