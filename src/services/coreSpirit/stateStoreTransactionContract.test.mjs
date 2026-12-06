import assert from 'node:assert/strict';
import {CoreSpiritSeriesRegistry} from './seriesRegistry.ts';
import {CoreSpiritStateStore} from './stateStore.ts';

const series=new CoreSpiritSeriesRegistry();
const store=new CoreSpiritStateStore(series);
const historyId=series.idFor('history');
series.pushNumber(historyId,10,8);
const sharedCollection=new Map([['values',[1,2]]]);
store.setState('left',sharedCollection);
store.setState('right',sharedCollection);

store.beginRealtimeTransaction();
series.pushNumber(historyId,11,8);
const left=store.getState('left');
const right=store.getState('right');
assert.strictEqual(left,right,'a transaction must preserve aliases across persistent variables');
left.get('values').push(3);
left.set('temporary',true);
store.setState('newState',['provisional']);
assert.throws(
  ()=>store.beginRealtimeTransaction(),
  /realtime state transaction is already active/i,
  'nested state transaction begin must not replace the active persistent/series journals',
);
store.rollbackRealtimeTransaction();

assert.equal(series.getNumberAt(historyId,0),10,'series history must roll back after a rejected nested begin');
assert.deepEqual(store.getState('left').get('values'),[1,2],'nested collection mutations must be discarded');
assert.equal(store.getState('left').has('temporary'),false,'new map entries must be discarded');
assert.strictEqual(store.getState('left'),store.getState('right'),'rollback must preserve shared alias identity');
assert.equal(store.getState('newState'),null,'new persistent keys must be removed on rollback');

store.beginRealtimeTransaction();
const committed=store.getState('left');
committed.get('values').push(4);
store.commitRealtimeTransaction();
assert.deepEqual(store.getState('left').get('values'),[1,2,4],'a committed collection mutation must remain visible');

console.log('CORESPIRIT_STATE_STORE_TRANSACTION_OK');
