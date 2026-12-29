import type {
  ChangeEventHandler,
  KeyboardEventHandler,
  MouseEvent,
  MouseEventHandler,
  RefObject,
  UIEventHandler,
} from 'react';
import { Panel } from '../workspace/WorkspaceModuleShell';

export type CoreSpiritCompletionItemView = Readonly<{
  label:string;
  kind:string;
  detail?:string;
}>;

type Props = {
  lines:readonly number[];
  highlighted:readonly string[];
  source:string;
  editorRef:RefObject<HTMLTextAreaElement|null>;
  highlightRef:RefObject<HTMLPreElement|null>;
  monacoRef:RefObject<HTMLDivElement|null>;
  useMonaco:boolean;
  monacoStatus:'loading'|'ready'|'fallback';
  showCompletions:boolean;
  completionItems:readonly CoreSpiritCompletionItemView[];
  completionIndex:number;
  onChange:ChangeEventHandler<HTMLTextAreaElement>;
  onKeyDown:KeyboardEventHandler<HTMLTextAreaElement>;
  onKeyUp:KeyboardEventHandler<HTMLTextAreaElement>;
  onClick:MouseEventHandler<HTMLTextAreaElement>;
  onScroll:UIEventHandler<HTMLTextAreaElement>;
  onCompletionMouseDown:(event:MouseEvent<HTMLButtonElement>,item:CoreSpiritCompletionItemView)=>void;
};

export function CoreSpiritCodeSurface({
  lines,highlighted,source,editorRef,highlightRef,monacoRef,useMonaco,monacoStatus,
  showCompletions,completionItems,completionIndex,onChange,onKeyDown,onKeyUp,onClick,
  onScroll,onCompletionMouseDown,
}:Props){
  return <Panel title="SCRIPT EDITOR" subtitle="Compile, review diagnostics, and run the validated artifact on the active Vela chart." className="min-h-[650px] overflow-hidden">
    <div className="flex h-[610px] overflow-hidden rounded-lg border border-[var(--tco-border)] bg-[var(--tco-code-bg)] font-mono text-[12px]">
      <div className="w-12 shrink-0 select-none overflow-hidden border-r border-[var(--tco-border-soft)] bg-[var(--tco-surface)] py-3 text-right text-[var(--tco-slate)]">
        {lines.map(number=><div key={number} className="h-[20px] pr-3 leading-[20px]">{number}</div>)}
      </div>
      <div className="relative min-w-0 flex-1 overflow-hidden">
        <div ref={monacoRef} className={`absolute inset-0 z-30 ${useMonaco&&monacoStatus!=='fallback'?'block':'hidden'}`}/>
        <pre ref={highlightRef} aria-hidden className="pointer-events-none absolute inset-0 m-0 overflow-hidden whitespace-pre-wrap break-words p-3 leading-[20px] text-[var(--tco-code-text)]">
          {highlighted.map((line,index)=><div key={index} className="h-[20px]">{line}</div>)}
        </pre>
        <textarea
          ref={editorRef}
          value={source}
          onChange={onChange}
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
          onClick={onClick}
          onScroll={onScroll}
          spellCheck={false}
          className="relative z-10 h-full w-full resize-none overflow-auto bg-transparent p-3 leading-[20px] text-transparent caret-[#f8fafc] outline-none selection:bg-[#3b82f6]/20"
          aria-label="CoreSpirit source editor"
        />
        {showCompletions&&completionItems.length>0&&<div className="absolute left-4 top-14 z-20 w-72 overflow-hidden rounded-lg border border-[var(--tco-control)] bg-[#0b0f17]/95 shadow-2xl backdrop-blur">
          {completionItems.map((item,index)=><button
            key={item.label}
            type="button"
            onMouseDown={event=>onCompletionMouseDown(event,item)}
            aria-selected={index===completionIndex}
            className={`block w-full px-3 py-2 text-left text-[11px] ${index===completionIndex?'bg-[#3b82f6]/15 text-[#f8fafc]':'text-[var(--tco-code-muted)]'} hover:bg-[#3b82f6]/10`}
          >
            <span className="mr-2 text-[#60a5fa]">{item.kind}</span>
            {item.label}
            {item.detail&&<span className="ml-2 text-[var(--tco-slate)]">{item.detail}</span>}
          </button>)}
        </div>}
      </div>
    </div>
    {useMonaco&&monacoStatus==='fallback'&&<div role="status" className="mt-2 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-200">
      The locally bundled Monaco editor could not start. The classic CoreSpirit editor remains available; no external CDN is required.
    </div>}
  </Panel>;
}
