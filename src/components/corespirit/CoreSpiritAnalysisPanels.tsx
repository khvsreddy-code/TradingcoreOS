import { Panel } from '../components/workspace/WorkspaceModuleShell';
import type { CoreSpiritSourceInspection } from '../services/coreSpirit/sourceInspector';

export function CoreSpiritAnalysisPanels({inspection,source}:{inspection:CoreSpiritSourceInspection;source:string}){
  return <>
    <Panel title="SEMANTIC CONTRACT" subtitle="Compiler-normalized view · effects and execution cost come from the same IR graph">
      <div className="space-y-2">
        <div className="grid grid-cols-3 gap-1">
          <div className="rounded border border-[var(--tco-border)] bg-[var(--tco-surface-2)] p-2"><div className="text-[8px] text-[var(--tco-dim)]">IR</div><div className="text-[11px] font-bold text-white">{inspection.instructionCount}</div></div>
          <div className="rounded border border-[var(--tco-border)] bg-[var(--tco-surface-2)] p-2"><div className="text-[8px] text-[var(--tco-dim)]">LOOKBACK</div><div className="text-[11px] font-bold text-white">{inspection.maxLookback}</div></div>
          <div className="rounded border border-[var(--tco-border)] bg-[var(--tco-surface-2)] p-2"><div className="text-[8px] text-[var(--tco-dim)]">EFFECTS</div><div className="text-[11px] font-bold text-[#c084fc]">{inspection.effectAnnotations.filter(item=>item.effectful).length}</div></div>
        </div>
        {inspection.effectAnnotations.length?<div className="max-h-56 space-y-1 overflow-auto">
          {inspection.effectAnnotations.slice(0,30).map(annotation=><div key={annotation.sourceNodeId+':'+annotation.line+':'+annotation.column} className="rounded border border-[var(--tco-border)] bg-[var(--tco-code-bg)] px-2 py-1.5">
            <div className="flex items-center justify-between"><span className="text-[8px] font-mono text-[var(--tco-text-2)]">L{annotation.line}:{annotation.column} · {annotation.name||annotation.kind}</span><span className={'text-[8px] '+(annotation.effectful?'text-[#f59e0b]':'text-[#3b82f6]')}>{annotation.effectful?'EFFECT':'PURE'}</span></div>
            <div className="mt-0.5 text-[8px] text-[var(--tco-dim)]">cost {annotation.estimatedCost} · {annotation.latencyClass} · {annotation.stateful?'stateful':'stateless'} · {annotation.deterministic?'deterministic':'nondeterministic'} · {annotation.parallelizable?'parallel':'serial'}</div>
          </div>)}
        </div>:<div className="rounded border border-dashed border-[var(--tco-border)] p-2 text-[8px] text-[var(--tco-dim)]">No semantic nodes resolved yet.</div>}
        {inspection.normalizedSource!==source&&<details className="rounded border border-[var(--tco-border)] bg-[var(--tco-code-bg)] p-2">
          <summary className="cursor-pointer text-[8px] uppercase tracking-widest text-[var(--tco-dim)]">Normalized source</summary>
          <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap font-mono text-[8px] leading-4 text-[var(--tco-code-muted)]">{inspection.normalizedSource}</pre>
        </details>}
      </div>
    </Panel>
    <Panel title="EXECUTION PLAN" subtitle="Compiled dependency graph · fused kernels · traversal and allocation accounting">
      <div className="space-y-3">
        {inspection.executionPlanVisualization?<div className="space-y-3">
          <div className="grid grid-cols-3 gap-1">
            <div className="rounded border border-[var(--tco-border)] bg-[var(--tco-surface-2)] p-2"><div className="text-[8px] text-[var(--tco-dim)]">KERNELS</div><div className="text-[11px] font-bold text-white">{inspection.executionPlanVisualization.summary.kernelCount}</div></div>
            <div className="rounded border border-[var(--tco-border)] bg-[var(--tco-surface-2)] p-2"><div className="text-[8px] text-[var(--tco-dim)]">TRAVERSALS</div><div className="text-[11px] font-bold text-white">{inspection.executionPlanVisualization.summary.traversalCount}</div></div>
            <div className="rounded border border-[var(--tco-border)] bg-[var(--tco-surface-2)] p-2"><div className="text-[8px] text-[var(--tco-dim)]">INTERMEDIATE ARRAYS</div><div className="text-[11px] font-bold text-[#3b82f6]">{inspection.executionPlanVisualization.summary.intermediateArrays}</div></div>
          </div>
          <div className="rounded border border-[var(--tco-border)] bg-[var(--tco-code-bg)] p-2">
            <div className="mb-2 flex items-center justify-between text-[8px] font-mono uppercase tracking-widest text-[var(--tco-dim)]"><span>Dependency graph</span><span>{inspection.executionPlanVisualization.summary.strategy}</span></div>
            <pre className="max-h-56 overflow-auto whitespace-pre font-mono text-[9px] leading-4 text-[var(--tco-code-muted)]">{inspection.executionPlanVisualization.ascii||'No executable graph yet.'}</pre>
          </div>
          <div className="space-y-1">
            {inspection.executionPlanVisualization.kernels.map(kernel=><div key={kernel.id} className="rounded border border-[var(--tco-border)] bg-[var(--tco-surface-2)] p-2">
              <div className="flex items-center justify-between text-[9px]"><span className="font-semibold text-white">{kernel.label}</span><span className="text-[#3b82f6]">{kernel.status.toUpperCase()}</span></div>
              <div className="mt-1 text-[8px] text-[var(--tco-dim)]">{kernel.operationCount} operations · {kernel.traversals} traversal · {kernel.intermediateArrays} intermediate arrays</div>
              <div className="mt-1 truncate font-mono text-[8px] text-[var(--tco-code-muted)]">{kernel.operations.join(' → ')}</div>
            </div>)}
          </div>
        </div>:<div className="rounded border border-dashed border-[var(--tco-border)] p-3 text-[9px] text-[var(--tco-dim)]">Compile a valid CoreSpirit script to materialize its execution plan.</div>}
      </div>
    </Panel>
  </>;
}
