import assert from 'node:assert/strict';
import {CoreEventBus} from '../core/event/eventBus.ts';
import {CoreSpiritAlertApplicationService} from './coreSpiritAlertService.ts';

class DurableFixtureStore{
  records=new Map();
  async putIfAbsent(record){
    if(this.records.has(record.key))return false;
    this.records.set(record.key,record);
    return true;
  }
  async claimPending(now,limit,leaseMs){
    const due=[...this.records.values()]
      .filter(record=>(record.status==='pending'&&record.nextAttemptAt<=now)||
        (record.status==='delivering'&&(record.leaseUntil??0)<=now))
      .sort((a,b)=>a.nextAttemptAt-b.nextAttemptAt)
      .slice(0,limit)
      .map(record=>({...record,status:'delivering',leaseUntil:now+leaseMs}));
    for(const record of due)this.records.set(record.key,record);
    return due;
  }
  async update(record){this.records.set(record.key,record);}
  async listRecent(limit){
    return [...this.records.values()]
      .sort((a,b)=>b.event.createdAt-a.event.createdAt)
      .slice(0,limit);
  }
}

const bus=new CoreEventBus();
const store=new DurableFixtureStore();
const delivered=[];
const service=new CoreSpiritAlertApplicationService(store,bus);
service.registerProvider(async(event,key)=>delivered.push({event,key}));
assert.equal(service.start(false),true);

// This is an application-owned listener. The chart/script producer can be
// disposed immediately after emitting; alert storage and delivery remain live.
const hostContext={
  scriptRevision:'a'.repeat(64),symbol:'NSE:NIFTY50-INDEX',timeframe:'5m',
  executionMode:'realtime',createdAt:10_000,revision:7,
};
const payload={
  eventType:'alert',conditionId:'breakout-callsite',callsiteId:'breakout-callsite',
  message:'NIFTY breakout',frequency:'once-per-bar',barIndex:12,
  revision:7,sourceSequence:88,hostContext,
  execution:{executionMode:'realtime',barPhase:'forming',isConfirmed:false},
};
const emitted={scriptId:'script-1',time:1_780_000_000,payload};
bus.emit('script.alert',emitted);
await new Promise(resolve=>setImmediate(resolve));
assert.equal(await service.history(10).then(rows=>rows.length),1,
  'application-level listener persists the event after its chart producer is no longer relevant');
assert.equal(delivered.length,1,'persisted realtime alerts are delivered outside the chart lifecycle');
assert.equal(delivered[0].event.scriptRevision,hostContext.scriptRevision);
assert.equal(delivered[0].event.instrumentId,'NSE:NIFTY50-INDEX');
assert.equal(delivered[0].event.sourceSequence,88);
assert.equal(store.records.values().next().value.status,'delivered');

// Replayed delivery attempts and duplicate event-bus emissions cannot create a
// second notification for the same bar/callsite/frequency.
bus.emit('script.alert',emitted);
await new Promise(resolve=>setImmediate(resolve));
assert.equal(await service.history(10).then(rows=>rows.length),1);
assert.equal(delivered.length,1);

// A freq_all event must carry the market-feed sequence, not the event bus's
// own listener-order sequence.
const allPayload={...payload,conditionId:'tick-callsite',frequency:'all',sourceSequence:89};
bus.emit('script.alert',{...emitted,payload:allPayload});
await new Promise(resolve=>setImmediate(resolve));
assert.equal(await service.history(10).then(rows=>rows.length),2);
assert.equal(delivered.length,2);
assert.notEqual(delivered[0].event.id,delivered[1].event.id,
  'freq_all alert event IDs include the distinct host feed sequence even within the same bar and call site');

// The outbox remains queryable by a later application service instance using
// the same durable store, even after the current service stops.
service.stop();
const restarted=new CoreSpiritAlertApplicationService(store,bus);
restarted.registerProvider(async(event,key)=>delivered.push({event,key}));
assert.equal(restarted.start(false),true);
assert.equal(await restarted.history(10).then(rows=>rows.length),2);
assert.equal((await restarted.flush(20_000)).delivered,0,'delivered records are not replayed on service restart');
assert.equal(delivered.length,2);
restarted.stop();

console.log('CORESPIRIT_APPLICATION_ALERT_SERVICE_CONTRACT_OK');
