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

`polyglotModules.ts` is a specialized deterministic tensor ABI for Python, native RPC, ONNX and WASM host adapters. It validates exact runtime pins, schemas, bounded tensors, cancellation, deadlines and response checksums. It is not a user-facing language runtime and does not grant the CoreSpirit VM direct process or network access. Existing deployments can retain this ABI while a tested migration path is prepared.

A compatibility registry is not proof that a host runtime is installed, deployed, reachable or production-ready. Public capability claims must distinguish parsing, validation, execution and deployed-host availability.

## One policy authority

`coreSpiritPolicy.ts` owns versioned capability maps and resource ceilings. `sandboxPolicy.ts` and `capabilitySandbox.ts` retain their public APIs but project values from the authority. `coreSpiritModuleSystem.ts` uses its module ceilings, and `coreSpiritExecutionGovernor.ts` rejects limits that exceed them. Do not add independent maps or limits to compatibility modules.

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
