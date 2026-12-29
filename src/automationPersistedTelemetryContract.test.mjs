import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const repository=read('./server/automation/AutomationIntegrationRepository.ts');
const route=read('./server/routes/automation-integration.routes.ts');
const page=read('./pages/AutomationsPage.tsx');
const groupEditor=read('./components/automations/AutomationConditionGroupEditor.tsx');

assert.ok(repository.includes('triggerType:string'));
assert.ok(repository.includes("triggerType:String(row.trigger_type??'conditions')"),'database trigger_type is normalized into the shared authoring trigger');
assert.ok(repository.includes("conditions:Array.isArray(row.conditions)?row.conditions as Record<string,unknown>[]:[]"));
assert.ok(repository.includes("actions:Array.isArray(row.actions)?row.actions as Record<string,unknown>[]:[]"));
assert.ok(repository.includes(".select('id,name,status,lifecycle_status,lifecycle_state,allow_order_execution,require_confirmation,trigger_type,conditions,condition_logic,actions,cooldown_seconds,max_runs_per_day,updated_at')"));
assert.ok(page.includes('const restored=cloud.map(item=>'));
assert.ok(page.includes('conditions:Array.isArray(item.conditions)?item.conditions:[]'));
assert.ok(repository.includes('signalEventsToday:number'));
assert.ok(repository.includes('recentActivity:AutomationActivityRecord[]'));
assert.ok(repository.includes("timeZone:'Asia/Kolkata'"),'daily trigger counts use the India exchange day');
assert.ok(repository.includes(".eq('user_id',userId).gte('created_at',todaySince)"),'today count is scoped to the authenticated owner');
assert.ok(repository.includes(".eq('user_id',userId).order('created_at',{ascending:false}).limit(8)"),'recent signal activity is user-scoped and bounded');
assert.ok(repository.includes(".eq('user_id',userId).order('updated_at',{ascending:false}).limit(8)"),'recent order activity is user-scoped and bounded');
assert.ok(repository.includes('.slice(0,12)'),'activity feed is bounded');
assert.ok(route.includes('getUserTelemetry(req.tradingCoreUserId!)'),'telemetry route uses the authenticated user identity');
assert.ok(page.includes("telemetryState==='loading'"),'loading is not rendered as zero');
assert.ok(page.includes("telemetryState==='unavailable'"),'unavailable telemetry is distinct from zero');
assert.ok(page.includes("telemetryState==='ready'"),'only a successful telemetry read renders numeric zero');
assert.ok(page.includes('TRIGGER SIGNALS TODAY · IST'));
assert.ok(page.includes('Persisted signal events received, not condition-match count'),'signal receipts are not mislabelled as condition matches');
assert.ok(page.includes('PERSISTED EXECUTION ACTIVITY'));

assert.ok(page.includes('<AutomationConditionGroupEditor groups={nestedGroups}'),'visual builder mounts the nested group feature component');
assert.ok(groupEditor.includes('Nested condition groups'),'nested group component exposes its own title');
assert.ok(page.includes('const addNestedGroup='),'nested groups can be created');
assert.ok(page.includes('const addGroupedCondition='),'conditions can be added to an existing group');
assert.ok(groupEditor.includes('+ CONDITION</button>'),'visual editor exposes sibling condition creation inside a group');
assert.ok(page.includes('const setNestedGroupLogic='),'each group exposes ALL/ANY logic');
assert.ok(page.includes('const removeNestedGroup='),'groups can be removed without a separate evaluator');
assert.ok(page.includes('groupPath'),'nested group membership is persisted with condition records');

assert.ok(!/TRIGGERS TODAY[\s\S]{0,160}>0</.test(page),'the trigger count must not be hardcoded');

console.log('AUTOMATION_PERSISTED_TELEMETRY_CONTRACT_OK');
