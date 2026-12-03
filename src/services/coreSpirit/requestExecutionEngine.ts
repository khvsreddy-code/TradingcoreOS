import type { CoreSpiritAstNode } from './ast';
import type { CoreSpiritExecutionContext, CoreSpiritIntrabar } from './types';
export type TimeframeRequest = Readonly<{symbol:string;timeframe:string;expression:CoreSpiritAstNode;gaps:'on'|'off';lookahead:'on'|'off';sourceContext:CoreSpiritExecutionContext;session?:string;currency?:string;modifiers?:Readonly<Record<string,string|number|boolean>>;calculationLimit?:number;expressionDependencies?:readonly string[];hostAvailability?:'available'|'delayed'|'stale'|'unavailable'}>;
export type RequestRepaintClassification='non-repainting-confirmed'|'realtime-developing'|'historical-lookahead-risk'|'host-data-limited'|'missing-or-gapped';
export function classifyRequestRepaint(input:{lookahead:'on'|'off';confirmed:boolean;realtime:boolean;available:boolean;gaps:'on'|'off'}):RequestRepaintClassification {
 if(!input.available)return 'host-data-limited';if(input.lookahead==='on'&&!input.realtime)return 'historical-lookahead-risk';if(!input.confirmed&&input.realtime)return 'realtime-developing';if(!input.confirmed)return 'missing-or-gapped';return 'non-repainting-confirmed';
}
export type MarketDataProvenance=Readonly<{provider:string;status:'live'|'delayed'|'stale'|'unavailable';receivedAt:number;sourceTimestamp:number;delayMs?:number;reason?:string}>;
export function classifyMarketDataFreshness(input:{provider:string;receivedAt:number;sourceTimestamp:number;now:number;liveMaxAgeMs:number;delayedAfterMs?:number}):MarketDataProvenance {
 const age=input.now-input.sourceTimestamp;if(!input.provider.trim()||![input.receivedAt,input.sourceTimestamp,input.now,input.liveMaxAgeMs].every(Number.isFinite)||input.liveMaxAgeMs<0||age<0)return {provider:input.provider||'unknown',status:'unavailable',receivedAt:input.receivedAt,sourceTimestamp:input.sourceTimestamp,reason:'invalid-or-future-source-timestamp'};
 if(age<=input.liveMaxAgeMs)return {provider:input.provider,status:'live',receivedAt:input.receivedAt,sourceTimestamp:input.sourceTimestamp,delayMs:age};
 if(input.delayedAfterMs!=null&&age<=input.delayedAfterMs)return {provider:input.provider,status:'delayed',receivedAt:input.receivedAt,sourceTimestamp:input.sourceTimestamp,delayMs:age};
 return {provider:input.provider,status:'stale',receivedAt:input.receivedAt,sourceTimestamp:input.sourceTimestamp,delayMs:age,reason:'source-age-exceeded-freshness-budget'};
}
const CORE_SPIRIT_MAX_INTRABAR_SOURCE_ROWS = 262_144;
export const CORE_SPIRIT_MAX_INTRABARS_PER_PARENT = 16_384;

type ParsedCoreSpiritTimeframe = Readonly<{ amount:number; unit:'second'|'minute'|'hour'|'day'|'week'|'month' }>;

function parseCoreSpiritTimeframe(value:string):ParsedCoreSpiritTimeframe|null {
 const raw=String(value??'').trim();
 let match:RegExpExecArray|null;
 if(/^\d+$/.test(raw)) match=[raw,raw,'m'] as unknown as RegExpExecArray;
 else match=/^(\d+)\s*(S|s|sec|second|seconds|m|min|minute|minutes|H|h|hr|hour|hours|D|d|day|days|W|w|week|weeks|M|month|months)$/.exec(raw);
 if(!match)return null;
 const amount=Number(match[1]);
 if(!Number.isSafeInteger(amount)||amount<=0)return null;
 const suffix=String(match[2]??'m');
 const lower=suffix.toLowerCase();
 const unit:ParsedCoreSpiritTimeframe['unit']=suffix==='M'||['month','months'].includes(lower)?'month':
  ['s','sec','second','seconds'].includes(lower)?'second':
  ['h','hr','hour','hours'].includes(lower)?'hour':
  ['d','day','days'].includes(lower)?'day':
  ['w','week','weeks'].includes(lower)?'week':'minute';
 return {amount,unit};
}

/** Fixed-duration helper. Calendar months deliberately return zero; use the end helper below. */
export function coreSpiritTimeframeDurationMs(value:string):number {
 const parsed=parseCoreSpiritTimeframe(value);
 if(!parsed||parsed.unit==='month')return 0;
 const factor=parsed.unit==='second'?1_000:parsed.unit==='minute'?60_000:
  parsed.unit==='hour'?3_600_000:parsed.unit==='day'?86_400_000:604_800_000;
 const duration=parsed.amount*factor;
 return Number.isSafeInteger(duration)?duration:0;
}

/** Calendar-aware exclusive end boundary for one parent candle. */
export function coreSpiritTimeframeEndTimestamp(parentOpen:number,value:string):number {
 if(!Number.isFinite(parentOpen))return Number.NaN;
 const parsed=parseCoreSpiritTimeframe(value);
 if(!parsed)return Number.NaN;
 if(parsed.unit!=='month'){
  const duration=coreSpiritTimeframeDurationMs(value);
  return duration>0?parentOpen+duration:Number.NaN;
 }
 const end=new Date(parentOpen);
 if(!Number.isFinite(end.getTime()))return Number.NaN;
 const originalDay=end.getUTCDate();
 // Moving January 31 directly to February would overflow into March. Move
 // through day 1 and clamp to the last valid day of the target calendar month.
 end.setUTCDate(1);
 end.setUTCMonth(end.getUTCMonth()+parsed.amount);
 const lastTargetDay=new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth()+1,0)).getUTCDate();
 end.setUTCDate(Math.min(originalDay,lastTargetDay));
 const result=end.getTime();
 return Number.isFinite(result)&&result>parentOpen?result:Number.NaN;
}

/**
 * Select timestamped lower-timeframe candles belonging to one parent candle.
 * Overflow fails closed rather than silently returning a truncated signal input.
 */
export function coreSpiritIntrabarsForParent(
 rows:readonly CoreSpiritIntrabar[],parentOpen:number,parentTimeframe:string,
 maxIntrabars=CORE_SPIRIT_MAX_INTRABARS_PER_PARENT,
):CoreSpiritIntrabar[] {
 const end=coreSpiritTimeframeEndTimestamp(parentOpen,parentTimeframe);
 if(!Number.isFinite(parentOpen)||!Number.isFinite(end)||end<=parentOpen)return [];
 if(!Array.isArray(rows))throw new Error('CoreSpirit lower-timeframe provider must return a timestamped intrabar array.');
 if(!Number.isSafeInteger(maxIntrabars)||maxIntrabars<1||maxIntrabars>CORE_SPIRIT_MAX_INTRABARS_PER_PARENT){
  throw new Error('CoreSpirit lower-timeframe intrabar limit must be between 1 and '+CORE_SPIRIT_MAX_INTRABARS_PER_PARENT+'.');
 }
 if(rows.length>CORE_SPIRIT_MAX_INTRABAR_SOURCE_ROWS){
  throw new Error('CoreSpirit lower-timeframe provider exceeded the source-row scan limit of '+CORE_SPIRIT_MAX_INTRABAR_SOURCE_ROWS+'.');
 }
 const selected:CoreSpiritIntrabar[]=[];
 for(const row of rows){
  if(!row||!Number.isFinite(row.timestamp))continue;
  if(row.timestamp<parentOpen||row.timestamp>=end)continue;
  if(selected.length>=maxIntrabars){
   throw new Error('CoreSpirit lower-timeframe request exceeded '+maxIntrabars+' intrabars for one parent candle; partial arrays are not returned.');
  }
  selected.push(row);
 }
 return selected.sort((a,b)=>a.timestamp-b.timestamp);
}
