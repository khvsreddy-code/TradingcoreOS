/**
 * Bounded Pine-compatible array API over the shared CoreScript collection lane.
 */
import { CORE_SCRIPT_MAX_COLLECTION_LENGTH, createCoreScriptArray } from './coreScriptCollections';
export type CoreSpiritArrayExecution=Readonly<{handled:boolean;value?:unknown}>;
const NAMES=new Set([
'pine.array.new','pine.array.from','pine.array.get','pine.array.set','pine.array.push','pine.array.pop','pine.array.size','pine.array.clear','pine.array.copy','pine.array.shift','pine.array.unshift','pine.array.insert','pine.array.remove','pine.array.reverse','pine.array.sort','pine.array.sort_indices','pine.array.slice','pine.array.includes','pine.array.indexof','pine.array.lastindexof','pine.array.concat','pine.array.fill','pine.array.first','pine.array.last','pine.array.join','pine.array.sum','pine.array.avg','pine.array.min','pine.array.max','pine.array.some','pine.array.every','pine.array.binary_search','pine.array.binary_search_leftmost','pine.array.binary_search_rightmost',
]);
function asArray(value:unknown,name:string):unknown[]{if(!Array.isArray(value))throw new TypeError(name+' expects an array ID');return value;}
function index(value:unknown,label:string):number{const n=Number(value);if(!Number.isSafeInteger(n)||n<0||n>CORE_SCRIPT_MAX_COLLECTION_LENGTH)throw new RangeError(label+' must be an integer between 0 and '+CORE_SCRIPT_MAX_COLLECTION_LENGTH);return n;}
function ensureCapacity(a:unknown[],length:number):void{if(length>CORE_SCRIPT_MAX_COLLECTION_LENGTH)throw new RangeError('Pine array exceeds the '+CORE_SCRIPT_MAX_COLLECTION_LENGTH+' element limit');}
function numbers(a:unknown[],name:string):number[]{return a.map((v,i)=>{if(typeof v!=='number'||!Number.isFinite(v))throw new TypeError(name+' requires finite numeric elements (invalid index '+i+')');return v;});}
function direction(v:unknown):number{if(v==null||v==='ascending'||v==='asc'||v===1)return 1;if(v==='descending'||v==='desc'||v===-1)return -1;throw new TypeError('array sort order must be ascending or descending');}
function compare(a:unknown,b:unknown):number{if(typeof a==='number'&&typeof b==='number')return a-b;if(typeof a==='string'&&typeof b==='string')return a<b?-1:a>b?1:0;throw new TypeError('Pine array sorting requires homogeneous numeric or string elements');}
function lower(a:readonly number[],x:number):number{let l=0,h=a.length;while(l<h){const m=(l+h)>>>1;if(a[m]!<x)l=m+1;else h=m;}return l;}
function upper(a:readonly number[],x:number):number{let l=0,h=a.length;while(l<h){const m=(l+h)>>>1;if(a[m]!<=x)l=m+1;else h=m;}return l;}
const truthy=(v:unknown)=>v==null?false:typeof v==='boolean'?v:typeof v==='number'?v!==0&&!Number.isNaN(v):true;
function validateFrom(values:readonly unknown[]):void{const concrete=values.filter(v=>v!=null);if(!concrete.length)return;const family=typeof concrete[0]==='number'?'number':typeof concrete[0];for(const v of concrete)if((typeof v==='number'?'number':typeof v)!==family)throw new TypeError('array.from arguments must have a compatible common element type');}
export function executeCoreSpiritArrayBuiltin(name:string,args:readonly unknown[]):CoreSpiritArrayExecution{
 if(!NAMES.has(name))return Object.freeze({handled:false});
 let value:unknown=null;
 switch(name){
 case 'pine.array.new':{const size=index(args[0]??0,'array.new size');value=createCoreScriptArray(Array.from({length:size},()=>args.length>1?args[1]:null));break;}
 case 'pine.array.from':validateFrom(args);value=createCoreScriptArray(args);break;
 case 'pine.array.get':{const a=asArray(args[0],name),i=index(args[1],'array index');if(i>=a.length)throw new RangeError('array.get index is outside the array');value=a[i]??null;break;}
 case 'pine.array.set':{const a=asArray(args[0],name),i=index(args[1],'array index');if(i>=a.length)throw new RangeError('array.set index is outside the array');a[i]=args[2];break;}
 case 'pine.array.push':{const a=asArray(args[0],name);ensureCapacity(a,a.length+args.length-1);a.push(...args.slice(1));break;}
 case 'pine.array.pop':value=asArray(args[0],name).pop()??null;break;
 case 'pine.array.size':value=asArray(args[0],name).length;break;
 case 'pine.array.clear':asArray(args[0],name).length=0;break;
 case 'pine.array.copy':value=createCoreScriptArray(asArray(args[0],name));break;
 case 'pine.array.shift':value=asArray(args[0],name).shift()??null;break;
 case 'pine.array.unshift':{const a=asArray(args[0],name);ensureCapacity(a,a.length+args.length-1);a.unshift(...args.slice(1));break;}
 case 'pine.array.insert':{const a=asArray(args[0],name),i=index(args[1],'array insert index');if(i>a.length)throw new RangeError('array.insert index is outside the array');ensureCapacity(a,a.length+1);a.splice(i,0,args[2]);break;}
 case 'pine.array.remove':{const a=asArray(args[0],name),i=index(args[1],'array remove index');if(i>=a.length)throw new RangeError('array.remove index is outside the array');value=a.splice(i,1)[0]??null;break;}
 case 'pine.array.reverse':asArray(args[0],name).reverse();break;
 case 'pine.array.sort':{const a=asArray(args[0],name),d=direction(args[1]);if(a.length)compare(a[0],a[0]);a.sort((x,y)=>compare(x,y)*d);break;}
 case 'pine.array.sort_indices':{const a=asArray(args[0],name),d=direction(args[1]);if(a.length)compare(a[0],a[0]);value=createCoreScriptArray(a.map((_,i)=>i).sort((i,j)=>compare(a[i],a[j])*d||i-j));break;}
 case 'pine.array.slice':{const a=asArray(args[0],name),from=index(args[1],'array slice start'),to=index(args[2],'array slice end');if(from>to||to>a.length)throw new RangeError('array.slice expects 0 <= from <= to <= array.size');value=createCoreScriptArray(a.slice(from,to));break;}
 case 'pine.array.includes':value=asArray(args[0],name).includes(args[1]);break;
 case 'pine.array.indexof':value=asArray(args[0],name).indexOf(args[1]);break;
 case 'pine.array.lastindexof':value=asArray(args[0],name).lastIndexOf(args[1]);break;
 case 'pine.array.concat':{const a=asArray(args[0],name),b=asArray(args[1],name);ensureCapacity(a,a.length+b.length);a.push(...b);value=a;break;}
 case 'pine.array.fill':{const a=asArray(args[0],name),from=index(args[2]??0,'array fill start'),to=index(args[3]??a.length,'array fill end');if(from>to||to>a.length)throw new RangeError('array.fill expects 0 <= from <= to <= array.size');a.fill(args[1],from,to);break;}
 case 'pine.array.first':value=asArray(args[0],name)[0]??null;break;
 case 'pine.array.last':{const a=asArray(args[0],name);value=a.length?a[a.length-1]??null:null;break;}
 case 'pine.array.join':value=asArray(args[0],name).map(v=>v==null?'na':String(v)).join(String(args[1]??','));break;
 case 'pine.array.sum':
 case 'pine.array.avg':
 case 'pine.array.min':
 case 'pine.array.max':{const a=numbers(asArray(args[0],name),name);if(name==='pine.array.sum')value=a.reduce((x,y)=>x+y,0);else if(!a.length)value=null;else if(name==='pine.array.avg')value=a.reduce((x,y)=>x+y,0)/a.length;else if(name==='pine.array.min')value=Math.min(...a);else value=Math.max(...a);break;}
 case 'pine.array.some':value=asArray(args[0],name).some(truthy);break;
 case 'pine.array.every':value=asArray(args[0],name).every(truthy);break;
 case 'pine.array.binary_search':
 case 'pine.array.binary_search_leftmost':
 case 'pine.array.binary_search_rightmost':{const a=numbers(asArray(args[0],name),name),target=Number(args[1]);if(!Number.isFinite(target))throw new TypeError(name+' target must be finite');for(let i=1;i<a.length;i++)if(a[i]!<a[i-1]!)throw new Error(name+' requires ascending-sorted input');const l=lower(a,target),r=upper(a,target),found=r>l;value=name==='pine.array.binary_search'?(found?l:-1):name==='pine.array.binary_search_leftmost'?(found?l:Math.max(0,l-1)):(found?r-1:r);break;}
 }
 return Object.freeze({handled:true,value});
}
