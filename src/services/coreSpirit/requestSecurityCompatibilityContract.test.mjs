import assert from 'node:assert/strict';
import {CoreSpiritRuntime} from './runtime.ts';
import {makeCoreSpiritProgram} from './coreSpiritPipeline.ts';
import {createCoreSpiritIntrabarIndex,coreSpiritIntrabarsForParent,coreSpiritTimeframeDurationMs,coreSpiritTimeframeEndTimestamp,classifyRequestRepaint,classifyMarketDataFreshness} from './requestExecutionEngine.ts';
const source=[
  'let htfClose = request.security("NSE:NIFTY50-INDEX", "15m", "close")',
  'let htfCloseAlias = request.security("nse:nifty50-index", "15", "close")',
  'let ltfCloses = request.security_lower_tf("NSE:NIFTY50-INDEX", "1m", "close")',
  'plot(htfClose, "#ffffff", 1, 0, "HTF close")',
  'plot(htfCloseAlias, "#dddddd", 1, 0, "HTF alias close")',
  'plot(len(ltfCloses), "#22c55e", 1, 0, "LTF count")',
].join('\n');
let sourceRevision='fixture:1';
const requestedSnapshots=[];
const runtime=new CoreSpiritRuntime({
  sourceId:'request-security-contract',symbol:'NSE:NIFTY50-INDEX',timeframe:'5m',executionMode:'historical',
  dataResolver:{
    cacheKey:request=>[request.symbol,request.timeframe,request.field,sourceRevision].join('|'),
    requestAt:(request,context)=>{
      requestedSnapshots.push({...request});
      return {value:123.45,source:'contract-fixture',symbol:request.symbol,timeframe:request.timeframe,
        timestamp:context.asOfTimestamp-900000,closeTimestamp:context.asOfTimestamp-1,state:'confirmed',confirmationPhase:'confirmed',dataRevision:sourceRevision};
    },
    lowerTimeframe:(timeframe,field,symbol)=>[100,101,102],
    intrabars:(timeframe,symbol)=>[
      {timestamp:Date.parse('2026-01-01T09:15:00Z'),open:100,high:101,low:99,close:100,volume:10},
      {timestamp:Date.parse('2026-01-01T09:16:00Z'),open:100,high:102,low:100,close:101,volume:11},
      {timestamp:Date.parse('2026-01-01T09:17:00Z'),open:101,high:103,low:101,close:102,volume:12},
      {timestamp:Date.parse('2026-01-01T09:20:00Z'),open:102,high:103,low:101,close:102,volume:13},
      {timestamp:Date.parse('2026-01-01T09:21:00Z'),open:102,high:104,low:102,close:103,volume:14},
      {timestamp:Date.parse('2026-01-01T09:22:00Z'),open:103,high:105,low:103,close:104,volume:15},
    ],
  },
});
const outputs=runtime.execute(makeCoreSpiritProgram(source,'request-security-contract'),[
  {timestamp:'2026-01-01T09:15:00Z',open:100,high:102,low:99,close:101,volume:1000},
  {timestamp:'2026-01-01T09:20:00Z',open:101,high:103,low:100,close:102,volume:1200},
]);
const htf=outputs.filter(x=>x.kind==='series'&&x.style?.title==='HTF close');
const htfAlias=outputs.filter(x=>x.kind==='series'&&x.style?.title==='HTF alias close');
const ltf=outputs.filter(x=>x.kind==='series'&&x.style?.title==='LTF count');
assert.equal(htf.length,2);assert.ok(htf.every(x=>x.value===123.45));
assert.equal(htfAlias.length,2);assert.ok(htfAlias.every(x=>x.value===123.45));
assert.equal(requestedSnapshots.length,2,
  'equivalent request.security symbol/timeframe aliases share one VM memo per bar and provider revision');
assert.ok(requestedSnapshots.every(request=>request.timeframe==='15m'&&request.symbol==='NSE:NIFTY50-INDEX'),
  'the VM passes canonical symbol and timeframe identities to its market-data host');
assert.equal(ltf.length,2);assert.ok(ltf.every(x=>x.value===3));

const mismatchRuntime=new CoreSpiritRuntime({
  sourceId:'request-security-identity-fence',symbol:'NSE:NIFTY50-INDEX',timeframe:'5m',executionMode:'historical',
  dataResolver:{
    cacheKey:()=> 'wrong-symbol-fixture:1',
    requestAt:(request,context)=>({
      value:999,source:'wrong-symbol-fixture',symbol:'NSE:BANKNIFTY-INDEX',timeframe:request.timeframe,
      timestamp:context.asOfTimestamp-900000,closeTimestamp:context.asOfTimestamp-1,
      state:'confirmed',confirmationPhase:'confirmed',
    }),
  },
});
const mismatchOutputs=mismatchRuntime.execute(makeCoreSpiritProgram([
  'let other = request.security("NSE:NIFTY50-INDEX", "15m", "close")',
  'plot(other, "#ffffff", 1, 0, "Must remain missing")',
].join('\n'),'request-security-identity-fence'),[
  {timestamp:'2026-01-01T09:15:00Z',open:100,high:102,low:99,close:101,volume:1000},
]);
const mismatchSeries=mismatchOutputs.filter(x=>x.kind==='series'&&x.style?.title==='Must remain missing');
assert.equal(mismatchSeries.length,1);
assert.equal(mismatchSeries[0].value,null,
  'the active VM must reject a snapshot whose returned symbol differs from the requested instrument');

let realtimeRequestCount=0;
const realtimeRuntime=new CoreSpiritRuntime({
  sourceId:'request-security-developing-fence',symbol:'NSE:NIFTY50-INDEX',timeframe:'5m',executionMode:'realtime',
  dataResolver:{
    cacheKey:()=> 'realtime-fixture:1',
    requestAt:(request,context)=>{
      realtimeRequestCount+=1;
      return {
        value:128,source:'realtime-fixture',symbol:request.symbol,timeframe:request.timeframe,
        timestamp:context.asOfTimestamp-60,closeTimestamp:context.asOfTimestamp+600,
        state:'developing',confirmationPhase:'developing',
      };
    },
  },
});
const realtimeOutputs=realtimeRuntime.execute(makeCoreSpiritProgram([
  'let developing = request.security("NSE:NIFTY50-INDEX", "15m", "close", 0, "developing")',
  'plot(developing, "#ffffff", 1, 0, "Developing HTF")',
].join('\n'),'request-security-developing-fence'),[
  {timestamp:'2026-01-01T09:15:00Z',open:100,high:102,low:99,close:101,volume:1000},
]);
const developingSeries=realtimeOutputs.filter(x=>x.kind==='series'&&x.style?.title==='Developing HTF');
assert.equal(developingSeries.length,1);
assert.equal(developingSeries[0].value,128,
  'the live VM permits an explicitly requested developing sample when the provider marks it as developing');
assert.equal(realtimeRequestCount,1);


const batchRequests=[];
const batchOnlyRuntime=new CoreSpiritRuntime({
  sourceId:'request-security-batch-only',symbol:'NSE:NIFTY50-INDEX',timeframe:'5m',executionMode:'historical',
  dataResolver:{
    requestBatch:(requests,context)=>{
      batchRequests.push(requests.map(request=>({...request})));
      return requests.map(request=>({
        value:222,source:'batch-only-fixture',symbol:request.symbol,timeframe:request.timeframe,
        timestamp:context.asOfTimestamp-900000,closeTimestamp:context.asOfTimestamp-1,
        state:'confirmed',confirmationPhase:'confirmed',
      }));
    },
  },
});
const batchOutputs=batchOnlyRuntime.execute(makeCoreSpiritProgram([
  'indicator("Batch-only MTF provider") { overlay: false }',
  'let remote = request.security("NSE:BANKNIFTY-INDEX", "15m", "close")',
  'plot(remote, "#ffffff", 1, 0, "Batch MTF close")',
].join('\n'),'request-security-batch-only'),[
  {timestamp:'2026-01-01T09:15:00Z',open:100,high:102,low:99,close:101,volume:1000},
  {timestamp:'2026-01-01T09:20:00Z',open:101,high:103,low:100,close:102,volume:1200},
]);
const batchSeries=batchOutputs.filter(x=>x.kind==='series'&&x.style?.title==='Batch MTF close');
assert.equal(batchRequests.length,2,
  'request.security is preloaded through the compiler dependency plan once per executed bar');
assert.ok(batchRequests.every(batch=>batch.length===1&&batch[0].symbol==='NSE:BANKNIFTY-INDEX'&&batch[0].timeframe==='15m'));
assert.equal(batchSeries.length,2);
assert.ok(batchSeries.every(series=>series.value===222),
  'a batch-only canonical resolver can feed the VM without per-field resolver methods or unsafe persistent memoization');

console.log('CORESPIRIT_REQUEST_SECURITY_LOWER_TF_ARRAY_CONTRACT_OK');
assert.equal(coreSpiritTimeframeDurationMs('5m'),300000);
assert.equal(coreSpiritTimeframeDurationMs('1'),60000);
const indexedProviderRows=[
  {timestamp:1000,close:1},
  {timestamp:2000,close:2},
  {timestamp:301000,close:3},
  {timestamp:302000,close:4},
];
const intrabarIndex=createCoreSpiritIntrabarIndex(indexedProviderRows);
const timestampIndex=intrabarIndex.timestamps;
assert.deepEqual(coreSpiritIntrabarsForParent(intrabarIndex,1000,'5m').map(row=>row.close),[1,2],
  'indexed lower-timeframe selection must binary-search the exact parent window');
assert.deepEqual(coreSpiritIntrabarsForParent(intrabarIndex,301000,'5m').map(row=>row.close),[3,4],
  'one provider index must serve multiple non-overlapping parent bars');
assert.strictEqual(intrabarIndex.timestamps,timestampIndex,
  'repeated parent queries must reuse the same sorted timestamp index rather than sorting the full provider history again');
indexedProviderRows[1]!.close=999;
assert.equal(coreSpiritIntrabarsForParent(intrabarIndex,1000,'5m')[1]?.close,2,
  'the index must own immutable row copies, not references to mutable provider objects');
assert.throws(()=>createCoreSpiritIntrabarIndex([
  {timestamp:1,close:1},{timestamp:1,close:2},
]),/duplicate intrabar timestamps/,
  'duplicate lower-timeframe candles must be rejected instead of becoming ambiguous series points');
assert.deepEqual(coreSpiritIntrabarsForParent([{timestamp:1000,close:1},{timestamp:2000,close:2},{timestamp:301000,close:3}],1000,'5m').map(x=>x.close),[1,2]);
assert.equal(coreSpiritTimeframeDurationMs('15S'),15_000,'canonical uppercase seconds suffix is supported');
assert.equal(coreSpiritTimeframeDurationMs('1D'),86_400_000,'canonical uppercase daily suffix is supported');
assert.equal(coreSpiritTimeframeDurationMs('1W'),604_800_000,'canonical uppercase weekly suffix is supported');
const januaryOpen=Date.parse('2026-01-01T09:15:00.000Z');
const februaryOpen=Date.parse('2026-02-01T09:15:00.000Z');
assert.equal(coreSpiritTimeframeEndTimestamp(januaryOpen,'1M'),februaryOpen,
  'calendar monthly parent windows end at the corresponding time next month rather than assuming 30 days');
const january31Open=Date.parse('2026-01-31T09:15:00.000Z');
const february28Open=Date.parse('2026-02-28T09:15:00.000Z');
assert.equal(coreSpiritTimeframeEndTimestamp(january31Open,'1M'),february28Open,
  'month-end boundaries clamp to the final valid day instead of overflowing into March');
assert.deepEqual(coreSpiritIntrabarsForParent([
  {timestamp:Date.parse('2026-01-31T09:15:00.000Z'),close:1},
  {timestamp:Date.parse('2026-02-01T09:14:59.000Z'),close:2},
  {timestamp:Date.parse('2026-02-01T09:15:00.000Z'),close:3},
],januaryOpen,'1M').map(row=>row.close),[1,2],
  'monthly lower-timeframe requests keep the exclusive calendar close boundary');
assert.throws(()=>coreSpiritIntrabarsForParent([
  {timestamp:1000,close:1},{timestamp:2000,close:2},{timestamp:3000,close:3},
],1000,'5m',2),/exceeded 2 intrabars/,
  'lower-timeframe overflow must fail closed rather than return a truncated prefix');
assert.equal(classifyRequestRepaint({lookahead:'off',confirmed:true,realtime:false,available:true,gaps:'off'}),'non-repainting-confirmed');
assert.equal(classifyRequestRepaint({lookahead:'on',confirmed:false,realtime:false,available:true,gaps:'off'}),'historical-lookahead-risk');
assert.equal(classifyRequestRepaint({lookahead:'off',confirmed:false,realtime:true,available:true,gaps:'on'}),'realtime-developing');
assert.equal(classifyRequestRepaint({lookahead:'off',confirmed:false,realtime:false,available:false,gaps:'on'}),'host-data-limited');
assert.equal(classifyMarketDataFreshness({provider:'FYERS',receivedAt:1000,sourceTimestamp:900,now:1000,liveMaxAgeMs:500}).status,'live');
assert.equal(classifyMarketDataFreshness({provider:'Investiny',receivedAt:5000,sourceTimestamp:1000,now:5000,liveMaxAgeMs:500,delayedAfterMs:10000}).status,'delayed');
assert.equal(classifyMarketDataFreshness({provider:'FYERS',receivedAt:50000,sourceTimestamp:1000,now:50000,liveMaxAgeMs:500,delayedAfterMs:10000}).status,'stale');
