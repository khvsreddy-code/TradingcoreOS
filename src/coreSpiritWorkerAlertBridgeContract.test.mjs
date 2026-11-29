import assert from 'node:assert/strict';
import {coreEventBus} from './services/core/event/eventBus.ts';
import {publishCoreSpiritWorkerAlerts} from './CoreSpiritVelaEngine.ts';

const received=[];
const unsubscribe=coreEventBus.on('script.alert',event=>received.push(event));
try{
  const event={
    scriptId:'worker-script',
    time:1_780_000_000,
    payload:{
      eventType:'alert',conditionId:'breakout',callsiteId:'breakout',
      message:'NIFTY breakout',frequency:'once-per-bar',barIndex:12,
      hostContext:{
        scriptRevision:'a'.repeat(64),symbol:'NSE:NIFTY50-INDEX',timeframe:'5m',
        executionMode:'realtime',createdAt:1_780_000_001,revision:7,
      },
    },
  };
  const outputs=[{
    kind:'event',id:'worker-alert-1',name:'coreSpirit.alert',time:event.time,
    metadata:{coreSpiritAlertEvent:event},
  }];
  assert.equal(publishCoreSpiritWorkerAlerts(outputs),1);
  assert.equal(received.length,1,
    'worker output is bridged into the application-thread event bus that owns persistent alert delivery');
  assert.equal(received[0].scriptId,'worker-script');
  assert.equal(received[0].payload.hostContext.scriptRevision,'a'.repeat(64));
  assert.equal(received[0].payload.message,'NIFTY breakout');

  assert.equal(publishCoreSpiritWorkerAlerts([
    {kind:'event',id:'strategy-event',name:'strategy.entry',time:event.time,metadata:{}},
    {kind:'event',id:'bad-alert',name:'coreSpirit.alert',time:event.time,metadata:{coreSpiritAlertEvent:{scriptId:'',time:0,payload:null}}},
    {kind:'series',time:event.time,value:1},
  ]),0,'strategy commands and malformed alert envelopes cannot enter the notification outbox');
  assert.equal(received.length,1);
} finally {
  unsubscribe();
}
console.log('CORESPIRIT_WORKER_ALERT_BRIDGE_CONTRACT_OK');
