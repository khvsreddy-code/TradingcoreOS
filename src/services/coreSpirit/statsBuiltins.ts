/**
 * Deterministic descriptive and normal-theory inferential statistics.
 *
 * Inputs are bounded arrays. null/undefined/NaN are treated as missing and
 * omitted pairwise; infinities are rejected. No global RNG or hidden state.
 */
import { CORE_SCRIPT_MAX_COLLECTION_LENGTH } from './coreScriptCollections';
export type CoreSpiritStatsExecution=Readonly<{handled:boolean;value?:unknown}>;
const NAMES=new Set([
  'stats.count','stats.sum','stats.mean','stats.median','stats.min','stats.max',
  'stats.variance','stats.stdev','stats.mad','stats.percentile','stats.quantile',
  'stats.covariance','stats.correlation','stats.zscore','stats.skewness','stats.kurtosis',
  'stats.normal_pdf','stats.normal_cdf','stats.normal_quantile','stats.normal_mean_interval',
]);
function finite(value:unknown,label:string):number {
  const n=Number(value);
  if(!Number.isFinite(n))throw new TypeError(label+' must be finite');
  return n;
}
function sampleValues(value:unknown,label:string):number[] {
  if(!Array.isArray(value))throw new TypeError(label+' expects an array<float>');
  if(value.length>CORE_SCRIPT_MAX_COLLECTION_LENGTH)throw new RangeError(label+' exceeds the collection limit');
  const values:number[]=[];
  for(let i=0;i<value.length;i++){
    const item=value[i];
    if(item===null||item===undefined)continue;
    if(typeof item!=='number')throw new TypeError(label+' expects numeric values (invalid index '+i+')');
    if(Number.isNaN(item))continue;
    if(!Number.isFinite(item))throw new TypeError(label+' rejects infinite values (invalid index '+i+')');
    values.push(item);
  }
  return values;
}
function pairs(left:unknown,right:unknown,label:string):Array<[number,number]> {
  if(!Array.isArray(left)||!Array.isArray(right))throw new TypeError(label+' expects two arrays');
  if(left.length!==right.length)throw new RangeError(label+' requires arrays of identical length');
  if(left.length>CORE_SCRIPT_MAX_COLLECTION_LENGTH)throw new RangeError(label+' exceeds the collection limit');
  const out:Array<[number,number]>=[];
  for(let i=0;i<left.length;i++){
    const a=left[i],b=right[i];
    if(a==null||b==null||(typeof a==='number'&&Number.isNaN(a))||(typeof b==='number'&&Number.isNaN(b)))continue;
    if(typeof a!=='number'||typeof b!=='number'||!Number.isFinite(a)||!Number.isFinite(b))
      throw new TypeError(label+' requires finite numeric pairs (invalid index '+i+')');
    out.push([a,b]);
  }
  return out;
}
function mean(values:readonly number[]):number|null {
  if(!values.length)return null;
  let sum=0,correction=0;
  for(const x of values){const y=x-correction,t=sum+y;correction=(t-sum)-y;sum=t;}
  return sum/values.length;
}
function variance(values:readonly number[],sample:boolean):number|null {
  const avg=mean(values);
  if(avg===null||values.length<(sample?2:1))return null;
  let sum=0,correction=0;
  for(const x of values){const term=(x-avg)*(x-avg)-correction,t=sum+term;correction=(t-sum)-term;sum=t;}
  return sum/(values.length-(sample?1:0));
}
function quantileSorted(sorted:readonly number[],p:number):number|null {
  if(!sorted.length)return null;
  if(p<0||p>1)throw new RangeError('quantile probability must be in [0,1]');
  const index=(sorted.length-1)*p,lo=Math.floor(index),hi=Math.ceil(index),fraction=index-lo;
  return sorted[lo]!+(sorted[hi]!-sorted[lo]!)*fraction;
}
function median(values:readonly number[]):number|null {
  return quantileSorted([...values].sort((a,b)=>a-b),0.5);
}
function percentile(values:readonly number[],p:number):number|null {
  return quantileSorted([...values].sort((a,b)=>a-b),p/100);
}
function covarianceOf(data:readonly [number,number][],sample:boolean):number|null {
  if(data.length<(sample?2:1))return null;
  const mx=mean(data.map(x=>x[0]))!,my=mean(data.map(x=>x[1]))!;
  let sum=0,correction=0;
  for(const [x,y] of data){const term=(x-mx)*(y-my)-correction,t=sum+term;correction=(t-sum)-term;sum=t;}
  return sum/(data.length-(sample?1:0));
}
function correlationOf(data:readonly [number,number][]):number|null {
  if(data.length<2)return null;
  const vx=variance(data.map(x=>x[0]),true),vy=variance(data.map(x=>x[1]),true);
  const cov=covarianceOf(data,true);
  if(vx===null||vy===null||cov===null||vx<=0||vy<=0)return null;
  return Math.max(-1,Math.min(1,cov/Math.sqrt(vx*vy)));
}
function normalPdf(x:number,mu:number,sigma:number):number {
  if(!(sigma>0))throw new RangeError('normal standard deviation must be greater than zero');
  const z=(x-mu)/sigma;
  return Math.exp(-0.5*z*z)/(sigma*Math.sqrt(2*Math.PI));
}
/** Abramowitz-Stegun 7.1.26 approximation. */
function normalCdf(x:number,mu:number,sigma:number):number {
  if(!(sigma>0))throw new RangeError('normal standard deviation must be greater than zero');
  const z=(x-mu)/sigma,sign=z<0?-1:1,a=Math.abs(z)/Math.sqrt(2);
  const t=1/(1+0.3275911*a);
  const erf=1-(((((1.061405429*t-1.453152027)*t)+1.421413741)*t-0.284496736)*t+0.254829592)*t*Math.exp(-a*a);
  return Math.max(0,Math.min(1,0.5*(1+sign*erf)));
}
/** Acklam's rational inverse-normal approximation. */
function normalQuantile(p:number,mu:number,sigma:number):number {
  if(!(p>0&&p<1))throw new RangeError('normal quantile probability must be strictly between 0 and 1');
  if(!(sigma>0))throw new RangeError('normal standard deviation must be greater than zero');
  const a=[-3.969683028665376e+1,2.209460984245205e+2,-2.759285104469687e+2,1.383577518672690e+2,-3.066479806614716e+1,2.506628277459239];
  const b=[-5.447609879822406e+1,1.615858368580409e+2,-1.556989798598866e+2,6.680131188771972e+1,-1.328068155288572e+1];
  const c=[-7.784894002430293e-3,-3.223964580411365e-1,-2.400758277161838,-2.549732539343734,4.374664141464968,2.938163982698783];
  const d=[7.784695709041462e-3,3.224671290700398e-1,2.445134137142996,3.754408661907416];
  const low=0.02425,high=1-low;
  let q:number,r:number,z:number;
  if(p<low){q=Math.sqrt(-2*Math.log(p));z=(((((c[0]!*q+c[1]!)*q+c[2]!)*q+c[3]!)*q+c[4]!)*q+c[5]!)/((((d[0]!*q+d[1]!)*q+d[2]!)*q+d[3]!)*q+1);}
  else if(p>high){q=Math.sqrt(-2*Math.log(1-p));z=-(((((c[0]!*q+c[1]!)*q+c[2]!)*q+c[3]!)*q+c[4]!)*q+c[5]!)/((((d[0]!*q+d[1]!)*q+d[2]!)*q+d[3]!)*q+1);}
  else {q=p-0.5;r=q*q;z=(((((a[0]!*r+a[1]!)*r+a[2]!)*r+a[3]!)*r+a[4]!)*r+a[5]!)*q/(((((b[0]!*r+b[1]!)*r+b[2]!)*r+b[3]!)*r+b[4]!)*r+1);}
  return mu+sigma*z;
}
export function executeCoreSpiritStatsBuiltin(name:string,args:readonly unknown[]):CoreSpiritStatsExecution {
  if(!NAMES.has(name))return Object.freeze({handled:false});
  let value:unknown=null;
  switch(name){
    case 'stats.count':value=sampleValues(args[0],name).length;break;
    case 'stats.sum':value=sampleValues(args[0],name).reduce((a,b)=>a+b,0);break;
    case 'stats.mean':value=mean(sampleValues(args[0],name));break;
    case 'stats.median':value=median(sampleValues(args[0],name));break;
    case 'stats.min':{const v=sampleValues(args[0],name);value=v.length?Math.min(...v):null;break;}
    case 'stats.max':{const v=sampleValues(args[0],name);value=v.length?Math.max(...v):null;break;}
    case 'stats.variance':value=variance(sampleValues(args[0],name),args[1]===true);break;
    case 'stats.stdev':{const v=variance(sampleValues(args[0],name),args[1]===true);value=v===null?null:Math.sqrt(v);break;}
    case 'stats.mad':{const v=sampleValues(args[0],name),m=median(v);value=m===null?null:median(v.map(x=>Math.abs(x-m)));break;}
    case 'stats.percentile':value=percentile(sampleValues(args[0],name),finite(args[1],'percentile') );break;
    case 'stats.quantile':value=quantileSorted(sampleValues(args[0],name).sort((a,b)=>a-b),finite(args[1],'quantile probability'));break;
    case 'stats.covariance':value=covarianceOf(pairs(args[0],args[1],name),args[2]===true);break;
    case 'stats.correlation':value=correlationOf(pairs(args[0],args[1],name));break;
    case 'stats.zscore':{const v=sampleValues(args[0],name),m=mean(v),s=variance(v,false);value=m===null||s===null||s===0?null:(finite(args[1],'z-score value')-m)/Math.sqrt(s);break;}
    case 'stats.skewness':{const v=sampleValues(args[0],name),m=mean(v),s=variance(v,false);if(m===null||s===null||v.length<3||s===0){value=null;break;}const sd=Math.sqrt(s);value=v.reduce((sum,x)=>sum+((x-m)/sd)**3,0)/v.length;break;}
    case 'stats.kurtosis':{const v=sampleValues(args[0],name),m=mean(v),s=variance(v,false);if(m===null||s===null||v.length<4||s===0){value=null;break;}const sd=Math.sqrt(s);value=v.reduce((sum,x)=>sum+((x-m)/sd)**4,0)/v.length-3;break;}
    case 'stats.normal_pdf':value=normalPdf(finite(args[0],'x'),finite(args[1]??0,'mean'),finite(args[2]??1,'standard deviation'));break;
    case 'stats.normal_cdf':value=normalCdf(finite(args[0],'x'),finite(args[1]??0,'mean'),finite(args[2]??1,'standard deviation'));break;
    case 'stats.normal_quantile':value=normalQuantile(finite(args[0],'probability'),finite(args[1]??0,'mean'),finite(args[2]??1,'standard deviation'));break;
    case 'stats.normal_mean_interval':{
      const v=sampleValues(args[0],name),confidence=finite(args[1]??0.95,'confidence level');
      if(!(confidence>0&&confidence<1))throw new RangeError('confidence level must be strictly between 0 and 1');
      const m=mean(v),s=variance(v,true);
      if(m===null||s===null){value=null;break;}
      const z=normalQuantile(0.5+confidence/2,0,1),margin=z*Math.sqrt(s/v.length);
      value=Object.freeze([m-margin,m+margin]);break;
    }
  }
  return Object.freeze({handled:true,value});
}
