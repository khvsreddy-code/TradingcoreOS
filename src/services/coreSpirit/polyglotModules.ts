import { sha256HexSync } from './artifactIdentity';
/**
 * CoreSpirit Polyglot Module compatibility ABI.
 * Existing typed tensor hosts use this versioned adapter contract; new workload
 * identity and policy originate from CoreSpiritModuleManifest. An adapter type
 * does not prove that its runtime host is deployed or reachable.
 * Language runtimes are host capabilities; the VM never receives process,
 * filesystem, socket, broker or arbitrary native-pointer access.
 */
export const CORE_SPIRIT_POLYGLOT_ABI_VERSION = 1 as const;
export type CoreSpiritPolyglotLanguage = 'python' | 'rust' | 'cpp' | 'julia' | 'r' | 'onnx' | 'wasm';
export type CoreSpiritPolyglotTransport = 'host' | 'native-rpc' | 'onnx-runtime' | 'wasm';
export type CoreSpiritPolyglotTensor = Readonly<{ dtype:'f64'|'i64'|'bool'; shape:readonly number[]; data:readonly number[] }>;
export type CoreSpiritPolyglotDependency = Readonly<{ name:string; version:string; artifactHash:string }>;
export type CoreSpiritPolyglotModuleManifest = Readonly<{
  abiVersion: typeof CORE_SPIRIT_POLYGLOT_ABI_VERSION; moduleId:string; version:string;
  language:CoreSpiritPolyglotLanguage; transport:CoreSpiritPolyglotTransport;
  /** Exact runtime build (for example CPython 3.12.3, rustc 1.82.0, or ONNX Runtime 1.20.1). */
  runtimeVersion:string;
  deterministic:true; stateless:true; exports:readonly string[]; dependencies?:readonly CoreSpiritPolyglotDependency[];
  inputs:Readonly<Record<string,{dtype:CoreSpiritPolyglotTensor['dtype'];shape:readonly number[]}>>;
  outputs:Readonly<Record<string,{dtype:CoreSpiritPolyglotTensor['dtype'];shape:readonly number[]}>>;
  maxInputBytes:number; maxOutputBytes:number; maxMemoryBytes:number; maxSteps:number; maxLatencyMs:number;
}>;
export type CoreSpiritPolyglotRequest = Readonly<{
  requestId:string; moduleId:string; version:string; exportName:string;
  context:Readonly<{runId:string;symbol:string;timeframe:string;barIndex:number;timestamp:number;confirmed:boolean;deterministicSeed:string}>;
  inputs:Readonly<Record<string,CoreSpiritPolyglotTensor>>;
}>;
export type CoreSpiritPolyglotResponse = Readonly<{outputs:Readonly<Record<string,CoreSpiritPolyglotTensor>>;checksum:string}>;
export interface CoreSpiritPolyglotHost {
  readonly language:CoreSpiritPolyglotLanguage; readonly transport:CoreSpiritPolyglotTransport;
  invoke(manifest:CoreSpiritPolyglotModuleManifest,request:CoreSpiritPolyglotRequest,signal?:AbortSignal):Promise<CoreSpiritPolyglotResponse>;
}
/**
 * Strict SemVer 2.0 validation for runtime and dependency pins.
 * Rejects leading zeroes in numeric identifiers and empty prerelease/build parts.
 */
export function isCoreSpiritExactSemVer(value:unknown):value is string {
  if(typeof value!=='string'||value.length===0||value.length>128)return false;
  const match=/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(value);
  if(!match)return false;
  const prerelease=match[4];
  if(prerelease!==undefined&&prerelease.split('.').some(identifier=>
    identifier.length===0||(!/^[0-9]+$/.test(identifier)?false:(identifier.length>1&&identifier.startsWith('0')))))return false;
  return true;
}

export function validateCoreSpiritPolyglotManifest(manifest:CoreSpiritPolyglotModuleManifest):void {
  if(!manifest||manifest.abiVersion!==CORE_SPIRIT_POLYGLOT_ABI_VERSION) throw new Error('Unsupported CoreSpirit Polyglot ABI version.');
  if(!/^[a-z][a-z0-9-]{1,79}$/.test(manifest.moduleId)) throw new Error('Polyglot moduleId must be a normalized identifier.');
  if(!/^[a-f0-9]{64}$/.test(manifest.version)) throw new Error('Polyglot module version must be a SHA-256 artifact identity.');
  if(!isCoreSpiritExactSemVer(manifest.runtimeVersion)) throw new Error('Polyglot runtimeVersion must be an exact pinned semantic version.');
  if(!['python','rust','cpp','julia','r','onnx','wasm'].includes(manifest.language)) throw new Error('Polyglot language is unsupported.');
  if(!manifest.deterministic||!manifest.stateless) throw new Error('Polyglot v1 modules must be deterministic and stateless.');
  if(!Array.isArray(manifest.exports)||!manifest.exports.length||manifest.exports.length>128||
     manifest.exports.some(name=>typeof name!=='string'||!/^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/.test(name))||
     new Set(manifest.exports).size!==manifest.exports.length) throw new Error('Polyglot exports must be valid, non-empty and unique.');
  for(const [name,value] of Object.entries({maxInputBytes:manifest.maxInputBytes,maxOutputBytes:manifest.maxOutputBytes,maxMemoryBytes:manifest.maxMemoryBytes,maxSteps:manifest.maxSteps,maxLatencyMs:manifest.maxLatencyMs}))
    if(!Number.isSafeInteger(value)||value<=0) throw new Error('Polyglot '+name+' must be a positive safe integer.');
  if(manifest.maxInputBytes>8*1024*1024||manifest.maxOutputBytes>8*1024*1024) throw new Error('Polyglot tensor payload limits may not exceed 8 MiB.');
  if(manifest.maxMemoryBytes>512*1024*1024||manifest.maxSteps>100_000_000||manifest.maxLatencyMs>30_000) throw new Error('Polyglot resource limits exceed v1 host policy.');
  if(manifest.language==='python'&&manifest.transport!=='host') throw new Error('Python modules must use host-owned service transport.');
  if(['rust','cpp','julia','r'].includes(manifest.language)&&manifest.transport!=='native-rpc') throw new Error('Native language modules must use native-rpc transport.');
  if(manifest.language==='onnx'&&manifest.transport!=='onnx-runtime') throw new Error('ONNX modules must use onnx-runtime transport.');
  if(manifest.language==='wasm'&&manifest.transport!=='wasm') throw new Error('WASM modules must use wasm transport.');
  const dependencyNames=new Set<string>();
  if(manifest.dependencies!==undefined&&!Array.isArray(manifest.dependencies)) throw new Error('Polyglot dependencies must be an array.');
  for(const dependency of manifest.dependencies??[]){
    if(!dependency||!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(dependency.name)||dependencyNames.has(dependency.name)) throw new Error('Polyglot dependencies must have unique normalized names.');
    if(!isCoreSpiritExactSemVer(dependency.version)) throw new Error('Polyglot dependencies must use exact pinned versions.');
    if(!/^[a-f0-9]{64}$/.test(dependency.artifactHash)) throw new Error('Polyglot dependency artifacts require SHA-256 identities.');
    dependencyNames.add(dependency.name);
  }
  if(!manifest.inputs||typeof manifest.inputs!=='object'||Array.isArray(manifest.inputs)||
     !manifest.outputs||typeof manifest.outputs!=='object'||Array.isArray(manifest.outputs)||
     Object.keys(manifest.inputs).length<1||Object.keys(manifest.outputs).length<1||
     Object.keys(manifest.inputs).length>64||Object.keys(manifest.outputs).length>64) {
    throw new Error('Polyglot module must declare 1–64 input and output tensor fields.');
  }
  for(const [name,spec] of Object.entries(manifest.inputs)){
    if(!spec||!['f64','i64','bool'].includes(spec.dtype)) throw new Error("Polyglot input '"+name+"' has an unsupported dtype.");
    validateTensorSpec(name,spec.shape);
  }
  for(const [name,spec] of Object.entries(manifest.outputs)){
    if(!spec||!['f64','i64','bool'].includes(spec.dtype)) throw new Error("Polyglot output '"+name+"' has an unsupported dtype.");
    validateTensorSpec(name,spec.shape);
  }
}

function snapshotManifest(manifest:CoreSpiritPolyglotModuleManifest):CoreSpiritPolyglotModuleManifest {
  const inputs=Object.freeze(Object.fromEntries(Object.entries(manifest.inputs).map(([name,spec])=>
    [name,Object.freeze({dtype:spec.dtype,shape:Object.freeze([...spec.shape])})])));
  const outputs=Object.freeze(Object.fromEntries(Object.entries(manifest.outputs).map(([name,spec])=>
    [name,Object.freeze({dtype:spec.dtype,shape:Object.freeze([...spec.shape])})])));
  const dependencies=manifest.dependencies===undefined?undefined:Object.freeze(manifest.dependencies.map(item=>Object.freeze({...item})));
  return Object.freeze({...manifest,exports:Object.freeze([...manifest.exports]),inputs,outputs,
    ...(dependencies?{dependencies}:{} )});
}
function validateTensorSpec(name:string,shape:readonly number[]):void {
  if(typeof name!=='string'||!name||!Array.isArray(shape)||shape.length>8||shape.some(size=>!Number.isSafeInteger(size)||size<0)) throw new Error("Polyglot tensor '"+name+"' has an invalid shape.");
  const elements=shape.reduce((count,size)=>count*size,1);
  if(!Number.isSafeInteger(elements)||elements>1_000_000) throw new Error("Polyglot tensor '"+name+"' exceeds the one-million-element ABI limit.");
}
function tensorBytes(tensor:CoreSpiritPolyglotTensor):number{return tensor.data.length*(tensor.dtype==='bool'?1:8);}
function validateTensor(name:string,tensor:CoreSpiritPolyglotTensor|undefined,spec:{dtype:CoreSpiritPolyglotTensor['dtype'];shape:readonly number[]}):void {
  if(!tensor||tensor.dtype!==spec.dtype||tensor.shape.length!==spec.shape.length||tensor.shape.some((size,index)=>size!==spec.shape[index])) throw new Error("Polyglot tensor '"+name+"' does not match declared dtype/shape.");
  if(!Array.isArray(tensor.data)) throw new Error("Polyglot tensor '"+name+"' data must be a numeric array.");
  const count=tensor.shape.reduce((product,size)=>product*size,1);
  if(count!==tensor.data.length||tensor.data.some(value=>!Number.isFinite(value))) throw new Error("Polyglot tensor '"+name+"' has invalid data or shape length.");
  if(tensor.dtype==='i64'&&tensor.data.some(value=>!Number.isSafeInteger(value))) throw new Error("Polyglot int64 tensor '"+name+"' must contain safe integers.");
  if(tensor.dtype==='bool'&&tensor.data.some(value=>value!==0&&value!==1)) throw new Error("Polyglot boolean tensor '"+name+"' must contain only 0 or 1.");
}
function payloadBytes(values:Readonly<Record<string,CoreSpiritPolyglotTensor>>):number{return Object.values(values).reduce((total,tensor)=>total+tensorBytes(tensor),0);}
function canonical(value:unknown):string {
  if(value===null||typeof value!=='object')return JSON.stringify(value);
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  const object=value as Record<string,unknown>;
  return '{'+Object.keys(object).sort().map(key=>JSON.stringify(key)+':'+canonical(object[key])).join(',')+'}';
}
/** SHA-256 binds a response to the exact module artifact, request and output tensors. */
export function coreSpiritPolyglotResponseChecksum(manifest:CoreSpiritPolyglotModuleManifest,request:CoreSpiritPolyglotRequest,outputs:Readonly<Record<string,CoreSpiritPolyglotTensor>>):string {
  return sha256HexSync(canonical({
    abiVersion:manifest.abiVersion,moduleId:manifest.moduleId,version:manifest.version,
    language:manifest.language,transport:manifest.transport,runtimeVersion:manifest.runtimeVersion,
    dependencies:manifest.dependencies??[],inputs:manifest.inputs,outputsSchema:manifest.outputs,
    limits:{maxInputBytes:manifest.maxInputBytes,maxOutputBytes:manifest.maxOutputBytes,
      maxMemoryBytes:manifest.maxMemoryBytes,maxSteps:manifest.maxSteps,maxLatencyMs:manifest.maxLatencyMs},
    requestId:request.requestId,exportName:request.exportName,
    context:request.context,requestInputs:request.inputs,outputs,
  }));
}
export class CoreSpiritPolyglotRegistry {
  private readonly entries=new Map<string,{manifest:CoreSpiritPolyglotModuleManifest;host:CoreSpiritPolyglotHost}>();
  register(manifest:CoreSpiritPolyglotModuleManifest,host:CoreSpiritPolyglotHost):void {
    validateCoreSpiritPolyglotManifest(manifest);
    if(!host||host.language!==manifest.language||host.transport!==manifest.transport) throw new Error('Polyglot host does not match module manifest.');
    const key=manifest.moduleId+'@'+manifest.version;
    if(this.entries.has(key)) throw new Error("Polyglot module '"+key+"' is already registered.");
    this.entries.set(key,{manifest:snapshotManifest(manifest),host});
  }
  list():CoreSpiritPolyglotModuleManifest[]{return [...this.entries.values()].map(entry=>entry.manifest);}
  async execute(request:CoreSpiritPolyglotRequest,options:Readonly<{signal?:AbortSignal}>={}):Promise<CoreSpiritPolyglotResponse>{
    if(!request||!request.context||!request.inputs||typeof request.requestId!=='string'||
      !/^[A-Za-z0-9._:-]{1,128}$/.test(request.requestId)) throw new Error('Polyglot request identity or envelope is invalid.');
    const entry=this.entries.get(request.moduleId+'@'+request.version);
    if(!entry) throw new Error("Polyglot module '"+request.moduleId+"@"+request.version+"' is not registered.");
    const {manifest,host}=entry;
    if(!manifest.exports.includes(request.exportName)) throw new Error("Polyglot export '"+request.exportName+"' is not declared.");
    const context=request.context;
    if(typeof context.confirmed!=='boolean'||context.confirmed!==true) throw new Error('Polyglot v1 inference accepts confirmed-bar inputs only.');
    if(!context.runId?.trim()||context.runId.length>128||!context.symbol?.trim()||context.symbol.length>128||
       !context.timeframe?.trim()||context.timeframe.length>32||!context.deterministicSeed?.trim()||
       !Number.isSafeInteger(context.barIndex)||context.barIndex<0||
       !Number.isSafeInteger(context.timestamp)||context.timestamp<0) throw new Error('Polyglot request context is incomplete or invalid.');
    for(const [name,spec] of Object.entries(manifest.inputs)) validateTensor(name,request.inputs[name],spec);
    if(Object.keys(request.inputs).length!==Object.keys(manifest.inputs).length||
       Object.keys(request.inputs).some(name=>!(name in manifest.inputs))) throw new Error('Polyglot request contains missing or undeclared inputs.');
    if(payloadBytes(request.inputs)>manifest.maxInputBytes) throw new Error('Polyglot input byte quota exceeded.');
    if(options.signal?.aborted) throw new Error('Polyglot execution was cancelled.');
    const controller=new AbortController();
    let rejectCancellation:(reason:Error)=>void=()=>undefined;
    const cancelled=new Promise<never>((_,reject)=>{rejectCancellation=reject;});
    const abort=()=>{const reason=new Error('Polyglot execution was cancelled.');controller.abort(reason);rejectCancellation(reason);};
    options.signal?.addEventListener('abort',abort,{once:true});
    let rejectTimeout:(reason:Error)=>void=()=>undefined;
    const timeout=new Promise<never>((_,reject)=>{rejectTimeout=reject;});
    const timer=setTimeout(()=>{const reason=new Error('Polyglot execution exceeded its latency budget.');controller.abort(reason);rejectTimeout(reason);},manifest.maxLatencyMs);
    try {
      if(options.signal?.aborted)abort();
      const response=await Promise.race([host.invoke(manifest,request,controller.signal),timeout,cancelled]);
      if(controller.signal.aborted) throw new Error('Polyglot execution was cancelled or exceeded its latency budget.');
      if(!response||typeof response!=='object'||!response.outputs||typeof response.outputs!=='object'||typeof response.checksum!=='string') {
        throw new Error('Polyglot host returned an invalid response envelope.');
      }
      for(const [name,spec] of Object.entries(manifest.outputs)) validateTensor(name,response.outputs[name],spec);
      if(Object.keys(response.outputs).length!==Object.keys(manifest.outputs).length||
         Object.keys(response.outputs).some(name=>!(name in manifest.outputs))) throw new Error('Polyglot response contains missing or undeclared outputs.');
      if(payloadBytes(response.outputs)>manifest.maxOutputBytes) throw new Error('Polyglot output byte quota exceeded.');
      const expected=coreSpiritPolyglotResponseChecksum(manifest,request,response.outputs);
      if(response.checksum!==expected) throw new Error('Polyglot response checksum does not match its module/request/output payload.');
      return response;
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort',abort);
    }
  }
}
abstract class CoreSpiritPolyglotAdapter implements CoreSpiritPolyglotHost {
  abstract readonly language:CoreSpiritPolyglotLanguage; abstract readonly transport:CoreSpiritPolyglotTransport;
  constructor(private readonly invokeHost:CoreSpiritPolyglotHost['invoke']){}
  invoke(manifest:CoreSpiritPolyglotModuleManifest,request:CoreSpiritPolyglotRequest,signal?:AbortSignal):Promise<CoreSpiritPolyglotResponse>{
    if(manifest.language!==this.language||manifest.transport!==this.transport) return Promise.reject(new Error('Polyglot adapter/manifest mismatch.'));
    return this.invokeHost(manifest,request,signal);
  }
}
/** First-class Python host-service adapter; Python never executes inside the browser VM. */
export class CoreSpiritPythonModuleAdapter extends CoreSpiritPolyglotAdapter {
  readonly language='python' as const; readonly transport='host' as const;
}
/** Rust/C++/Julia/R run in isolated native RPC workers, never direct VM FFI. */
export class CoreSpiritNativeModuleAdapter extends CoreSpiritPolyglotAdapter {
  readonly transport='native-rpc' as const;
  constructor(readonly language:'rust'|'cpp'|'julia'|'r',invoke:CoreSpiritPolyglotHost['invoke']){super(invoke);}
}
export class CoreSpiritOnnxModuleAdapter extends CoreSpiritPolyglotAdapter {
  readonly language='onnx' as const; readonly transport='onnx-runtime' as const;
}
export class CoreSpiritWasmModuleAdapter extends CoreSpiritPolyglotAdapter {
  readonly language='wasm' as const; readonly transport='wasm' as const;
}
