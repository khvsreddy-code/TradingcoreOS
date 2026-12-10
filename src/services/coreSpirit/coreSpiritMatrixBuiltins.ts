/**
 * Pine-compatible numeric matrix namespace adapter.
 *
 * Storage and the core linear algebra operations are shared with CoreSpirit's
 * canonical dense Float64Array matrix representation. Pine's API is a façade,
 * not a second matrix engine.
 */
import {
  coreSpiritMatrixAdd,
  coreSpiritMatrixMultiply,
  coreSpiritMatrixTranspose,
  type CoreSpiritDenseMatrix,
} from './quantMath';

export type CoreSpiritMatrixExecution=Readonly<{handled:boolean;value?:unknown}>;
const MAX_DIMENSION=256;
const MAX_CELLS=65_536;
const NAMES=new Set([
  'pine.matrix.new','pine.matrix.rows','pine.matrix.columns','pine.matrix.get','pine.matrix.set',
  'pine.matrix.add','pine.matrix.mult','pine.matrix.transpose','pine.matrix.det','pine.matrix.inv',
  'pine.matrix.sum','pine.matrix.avg','pine.matrix.copy','pine.matrix.fill','pine.matrix.trace',
  'pine.matrix.is_diagonal','pine.matrix.is_identity','pine.matrix.is_symmetric','pine.matrix.is_zero',
  'pine.matrix.is_equal',
]);
function dimension(value:unknown,label:string):number {
  const n=Number(value);
  if(!Number.isInteger(n)||n<1||n>MAX_DIMENSION)throw new RangeError(label+' must be an integer between 1 and '+MAX_DIMENSION);
  return n;
}
function matrix(value:unknown,label:string):CoreSpiritDenseMatrix {
  if(!value||typeof value!=='object'||(value as CoreSpiritDenseMatrix).kind!=='matrix')
    throw new TypeError(label+' expects matrix<float>');
  const item=value as CoreSpiritDenseMatrix;
  if(!Number.isInteger(item.rows)||!Number.isInteger(item.columns)||item.rows<1||item.columns<1||
     item.rows>MAX_DIMENSION||item.columns>MAX_DIMENSION||item.rows*item.columns>MAX_CELLS||
     !(item.data instanceof Float64Array)||item.data.length!==item.rows*item.columns)
    throw new RangeError(label+' received an invalid matrix shape');
  return item;
}
function index(value:unknown,limit:number,label:string):number {
  const n=Number(value);
  if(!Number.isInteger(n)||n<0||n>=limit)throw new RangeError(label+' must be an integer in [0,'+(limit-1)+']');
  return n;
}
function rangeEnd(value:unknown,limit:number,label:string):number {
  const n=Number(value);
  if(!Number.isInteger(n)||n<0||n>limit)throw new RangeError(label+' must be an integer in [0,'+limit+']');
  return n;
}
function numeric(value:unknown,label:string,allowMissing=false):number {
  if(allowMissing&&(value===null||value===undefined))return Number.NaN;
  const n=Number(value);
  if(!Number.isFinite(n))throw new TypeError(label+' must be a finite number');
  return n;
}
function finiteMatrix(value:CoreSpiritDenseMatrix,label:string):void {
  for(let i=0;i<value.data.length;i++)if(!Number.isFinite(value.data[i]!))
    throw new TypeError(label+' requires a matrix containing only finite values (invalid cell '+i+')');
}
function determinantOf(value:CoreSpiritDenseMatrix):number {
  if(value.rows!==value.columns)throw new RangeError('matrix.det requires a square matrix');
  finiteMatrix(value,'matrix.det');
  const n=value.rows;
  const a=Array.from({length:n},(_,r)=>Array.from({length:n},(_,c)=>value.data[r*n+c]!));
  let determinant=1;
  let scale=0;
  for(const row of a)for(const v of row)scale=Math.max(scale,Math.abs(v));
  if(scale===0)return 0;
  const tolerance=Number.EPSILON*Math.max(1,n)*scale;
  for(let col=0;col<n;col++){
    let pivot=col;
    for(let row=col+1;row<n;row++)if(Math.abs(a[row]![col]!)>Math.abs(a[pivot]![col]!))pivot=row;
    const pivotValue=a[pivot]![col]!;
    if(Math.abs(pivotValue)<=tolerance)return 0;
    if(pivot!==col){[a[pivot],a[col]]=[a[col]!,a[pivot]!];determinant=-determinant;}
    const diagonal=a[col]![col]!;
    determinant*=diagonal;
    for(let row=col+1;row<n;row++){
      const factor=a[row]![col]!/diagonal;
      for(let k=col+1;k<n;k++)a[row]![k]-=factor*a[col]![k]!;
      a[row]![col]=0;
    }
  }
  return determinant;
}
function inverseOf(value:CoreSpiritDenseMatrix):CoreSpiritDenseMatrix {
  if(value.rows!==value.columns)throw new RangeError('matrix.inv requires a square matrix');
  finiteMatrix(value,'matrix.inv');
  const n=value.rows;
  const a=Array.from({length:n},(_,r)=>Array.from({length:n*2},(_,c)=>
    c<n?value.data[r*n+c]!:(c-n===r?1:0)));
  let scale=0;for(const row of a)for(let c=0;c<n;c++)scale=Math.max(scale,Math.abs(row[c]!));
  if(scale===0)throw new RangeError('matrix.inv cannot invert a singular matrix');
  const tolerance=Number.EPSILON*Math.max(1,n)*scale;
  for(let col=0;col<n;col++){
    let pivot=col;
    for(let row=col+1;row<n;row++)if(Math.abs(a[row]![col]!)>Math.abs(a[pivot]![col]!))pivot=row;
    const divisor=a[pivot]![col]!;
    if(Math.abs(divisor)<=tolerance)throw new RangeError('matrix.inv cannot invert a singular matrix');
    if(pivot!==col)[a[pivot],a[col]]=[a[col]!,a[pivot]!];
    for(let c=0;c<n*2;c++)a[col]![c]/=divisor;
    for(let row=0;row<n;row++){
      if(row===col)continue;
      const factor=a[row]![col]!;
      for(let c=0;c<n*2;c++)a[row]![c]-=factor*a[col]![c]!;
    }
  }
  const data=new Float64Array(n*n);
  for(let r=0;r<n;r++)for(let c=0;c<n;c++)data[r*n+c]=a[r]![n+c]!;
  return Object.freeze({kind:'matrix' as const,rows:n,columns:n,data});
}
function sumOf(value:CoreSpiritDenseMatrix):number {
  finiteMatrix(value,'matrix.sum');let total=0;
  for(const v of value.data)total+=v;
  return total;
}
function close(a:number,b:number):boolean{return Math.abs(a-b)<=1e-10*Math.max(1,Math.abs(a),Math.abs(b));}

export function executeCoreSpiritMatrixBuiltin(name:string,args:readonly unknown[]):CoreSpiritMatrixExecution {
  if(!NAMES.has(name))return Object.freeze({handled:false});
  let value:unknown=null;
  switch(name){
    case 'pine.matrix.new':{
      const rows=dimension(args[0],'matrix rows'),columns=dimension(args[1],'matrix columns');
      if(rows*columns>MAX_CELLS)throw new RangeError('matrix exceeds the '+MAX_CELLS+' cell limit');
      const initial=numeric(args[2]??null,'matrix initial_value',true);
      const data=new Float64Array(rows*columns);data.fill(initial);
      value=Object.freeze({kind:'matrix' as const,rows,columns,data});break;
    }
    case 'pine.matrix.rows':value=matrix(args[0],name).rows;break;
    case 'pine.matrix.columns':value=matrix(args[0],name).columns;break;
    case 'pine.matrix.get':{
      const m=matrix(args[0],name),r=index(args[1],m.rows,'matrix row'),c=index(args[2],m.columns,'matrix column');
      value=m.data[r*m.columns+c]??null;break;
    }
    case 'pine.matrix.set':{
      const m=matrix(args[0],name),r=index(args[1],m.rows,'matrix row'),c=index(args[2],m.columns,'matrix column');
      m.data[r*m.columns+c]=numeric(args[3],'matrix value',true);break;
    }
    case 'pine.matrix.add':value=coreSpiritMatrixAdd(args[0],args[1]);break;
    case 'pine.matrix.mult':value=coreSpiritMatrixMultiply(args[0],args[1]);break;
    case 'pine.matrix.transpose':value=coreSpiritMatrixTranspose(args[0]);break;
    case 'pine.matrix.det':value=determinantOf(matrix(args[0],name));break;
    case 'pine.matrix.inv':value=inverseOf(matrix(args[0],name));break;
    case 'pine.matrix.sum':value=sumOf(matrix(args[0],name));break;
    case 'pine.matrix.avg':{const m=matrix(args[0],name);value=sumOf(m)/m.data.length;break;}
    case 'pine.matrix.copy':{
      const m=matrix(args[0],name);
      value=Object.freeze({kind:'matrix' as const,rows:m.rows,columns:m.columns,data:new Float64Array(m.data)});
      break;
    }
    case 'pine.matrix.fill':{
      const m=matrix(args[0],name);
      const fromRow=rangeEnd(args[2]??0,m.rows,'matrix fill from_row');
      const toRow=args[3]===undefined?m.rows:rangeEnd(args[3],m.rows,'matrix fill to_row');
      const fromColumn=rangeEnd(args[4]??0,m.columns,'matrix fill from_column');
      const toColumn=args[5]===undefined?m.columns:rangeEnd(args[5],m.columns,'matrix fill to_column');
      if(fromRow>toRow||fromColumn>toColumn)
        throw new RangeError('matrix.fill expects half-open row and column ranges in ascending order');
      const fillValue=numeric(args[1],'matrix fill value',true);
      for(let row=fromRow;row<toRow;row++)for(let column=fromColumn;column<toColumn;column++)
        m.data[row*m.columns+column]=fillValue;
      break;
    }
    case 'pine.matrix.trace':{
      const m=matrix(args[0],name);if(m.rows!==m.columns)throw new RangeError('matrix.trace requires a square matrix');
      finiteMatrix(m,'matrix.trace');let trace=0;for(let i=0;i<m.rows;i++)trace+=m.data[i*m.columns+i]!;value=trace;break;
    }
    case 'pine.matrix.is_diagonal':
    case 'pine.matrix.is_identity':
    case 'pine.matrix.is_symmetric':
    case 'pine.matrix.is_zero':{
      const m=matrix(args[0],name);finiteMatrix(m,name);
      if((name==='pine.matrix.is_symmetric'||name==='pine.matrix.is_identity')&&m.rows!==m.columns){value=false;break;}
      let result=true;
      for(let r=0;r<m.rows&&result;r++)for(let c=0;c<m.columns;c++){
        const cell=m.data[r*m.columns+c]!;
        if(name==='pine.matrix.is_zero'&&!close(cell,0)){result=false;break;}
        if((name==='pine.matrix.is_diagonal'||name==='pine.matrix.is_identity')&&r!==c&&!close(cell,0)){result=false;break;}
        if(name==='pine.matrix.is_identity'&&r===c&&!close(cell,1)){result=false;break;}
        if(name==='pine.matrix.is_symmetric'&&!close(cell,m.data[c*m.columns+r]!)){result=false;break;}
      }
      value=result;break;
    }
    case 'pine.matrix.is_equal':{
      const a=matrix(args[0],name),b=matrix(args[1],name);
      value=a.rows===b.rows&&a.columns===b.columns&&a.data.every((v,i)=>close(v,b.data[i]!));break;
    }
  }
  return Object.freeze({handled:true,value});
}
