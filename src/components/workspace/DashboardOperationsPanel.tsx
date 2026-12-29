import { useEffect, useState } from 'react';
import { Activity, AlertTriangle, Bot, Clock3, Radio, ShieldAlert } from 'lucide-react';
import { Panel } from './WorkspaceModuleShell';
import { getSupabaseClient } from '../../services/auth/supabaseClient';
import type { CoreSpiritLifecycleEvent } from '../../services/coreSpirit/coreSpiritExecutionLifecycle';

type FeedStatus={total:number;live:number;stale:number;unavailable:number};
type ActivityRecord={id:string;kind:'signal'|'order';occurredAt:string;title:string;status:string;detail:string};
type AutomationTelemetry={signalEvents:number;orderRequests:number;signalEventsToday:number;recentActivity:ActivityRecord[]};
type StoredCoreSpiritError={id:string;at:number;stage:string;scriptName:string;symbol?:string;timeframe?:string;message:string};

const ERROR_KEY='tradingcore:dashboard:corespirit-errors:v1';

function readErrors():StoredCoreSpiritError[]{
  try{
    const value=JSON.parse(localStorage.getItem(ERROR_KEY)||'[]');
    return Array.isArray(value)?value.filter(item=>item&&typeof item.message==='string').slice(0,8):[];
  }catch{return [];}
}
function timeLabel(value:string|number):string{
  const date=new Date(value);
  return Number.isFinite(date.getTime())?date.toLocaleString('en-IN',{month:'short',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'Time unavailable';
}

export function DashboardOperationsPanel({feed}:{feed:FeedStatus}){
  const [telemetry,setTelemetry]=useState<AutomationTelemetry|null>(null);
  const [telemetryState,setTelemetryState]=useState<'loading'|'ready'|'unavailable'>('loading');
  const [telemetryError,setTelemetryError]=useState('');
  const [errors,setErrors]=useState<StoredCoreSpiritError[]>(readErrors);

  useEffect(()=>{
    let cancelled=false;
    void (async()=>{
      try{
        const sb=getSupabaseClient();
        const {data,error}=await sb.auth.getSession();
        if(error||!data.session?.access_token)throw new Error('A signed-in session is required for account activity.');
        const response=await fetch('/api/automation-integrations/telemetry',{
          headers:{Authorization:'Bearer '+data.session.access_token,Accept:'application/json'},
          cache:'no-store',
        });
        const payload=await response.json().catch(()=>null) as {success?:boolean;data?:AutomationTelemetry;error?:string}|null;
        if(!response.ok||!payload?.success||!payload.data)throw new Error(payload?.error||'Persisted automation activity is unavailable.');
        if(cancelled)return;
        setTelemetry(payload.data);
        setTelemetryState('ready');
        setTelemetryError('');
      }catch(error){
        if(cancelled)return;
        setTelemetry(null);
        setTelemetryState('unavailable');
        setTelemetryError(error instanceof Error?error.message:'Automation activity is unavailable.');
      }
    })();
    return ()=>{cancelled=true;};
  },[]);

  useEffect(()=>{
    const onLifecycle=(event:Event)=>{
      const detail=(event as CustomEvent<CoreSpiritLifecycleEvent>).detail;
      if(!detail)return;
      const diagnostics=detail.diagnostics??[];
      const failure=String(detail.stage).toLowerCase().includes('fail')
        ||String(detail.stage).toLowerCase().includes('error')
        ||diagnostics.some(item=>item.severity==='error');
      if(!failure)return;
      const message=diagnostics.find(item=>item.severity==='error')?.message||detail.message||String(detail.stage);
      const record:StoredCoreSpiritError={
        id:String(detail.at)+':'+message.slice(0,60),
        at:detail.at,
        stage:String(detail.stage),
        scriptName:detail.scriptName||'CoreSpirit script',
        ...(detail.symbol?{symbol:detail.symbol}:{}),
        ...(detail.timeframe?{timeframe:detail.timeframe}:{}),
        message:message.slice(0,500),
      };
      setErrors(previous=>{
        const next=[record,...previous.filter(item=>item.id!==record.id)].slice(0,8);
        try{localStorage.setItem(ERROR_KEY,JSON.stringify(next));}catch{}
        return next;
      });
    };
    window.addEventListener('tco:corespirit:lifecycle',onLifecycle);
    return ()=>window.removeEventListener('tco:corespirit:lifecycle',onLifecycle);
  },[]);

  const recentActivity=telemetry?.recentActivity??[];
  return <section className="grid gap-4 xl:grid-cols-3">
    <Panel title="MARKET DATA FRESHNESS" subtitle="Status from the current authorized quote snapshots">
      <div className="flex items-center gap-3">
        <div className="grid h-10 w-10 place-items-center rounded-xl border border-[var(--tco-border)] bg-[var(--tco-surface-2)]"><Radio className="h-5 w-5 text-[var(--tco-accent)]"/></div>
        <div><div className="text-2xl font-bold tabular-nums">{feed.live}/{feed.total}</div><div className="text-[11px] text-[var(--tco-muted)]">instruments receiving fresh quotes</div></div>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2">
        <div className="rounded-lg border border-[var(--tco-border)] p-2"><div className="text-[10px] text-[var(--tco-muted)]">Live</div><div className="mt-1 text-base font-semibold text-emerald-400">{feed.live}</div></div>
        <div className="rounded-lg border border-[var(--tco-border)] p-2"><div className="text-[10px] text-[var(--tco-muted)]">Stale</div><div className="mt-1 text-base font-semibold text-amber-300">{feed.stale}</div></div>
        <div className="rounded-lg border border-[var(--tco-border)] p-2"><div className="text-[10px] text-[var(--tco-muted)]">Unavailable</div><div className="mt-1 text-base font-semibold">{feed.unavailable}</div></div>
      </div>
      <p className="mt-3 text-[10px] leading-4 text-[var(--tco-dim)]">A quote is counted as live only while its observed timestamp remains inside the freshness window. Missing quotes are not estimated.</p>
    </Panel>
    <Panel title="AUTOMATION ACTIVITY" subtitle="Persisted gateway receipts · not unpersisted previews">
      {telemetryState==='loading'?<div className="py-4 text-xs text-[var(--tco-muted)]">Loading account automation activity…</div>
       :telemetryState==='unavailable'?<div className="py-4 text-xs text-[var(--tco-muted)]">{telemetryError||'Telemetry unavailable. A missing count is not zero.'}</div>
       :<><div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-[var(--tco-border)] p-3"><div className="text-[10px] text-[var(--tco-muted)]">Signals today · IST</div><div className="mt-1 text-2xl font-bold tabular-nums">{telemetry?.signalEventsToday.toLocaleString()??'0'}</div></div>
          <div className="rounded-lg border border-[var(--tco-border)] p-3"><div className="text-[10px] text-[var(--tco-muted)]">Order requests · 24h</div><div className="mt-1 text-2xl font-bold tabular-nums">{telemetry?.orderRequests.toLocaleString()??'0'}</div></div>
        </div>
        <div className="mt-3 space-y-2">{recentActivity.slice(0,3).map(item=><div key={item.id} className="flex items-start gap-2 text-[11px]"><Bot className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--tco-accent)]"/><div className="min-w-0 flex-1"><div className="truncate">{item.title}</div><div className="truncate text-[10px] text-[var(--tco-dim)]">{item.status} · {timeLabel(item.occurredAt)}</div></div></div>)}{!recentActivity.length&&<div className="text-[10px] text-[var(--tco-dim)]">No persisted signal or order events have been recorded.</div>}</div></>}
    </Panel>
    <Panel title="CORESPIRIT EXECUTION ERRORS" subtitle="Recent compiler and runtime failures observed on this account in this browser">
      {errors.length?<div className="space-y-2">{errors.slice(0,3).map(item=><div key={item.id} className="rounded-lg border border-[var(--tco-border)] bg-[var(--tco-surface-2)] p-2.5"><div className="flex items-center gap-2 text-[10px] font-semibold"><AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-300"/><span className="truncate">{item.scriptName}</span></div><div className="mt-1 line-clamp-2 text-[10px] leading-4 text-[var(--tco-muted)]">{item.message}</div><div className="mt-1 text-[9px] text-[var(--tco-dim)]">{item.stage} · {timeLabel(item.at)}</div></div>)}</div>
       :<div className="flex items-start gap-2 py-4 text-[11px] text-[var(--tco-muted)]"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0"/>No recent CoreSpirit errors have been recorded in this browser.</div>}
    </Panel>
  </section>;
}
