import { sha256HexSync } from './artifactIdentity';
import {
  CoreSpiritModuleRegistry,
  validateCoreSpiritModuleManifest,
  type CoreSpiritModuleAdapter,
  type CoreSpiritModuleManifest,
  type CoreSpiritModuleExecutionContext,
} from './coreSpiritModuleSystem';
import {
  CoreSpiritPolyglotRegistry,
  validateCoreSpiritPolyglotManifest,
  coreSpiritPolyglotResponseChecksum,
  type CoreSpiritPolyglotHost,
  type CoreSpiritPolyglotLanguage,
  type CoreSpiritPolyglotModuleManifest,
  type CoreSpiritPolyglotRequest,
  type CoreSpiritPolyglotTensor,
} from './polyglotModules';

export type CoreSpiritForeignModuleRegistration = Readonly<{
  module:CoreSpiritModuleManifest;
  polyglot:CoreSpiritPolyglotModuleManifest;
  exportName:string;
}>;

const LANGUAGE_MAP:Readonly<Record<Exclude<CoreSpiritModuleManifest['language'],'corescript'>,CoreSpiritPolyglotLanguage>>=Object.freeze({
  python:'python',rust:'rust',cpp:'cpp',julia:'julia',r:'r',onnx:'onnx',wasm:'wasm',
});
const TRANSPORT_MAP:Readonly<Record<CoreSpiritPolyglotLanguage,CoreSpiritPolyglotModuleManifest['transport']>>=Object.freeze({
  python:'host',rust:'native-rpc',cpp:'native-rpc',julia:'native-rpc',r:'native-rpc',onnx:'onnx-runtime',wasm:'wasm',
});
const FOREIGN_ALLOWED_CAPABILITIES=new Set<CoreSpiritModuleManifest['capabilities'][number]>([
  'market:read','series:read','features:read','models:invoke','research:read',
]);

type TensorType='f64'|'i64'|'bool';
type TensorSpec=Readonly<{dtype:TensorType;shape:readonly number[]}>;

/**
 * The v1 Polyglot ABI supports fixed-shape tensors. Dynamic series shapes and
 * optional fields stay outside this bridge until an ABI revision models them.
 * Accepted scalar aliases: number/float/f64, int/integer/i64, boolean/bool.
 * Accepted fixed tensors: tensor<T>[d0,d1], vector<T>[n], series<T>[n].
 */
export function coreSpiritForeignTensorSpec(type:string):TensorSpec {
  const normalized=type.trim().toLowerCase();
  const scalar:Readonly<Record<string,TensorType>>=Object.freeze({
    number:'f64',float:'f64',f64:'f64','scalar<number>':'f64','scalar<float>':'f64','scalar<f64>':'f64',
    int:'i64',integer:'i64',i64:'i64','scalar<int>':'i64','scalar<integer>':'i64','scalar<i64>':'i64',
    bool:'bool',boolean:'bool','scalar<bool>':'bool','scalar<boolean>':'bool',
  });
  if(scalar[normalized])return Object.freeze({dtype:scalar[normalized]!,shape:Object.freeze([])});
  const match=/^(tensor|vector|series)<(number|float|f64|int|integer|i64|bool|boolean)>\[([0-9, ]+)\]$/.exec(normalized);
  if(!match)throw new Error('Foreign module field type "'+type+'" is not a supported scalar or fixed-shape tensor type.');
  const dtype:TensorType=['number','float','f64'].includes(match[2]!)?'f64':['int','integer','i64'].includes(match[2]!)?'i64':'bool';
  const shape=match[3]!.split(',').map(value=>Number(value.trim()));
  if(shape.length>8||shape.some(value=>!Number.isSafeInteger(value)||value<1)||shape.reduce((count,value)=>count*value,1)>1_000_000){
    throw new Error('Foreign module tensor shape is invalid or exceeds the fixed tensor element limit.');
  }
  return Object.freeze({dtype,shape:Object.freeze(shape)});
}

function assertForeignModulePolicy(manifest:CoreSpiritModuleManifest):void {
  validateCoreSpiritModuleManifest(manifest);
  if(manifest.language==='corescript')throw new Error('The foreign module bridge does not accept native CoreSpirit modules.');
  if(!['compute','prediction','research'].includes(manifest.workload)){
    throw new Error('Foreign modules are limited to compute, prediction and research workloads.');
  }
  if(!manifest.deterministic)throw new Error('Foreign modules must declare deterministic execution.');
  const forbidden=manifest.capabilities.filter(capability=>!FOREIGN_ALLOWED_CAPABILITIES.has(capability));
  if(forbidden.length)throw new Error('Foreign modules cannot request side-effect or host authority: '+forbidden.join(', ')+'.');
  for(const [name,field] of Object.entries(manifest.inputSchema)){
    if(!field.required)throw new Error('Polyglot v1 requires every input field; optional input "'+name+'" is not supported.');
    coreSpiritForeignTensorSpec(field.type);
  }
  for(const [name,field] of Object.entries(manifest.outputSchema)){
    if(!field.required)throw new Error('Polyglot v1 requires every output field; optional output "'+name+'" is not supported.');
    coreSpiritForeignTensorSpec(field.type);
  }
}

export type CoreSpiritForeignModuleHostBudget=Readonly<{exportName?:string;maxSteps:number;maxInputBytes?:number}>;

export function buildCoreSpiritPolyglotManifest(
  manifest:CoreSpiritModuleManifest,
  budget:CoreSpiritForeignModuleHostBudget,
):CoreSpiritPolyglotModuleManifest {
  assertForeignModulePolicy(manifest);
  const exportName=budget.exportName??'main';
  if(!Number.isSafeInteger(budget.maxSteps)||budget.maxSteps<1||budget.maxSteps>100_000_000)throw new Error('Foreign runtime maxSteps must be an explicit positive host budget within Polyglot v1 policy.');
  if(!/^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/.test(exportName))throw new Error('Foreign module export name is invalid.');
  const language=LANGUAGE_MAP[manifest.language as keyof typeof LANGUAGE_MAP];
  if(!language)throw new Error('Foreign module language has no Polyglot v1 transport mapping.');
  const transport=TRANSPORT_MAP[language];
  if(manifest.transport!==transport)throw new Error('Foreign module transport "'+manifest.transport+'" does not match the required '+transport+' transport for '+language+'.');
  const inputs=Object.fromEntries(Object.entries(manifest.inputSchema).map(([name,field])=>[name,coreSpiritForeignTensorSpec(field.type)]));
  const outputs=Object.fromEntries(Object.entries(manifest.outputSchema).map(([name,field])=>[name,coreSpiritForeignTensorSpec(field.type)]));
  if(!Object.keys(inputs).length||!Object.keys(outputs).length||Object.keys(inputs).length>64||Object.keys(outputs).length>64){
    throw new Error('Polyglot v1 requires 1–64 input and output fields.');
  }
  const maxBytes=Math.min(8*1024*1024,manifest.resources.maxOutputBytes);
  const maxInputBytes=budget.maxInputBytes??maxBytes;
  const result:CoreSpiritPolyglotModuleManifest={
    abiVersion:1,
    moduleId:manifest.moduleId,
    version:manifest.artifactHash,
    language,
    transport,
    runtimeVersion:manifest.runtimeVersion,
    deterministic:true,
    stateless:true,
    exports:Object.freeze([exportName]),
    dependencies:Object.freeze(manifest.dependencies.map(item=>Object.freeze({...item}))),
    inputs:Object.freeze(inputs),
    outputs:Object.freeze(outputs),
    maxInputBytes,
    maxOutputBytes:maxBytes,
    maxMemoryBytes:manifest.resources.memoryBudgetBytes,
    maxSteps:budget.maxSteps,
    maxLatencyMs:manifest.resources.timeoutMs,
  };
  validateCoreSpiritPolyglotManifest(result);
  return Object.freeze(result);
}

function tensorFromInput(name:string,value:unknown,spec:TensorSpec):CoreSpiritPolyglotTensor {
  let values:unknown[];
  if(spec.shape.length===0)values=[value];
  else if(Array.isArray(value))values=value;
  else if(ArrayBuffer.isView(value))values=Array.from(value as unknown as ArrayLike<unknown>);
  else throw new Error('Foreign module input "'+name+'" must be a flat array for its declared tensor shape.');
  const expected=spec.shape.reduce((count,size)=>count*size,1);
  if(values.length!==expected)throw new Error('Foreign module input "'+name+'" length does not match its declared tensor shape.');
  const data=values.map((entry,index)=>{
    if(spec.dtype==='bool'){
      if(typeof entry!=='boolean'&&entry!==0&&entry!==1)throw new Error('Foreign module input "'+name+'" element '+index+' must be boolean.');
      return entry===true?1:entry===false?0:entry as number;
    }
    const number=typeof entry==='number'?entry:Number(entry);
    if(!Number.isFinite(number))throw new Error('Foreign module input "'+name+'" element '+index+' must be finite.');
    if(spec.dtype==='i64'&&!Number.isSafeInteger(number))throw new Error('Foreign module input "'+name+'" element '+index+' must be a safe integer.');
    return number;
  });
  return Object.freeze({dtype:spec.dtype,shape:spec.shape,data:Object.freeze(data)});
}

function mapInputs(manifest:CoreSpiritPolyglotModuleManifest,input:unknown):Readonly<Record<string,CoreSpiritPolyglotTensor>> {
  if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('Foreign module input must be a named object of declared fields.');
  const values=input as Record<string,unknown>;
  const names=Object.keys(manifest.inputs);
  const missing=names.filter(name=>!(name in values));
  const unexpected=Object.keys(values).filter(name=>!(name in manifest.inputs));
  if(missing.length||unexpected.length)throw new Error('Foreign module input fields mismatch; missing=['+missing.join(',')+'], unexpected=['+unexpected.join(',')+'].');
  return Object.freeze(Object.fromEntries(names.map(name=>[name,tensorFromInput(name,values[name],manifest.inputs[name]!)])));
}

function mapOutputs(response:Readonly<Record<string,CoreSpiritPolyglotTensor>>):Readonly<Record<string,unknown>> {
  return Object.freeze(Object.fromEntries(Object.entries(response).map(([name,tensor])=>[
    name,
    tensor.shape.length===0
      ?(tensor.dtype==='bool'?tensor.data[0]===1:tensor.data[0])
      :Object.freeze(tensor.dtype==='bool'?tensor.data.map(value=>value===1):[...tensor.data]),
  ])));
}

class CoreSpiritPolyglotModuleAdapter implements CoreSpiritModuleAdapter {
  readonly language:CoreSpiritModuleManifest['language'];
  readonly transport:CoreSpiritModuleManifest['transport'];
  constructor(
    private readonly registry:CoreSpiritPolyglotRegistry,
    private readonly moduleManifest:CoreSpiritModuleManifest,
    private readonly polyglotManifest:CoreSpiritPolyglotModuleManifest,
    private readonly exportName:string,
  ){
    this.language=moduleManifest.language;
    this.transport=moduleManifest.transport;
  }
  async execute(
    manifest:CoreSpiritModuleManifest,
    input:unknown,
    context:CoreSpiritModuleExecutionContext,
    signal:AbortSignal,
  ):Promise<unknown>{
    if(manifest.moduleId!==this.moduleManifest.moduleId||manifest.artifactHash!==this.moduleManifest.artifactHash){
      throw new Error('Foreign module adapter cannot execute a different artifact identity.');
    }
    if(context.confirmed!==true)throw new Error('Foreign module inference requires a confirmed bar.');
    if(!Number.isSafeInteger(context.barIndex)||context.barIndex<0||!Number.isSafeInteger(context.timestamp)||context.timestamp<0){
      throw new Error('Foreign module execution context is missing a canonical bar identity.');
    }
    const requestId='cs-'+sha256HexSync([
      context.runId,this.moduleManifest.moduleId,this.moduleManifest.artifactHash,
      context.barIndex,context.timestamp,context.symbol,context.timeframe,
    ].join('|')).slice(0,48);
    const request:CoreSpiritPolyglotRequest={
      requestId,
      moduleId:this.polyglotManifest.moduleId,
      version:this.polyglotManifest.version,
      exportName:this.exportName,
      context:{
        runId:context.runId,symbol:context.symbol,timeframe:context.timeframe,
        barIndex:context.barIndex,timestamp:context.timestamp,confirmed:true,
        deterministicSeed:sha256HexSync('corespirit-polyglot-v1|'+requestId),
      },
      inputs:mapInputs(this.polyglotManifest,input),
    };
    const response=await this.registry.execute(request,{signal});
    return mapOutputs(response.outputs);
  }
}

/**
 * Registers one immutable foreign compute artifact into both canonical workload
 * identity and the existing versioned tensor ABI. Caller must provision/load the
 * remote runtime host separately; this registration never claims service readiness.
 */
export function registerCoreSpiritForeignModule(args:Readonly<{
  moduleRegistry:CoreSpiritModuleRegistry;
  polyglotRegistry:CoreSpiritPolyglotRegistry;
  manifest:CoreSpiritModuleManifest;
  host:CoreSpiritPolyglotHost;
  exportName?:string;
  maxSteps:number;
  maxInputBytes?:number;
}>):CoreSpiritForeignModuleRegistration {
  const polyglot=buildCoreSpiritPolyglotManifest(args.manifest,{exportName:args.exportName??'main',maxSteps:args.maxSteps,maxInputBytes:args.maxInputBytes});
  if(args.moduleRegistry.list().some(item=>item.moduleId===args.manifest.moduleId&&item.artifactHash===args.manifest.artifactHash)){
    throw new Error('Canonical CoreSpirit module artifact is already registered.');
  }
  if(args.polyglotRegistry.list().some(item=>item.moduleId===polyglot.moduleId&&item.version===polyglot.version)){
    throw new Error('Polyglot compatibility module artifact is already registered.');
  }
  const adapter=new CoreSpiritPolyglotModuleAdapter(args.polyglotRegistry,args.manifest,polyglot,args.exportName??'main');
  args.polyglotRegistry.register(polyglot,args.host);
  args.moduleRegistry.register(args.manifest,adapter);
  return Object.freeze({module:args.manifest,polyglot,exportName:args.exportName??'main'});
}
