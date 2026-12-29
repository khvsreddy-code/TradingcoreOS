import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, CheckCircle2, Code2, Copy, ExternalLink, Layers3, ShieldCheck, Terminal, Zap } from 'lucide-react';
import { WorkspaceModuleShell, ModuleHeader, Panel, type WorkspaceRoute } from '../components/workspace/WorkspaceModuleShell';
import { CORE_SPIRIT_DRAWING_NAMESPACE_REQUIREMENTS } from '../services/coreSpirit/nativeLanguageSurface';
import { CORE_SPIRIT_EDITOR_FEATURE_REGISTRY, coreSpiritAvailabilityLabel } from '../services/coreSpirit/coreSpiritFeatureRegistry';
import { CORE_SPIRIT_BEGINNER_STARTER as indicatorExample, CORE_SPIRIT_LEVEL_STARTERS } from '../services/coreSpirit/coreSpiritStarterTemplates';

const sections = [
  ['overview','Overview'],['concepts','Six concepts'],['indicator','Build an indicator'],['data','Data + LET'],['when','WHEN'],['show','SHOW'],['model','MODEL'],['automate','AUTOMATE'],['types','Types'],['foreign','Foreign modules'],['ui','Inputs & settings'],['limits','What is live today']
] as const;

const probabilityExample = `model Regime {
    inputs:
        close: series<number>
        volume: series<number>
    outputs:
        probability: number
}

show Regime`;

const automationExample = CORE_SPIRIT_LEVEL_STARTERS.system;
const DOC_SEARCH_KEY = 'tradingcore:palette:docs-query:v1';
const DOC_SECTION_KEYWORDS: Record<string,string> = {
  overview:'language compiler deterministic runtime introduction basics',
  concepts:'data let when show model automate declarations',
  indicator:'indicator script ema sma line signal plotting development',
  data:'ohlcv candles open high low close volume series timeframe',
  when:'conditions guards cross above below events control flow',
  show:'plot line signal visual output markers rendering',
  model:'machine learning inference model inputs outputs artifacts',
  automate:'automation events orders intent broker risk triggers',
  types:'int float number boolean string null series typing',
  foreign:'python wasm onnx modules polyglot compute runtime',
  ui:'inputs settings parameters controls configuration persistence',
  limits:'feature availability maturity supported unsupported limitations',
};
function readInitialDocsQuery():string {
  try {
    const value=sessionStorage.getItem(DOC_SEARCH_KEY)||'';
    sessionStorage.removeItem(DOC_SEARCH_KEY);
    return value;
  } catch { return ''; }
}
function Code({ children }: { children: string }) {
  const [copied, setCopied] = useState(false);
  return <div className="relative overflow-hidden rounded-xl border border-[var(--tco-border)] bg-[var(--tco-surface-2)]"><button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(children);setCopied(true);window.setTimeout(()=>setCopied(false),1200);}catch{}}} className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md border border-[var(--tco-border)] bg-[var(--tco-surface-3)] px-2 py-1 text-[8px] font-mono text-[var(--tco-muted)] hover:text-white">{copied?<CheckCircle2 className="h-3 w-3"/>:<Copy className="h-3 w-3"/>}{copied?'COPIED':'COPY'}</button><pre className="overflow-x-auto p-4 pr-20 text-[11px] leading-6 text-[var(--tco-code-text)]"><code>{children}</code></pre></div>;
}

function DocSection({ id, title, children }: { id:string; title:string; children:React.ReactNode }) {
  return <section id={id} className="scroll-mt-24 space-y-3"><div className="text-[10px] font-mono uppercase tracking-[.2em] text-[#3b82f6]">CoreSpirit / {id}</div><h2 className="text-2xl font-bold tracking-tight text-[var(--tco-heading)]">{title}</h2>{children}</section>;
}

export function CoreSpiritDocsPage({ onNavigate, onBackToLanding, onBroker }: { onNavigate:(path:WorkspaceRoute)=>void; onBackToLanding:()=>void; onBroker?:()=>void }) {
  const [active, setActive] = useState('overview');
  const [query,setQuery] = useState(readInitialDocsQuery);
  const searchInput = useRef<HTMLInputElement|null>(null);
  const activeLabel = useMemo(() => sections.find(([id]) => id===active)?.[1] ?? 'Overview', [active]);
  const visibleSections = useMemo(() => {
    const q=query.trim().toLowerCase();
    if(!q)return sections;
    return sections.filter(([id,label]) => (id+' '+label+' '+(DOC_SECTION_KEYWORDS[id]||'')).toLowerCase().includes(q));
  },[query]);
  const scrollTo = (id:string) => { setActive(id); document.getElementById(id)?.scrollIntoView({ behavior:'smooth', block:'start' }); };
  useEffect(()=>{
    const onSearch=(event:Event)=>{
      const value=(event as CustomEvent<string>).detail;
      if(typeof value==='string')setQuery(value);
    };
    window.addEventListener('tco:docs:search',onSearch);
    return ()=>window.removeEventListener('tco:docs:search',onSearch);
  },[]);
  useEffect(()=>{
    if(!query)return;
    const frame=window.requestAnimationFrame(()=>searchInput.current?.focus());
    return ()=>window.cancelAnimationFrame(frame);
  },[query]);
  return <WorkspaceModuleShell active="/corespirit/docs" onNavigate={onNavigate} onBackToLanding={onBackToLanding} onBroker={onBroker}>
    <ModuleHeader eyebrow="CoreSpirit Scripting" title="Language & Scripting Docs" description="The practical reference for writing indicators, data transforms, models, visuals and automations with the same compact CoreSpirit surface." action={<button type="button" onClick={()=>onNavigate('/corespirit')} className="inline-flex items-center gap-2 rounded-lg border border-[#3b82f6]/30 bg-[#3b82f6]/10 px-3 py-2 text-[10px] font-mono font-bold text-[#3b82f6]"><Code2 className="h-4 w-4"/> OPEN EDITOR</button>} />
    <div className="grid min-h-0 gap-5 p-4 md:grid-cols-[220px_1fr] md:p-8">
      <aside className="md:sticky md:top-[86px] md:h-[calc(100vh-110px)]"><div className="rounded-xl border border-[var(--tco-border)] bg-[var(--tco-surface)] p-2"><label className="block px-2 pt-2 text-[10px] font-semibold text-[var(--tco-muted)]" htmlFor="corespirit-doc-search">Search documentation</label><input ref={searchInput} id="corespirit-doc-search" type="search" aria-label="Search CoreSpirit documentation" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Try: Python, signals, EMA…" className="mt-2 min-h-10 w-full rounded-lg border border-[var(--tco-border)] bg-[var(--tco-surface-2)] px-3 text-sm text-[var(--tco-text)] outline-none transition-colors placeholder:text-[var(--tco-dim)] focus:border-[#3b82f6]/60 focus-visible:ring-2 focus-visible:ring-[#3b82f6]/30"/><div className="flex items-center justify-between gap-2 px-2 py-3 text-[9px] font-mono uppercase tracking-widest text-[var(--tco-dim)]"><span>{activeLabel}</span><span>{visibleSections.length}/{sections.length}</span></div>{visibleSections.map(([id,label])=><button key={id} type="button" onClick={()=>scrollTo(id)} className={`w-full rounded-lg px-3 py-2.5 text-left text-[12px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#3b82f6] ${active===id?'bg-[#3b82f6]/10 text-[#3b82f6]':'text-[var(--tco-muted)] hover:bg-[var(--tco-hover)] hover:text-white'}`}>{label}</button>)}{!visibleSections.length&&<div className="px-3 py-4 text-xs text-[var(--tco-muted)]">No matching topics. Try “series”, “model” or “Python”.</div>}</div></aside>
      <main className="max-w-4xl space-y-12 pb-16">
        <DocSection id="overview" title="What CoreSpirit is"><p className="text-sm leading-7 text-[var(--tco-muted)]">CoreSpirit is TradingCoreOS's deterministic scripting language. Beginner, Trader, Quant and System are authoring views over one lexer, parser, semantic analyzer, typed IR and runtime. The Beginner starter uses edition@1.2 let/when/show syntax directly; changing view changes guidance and examples, never the language or execution permissions.</p><div className="grid gap-3 sm:grid-cols-3"><div className="rounded-xl border border-[var(--tco-border)] bg-[var(--tco-surface)] p-4"><Terminal className="h-4 w-4 text-[#3b82f6]"/><div className="mt-3 text-xs font-bold">Simple surface</div><div className="mt-1 text-[10px] leading-5 text-[var(--tco-dim)]">DATA · LET · WHEN · SHOW · MODEL · AUTOMATE</div></div><div className="rounded-xl border border-[var(--tco-border)] bg-[var(--tco-surface)] p-4"><Layers3 className="h-4 w-4 text-[#c084fc]"/><div className="mt-3 text-xs font-bold">Composable graph</div><div className="mt-1 text-[10px] leading-5 text-[var(--tco-dim)]">Values and outputs converge into one semantic/execution graph.</div></div><div className="rounded-xl border border-[var(--tco-border)] bg-[var(--tco-surface)] p-4"><ShieldCheck className="h-4 w-4 text-[#60a5fa]"/><div className="mt-3 text-xs font-bold">Safe boundary</div><div className="mt-1 text-[10px] leading-5 text-[var(--tco-dim)]">The VM does not own broker credentials, network or DOM access.</div></div></div></DocSection>
        <DocSection id="concepts" title="The six concepts"><div className="overflow-x-auto rounded-xl border border-[var(--tco-border)] bg-[var(--tco-surface)]"><table className="w-full text-left text-[10px]"><thead className="border-b border-[var(--tco-border)] text-[var(--tco-dim)]"><tr><th className="px-4 py-3">Concept</th><th className="px-4 py-3">Use it for</th></tr></thead><tbody className="divide-y divide-[#222636]">{[['DATA','Read market/context inputs'],['LET','Create values, series and derived features'],['WHEN','Conditions and event guards'],['SHOW','Project values into visuals'],['MODEL','Declare host-bound model inputs/outputs'],['AUTOMATE','Turn events/conditions into order intent or external actions']].map(([a,b])=><tr key={a}><td className="px-4 py-3 font-mono font-bold text-[#3b82f6]">{a}</td><td className="px-4 py-3 text-[var(--tco-muted)]">{b}</td></tr>)}</tbody></table></div></DocSection>
        <DocSection id="indicator" title="Build an indicator"><p className="text-sm leading-7 text-[var(--tco-muted)]">Start with market data, assignments, a condition and output. No indicator wrapper or separate beginner compiler is required. This exact source is the editor's default:</p><Code>{indicatorExample}</Code><div className="grid gap-3 sm:grid-cols-2"><Panel title="1 · Declare"><p className="text-[10px] leading-5 text-[var(--tco-muted)]">Read the built-in market series and bind a named result with let. User-configurable declarations remain catalog-only; see Inputs & settings.</p></Panel><Panel title="2 · Compute"><p className="text-[10px] leading-5 text-[var(--tco-muted)]">Use DATA values plus LET bindings and standard functions such as ema, sma, highest, lowest, stdev, vwap and crossover.</p></Panel><Panel title="3 · Show"><p className="text-[10px] leading-5 text-[var(--tco-muted)]">Use show line(value) for a series and show signal("BUY") for a signal fact. Both lower into the existing output ABI; Vela remains the renderer.</p></Panel><Panel title="4 · Signal"><p className="text-[10px] leading-5 text-[var(--tco-muted)]">Emit deterministic signal facts; broker execution remains outside the VM.</p></Panel></div></DocSection>
        <DocSection id="data" title="DATA + LET"><p className="text-sm leading-7 text-[var(--tco-muted)]">Built-in market series include open, high, low, close, volume and time. Additional symbol, timeframe, footprint and depth requests depend on host/provider coverage and are not universally available.</p><Code>{`let price = close
let range = high - low
let upper = ta.highest(high, 20)
let participation = volume / max(ta.sma(volume, 20), 1)
show line(upper)`}</Code></DocSection>
        <DocSection id="when" title="WHEN"><p className="text-sm leading-7 text-[var(--tco-muted)]">when condition: introduces an indented block. It lowers into the same conditional AST and typed IR as the brace form.</p><Code>{`let trend = ta.ema(close, 20)

when close > trend:
    show line(close)

when close crossesAbove trend:
    show signal("TREND_UP")`}</Code></DocSection>
        <DocSection id="show" title="SHOW"><p className="text-sm leading-7 text-[var(--tco-muted)]">Use show line(value) for series and show signal("BUY") for signal markers. These are surface forms over the same output ABI, not a second renderer.</p><Code>{`let fast = ta.ema(close, 9)
let slow = ta.ema(close, 21)
show line(fast)
show line(slow)`}</Code></DocSection>
        <DocSection id="model" title="MODEL"><p className="text-sm leading-7 text-[var(--tco-muted)]">MODEL describes typed model intent and host bindings. The production VM does not invent a second Python/ML runtime.</p><Code>{probabilityExample}</Code><div className="rounded-xl border border-[var(--tco-border)] bg-[var(--tco-surface)] p-4 text-[10px] leading-5 text-[var(--tco-muted)]">The strict model manifest and transport contracts are present. Actual inference depends on a configured, deployed host adapter, model registry, quotas and transport; a language label alone does not mean that runtime is ready.</div></DocSection>
        <DocSection id="automate" title="AUTOMATE"><p className="text-sm leading-7 text-[var(--tco-muted)]">System-level event handlers declare required host capabilities and emit host-routed events. They do not receive broker credentials or independently submit orders; risk, authorization and broker execution remain host-owned. The Studio routes typed trigger events and conditions through the same automation evaluator. A trigger setting is not an event producer: schedule timers, broker fill subscriptions and authenticated webhook ingress still need dedicated server-side adapters.</p><Code>{automationExample}</Code><div className="rounded-xl border border-[var(--tco-border)] bg-[var(--tco-surface)] p-3 text-[10px] leading-5 text-[var(--tco-muted)]">The proposed <code>automate "NIFTY Breakout": on confirmed_bar when ...</code> syntax is illustrative, not executable CoreSpirit source. Do not paste it into the editor expecting the language to run it. The current supported System source surface is the example above; visual trigger settings are stored separately in the Automation Studio rule record.</div></DocSection>
        <DocSection id="types" title="Types"><p className="text-sm leading-7 text-[var(--tco-muted)]">The language foundation currently defines scalar types int, float, number, boolean, string and null, plus <code>series&lt;int&gt;</code>, <code>series&lt;float&gt;</code>, <code>series&lt;number&gt;</code>, <code>series&lt;boolean&gt;</code> and <code>series&lt;string&gt;</code>.</p><Code>{`let x: number = 10\nlet enabled: boolean = true\nlet prices: series<number> = close`}</Code></DocSection>
        <DocSection id="foreign" title="Foreign compute modules">
  <p className="text-sm leading-7 text-[var(--tco-muted)]">CoreSpirit remains the orchestration language. Python, WASM, ONNX and native runtime integrations are separate compute hosts reached through typed, content-addressed module contracts. Their results return through the shared module/output boundary; they do not execute inside the chart VM and never receive broker credentials.</p>
  <Code>{`// Proposed source-isolation syntax — PLANNED, not executable yet
@! use python as RegimeModel
# Python module source is edited and packaged separately.
# Exports and tensor schemas are declared in the module manifest.
@! end

// Intended consumer experience after host/AST integration:
let features = dataset(
    returns = returns(close),
    volatility = ta.atr(14),
    momentum = ta.rsi(close, 14)
)
let regime = RegimeModel.predict(features)
show line(regime)`}</Code>
  <div className="rounded-xl border border-[var(--tco-border)] bg-[var(--tco-surface)] p-4 text-[10px] leading-5 text-[var(--tco-muted)]">The repository includes a deployable, authenticated Python ML service in ml/app/main.py. It supports pinned model inference through /predict and a restricted CoreSpirit XGBoost training endpoint through /corespirit/train; the TypeScript job path submits training through the existing background-job system. This is not the generic package execution host expected by pythonModuleServiceHost.ts at /v1/modules/*, and that isolated arbitrary-module runner is not implemented here. General-purpose embedded Python blocks and source-level AST bindings therefore remain planned. Research/training belongs in queued jobs; only immutable, bounded inference should run on a chart path.</div>
</DocSection>
<DocSection id="ui" title="Language-driven UI"><p className="text-sm leading-7 text-[var(--tco-muted)]">The native input namespace is currently catalog-only. A complete grouped, persisted and migratable settings ABI is not available yet; host UI integrations must not imply otherwise.</p><p className="text-[10px] leading-5 text-[var(--tco-dim)]">Use the editor's maturity panel for the verified status and remaining host requirements. No native interactive-panel code sample is advertised here until the declaration ABI and persistence contract are complete.</p></DocSection>
        <DocSection id="limits" title="Verified capability maturity">
  <p className="text-sm leading-6 text-[var(--tco-muted)]">These statuses are projected from the language, requirement, namespace and builtin evidence registries. The same derived availability data drives editor completions; a catalog entry, parser declaration or host interface alone is not an executable feature.</p>
  <div className="grid gap-2 sm:grid-cols-2">
    {CORE_SPIRIT_EDITOR_FEATURE_REGISTRY
      .filter(item=>item.kind==='language'||item.kind==='namespace'||item.kind==='foreign-runtime')
      .map(item=>(
        <article key={item.id} className="flex items-start justify-between gap-3 rounded-lg border border-[var(--tco-border)] p-3">
          <div className="min-w-0">
            <div className="text-[10px] font-semibold">{item.label}</div>
            <div className="mt-1 text-[9px] leading-4 text-[var(--tco-dim)]">{item.summary}</div>
          </div>
          <span className="shrink-0 rounded border border-[var(--tco-border)] px-2 py-1 text-[8px] font-mono">{coreSpiritAvailabilityLabel(item.availability)}</span>
        </article>
      ))}
  </div>
  <div className="rounded-xl border border-[var(--tco-border)] bg-[var(--tco-surface)] p-3 text-[9px] leading-4 text-[var(--tco-dim)]">
    Drawing constructors ({CORE_SPIRIT_DRAWING_NAMESPACE_REQUIREMENTS.map(item=>item.namespace).join(", ")}) remain catalog-only in the native source ABI. Vela alone owns retained drawing identity, updates, deletion, limits, layering and rendering.
  </div>
</DocSection>
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--tco-border)] pt-5"><button type="button" onClick={()=>onNavigate('/corespirit')} className="inline-flex items-center gap-2 rounded-lg bg-[#3b82f6] px-3 py-2 text-[10px] font-bold text-black"><Code2 className="h-4 w-4"/> GO TO EDITOR</button><a href="/corespirit" className="inline-flex items-center gap-2 rounded-lg border border-[var(--tco-border)] px-3 py-2 text-[10px] font-mono text-[var(--tco-muted)] hover:text-white"><ExternalLink className="h-4 w-4"/> OPEN DOCS PAGE</a></div>
      </main>
    </div>
  </WorkspaceModuleShell>;
}
