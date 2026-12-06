import assert from 'node:assert/strict';
import {runStrategySimulation} from './strategySimulator.ts';
const bars=[
 {timestamp:'2026-02-01T09:15:00.000Z',open:100,high:101,low:99,close:100,volume:10000},
 {timestamp:'2026-02-01T09:20:00.000Z',open:100,high:110,low:80,close:105,volume:10000},
 {timestamp:'2026-02-01T09:25:00.000Z',open:105,high:108,low:95,close:102,volume:10000},
 {timestamp:'2026-02-01T09:30:00.000Z',open:102,high:106,low:98,close:104,volume:10000},
];
const dataset=[{symbol:'NSE:TEST',timeframe:'5m',bars}];
const checksum='b'.repeat(64),time=Date.parse(bars[0].timestamp);
const financed=runStrategySimulation({strategyId:'margin-and-pyramiding',sourceProgramChecksum:checksum,datasetId:'d1',datasets:dataset,
 actions:[
  {kind:'submit',signalTimeMs:time,sequence:1,intent:{orderId:'entry-1',signalId:'s1',symbol:'NSE:TEST',side:'buy',type:'market',quantity:2500,entryId:'L1',countsTowardPyramiding:true}},
  {kind:'submit',signalTimeMs:time,sequence:2,intent:{orderId:'entry-2',signalId:'s2',symbol:'NSE:TEST',side:'buy',type:'market',quantity:10,entryId:'L2',countsTowardPyramiding:true}},
 ],
 config:{initialCash:100000,slippageBps:0,spreadBps:0,brokeragePerOrder:0,maxParticipationRate:1,
  lotSize:1,maxPositionQuantity:3000,maxGrossExposure:500000,maxGrossExposureMultiple:5,allowShort:false,
  pyramiding:1,marginLongPercent:50,marginShortPercent:100},
});
const firstFill=financed.ledger.find(event=>(event.eventType==='fill'||event.eventType==='partial_fill')&&event.orderId==='entry-1');
assert.equal(firstFill?.filledQuantity,2000,'50% initial margin caps gross position to 2x equity');
assert.ok(financed.ledger.some(event=>event.eventType==='order_rejected'&&event.orderId==='entry-2'&&/pyramiding/.test(event.reason??'')));

const reversal=runStrategySimulation({strategyId:'strategy-entry-reversal',sourceProgramChecksum:checksum,datasetId:'d1',datasets:dataset,
 actions:[
  {kind:'submit',signalTimeMs:time,sequence:1,intent:{orderId:'long-10',signalId:'long-signal',symbol:'NSE:TEST',side:'buy',type:'market',quantity:10,entryId:'Long',countsTowardPyramiding:true}},
  {kind:'submit',signalTimeMs:Date.parse(bars[1].timestamp),sequence:2,intent:{orderId:'short-5',signalId:'short-signal',symbol:'NSE:TEST',side:'sell',type:'market',quantity:5,entryId:'Short',countsTowardPyramiding:true}},
 ],
 config:{slippageBps:0,spreadBps:0,brokeragePerOrder:0,maxParticipationRate:1,allowShort:true}});
assert.equal(reversal.positions.find(position=>position.symbol==='NSE:TEST')?.quantity,-5,
  'strategy.entry short 5 reverses long 10 with a transaction size of 15');
assert.equal(reversal.ledger.find(event=>event.eventType==='fill'&&event.orderId==='short-5')?.filledQuantity,15);
const oca=runStrategySimulation({strategyId:'oca-cancel',sourceProgramChecksum:checksum,datasetId:'d1',datasets:dataset,
 actions:[
  {kind:'submit',signalTimeMs:time,sequence:1,intent:{orderId:'oca-first',signalId:'oca1',symbol:'NSE:TEST',side:'buy',type:'limit',quantity:2,limitPrice:105,ocaGroup:'entry-oca',ocaType:'cancel'}},
  {kind:'submit',signalTimeMs:time,sequence:2,intent:{orderId:'oca-second',signalId:'oca2',symbol:'NSE:TEST',side:'buy',type:'limit',quantity:2,limitPrice:90,ocaGroup:'entry-oca',ocaType:'cancel'}},
 ],
 config:{slippageBps:0,spreadBps:0,brokeragePerOrder:0,maxParticipationRate:1,allowShort:true}});
assert.ok(oca.ledger.some(event=>event.eventType==='fill'&&event.orderId==='oca-first'));
assert.ok(oca.ledger.some(event=>event.eventType==='order_cancelled'&&event.orderId==='oca-second'&&/OCA sibling/.test(event.reason??'')));

const ocaReduce=runStrategySimulation({strategyId:'oca-reduce',sourceProgramChecksum:checksum,datasetId:'d1',datasets:dataset,
 actions:[
  {kind:'submit',signalTimeMs:time,sequence:1,intent:{orderId:'reduce-first',signalId:'r1',symbol:'NSE:TEST',side:'buy',type:'limit',quantity:1,limitPrice:105,ocaGroup:'reduce-group',ocaType:'reduce'}},
  {kind:'submit',signalTimeMs:time,sequence:2,intent:{orderId:'reduce-second',signalId:'r2',symbol:'NSE:TEST',side:'buy',type:'limit',quantity:2,limitPrice:95,ocaGroup:'reduce-group',ocaType:'reduce'}},
 ],
 config:{slippageBps:0,spreadBps:0,brokeragePerOrder:0,maxParticipationRate:1,allowShort:true}});
assert.ok(ocaReduce.ledger.some(event=>event.eventType==='fill'&&event.orderId==='reduce-first'));
const reducedFill=ocaReduce.ledger.find(event=>event.eventType==='fill'&&event.orderId==='reduce-second');
assert.equal(reducedFill?.filledQuantity,1,'OCA reduce decrements, rather than cancels, a sibling order size');
const cancelledAll=runStrategySimulation({strategyId:'cancel-all',sourceProgramChecksum:checksum,datasetId:'d1',datasets:dataset,
 actions:[
  {kind:'submit',signalTimeMs:time,sequence:1,intent:{orderId:'working-1',signalId:'w1',symbol:'NSE:TEST',side:'buy',type:'limit',quantity:2,limitPrice:50,entryId:'one'}},
  {kind:'submit',signalTimeMs:time,sequence:2,intent:{orderId:'working-2',signalId:'w2',symbol:'NSE:TEST',side:'buy',type:'limit',quantity:2,limitPrice:40,entryId:'two'}},
  {kind:'cancel-all',signalTimeMs:Date.parse(bars[1].timestamp),sequence:3},
 ],
 config:{slippageBps:0,spreadBps:0,brokeragePerOrder:0,maxParticipationRate:1,allowShort:true}});
assert.ok(cancelledAll.ledger.some(event=>event.eventType==='order_cancelled'&&event.orderId==='working-1'));
assert.ok(cancelledAll.ledger.some(event=>event.eventType==='order_cancelled'&&event.orderId==='working-2'));

const hostBars=[
 {timestamp:'2026-02-02T09:15:00+05:30',open:100,high:101,low:99,close:100,volume:10000},
 {timestamp:'2026-02-02T09:20:00+05:30',open:100,high:102,low:99,close:101,volume:10000},
];
const hostDataset=[{symbol:'NSE:TEST',timeframe:'5m',bars:hostBars}];
const hostTime=Date.parse(hostBars[0].timestamp);
const hostRules={'NSE:TEST':{
 lotSize:50,tickSize:0.05,exchange:'NSE',segment:'EQ',instrumentType:'equity',
 session:{timezone:'Asia/Kolkata',openMinute:555,closeMinute:930,weekdays:[1,2,3,4,5],holidays:[]},
}};
const hostSized=runStrategySimulation({
 strategyId:'host-instrument-rules',sourceProgramChecksum:checksum,datasetId:'host-dataset',datasets:hostDataset,
 instrumentRules:hostRules,
 actions:[{kind:'submit',signalTimeMs:hostTime,sequence:1,intent:{
   orderId:'host-lot-entry',signalId:'host-lot-signal',symbol:'NSE:TEST',side:'buy',type:'market',quantity:50,
 }}],
 config:{slippageBps:0,spreadBps:0,brokeragePerOrder:0,maxParticipationRate:1,allowShort:true},
});
assert.equal(hostSized.ledger.find(event=>event.eventType==='fill')?.filledQuantity,50,
 'instrument-specific NSE lot size overrides the global simulator default');
assert.equal(hostSized.instrumentRules['NSE:TEST'].tickSize,0.05,
 'the exact host instrument rules are retained in the reproducible result');

const invalidLot=runStrategySimulation({
 strategyId:'host-lot-rejection',sourceProgramChecksum:checksum,datasetId:'host-dataset',datasets:hostDataset,
 instrumentRules:hostRules,
 actions:[{kind:'submit',signalTimeMs:hostTime,sequence:1,intent:{
   orderId:'invalid-lot-entry',signalId:'invalid-lot-signal',symbol:'NSE:TEST',side:'buy',type:'market',quantity:49,
 }}],
 config:{slippageBps:0,spreadBps:0,brokeragePerOrder:0,maxParticipationRate:1,allowShort:true},
});
assert.ok(invalidLot.ledger.some(event=>event.eventType==='order_rejected'&&/lot-aligned/.test(event.reason??'')),
 'orders not aligned to the exchange lot size are rejected before any fill');

const invalidTick=runStrategySimulation({
 strategyId:'host-tick-rejection',sourceProgramChecksum:checksum,datasetId:'host-dataset',datasets:hostDataset,
 instrumentRules:hostRules,
 actions:[{kind:'submit',signalTimeMs:hostTime,sequence:1,intent:{
   orderId:'invalid-tick-entry',signalId:'invalid-tick-signal',symbol:'NSE:TEST',side:'buy',type:'limit',quantity:50,limitPrice:100.03,
 }}],
 config:{slippageBps:0,spreadBps:0,brokeragePerOrder:0,maxParticipationRate:1,allowShort:true},
});
assert.ok(invalidTick.ledger.some(event=>event.eventType==='order_rejected'&&/tick size/.test(event.reason??'')),
 'limit, stop and protective prices must align to the exchange tick size');

assert.throws(()=>runStrategySimulation({
 strategyId:'exchange-holiday-rejected',sourceProgramChecksum:checksum,datasetId:'host-dataset',datasets:hostDataset,
 instrumentRules:{'NSE:TEST':{...hostRules['NSE:TEST'],session:{...hostRules['NSE:TEST'].session,holidays:['2026-02-02']}}},
 actions:[],
}),/outside its host-supplied exchange session or on a holiday/,
 'the host holiday calendar prevents a strategy from silently simulating a closed session');

const trailingBars=[
 {timestamp:'2026-02-02T09:15:00+05:30',open:100,high:101,low:99,close:100,volume:10000},
 {timestamp:'2026-02-02T09:20:00+05:30',open:100,high:102,low:99,close:101,volume:10000},
 {timestamp:'2026-02-02T09:25:00+05:30',open:107,high:110,low:106,close:109,volume:10000},
 {timestamp:'2026-02-02T09:30:00+05:30',open:109,high:111,low:107,close:108,volume:10000},
];
const trailingTime=Date.parse(trailingBars[0].timestamp);
const trailingEntryTime=Date.parse(trailingBars[1].timestamp);
const trailing=runStrategySimulation({
 strategyId:'trailing-stop-simulation',sourceProgramChecksum:checksum,datasetId:'trailing-dataset',
 datasets:[{symbol:'NSE:TEST',timeframe:'5m',bars:trailingBars}],
 actions:[
  {kind:'submit',signalTimeMs:trailingTime,sequence:1,intent:{
    orderId:'trailing-entry',signalId:'trailing-entry-signal',symbol:'NSE:TEST',side:'buy',type:'market',quantity:1,
  }},
  {kind:'exit',signalTimeMs:trailingEntryTime,sequence:2,orderId:'trailing-exit-order',exitId:'trailing-exit',
   signalId:'trailing-exit-signal',symbol:'NSE:TEST',trailPoints:5,trailOffset:2,tickSize:1},
 ],
 config:{slippageBps:0,spreadBps:0,brokeragePerOrder:0,maxParticipationRate:1,allowShort:true},
});
const trailingFill=trailing.ledger.find(event=>event.eventType==='protective_exit'&&event.orderId==='trailing-exit-order');
assert.equal(trailingFill?.fillPrice,108,
 'a trailing stop activates at the configured favourable threshold, updates after the activation candle, and fills on a later candle');
assert.equal(trailingFill?.details?.tag,'trailing-stop');

const expiryT0=Date.parse('2026-02-02T09:15:00+05:30');
const expiryT1=Date.parse('2026-02-02T09:20:00+05:30');
const expiryT2=Date.parse('2026-02-02T09:25:00+05:30');
const expiryDatasets=[
 {symbol:'NSE:NIFTY',timeframe:'5m',bars:[
  {timestamp:expiryT0,open:20100,high:20120,low:20080,close:20100,volume:100000},
  {timestamp:expiryT1,open:20100,high:20120,low:20080,close:20100,volume:100000},
  {timestamp:expiryT2,open:20100,high:20120,low:20080,close:20100,volume:100000},
 ]},
 {symbol:'NSE:NIFTY26FEB20000CE',timeframe:'5m',bars:[
  {timestamp:expiryT0,open:100,high:105,low:95,close:100,volume:100000},
  {timestamp:expiryT1,open:100,high:105,low:95,close:102,volume:100000},
  {timestamp:expiryT2,open:102,high:106,low:99,close:103,volume:100000},
 ]},
 {symbol:'NSE:NIFTY26FEB20200PE',timeframe:'5m',bars:[
  {timestamp:expiryT0,open:150,high:155,low:145,close:150,volume:100000},
  {timestamp:expiryT1,open:150,high:155,low:145,close:148,volume:100000},
  {timestamp:expiryT2,open:148,high:152,low:145,close:149,volume:100000},
 ]},
];
const expiryRules={
 'NSE:NIFTY26FEB20000CE':{
  lotSize:50,tickSize:0.05,exchange:'NSE',segment:'NFO',instrumentType:'option',
  optionType:'CE',strikePrice:20000,underlyingSymbol:'NSE:NIFTY',expiryTimestampMs:expiryT2,expirySettlement:'cash',
 },
 'NSE:NIFTY26FEB20200PE':{
  lotSize:50,tickSize:0.05,exchange:'NSE',segment:'NFO',instrumentType:'option',
  optionType:'PE',strikePrice:20200,underlyingSymbol:'NSE:NIFTY',expiryTimestampMs:expiryT2,expirySettlement:'cash',
 },
};
const expirySimulation=runStrategySimulation({
 strategyId:'nse-option-expiry-settlement',sourceProgramChecksum:checksum,datasetId:'nse-expiry-dataset',
 datasets:expiryDatasets,instrumentRules:expiryRules,
 actions:[
  {kind:'submit',signalTimeMs:expiryT0,sequence:1,intent:{
   orderId:'expiry-ce-entry',signalId:'expiry-ce-signal',symbol:'NSE:NIFTY26FEB20000CE',side:'buy',type:'market',quantity:50,
  }},
  {kind:'submit',signalTimeMs:expiryT0,sequence:2,intent:{
   orderId:'expiry-pe-entry',signalId:'expiry-pe-signal',symbol:'NSE:NIFTY26FEB20200PE',side:'buy',type:'market',quantity:50,
  }},
 ],
 config:{slippageBps:0,spreadBps:0,brokeragePerOrder:0,maxParticipationRate:1,allowShort:true},
});
const expirySettlements=expirySimulation.ledger.filter(event=>event.eventType==='expiry_settlement');
assert.equal(expirySettlements.length,2,'NSE CE and PE positions are settled from their host-identified option contract data');
assert.ok(expirySettlements.every(event=>event.fillPrice===100),
 'cash settlement uses CE/PE intrinsic value from the last underlying candle completed at expiry, never a future underlying mark');
assert.equal(expirySimulation.positions.length,0,'settled option positions are removed from the final position ledger');


const lowerBars=[
 {timestamp:'2026-02-02T09:15:00+05:30',open:100,high:101,low:99,close:100,volume:1000},
 {timestamp:'2026-02-02T09:16:00+05:30',open:100,high:102,low:99,close:101,volume:1000},
 {timestamp:'2026-02-02T09:17:00+05:30',open:101,high:103,low:100,close:102,volume:1000},
 {timestamp:'2026-02-02T09:18:00+05:30',open:102,high:104,low:101,close:103,volume:1000},
 {timestamp:'2026-02-02T09:19:00+05:30',open:103,high:105,low:102,close:104,volume:1000},
 {timestamp:'2026-02-02T09:20:00+05:30',open:105,high:106,low:104,close:105,volume:1000},
 {timestamp:'2026-02-02T09:21:00+05:30',open:105,high:107,low:104,close:106,volume:1000},
 {timestamp:'2026-02-02T09:22:00+05:30',open:106,high:108,low:105,close:107,volume:1000},
 {timestamp:'2026-02-02T09:23:00+05:30',open:107,high:109,low:106,close:108,volume:1000},
 {timestamp:'2026-02-02T09:24:00+05:30',open:108,high:110,low:107,close:109,volume:1000},
];
const lowerParentBars=[
 {timestamp:'2026-02-02T09:15:00+05:30',open:100,high:105,low:99,close:104,volume:5000},
 {timestamp:'2026-02-02T09:20:00+05:30',open:105,high:110,low:104,close:109,volume:5000},
];
const lowerSignalTime=Date.parse(lowerParentBars[0].timestamp)+5*60_000;
const magnifier=runStrategySimulation({
 strategyId:'bar-magnifier-first-eligible-lower-bar',sourceProgramChecksum:checksum,datasetId:'magnifier-dataset',
 datasets:[{symbol:'NSE:TEST',timeframe:'5m',bars:lowerParentBars,
   intrabarBars:lowerBars,intrabarTimeframe:'1m',intrabarComplete:true}],
 actions:[{kind:'submit',signalTimeMs:lowerSignalTime,sequence:1,intent:{
   orderId:'magnifier-entry',signalId:'magnifier-signal',symbol:'NSE:TEST',side:'buy',type:'market',quantity:1,
 }}],
 config:{executionDetail:'lower-timeframe',slippageBps:0,spreadBps:0,brokeragePerOrder:0,maxParticipationRate:1,allowShort:true},
});
const magnifierFill=magnifier.ledger.find(event=>event.eventType==='fill'&&event.orderId==='magnifier-entry');
assert.equal(magnifierFill?.timestampMs,lowerSignalTime,
 'a parent-bar signal becomes eligible on the first complete lower-timeframe bar at its close boundary');
assert.equal(magnifierFill?.fillPrice,105,'Bar Magnifier uses the first lower-timeframe opening price, not the parent OHLC open');
assert.equal(magnifier.assumptions.fillModel,'deterministic-bar-magnifier-v1');
assert.throws(()=>runStrategySimulation({
 strategyId:'incomplete-bar-magnifier',sourceProgramChecksum:checksum,datasetId:'magnifier-dataset',
 datasets:[{symbol:'NSE:TEST',timeframe:'5m',bars:lowerParentBars,intrabarBars:lowerBars,intrabarTimeframe:'1m',intrabarComplete:false}],
 actions:[],config:{executionDetail:'lower-timeframe'},
}),/requires explicit, complete intrabarBars/,'incomplete lower-timeframe input is rejected instead of silently falling back to chart OHLC');


const tickT0=Date.parse('2026-02-02T09:15:00.000Z');
const tickT1=tickT0+1_000;
assert.throws(()=>runStrategySimulation({
 strategyId:'reject-ohlc-as-ticks',sourceProgramChecksum:checksum,datasetId:'tick-data',
 datasets:[{symbol:'NSE:TEST',timeframe:'1s',bars:[
  {timestamp:tickT0,open:100,high:101,low:99,close:100,volume:10},
  {timestamp:tickT1,open:101,high:102,low:100,close:101,volume:10},
 ]}],
 actions:[],config:{executionDetail:'tick'},
}),/one-price observations/,
 'OHLC candles cannot be mislabeled as tick-level execution evidence');
const tickSimulation=runStrategySimulation({
 strategyId:'one-price-tick-execution',sourceProgramChecksum:checksum,datasetId:'tick-data',
 datasets:[{symbol:'NSE:TEST',timeframe:'1s',bars:[
  {timestamp:tickT0,open:100,high:100,low:100,close:100,volume:10},
  {timestamp:tickT1,open:101,high:101,low:101,close:101,volume:10},
 ]}],
 actions:[{kind:'submit',signalTimeMs:tickT0,sequence:1,intent:{
   orderId:'tick-entry',signalId:'tick-signal',symbol:'NSE:TEST',side:'buy',type:'market',quantity:1,
 }}],
 config:{executionDetail:'tick',slippageBps:0,spreadBps:0,brokeragePerOrder:0,maxParticipationRate:1,allowShort:true},
});
assert.equal(tickSimulation.ledger.find(event=>event.eventType==='fill')?.timestampMs,tickT1,
 'tick mode fills on the next observed one-price tick, not the signal tick');

console.log('STRATEGY_SIMULATOR_MARGIN_PYRAMIDING_OCA_OK');
