/**
 * Deterministic bar-time, timezone and market-session built-ins.
 *
 * Calendar interpretation is always explicit: use the runtime's timezone and
 * exchange calendar. No host wall-clock time or network calendar is consulted.
 */
import {
  isSessionTradingDay,
  resolveSessionCalendarForTimezone,
  type CoreSpiritSessionWindow,
} from './sessionCalendar';
import { resolveSession } from './session';

export type CoreSpiritTimeExecution=Readonly<{handled:boolean;value?:unknown}>;
export type PineTimeContext=Readonly<{
  timestamp:string|number;
  timezone:string;
  sessionCalendar?:CoreSpiritSessionWindow;
}>;
const NAMES=new Set([
  'pine.time.time','pine.time.year','pine.time.month','pine.time.dayofmonth',
  'pine.time.dayofweek','pine.time.weekofyear','pine.time.hour','pine.time.minute',
  'pine.time.second','pine.time.timestamp','pine.time.timezone_offset',
  'pine.time.market_date','pine.time.session_phase','pine.time.session_is_open',
  'pine.time.is_trading_day',
]);
type Parts={year:number;month:number;day:number;hour:number;minute:number;second:number;weekday:number};
function epochMillis(value:string|number):number {
  const numeric=Number(value);
  if(Number.isFinite(numeric))return numeric>=1e11?numeric:numeric*1000;
  const parsed=Date.parse(String(value));
  return Number.isFinite(parsed)?parsed:Number.NaN;
}
function parseParts(epoch:number,timezone:string):Parts {
  const date=new Date(epoch);
  if(!Number.isFinite(epoch)||!Number.isFinite(date.getTime()))throw new RangeError('time operation requires a valid bar timestamp');
  let formatter:Intl.DateTimeFormat;
  try {
    formatter=new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn',{
      timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',
      hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',
    });
  } catch { throw new RangeError('Invalid IANA timezone: '+timezone); }
  const fields=formatter.formatToParts(date);
  const read=(name:string)=>Number(fields.find(x=>x.type===name)?.value);
  const weekday=new Date(Date.UTC(read('year'),read('month')-1,read('day'))).getUTCDay();
  return {year:read('year'),month:read('month'),day:read('day'),hour:read('hour'),minute:read('minute'),second:read('second'),weekday};
}
function utcEpoch(year:number,month:number,day:number,hour:number,minute:number,second:number):number {
  const date=new Date(0);
  date.setUTCFullYear(year,month-1,day);
  date.setUTCHours(hour,minute,second,0);
  return date.getTime();
}
function isoWeek(parts:Parts):number {
  const date=new Date(utcEpoch(parts.year,parts.month,parts.day,0,0,0));
  const day=date.getUTCDay()||7;
  date.setUTCDate(date.getUTCDate()+4-day);
  const first=utcEpoch(date.getUTCFullYear(),1,1,0,0,0);
  return Math.ceil((((date.getTime()-first)/86_400_000)+1)/7);
}
function localTimestamp(args:readonly unknown[]):number {
  const timezone=String(args[0]??'UTC');
  const year=Number(args[1]),month=Number(args[2]),day=Number(args[3]);
  const hour=Number(args[4]??0),minute=Number(args[5]??0),second=Number(args[6]??0);
  const values=[year,month,day,hour,minute,second];
  if(!values.every(Number.isInteger)||year<1||year>9999||month<1||month>12||day<1||day>31||hour<0||hour>23||minute<0||minute>59||second<0||second>59)
    throw new RangeError('time.timestamp requires valid integer calendar components');
  const target=utcEpoch(year,month,day,hour,minute,second);
  const check=new Date(target);
  if(check.getUTCFullYear()!==year||check.getUTCMonth()!==month-1||check.getUTCDate()!==day)
    throw new RangeError('time.timestamp received an invalid calendar date');
  // Fixed-point correction maps the requested wall-clock tuple into UTC using
  // the IANA zone's actual offset at the target date (including DST).
  let candidate=target;
  for(let i=0;i<5;i++){
    const p=parseParts(candidate,timezone);
    const represented=Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second);
    const correction=target-represented;
    if(correction===0)return candidate;
    candidate+=correction;
  }
  const finalParts=parseParts(candidate,timezone);
  if(finalParts.year!==year||finalParts.month!==month||finalParts.day!==day||
     finalParts.hour!==hour||finalParts.minute!==minute||finalParts.second!==second)
    throw new RangeError('time.timestamp refers to a nonexistent local time in timezone '+timezone);
  return candidate;
}
function localTimezoneOffset(epoch:number,timezone:string,parts:Parts):number {
  const represented=Date.UTC(parts.year,parts.month-1,parts.day,parts.hour,parts.minute,parts.second);
  return Math.round((represented-Math.floor(epoch/1000)*1000)/60_000);
}

export function executeCoreSpiritTimeBuiltin(
  name:string,
  args:readonly unknown[],
  context:PineTimeContext,
):CoreSpiritTimeExecution {
  if(!NAMES.has(name))return Object.freeze({handled:false});
  let value:unknown=null;
  const epoch=epochMillis(context.timestamp);
  const timezone=String(args[0]??context.timezone??'Asia/Kolkata');
  switch(name){
    case 'pine.time.time':
      value=Number.isFinite(epoch)?Math.trunc(epoch):null;break;
    case 'pine.time.timestamp':
      value=localTimestamp(args);break;
    case 'pine.time.year':case 'pine.time.month':case 'pine.time.dayofmonth':
    case 'pine.time.dayofweek':case 'pine.time.weekofyear':case 'pine.time.hour':
    case 'pine.time.minute':case 'pine.time.second':case 'pine.time.timezone_offset':{
      const p=parseParts(epoch,timezone);
      if(name==='pine.time.year')value=p.year;
      else if(name==='pine.time.month')value=p.month;
      else if(name==='pine.time.dayofmonth')value=p.day;
      else if(name==='pine.time.dayofweek')value=p.weekday+1;
      else if(name==='pine.time.weekofyear')value=isoWeek(p);
      else if(name==='pine.time.hour')value=p.hour;
      else if(name==='pine.time.minute')value=p.minute;
      else if(name==='pine.time.second')value=p.second;
      else value=localTimezoneOffset(epoch,timezone,p);
      break;
    }
    case 'pine.time.market_date':
    case 'pine.time.session_phase':
    case 'pine.time.session_is_open':
    case 'pine.time.is_trading_day':{
      const session=resolveSession(epoch,timezone,context.sessionCalendar);
      if(name==='pine.time.market_date')value=session.marketDate||null;
      else if(name==='pine.time.session_phase')value=session.phase;
      else if(name==='pine.time.session_is_open')value=session.isOpen;
      else {
        const calendar=context.sessionCalendar??resolveSessionCalendarForTimezone(timezone);
        value=calendar?isSessionTradingDay(calendar,session.marketDate):false;
      }
      break;
    }
  }
  return Object.freeze({handled:true,value});
}
