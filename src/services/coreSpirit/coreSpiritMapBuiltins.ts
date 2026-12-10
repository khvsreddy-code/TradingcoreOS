/**
 * Pine-compatible bounded maps over deterministic insertion-ordered Map storage.
 *
 * Key validation and copy/return contracts live here; the underlying collection
 * representation is the native map already used by the CoreSpirit VM.
 */
import { CORE_SCRIPT_MAX_COLLECTION_LENGTH, createCoreScriptArray } from './coreScriptCollections';
export type CoreSpiritMapExecution=Readonly<{handled:boolean;value?:unknown}>;
const NAMES=new Set([
  'pine.map.new','pine.map.put','pine.map.get','pine.map.remove','pine.map.contains',
  'pine.map.keys','pine.map.values','pine.map.size','pine.map.clear','pine.map.copy',
  'pine.map.put_all',
]);
type PineMap=Map<string|number|boolean,unknown>;
function isPineKey(value:unknown):value is string|number|boolean {
  return typeof value==='string'||typeof value==='boolean'||(typeof value==='number'&&Number.isFinite(value));
}
function key(value:unknown,label:string):string|number|boolean {
  if(!isPineKey(value))throw new TypeError(label+' must be a primitive key (string, boolean or finite numeric)');
  return value;
}
function mapValue(value:unknown,label:string):PineMap {
  if(!(value instanceof Map))throw new TypeError(label+' expects a map ID');
  for(const [k] of value)key(k,label+' existing key');
  return value as PineMap;
}
function validateValue(value:unknown):void {
  if(Array.isArray(value)||value instanceof Map||
    (!!value&&typeof value==='object'&&(value as {kind?:unknown}).kind==='matrix')){
    throw new TypeError('Pine maps cannot store nested array, map or matrix values directly');
  }
}
export function executeCoreSpiritMapBuiltin(name:string,args:readonly unknown[]):CoreSpiritMapExecution {
  if(!NAMES.has(name))return Object.freeze({handled:false});
  let value:unknown=null;
  switch(name){
    case 'pine.map.new':value=new Map();break;
    case 'pine.map.put':{
      const target=mapValue(args[0],name),k=key(args[1],'map key'),next=args[2];
      validateValue(next);
      const previous=target.has(k)?target.get(k)??null:null;
      if(!target.has(k)&&target.size>=CORE_SCRIPT_MAX_COLLECTION_LENGTH)
        throw new RangeError('Pine map exceeds the '+CORE_SCRIPT_MAX_COLLECTION_LENGTH+' entry limit');
      target.set(k,next);
      value=previous;break;
    }
    case 'pine.map.get':{
      const target=mapValue(args[0],name),k=key(args[1],'map key');
      value=target.has(k)?target.get(k)??null:null;break;
    }
    case 'pine.map.remove':{
      const target=mapValue(args[0],name),k=key(args[1],'map key');
      value=target.has(k)?target.get(k)??null:null;target.delete(k);break;
    }
    case 'pine.map.contains':{
      const target=mapValue(args[0],name);value=target.has(key(args[1],'map key'));break;
    }
    case 'pine.map.keys':value=createCoreScriptArray(Array.from(mapValue(args[0],name).keys()));break;
    case 'pine.map.values':value=createCoreScriptArray(Array.from(mapValue(args[0],name).values()));break;
    case 'pine.map.size':value=mapValue(args[0],name).size;break;
    case 'pine.map.clear':mapValue(args[0],name).clear();break;
    case 'pine.map.copy':value=new Map(mapValue(args[0],name));break;
    case 'pine.map.put_all':{
      const target=mapValue(args[0],name),source=mapValue(args[1],name);
      let additions=0;
      // Validate the complete source before mutating the target. Invalid values
      // and size failures are atomic and cannot leave a partially merged map.
      for(const [k,v] of source){
        if(!target.has(k))additions++;
        validateValue(v);
      }
      if(target.size+additions>CORE_SCRIPT_MAX_COLLECTION_LENGTH)
        throw new RangeError('Pine map exceeds the '+CORE_SCRIPT_MAX_COLLECTION_LENGTH+' entry limit');
      for(const [k,v] of source)target.set(k,v);
      value=null;break;
    }
  }
  return Object.freeze({handled:true,value});
}
