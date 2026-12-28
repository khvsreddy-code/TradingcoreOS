import assert from 'node:assert/strict';
import {CORE_SPIRIT_POLICY,CORE_SPIRIT_POLICY_VERSION} from './coreSpiritPolicy.ts';
import {CORE_SPIRIT_DEFAULT_SANDBOX} from './sandboxPolicy.ts';
import {CORE_SPIRIT_SANDBOX_LIMITS,validateCoreSpiritSandboxArchitecture} from './capabilitySandbox.ts';
import {CoreSpiritExecutionGovernor} from './coreSpiritExecutionGovernor.ts';
assert.equal(CORE_SPIRIT_POLICY_VERSION,1);assert.equal(CORE_SPIRIT_POLICY.version,1);
assert.deepEqual(CORE_SPIRIT_DEFAULT_SANDBOX,CORE_SPIRIT_POLICY.languageSandbox);
assert.deepEqual(CORE_SPIRIT_SANDBOX_LIMITS,CORE_SPIRIT_POLICY.capabilitySandbox.limits);
assert.deepEqual(validateCoreSpiritSandboxArchitecture(),[]);
for(const forbidden of CORE_SPIRIT_POLICY.forbiddenCapabilities){for(const values of Object.values(CORE_SPIRIT_POLICY.capabilitySandbox.targetCapabilities))assert.equal(values.includes(forbidden),false);for(const values of Object.values(CORE_SPIRIT_POLICY.capabilitySandbox.layerCapabilities))assert.equal(values.includes(forbidden),false);}
assert.equal(CORE_SPIRIT_POLICY.capabilitySandbox.targetCapabilities.chart.includes('ai-invoke'),false);
assert.equal(CORE_SPIRIT_POLICY.capabilitySandbox.targetCapabilities.automation.includes('ai-invoke'),false);
assert.equal(CORE_SPIRIT_POLICY.moduleResources.maximums.maxCalls,100000);
assert.ok(Object.isFrozen(CORE_SPIRIT_POLICY.capabilitySandbox.targetCapabilities.chart));
const limits={cpuBudgetMs:100,memoryBudgetBytes:1024,timeoutMs:1000,maxOutputBytes:1024,maxCollectionSize:10,maxRecursionDepth:2,maxDrawingObjects:2,maxHistoricalLookback:100,maxCalls:100001};
assert.throws(()=>new CoreSpiritExecutionGovernor(limits),/outside authoritative host policy/,'runtime governor must reject limits above the central policy');
console.log('CORESPIRIT_POLICY_AUTHORITY_OK');
