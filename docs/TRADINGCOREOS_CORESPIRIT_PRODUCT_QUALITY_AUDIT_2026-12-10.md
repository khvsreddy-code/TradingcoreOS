# TradingCoreOS and CoreSpirit product quality audit

**Audit date:** 2026-12-10  
**Reviewed branch and revision:** `main`, `8ab1ee05f28b9d9c3d792d0bcdd9d529737dc9c4`  
**Method:** enumerated the repository snapshot (1,598 files), mapped every registered top-level route, inspected route/auth ownership, page/chrome composition sizes, CoreSpirit language maturity registries/specifications, chart visual ABI, SMC acceptance notes, CI and the Vercel deployment logs. This is a broad static audit, not a line-by-line review of all 1,598 files, nor a completed live authenticated browser/visual test. The latest main deployment did not reach a runnable site.

## Executive assessment

TradingCoreOS has a real foundation: React owns routes and auth, Vela owns chart rendering, CoreSpirit emits typed artifacts, and the language has parsing, semantic analysis, IR, optimization, VMs, workers, kernels and a chart output path. The main weakness is the gap between that foundation and an evidenced product. Several language capabilities are partial, host-limited or catalog-only; the visual language lacks a complete native style/input/drawing API; the production deployment is blocked; and representative authenticated browser evidence has not yet been collected.

The highest leverage is to close correctness and evidence gaps before adding more names to registries. For indicators, the competitive opportunity is an authoring-to-rendering system where sophisticated visual encodings are easy to discover, compose, inspect and tune. The rendering engine is already Vela; CoreSpirit should declare semantic visual layers and Vela should keep ownership of scene identity and pixels.

## Release blockers

### P0 — Production deployment is blocked by container registry capacity

The Vercel production deployment for this revision failed while publishing the `realtimegatewayfresh` image: the project container registry reported that it had reached the maximum allowed number of images. This is the current observed cause in the [deployment build log](https://vercel.com/khvsreddy-codes-projects/tradingcoreos/339wFzByaZDyc1kaoNepcW8HpLvZ).

**Fix:** review which image tags are still required for the active deployment and rollback window, then apply a retention policy or remove verified obsolete images in the Vercel Container Registry. Consider publishing the gateway image through a separate, controlled service pipeline instead of rebuilding a new image on every web-only commit. Retry deployment only after registry capacity is available, then confirm the production alias points at a READY deployment for the target commit. Do not treat GitHub CI success as production availability.

### P0 — Browser evidence depends on live configuration and credentials

The authenticated browser job is gated by `TCO_BROWSER_PERF_ENABLED`, a deployed `TCO_BROWSER_BASE_URL`, and dedicated Supabase test-account secrets. The route, CoreSpirit, and 1/4/8 layout suites produce no measurements when this gate is off or login fails. Maintain a confirmed test account with only the access needed to load the research workspace; capture its auth setup result without persisting session credentials.

**Acceptance:** job runs on the target commit; manifest records commit/browser/environment/viewport; login is confirmed; route screenshots and diffs, CoreSpirit compile/failure-preservation results, first-plot and warm-compile timings, worker latency, frame pacing, heap and the 1/4/8 matrix are uploaded. Unknown or missing telemetry is a failure to measure, never a zero.

### P0 — Re-measure and enforce route-specific bundle budgets

The historical Phase 0 report measured the chart's initial static graph at 663 KB gzip against a 650 KB hard ceiling and identified a dynamic artifact-cache import defeated by static consumers. These are historical measurements from the audited revision in that report, not a current measurement for `8ab1ee0`. Re-run the current build and inspect the generated manifest before changing any budget.

**Fix:** move authoring, cache, research and model code behind verified async boundaries; inspect emitted chunk imports rather than source-level `import()` declarations; preserve the no-compiler-on-initial-chart assertion in the browser job. Add route budgets for landing, dashboard, live terminal and full editor, and reject regressions against emitted gzip size.

## Web, workspace and chart findings

The route map in `src/routing/appRoutes.ts` contains dashboard, live, CoreSpirit IDE/docs, indicators, models, predictions, automations, portfolio, news and profile. Public entry routes include landing, login, legal pages, broker authorization/callback, and indicator/script exploration.

| Priority | Finding | Fix and evidence |
|---|---|---|
| P1 | The full CoreSpirit editor is about 132 KB of source; `FullWorkspaceView.tsx` is about 76 KB and the chart dock about 53 KB. | Split IDE areas into lazy panels (editor, settings, inspector, copilot/research, publishing) with narrow typed props. Extract chart overlays and terminal panels by capability. Keep only editor/compiler code in the editor chunk and only chart-critical code in the live route. Track emitted chunk budgets after each split. |
| P1 | Main's production build currently fails before a new website can be inspected; recent main deployments hit the registry cap. | Resolve the P0 deploy issue, then run the actual 1440, 1024/768 and 390 px route suite against the resulting build. Record captures and browser console/network failures. Until then visual claims refer to source inspection, not live screenshots. |
| P1 | Multi-chart / market behavior is gated and cannot be claimed stable from unit contracts or a green TypeScript check. | Run 1, 4 and 8 charts with live/replay data; measure first plot, worker queue/compute/patch/render p50/p95, RAF gaps, long tasks, heap trend and recovery after a chart is removed. Verify resize, hidden tab, stale data, reconnect and slow history provider states. |
| P1 | History/lookback behavior still keeps a large complete analysis window because arbitrary script lookbacks are not registered with the data plane. | Expose required lookback from every attached builtin and CoreSpirit artifact, compute `max(viewport + warmup, requiredLookback)`, and fixture-compare against full-history replay before reducing loaded data. |
| P2 | The web surface has many separate modules but shared product hierarchy can still drift between public, workspace, live terminal and editor experiences. | Define one token layer for typography, spacing, surfaces, focus, status and density. Keep the terminal graphite and market-semantic colors; let research/editor routes use a related quieter accent. Review empty/loading/stale/disconnected/error states and keyboard paths at each route. |
| P2 | The error boundary surfaced raw exception messages to end users. | Fixed in this audit: user-facing copy is now generic; the exception remains in developer console output. Keep internal URLs, stack traces and provider detail out of visible error states. |

## CoreSpirit maturity: current strengths and real gaps

The canonical language and native registries are more candid than the editor roadmap was. The IDE now displays capability status from this evidence rather than marking broad bundles “ACTIVE”; this status panel was updated in this audit.

| Area | Repository evidence | What must be completed |
|---|---|---|
| Language core | One native compiler/AST/IR/VM path exists; function calls are only partially generalized. | Complete scoped functions, recursion/effects, tuples/destructuring, generic constraints, nominal types, module imports/exports and recoverable error handling in compatible language editions. For each feature prove parse, diagnostics, typed IR, both VM tiers, rollback and replay. |
| Builtins and types | `ta`, `math`, `array`, `matrix`, `map`, `str`, `color`, time, strategy and bar state are marked partial; `input` and `log` remain catalog-only; data requests are host-limited. | Make the native manifest the sole source for compiler, completions, docs, status and tests. Hide unsupported completions or visibly mark them planned. Add per-builtin edge, warmup, missing-value, forming-bar and replay fixtures. |
| Temporal correctness | Confirmed/developing, replay, source revision and transactional rules are specified. Multi-symbol/timeframe behavior still has open gaps/lookahead/session/lower-timeframe cases. | Add deterministic source-boundary fixtures for gaps, no-lookahead, DST/session transitions, late/corrected events, incomplete lower-timeframe bars and live-vs-replay final output. Reject ambiguous inputs with stable diagnostics. |
| Visual source API | Typed output and a renderer-neutral Vela ABI support several visual object kinds. The native language registry still marks the drawing namespaces catalog-only/partial; full mutable object references, setters, deletion and lifecycle are not promised. | Implement a versioned visual API with stable script/call-site/object identity, coordinate types, pane and scale declarations, z-order groups, layer visibility, plot references, line/box/polygon/table mutation, deterministic deletion and quota limits. Prove exact timestamp/price coordinates and correction/replay identity; never add a second renderer. |
| Inputs and interaction | Settings schemas are present, but a complete native input declaration/host configuration ABI is not. | Add stable input IDs, typed widgets, options/range/step/validation, groups/inline layout, tooltips, chart-confirmed price/time picks, persistence/migration, accessibility labels, and recompute semantics. Settings edits should patch only dependent graph nodes when semantics allow. |
| Strategies | Simulation-only intents and a ledger exist; complete strategy semantics remain partial. | Close position/trade feedback timing, pyramiding, OCA, margin, order sequencing, partial fills, currency, costs and lower-timeframe ambiguity with independent fill-model fixtures. Preserve strict separation from broker authority. |
| Polyglot | Python and other runtime adapters have a typed/content-addressed ABI; adapters alone do not install runtimes. | Deploy each runtime in isolated, versioned workers with dependency hashes, no ambient credentials/network, memory/fuel/time budgets, cancellation, idempotent retries and validated outputs. Begin with Python, then one runtime at a time; never execute foreign source in the chart VM. |
| Pine independence | Native CoreSpirit is being built, but current specs still record active compatibility dependencies in compiler, semantic, runtime and editor-related paths. | Move adapters to a migration package outside native compilation; replace each consumer with native APIs; run semantic behavior fixtures; only then remove a consumer. Keep Pine code out of the native path and use public documentation as an observable-behavior checklist. |

The CoreSpirit capability-status panel is intentionally honest: “Partial” means a useful path exists but its end-to-end contract remains incomplete; “Host required” means the ABI/client exists but the isolated execution service is not proven live.

## How CoreSpirit can surpass peers in visual authoring

A visual language is judged by whether authors can express, tune and understand useful graphics—not by the number of drawing function names. Public script-language docs show the expected capability space: [plot families and display controls](https://www.tradingview.com/pine-script-docs/visuals/plots/), [visual and drawing object types](https://www.tradingview.com/pine-script-docs/visuals/overview/), [tables](https://www.tradingview.com/pine-script-docs/visuals/tables/), and [grouped/typed inputs](https://www.tradingview.com/pine-script-docs/concepts/inputs/). Use those for behavior coverage; implement CoreSpirit's own grammar and semantics.

Build the visual stack in this order:

1. **Semantic layers:** one script declares named layers such as trend, volatility, liquidity, levels, events and context. Each layer owns its pane/overlay target, scale, visibility, display window, z-group and legend metadata.
2. **Composable styles:** typed color ramps, alpha, line/marker patterns, area/column/histogram/step plots, confidence bands, fills between plot references, candle coloring, backgrounds, lines, boxes, polygons and fixed-position tables. Provide light/dark and color-blind-safe palettes with readable contrast.
3. **Live visual controls:** settings generated from the native input schema—presets first, expert controls on demand—with safe defaults, inline previews, reset-to-preset, persistence and hot recompute.
4. **High-information indicator examples:** ship a small, beautifully art-directed set with source, data assumptions, and exact replay fixtures: volatility-regime ribbon, anchored VWAP/volume profile, liquidity and imbalance map, multi-timeframe trend matrix, and confidence/forecast cone. These are designs to implement and validate, not current language promises.
5. **Visual inspector:** hover a chart mark to see its source layer, formula, input state, timestamp/price anchor, source revision and causality status. Clicking a visual focuses its source and settings. Keep all renderer ownership in Vela.
6. **Performance controls:** object-count budgets, level-of-detail/aggregation for dense profiles, pixel-aligned batching, incremental layer diffs and responsive reduction for 8-chart layouts. Degrade density before dropping critical market meaning.
7. **Visual acceptance lab:** fixed datasets, exact coordinates, stable identities, golden screenshots by browser/viewport/theme/layout, reviewed changes, keyboard-only settings tests and recorded first-render/frame/heap metrics.

This makes the friendly path visual-first (choose a known-good recipe, tune safe inputs, inspect why it drew) and the powerful path compositional (typed values, temporal semantics, reusable modules and bounded custom models).

| P1 | Prediction Center selected planned trained models by default; local inference returned no result for them, then silently substituted a heuristic while retaining the selected model ID for the saved run. | Fixed: local research selection is now stored separately, server-only entries are disabled, active-result lookup has no cross-model fallback, and model cards identify untrained heuristics. Chart overlays remain on their artifact-only path. |

## System-wide quality gates

1. Every route has a direct-link, refresh, loading, empty, error and unauthenticated/authenticated acceptance case.
2. The chart suite proves symbol/timeframe, resize, pan/zoom, 1/4/8 layout, drawing identity and visible-stale/reconnecting state.
3. CoreSpirit features are promoted only from tested maturity states—not from parser support, type declarations, catalog entries or roadmap labels.
4. UI screenshots are compared against reviewed baselines with browser, OS, scale factor, route, theme and viewport metadata.
5. Performance reports contain actual samples and confidence context; no invented GPU, memory or worker zeros.
6. Production deployment is READY and the live alias is pinned to the reviewed commit.

## Changes made in this audit

- Replaced inaccurate “ACTIVE” CoreSpirit IDE roadmap claims with specific Available/Partial/Host required maturity cards tied to the native language contract.
- Removed raw route exception messages from the user-facing error boundary while retaining console diagnostics.
- Isolated Prediction Center's local research choices from shared chart-model preferences and removed the silent fallback that could associate a heuristic result with a trained-model ID.
- Updated the SMC editor note to describe the shared Monaco/model path and its textarea fallback accurately.
- Added this product/technical audit with a phased visual-language and quality plan.
- Fixed the CoreSpirit dock Run-button JSX syntax error found by CI, and aligned the chart-store and authenticated browser-layout contracts with the current store ownership and the configured 1/4/8 layout matrix.

## Explicit limits of this audit

No live UI screenshot or authenticated workspace session was available because the production deployment for the audited revision failed before it could serve the new build. The report does not claim that every source file has received a line-by-line review, that Pine compatibility has been removed, or that catalogued visual/input/strategy features are fully executable. The next complete pass should run after deployment recovery and inspect the actual rendered routes and chart outputs.
