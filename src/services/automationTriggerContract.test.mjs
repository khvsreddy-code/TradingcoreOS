import assert from 'node:assert/strict';
import {
  evaluateAutomationEvent,
  matchAutomationTrigger,
  parseAutomationDryRunContext,
  parseAutomationDryRunTriggerEvent,
  previewAutomationEvent,
  starterPredictionRule,
} from './automationEngine.ts';

const context=parseAutomationDryRunContext({
  symbol:'NSE:NIFTY50-INDEX',
  timeframe:'5m',
  candles:[
    {timestamp:'2026-12-29T09:15:00+05:30',open:100,high:102,low:99,close:101,volume:1000},
    {timestamp:'2026-12-29T09:20:00+05:30',open:101,high:104,low:100,close:103,volume:1200},
  ],
});
const base={
  ...starterPredictionRule(),
  enabled:false,
  mode:'Off',
  lifecycle:'CREATED',
  logic:'ALL',
  conditions:[{field:'price',operator:'>=',value:100}],
  actions:[
    {type:'SIGNAL',signal:'LONG'},
    {type:'NOTIFY',payload:{message:'condition matched'}},
    {type:'PLACE_ORDER',payload:{symbol:'NSE:NIFTY50-INDEX',quantity:1,side:'BUY'}},
  ],
};
const before=structuredClone(base);
const bar={kind:'market_bar',confirmed:true,eventId:'dry-run-1'};
assert.deepEqual(matchAutomationTrigger(base,context,bar),{matched:true,reason:'market_bar'});
const preview=previewAutomationEvent(base,context,bar,Date.parse('2026-12-29T10:00:00+05:30'));
assert.equal(preview.triggered,true);
assert.deepEqual(preview.actions.map(x=>x.type),['SIGNAL','NOTIFY']);
assert.deepEqual(preview.blockedActions.map(x=>x.type),['PLACE_ORDER']);
assert.deepEqual(base,before,'trigger preview cannot mutate persisted rule/cooldown/idempotency state');
assert.equal(evaluateAutomationEvent(base,context,bar,Date.parse('2026-12-29T10:00:00+05:30')).triggered,false,
  'the production event adapter retains lifecycle/enabled gates');

const confirmedRule={...base,triggerType:'confirmed_bar'};
assert.equal(matchAutomationTrigger(confirmedRule,context,{kind:'market_bar',confirmed:false}).matched,false);
assert.equal(matchAutomationTrigger(confirmedRule,{...context,barConfirmed:false},{kind:'market_bar',confirmed:true}).matched,false);
assert.equal(matchAutomationTrigger(confirmedRule,context,bar).matched,true);

const signalRule={...base,triggerType:'indicator_signal'};
assert.equal(matchAutomationTrigger(signalRule,context,{kind:'indicator_signal',signal:'LONG',confirmed:false}).matched,false);
assert.equal(matchAutomationTrigger(signalRule,context,{kind:'indicator_signal',signal:'LONG',confirmed:true}).matched,true);

for(const triggerType of ['schedule','order_event','webhook']){
  assert.equal(matchAutomationTrigger({...base,triggerType},context,{kind:triggerType,hostVerified:false,eventId:'x',status:'FILLED',scheduledAt:'2026-12-29T10:00:00Z',source:'partner'}).matched,false,
    triggerType+' requires a verified host event');
}
assert.equal(matchAutomationTrigger({...base,triggerType:'schedule'},context,{kind:'schedule',hostVerified:true,eventId:'timer-1',scheduledAt:'2026-12-29T10:00:00Z'}).matched,true);
assert.equal(matchAutomationTrigger({...base,triggerType:'order_event'},context,{kind:'order_event',hostVerified:true,eventId:'order-1',status:'FILLED'}).matched,true);
assert.equal(matchAutomationTrigger({...base,triggerType:'webhook'},context,{kind:'webhook',hostVerified:true,eventId:'hook-1',source:'signed-partner'}).matched,true);

assert.equal(parseAutomationDryRunTriggerEvent(undefined,context,'price_condition').kind,'market_bar');
assert.throws(()=>parseAutomationDryRunTriggerEvent(undefined,context,'webhook'),/requires a triggerEvent/);
assert.equal(parseAutomationDryRunTriggerEvent({kind:'webhook',source:'partner',hostVerified:false,eventId:'preview-hook'},context,'webhook').hostVerified,false,
  'dry-run parsing preserves the simulated verification flag; the trigger matcher still rejects false');

const nestedRule={
  ...base,
  logic:'ALL',
  conditions:[
    {field:'price',operator:'>',value:100,groupPath:[{id:'regime',logic:'ANY'}]},
    {field:'price',operator:'<',value:50,groupPath:[{id:'regime',logic:'ANY'}]},
    {field:'volume',operator:'>=',value:1000},
    {field:'price',operator:'>',value:90,groupPath:[{id:'regime',logic:'ANY'},{id:'confirmation',logic:'ALL'}]},
    {field:'volume',operator:'>',value:1000,groupPath:[{id:'regime',logic:'ANY'},{id:'confirmation',logic:'ALL'}]},
  ],
};
const nestedPreview=previewAutomationEvent(nestedRule,context,bar,Date.parse('2026-12-29T10:00:00+05:30'));
assert.equal(nestedPreview.triggered,true,'root ALL combines the root volume condition with a nested ANY group');
assert.equal(nestedPreview.results.length,5,'nested group evaluation keeps all leaf diagnostics');
const allGroupRule={
  ...nestedRule,
  conditions:nestedRule.conditions.map(condition=>({
    ...condition,
    groupPath:condition.groupPath?.map(segment=>({...segment,logic:'ALL'})),
  })),
};
assert.equal(previewAutomationEvent(allGroupRule,context,bar).triggered,false,
  'an ALL group fails when one nested leaf is false');
const inconsistentGroup={
  ...nestedRule,
  conditions:nestedRule.conditions.map((condition,index)=>index===1
    ?{...condition,groupPath:[{id:'regime',logic:'ALL'}]}
    :condition),
};
const inconsistentResult=previewAutomationEvent(inconsistentGroup,context,bar);
assert.equal(inconsistentResult.triggered,false);
assert.equal(inconsistentResult.reason,'condition_group_logic_conflict',
  'conflicting declarations for the same group fail closed');
const tooDeep={
  ...nestedRule,
  conditions:[{field:'price',operator:'>',value:0,groupPath:Array.from({length:9},(_,index)=>({id:'g'+index,logic:'ALL'}))}],
};
assert.equal(previewAutomationEvent(tooDeep,context,bar).reason,'condition_group_depth_exceeded',
  'nested group depth is bounded');
const malformedGroup={
  ...nestedRule,
  conditions:[{field:'price',operator:'>',value:0,groupPath:[{id:'bad/group',logic:'ALL'}]}],
};
assert.equal(previewAutomationEvent(malformedGroup,context,bar).reason,'invalid_condition_group_path',
  'group identifiers and logic must be valid and collision-safe');


console.log('AUTOMATION_TRIGGER_ROUTING_AND_SHARED_EVALUATOR_OK');
