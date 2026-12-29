import { CORE_SPIRIT_AUTHORING_LEVELS as RUNTIME_AUTHORING_LEVELS } from './coreSpiritExecutionModel';

/**
 * Versioned source-language contract for CoreSpirit.
 *
 * Public language: CoreSpirit.
 * Existing serialized IR ABI: CoreScript v1 (kept stable for compatibility).
 */
/** Shared inventory for language-service completions, semantic tokens and Monaco highlighting. */
export const CORE_SPIRIT_EDITION_12_KEYWORDS:readonly string[]=Object.freeze([
  'enum','import','from','as','while','for','in','break','continue','switch','case','default',
]);

export const CORE_SPIRIT_LANGUAGE_KEYWORDS:readonly string[]=Object.freeze([
  'edition','indicator','strategy','automation','prediction','library','requires','data',
  'let','const','var','varip','fn','return','type','enum','import','from','as',
  'if','else','when','on','show','model','automate','order','input','signal','plot',
  'while','for','in','break','continue','switch','case','default',
  'true','false','null','and','or','crossesAbove','crossesBelow',
]);

export const CORE_SPIRIT_LANGUAGE_DEFINITION = Object.freeze({
  name: 'CoreSpirit',
  publicLanguage: 'CoreSpirit',
  compilerAbi: 'CoreScript',
  languageVersion: 1,
  currentEdition: '1.2',
  supportedEditions: Object.freeze(['1.0', '1.2'] as const),
  programKinds: Object.freeze(['indicator', 'automation', 'prediction', 'strategy'] as const),
  compatibilityProgramKinds: Object.freeze(['script', 'library'] as const),
  compilerPipeline: Object.freeze(['lexer','parser','name-resolution','semantic-analysis','typed-ir','optimizer','execution-planner','runtime'] as const),
  invariant: 'Program kind selects declarations, capabilities and execution policy; it never selects a different grammar or compiler.',
  surfaceInvariant: 'Edition-specific surface syntax is normalized into one CoreSpirit AST before name resolution, semantic analysis, typed IR and optimization.',
});

/**
 * Normative CoreSpirit source grammar.
 *
 * Edition-specific conveniences are normalized into the same CoreSpirit AST
 * before name resolution, semantic analysis and lowering. This describes the
 * public source language, not its internal lexer tokens.
 */
export const CORE_SPIRIT_PROGRAM_GRAMMAR = String.raw`
Source                 ::= Edition10Source | Edition12Source
Edition10Source        ::= Edition10Directive? CapabilityRequirement* (Program10 | LegacyScript10) EOF
Edition12Source        ::= Edition12Directive CapabilityRequirement* (Program12 | LegacyScript12) EOF
Edition10Directive     ::= "edition@1.0"
Edition12Directive     ::= "edition@1.2"
CapabilityRequirement ::= "requires" QualifiedName ("," QualifiedName)*

Program10              ::= ProgramHeader Block10
Program12              ::= ProgramHeader Block12
ProgramHeader          ::= ProgramKind String
ProgramKind            ::= "indicator" | "strategy" | "automation" | "prediction"
LegacyScript10         ::= CoreStatement*
LegacyScript12         ::= (CoreStatement | Edition12Statement)*
Block10                ::= "{" CoreStatement* "}"
Block12                ::= "{" (CoreStatement | Edition12Statement)* "}"
Block                  ::= Block10 | Block12

CoreStatement          ::= VariableDeclaration
                         | FunctionDeclaration
                         | RecordDeclaration
                         | EventHandler
                         | IfStatement
                         | AssignmentStatement
                         | ReturnStatement
                         | ExpressionStatement
                         | SurfaceStatement
VariableDeclaration    ::= ("let" | "const") Identifier TypeAnnotation? "=" Expression Terminator
TypeAnnotation         ::= ":" TypeName
AssignmentStatement    ::= Identifier ":=" Expression Terminator
FunctionDeclaration    ::= "fn" Identifier "(" ParameterList? ")" "->" TypeName Block10
ParameterList          ::= Parameter ("," Parameter)*
Parameter              ::= Identifier ":" TypeName
ReturnStatement        ::= "return" Expression Terminator
RecordDeclaration      ::= "type" Identifier "{" FieldDeclaration* "}"
FieldDeclaration       ::= Identifier ":" TypeName Terminator?

EventHandler           ::= "on" QualifiedName ("(" ArgumentList? ")")? Block
IfStatement            ::= "if" "(" Expression ")" Block ("else" Block)?
ExpressionStatement    ::= Expression Terminator

Expression             ::= ConditionalExpression
ConditionalExpression  ::= OrExpression ("?" Expression ":" Expression)?
OrExpression           ::= AndExpression ("or" AndExpression)*
AndExpression          ::= EqualityExpression ("and" EqualityExpression)*
EqualityExpression     ::= ComparisonExpression (("==" | "!=") ComparisonExpression)*
ComparisonExpression   ::= AdditiveExpression (("<" | "<=" | ">" | ">=") AdditiveExpression)*
AdditiveExpression     ::= MultiplicativeExpression (("+" | "-") MultiplicativeExpression)*
MultiplicativeExpression ::= UnaryExpression (("*" | "/" | "%") UnaryExpression)*
UnaryExpression        ::= ("!" | "+" | "-") UnaryExpression | PostfixExpression
PostfixExpression      ::= PrimaryExpression PostfixSuffix*
PostfixSuffix          ::= "[" Expression "]" | "." Identifier | "(" ArgumentList? ")"
PrimaryExpression      ::= Number | String | Boolean | "null" | Identifier
                         | "(" Expression ")" | ArrayLiteral | MapLiteral | Edition12PrimaryExpression
Edition12PrimaryExpression ::= SwitchExpression
SwitchExpression       ::= "switch" "(" Expression ")" "{" SwitchArm+ DefaultArm "}"
SwitchArm              ::= "case" SwitchPattern ("," SwitchPattern)* "=>" Expression Terminator?
DefaultArm             ::= "default" "=>" Expression Terminator?
SwitchPattern          ::= LiteralPattern | QualifiedName | ("+" | "-") Number
LiteralPattern         ::= Number | String | Boolean
ArgumentList           ::= Expression ("," Expression)*
ArrayLiteral           ::= "[" (Expression ("," Expression)*)? "]"
MapLiteral             ::= "{" (MapEntry ("," MapEntry)*)? "}"
MapEntry               ::= (Identifier | String) ":" Expression

TypeName               ::= Identifier GenericArguments?
GenericArguments       ::= "<" TypeName ("," TypeName)* ">"
QualifiedName          ::= Identifier ("." Identifier)*
Identifier             ::= Letter (Letter | Digit | "_")*
Number                 ::= Hexadecimal | Decimal | Integer
Hexadecimal            ::= ("0x" | "0X") HexDigit+
Decimal                ::= (Digit+ ("." Digit+)? | "." Digit+) Exponent?
Exponent               ::= ("e" | "E") ("+" | "-")? Digit+
Integer                ::= Digit+
String                 ::= '"' StringCharacter* '"' | "'" StringCharacter* "'"
StringCharacter        ::= EscapeSequence | any character except active quote or EOF
EscapeSequence         ::= Backslash ("n" | "r" | "t" | any single escaped character)
Boolean                ::= "true" | "false"
Letter                 ::= "A".."Z" | "a".."z" | "_"
Digit                  ::= "0".."9"
HexDigit               ::= Digit | "A".."F" | "a".."f"
Backslash              ::= U+005C
Terminator             ::= ";" | ImplicitLineTerminator
ImplicitLineTerminator ::= source-line boundary recognized by surface normalization
Comment                ::= "//" characters-to-line-end | "/*" characters "*/"

SurfaceStatement       ::= SurfaceWhen | SurfaceShow
SurfaceWhen            ::= "when" SurfaceCondition (Block | ":" IndentedBlock)
SurfaceCondition       ::= Expression (CrossingOperator Expression)?
CrossingOperator       ::= "crosses_above" | "crosses_below"
SurfaceShow            ::= "show" Expression
SurfaceLowering        ::= SurfaceWhen -> IfStatement
                         | SurfaceShow -> canonical visual-emission call

Edition12Statement ::= EnumDeclaration | ImportDeclaration | WhileStatement
                         | ForEachStatement | BreakStatement | ContinueStatement
                         | CompactPlot
EnumDeclaration        ::= "enum" Identifier "{" EnumMember ("," EnumMember)* ","? "}"
EnumMember             ::= Identifier ("=" (String | Number))?
ImportDeclaration      ::= "import" ("*" "as" Identifier
                         | "{" ImportBinding ("," ImportBinding)* "}") "from" String
ImportBinding          ::= Identifier ("as" Identifier)?
WhileStatement         ::= "while" "(" Expression ")" Block12
ForEachStatement       ::= "for" "(" "let"? Identifier "in" Expression ")" Block12
BreakStatement         ::= "break" Terminator
ContinueStatement      ::= "continue" Terminator
CompactPlot            ::= "plot" Expression PlotOptions?
PlotOptions            ::= ("color" "=" Expression)? ("width" "=" Integer)?
                         ("style" "=" Identifier)? ("title" "=" String)?
IndentedBlock          ::= indentation-delimited (CoreStatement | Edition12Statement)+
`.trim();

/**
 * Normative rules that cannot be expressed by syntax productions alone.
 * Program kinds and authoring levels never select separate grammars.
 */
export const CORE_SPIRIT_LANGUAGE_SYNTAX_POLICIES = Object.freeze({
  editions: Object.freeze({
    '1.0': 'Core statements and the legacy readable surface. Edition-specific v1.2 syntax is rejected.',
    '1.2': 'Adds bounded while/for-in control flow, break/continue, value-only enums, standard-library imports, compact plot declarations and subject-based switch expressions.',
  }),
  lowering: Object.freeze({
    when: 'when condition { ... } and when condition: indented-body lower to an ordinary conditional block; crosses_above/crosses_below lower to registered crossing predicates.',
    show: 'show expression lowers to the canonical visual-emission ABI; it does not create a separate renderer or execution engine.',
    compactPlot: 'edition@1.2 plot expression options lower to the existing plot call contract.',
    switch: 'A switch evaluates its subject once, evaluates only the selected result arm, checks compatible pattern/result types and requires a default until nominal enum exhaustiveness is available.',
    enums: 'value-only enum members lower to generated scalar constants; enum values are not nominal runtime objects.',
    imports: 'imports resolve only through the registered standard-library namespace catalogue; no filesystem or network module loading.',
  }),
  functions: 'Named functions require typed parameters and a declared return type. The current implementation accepts pure local expressions followed by exactly one terminal return and inlines them. Recursion, closures, effectful calls and general control flow are rejected.',
  loops: 'while and for-in loops are edition@1.2 syntax and are bounded by the host VM instruction budget; break and continue target the innermost loop.',
  collections: 'Array and map values are homogeneous, bounded, bounds-checked collections. Matrix/tensor shape rules are semantic contracts; implicit structured broadcasting is rejected.',
});

export { CORE_SPIRIT_PROGRAM_EXECUTION_LAYERS } from './coreSpiritProgramPolicy';
import { CORE_SPIRIT_PROGRAM_EXECUTION_LAYERS } from './coreSpiritProgramPolicy';

export const CORE_SPIRIT_AUTHORING_LEVELS = Object.freeze([
  Object.freeze({ id: 'beginner', goal: 'Readable declarations, basic conditions, built-in market series and visual output.', features: Object.freeze(['let','expressions','if','show','built-in-series']) }),
  Object.freeze({ id: 'trader', goal: 'Indicators, symbols, timeframes, multi-timeframe data and broker-neutral strategy intent.', features: Object.freeze(['market-data','multi-symbol','multi-timeframe','strategy','order-intents']) }),
  Object.freeze({ id: 'quant', goal: 'Statistics, structured numerical types, models, experiments and research workflows.', features: Object.freeze(['statistics','arrays','matrices','tensors','models','research']) }),
  Object.freeze({ id: 'system', goal: 'Event processing, controlled automation, external modules, custom kernels and deployment.', features: Object.freeze(['events','automation','capabilities','modules','custom-kernels','deployment']) }),
] as const);

export type CoreSpiritLanguageFeatureStatus = 'implemented' | 'partial' | 'planned' | 'deferred';
export type CoreSpiritLanguageFeatureContract = Readonly<{ id: string; status: CoreSpiritLanguageFeatureStatus; semantics: string }>;

/** A token or AST node alone is not evidence that a feature is implemented end-to-end. */
export const CORE_SPIRIT_LANGUAGE_FEATURES: readonly CoreSpiritLanguageFeatureContract[] = Object.freeze([
  { id: 'variables', status: 'implemented', semantics: 'let declarations infer a type or validate an explicit type; assignment uses := for stateful values.' },
  { id: 'constants', status: 'implemented', semantics: 'const declarations create immutable bindings; const cannot be reassigned or use mutable state<T>/intrabar<T> storage. Referenced collection contents retain their collection mutability contract.' },
  { id: 'functions', status: 'partial', semantics: 'Named functions have typed parameters and one return type; the current implementation inlines pure expression functions only. Recursion, closures, effectful calls and general control flow are rejected.' }, 
  { id: 'parameters', status: 'implemented', semantics: 'Function parameters use explicit TypeName declarations.' },
  { id: 'return-values', status: 'implemented', semantics: 'A function returns one typed expression; bare and multiple returns are not part of this grammar yet.' },
  { id: 'multiple-return-values', status: 'planned', semantics: 'Tuple-valued returns require tuple types, destructuring and IR/runtime contracts.' },
  { id: 'tuples', status: 'planned', semantics: 'Tuple literals, tuple types and destructuring are not yet in the CoreScript AST.' },
  { id: 'enums', status: 'partial', semantics: 'Edition 1.2 supports value-only enums lowered to generated scalar constants. Nominal enum values, exhaustive matching and stable enum serialization are not implemented.' }, 
  { id: 'user-defined-record-types', status: 'partial', semantics: 'type declarations parse named fields; constructors, visibility and full nominal guarantees need completion.' },
  { id: 'methods', status: 'partial', semantics: 'Member calls exist for registered namespaces/collections; user-defined method declarations and dispatch do not.' },
  { id: 'generics', status: 'partial', semantics: 'Nested generic type syntax parses; generic parameter binding, constraints and monomorphization are incomplete.' },
  { id: 'interfaces-traits', status: 'planned', semantics: 'No trait/interface declaration or coherence/implementation rules are in the current grammar.' },
  { id: 'conditional-expressions', status: 'implemented', semantics: 'Conditional expressions are right-associative and lower through the shared expression pipeline.' },
  { id: 'switch-expressions', status: 'implemented', semantics: 'Edition 1.2 native subject-based switch expressions accept literal or statically named patterns, require a default until nominal enum exhaustiveness exists, type-check compatible result branches, evaluate the subject once, and lower lazily through shared CoreSpirit IR in both VM tiers.' }, 
  { id: 'loops', status: 'implemented', semantics: 'Host-bounded while and foreach constructs lower to explicit control-flow IR.' },
  { id: 'iterators', status: 'partial', semantics: 'Foreach supports current collection lowering; a user-defined iterator protocol is not available.' },
  { id: 'closures', status: 'planned', semantics: 'Captures, lifetime rules and closure conversion are not implemented.' },
  { id: 'namespaces', status: 'partial', semantics: 'Built-in namespace/member calls exist; user-defined namespace declarations are not complete.' },
  { id: 'imports-exports', status: 'partial', semantics: 'Edition 1.2 imports resolve only registered standard-library namespaces. User-module imports, exports, visibility, cycle handling and dependency locking are not implemented.' }, 
  { id: 'libraries', status: 'partial', semantics: 'A library program kind exists for compatibility; publishable/importable source modules are not complete.' },
  { id: 'error-handling', status: 'planned', semantics: 'Result/Option propagation and recoverable error semantics are not yet in the grammar.' },
  { id: 'type-inference', status: 'implemented', semantics: 'Expression inference and semantic series/domain qualifiers feed the typed IR environment.' },
  { id: 'lexical-scope', status: 'partial', semantics: 'Block/function scopes are recognized, but shadowing, lifetime and capture rules need a dedicated conformance suite.' },
  { id: 'nullability', status: 'partial', semantics: 'null is accepted by the current type system, but strict Option<T> and nullable-flow narrowing are not complete.' },
  { id: 'symbol-timeframe-types', status: 'partial', semantics: 'Market and timeframe references carry identity, but stable nominal Symbol and Timeframe source types are not fully formalized.' },
  { id: 'temporal-qualifiers', status: 'partial', semantics: 'Series/state/intrabar/confirmed/developing/forecast concepts exist; compile-time prevention across every external-data and prediction boundary is not yet exhaustive.' },
  { id: 'external-data-provenance', status: 'partial', semantics: 'External data resolution is host-owned and causality-checked, but provenance is not yet a first-class type qualifier on every value.' },
  { id: 'prediction-feature-blocks', status: 'planned', semantics: 'A declarative features block with typed feature extraction, missing-data rules and feature provenance is not yet a native CoreSpirit construct.' },
  { id: 'prediction-output-statements', status: 'planned', semantics: 'The proposed output <prediction> statement requires a typed output declaration and host artifact contract; visual show/plot is not a substitute for model output.' },
  { id: 'strategy-position-actions', status: 'partial', semantics: 'OrderIntent and strategy-layer operations exist, but the proposed enter/exit long/short authoring forms and default sizing rules are not yet a stable native syntax.' },
  { id: 'foreign-module-block-syntax', status: 'planned', semantics: 'The proposed @! use <language> as <alias> ... @! end block needs source-isolation grammar, embedded editing, canonical AST binding and host execution integration; it is not executable source syntax today.' },
  { id: 'python-arbitrary-user-code', status: 'planned', semantics: 'The repository ships a deployable, authenticated Python ML service for pinned model inference and bounded CoreSpirit XGBoost training jobs. The generic isolated package runner expected by pythonModuleServiceHost.ts (/v1/modules/*) is not implemented; this is not a general-purpose in-chart Python interpreter.' },
  { id: 'foreign-module-results', status: 'partial', semantics: 'A host-side bridge now maps canonical compute/prediction/research manifests into the versioned Polyglot tensor ABI and returns validated typed results. v1 supports required scalar or fixed-shape tensors only; optional/dynamic shapes and automatic source-level bindings remain incomplete.' },
  { id: 'operator-overloading', status: 'deferred', semantics: 'Not included in v1: built-in domain-safe operators are preferred over user-defined overload resolution.' },
]);

export const CORE_SPIRIT_LANGUAGE_SEMANTICS = Object.freeze({
  programs: Object.freeze({
    sharedPipeline: Object.freeze(['lexer','parser','AST','name-resolution','semantic-analysis','typed-IR','optimizer','execution-planner','runtime']),
    executionLayers: CORE_SPIRIT_PROGRAM_EXECUTION_LAYERS,
    defaultProgram: 'script',
    declarationRule: 'A declared program kind owns its execution layer; an explicit conflicting layer is a compile error.',
    compatibility: 'Unwrapped source remains a legacy script program and uses the same pipeline.',
  }),
  declarations: Object.freeze({
    let: 'A local declaration is initialized once; unqualified types are inferred from the initializer.',
    const: 'Creates an immutable binding. Reassignment through := is rejected, and const cannot wrap mutable state<T> or intrabar<T> storage; collection contents keep their own mutability contract.',
    assignment: 'The := operator updates a stateful binding; ordinary = is reserved for declarations/surface shorthand.',
    functions: 'Named functions use typed parameters and a declared return type; only pure expression bodies with one terminal return are accepted and inlined before IR lowering. Recursion, closures, effects and general control flow are rejected.',
    return: 'Exactly one expression value is supported by the current function ABI.',
  }),
  temporalValues: Object.freeze({
    scalar: 'One value independent of a bar-indexed series.',
    series: 'A value aligned to a symbol/timeframe bar sequence; indexing uses historical bar offsets.',
    currentBar: 'A field read without an offset resolves against the active bar revision.',
    historical: 'Previously observed bars are immutable inputs to a given replay revision.',
    developing: 'The active unconfirmed bar can change and causes deterministic revision rollback/recompute.',
    realtime: 'Live host observations are revisioned; side effects must pass host execution policy.',
    confirmed: 'A finalised bar value; live order intents are gated on confirmation policy.',
    state: 'Persistent state survives bar transitions and is checkpointed.',
    intrabar: 'Intrabar state has separate storage/rollback semantics from persistent state.',
    forecast: 'A model-produced future value; it is not an observed market input and must not flow backward into historical features.',
    externalData: 'External symbol/timeframe data is host-resolved, capability-checked and causality-checked.',
  }),
  effects: Object.freeze({
    pureExpressions: 'Expressions and numerical functions may be evaluated by the shared runtime without host side effects.',
    visuals: 'show/plot surface declarations lower to canonical visual emission contracts.',
    orderIntents: 'Strategies create broker-neutral intent records; broker credentials and direct broker APIs are unavailable to source programs.',
    automation: 'Automation requires an automation execution layer and explicit host capabilities for privileged effects.',
    prediction: 'Prediction programs execute in the model lane and consume validated model/data artifacts through host resolvers.',
  }),
  collections: Object.freeze({
    arrays: 'Array elements are homogeneous at the semantic type boundary; indexing is bounds-checked by collection runtime.',
    maps: 'Map keys and values have typed contracts; key iteration order is not a language guarantee.',
    matricesTensors: 'Shape is part of the semantic contract; implicit broadcasting is rejected in numeric semantic operations.',
  }),
} as const);

export const CORE_SPIRIT_TYPE_MODEL = Object.freeze({
  primitiveContracts: Object.freeze([
    Object.freeze({ name:'Int', sourceName:'int', runtimeName:'int', status:'implemented' as const }),
    Object.freeze({ name:'Float', sourceName:'float', runtimeName:'float', status:'implemented' as const }),
    Object.freeze({ name:'Bool', sourceName:'bool', runtimeName:'boolean', aliases:Object.freeze(['boolean']), status:'implemented' as const }),
    Object.freeze({ name:'String', sourceName:'string', runtimeName:'string', status:'implemented' as const }),
    Object.freeze({ name:'Color', sourceName:'color', runtimeName:'color', status:'partial' as const }),
    Object.freeze({ name:'Void', sourceName:'void', runtimeName:'udt:void', status:'planned' as const }),
    Object.freeze({ name:'Null', sourceName:'null', runtimeName:'null', status:'partial' as const }),
  ]),
  marketValueContracts: Object.freeze([
    Object.freeze({ name:'Price', sourceName:'price', semanticAtom:'price', status:'implemented' as const }),
    Object.freeze({ name:'Volume', sourceName:'volume', semanticAtom:'volume', status:'implemented' as const }),
    Object.freeze({ name:'Timestamp', sourceName:'time', semanticAtom:'time', status:'implemented' as const }),
    Object.freeze({ name:'Symbol', sourceName:'market<T>', semanticAtom:'market:ref', status:'partial' as const }),
    Object.freeze({ name:'Timeframe', sourceName:'timeframe<T>', semanticAtom:'timeframe:ref', status:'partial' as const }),
    Object.freeze({ name:'Bar', sourceName:'bar<T>', semanticAtom:'bar', status:'partial' as const }),
  ]),
  collectionContracts: Object.freeze([
    Object.freeze({ name:'Array<T>', sourceName:'array<T>', status:'implemented' as const }),
    Object.freeze({ name:'Map<K,V>', sourceName:'map<K,V>', status:'partial' as const }),
    Object.freeze({ name:'Vector<T>', sourceName:'vector<T>', status:'partial' as const }),
    Object.freeze({ name:'Matrix<T>', sourceName:'matrix<T>', status:'partial' as const }),
    Object.freeze({ name:'Tensor<T>', sourceName:'tensor<T>', status:'partial' as const }),
  ]),
  temporalTypeContracts: Object.freeze([
    Object.freeze({ name:'Series<T>', sourceName:'series<T>', status:'implemented' as const }),
    Object.freeze({ name:'CurrentBar<T>', sourceName:'bar<T>', status:'partial' as const }),
    Object.freeze({ name:'Historical<T>', sourceName:'historical phase metadata', status:'partial' as const }),
    Object.freeze({ name:'Realtime<T>', sourceName:'realtime phase metadata', status:'partial' as const }),
    Object.freeze({ name:'Confirmed<T>', sourceName:'confirmed<T>', status:'implemented' as const }),
    Object.freeze({ name:'Developing<T>', sourceName:'developing<T>', status:'implemented' as const }),
    Object.freeze({ name:'State<T>', sourceName:'state<T>', status:'implemented' as const }),
    Object.freeze({ name:'Intrabar<T>', sourceName:'intrabar<T>', status:'implemented' as const }),
    Object.freeze({ name:'External<T>', sourceName:'host-resolved external data', status:'partial' as const }),
    Object.freeze({ name:'Forecast<T>', sourceName:'forecast<T>', status:'partial' as const }),
    Object.freeze({ name:'Optional<T>', sourceName:'Option<T>', status:'planned' as const }),
  ]),
  temporalQualifierContracts: Object.freeze([
    Object.freeze({ name:'historical', representation:'series<T> with historical provenance', status:'partial' as const, invariant:'Only previously observed bars are eligible; future offsets are invalid.' }),
    Object.freeze({ name:'current-bar', representation:'active bar revision', status:'partial' as const, invariant:'Unconfirmed fields may change until the bar is committed.' }),
    Object.freeze({ name:'realtime', representation:'series<T> with realtime phase metadata', status:'partial' as const, invariant:'Realtime observations are revisioned; effects are host-policy gated.' }),
    Object.freeze({ name:'confirmed', representation:'confirmed<T>', status:'implemented' as const, invariant:'A developing value cannot satisfy a confirmed-value requirement.' }),
    Object.freeze({ name:'developing', representation:'developing<T>', status:'implemented' as const, invariant:'The value may be revised until bar confirmation.' }),
    Object.freeze({ name:'stateful', representation:'state<T>', status:'implemented' as const, invariant:'State is checkpointed and rolled back across realtime revisions.' }),
    Object.freeze({ name:'intrabar-stateful', representation:'intrabar<T>', status:'implemented' as const, invariant:'Intrabar state has separate persistence semantics from state<T>.' }),
    Object.freeze({ name:'external', representation:'host-resolved external market data', status:'partial' as const, invariant:'External data is capability-checked and causality-checked by the host.' }),
    Object.freeze({ name:'forecast', representation:'forecast<T>', status:'partial' as const, invariant:'Forecasts are model outputs, not observed market history.' }),
    Object.freeze({ name:'optional', representation:'Option<T>', status:'planned' as const, invariant:'Null-safe access and flow narrowing are not yet a complete type-system contract.' }),
  ]),
  executionValueContracts: Object.freeze([
    Object.freeze({ name:'Event<T>', sourceName:'event<T>', status:'partial' as const }),
    Object.freeze({ name:'Signal<T>', sourceName:'signal-intent', status:'implemented' as const }),
    Object.freeze({ name:'OrderIntent', sourceName:'order-intent', status:'implemented' as const }),
    Object.freeze({ name:'Position', sourceName:'position<T>', status:'partial' as const }),
    Object.freeze({ name:'Prediction<T>', sourceName:'prediction<T>', status:'partial' as const }),
    Object.freeze({ name:'Model<T>', sourceName:'model<T>', status:'partial' as const }),
  ]),

  primitives: Object.freeze(['int','float','number','bool','boolean','string','color','null','probability','void']),
  market: Object.freeze(['Price','Volume','Timestamp','Symbol','Timeframe','Bar','price','volume','time','market<T>','bar<T>','tick<T>','orderbook<T>','footprint<T>','portfolio<T>','position<T>','order<T>','fill<T>']),
  collections: Object.freeze(['array<T>','map<K,V>','vector<T>','matrix<T>','tensor<T>']),
  temporalContainers: Object.freeze(['scalar<T>','series<T>','window<T>','state<T>','intrabar<T>','event<T>','snapshot<T>','stream<T>','confirmed<T>','developing<T>','forecast<T>']),
  temporalPhases: Object.freeze(['historical','confirmed','developing','realtime','forecast']),
  modelAndExecution: Object.freeze(['model<T>','prediction<T>','distribution<T>','feature<T>','featureSet<T>','dataset<T>','trainingData<T>','experiment<T>','modelArtifact<T>','signal-intent','order-intent']),
  invariants: Object.freeze([
    'Series and scalar values are distinct; scalar numeric operands broadcast only in semantic operations that explicitly permit it, while structured collection broadcasting is rejected.',
    'Price, volume, time and duration carry domain meaning and cannot be mixed as arbitrary dimensionless numbers.',
    'Historical/confirmed/developing/realtime/forecast are temporal phases, not interchangeable labels.',
    'Persistent state and intrabar state have different rollback/storage semantics.',
    'Market references retain symbol/timeframe identity; external data access remains capability- and causality-checked.',
    'Prediction and forecast values are not observed market values and cannot silently flow into historical inputs.',
  ]),
} as const);


export function getCoreSpiritLanguageFeature(id: string): CoreSpiritLanguageFeatureContract | undefined {
  return CORE_SPIRIT_LANGUAGE_FEATURES.find(feature => feature.id === id);
}

export function validateCoreSpiritLanguageDefinition(): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const feature of CORE_SPIRIT_LANGUAGE_FEATURES) {
    if (ids.has(feature.id)) errors.push('Duplicate language feature: ' + feature.id);
    ids.add(feature.id);
    if (!feature.semantics.trim()) errors.push('Language feature is missing semantic rules: ' + feature.id);
  }
  if (CORE_SPIRIT_AUTHORING_LEVELS.map(level => level.id).join(',') !== 'beginner,trader,quant,system') errors.push('Authoring levels must remain ordered beginner, trader, quant, system.');
  if (CORE_SPIRIT_AUTHORING_LEVELS.map(level => level.id).join(',') !== RUNTIME_AUTHORING_LEVELS.join(',')) errors.push('Language authoring levels diverge from runtime policy levels.');
  if (CORE_SPIRIT_LANGUAGE_DEFINITION.programKinds.join(',') !== 'indicator,automation,prediction,strategy') errors.push('The four primary CoreSpirit program kinds changed without a language-version review.');
  return errors;
}


export type CoreSpiritLanguageConformanceStatus =
  | 'not_implemented'
  | 'catalog_only'
  | 'implemented_unverified'
  | 'partially_conformant'
  | 'conformant'
  | 'host_limited'
  | 'deprecated';

export type CoreSpiritLanguageRequirement = Readonly<{
  id: string;
  domain: string;
  normativeBehavior: string;
  implementationFiles: readonly string[];
  referenceTests: readonly string[];
  runtimeTests: readonly string[];
  documentation: readonly string[];
  requiredEvidence: readonly ('compile'|'reference-vm'|'optimized-vm'|'historical'|'realtime'|'replay'|'reload'|'benchmark'|'host') [];
  status: CoreSpiritLanguageConformanceStatus;
  knownGaps: readonly string[];
}>;

/**
 * One neutral, machine-readable coverage map for the native CoreSpirit language.
 * Pine v6 is used as a public feature-inventory baseline only; this registry
 * describes CoreSpirit's own AST, IR, VM and host contracts. It intentionally
 * does not claim that the legacy Pine compatibility frontend has been removed.
 */
export const CORE_SPIRIT_LANGUAGE_REQUIREMENTS: readonly CoreSpiritLanguageRequirement[] = Object.freeze([
  {
    id:'syntax-and-declarations',domain:'language syntax',
    normativeBehavior:'Edition directives select a documented source surface; declarations, expressions and statement forms normalize into one CoreSpirit AST before semantic analysis and typed IR. A program kind selects its execution policy, not a separate compiler.',
    implementationFiles:['src/services/coreSpirit/lexer.ts','src/services/coreSpirit/parser.ts','src/services/coreSpirit/ast.ts','src/services/coreSpirit/frontends.ts','src/services/coreSpirit/compiler.ts'],
    referenceTests:['src/services/coreSpirit/coreSpiritLanguageDefinitionContract.test.mjs'],
    runtimeTests:['src/services/coreSpirit/pine/pineV6FrontendContract.test.ts','src/services/coreSpirit/irSpecificationContract.test.ts'],
    documentation:['docs/CORESPIRIT_LANGUAGE_SPEC.md'],
    requiredEvidence:['compile','reference-vm','optimized-vm'],
    status:'partially_conformant',
    knownGaps:['Pine-compatible syntax remains a compatibility adapter in the repository; it is not yet fully isolated from semantic/editor/runtime integration.','Tuple declarations, full destructuring, operator overloads and user-defined library modules are not complete.'],
  },
  {
    id:'type-system-and-qualifiers',domain:'type system',
    normativeBehavior:'Primitive, market-domain, collection, tensor and temporal types must be checked before IR execution. Series, scalar, confirmed, developing, realtime, persistent and intrabar values are distinct contracts; implicit casts and broadcasting are allowed only where declared.',
    implementationFiles:['src/services/coreSpirit/typeSystem.ts','src/services/coreSpirit/semanticTypeSystem.ts','src/services/coreSpirit/temporalTypes.ts','src/services/coreSpirit/semanticAnalyzer.ts'],
    referenceTests:['src/services/coreSpirit/coreSpiritLanguageDefinitionContract.test.mjs','src/services/coreSpirit/frontendAndTypeQualifierContract.test.ts'],
    runtimeTests:['src/services/coreSpirit/typedQuantAndHmm.test.ts','src/services/coreSpirit/frontendAndTypeQualifierContract.test.ts'],
    documentation:['docs/CORESPIRIT_LANGUAGE_SPEC.md'],
    requiredEvidence:['compile','reference-vm','optimized-vm','historical','realtime'],
    status:'partially_conformant',
    knownGaps:['Qualifier propagation through every generic/reference/collection boundary is not complete.','Nullable-flow narrowing and nominal symbol/timeframe types remain incomplete.'],
  },
  {
    id:'series-history-and-warmup',domain:'series semantics',
    normativeBehavior:'Every series is aligned to a symbol/timeframe and bar index. Historical indexing is causal, warmup values remain missing until their declared input requirements are satisfied, and gaps/revisions cannot silently reuse stale observations.',
    implementationFiles:['src/services/coreSpirit/seriesRegistry.ts','src/services/coreSpirit/runtime.ts','src/services/coreSpirit/semanticAnalyzer.ts','src/services/coreSpirit/requestExecutionEngine.ts'],
    referenceTests:['src/services/coreSpirit/seriesRegistryContract.test.mjs','src/services/coreSpirit/mutationConformance.test.ts'],
    runtimeTests:['src/services/coreSpirit/numericalKernelsContract.test.mjs','src/services/coreSpirit/optimizerDifferentialPropertyContract.test.mjs'],
    documentation:['docs/CORESPIRIT_LANGUAGE_SPEC.md'],
    requiredEvidence:['reference-vm','optimized-vm','historical','realtime','reload'],
    status:'partially_conformant',
    knownGaps:['Dynamic history bounds, max-history inference and every local-scope history interaction still need differential coverage.'],
  },
  {
    id:'bar-execution-and-realtime-state',domain:'execution model',
    normativeBehavior:'Historical traversal and realtime revisions share one deterministic bar-state machine. Forming-bar changes are provisional, persistent state commits only at confirmation, intrabar-persistent state follows its separate contract, and failures roll back the entire bar transaction.',
    implementationFiles:['src/services/coreSpirit/runtime.ts','src/services/coreSpirit/stateStore.ts','src/services/coreSpirit/executionStateMachine.ts','src/services/coreSpirit/kernelStateSnapshots.ts'],
    referenceTests:['src/services/coreSpirit/coreSpiritLanguageDefinitionContract.test.mjs','src/services/coreSpirit/executionStateMachineContract.test.mjs'],
    runtimeTests:['src/services/coreSpirit/coreSpiritExecutionLifecycleContract.test.mjs','src/services/coreSpirit/executionStateCheckpointContract.test.mjs','src/services/coreSpirit/runtimeFailedEvaluationRollbackContract.test.mjs'],
    documentation:['docs/CORESPIRIT_LANGUAGE_SPEC.md'],
    requiredEvidence:['reference-vm','optimized-vm','historical','realtime','reload'],
    status:'partially_conformant',
    knownGaps:['Failed-evaluation rollback was added but its latest contract run still needs a green CI confirmation.','Mutable arrays, maps, sets and plain CoreSpirit records now use alias-preserving transaction snapshots; typed container and every mutation-path edge cases still need differential coverage.'],
  },
  {
    id:'functions-scopes-and-collections',domain:'functions and collections',
    normativeBehavior:'Function signatures, argument and return types, scope/lifetime, mutation identity and collection bounds are explicit. Arrays, maps and matrices enforce homogeneous values, checked indices, bounded dimensions and deterministic copy/mutation behavior.',
    implementationFiles:['src/services/coreSpirit/functionDesugar.ts','src/services/coreSpirit/semanticAnalyzer.ts','src/services/coreSpirit/coreScriptCollections.ts','src/services/coreSpirit/coreSpiritArrayBuiltins.ts','src/services/coreSpirit/coreSpiritMatrixBuiltins.ts','src/services/coreSpirit/coreSpiritMapBuiltins.ts'],
    referenceTests:['src/services/coreSpirit/coreSpiritLanguageDefinitionContract.test.mjs','src/services/coreSpirit/numericalKernelsContract.test.mjs'],
    runtimeTests:['src/services/coreSpirit/functionAstDesugarContract.test.ts','src/services/coreSpirit/typedQuantAndHmm.test.ts'],
    documentation:['docs/CORESPIRIT_LANGUAGE_SPEC.md'],
    requiredEvidence:['compile','reference-vm','optimized-vm','historical','realtime','benchmark'],
    status:'partially_conformant',
    knownGaps:['User-defined method declarations, full generic constraints, tuple returns and stable reference semantics across every nested mutation path remain incomplete.'],
  },
  {
    id:'builtin-namespaces',domain:'standard library',
    normativeBehavior:'Every builtin has a canonical qualified name, signature/overloads, argument qualifiers, return type, history and realtime behavior, side-effect contract, cost budget, diagnostics and executable/reference-test evidence. Catalog metadata must never imply runtime support.',
    implementationFiles:['src/services/coreSpirit/standardLibrary.ts','src/services/coreSpirit/standardLibraryNamespaces.ts','src/services/coreSpirit/coreSpiritBuiltinManifest.ts','src/services/coreSpirit/pineBuiltinRegistry.ts','src/services/coreSpirit/pine/pineFeatureRegistry.ts'],
    referenceTests:['src/services/coreSpirit/coreSpiritBuiltinManifestContract.test.mjs','src/services/coreSpirit/pine/pineFeatureRegistryContract.test.ts'],
    runtimeTests:['src/services/coreSpirit/numericalKernelsContract.test.mjs','src/services/coreSpirit/requestSecurityCompatibilityContract.test.mjs'],
    documentation:['docs/CORESPIRIT_LANGUAGE_SPEC.md'],
    requiredEvidence:['compile','reference-vm','optimized-vm','historical','realtime','benchmark'],
    status:'partially_conformant',
    knownGaps:['The namespace registry includes catalog and unresolved entries; full namespace coverage and differential behavior are not complete.','Builtin manifest entries are not promoted to executable until dispatch and runtime evidence are proven.'],
  },
  {
    id:'native-public-namespace-surface',domain:'namespace feature inventory',
    normativeBehavior:'The public native namespace surface is explicitly inventoried by namespace, implementation source, reference/runtime evidence, required semantic dimensions and maturity. Catalog metadata and Pine compatibility registry entries never imply native CoreSpirit implementation or conformance.',
    implementationFiles:['src/services/coreSpirit/nativeLanguageSurface.ts','src/services/coreSpirit/standardLibraryNamespaces.ts','src/services/coreSpirit/standardLibrary.ts'],
    referenceTests:['src/services/coreSpirit/nativeLanguageSurfaceContract.test.mjs','src/services/coreSpirit/coreSpiritBuiltinManifestContract.test.mjs'],
    runtimeTests:['src/services/coreSpirit/numericalKernelsContract.test.mjs','src/services/coreSpirit/requestSecurityCompatibilityContract.test.mjs','src/services/coreSpirit/pineStrategyBacktestHostContract.test.mjs'],
    documentation:['docs/CORESPIRIT_LANGUAGE_SPEC.md'],
    requiredEvidence:['compile','reference-vm','optimized-vm','historical','realtime','replay','reload','benchmark','host'],
    status:'partially_conformant',
    knownGaps:['The 15 required namespaces have individual conservative maturity statuses; full namespace coverage is not established by registration count.','Input, timeframe and log namespace surfaces remain catalog-only; many drawing constructors/mutators remain catalog-only with Vela as the sole owner.','Pine v6 inventory is a compatibility reference and cannot be promoted as proof of native CoreSpirit behavior.'],
  },
  {
    id:'market-data-and-requests',domain:'data access',
    normativeBehavior:'All external data is host-owned. Requests are keyed by canonical instrument/timeframe/field/alignment identity, deduplicated and quota-limited; samples must pass causal time, confirmation, identity and freshness validation. Lower-timeframe arrays preserve timestamps and missing slots.',
    implementationFiles:['src/services/coreSpirit/dataResolver.ts','src/services/coreSpirit/requestExecutionEngine.ts','src/services/coreSpirit/multiSymbolTimeframe.ts','src/services/coreSpirit/runtime.ts','src/services/core/data/marketDataGraph.ts'],
    referenceTests:['src/services/coreSpirit/requestSecurityCompatibilityContract.test.mjs','src/services/coreSpirit/timeframeAlignmentTemporalContract.test.mjs'],
    runtimeTests:['src/services/coreSpirit/dataResolverTemporalBudgetContract.test.mjs','src/services/core/data/marketDataGraphContract.test.ts'],
    documentation:['docs/CORESPIRIT_LANGUAGE_SPEC.md'],
    requiredEvidence:['historical','realtime','replay','host','benchmark'],
    status:'host_limited',
    knownGaps:['Provider coverage for financial, fundamental, economic and corporate-action data varies by licensed host capability.','Full gaps/lookahead/session behavior and exact lower-timeframe completeness policy need expanded differential fixtures.'],
  },
  {
    id:'visual-output-and-drawings',domain:'visuals',
    normativeBehavior:'CoreSpirit emits typed visual objects and stable object identities through its output ABI. Vela alone owns retained drawing identity, mutation, deletion, garbage collection, coordinate transforms, layering and rendering.',
    implementationFiles:['src/services/coreSpirit/types.ts','src/services/coreSpirit/outputCollector.ts','src/services/coreSpirit/declarativeVisual.ts','src/services/core/chart/coreSpiritSceneDiff.ts','src/services/core/chart/ChartRuntimeController.ts'],
    referenceTests:['src/services/coreSpirit/visualPrimitivesContract.test.mjs','src/services/coreSpirit/visualIdentityProductionContract.test.mjs'],
    runtimeTests:['src/services/coreSpirit/plotShapeCharAlertconditionRuntimeContract.test.mjs','src/p0RoadmapContract.test.mjs'],
    documentation:['docs/CORESPIRIT_LANGUAGE_SPEC.md'],
    requiredEvidence:['reference-vm','optimized-vm','historical','realtime','replay','benchmark'],
    status:'partially_conformant',
    knownGaps:['Pine drawing IDs/mutation API, object-reference history and exact garbage-collection semantics are incomplete.','Vela renderer lifecycle remains authoritative; a second renderer is prohibited.'],
  },
  {
    id:'inputs-and-interactive-configuration',domain:'interactive inputs',
    normativeBehavior:'Inputs are typed configuration values with defaults, options, range/step validation, stable identity, grouping, persistence/migration and explicit recomputation semantics. The host renders settings from input metadata rather than per-indicator custom React code.',
    implementationFiles:['src/services/coreSpirit/indicatorSettingsSchema.ts','src/services/coreSpirit/pine/pineV6Frontend.ts','src/services/coreSpirit/coreSpiritComponents.ts'],
    referenceTests:['src/services/coreSpirit/numericalKernelsContract.test.mjs','src/services/coreSpirit/pine/pineV6FrontendContract.test.ts'],
    runtimeTests:['src/services/coreSpirit/coreSpiritOptimizedExecutionContract.test.mjs'],
    documentation:['docs/CORESPIRIT_LANGUAGE_SPEC.md'],
    requiredEvidence:['compile','reference-vm','historical','realtime','host'],
    status:'partially_conformant',
    knownGaps:['Saved presets, input dependency graph, migration and full symbol/timeframe/session/date UI behavior need separate host conformance fixtures.'],
  },
  {
    id:'strategy-and-simulation-feedback',domain:'strategy execution',
    normativeBehavior:'Strategy commands compile to broker-neutral order intents. Historical simulation owns fills, costs, positions and trade ledger; simulation is isolated from live broker permissions. Strategy position/trade state must eventually be fed back into the VM at the correct bar boundary.',
    implementationFiles:['src/services/coreSpirit/strategyContract.ts','src/services/coreSpirit/pineStrategySimulationAdapter.ts','src/services/core/replay/strategySimulator.ts','src/services/coreSpirit/executionHost.ts'],
    referenceTests:['src/services/core/replay/strategySimulator.test.ts','src/services/coreSpirit/pineStrategySimulationAdapterContract.test.mjs'],
    runtimeTests:['src/services/core/replay/strategySimulatorEnhancementsContract.test.mjs','src/services/coreSpirit/pineStrategyBacktestHostContract.test.mjs'],
    documentation:['docs/CORESPIRIT_LANGUAGE_SPEC.md'],
    requiredEvidence:['historical','realtime','replay','benchmark'],
    status:'partially_conformant',
    knownGaps:['Strategy position/open-trade/closed-trade feedback is not yet fed into the VM bar by bar.','Broker-emulator differential parity, complete same-bar and per-entry pyramiding semantics remain open.'],
  },
  {
    id:'alerts-and-events',domain:'events and alerts',
    normativeBehavior:'Alert events have deterministic identities, explicit occurrence frequency and confirmation requirements. Realtime events require host-stamped source sequence for every-tick frequency and are delivered through durable idempotent outbox state.',
    implementationFiles:['src/services/coreSpirit/alertDelivery.ts','src/services/coreSpirit/alertOutboxIndexedDb.ts','src/services/coreSpirit/coreSpiritAlertService.ts','src/services/coreSpirit/runtime.ts'],
    referenceTests:['src/services/coreSpirit/alertDeliveryContract.test.mjs','src/services/coreSpirit/coreSpiritAlertServiceContract.test.mjs'],
    runtimeTests:['src/services/coreSpirit/plotShapeCharAlertconditionRuntimeContract.test.mjs','src/coreSpiritWorkerAlertBridgeContract.test.mjs'],
    documentation:['docs/CORESPIRIT_LANGUAGE_SPEC.md'],
    requiredEvidence:['historical','realtime','replay','reload','host'],
    status:'partially_conformant',
    knownGaps:['Notification/webhook/email/push providers require explicit host integrations and credentials; placeholder/template parity is incomplete.'],
  },
  {
    id:'resource-and-capability-boundaries',domain:'resource safety',
    normativeBehavior:'Compilation and execution have explicit CPU/instruction, memory, output, data-request, collection, matrix, visual-object and host-capability limits. Privileged I/O remains behind a deny-by-default sandbox and host policy.',
    implementationFiles:['src/services/coreSpirit/resourceGovernor.ts','src/services/coreSpirit/capabilitySandbox.ts','src/services/coreSpirit/runtime.ts','src/services/coreSpirit/coreSpiritWorkerPool.ts'],
    referenceTests:['src/services/coreSpirit/coreSpiritExecutionSafetyContract.test.mjs','src/services/coreSpirit/modelOrchestrationSecurityContract.test.mjs'],
    runtimeTests:['src/coreSpiritPersistentWorkerSabContract.test.mjs','src/services/coreSpirit/runtimeFailedEvaluationRollbackContract.test.mjs'],
    documentation:['docs/CORESPIRIT_LANGUAGE_SPEC.md'],
    requiredEvidence:['compile','reference-vm','optimized-vm','historical','realtime','benchmark'],
    status:'partially_conformant',
    knownGaps:['Resource ceilings and retained-memory limits require workload-level browser soak evidence in addition to unit contracts.'],
  },
  {
    id:'diagnostics-and-error-recovery',domain:'diagnostics',
    normativeBehavior:'Lexer/parser/type/compile/runtime errors carry stable codes, locations and severity. Failed bar evaluation produces no partial output, state commit, order event or alert; recovery is deterministic and observable.',
    implementationFiles:['src/services/coreSpirit/editorModel.ts','src/services/coreSpirit/parser.ts','src/services/coreSpirit/semanticAnalyzer.ts','src/services/coreSpirit/compiler.ts','src/services/coreSpirit/runtime.ts'],
    referenceTests:['src/services/coreSpirit/coreSpiritLanguageDefinitionContract.test.mjs','src/services/coreSpirit/irSpecificationContract.test.ts'],
    runtimeTests:['src/services/coreSpirit/runtimeFailedEvaluationRollbackContract.test.mjs','src/services/coreSpirit/coreSpiritExecutionLifecycleContract.test.mjs'],
    documentation:['docs/CORESPIRIT_LANGUAGE_SPEC.md'],
    requiredEvidence:['compile','reference-vm','optimized-vm','historical','realtime','reload'],
    status:'partially_conformant',
    knownGaps:['Failed-bar atomic rollback has code and a contract, but the current CI needs to verify it after the fixture correction.'],
  },
  {
    id:'modules-and-imports',domain:'modules',
    normativeBehavior:'Module resolution is deterministic, versioned and capability-aware. Imports resolve only through explicit registries; no source program may perform arbitrary filesystem or network module loading.',
    implementationFiles:['src/services/coreSpirit/parser.ts','src/services/coreSpirit/frontends.ts','src/services/coreSpirit/standardLibraryNamespaces.ts'],
    referenceTests:['src/services/coreSpirit/coreSpiritLanguageDefinitionContract.test.mjs'],
    runtimeTests:['src/services/coreSpirit/functionAstDesugarContract.test.ts'],
    documentation:['docs/CORESPIRIT_LANGUAGE_SPEC.md'],
    requiredEvidence:['compile','reference-vm','optimized-vm','reload'],
    status:'partially_conformant',
    knownGaps:['User-defined module packages, export visibility, dependency locking and cycle detection are not implemented; current edition imports are limited to registered standard-library namespaces.'],
  },
]);

export function validateCoreSpiritLanguageRequirements(): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const requirement of CORE_SPIRIT_LANGUAGE_REQUIREMENTS) {
    if (ids.has(requirement.id)) errors.push('Duplicate language requirement: ' + requirement.id);
    ids.add(requirement.id);
    if (!requirement.normativeBehavior.trim()) errors.push('Missing normative behavior: ' + requirement.id);
    if (!requirement.implementationFiles.length) errors.push('Missing implementation inventory: ' + requirement.id);
    if (!requirement.referenceTests.length) errors.push('Missing reference tests: ' + requirement.id);
    if (!requirement.runtimeTests.length) errors.push('Missing runtime tests: ' + requirement.id);
    if (!requirement.documentation.length) errors.push('Missing documentation: ' + requirement.id);
    if (!requirement.requiredEvidence.length) errors.push('Missing evidence policy: ' + requirement.id);
    if (requirement.status === 'conformant' && (!requirement.referenceTests.length || !requirement.runtimeTests.length ||
        !requirement.requiredEvidence.includes('reference-vm') || !requirement.requiredEvidence.includes('optimized-vm'))) {
      errors.push('Conformant requirements need reference and runtime VM evidence: ' + requirement.id);
    }
  }
  const requiredDomains = [
    'language syntax','type system','series semantics','execution model','functions and collections',
    'standard library','data access','visuals','interactive inputs','strategy execution',
    'events and alerts','resource safety','diagnostics','modules','namespace feature inventory',
  ];
  for (const domain of requiredDomains) {
    if (!CORE_SPIRIT_LANGUAGE_REQUIREMENTS.some(requirement => requirement.domain === domain)) {
      errors.push('Missing language requirement domain: ' + domain);
    }
  }
  return errors;
}
