import assert from 'node:assert/strict';
import {runCoreSpiritPineStrategySimulation,coreSpiritPineStrategyCommandsToSimulationActions} from './pineStrategySimulationAdapter.ts';

const bars=[
 {timestamp:'2026-01-01T09:15:00.000Z',open:100,high:102,low:99,close:101,volume:1000},
 {timestamp:'2026-01-01T09:20:00.000Z',open:101,high:104,low:100,close:103,volume:1000},
 {timestamp:'2026-01-01T09:25:00.000Z',open:103,high:105,low:98,close:99,volume:1000},
 {timestamp:'2026-01-01T09:30:00.000Z',open:99,high:101,low:97,close:100,volume:1000},
 {timestamp:'2026-01-01T09:35:00.000Z',open:100,high:103,low:99,close:102,volume:1000},
];
const datasets=[{symbol:'NSE:TEST',timeframe:'5m',bars}];
const stamp=(index)=>Date.parse(bars[index].timestamp);
const command=(id,command,args,index)=>({
 kind:'event',id,time:stamp(index)/1000,name:'strategy.'+command,
 metadata:{coreSpiritStrategyCommand:{
  version:1,command,programId:'pine-program-1',symbol:'NSE:TEST',timeframe:'5m',
  barIndex:index,barTimestampMs:stamp(index),revision:0,sourceCallId:id,args,
 }},
});
const outputs=[
 command('entry-event','entry',['Long','long',2],0),
 command('pending-event','order',['Pending','long',2,90],0),
 command('exit-event','exit',['Exit','Long',2,null,null,105,null,98],2),
 command('cancel-event','cancel',['Pending'],2),
];
const result=runCoreSpiritPineStrategySimulation({
 strategyId:'strategy-backtest-1',sourceProgramChecksum:'a'.repeat(64),datasetId:'bars-v1',
 datasets,outputs,defaultQuantity:1,instrumentRules:{'NSE:TEST':{lotSize:1,tickSize:0.01,exchange:'NSE'}},
 config:{slippageBps:0,spreadBps:0,brokeragePerOrder:0,maxParticipationRate:1,allowShort:false},
});
assert.equal(result.simulation.environment,'simulation');
assert.equal(result.simulation.executionAuthority,'simulation-only');
assert.ok(result.actions.some(action=>action.kind==='submit'&&action.intent.entryId==='Long'));
assert.ok(result.actions.some(action=>action.kind==='exit'&&action.entryId==='Long'));
assert.ok(result.actions.some(action=>action.kind==='cancel'&&action.entryId==='Pending'));
assert.ok(result.simulation.ledger.some(event=>event.eventType==='fill'&&event.orderId==='entry-event'));
assert.ok(result.simulation.ledger.some(event=>event.eventType==='protective_exit'&&event.orderId==='exit-event'));
assert.ok(result.simulation.ledger.some(event=>event.eventType==='order_cancelled'&&event.orderId==='pending-event'));
assert.equal(result.simulation.closedTrades.length,1);
assert.ok(result.simulation.ledger.every(event=>event.simulated===true&&event.executionAuthority==='simulation-only'));
assert.equal(result.diagnostics.length,0);
assert.ok(result.metrics,'multi-bar strategy runs expose performance analytics');
assert.equal(result.metrics.observations,bars.length);

const trail=coreSpiritPineStrategyCommandsToSimulationActions([
 command('trail-event','exit',['Exit','Long',undefined,undefined,undefined,undefined,undefined,undefined,105,undefined,2],2),
],{defaultQuantity:1,datasets,tickSizeBySymbol:{'NSE:TEST':1}});
assert.equal(trail.actions[0]?.kind,'exit','valid trailing-stop parameters are compiled into an auditable simulator action');
assert.equal(trail.actions[0]?.trailPrice,105);
assert.equal(trail.actions[0]?.trailOffset,2);
assert.equal(trail.diagnostics.length,0);
const immediate=coreSpiritPineStrategyCommandsToSimulationActions([
 command('immediate-event','close',['Long',undefined,1,undefined,undefined,true],2),
],{defaultQuantity:1,datasets});
assert.equal(immediate.actions[0]?.kind,'reject','same-bar close must not be silently shifted');
assert.match(immediate.diagnostics[0]??'',/immediately=true/);

const duplicate=coreSpiritPineStrategyCommandsToSimulationActions([
 command('same-event','entry',['Long','long',1],0),
 command('same-event','entry',['Long','long',1],0),
],{defaultQuantity:1,datasets});
assert.equal(duplicate.actions.length,1,'repeated output identity cannot submit a duplicate simulation action');

const magnifierBars=bars.slice(0,2);
const magnifierIntrabars=Array.from({length:10},(_,index)=>{
 const timestamp=stamp(0)+index*60_000;
 const open=100+index;
 return {timestamp,open,high:open+1,low:open-1,close:open+0.5,volume:1000};
});
const magnifierDataset=[{symbol:'NSE:TEST',timeframe:'5m',bars:magnifierBars,
 intrabarBars:magnifierIntrabars,intrabarTimeframe:'1m',intrabarComplete:true}];
const magnifierResult=runCoreSpiritPineStrategySimulation({
 strategyId:'pine-bar-magnifier',sourceProgramChecksum:'c'.repeat(64),datasetId:'magnifier-bars',
 datasets:magnifierDataset,outputs:[command('magnifier-entry','entry',['Long','long',1],0)],
 defaultQuantity:1,config:{executionDetail:'lower-timeframe',slippageBps:0,spreadBps:0,brokeragePerOrder:0,maxParticipationRate:1},
});
const magnifierAction=magnifierResult.actions[0];
assert.equal(magnifierAction?.signalTimeMs,stamp(0)+5*60_000,
 'Pine chart-bar commands are stamped at the parent bar close before Bar Magnifier execution');
assert.equal(magnifierResult.simulation.ledger.find(event=>event.eventType==='fill')?.timestampMs,stamp(0)+5*60_000,
 'the backtest adapter and simulator agree on the first eligible lower-timeframe fill boundary');

const calendarDataset=[{
 symbol:'NSE:MONTH',timeframe:'1M',bars:[{
  timestamp:'2026-01-31T09:15:00.000Z',open:100,high:101,low:99,close:100,volume:100,
 }],
}];
const january31=Date.parse('2026-01-31T09:15:00.000Z');
const monthlyCommand={
 kind:'event',id:'monthly-entry-event',time:january31/1000,name:'strategy.entry',
 metadata:{coreSpiritStrategyCommand:{
  version:1,command:'entry',programId:'monthly-program',symbol:'NSE:MONTH',timeframe:'1M',
  barIndex:0,barTimestampMs:january31,revision:0,sourceCallId:'monthly-entry-event',
  args:['MonthlyLong','long',1],
 }},
};
const monthlyConverted=coreSpiritPineStrategyCommandsToSimulationActions([monthlyCommand],{
 defaultQuantity:1,datasets:calendarDataset,config:{executionDetail:'lower-timeframe'},
});
assert.equal(monthlyConverted.actions[0]?.signalTimeMs,Date.parse('2026-02-28T09:15:00.000Z'),
 'monthly Pine strategy commands must be scheduled at the calendar-month close boundary with month-end clamping');

const dailyDataset=[{
 symbol:'NSE:DAILY',timeframe:'1D',bars:[{
  timestamp:'2026-12-03T09:15:00.000Z',open:100,high:101,low:99,close:100,volume:100,
 }],
}];
const dailyStamp=Date.parse('2026-12-03T09:15:00.000Z');
const dailyCommand={...monthlyCommand,id:'daily-entry-event',time:dailyStamp/1000,
 metadata:{coreSpiritStrategyCommand:{...monthlyCommand.metadata.coreSpiritStrategyCommand,
  programId:'daily-program',symbol:'NSE:DAILY',timeframe:'1D',barTimestampMs:dailyStamp,sourceCallId:'daily-entry-event',
 }}};
const dailyConverted=coreSpiritPineStrategyCommandsToSimulationActions([dailyCommand],{
 defaultQuantity:1,datasets:dailyDataset,config:{executionDetail:'lower-timeframe'},
});
assert.equal(dailyConverted.actions[0]?.signalTimeMs,dailyStamp+86_400_000,
 'uppercase Pine daily timeframe suffix must use the shared host timeframe parser');

console.log('CORESPIRIT_PINE_STRATEGY_SIMULATION_ADAPTER_OK');
