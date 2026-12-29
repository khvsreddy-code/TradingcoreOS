import assert from 'node:assert/strict';
import {sha256HexSync} from './artifactIdentity.ts';
import {CORE_SPIRIT_POLICY} from './coreSpiritPolicy.ts';
import {CoreSpiritModuleRegistry} from './coreSpiritModuleSystem.ts';
import {CoreSpiritPolyglotRegistry,coreSpiritPolyglotResponseChecksum} from './polyglotModules.ts';
import {buildCoreSpiritPolyglotManifest,coreSpiritForeignTensorSpec,registerCoreSpiritForeignModule} from './coreSpiritForeignModuleBridge.ts';

const hash='a'.repeat(64);
const resources={...CORE_SPIRIT_POLICY.moduleResources.maximums,cpuBudgetMs:1000,timeoutMs:2000};
const manifest={
  abiVersion:1,moduleId:'research-features',artifactHash:hash,workload:'compute',
  language:'python',transport:'host',runtimeVersion:'3.12.3',deterministic:true,
  capabilities:['features:read','series:read'],
  dependencies:[{name:'numpy',version:'2.1.0',artifactHash:'b'.repeat(64)}],
  resources,
  inputSchema:{features:{type:'tensor<number>[3]',required:true},confirmed:{type:'boolean',required:true}},
  outputSchema:{score:{type:'number',required:true},probabilities:{type:'tensor<float>[3]',required:true}},
};
assert.deepEqual(coreSpiritForeignTensorSpec('number'),{dtype:'f64',shape:[]});
assert.deepEqual(coreSpiritForeignTensorSpec('tensor<number>[2, 3]'),{dtype:'f64',shape:[2,3]});
assert.throws(()=>coreSpiritForeignTensorSpec('series<number>'),/fixed-shape tensor/);
const polyglot=buildCoreSpiritPolyglotManifest(manifest,{exportName:'predict',maxSteps:250000});
assert.equal(polyglot.language,'python');
assert.equal(polyglot.transport,'host');
assert.equal(polyglot.version,hash);
assert.equal(polyglot.maxLatencyMs,2000);
assert.equal(polyglot.maxSteps,250000);
assert.equal(polyglot.inputs.features.dtype,'f64');
assert.deepEqual(polyglot.inputs.features.shape,[3]);

const polyglotRegistry=new CoreSpiritPolyglotRegistry();
const moduleRegistry=new CoreSpiritModuleRegistry();
const host={
  language:'python',transport:'host',
  async invoke(received,request){
    const outputs={
      score:{dtype:'f64',shape:[],data:[0.75]},
      probabilities:{dtype:'f64',shape:[3],data:[0.75,0.15,0.10]},
    };
    return {outputs,checksum:coreSpiritPolyglotResponseChecksum(received,request,outputs)};
  },
};
registerCoreSpiritForeignModule({moduleRegistry,polyglotRegistry,manifest,host,exportName:'predict',maxSteps:250000});
assert.equal(moduleRegistry.list().length,1);
assert.equal(polyglotRegistry.list().length,1);
const registered=moduleRegistry.get(manifest.moduleId,manifest.artifactHash);
const result=await registered.adapter.execute(manifest,{features:[1,2,3],confirmed:true},{
  runId:'run-1',barIndex:42,timestamp:1767000000000,symbol:'NSE:NIFTY50-INDEX',timeframe:'5m',mode:'historical',confirmed:true,
},new AbortController().signal);
assert.deepEqual(result,{score:0.75,probabilities:[0.75,0.15,0.10]});

for(const capabilities of [['orders:submit'],['visual:write'],['state:write'],['alerts:emit']]){
  assert.throws(()=>buildCoreSpiritPolyglotManifest({...manifest,capabilities},{maxSteps:250000}),/side-effect or host authority/);
}
assert.throws(()=>buildCoreSpiritPolyglotManifest({...manifest,workload:'automation'},{maxSteps:250000}),/limited to compute/);
assert.throws(()=>buildCoreSpiritPolyglotManifest({...manifest,deterministic:false},{maxSteps:250000}),/deterministic/);
assert.throws(()=>buildCoreSpiritPolyglotManifest({...manifest,language:'corescript'},{maxSteps:250000}),/does not accept native/);
assert.throws(()=>buildCoreSpiritPolyglotManifest({...manifest,transport:'native-rpc'},{maxSteps:250000}),/does not match/);
assert.throws(()=>buildCoreSpiritPolyglotManifest({...manifest,inputSchema:{optional:{type:'number',required:false}}},{maxSteps:250000}),/optional input/);
assert.throws(()=>buildCoreSpiritPolyglotManifest({...manifest,inputSchema:{dynamic:{type:'series<number>',required:true}}},{maxSteps:250000}),/fixed-shape tensor/);
assert.throws(()=>buildCoreSpiritPolyglotManifest({...manifest,resources:{...resources,timeoutMs:31000}},{maxSteps:250000}),/resource limit/);
assert.throws(()=>buildCoreSpiritPolyglotManifest(manifest,{maxSteps:0}),/explicit positive host budget/);
assert.equal(moduleRegistry.list()[0]?.language,'python');
assert.equal(sha256HexSync('known'),sha256HexSync('known'));
console.log('CORESPIRIT_CANONICAL_FOREIGN_MODULE_BRIDGE_OK');
