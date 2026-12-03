import assert from 'node:assert/strict';
import { CoreSpiritStateStore } from './stateStore.ts';

const store = new CoreSpiritStateStore();
const shared = [1];
const nested = [shared, new Map([['shared', shared]])];
store.setState('arrayA', shared);
store.setState('arrayB', shared);
store.setState('nested', nested);

// Persistent mutable references are copy-on-write during each realtime bar.
store.beginRealtimeTransaction();
const arrayA = store.getState('arrayA');
const arrayB = store.getState('arrayB');
const nestedValue = store.getState('nested');
assert.strictEqual(arrayA, arrayB,
  'two persistent variables that alias one array must retain shared identity in the transaction');
assert.strictEqual(nestedValue[0], arrayA,
  'nested arrays must reuse the same transaction clone as top-level aliases');
assert.strictEqual(nestedValue[1].get('shared'), arrayA,
  'nested map values must preserve cross-collection aliases');
arrayA.push(2);
nestedValue[1].set('extra', [3]);
assert.deepEqual(arrayB, [1, 2]);
store.rollbackRealtimeTransaction();

assert.deepEqual(store.getState('arrayA'), [1],
  'rollback must restore the pre-bar array contents after an in-place push');
assert.strictEqual(store.getState('arrayA'), store.getState('arrayB'),
  'rollback must restore original alias identity across persistent variables');
assert.strictEqual(store.getState('nested')[0], store.getState('arrayA'),
  'rollback must restore nested alias identity');
assert.equal(store.getState('nested')[1].has('extra'), false,
  'rollback must discard in-place map mutations');

const matrix = Object.freeze({kind:'matrix',rows:1,columns:2,data:new Float64Array([1,2])});
store.setState('matrix', matrix);
store.beginRealtimeTransaction();
const writableMatrix = store.getState('matrix');
writableMatrix.data[0] = 99;
store.rollbackRealtimeTransaction();
assert.equal(store.getState('matrix').data[0], 1,
  'rollback must restore matrix backing buffers, not just the matrix wrapper');

const intrabar = [10];
store.setIntrabarState('ticks', intrabar);
const preBarIntrabarSnapshot = store.intrabarStateSnapshot();
intrabar.push(11);
store.restoreIntrabarStateSnapshot(preBarIntrabarSnapshot);
assert.deepEqual(store.getIntrabarState('ticks'), [10],
  'failed-bar restoration must deep-snapshot mutable varip collections');
assert.notStrictEqual(store.getIntrabarState('ticks'), intrabar,
  'varip rollback snapshot must not share the mutated live collection reference');

const exported = store.stateSnapshot();
exported.arrayA.push(500);
assert.deepEqual(store.getState('arrayA'), [1],
  'exported checkpoints must not expose mutable persistent collection references');

console.log('CORESPIRIT_STATE_STORE_COLLECTION_ROLLBACK_OK');
