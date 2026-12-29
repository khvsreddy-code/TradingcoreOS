import type { HistoricalCandle } from './brokers/BrokerAdapter';
import type { PredictionResult } from './predictionEngine';
import {
  isAutomationExecutionEnabled,
  isAutomationLive,
  type CoreSpiritAutomationLifecycleRecord,
  type CoreSpiritAutomationLifecycleState,
} from './coreSpirit/automationLifecycle';
import { ema as canonicalEma, rsi as canonicalRsi } from './coreSpirit/numericalKernels';

export type AutomationSignal = 'BUY_CE'|'BUY_PE'|'SELL_CE'|'SELL_PE'|'LONG'|'SHORT'|'ALERT';

export type AutomationTriggerType =
  | 'price_condition'
  | 'confirmed_bar'
  | 'indicator_signal'
  | 'schedule'
  | 'order_event'
  | 'webhook';

export type AutomationTriggerEvent =
  | Readonly<{kind:'market_bar';confirmed:boolean;eventId?:string}>
  | Readonly<{kind:'indicator_signal';signal:AutomationSignal;confirmed:boolean;eventId?:string}>
  | Readonly<{kind:'schedule';scheduledAt:string;hostVerified:boolean;eventId:string}>
  | Readonly<{kind:'order_event';status:string;hostVerified:boolean;eventId:string}>
  | Readonly<{kind:'webhook';source:string;hostVerified:boolean;eventId:string}>;

export type AutomationExecutionMode = 'live'|'paper'|'historical'|'replay'|'backtest';

export interface AutomationContext {
  symbol:string;
  price:number;
  timeframe?:string;
  /** Exchange timezone for session/run-budget accounting; the host owns this value. */
  exchangeTimezone?:string;
  candles:HistoricalCandle[];
  /** Preferred zero-copy input from the canonical market-data plane. */
  columns?:Readonly<{time:ArrayLike<number>;open:ArrayLike<number>;high:ArrayLike<number>;low:ArrayLike<number>;close:ArrayLike<number>;volume:ArrayLike<number>;length:number}>;
  prediction?:PredictionResult;
  vwap?:number;
  oi?:number;
  pcr?:number;
  timestamp?:number;
  /** The active bar can revise until the feed explicitly confirms its close. */
  barConfirmed?:boolean;
  /** Canonical bar identity prevents a confirmed crossover from firing twice on revision/reconnect. */
  barIndex?:number;
  barRevision?:number;
  eventId?:string;
  /** Only the live host is eligible to forward an order intent to the execution gateway. */
  executionMode?:AutomationExecutionMode;
  /** Exchange-local trading date (for example Asia/Kolkata's YYYY-MM-DD). */
  sessionDate?:string;
}

export interface AutomationConditionGroupPathSegment {
  /** Stable within one rule's condition tree; persisted inside the conditions JSONB array. */
  id:string;
  logic:'ALL'|'ANY';
}
export interface AutomationCondition {
  field:string;
  operator:'>'|'<'|'>='|'<='|'='|'crosses_above'|'crosses_below';
  value:number|string;
  /** Optional root-to-leaf group path. Missing path means a root-level condition. */
  groupPath?:readonly AutomationConditionGroupPathSegment[];
}
export interface AutomationAction {
  type:'SIGNAL'|'NOTIFY'|'ORDER_TICKET'|'PLACE_ORDER';
  signal?:AutomationSignal;
  payload?:Record<string,unknown>;
}
export interface AutomationRule {
  id:string;
  name:string;
  enabled:boolean;
  mode:'Paper'|'Live'|'Off';
  lifecycle:CoreSpiritAutomationLifecycleState;
  /** Host event source. Old rules default to price_condition for compatibility. */
  triggerType?:AutomationTriggerType;
  logic:'ALL'|'ANY';
  conditions:AutomationCondition[];
  actions:AutomationAction[];
  cooldownSeconds:number;
  maxRunsPerDay:number;
  allowOrderExecution:boolean;
  requireConfirmation:boolean;
  lastRunAt?:number;
  /** In-memory durable state must be serialized with the rule by its host. */
  runTimestamps?:number[];
  lastRunBarKey?:string;
  updatedAt?:number;
  lifecycleHistory?:CoreSpiritAutomationLifecycleRecord[];
}

export interface AutomationConditionResult extends AutomationCondition {
  actual:number|null;
  previousActual:number|null;
  passed:boolean;
  error?:string;
}
export interface AutomationEvaluation {
  triggered:boolean;
  results:AutomationConditionResult[];
  actions:AutomationAction[];
  blockedActions:AutomationAction[];
  reason:string;
  runTimestamps?:number[];
  lastRunAt?:number;
  lastRunBarKey?:string;
  featureValues:Readonly<Record<string,number|null>>;
}

/** Compatibility feature names backed by CoreSpirit's canonical typed-array kernels. */
function emaSeries(values:ArrayLike<number>,period:number):Float64Array {
  return canonicalEma(values,period);
}
function rsiSeries(values:ArrayLike<number>,period=14):Float64Array {
  return canonicalRsi(values,period);
}

function safeFinite(value:unknown):number|undefined {
  if(value===null||value===undefined||value==='')return undefined;
  const numeric=Number(value);
  return Number.isFinite(numeric)?numeric:undefined;
}

function marketDayKey(timestampMs:number,context:AutomationContext,useSuppliedSessionDate=false):string {
  if(useSuppliedSessionDate && context.sessionDate && /^\d{4}-\d{2}-\d{2}$/.test(context.sessionDate)) return context.sessionDate;
  const formatDate=(timezone:string)=> {
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(timestampMs));
    const values:Record<string,string>={};
    for(const part of parts)if(part.type!=='literal')values[part.type]=part.value;
    return values.year+'-'+values.month+'-'+values.day;
  };
  try { return formatDate(String(context.exchangeTimezone||'Asia/Kolkata')); }
  catch { return formatDate('Asia/Kolkata'); }
}
function timestampMs(value:unknown):number|undefined {
  if(value===null||value===undefined||value==='')return undefined;
  const numeric=typeof value==='number'?value:Number(value);
  if(Number.isFinite(numeric))return numeric>1e12?numeric:numeric*1000;
  const parsed=Date.parse(String(value));
  return Number.isFinite(parsed)?parsed:undefined;
}
/** Build one shared current/previous feature frame per evaluation rather than recalculating each condition. */
function buildAutomationFeatureFrame(context:AutomationContext):{
  current:Map<string,number|undefined>;
  previous:Map<string,number|undefined>;
} {
  const candles=Array.isArray(context.candles)?context.candles:[];
  const columns=context.columns;
  const count=columns
    ? Math.max(0,Math.min(columns.length,columns.close.length,columns.high.length,columns.low.length,columns.volume.length))
    : candles.length;
  // Preferred columnar input borrows canonical ArrayLike views rather than remapping
  // the chart tape into OHLCV objects for each rule/condition evaluation.
  const closes:ArrayLike<number>=columns?.close ?? candles.map(candle=>Number(candle.close));
  const highs:ArrayLike<number>=columns?.high ?? candles.map(candle=>Number(candle.high));
  const lows:ArrayLike<number>=columns?.low ?? candles.map(candle=>Number(candle.low));
  const volumes:ArrayLike<number>=columns?.volume ?? candles.map(candle=>Number(candle.volume??0));
  for(let i=0;i<count;i++){
    const volume=Number(volumes[i]);
    if(!Number.isFinite(Number(closes[i]))||!Number.isFinite(Number(highs[i]))||
       !Number.isFinite(Number(lows[i]))||!Number.isFinite(volume)||volume<0){
      return {current:new Map(),previous:new Map()};
    }
  }
  if(count===0)return {current:new Map(),previous:new Map()};
  const ema9=emaSeries(closes,9),ema21=emaSeries(closes,21),rsi14=rsiSeries(closes,14);
  const readAt=(index:number,isCurrent:boolean):Map<string,number|undefined>=>{
    const values=new Map<string,number|undefined>();
    if(index<0||index>=count)return values;
    const candle=candles[index];
    const close=Number(closes[index]);
    // A confirmed close is authoritative for confirmed-bar decisions; never let an
    // LTP snapshot replace its close after the bar has been finalized.
    const price=isCurrent?(context.barConfirmed===true?close:(safeFinite(context.price)??close)):close;
    const e9=ema9[index],e21=ema21[index];
    values.set('price',price);
    values.set('prediction_confidence',safeFinite(context.prediction?.confidence));
    values.set('prediction_bullish',safeFinite(context.prediction?.bullishProbability));
    values.set('prediction_bearish',safeFinite(context.prediction?.bearishProbability));
    values.set('pcr',safeFinite(context.pcr));
    values.set('oi',safeFinite(context.oi));
    const vwap=safeFinite(context.vwap);
    values.set('vwap_distance_pct',vwap!==undefined&&vwap!==0?((price/vwap)-1)*100:undefined);
    values.set('ema9',Number.isFinite(e9)?e9:undefined);
    values.set('ema21',Number.isFinite(e21)?e21:undefined);
    values.set('ema_spread_pct',Number.isFinite(e9)&&Number.isFinite(e21)&&e21!==0?((e9/e21)-1)*100:undefined);
    values.set('rsi14',Number.isFinite(rsi14[index])?rsi14[index]:undefined);
    if(index>=20){
      let volumeSum=0,priorHigh=Number.NEGATIVE_INFINITY,priorLow=Number.POSITIVE_INFINITY;
      for(let j=index-20;j<index;j++){
        volumeSum+=Number(volumes[j]);
        priorHigh=Math.max(priorHigh,Number(highs[j]));
        priorLow=Math.min(priorLow,Number(lows[j]));
      }
      const averageVolume=volumeSum/20;
      values.set('volume_ratio',averageVolume>0?Number(volumes[index])/averageVolume:undefined);
      values.set('range_breakout_up',price>priorHigh?1:0);
      values.set('range_breakout_down',price<priorLow?1:0);
    }else{
      values.set('volume_ratio',undefined);
      values.set('range_breakout_up',undefined);
      values.set('range_breakout_down',undefined);
    }
    values.set('volume',safeFinite(volumes[index]));
    return values;
  };
  return {current:readAt(count-1,true),previous:readAt(count-2,false)};
}
function compare(actual:number,threshold:number,operator:AutomationCondition['operator']):boolean {
  switch(operator){
    case '>':return actual>threshold;
    case '<':return actual<threshold;
    case '>=':return actual>=threshold;
    case '<=':return actual<=threshold;
    case '=':return Math.abs(actual-threshold)<1e-9;
    default:return false;
  }
}

type ConditionTreeChild = number | ConditionTreeGroup;
type ConditionTreeGroup = {id:string;logic:'ALL'|'ANY';children:ConditionTreeChild[]};

/** Combine flat condition results according to each leaf's optional nested ALL/ANY path. */
function matchAutomationConditionTree(
  conditions:readonly AutomationCondition[],
  results:readonly AutomationConditionResult[],
  rootLogic:'ALL'|'ANY',
):Readonly<{matched:boolean;error?:string}> {
  if(conditions.length!==results.length)return {matched:false,error:'condition_tree_result_mismatch'};
  const root:ConditionTreeChild[]=[];
  const groups=new Map<string,ConditionTreeGroup>();
  for(let index=0;index<conditions.length;index+=1){
    const path=conditions[index]!.groupPath??[];
    if(path.length>8)return {matched:false,error:'condition_group_depth_exceeded'};
    const visited=new Set<string>();
    let children=root;
    let parentKey='root';
    for(const segment of path){
      const id=segment.id.trim();
      if(!/^[A-Za-z0-9_-]{1,80}$/.test(id)||visited.has(id)||(segment.logic!=='ALL'&&segment.logic!=='ANY'))return {matched:false,error:'invalid_condition_group_path'};
      visited.add(id);
      const key=parentKey+'/'+id;
      let group=groups.get(key);
      if(!group){
        group={id,logic:segment.logic,children:[]};
        groups.set(key,group);
        children.push(group);
      }else if(group.logic!==segment.logic){
        return {matched:false,error:'condition_group_logic_conflict'};
      }
      children=group.children;
      parentKey=key;
    }
    children.push(index);
  }
  const evaluate=(children:readonly ConditionTreeChild[],logic:'ALL'|'ANY'):boolean=>{
    if(!children.length)return false;
    const values=children.map(child=>typeof child==='number'
      ?results[child]?.passed===true
      :evaluate(child.children,child.logic));
    return logic==='ALL'?values.every(Boolean):values.some(Boolean);
  };
  return {matched:evaluate(root,rootLogic)};
}

function evaluateAutomationWithFrame(rule:AutomationRule,context:AutomationContext,now:number,frame:ReturnType<typeof buildAutomationFeatureFrame>,preview=false):AutomationEvaluation {
  const featureValues=Object.fromEntries([...frame.current.entries()].map(([name,value])=>[name,value??null]));
  const noAction=(reason:string,results:AutomationConditionResult[]=[]):AutomationEvaluation=>({
    triggered:false,results,actions:[],blockedActions:[],reason,featureValues,
  });
  if(!preview&&!isAutomationExecutionEnabled(rule.lifecycle))return noAction('lifecycle:'+rule.lifecycle);
  if(!preview&&(!rule.enabled||rule.mode==='Off'))return noAction('disabled');
  if(!Array.isArray(rule.conditions)||rule.conditions.length===0)return noAction('no_conditions');
  if(!Number.isFinite(now)||now<=0)return noAction('invalid_evaluation_time');

  const cooldownMs=Math.max(0,Number(rule.cooldownSeconds)||0)*1000;
  if(!preview&&Number.isFinite(rule.lastRunAt)&&rule.lastRunAt!>0&&now-rule.lastRunAt!<cooldownMs)return noAction('cooldown');

  const dayKey=marketDayKey(now,context,true);
  // The supplied sessionDate belongs to this evaluation only. Bucket saved timestamps
  // by their own exchange-local date to prevent prior-session runs consuming today's budget.
  const runTimestamps=(Array.isArray(rule.runTimestamps)?rule.runTimestamps:[])
    .filter(value=>Number.isFinite(value)&&value>0&&marketDayKey(value,context,false)===dayKey);
  if(!preview&&runTimestamps.length>=Math.max(0,Math.floor(Number(rule.maxRunsPerDay)||0)))return noAction('max_runs_per_day');

  const currentBarIndex=Number.isInteger(context.barIndex)?context.barIndex:(context.columns?.length??context.candles.length)-1;
  const lastCandle=context.candles.at(-1);
  const rawBarTimestamp=lastCandle?.timestamp??context.columns?.time?.[currentBarIndex]??context.timestamp;
  const canonicalBarTimestamp=timestampMs(rawBarTimestamp);
  // Absolute candle time, not array index or packet revision, is the idempotency key:
  // older-history prepend and reconnect corrections must not turn the same candle into a new event.
  const barIdentity=canonicalBarTimestamp!==undefined?String(canonicalBarTimestamp):'index:'+String(currentBarIndex);
  const barKey=[context.symbol,String(context.timeframe||''),barIdentity].join('|');
  if(!preview&&rule.lastRunBarKey&&rule.lastRunBarKey===barKey)return noAction('duplicate_bar_event');

  const results:AutomationConditionResult[]=rule.conditions.map(condition=>{
    const actualValue=frame.current.get(condition.field);
    const previousValue=frame.previous.get(condition.field);
    const actual=actualValue!==undefined&&Number.isFinite(actualValue)?actualValue:null;
    const previousActual=previousValue!==undefined&&Number.isFinite(previousValue)?previousValue:null;
    if(actual===null)return {...condition,actual,previousActual,passed:false,error:'unknown_or_unavailable_field'};

    // A condition value may be a numeric literal or another named feature. This lets
    // "EMA 9 crosses_above EMA 21" use the same precomputed current/previous frame,
    // rather than reparsing candles or accidentally coercing an unknown field to zero.
    const literalThreshold=safeFinite(condition.value);
    const referenceField=literalThreshold===undefined&&typeof condition.value==='string'
      ?condition.value.trim():undefined;
    const currentReference=referenceField?frame.current.get(referenceField):undefined;
    const previousReference=referenceField?frame.previous.get(referenceField):undefined;
    if(referenceField&&!referenceField.length)return {...condition,actual,previousActual,passed:false,error:'condition_value_must_be_finite_number'};
    if(referenceField&&(currentReference===undefined||!Number.isFinite(currentReference))){
      return {...condition,actual,previousActual,passed:false,error:'unknown_or_unavailable_reference_field'};
    }
    const threshold=literalThreshold??currentReference;
    const previousThreshold=literalThreshold??previousReference;
    if(threshold===undefined||!Number.isFinite(threshold)){
      return {...condition,actual,previousActual,passed:false,error:'condition_value_must_be_finite_number'};
    }
    if(condition.operator==='crosses_above'||condition.operator==='crosses_below'){
      if(context.barConfirmed!==true)return {...condition,actual,previousActual,passed:false,error:'confirmed_bar_required'};
      if(previousActual===null)return {...condition,actual,previousActual,passed:false,error:'previous_bar_value_unavailable'};
      if(previousThreshold===undefined||!Number.isFinite(previousThreshold)){
        return {...condition,actual,previousActual,passed:false,error:referenceField?'previous_reference_field_unavailable':'previous_bar_threshold_unavailable'};
      }
      const passed=condition.operator==='crosses_above'
        ?previousActual<=previousThreshold&&actual>threshold
        :previousActual>=previousThreshold&&actual<threshold;
      return {...condition,actual,previousActual,passed};
    }
    if(referenceField)return {...condition,actual,previousActual,passed:compare(actual,threshold,condition.operator)};
    return {...condition,actual,previousActual,passed:compare(actual,threshold,condition.operator)};
  });

  const treeMatch=matchAutomationConditionTree(rule.conditions,results,rule.logic);
  if(!treeMatch.matched)return noAction(treeMatch.error??(results.some(result=>result.error==='confirmed_bar_required')?'confirmed_bar_required':'conditions_not_met'),results);

  // A real order intent is only exposed by an explicitly live, armed execution context.
  // Paper/history/replay can still emit signals/notifications but cannot request a broker order.
  const canSubmitLiveOrder=!preview&&rule.mode==='Live'&&isAutomationLive(rule.lifecycle)
    &&rule.allowOrderExecution&&!rule.requireConfirmation&&context.executionMode==='live'
    &&context.barConfirmed===true&&canonicalBarTimestamp!==undefined;
  const actions:AutomationAction[]=[];
  const blockedActions:AutomationAction[]=[];
  for(const action of rule.actions){
    if(action.type==='PLACE_ORDER'&&!canSubmitLiveOrder){blockedActions.push(action);continue;}
    actions.push(action);
  }
  const nextRuns=[...runTimestamps,now].slice(-500);
  // The evaluator owns the guard state so a host can persist it atomically with the rule after this accepted run.
  if(!preview){rule.runTimestamps=nextRuns;rule.lastRunAt=now;rule.lastRunBarKey=barKey;}
  return {
    triggered:true,results,actions,blockedActions,
    reason:blockedActions.length?(context.barConfirmed!==true?'matched_order_action_blocked_unconfirmed_bar':canonicalBarTimestamp===undefined?'matched_order_action_blocked_missing_bar_timestamp':'matched_order_action_blocked_by_execution_boundary'):'matched',
    runTimestamps:nextRuns,lastRunAt:now,lastRunBarKey:barKey,featureValues,
  };
}

/** Parse and validate a bounded confirmed OHLCV snapshot for dry-run evaluation. */
export function parseAutomationDryRunContext(input:unknown):AutomationContext {
  if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('Dry-run data must be a JSON object.');
  const value=input as Record<string,unknown>;
  const symbol=typeof value.symbol==='string'?value.symbol.trim().toUpperCase():'';
  const timeframe=typeof value.timeframe==='string'?value.timeframe.trim():'';
  if(!symbol||symbol.length>128)throw new Error('Dry-run symbol is required and must be at most 128 characters.');
  if(!timeframe||timeframe.length>32)throw new Error('Dry-run timeframe is required and must be at most 32 characters.');
  if(!Array.isArray(value.candles)||value.candles.length<1||value.candles.length>2000)throw new Error('Provide between 1 and 2,000 real OHLCV candles from the chart/history export.');
  const candles:HistoricalCandle[]=value.candles.map((item,index)=>{
    if(!item||typeof item!=='object'||Array.isArray(item))throw new Error('Candle '+(index+1)+' must be an object.');
    const row=item as Record<string,unknown>,rawTimestamp=row.timestamp??row.time;
    const timestamp=typeof rawTimestamp==='number'?new Date(rawTimestamp>1e12?rawTimestamp:rawTimestamp*1000).toISOString():typeof rawTimestamp==='string'?rawTimestamp.trim():'';
    if(!timestamp||!Number.isFinite(Date.parse(timestamp)))throw new Error('Candle '+(index+1)+' needs a valid timestamp.');
    const open=Number(row.open),high=Number(row.high),low=Number(row.low),close=Number(row.close),volume=Number(row.volume);
    if(![open,high,low,close,volume].every(Number.isFinite))throw new Error('Candle '+(index+1)+' needs finite OHLCV values.');
    if(high<Math.max(open,close,low)||low>Math.min(open,close,high)||volume<0)throw new Error('Candle '+(index+1)+' has invalid OHLC bounds or negative volume.');
    return {timestamp,open,high,low,close,volume,source:'unknown',phase:'historical',confirmed:true};
  });
  const optionalNumber=(name:string):number|undefined=>{if(value[name]===undefined||value[name]===null||value[name]==='')return undefined;const n=Number(value[name]);if(!Number.isFinite(n))throw new Error('Dry-run '+name+' must be finite.');return n;};
  const last=candles[candles.length-1],price=optionalNumber('price'),vwap=optionalNumber('vwap'),oi=optionalNumber('oi'),pcr=optionalNumber('pcr');
  const barIndex=value.barIndex===undefined?candles.length-1:Number(value.barIndex);
  if(!Number.isSafeInteger(barIndex)||barIndex<0)throw new Error('Dry-run barIndex must be non-negative.');
  return {symbol,timeframe,candles,price:price??last.close,timestamp:Date.parse(last.timestamp),barIndex,barConfirmed:true,executionMode:'historical',
    ...(typeof value.exchangeTimezone==='string'?{exchangeTimezone:value.exchangeTimezone}:{}),
    ...(typeof value.sessionDate==='string'?{sessionDate:value.sessionDate}:{}),
    ...(vwap!==undefined?{vwap}:{}),...(oi!==undefined?{oi}:{}),...(pcr!==undefined?{pcr}:{})};
}
/** Evaluate the real conditions without changing persisted state or permitting broker actions. */
export function previewAutomation(rule:AutomationRule,context:AutomationContext,now=Date.now()):AutomationEvaluation {
  const copy:AutomationRule={...rule,runTimestamps:[...(rule.runTimestamps??[])],lifecycleHistory:[...(rule.lifecycleHistory??[])]};
  const previewContext:AutomationContext={...context,executionMode:'historical',barConfirmed:true};
  return evaluateAutomationWithFrame(copy,previewContext,now,buildAutomationFeatureFrame(previewContext),true);
}
/** Match an event source before running the shared condition evaluator. */
export function matchAutomationTrigger(
  rule:AutomationRule,
  context:AutomationContext,
  event:AutomationTriggerEvent,
):Readonly<{matched:boolean;reason:string}> {
  const trigger=rule.triggerType??'price_condition';
  switch(trigger){
    case 'price_condition':
      return event.kind==='market_bar'
        ?{matched:true,reason:'market_bar'}
        :{matched:false,reason:'market_bar_required'};
    case 'confirmed_bar':
      return event.kind==='market_bar'&&event.confirmed===true&&context.barConfirmed===true
        ?{matched:true,reason:'confirmed_bar'}
        :{matched:false,reason:'confirmed_bar_required'};
    case 'indicator_signal':
      return event.kind==='indicator_signal'&&event.confirmed===true&&context.barConfirmed===true
        ?{matched:true,reason:'confirmed_indicator_signal'}
        :{matched:false,reason:'confirmed_indicator_signal_required'};
    case 'schedule':
      return event.kind==='schedule'&&event.hostVerified===true&&Number.isFinite(Date.parse(event.scheduledAt))&&Boolean(event.eventId)
        ?{matched:true,reason:'verified_schedule'}
        :{matched:false,reason:'verified_schedule_event_required'};
    case 'order_event':
      return event.kind==='order_event'&&event.hostVerified===true&&Boolean(event.status.trim())&&Boolean(event.eventId)
        ?{matched:true,reason:'verified_order_event'}
        :{matched:false,reason:'verified_order_event_required'};
    case 'webhook':
      return event.kind==='webhook'&&event.hostVerified===true&&Boolean(event.source.trim())&&Boolean(event.eventId)
        ?{matched:true,reason:'verified_webhook'}
        :{matched:false,reason:'authenticated_webhook_required'};
  }
}

/** Dry-run entry point: trigger routing and conditions are evaluated, but no action is executed. */
export function previewAutomationEvent(
  rule:AutomationRule,
  context:AutomationContext,
  event:AutomationTriggerEvent,
  now=Date.now(),
):AutomationEvaluation {
  const match=matchAutomationTrigger(rule,context,event);
  if(!match.matched){
    return {triggered:false,results:[],actions:[],blockedActions:[],reason:'trigger_not_matched:'+match.reason,featureValues:{}};
  }
  const eventContext={...context,...(event.eventId?{eventId:event.eventId}:{})};
  return previewAutomation(rule,eventContext,now);
}

/** Production event adapter entry point. Live order eligibility remains governed by evaluateAutomation. */
export function evaluateAutomationEvent(
  rule:AutomationRule,
  context:AutomationContext,
  event:AutomationTriggerEvent,
  now=Date.now(),
):AutomationEvaluation {
  const match=matchAutomationTrigger(rule,context,event);
  if(!match.matched){
    return {triggered:false,results:[],actions:[],blockedActions:[],reason:'trigger_not_matched:'+match.reason,featureValues:{}};
  }
  const eventContext={...context,...(event.eventId?{eventId:event.eventId}:{})};
  return evaluateAutomation(rule,eventContext,now);
}

/** Parse an optional trigger event supplied with a dry-run OHLCV snapshot. */
export function parseAutomationDryRunTriggerEvent(input:unknown,context:AutomationContext,triggerType:AutomationTriggerType='price_condition'):AutomationTriggerEvent {
  if(input===undefined||input===null){
    if(triggerType==='price_condition')return {kind:'market_bar',confirmed:context.barConfirmed===true};
    if(triggerType==='confirmed_bar')return {kind:'market_bar',confirmed:context.barConfirmed===true};
    throw new Error('This trigger requires a triggerEvent object in the dry-run JSON.');
  }
  if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('triggerEvent must be a JSON object.');
  const value=input as Record<string,unknown>,eventId=typeof value.eventId==='string'?value.eventId.trim():'dry-run-event';
  switch(value.kind){
    case 'market_bar':
      if(typeof value.confirmed!=='boolean')throw new Error('market_bar triggerEvent requires a confirmed boolean.');
      return {kind:'market_bar',confirmed:value.confirmed,eventId};
    case 'indicator_signal': {
      const signals:readonly string[]=['BUY_CE','BUY_PE','SELL_CE','SELL_PE','LONG','SHORT','ALERT'];
      if(typeof value.signal!=='string'||!signals.includes(value.signal))throw new Error('indicator_signal triggerEvent requires a supported signal.');
      if(typeof value.confirmed!=='boolean')throw new Error('indicator_signal triggerEvent requires a confirmed boolean.');
      return {kind:'indicator_signal',signal:value.signal as AutomationSignal,confirmed:value.confirmed,eventId};
    }
    case 'schedule':
      if(typeof value.scheduledAt!=='string'||typeof value.hostVerified!=='boolean')throw new Error('schedule triggerEvent requires scheduledAt and hostVerified.');
      return {kind:'schedule',scheduledAt:value.scheduledAt,hostVerified:value.hostVerified,eventId};
    case 'order_event':
      if(typeof value.status!=='string'||typeof value.hostVerified!=='boolean')throw new Error('order_event triggerEvent requires status and hostVerified.');
      return {kind:'order_event',status:value.status,hostVerified:value.hostVerified,eventId};
    case 'webhook':
      if(typeof value.source!=='string'||typeof value.hostVerified!=='boolean')throw new Error('webhook triggerEvent requires source and hostVerified.');
      return {kind:'webhook',source:value.source,hostVerified:value.hostVerified,eventId};
    default:
      throw new Error('triggerEvent.kind must be market_bar, indicator_signal, schedule, order_event or webhook.');
  }
}

/** Evaluate one rule using the shared feature frame and canonical CoreSpirit kernels. */
export function evaluateAutomation(rule:AutomationRule,context:AutomationContext,now=Date.now()):AutomationEvaluation {
  return evaluateAutomationWithFrame(rule,context,now,buildAutomationFeatureFrame(context));
}

/**
 * Production hosts evaluating a rule set for the same market bar should use this
 * batch API: EMA/RSI and shared features are calculated once, then every rule reads
 * the same immutable current/previous feature snapshots.
 */
export function evaluateAutomationBatch(
  rules:readonly AutomationRule[],
  context:AutomationContext,
  now=Date.now(),
):AutomationEvaluation[] {
  const frame=buildAutomationFeatureFrame(context);
  return rules.map(rule=>evaluateAutomationWithFrame(rule,context,now,frame));
}

export const automationPresets:AutomationRule[]=[
 {id:'simple-price-alert',name:'Simple Price Alert',enabled:false,mode:'Paper',lifecycle:'CREATED',logic:'ALL',cooldownSeconds:60,maxRunsPerDay:20,allowOrderExecution:false,requireConfirmation:true,conditions:[{field:'price',operator:'>=',value:0}],actions:[{type:'NOTIFY',payload:{message:'Price condition matched.'}}]},
 {id:'ema-trend-alert',name:'EMA 9 / 21 Trend Alert',enabled:false,mode:'Paper',lifecycle:'CREATED',logic:'ALL',cooldownSeconds:300,maxRunsPerDay:10,allowOrderExecution:false,requireConfirmation:true,conditions:[{field:'ema_spread_pct',operator:'>',value:0}],actions:[{type:'SIGNAL',signal:'LONG'},{type:'NOTIFY',payload:{message:'EMA trend condition matched.'}}]},
 {id:'rsi-overbought',name:'RSI 14 Overbought Alert',enabled:false,mode:'Paper',lifecycle:'CREATED',logic:'ALL',cooldownSeconds:300,maxRunsPerDay:10,allowOrderExecution:false,requireConfirmation:true,conditions:[{field:'rsi14',operator:'>=',value:70}],actions:[{type:'NOTIFY',payload:{message:'RSI reached overbought zone.'}}]},
 {id:'breakout-alert',name:'Range Breakout Alert',enabled:false,mode:'Paper',lifecycle:'CREATED',logic:'ANY',cooldownSeconds:300,maxRunsPerDay:10,allowOrderExecution:false,requireConfirmation:true,conditions:[{field:'range_breakout_up',operator:'=',value:1},{field:'range_breakout_down',operator:'=',value:1}],actions:[{type:'SIGNAL',signal:'ALERT'},{type:'NOTIFY',payload:{message:'20-bar range breakout detected.'}}]},
];
export function starterPredictionRule():AutomationRule{return {id:'prediction-breakout',name:'NIFTY Prediction Breakout',enabled:false,mode:'Paper',lifecycle:'CREATED',logic:'ALL',cooldownSeconds:300,maxRunsPerDay:5,allowOrderExecution:false,requireConfirmation:true,conditions:[{field:'prediction_bullish',operator:'>=',value:.75},{field:'prediction_confidence',operator:'>=',value:.7}],actions:[{type:'SIGNAL',signal:'BUY_CE'},{type:'ORDER_TICKET',payload:{targetPct:.8,stopLossPct:.4,trailingStop:true}},{type:'NOTIFY',payload:{message:'Prediction breakout conditions matched.'}}]};}
