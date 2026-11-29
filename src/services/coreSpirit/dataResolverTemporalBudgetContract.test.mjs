import assert from 'node:assert/strict';
import {CoreSpiritDataResolverService} from './dataResolver.ts';
const asOf=Date.parse('2025-01-01T00:05:00Z');
let revision=1;
let hostRevision='fixture:1';
let hostReads=0;
const memo=new Map();
const context=()=>({symbol:'NSE:NIFTY50-INDEX',timeframe:'5m',mode:'historical'});
const bar=()=>({timestamp:new Date(asOf).toISOString()});
let snapshot={value:100,source:'fixture',symbol:'NSE:NIFTY50-INDEX',timeframe:'5m',timestamp:asOf-300000,closeTimestamp:asOf,state:'confirmed',confirmationPhase:'confirmed'};
const resolver=new CoreSpiritDataResolverService({requestAt:()=>{hostReads+=1;return snapshot;},cacheKey:()=>hostRevision},context,bar,Date.parse.bind(Date),memo,()=>revision,3);
assert.equal(resolver.resolveValue('NSE:NIFTY50-INDEX','5m','close',0),100);
assert.equal(resolver.resolveValue('nse:nifty50-index','5','close',0),100,'case and timeframe aliases share one canonical request identity');
assert.equal(hostReads,1,'the same canonical request is resolved only once');
hostRevision='fixture:2';
snapshot={...snapshot,value:101,dataRevision:'fixture:2'};
assert.equal(resolver.resolveValue('NSE:NIFTY50-INDEX','5m','close',0),101,
  'a changed canonical host data revision must invalidate a memoized scalar sample');
snapshot={...snapshot,timestamp:asOf,closeTimestamp:asOf+1};
assert.equal(resolver.resolveValue('NSE:NIFTY50-INDEX','5m','close',0,1),null,'a higher-timeframe candle whose close is in the future is rejected');
snapshot={...snapshot,timestamp:asOf-1000,closeTimestamp:asOf,state:'developing',confirmationPhase:'developing'};
assert.equal(resolver.resolveValue('NSE:NIFTY50-INDEX','5m','close',0,2),null,'developing snapshots are rejected in historical mode');
assert.equal(resolver.uniqueRequestCount,3);
assert.equal(resolver.resolveValue('NSE:BANKNIFTY-INDEX','5m','close',0),null,'unique request budget fails closed');
revision++;
snapshot={value:200,source:'fixture',symbol:'NSE:BANKNIFTY-INDEX',timeframe:'5m',timestamp:asOf-300000,closeTimestamp:asOf,state:'confirmed',confirmationPhase:'confirmed'};
assert.equal(resolver.resolveValue('NSE:BANKNIFTY-INDEX','5m','close',0),200,'new data revision opens a fresh request budget');

const realtimeSnapshot={
  value:88,source:'fixture',symbol:'NSE:NIFTY50-INDEX',timeframe:'15m',
  timestamp:asOf-300000,closeTimestamp:asOf+600000,state:'developing',confirmationPhase:'developing',
};
const realtimeResolver=new CoreSpiritDataResolverService({
  requestAt:()=>realtimeSnapshot,
  cacheKey:()=> 'realtime:1',
},()=>({...context(),mode:'realtime'}),bar,Date.parse.bind(Date),new Map(),()=>1,4);
assert.equal(realtimeResolver.resolveValue('NSE:NIFTY50-INDEX','15m','close',0,0,'developing'),88,
  'explicit realtime developing alignment may read the forming higher-timeframe candle');

const historySeries=[10,Number.NaN,12,13,14,15];
const seriesResolver=new CoreSpiritDataResolverService({
  series:()=>historySeries,
},context,bar,Date.parse.bind(Date),new Map(),()=>1,4);
assert.deepEqual(seriesResolver.resolveSeries({
  kind:'market',symbol:'NSE:NIFTY50-INDEX',timeframe:'5m',
},'close',0,3),[13,14,15],'series providers must respect the requested trailing history bound');
const gapSeries=seriesResolver.resolveSeries({
  kind:'market',symbol:'NSE:NIFTY50-INDEX',timeframe:'5m',
},'close',0,6);
assert.equal(gapSeries.length,6);
assert.equal(Number.isNaN(gapSeries[1]),true,'missing samples remain at their original candle index');

const fallbackSeriesResolver=new CoreSpiritDataResolverService({
  requestAt:(request)=>request.offset===1?undefined:{
    value:100-request.offset,source:'fixture',symbol:request.symbol,timeframe:request.timeframe,
    timestamp:asOf-(request.offset+1)*300,closeTimestamp:asOf-request.offset*300,
    state:'confirmed',confirmationPhase:'confirmed',
  },
},context,bar,Date.parse.bind(Date),new Map(),()=>1,4);
const fallbackSeries=fallbackSeriesResolver.resolveSeries({
  kind:'market',symbol:'NSE:NIFTY50-INDEX',timeframe:'5m',
},'close',0,3);
assert.equal(fallbackSeries.length,3);
assert.equal(Number.isNaN(fallbackSeries[1]),true,'scalar fallback also preserves gaps rather than compressing history');

console.log('CORESPIRIT_DATA_REQUEST_TEMPORAL_BUDGET_CONTRACT_OK');