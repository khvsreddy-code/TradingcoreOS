export type CoreSpiritHighlightToken = {line:number;column:number;length:number;token:string};

export function lineCount(source: string) { return Math.max(1, source.split('\n').length); }

function escapeHtml(value: string) { return value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
export function highlightedLines(source: string, tokens: CoreSpiritHighlightToken[]) {
  const lines = source.replace(/\r/g,'').split('\n');
  const byLine = new Map<number, typeof tokens>();
  tokens.forEach(t => { const arr=byLine.get(t.line)||[]; arr.push(t); byLine.set(t.line,arr); });
  const cls: Record<string,string> = { keyword:'text-[#c084fc]', function:'text-[#60a5fa]', series:'text-[#60a5fa]', number:'text-[#fbbf24]', string:'text-[#fda4af]', comment:'text-[var(--tco-dim)]', identifier:'text-[var(--tco-code-text)]' };
  return lines.map((line,i)=>{
    const ts=(byLine.get(i+1)||[]).sort((a,b)=>a.column-b.column); let pos=0; const parts:string[]=[];
    ts.forEach(t=>{ const start=Math.max(0,t.column-1), end=start+t.length; if(start>pos) parts.push(escapeHtml(line.slice(pos,start))); parts.push(`<span class="${cls[t.token]||'text-[var(--tco-code-text)]'}">${escapeHtml(line.slice(start,end))}</span>`); pos=end; });
    if(pos<line.length) parts.push(escapeHtml(line.slice(pos))); return parts.join('') || '&nbsp;';
  });
}
