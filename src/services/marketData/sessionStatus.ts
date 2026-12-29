import { getChartSessionCalendar, setChartSessionCalendar } from './sessionCalendarStore';
import { tradingApi, readTradingApiJson } from '../http/tradingApi';

export type MarketSessionState = 'open' | 'before-open' | 'closed' | 'unavailable';
export type MarketSessionView = Readonly<{ state: MarketSessionState; label: string; detail: string }>;

type SessionCalendarPayload = { success?: boolean; sessionCalendar?: unknown };

function unavailable(): MarketSessionView {
  return { state:'unavailable', label:'Schedule unavailable', detail:'Waiting for a complete, server-resolved exchange calendar. No regular-session hours are assumed.' };
}

export async function refreshMarketSessionCalendar(symbol: string, signal?: AbortSignal): Promise<boolean> {
  const normalized = String(symbol || '').trim().toUpperCase();
  if (!normalized) return false;
  const cachedCalendar=getChartSessionCalendar(normalized);
  if (cachedCalendar?.calendarComplete) return true;
  const params = new URLSearchParams({ instrument_key: normalized, interval:'D', limit:'2' });
  const response = await tradingApi('/api/trading/fyers/historical?' + params.toString(), { signal, cache:'no-store' });
  const payload = await readTradingApiJson<SessionCalendarPayload>(response);
  if (!response.ok || payload?.success !== true || !payload.sessionCalendar) return false;
  setChartSessionCalendar(normalized,payload.sessionCalendar);
  return getChartSessionCalendar(normalized)?.calendarComplete === true;
}

function formatMinute(value: number): string {
  return String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
}

export function getMarketSessionView(symbol: string, nowMs = Date.now()): MarketSessionView {
  const calendar=getChartSessionCalendar(symbol);
  if(!calendar||!calendar.calendarComplete||!Number.isFinite(nowMs))return unavailable();
  try {
    const parts=new Intl.DateTimeFormat('en-GB',{
      timeZone:calendar.timezone,year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',
      hour:'2-digit',minute:'2-digit',hourCycle:'h23',
    }).formatToParts(new Date(nowMs));
    const value=(type:Intl.DateTimeFormatPartTypes)=>parts.find(part=>part.type===type)?.value??'';
    const year=value('year'),month=value('month'),day=value('day'),weekday=value('weekday');
    const hour=Number(value('hour')),minute=Number(value('minute'));
    if(!year||!month||!day||!Number.isInteger(hour)||!Number.isInteger(minute))return unavailable();
    const date=year+'-'+month+'-'+day;
    const special=calendar.specialSessions.find(session=>session.date===date);
    const openMinute=special?.openMinute??calendar.sessionOpenMinute;
    const closeMinute=special?.closeMinute??calendar.sessionCloseMinute;
    const zone=calendar.timezone==='Asia/Kolkata'?'IST':calendar.timezone;
    const hours=formatMinute(openMinute)+'–'+formatMinute(closeMinute)+' '+zone;
    if(!special&&(weekday==='Sat'||weekday==='Sun'||calendar.calendarHolidays.includes(date))){
      const reason=weekday==='Sat'||weekday==='Sun'?'Weekend closure':'Exchange holiday';
      return {state:'closed',label:'Closed',detail:reason+' · '+date+' · '+hours};
    }
    const currentMinute=hour*60+minute;
    if(currentMinute>=openMinute&&currentMinute<closeMinute){
      return {state:'open',label:special?'Special session · open':'Open',detail:(special?'Special exchange session':'Regular exchange session')+' · '+hours+' · closes at '+formatMinute(closeMinute)};
    }
    if(currentMinute<openMinute){
      return {state:'before-open',label:'Before open',detail:(special?'Special exchange session':'Regular exchange session')+' · '+hours+' · opens at '+formatMinute(openMinute)};
    }
    return {state:'closed',label:'Closed',detail:'Session ended · '+hours+' · next session is subject to the exchange calendar'};
  }catch{return unavailable();}
}
