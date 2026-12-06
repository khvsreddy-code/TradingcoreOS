# CoreSpirit Language Specification

**Status:** normative coverage baseline for the native CoreSpirit language  
**Language identity:** CoreSpirit  
**Compiler/runtime ABI:** CoreScript v1  
**Current source edition:** 1.2

This specification is backed by `src/services/coreSpirit/coreSpiritLanguageDefinition.ts`. The machine-readable `CORE_SPIRIT_LANGUAGE_REQUIREMENTS` registry is the coverage index: each requirement records the implementation surface, reference tests, runtime tests, documentation, required evidence modes, current status and known gaps.

## 1. Language identity and architecture

CoreSpirit is the public source language. CoreScript is the stable compiler/runtime ABI. Edition-specific syntax is normalized into one AST and then passes through name resolution, semantic analysis, typed IR, optimization, planning and the shared execution runtime.

CoreSpirit's native implementation must remain the source of truth for language semantics. Public Pine v6 documentation is used as a feature-inventory and observable-behavior baseline, not as an instruction to embed PineTS, a Pine parser/runtime, or Pine source code in native CoreSpirit execution. The repository still contains an active Pine compatibility frontend and related compatibility adapters; removing or fully isolating those dependencies remains migration work, not a completed fact.

## 2. Normative invariants

1. **One compiler pipeline.** Program kind and authoring level select capabilities and execution policy, not a separate grammar or compiler.
2. **Typed temporal data.** Scalar, series, historical, confirmed, developing, realtime, persistent state, intrabar state and forecast values are not interchangeable.
3. **Causal market data.** Secondary samples must prove symbol/timeframe identity, source revision, timestamp/close boundary and confirmation state before the runtime can consume them.
4. **Transactional bar evaluation.** A failed bar evaluation must not commit partial state, outputs, order intents, or buffered effects.
5. **Simulation is not brokerage.** Strategy source emits broker-neutral intents; backtest fills are simulation-only and never gain live broker authority.
6. **Vela owns rendering.** CoreSpirit emits typed visual output. Vela owns retained scene identity, mutation, deletion, lifecycle, coordinate systems, layering and rendering. CoreSpirit must not introduce another chart renderer.
7. **Host-owned capabilities.** Network, storage, broker, notification, research and external-runtime access remain explicit host capabilities behind bounded policies.
8. **Evidence before claims.** A feature is not conformant merely because it parses or compiles.

## 3. Language surface

The current documented editions are 1.0 and 1.2. The grammar includes declarations, typed functions, record declarations, event handlers, expressions, conditions, loops, imports restricted to the registered standard-library namespace catalogue, and compact plotting surfaces. Unsupported syntax must produce a stable diagnostic instead of being silently reinterpreted.

Functions currently support typed parameters, one declared return type and pure expression bodies that are normalized before IR lowering. Recursion, closures, effects and general control flow inside user functions are not part of the complete supported contract. Tuples, multiple returns, full user modules, full enum nominality and user-defined methods remain gaps.

## 4. Type and temporal model

The type model includes primitives, market-domain values, arrays, maps, matrices, tensors and temporal containers. Series carry bar alignment; external data carries host-resolved identity and provenance; confirmed values cannot be satisfied by developing observations; persistent and intrabar state have separate rollback semantics; forecast data is not observed history.

Missing values remain missing through warmup and unavailable dependencies. They must not be replaced with fabricated zero values. Collection dimensions, indexes, element types and runtime allocations are bounded.

## 5. Execution and state

Historical traversal, replay and realtime evaluation share the CoreSpirit runtime. A developing bar is revisioned. The runtime must restore the previous committed snapshot before evaluating a corrected revision, keep intrabar state separate from persistent state, and commit only when the host confirms the bar. Reload/replay determinism is required for the same source, data revision and execution policy.

A bar evaluation is an atomic transaction. If an instruction, builtin, request, strategy command or visual emission fails, diagnostics may be returned, but partial outputs and mutations must not escape as a successful evaluation. Persistent collection access uses copy-on-write snapshots that preserve aliases across arrays, maps, sets and plain CoreSpirit records; typed-container and full mutation-surface differential coverage remain part of conformance testing.

## 6. Data requests

Market data is resolved by host adapters, never by direct network calls from source code. A request context is identified by canonical symbol, timeframe, field, alignment and relevant provider revision. Repeated requests are deduplicated; unique requests and result sizes are quota-limited. Samples are rejected when identity mismatches, data is stale beyond policy, timestamps are in the future, or a required confirmation boundary is not met.

Lower-timeframe requests return timestamped intrabars belonging to the parent candle. Missing fields preserve their position as missing values; filtering them would corrupt alignment. A value-only provider cannot prove parent-candle ownership and must not be treated as timestamped intrabar data.

Financial, economic, fundamental and corporate-action requests are host-limited: availability, licensing, history depth and adjustment semantics depend on configured providers.

## 7. Builtins and namespaces

The standard-library and compatibility registries are inventories, not blanket implementation claims. Every builtin should have a canonical name, overload signature, argument qualifiers, return type, warmup/history requirement, missing-value behavior, historical/realtime semantics, side effects, resource cost, diagnostic behavior and executable tests.

Status must distinguish at least: `not_implemented`, `catalog_only`, `implemented_unverified`, `partially_conformant`, `conformant`, `host_limited`, and `deprecated`. A catalog entry is not executable support. A runtime registration is not proof of semantic parity. A function is promoted to conformant only after its reference and runtime fixtures pass in the relevant execution modes.

### 7.1 Native namespace maturity

The native namespace inventory is maintained in `src/services/coreSpirit/nativeLanguageSurface.ts`. It is deliberately separate from the Pine v6 compatibility registry. Each entry records implementation files, reference/runtime tests, the evidence modes required for promotion, semantic dimensions and known gaps.

| Namespace | Current maturity | Main boundary |
|---|---|---|
| `ta` | partially conformant | Kernel coverage exists; tuple overloads and per-function cross-mode evidence remain incomplete |
| `math` | partially conformant | Deterministic numeric operations exist; the complete overload/edge-case inventory is not verified |
| `array` | partially conformant | Bounded mutation/indexing exists; generic constraints and rollback identity need more coverage |
| `matrix` | partially conformant | Bounded shape and arithmetic operations exist; advanced decompositions and numerical conditioning need more evidence |
| `map` | partially conformant | Ordered key/value operations exist; key coercion and nested reference rollback need more evidence |
| `str` | partially conformant | Core conversion/formatting operations exist; regex and time-format operations remain catalog-only |
| `color` | partially conformant | Construction/channel/gradient operations exist; complete channel and overload parity is not verified |
| `input` | catalog-only | A complete native declaration and host configuration ABI is not yet available |
| `request` | host-limited | Causal security, alignment and bounded intrabar requests exist; provider datasets and dynamic behavior remain limited |
| `time` | partially conformant | UTC/calendar/session operations exist; full timezone and exchange-calendar parity is not established |
| `syminfo` | host-limited | Instrument metadata depends on provider and instrument-master capabilities |
| `timeframe` | catalog-only | The namespace is inventoried but is not a complete executable native namespace |
| `barstate` | partially conformant | Core lifecycle state exists; some access remains behind compatibility lowering |
| `strategy` | partially conformant | Broker-neutral simulation intents exist; full position/trade feedback and broker-emulator semantics remain open |
| `log` | catalog-only | Structured source-level log dispatch and bounded retention are not complete |

The drawing namespaces `line`, `box`, `label`, `table`, `polyline` and `linefill` are catalog-only at the source API boundary. This does **not** mean Vela lacks drawing support: CoreSpirit already emits typed visual output, while Vela owns the retained scene and renderer. It means full source-level mutable drawing-reference parity has not been implemented.

### 7.2 Required semantic evidence

For every namespace and applicable stateful function, conformance fixtures must cover canonical signatures and qualifiers; warmup and first-valid-value behavior; missing-value propagation; conditional/nested-scope call identity; historical versus realtime revision parity; rollback, commit and reload determinism; and bounded resource/error behavior. The list is a test requirement, not a claim that all seven dimensions have already passed.

A namespace status is intentionally more conservative than the status of an individual builtin. Some functions can be implemented and useful while the namespace as a whole remains partially conformant or host-limited.

Function state identity is also call-site scoped. When a pure CoreSpirit function is lowered into the canonical IR, stateful calls inside its body receive a deterministic identity derived from the complete static invocation path. Two calls to the same function from different source locations therefore own separate EMA/rolling-kernel history instead of sharing the function-definition span. This is not yet a general runtime call-frame implementation: recursive functions, effectful function bodies, dynamic scope, overload resolution and per-iteration call frames remain separate language workstreams.



## 8. Visual output

CoreSpirit produces typed plots, markers, labels, lines, boxes/zones, shapes, fills, tables, backgrounds and other visual primitives through its output contract. Output identity must remain stable across incremental revisions. Vela reconciles the output into its retained scene graph and owns the object lifecycle and renderer behavior.

Pine-style drawing object IDs, full mutation parity, reference history and garbage-collection behavior are not currently claimed as conformant.

## 9. Inputs, strategies and events

Inputs are typed metadata and host configuration, not custom React code embedded in every indicator. Defaults, constraints, options, validation, persistence, migration and recomputation semantics must be explicit.

Strategies emit broker-neutral intents. The simulator owns order acceptance, fills, fees, slippage, positions, equity and the ledger. Strategy position/trade state must be fed back to the language runtime at correct bar boundaries before claiming full strategy semantic parity.

Alerts use deterministic identities and durable idempotent delivery. Per-tick alerts require a host-stamped market sequence. Replay must not deliver live notifications. Provider integrations require explicit credentials and delivery guarantees.

## 10. Resource and error contracts

Compile and execution must have limits for instruction/CPU, memory, output count, collection sizes, tensor dimensions, visual objects, request contexts and host calls. Capability checks are deny-by-default. Diagnostics must include stable codes and locations.

Runtime failures must roll back the active bar transaction. A diagnostic path must never quietly return partial outputs as though the evaluation succeeded.

## 11. Conformance acceptance

For each requirement, CI must exercise the relevant combination of:

- compilation and diagnostics;
- reference VM and optimized VM parity;
- historical warmup and missing values;
- forming/realtime revisions and confirmed-bar commit;
- replay and reload determinism;
- provider/host limitations;
- resource-boundary failures;
- workload benchmarks where the feature participates in a hot path.

The machine-readable requirement registry is intentionally conservative. A domain remains partial or host-limited until the specified evidence exists. Browser soak and bundle-budget results are release evidence; unit tests alone do not establish chart performance under a multi-chart workload.
