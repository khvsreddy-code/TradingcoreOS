# CoreSpirit module architecture and ABI ownership

This document maps the module, model and polyglot contracts. It distinguishes a stable interface from a deployed implementation.

## Canonical contract for new workloads

`src/services/coreSpirit/coreSpiritModuleSystem.ts` owns the canonical cross-workload module manifest and registry. Module identity is `moduleId + artifactHash`; workloads include indicator, strategy, automation, prediction, research and compute. Language and transport identify an adapter boundary, not a second execution authority. Capabilities and resource limits are declared in the manifest and checked by the host.

The module executor, artifact store, validator, sandbox, telemetry and capability-policy interfaces are host ports. Their declarations are not evidence that a concrete production service is deployed. CoreSpirit source must not receive filesystem, raw network, arbitrary process, broker credential or direct account-mutation capabilities.

## Model contract and transport

| File | Ownership | Status |
| --- | --- | --- |
| `coreSpiritModuleSystem.ts` | Cross-workload manifest identity, resource policy and registry | Canonical for new workload registration |
| `modelOrchestration.ts` | Strict semantic model manifest, schema validation, input/output checks, quotas and registry | Model-specific semantic contract |
| `modelAbi.ts` | Stable low-level Model ABI v1 tensors and host shapes | Version-pinned compatibility transport |

The strict model manifest is the semantic model contract. `coreSpiritStrictManifestToTransportManifest` deliberately lowers it to the stable Model ABI v1 transport. Do not add model semantics to the generic transport shape merely to avoid an adapter.

## Polyglot compatibility layer

`polyglotModules.ts` is a specialized deterministic tensor ABI for Python, native RPC, ONNX and WASM host adapters. It validates exact runtime pins, schemas, bounded tensors, cancellation, deadlines and response checksums. It is not a user-facing language runtime and does not grant the CoreSpirit VM direct process or network access.

The repository includes a deployable Python ML service (`ml/app/main.py`, `ml/Dockerfile`, `ml/DEPLOYMENT.md`) for authenticated `/predict` inference and restricted `/corespirit/train` XGBoost jobs. This is a model-specific ML service, not the generic package execution protocol in `pythonModuleServiceHost.ts`, which expects `/v1/modules/*` endpoints. The latter still requires a separately implemented and isolated runtime host.

A compatibility registry is not proof that a host runtime is installed, deployed, reachable or production-ready. Public capability claims must distinguish parsing, validation, execution and deployed-host availability.

## One policy authority

`coreSpiritPolicy.ts` owns versioned capability maps and resource ceilings. `sandboxPolicy.ts` and `capabilitySandbox.ts` retain their public APIs but project values from the authority. `coreSpiritModuleSystem.ts` uses its module ceilings, and `coreSpiritExecutionGovernor.ts` rejects limits that exceed them. Do not add independent maps or limits to compatibility modules.

`coreSpiritForeignModuleBridge.ts` is the host-side adapter from canonical compute/prediction/research manifests into the versioned Polyglot tensor ABI. It checks workload, exact runtime pin, deterministic/stateless restrictions, fixed-shape schemas and a no-side-effects capability allow-list before dual registration. Results are returned as named scalar or row-major tensor values. The host must supply its `maxSteps` compute budget explicitly; it is not inferred from canonical `maxCalls`, because those are different units. Input and output payload limits share a conservative byte budget unless the host supplies a lower input limit. The bridge does not install or provision a remote host and does not make the proposed `@!` source block executable.

## Maturity and release language

- `catalog_only`: discoverable in completion/docs, but a complete native execution path is not proven.
- `host_limited`: the contract exists but depends on host/provider capabilities.
- `partially_conformant`: implementation and tests exist, with documented semantic gaps.
- `conformant`: requires reference/optimized VM, historical/realtime/replay/reload and resource evidence.
- `production-ready`: requires the full staged evidence contract, not merely parsing, registration or autocomplete.

The editor and documentation maturity tables are sourced from `nativeLanguageSurface.ts`. Drawing constructors stay catalog-only until the source ABI is real; Vela remains the only drawing/rendering lifecycle owner.

## Change rules

1. Preserve CoreSpirit compiler/IR/runtime ownership and Vela rendering ownership.
2. Keep model, polyglot and module identity separate from broker execution authority.
3. Keep versioned compatibility APIs until deployed hosts have a tested migration path.
4. A manifest type, adapter class, autocomplete entry or documentation example is not proof that a feature is available.
5. Record executable, incremental, research and production evidence in the capability maturity contract.

## Execution topology

The runtime topology keeps the source language, planner, compute adapters, chart output and trading authority separate:

```mermaid
flowchart TD
  SRC[CoreSpirit Source] --> COMP[CoreSpirit Compiler]
  COMP --> IR[Canonical AST and Typed IR]
  IR --> PLAN[Execution Planner]
  PLAN --> VM[Native CoreSpirit VM]
  PLAN --> WASM[WASM Compute Worker]
  PLAN --> REG[Foreign Module Registry]
  REG --> PY[Python Runtime Host]
  REG --> ONNX[ONNX Inference Host]
  REG --> RC[Rust / C++ Runtime Host]
  REG --> JR[Julia / R Runtime Hosts]
  PY --> RESULT[Typed Module Result]
  ONNX --> RESULT
  RC --> RESULT
  JR --> RESULT
  WASM --> RESULT
  VM --> ABI[CoreSpirit Output ABI]
  RESULT --> ABI
  ABI --> VELA[Vela / TradingCoreOS]
  VELA --> RISK[Host Risk and Policy]
  RISK --> EXEC[Execution Authority]
```

### Ownership and data flow

- The compiler owns source normalization, parsing, name resolution, semantic analysis and typed IR. The execution planner chooses the eligible runtime path from the validated artifact and declared capabilities.
- The native CoreSpirit VM executes native instructions. It does not become a Python, Rust or C++ interpreter.
- The WASM worker is a bounded compute target. A language compiled to WASM can use that path only when its artifact, imports, fuel/memory ceilings and output schema satisfy the worker contract.
- The Foreign Module Registry resolves immutable module identities and declared ABI/runtime versions. A registry entry is metadata and routing information; it is not proof that the corresponding remote service is deployed.
- Python, ONNX and native runtime hosts receive typed, bounded inputs and return typed, bounded results. Research/training belongs in queued jobs, not the chart's per-candle execution path. Chart-time inference must be immutable, pinned, deadline-bounded and deterministic under the selected host contract.
- Typed module results and native VM outputs converge through the CoreSpirit Output ABI. Vela remains the owner of retained chart scenes and rendering. Vela does not run indicators or foreign code itself.
- TradingCoreOS host risk/policy remains between chart outputs/order intents and execution authority. Foreign code cannot receive broker credentials, bypass risk policy, or submit orders directly.

### Proposed embedded foreign-language source blocks

The following is a proposed authoring surface, not executable CoreSpirit syntax today:

```corescript
edition@1.2

@! use python as RegimeModel
# Python source is edited and packaged in an isolated module.
# Inputs, outputs, package pins and capabilities live in its manifest.
@! end

let features = dataset(
    returns = returns(close),
    volatility = ta.atr(14),
    momentum = ta.rsi(close, 14)
)
let regime = RegimeModel.predict(features)
show line(regime)
```

The `@!` block requires a dedicated source-isolation grammar, embedded editor support, AST/module binding, immutable artifact packaging, host availability checks and typed result integration. It must not pass arbitrary Python text to the chart VM. Until these paths exist, the feature registry reports embedded Python blocks and arbitrary Python user code as planned.

### Foreign-host rollout and readiness

| Runtime | Existing repository foundation | Public readiness |
| --- | --- | --- |
| Python | Remote service adapter, package pinning and typed tensor ABI | Requires a deployed isolated Python service; general embedded code is planned |
| WASM | Compute backend and bounded ABI | Host/worker constrained; user-module publishing and deployment need integration evidence |
| ONNX | Typed inference ABI and model contracts | Requires a configured inference host and pinned artifact |
| Rust / C++ | Native-RPC adapter contracts | Requires an isolated runtime host |
| Julia / R | Polyglot ABI compatibility | Requires isolated runtime hosts; not available as general user features |

Never infer runtime availability from a language name in a manifest, an adapter class, autocomplete or documentation. Availability requires a provisioned host, end-to-end ABI tests, cancellation and resource enforcement, output validation, and monitoring evidence.
