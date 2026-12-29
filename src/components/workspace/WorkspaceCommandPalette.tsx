import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, BookOpen, Bot, BriefcaseBusiness, BrainCircuit, ChartNoAxesCombined, Code2, FileCode2, Gauge, LayoutDashboard, Newspaper, PanelTop, Search, Settings2, Sparkles, X } from 'lucide-react';
import type { WorkspaceRoute } from './WorkspaceModuleShellTypes';
import { WORKSPACE_PROFILE_PENDING_KEY, WORKSPACE_PROFILES, type WorkspaceProfileId } from '../../services/workspace/workspaceProfiles';

type Props={onNavigate:(route:WorkspaceRoute)=>void;onBroker:()=>void};
type Item={id:string;title:string;detail:string;keywords:string;icon:typeof Activity;route?:WorkspaceRoute;action?:'broker'|'indicator'|'scripts'|'layout'|'create-automation'|'create-script'|'profile'|'search-docs';layoutId?:string;profileId?:WorkspaceProfileId;searchQuery?:string};
const ITEMS:readonly Item[]=[
{id:'home',title:'Home',detail:'Market overview and account snapshot',keywords:'dashboard overview',icon:LayoutDashboard,route:'/dashboard'},
{id:'trade',title:'Trade terminal',detail:'Charts, orders and positions',keywords:'live chart trade terminal',icon:Activity,route:'/live'},
{id:'analyze',title:'Analyze indicators',detail:'Indicators and market structure',keywords:'analyze studies screener',icon:Gauge,route:'/indicators'},
{id:'build',title:'Build with CoreSpirit',detail:'Open the script editor, compiler and runtime',keywords:'build code ide script',icon:Code2,route:'/corespirit'},
{id:'create-script',title:'Create CoreSpirit script',detail:'Start a fresh local script draft in the IDE',keywords:'new script create corescript indicator',icon:FileCode2,action:'create-script'},
{id:'automate',title:'Automate workflows',detail:'Open and manage visual automation rules',keywords:'automation workflow trigger',icon:Bot,route:'/automations'},
{id:'create-automation',title:'Create automation',detail:'Start a new visual automation rule',keywords:'new automation create workflow rule',icon:Sparkles,action:'create-automation'},
{id:'research',title:'Research models',detail:'Models and research artifacts',keywords:'research model dataset quant',icon:BrainCircuit,route:'/models'},
{id:'portfolio',title:'Portfolio',detail:'Holdings, positions and performance',keywords:'portfolio account',icon:BriefcaseBusiness,route:'/portfolio'},
{id:'predictions',title:'Prediction research',detail:'Research-only market estimates',keywords:'prediction forecast',icon:ChartNoAxesCombined,route:'/predictions'},
{id:'news',title:'Market news',detail:'Attributed financial headlines',keywords:'news events headlines',icon:Newspaper,route:'/news'},
{id:'docs',title:'CoreSpirit documentation',detail:'Language and runtime reference',keywords:'documentation help',icon:BookOpen,route:'/corespirit/docs'},
{id:'broker',title:'Broker settings',detail:'Connect or manage broker connections',keywords:'broker fyers settings',icon:Settings2,action:'broker'},
{id:'indicator',title:'Add indicator to chart',detail:'Open the Vela indicator library',keywords:'add indicator study',icon:Sparkles,action:'indicator'},
{id:'scripts',title:'Search community scripts',detail:'Browse published community scripts',keywords:'script library community',icon:FileCode2,action:'scripts'},
{id:'layout-one',title:'Chart layout · 1 chart',detail:'Restore a single-chart workspace',keywords:'layout one chart',icon:PanelTop,action:'layout',layoutId:'g1x1'},
{id:'layout-two',title:'Chart layout · 2 charts',detail:'Split the chart workspace',keywords:'layout two split',icon:PanelTop,action:'layout',layoutId:'g1x2'},
{id:'layout-four',title:'Chart layout · 4 charts',detail:'Use a four-chart grid',keywords:'layout four grid multi',icon:PanelTop,action:'layout',layoutId:'g2x2'},
{id:'layout-asymmetric',title:'Chart layout · big left + 2 right',detail:'Use an asymmetric Vela layout',keywords:'layout asymmetric',icon:PanelTop,action:'layout',layoutId:'big-left-2'},
...WORKSPACE_PROFILES.map(profile=>({id:'profile:'+profile.id,title:profile.title,detail:profile.description,keywords:profile.keywords+' workspace profile',icon:PanelTop,action:'profile' as const,profileId:profile.id})),
];
const SYMBOL=/^(?:NSE|BSE|NFO|MCX|CDS):[A-Z0-9._-]{1,64}$/;
const LAYOUT_KEY='tradingcore:palette:pending-layout:v1';
const INDICATOR_KEY='tradingcore:palette:open-indicators:v1';

function openSymbol(symbol:string){
 const url=new URL(window.location.href);
 url.pathname='/live';url.searchParams.set('symbol',symbol);url.searchParams.set('timeframe','5');
 window.history.pushState({},'',url.pathname+url.search+url.hash);
 window.dispatchEvent(new PopStateEvent('popstate'));
}
export function WorkspaceCommandPalette({onNavigate,onBroker}:Props){
 const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[activeIndex,setActiveIndex]=useState(0);
 const input=useRef<HTMLInputElement|null>(null);
 const dialog=useRef<HTMLElement|null>(null);
 useEffect(()=>{
  const key=(event:KeyboardEvent)=>{
   if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'){event.preventDefault();setOpen(true);}
   else if(event.key==='Escape')setOpen(false);
  };
  const show=()=>setOpen(true);
  window.addEventListener('keydown',key);window.addEventListener('tco:open-command-palette',show);
  return ()=>{window.removeEventListener('keydown',key);window.removeEventListener('tco:open-command-palette',show);};
 },[]);
 useEffect(()=>{
  if(!open)return;
  const previouslyFocused=document.activeElement instanceof HTMLElement?document.activeElement:null;
  const previousOverflow=document.body.style.overflow;
  document.body.style.overflow='hidden';
  setQuery('');setActiveIndex(0);
  const frame=requestAnimationFrame(()=>input.current?.focus());
  return ()=>{
   cancelAnimationFrame(frame);
   document.body.style.overflow=previousOverflow;
   if(previouslyFocused?.isConnected)previouslyFocused.focus();
  };
 },[open]);
 const filtered=useMemo(()=>{
  const q=query.trim().toLowerCase();
  const items=ITEMS.filter(item=>!q||(item.title+' '+item.detail+' '+item.keywords).toLowerCase().includes(q));
  const docsMatch=query.trim().match(/^(?:docs?|documentation)(?:\s*:\s*|\s+)(.+)$/i);
  if(docsMatch?.[1]?.trim()){
   const searchQuery=docsMatch[1].trim().slice(0,120);
   const searchId=searchQuery.toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,40);
   items.unshift({id:'docs-search:'+searchId,title:'Search CoreSpirit docs for “'+searchQuery+'”',detail:'Open the documentation and filter its topics',keywords:'documentation help search',icon:BookOpen,action:'search-docs',searchQuery});
  }
  const symbol=query.trim().toUpperCase();
  if(SYMBOL.test(symbol))items.unshift({id:'symbol:'+symbol,title:'Open '+symbol,detail:'Load this instrument in the live chart workspace',keywords:'symbol chart',icon:Activity,route:'/live'});
  return items;
 },[query]);
 useEffect(()=>setActiveIndex(0),[query]);
 const run=(item:Item)=>{
  setOpen(false);
  if(item.id.startsWith('symbol:')){openSymbol(item.id.slice(7));return;}
  if(item.action==='broker'){onBroker();return;}
  if(item.action==='scripts'){window.location.assign('/explore/scripts');return;}
  if(item.action==='indicator'){
   if(window.location.pathname==='/live'){
    window.dispatchEvent(new Event('tco:open-indicator-library'));
   }else{
    try{sessionStorage.setItem(INDICATOR_KEY,'1');}catch{}
    onNavigate('/live');
   }
   return;
  }
  if(item.action==='create-automation'){
   if(window.location.pathname==='/automations'){
    window.dispatchEvent(new Event('tco:automations:create'));
   }else{
    try{sessionStorage.setItem('tradingcore:palette:create-automation:v1','1');}catch{}
    onNavigate('/automations');
   }
   return;
  }
  if(item.action==='create-script'){
   if(window.location.pathname==='/corespirit'){
    window.dispatchEvent(new Event('tco:corespirit:create-script'));
   }else{
    try{sessionStorage.setItem('tradingcore:palette:create-script:v1','1');}catch{}
    onNavigate('/corespirit');
   }
   return;
  }
  if(item.action==='layout'&&item.layoutId){
   const vela=(window as Window&{__TCO_VELA__?:{setLayout?:(layout:string)=>void}}).__TCO_VELA__;
   if(window.location.pathname==='/live'&&typeof vela?.setLayout==='function')vela.setLayout(item.layoutId);
   else{try{sessionStorage.setItem(LAYOUT_KEY,item.layoutId);}catch{}onNavigate('/live');}
   return;
  }
  if(item.action==='search-docs'&&item.searchQuery){
   if(window.location.pathname==='/corespirit/docs')window.dispatchEvent(new CustomEvent('tco:docs:search',{detail:item.searchQuery}));
   else{try{sessionStorage.setItem('tradingcore:palette:docs-query:v1',item.searchQuery);}catch{}onNavigate('/corespirit/docs');}
   return;
  }
  if(item.action==='profile'&&item.profileId){
   const vela=(window as Window&{__TCO_VELA__?:{applyWorkspaceProfile?:(id:WorkspaceProfileId)=>boolean}}).__TCO_VELA__;
   if(window.location.pathname==='/live'&&vela?.applyWorkspaceProfile?.(item.profileId))return;
   try{sessionStorage.setItem(WORKSPACE_PROFILE_PENDING_KEY,item.profileId);}catch{}
   if(window.location.pathname!=='/live')onNavigate('/live');
   return;
  }
  if(item.route)onNavigate(item.route);
 };
 if(!open)return null;
 return <div className="fixed inset-0 z-[300] flex items-start justify-center bg-black/65 px-3 pt-[12vh] backdrop-blur-sm" onMouseDown={event=>{if(event.target===event.currentTarget)setOpen(false);}}>
  <section ref={dialog} role="dialog" aria-modal="true" aria-label="Workspace command palette" tabIndex={-1} onKeyDown={event=>{
    if(event.key!=='Tab')return;
    const focusable=dialog.current?.querySelectorAll<HTMLElement>('input:not([disabled]),button:not([disabled])');
    if(!focusable?.length)return;
    const first=focusable[0],last=focusable[focusable.length-1];
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
   }} className="w-full max-w-[640px] overflow-hidden rounded-2xl border border-[var(--tco-border)] bg-[var(--tco-surface)] shadow-[0_28px_100px_rgba(0,0,0,.65)]">
   <div className="flex items-center gap-3 border-b border-[var(--tco-border)] px-4"><Search className="h-5 w-5 shrink-0 text-[var(--tco-muted)]"/>
    <input ref={input} role="combobox" aria-label="Search workspaces and actions or enter a full exchange symbol" aria-expanded="true" aria-controls="tco-command-list" aria-autocomplete="list" aria-activedescendant={filtered[activeIndex]?`tco-command-option-${filtered[activeIndex]!.id}`:undefined} value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{
      if(e.key==='ArrowDown'){e.preventDefault();setActiveIndex(i=>Math.min(filtered.length-1,i+1));}
      else if(e.key==='ArrowUp'){e.preventDefault();setActiveIndex(i=>Math.max(0,i-1));}
      else if(e.key==='Home'){e.preventDefault();setActiveIndex(0);}
      else if(e.key==='End'){e.preventDefault();setActiveIndex(Math.max(0,filtered.length-1));}
      else if(e.key==='Enter'&&filtered[activeIndex]){e.preventDefault();run(filtered[activeIndex]!);}
    }} placeholder="Search workspaces, actions, docs: topic or NSE:SYMBOL…" className="h-16 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[var(--tco-dim)]"/>
    <kbd className="hidden rounded border border-[var(--tco-border)] px-2 py-1 text-[10px] text-[var(--tco-dim)] sm:inline">ESC</kbd>
    <button type="button" onClick={()=>setOpen(false)} aria-label="Close command palette" className="rounded-lg p-2 text-[var(--tco-muted)] hover:bg-[var(--tco-hover)]"><X className="h-4 w-4"/></button>
   </div>
   <div id="tco-command-list" role="listbox" aria-label="Commands" className="max-h-[min(62vh,560px)] overflow-y-auto p-2">
    {filtered.length?filtered.map((item,index)=>{const Icon=item.icon;return <button type="button" id={`tco-command-option-${item.id}`} key={item.id} role="option" aria-selected={activeIndex===index} onMouseEnter={()=>setActiveIndex(index)} onClick={()=>run(item)} className={'flex min-h-[58px] w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left '+(activeIndex===index?'bg-[var(--tco-hover)]':'hover:bg-[var(--tco-hover)]')}>
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-[var(--tco-border)] bg-[var(--tco-surface-2)]"><Icon className="h-4 w-4 text-[var(--tco-accent)]"/></span>
      <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-semibold">{item.title}</span><span className="mt-0.5 block truncate text-[11px] text-[var(--tco-muted)]">{item.detail}</span></span>
      {item.route&&<span className="text-[10px] text-[var(--tco-dim)]">OPEN</span>}
    </button>;}):<div className="px-4 py-10 text-center text-sm text-[var(--tco-muted)]">No matching command. Enter a full exchange symbol such as NSE:NIFTY50-INDEX.</div>}
   </div>
   <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--tco-border)] px-4 py-3 text-[10px] text-[var(--tco-dim)]"><span>Navigate with ↑ ↓ and Enter</span><span>Ctrl K / ⌘ K</span></div>
  </section>
 </div>;
}
