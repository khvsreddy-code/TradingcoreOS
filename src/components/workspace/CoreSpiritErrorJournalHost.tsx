import { useEffect } from 'react';
import type { CoreSpiritLifecycleEvent } from '../../services/coreSpirit/coreSpiritExecutionLifecycle';

export const CORESPIRIT_ERROR_JOURNAL_KEY='tradingcore:dashboard:corespirit-errors:v1';
export const CORESPIRIT_ERROR_JOURNAL_UPDATED='tco:corespirit:error-journal-updated';

type JournalRecord={
  id:string;
  at:number;
  stage:string;
  scriptName:string;
  symbol?:string;
  timeframe?:string;
  message:string;
};

function readJournal():JournalRecord[]{
  try{
    const parsed=JSON.parse(localStorage.getItem(CORESPIRIT_ERROR_JOURNAL_KEY)||'[]');
    return Array.isArray(parsed)?parsed.filter((item):item is JournalRecord=>
      Boolean(item)&&typeof item.id==='string'&&typeof item.message==='string'
    ).slice(0,8):[];
  }catch{return [];}
}

/** Mounted at the workspace shell boundary so IDE failures are recorded on every workspace route. */
export function CoreSpiritErrorJournalHost(){
  useEffect(()=>{
    const onLifecycle=(event:Event)=>{
      const detail=(event as CustomEvent<CoreSpiritLifecycleEvent>).detail;
      if(!detail)return;
      const diagnostics=detail.diagnostics??[];
      const failed=String(detail.stage).toLowerCase().includes('fail')
        ||String(detail.stage).toLowerCase().includes('error')
        ||diagnostics.some(item=>item.severity==='error');
      if(!failed)return;
      const message=(diagnostics.find(item=>item.severity==='error')?.message||detail.message||String(detail.stage)).slice(0,500);
      const record:JournalRecord={
        id:String(detail.at)+':'+message.slice(0,60),
        at:detail.at,
        stage:String(detail.stage),
        scriptName:detail.scriptName||'CoreSpirit script',
        ...(detail.symbol?{symbol:detail.symbol}:{}),
        ...(detail.timeframe?{timeframe:detail.timeframe}:{}),
        message,
      };
      const next=[record,...readJournal().filter(item=>item.id!==record.id)].slice(0,8);
      try{
        localStorage.setItem(CORESPIRIT_ERROR_JOURNAL_KEY,JSON.stringify(next));
        window.dispatchEvent(new Event(CORESPIRIT_ERROR_JOURNAL_UPDATED));
      }catch{}
    };
    window.addEventListener('tco:corespirit:lifecycle',onLifecycle);
    return ()=>window.removeEventListener('tco:corespirit:lifecycle',onLifecycle);
  },[]);
  return null;
}
