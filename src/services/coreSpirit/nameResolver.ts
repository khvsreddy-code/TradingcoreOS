import { updateCoreSpiritAstNodeMetadata, type CoreSpiritAst, type CoreSpiritAstNode } from './ast';
import { CORE_SPIRIT_BUILTINS } from './standardLibrary';
import type { CoreSpiritType } from './typeSystem';
import { resolveCoreSpiritComponent, type CoreSpiritComponentRegistryLike } from './coreSpiritComponents';
import { CORE_SPIRIT_LIBRARY_ROOT_NAMESPACES, resolveCoreSpiritLibraryCall } from './standardLibraryNamespaces';

export type CoreSpiritNameDiagnostic = {
  severity:'error'; code:string; message:string; line?:number; column?:number; start?:number; end?:number;
};

export type CoreSpiritNameResolution = {
  diagnostics:CoreSpiritNameDiagnostic[];
  declarations:Map<string,CoreSpiritType>;
};

const builtinSeries=new Set(['open','high','low','close','volume','time']);
const builtinState=new Set(['na','bar_index']);
const builtinDataReferences=new Set(['market','timeframe','series']);
const builtinNamespaces=new Set(['ui','visual','app','scan','chart','alert',...CORE_SPIRIT_LIBRARY_ROOT_NAMESPACES]);

export function resolveCoreSpiritNames(ast:CoreSpiritAst, options:{components?:CoreSpiritComponentRegistryLike;frontend?:'corescript'|'pine-v6'}={}):CoreSpiritNameResolution{
  const diagnostics:CoreSpiritNameDiagnostic[]=[];
  const declarations=new Map<string,CoreSpiritType>();
  const componentSource=options.components;
  const report=(n:CoreSpiritAstNode,message:string,code:string)=>{
    diagnostics.push({severity:'error',code,message,line:n.span?.line,column:n.span?.column,start:n.span?.start,end:n.span?.end});
    updateCoreSpiritAstNodeMetadata(n,{diagnostics:[...(n.metadata?.diagnostics ?? []),{code,severity:'error',message}]});
  };

  const expression=(n:CoreSpiritAstNode,scope:Map<string,CoreSpiritType>)=>{
    switch(n.type){
      case 'identifier': {
        if(scope.has(n.name)) updateCoreSpiritAstNodeMetadata(n,{resolvedSymbol:`local:${n.name}`});
        else if(builtinSeries.has(n.name)) updateCoreSpiritAstNodeMetadata(n,{resolvedSymbol:`series:${n.name}`});
        else if(builtinState.has(n.name)) updateCoreSpiritAstNodeMetadata(n,{resolvedSymbol:`builtin:${n.name}`});
        else if(builtinNamespaces.has(n.name) || (options.frontend==='pine-v6' && n.name==='order')) updateCoreSpiritAstNodeMetadata(n,{resolvedSymbol:`namespace:${n.name}`});
        else if(resolveCoreSpiritComponent(componentSource,n.name)) updateCoreSpiritAstNodeMetadata(n,{resolvedSymbol:`component:${n.name}`});
        else report(n,`Unknown identifier '${n.name}'`,'UNKNOWN_IDENTIFIER');
        break;
      }
      case 'call':
        if(!builtinDataReferences.has(n.name)&&!CORE_SPIRIT_BUILTINS.has(n.name)&&!resolveCoreSpiritComponent(componentSource,n.name))
          report(n,`Unknown function '${n.name}'`,'UNKNOWN_FUNCTION');
        n.args.forEach(a=>expression(a,scope));
        break;
      case 'index':
        expression(n.target,scope);expression(n.index,scope);break;
      case 'arrayLiteral': n.elements.forEach(item=>expression(item,scope)); break;
      case 'mapLiteral': n.entries.forEach(entry=>expression(entry.value,scope)); break;
      case 'member':
        expression(n.target,scope);break;
      case 'memberCall':
        if(n.target.type==='identifier'){
          const namespace=n.target.name;
          if(['ui','visual','app','scan'].includes(namespace)){
            n.args.forEach((a,index)=>{
              const actionPosition=(n.member==='button'&&index===1)||(n.member==='toggle'&&index===2)||(n.member==='number'&&index===2)||(n.member==='slider'&&index===4);
              if(actionPosition&&a.type==='identifier'&&!scope.has(a.name))return;
              expression(a,scope);
            });
            break;
          }
          if(namespace==='panel'){
            n.args.forEach((a,index)=>{
              const isAction=(n.member==='button'&&index===1)||(n.member==='toggle'&&index===2)||(n.member==='number'&&index===2)||(n.member==='slider'&&index===4);
              if(isAction&&a.type==='identifier'&&!scope.has(a.name))return;
              expression(a,scope);
            });
            break;
          }
          if(CORE_SPIRIT_LIBRARY_ROOT_NAMESPACES.includes(namespace as typeof CORE_SPIRIT_LIBRARY_ROOT_NAMESPACES[number])){
            if(!resolveCoreSpiritLibraryCall(namespace,n.member,componentSource))
              report(n,`Unknown standard-library member '${namespace}.${n.member}'`,'UNKNOWN_MEMBER');
            n.args.forEach(a=>expression(a,scope));
            break;
          }
        }
        expression(n.target,scope);
        n.args.forEach(a=>expression(a,scope));
        break;
      case 'unary':expression(n.operand,scope);break;
      case 'binary':expression(n.left,scope);expression(n.right,scope);break;
      case 'conditional':expression(n.condition,scope);expression(n.whenTrue,scope);expression(n.whenFalse,scope);break;
      case 'switch':if(n.subject)expression(n.subject,scope);n.arms.forEach(arm=>{arm.matches.forEach(match=>expression(match,scope));expression(arm.value,scope);});if(n.defaultValue)expression(n.defaultValue,scope);break;
      case 'number':case 'string':case 'boolean':case 'null':case 'typeDeclaration':break;
      default:break;
    }
  };

  const statement=(n:CoreSpiritAstNode,scope:Map<string,CoreSpiritType>)=>{
    switch(n.type){
      case 'program':n.body.forEach(x=>statement(x,scope));break;
      case 'onEvent': { const eventScope=new Map(scope); n.body.forEach(x=>statement(x,eventScope)); break; }
      case 'typeDeclaration':break;
      case 'let':
        expression(n.expression,scope);
        scope.set(n.name,'unknown');
        declarations.set(n.name,'unknown');
        break;
      case 'expressionStatement':expression(n.expression,scope);break;
      case 'if':
        expression(n.condition,scope);
        n.thenBranch.forEach(x=>statement(x,new Map(scope)));
        n.elseBranch?.forEach(x=>statement(x,new Map(scope)));
        break;
      case 'while': {
        expression(n.condition,scope);
        const loopScope=new Map(scope);
        n.body.forEach(x=>statement(x,loopScope));
        break;
      }
      case 'forEach': {
        expression(n.iterable,scope);
        const loopScope=new Map(scope); loopScope.set(n.name,'unknown');
        n.body.forEach(x=>statement(x,loopScope));
        break;
      }
      case 'break': case 'continue': break;
    }
  };

  statement(ast,new Map());
  return {diagnostics,declarations};
}
