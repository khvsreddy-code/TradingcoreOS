import { CORE_SPIRIT_STDLIB, CORE_SPIRIT_LIBRARY_GROUPS, getCoreSpiritLibraryGroup } from './standardLibrary';
import { CoreSpiritParser } from './parser';
import { analyzeCoreSpirit } from './semanticAnalyzer';
import { normalizeCoreSpiritSource } from './syntax';
import { getCoreSpiritMemberContracts } from './memberRegistry';
import { CORE_SPIRIT_LANGUAGE_CONCEPTS } from './languageConcepts';
import { getCoreSpiritModelSurfaceDeclarations } from './modelSurface';
import { createCoreSpiritCompilationUnit } from './compilerPipeline';
import { CORE_SPIRIT_LIBRARY_ROOT_NAMESPACES, getCoreSpiritLibraryNamespaceEntries } from './standardLibraryNamespaces';
import { getPineFeatureEditorCompletions } from './pine/pineFeatureRegistry';
import { CORE_SPIRIT_SURFACE_CAPABILITIES } from './languageConcepts';
import { readCoreScriptEdition } from './languageEdition.js';
import { CORE_SPIRIT_LANGUAGE_KEYWORDS, CORE_SPIRIT_EDITION_12_KEYWORDS } from './coreSpiritLanguageDefinition';
import { CORE_SPIRIT_EDITOR_FEATURE_REGISTRY, getCoreSpiritEditorAvailability, coreSpiritAvailabilityLabel } from './coreSpiritFeatureRegistry';
import { getCoreSpiritLibraryEntry } from './standardLibraryNamespaces';

export type CoreSpiritCompletion = { label: string; kind: 'function'|'keyword'|'series'|'visual'|'data'|'type'|'property'; detail: string; insertText?: string; availability?:string };
export type CoreSpiritTypeInfo = { name:string; type:string; detail:string };
export type CoreSpiritUdtInfo = { name:string; fields:Array<{name:string;type:string;detail:string}> };
export type CoreSpiritEditorDiagnostic = { message: string; line: number; column: number; severity: 'error'|'warning' };
export type CoreSpiritHover = { label: string; detail: string; documentation?: string };
export type CoreSpiritSemanticToken = { line: number; column: number; length: number; token: 'keyword'|'function'|'series'|'number'|'string'|'comment'|'identifier' };
export type CoreSpiritDefinition = { name: string; kind: 'variable'|'builtin'; line: number; column: number; start: number; end: number };
export type CoreSpiritCodeAction = { title: string; kind: 'quickfix'|'refactor'; edit?: { start: number; end: number; text: string } };
export type CoreSpiritFoldingRange = { startLine: number; endLine: number; kind: 'region'|'comment' };
export type CoreSpiritCompletionContext = { prefix: string; mode: 'global'|'call'|'member'|'argument'; trigger?: string; cursor?: number; memberTarget?: string };
export type CoreSpiritEditorSnapshot = { diagnostics: CoreSpiritEditorDiagnostic[]; completions: CoreSpiritCompletion[]; formatted: string; tokens: CoreSpiritSemanticToken[]; definitions: CoreSpiritDefinition[]; folds: CoreSpiritFoldingRange[] };

const SNAPSHOT_CACHE = new Map<string, CoreSpiritEditorSnapshot>();


const READABLE_OPERATORS: CoreSpiritCompletion[] = [
  { label:'crossesAbove', kind:'keyword', detail:'readable condition operator • lowers to crossover(a, b)', insertText:'crossesAbove' },
  { label:'crossesBelow', kind:'keyword', detail:'readable condition operator • lowers to crossunder(a, b)', insertText:'crossesBelow' },
];

const CORE_SWITCH_COMPLETIONS: CoreSpiritCompletion[] = [
  {label:'switch',kind:'keyword',detail:'native CoreSpirit edition@1.2 • switch (subject) { case value => result; default => fallback }'},
  {label:'case',kind:'keyword',detail:'native CoreSpirit switch arm • case pattern => expression'},
  {label:'default',kind:'keyword',detail:'native CoreSpirit switch fallback • required until enum exhaustiveness is available'},
];
const KEYWORD_DETAILS:Readonly<Record<string,string>>=Object.freeze({
  let:'declare a value or series binding',const:'declare an immutable binding',if:'conditional block',else:'alternate conditional branch',
  when:'readable conditional/event block; lowers into the shared conditional AST',show:'project a value or signal through the shared Vela output ABI',
  model:'declare a host-bound model artifact',automate:'declare a host-routed event-to-intent flow',order:'declare broker-neutral order intent',
  requires:'declare required host capabilities',data:'declare market/context data',input:'legacy input surface; typed host settings remain restricted',
  fn:'declare a typed pure function',return:'return the function result',type:'declare a user-defined record type',enum:'declare value-only enum members',
  import:'import a registered standard-library namespace',from:'select the registered import source',as:'alias an imported name',
  on:'subscribe to a named host event',while:'bounded while loop (edition 1.2)',for:'bounded collection iteration (edition 1.2)',
  in:'collection iteration separator',break:'exit the innermost loop',continue:'continue the innermost loop',
  switch:'lazy subject-based expression (edition 1.2)',case:'switch case arm',default:'required switch fallback until enum exhaustiveness is available',
  true:'boolean literal',false:'boolean literal',null:'missing-value literal',and:'boolean conjunction',or:'boolean disjunction',
  crossesAbove:'readable crossing operator; lowers to crossover()',crossesBelow:'readable crossing operator; lowers to crossunder()',
  edition:'select the source edition before compiler normalization',signal:'emit a deterministic signal fact',plot:'compatibility output form',
});
const KEYWORDS:CoreSpiritCompletion[]=CORE_SPIRIT_LANGUAGE_KEYWORDS.map(label=>({label,kind:'keyword' as const,detail:KEYWORD_DETAILS[label]??'CoreSpirit language keyword'}));
const TEMPORAL_TYPES: CoreSpiritCompletion[] = [
  {label:'scalar<float>',kind:'type',detail:'explicit scalar numeric type'},
  {label:'series<T>',kind:'type',detail:'typed historical/vector data'},
  {label:'window<T>',kind:'type',detail:'bounded computational window'},
  {label:'state<T>',kind:'type',detail:'persistent transactional program memory'},
  {label:'event<T>',kind:'type',detail:'event occurrence domain'},
  {label:'snapshot<T>',kind:'type',detail:'immutable point-in-time value'},
  {label:'stream<T>',kind:'type',detail:'event-fed stream domain'},
  {label:'confirmed<T>',kind:'type',detail:'temporally confirmed value'},
  {label:'developing<T>',kind:'type',detail:'forming/realtime value'},
  {label:'forecast<T>',kind:'type',detail:'forward/forecast value • never causal by default'},
];
const SAFETY_ANNOTATIONS: CoreSpiritCompletion[] = [
  {label:'@causal',kind:'keyword',detail:'assert the expression is future-independent'},
  {label:'@realtimeSafe',kind:'keyword',detail:'assert historical/live execution semantics remain equivalent'},
  {label:'@lookahead(false)',kind:'keyword',detail:'forbid future/lookahead data'},
  {label:'@repainting',kind:'keyword',detail:'declare known repainting behavior'},
];
const SERIES: CoreSpiritCompletion[] = [
  {label:'open',kind:'series',detail:'series<price> • current symbol • chart timeframe'},
  {label:'high',kind:'series',detail:'series<price> • current symbol • chart timeframe'},
  {label:'low',kind:'series',detail:'series<price> • current symbol • chart timeframe'},
  {label:'close',kind:'series',detail:'series<price> • current symbol • chart timeframe'},
  {label:'volume',kind:'series',detail:'series<volume> • current symbol • chart timeframe'},
  {label:'time',kind:'series',detail:'series<time> • current symbol • chart timeframe'},
];
const UI_ROOT: CoreSpiritCompletion[] = [{ label:'ui', kind:'property', detail:'language-driven runtime UI namespace' }];
const WORKSPACE_ROOTS: CoreSpiritCompletion[] = [
  { label:'app', kind:'property', detail:'declarative trading workspace namespace' },
];
const STANDARD_LIBRARY_ROOTS: CoreSpiritCompletion[] = CORE_SPIRIT_LIBRARY_ROOT_NAMESPACES.map(label => ({ label, kind:'property' as const, availability:getCoreSpiritEditorAvailability(label), detail:coreSpiritAvailabilityLabel(getCoreSpiritEditorAvailability(label))+' · CoreSpirit standard-library namespace' }));
const UI_PANEL_MEMBERS: CoreSpiritCompletion[] = [
  {label:'number',kind:'property',detail:'panel.number(label, value, action?)'},
  {label:'button',kind:'property',detail:'panel.button(label, action?)'},
  {label:'toggle',kind:'property',detail:'panel.toggle(label, value, action?)'},
  {label:'slider',kind:'property',detail:'panel.slider(label, min, max, value?, action?)'},
];
const SYSTEM_CAPABILITIES: CoreSpiritCompletion[] = CORE_SPIRIT_SURFACE_CAPABILITIES.map(label => ({
  label,
  kind:'property' as const,
  detail:'explicit CoreScript system capability',
  insertText:label,
}));

const DATA: CoreSpiritCompletion[] = ['request','lowerTf','depthImbalance','footprintDelta','footprintBuy','footprintSell','footprintPoc','footprintVah','footprintVal','footprintRows'].map(label => ({ label, kind:'data', detail:'host-provided market-data capability' }));

function getCoreSpiritUdtInfos(source: string): CoreSpiritUdtInfo[] {
  const out:CoreSpiritUdtInfo[]=[];
  const re=/\btype\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{([\s\S]*?)\}/g; let m:RegExpExecArray|null;
  while((m=re.exec(source))){ const fields:Array<{name:string;type:string;detail:string}>=[]; const fr=/([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([A-Za-z_][A-Za-z0-9_]*(?:<[^>]+>)?)/g; let f:RegExpExecArray|null; while((f=fr.exec(m[2]))) fields.push({name:f[1],type:f[2],detail:`${m[1]}.${f[1]}: ${f[2]}`}); out.push({name:m[1],fields}); }
  return out;
}

export function getCoreSpiritUdtMembers(source:string, typeName:string):CoreSpiritCompletion[]{
  const udt=getCoreSpiritUdtInfos(source).find(x=>x.name===typeName);
  return udt?.fields.map(f=>({label:f.name,kind:'property',detail:f.detail,insertText:f.name})) || [];
}

export function getCoreSpiritTypeInfo(source:string, cursor:number):CoreSpiritTypeInfo|null {
  const before=source.slice(0,Math.max(0,cursor));
  const word=before.match(/[A-Za-z_][A-Za-z0-9_]*$/)?.[0];
  if(!word) return null;

  try {
    const unit=createCoreSpiritCompilationUnit(source);
    if(!unit.diagnostics.length&&unit.semantic) {
      const type=unit.semantic.symbols.get(word);
      if(type) return {name:word,type,detail:`${word}: ${type}`};

      const udt=unit.semantic.udts.get(word);
      if(udt) return {name:word,type:`type ${udt.name}`,detail:`${udt.fields.length} field(s)`};
    }
  } catch {
    // Editor type info remains best-effort while the user is typing invalid code.
  }

  const builtin=SERIES.find(x=>x.label===word);
  if(builtin) { const semantic = word === 'volume' ? 'series<volume>' : word === 'time' ? 'series<time>' : 'series<price>'; return {name:word,type:semantic,detail:`built-in market series • ${semantic}`}; }

  const udt=getCoreSpiritUdtInfos(source).find(x=>x.name===word);
  if(udt) return {name:word,type:`type ${udt.name}`,detail:`${udt.fields.length} field(s)`};

  return null;
}

export function getCoreSpiritLanguageConcepts() {
  return CORE_SPIRIT_LANGUAGE_CONCEPTS.map(concept => ({
    concept,
    detail: concept === 'DATA' ? 'market/context inputs'
      : concept === 'LET' ? 'values and series bindings'
      : concept === 'WHEN' ? 'conditions and event guards'
      : concept === 'SHOW' ? 'visual scene projection'
      : concept === 'MODEL' ? 'feature/prediction declaration'
      : 'event-to-order-intent orchestration',
  }));
}

function allCompletions(): CoreSpiritCompletion[] {
  const hiddenImplementationVisuals = new Set([
    'plot','marker','label','labelAt','line','zone','box','band','fill','gradient',
    'arrow','shape','heatmap','polyline','hline','bg','barcolor','table','text',
    'polygon','customVisual',
  ]);
  const groupRank = new Map(CORE_SPIRIT_LIBRARY_GROUPS.map((group, index) => [group.id, index] as const));
  const functions = CORE_SPIRIT_STDLIB
    .filter(x => x.name !== 'show' && !hiddenImplementationVisuals.has(x.name))
    .map(x => ({
      label:x.name,
      kind:'function' as const,
      availability:getCoreSpiritEditorAvailability(x.name),
      detail:`${coreSpiritAvailabilityLabel(getCoreSpiritEditorAvailability(x.name))} · ${getCoreSpiritLibraryGroup(x.name)?.label ?? 'Advanced'} • ${x.returnType}${x.capability ? ` • ${x.capability}` : ''}`,
      _rank: groupRank.get(getCoreSpiritLibraryGroup(x.name)?.id ?? 'data') ?? 99,
      _advanced: x.category === 'extension' && !getCoreSpiritLibraryGroup(x.name),
    }))
    .sort((a,b) => a._rank - b._rank || a.label.localeCompare(b.label))
    .map(({_rank,_advanced,...item}) => item);
  const advancedVisuals = [...hiddenImplementationVisuals].map(name => ({
    label:name,
    kind:'visual' as const,
    availability:getCoreSpiritEditorAvailability(name),
    detail:coreSpiritAvailabilityLabel(getCoreSpiritEditorAvailability(name))+' · advanced/compatibility visual API • SHOW is the primary surface',
  }));
  return [...READABLE_OPERATORS, ...KEYWORDS, ...TEMPORAL_TYPES, ...SAFETY_ANNOTATIONS, ...SERIES, ...SYSTEM_CAPABILITIES, ...UI_ROOT, ...WORKSPACE_ROOTS, ...STANDARD_LIBRARY_ROOTS, ...DATA, ...functions, ...advancedVisuals];
}


export function getCoreSpiritCompletionContext(source: string, cursor = source.length): CoreSpiritCompletionContext {
  const before = source.slice(0, Math.max(0, cursor));
  const line = before.slice(before.lastIndexOf('\n') + 1);
  const word = line.match(/[A-Za-z_][A-Za-z0-9_]*$/)?.[0] || '';
  if (/\.[A-Za-z_][A-Za-z0-9_]*$/.test(line)) {
    const memberTarget = line.match(/((?:[A-Za-z_][A-Za-z0-9_]*)|(?:market|timeframe)\s*\([^)]*\))\.[A-Za-z_][A-Za-z0-9_]*$/)?.[1];
    return { prefix: word, mode: 'member', trigger: '.', cursor, memberTarget };
  }
  if (/\b[A-Za-z_][A-Za-z0-9_]*\s*\([^)]*$/.test(line)) return { prefix: word, mode: 'argument', trigger: '(' };
  if (/\b(?:plot|label|box|zone|band|gradient|shape|heatmap|arrow|polyline|hline|table)\s*\([^)]*$/.test(line)) return { prefix: word, mode: 'call' };
  return { prefix: word, mode: 'global' };
}

export function getCoreSpiritCompletions(prefix = '', context: Partial<CoreSpiritCompletionContext> = {}, source = '', options:{resolveSemanticTypes?:boolean} = {}): CoreSpiritCompletion[] {
  const pineEditorContext = /^\s*\/\/\s*@/m.test(source) || /^\s*(?:indicator|strategy|library)\s*\(/m.test(source);
  const pineCompletions = pineEditorContext ? getPineFeatureEditorCompletions() : [];
  const coreSwitchCompletions = !pineEditorContext && readCoreScriptEdition(source).edition==='1.2'
    ? CORE_SWITCH_COMPLETIONS
    : [];
  const edition=readCoreScriptEdition(source).edition;
  const editionFilteredCompletions=allCompletions().filter(item=>edition==='1.2'||!(CORE_SPIRIT_EDITION_12_KEYWORDS as readonly string[]).includes(item.label));
  const all = [...editionFilteredCompletions, ...pineCompletions, ...coreSwitchCompletions, ...getCoreSpiritUdtInfos(source).map(u=>({label:u.name,kind:'type' as const,detail:`CoreSpirit type • ${u.fields.length} fields`}))];
  const needle = (prefix || context.prefix || '').trim().toLowerCase();
  if (context.mode === 'member') {
    const before=source.slice(0,Math.max(0,context.cursor ?? source.length)); const target=before.match(/((?:[A-Za-z_][A-Za-z0-9_]*)|(?:market|timeframe)\s*\([^)]*\))\.([A-Za-z_]*)$/)?.[1];
    if (target && (CORE_SPIRIT_LIBRARY_ROOT_NAMESPACES as readonly string[]).includes(target)) {
      const members = getCoreSpiritLibraryNamespaceEntries(target as any).map(entry => ({
        label:entry.member,
        kind:'function' as const,
        availability:getCoreSpiritEditorAvailability(entry.qualifiedName),
        detail:coreSpiritAvailabilityLabel(getCoreSpiritEditorAvailability(entry.qualifiedName))+' · '+entry.description+(entry.canonicalBuiltin?' → '+entry.canonicalBuiltin:entry.componentId?' → '+entry.componentId:''),
      }));
      return members.filter(x=>!needle||x.label.toLowerCase().startsWith(needle));
    }
    if (target === 'ui') {
      const members = getCoreSpiritMemberContracts('ui').map(contract => ({ label:contract.member, kind:'property' as const, detail:`${contract.callName}(${contract.minArgs}${contract.maxArgs !== undefined && contract.maxArgs !== contract.minArgs ? `-${contract.maxArgs}` : ''} args)` }));
      return members.filter(x=>!needle||x.label.toLowerCase().startsWith(needle));
    }
    if (target === 'visual') {
      const members = getCoreSpiritMemberContracts('visual').map(contract => ({
        label:contract.member,
        kind:'function' as const,
        detail:`${contract.callName}(${contract.minArgs}${contract.maxArgs !== undefined && contract.maxArgs !== contract.minArgs ? `-${contract.maxArgs}` : ''} args)`
      }));
      return members.filter(x=>!needle||x.label.toLowerCase().startsWith(needle));
    }
    if (target === 'app') {
      const members = getCoreSpiritMemberContracts('app').map(contract => ({
        label:contract.member,
        kind:'function' as const,
        detail:`${contract.callName}(${contract.minArgs}${contract.maxArgs !== undefined && contract.maxArgs !== contract.minArgs ? `-${contract.maxArgs}` : ''} args)`
      }));
      return members.filter(x=>!needle||x.label.toLowerCase().startsWith(needle));
    }
    const modelDecl = getCoreSpiritModelSurfaceDeclarations(source).find((item) => item.name === target);
    if (modelDecl) {
      const outputs = [...new Set([...(modelDecl.outputs ?? []), ...(modelDecl.predictions ?? [])])].map((field) => ({
        label: field,
        kind: 'property' as const,
        detail: `${modelDecl.name}.${field} • MODEL output${modelDecl.outputTypes?.[field] && modelDecl.outputTypes[field] !== 'unknown' ? ` • ${modelDecl.outputTypes[field]}` : ''}`,
        insertText: field,
      }));
      const modelFiltered = outputs.filter(x => !needle || x.label.toLowerCase().startsWith(needle));
      if (modelFiltered.length) return modelFiltered;
    }

    const typeInfo=options.resolveSemanticTypes===false?null:(target ? getCoreSpiritTypeInfo(source, Math.max(0,before.lastIndexOf(target)+target.length)) : null);
    if (typeInfo?.type === 'ui:panel') return getCoreSpiritMemberContracts('panel').map(contract => ({label:contract.member,kind:'property' as const,detail:`${contract.callName}(${contract.minArgs}${contract.maxArgs !== undefined && contract.maxArgs !== contract.minArgs ? `-${contract.maxArgs}` : ''} args)`})).filter(x=>!needle||x.label.toLowerCase().startsWith(needle));
    if (typeInfo?.type === 'market:ref' || typeInfo?.type === 'timeframe:ref') {
      const fields: CoreSpiritCompletion[] = ['open','high','low','close','volume','time'].map(label => ({ label, kind:'property' as const, detail:`${target}.${label} • market series field`, insertText:label }));
      return fields.filter(x=>!needle||x.label.toLowerCase().startsWith(needle));
    }
    const directDataRef = /^(?:market\(|timeframe\()/.test(target ?? '');
    if (directDataRef) {
      const fields: CoreSpiritCompletion[] = ['open','high','low','close','volume','time'].map(label => ({ label, kind:'property' as const, detail:`data reference field • ${label}`, insertText:label }));
      return fields.filter(x=>!needle||x.label.toLowerCase().startsWith(needle));
    }
    const udtType=typeInfo?.type?.startsWith('udt:') ? typeInfo.type.slice(4) : target;
    const members=udtType ? getCoreSpiritUdtMembers(source,udtType) : [];
    const memberFiltered=members.filter(x=>!needle||x.label.toLowerCase().startsWith(needle));
    if(memberFiltered.length) return memberFiltered;
  }
  const filtered = all.filter(x => !needle || x.label.toLowerCase().startsWith(needle) || (x.label === '//@version=6' && 'version'.startsWith(needle)));
  return filtered;
}

export function formatCoreSpiritSource(source: string): string {
  const normalized = source.replace(/\r\n?/g, '\n').split('\n').map(line => line.trimEnd());
  let indent = 0;
  return normalized.map(line => {
    const trimmed = line.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('}')) indent = Math.max(0, indent - 1);
    const result = `${'  '.repeat(indent)}${trimmed}`;
    if (trimmed.endsWith('{')) indent += 1;
    return result;
  }).join('\n');
}

/** Feature-contract warnings are emitted without making an experimental/catalog call a compile-time error. */
export function getCoreSpiritAvailabilityDiagnostics(source:string):CoreSpiritEditorDiagnostic[] {
  const masked=source.split('');
  let quote:'"'|"'"|'\x60'|null=null,escaped=false,lineComment=false,blockComment=false;
  for(let index=0;index<source.length;index+=1){
    const ch=source[index]!,next=source[index+1];
    if(lineComment){
      if(ch==='\n'){lineComment=false;continue;}
      masked[index]=' ';continue;
    }
    if(blockComment){
      if(ch==='*'&&next==='/'){masked[index]=' ';masked[index+1]=' ';index+=1;blockComment=false;continue;}
      if(ch!=='\n')masked[index]=' ';
      continue;
    }
    if(quote){
      if(ch==='\n'){continue;}
      masked[index]=' ';
      if(escaped){escaped=false;continue;}
      if(ch==='\\'){escaped=true;continue;}
      if(ch===quote)quote=null;
      continue;
    }
    if(ch==='/'&&next==='/'){masked[index]=' ';if(next)masked[index+1]=' ';index+=1;lineComment=true;continue;}
    if(ch==='/'&&next==='*'){masked[index]=' ';if(next)masked[index+1]=' ';index+=1;blockComment=true;continue;}
    if(ch==='"'||ch==="'"||ch==='\x60'){quote=ch;masked[index]=' ';}
  }
  const executableText=masked.join('');
  const relevant=CORE_SPIRIT_EDITOR_FEATURE_REGISTRY.filter(item=>
    item.kind==='builtin'&&(
      item.availability==='planned'||
      item.availability==='unsupported'||
      item.availability==='experimental'||
      item.availability==='requires_host_capability'
    )
  );
  const diagnostics:CoreSpiritEditorDiagnostic[]=[];
  for(const feature of relevant){
    const escapedName=feature.label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const matcher=new RegExp('(^|[^A-Za-z0-9_.])('+escapedName+')\\s*\\(','g');
    let match:RegExpExecArray|null;
    while((match=matcher.exec(executableText))){
      const index=match.index+match[1]!.length;
      const prefix=source.slice(0,index);
      const line=prefix.split('\n').length;
      const column=index-(prefix.lastIndexOf('\n')+1)+1;
      const availability=feature.availability;
      const message=availability==='requires_host_capability'
        ?feature.label+' requires a configured host capability for this execution target.'
        :availability==='experimental'
          ?feature.label+' is experimental and does not yet have complete conformance evidence.'
          :availability==='unsupported'
            ?feature.label+' is unsupported by the current CoreSpirit source surface.'
            :feature.label+' is catalog-only and is not executable in the native CoreSpirit runtime.';
      diagnostics.push({message,line,column,severity:'warning'});
      matcher.lastIndex=match.index+match[0].length;
    }
  }
  return diagnostics.sort((left,right)=>left.line-right.line||left.column-right.column);
}

export function diagnoseCoreSpiritSource(source: string): CoreSpiritEditorDiagnostic[] {
  const unit=createCoreSpiritCompilationUnit(source);
  return unit.diagnostics.map(d => ({
    message:d.message,
    line:d.line || 1,
    column:d.column || 1,
    severity:d.severity,
  }));
}

export function getCoreSpiritSignature(name:string):string|null {
  const qualified=name.split('.');
  const entry=qualified.length===2?getCoreSpiritLibraryEntry(qualified[0],qualified[1]):undefined;
  if(entry?.status==='catalog')return null;
  const canonicalName=entry?.canonicalBuiltin??name;
  const builtin=CORE_SPIRIT_STDLIB.find(item=>item.name===canonicalName);
  if(!builtin)return null;
  const min=builtin.minArgs,max=builtin.maxArgs??builtin.minArgs;
  const parameters=Array.from({length:max},(_,index)=>'arg'+(index+1)+(index+1>min?'?':''));
  return name+'('+parameters.join(', ')+') → '+builtin.returnType;
}

/** Find the innermost registered function call and the active argument at a cursor. */
export function getCoreSpiritSignatureHelp(source:string,cursor=source.length):Readonly<{label:string;documentation:string;parameters:readonly string[];activeParameter:number}>|null {
  const limit=Math.max(0,Math.min(source.length,cursor));
  const stack:Array<{callee:string;activeParameter:number}>=[];
  let quote:'"'|"'"|null=null,escaped=false,lineComment=false,blockComment=false;
  for(let index=0;index<limit;index+=1){
    const ch=source[index]!,next=source[index+1];
    if(lineComment){if(ch==='\n')lineComment=false;continue;}
    if(blockComment){if(ch==='*'&&next==='/'){blockComment=false;index+=1;}continue;}
    if(quote){if(escaped){escaped=false;continue;}if(ch==='\\'){escaped=true;continue;}if(ch===quote)quote=null;continue;}
    if(ch==='/'&&next==='/'){lineComment=true;index+=1;continue;}
    if(ch==='/'&&next==='*'){blockComment=true;index+=1;continue;}
    if(ch==='"'||ch==="'"){quote=ch;continue;}
    if(ch==='('){
      const prefix=source.slice(0,index);
      const match=prefix.match(/([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)\s*$/);
      stack.push({callee:match?.[1]??'',activeParameter:0});
    }else if(ch===')'){stack.pop();}
    else if(ch===','&&stack.length){stack[stack.length-1]!.activeParameter+=1;}
  }
  const active=stack.at(-1);if(!active?.callee)return null;
  const label=getCoreSpiritSignature(active.callee);if(!label)return null;
  const text=label.slice(label.indexOf('(')+1,label.lastIndexOf(')')).trim();
  const parameters=text?text.split(',').map(item=>item.trim()):[];if(!parameters.length)return null;
  return {label,documentation:'Registered CoreSpirit standard-library signature. Runtime support and host requirements are shown separately in completion and feature maturity.',parameters,activeParameter:Math.min(active.activeParameter,parameters.length-1)};
}
export function getCoreSpiritHover(name: string): CoreSpiritHover | null {
  if (name === 'crossesAbove') return { label:'a crossesAbove b', detail:'readable WHEN operator', documentation:'Lowers to crossover(a, b) through the existing CoreSpirit surface-normalization path.' };
  if (name === 'crossesBelow') return { label:'a crossesBelow b', detail:'readable WHEN operator', documentation:'Lowers to crossunder(a, b) through the existing CoreSpirit surface-normalization path.' };
  const namespace = name.includes('.') ? name.slice(0,name.indexOf('.')) : '';
  const member = namespace ? getCoreSpiritLibraryEntry(namespace,name.slice(namespace.length+1)) : undefined;
  const builtin = CORE_SPIRIT_STDLIB.find(x => x.name === (member?.canonicalBuiltin ?? name));
  if (builtin) {
    const availability=coreSpiritAvailabilityLabel(getCoreSpiritEditorAvailability(name));
    return {label:getCoreSpiritSignature(name)||name,detail:availability+(builtin.capability?' · capability: '+builtin.capability:' · returns '+builtin.returnType),documentation:builtin.pure?'Deterministic within the current bar/context.':'May depend on runtime state or host market data.'};
  }
  if(member){
    return {label:name,detail:coreSpiritAvailabilityLabel(getCoreSpiritEditorAvailability(name)),documentation:member.description};
  }
  if (['open','high','low','close','volume','time'].includes(name)) return { label:name, detail:'built-in market series', documentation:'Current chart bar series value.' };
  const udt=getCoreSpiritUdtInfos('');
  if (udt.length) return { label:name, detail:'CoreSpirit user-defined type' };
  return null;
}

export function getCoreSpiritSemanticTokens(source: string): CoreSpiritSemanticToken[] {
  const out: CoreSpiritSemanticToken[]=[];
  const lines=source.replace(/\r/g,'').split('\n');
  lines.forEach((line,lineIndex)=>{
    const comment=line.indexOf('//'); if(comment>=0) out.push({line:lineIndex,column:comment,length:line.length-comment,token:'comment'});
    const re=/@(?:causal|noncausal|futureDependent|repainting|realtimeSafe|lookahead)|\b(?:let|if|else|true|false|on)\b|\b(?:open|high|low|close|volume|time)\b|\b(?:[A-Za-z_][A-Za-z0-9_]*)\b|\b(?:\d+(?:\.\d+)?)\b|"(?:[^"\\]|\\.)*"/g;
    let m:RegExpExecArray|null; while((m=re.exec(line))){ const text=m[0]; if(comment>=0 && m.index>=comment) break; let token:'keyword'|'function'|'series'|'number'|'string'|'identifier'='identifier'; if(/^@/.test(text) || (CORE_SPIRIT_LANGUAGE_KEYWORDS as readonly string[]).includes(text)) token='keyword'; else if(/^(open|high|low|close|volume|time)$/.test(text)) token='series'; else if(/^\d/.test(text)) token='number'; else if(/^"/.test(text)) token='string'; else if(/\s*\(/.test(line.slice(m.index+text.length))) token='function'; out.push({line:lineIndex,column:m.index,length:text.length,token}); }
  });
  return out;
}

export function getCoreSpiritDefinitions(source: string): CoreSpiritDefinition[] {
  const defs: CoreSpiritDefinition[] = [];
  const lines = source.replace(/\r/g, '').split('\n');
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = line.match(/^\s*(?:let\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (m) {
      const start = offset + line.indexOf(m[1]);
      defs.push({ name:m[1], kind:'variable', line:i+1, column:line.indexOf(m[1])+1, start, end:start+m[1].length });
    }
    offset += line.length + 1;
  }
  for (const x of allCompletions()) {
    const start = source.indexOf(x.label);
    if (start >= 0) defs.push({ name:x.label, kind:'builtin', line:source.slice(0,start).split('\n').length, column:start-(source.lastIndexOf('\n',start-1)+1)+1, start, end:start+x.label.length });
  }
  return defs;
}

export function getCoreSpiritDefinitionAt(source: string, cursor: number): CoreSpiritDefinition | null {
  const start = Math.max(0, cursor);
  const left = source.slice(0, start).match(/[A-Za-z_][A-Za-z0-9_]*$/)?.[0] || '';
  if (!left) return null;
  const defs = getCoreSpiritDefinitions(source);
  const variable = defs.find(d => d.kind === 'variable' && d.name === left);
  if (variable) return variable;
  return defs.find(d => d.kind === 'builtin' && d.name === left) || null;
}

export function getCoreSpiritFoldingRanges(source: string): CoreSpiritFoldingRange[] {
  const ranges: CoreSpiritFoldingRange[] = [];
  const lines = source.replace(/\r/g, '').split('\n');
  const stack: number[] = [];
  lines.forEach((line, i) => {
    const opens = (line.match(/\{/g) || []).length;
    const closes = (line.match(/\}/g) || []).length;
    for (let n=0;n<opens;n++) stack.push(i+1);
    for (let n=0;n<closes;n++) { const start=stack.pop(); if (start && i+1>start) ranges.push({startLine:start,endLine:i+1,kind:'region'}); }
  });
  return ranges;
}

export function getCoreSpiritCodeActions(source: string, diagnostic: CoreSpiritEditorDiagnostic): CoreSpiritCodeAction[] {
  const actions: CoreSpiritCodeAction[] = [];
  const lineIndex = Math.max(0, (diagnostic.line || 1) - 1);
  const lines = source.split(/\r?\n/);
  let offset = lines.slice(0,lineIndex).reduce((n,l)=>n+l.length+1,0);
  const line = lines[lineIndex] || '';
  if (/Expected \}/i.test(diagnostic.message)) actions.push({ title:'Insert closing }', kind:'quickfix', edit:{start:source.length,end:source.length,text:'\n}'}});
  if (/Expected \)/i.test(diagnostic.message)) { const at=Math.min(source.length, offset+line.length); actions.push({title:'Insert closing )',kind:'quickfix',edit:{start:at,end:at,text:')'}}); }
  if (/Unexpected character/.test(diagnostic.message)) {
    const bad = diagnostic.message.match(/'([^']+)'/)?.[1];
    if (bad) { const pos = Math.max(offset, source.indexOf(bad, offset)); actions.push({title:`Remove unexpected '${bad}'`,kind:'quickfix',edit:{start:pos,end:pos+bad.length,text:''}}); }
  }
  if (/Expected variable name/.test(diagnostic.message)) actions.push({title:'Insert variable name',kind:'quickfix',edit:{start:offset+line.indexOf('let')+3,end:offset+line.indexOf('let')+3,text:' value'}});
  return actions;
}

/** Lightweight interactive preview: no parser/semantic diagnostic pass. The compiler worker owns those checks. */
export function getCoreSpiritEditorPreviewSnapshot(source:string,prefix=''):CoreSpiritEditorSnapshot {
  const context=getCoreSpiritCompletionContext(source,source.length);
  const key=`preview:${source}\u0000${prefix}\u0000${context.mode}`;
  const cached=SNAPSHOT_CACHE.get(key);
  if(cached)return cached;
  const snapshot={
    diagnostics:getCoreSpiritAvailabilityDiagnostics(source),
    completions:getCoreSpiritCompletions(prefix||context.prefix,{...context,cursor:source.length},source,{resolveSemanticTypes:false}),
    formatted:formatCoreSpiritSource(source),
    tokens:getCoreSpiritSemanticTokens(source),
    definitions:getCoreSpiritDefinitions(source),
    folds:getCoreSpiritFoldingRanges(source),
  };
  SNAPSHOT_CACHE.set(key,snapshot);
  if(SNAPSHOT_CACHE.size>200)SNAPSHOT_CACHE.delete(SNAPSHOT_CACHE.keys().next().value as string);
  return snapshot;
}

export function getCoreSpiritEditorSnapshot(source: string, prefix=''): CoreSpiritEditorSnapshot {
  const context=getCoreSpiritCompletionContext(source, source.length);
  const key=`${source}\u0000${prefix}\u0000${context.mode}`; const cached=SNAPSHOT_CACHE.get(key); if(cached) return cached;
  const snapshot={diagnostics:[...diagnoseCoreSpiritSource(source),...getCoreSpiritAvailabilityDiagnostics(source)],completions:getCoreSpiritCompletions(prefix || context.prefix, {...context,cursor:source.length}, source),formatted:formatCoreSpiritSource(source),tokens:getCoreSpiritSemanticTokens(source),definitions:getCoreSpiritDefinitions(source),folds:getCoreSpiritFoldingRanges(source)};
  SNAPSHOT_CACHE.set(key,snapshot); if(SNAPSHOT_CACHE.size>200) SNAPSHOT_CACHE.delete(SNAPSHOT_CACHE.keys().next().value as string);
  return snapshot;
}
