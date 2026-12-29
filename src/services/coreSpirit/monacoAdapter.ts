import 'monaco-editor/esm/vs/editor/editor.main.css';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import type { CoreSpiritEditorModel } from './editorModel';
import type { CoreSpiritCompileDiagnostic, CoreSpiritCompileSymbol } from './compiler';
import { formatCoreSpiritSource, getCoreSpiritSignatureHelp } from './languageService';
import { CORE_SPIRIT_LANGUAGE_KEYWORDS } from './coreSpiritLanguageDefinition';

declare global {
  interface Window {
    MonacoEnvironment?: { getWorker?: (moduleId:string,label:string)=>Worker };
  }
}

let monacoModulePromise:Promise<typeof import('monaco-editor/esm/vs/editor/editor.api')>|null=null;
let monacoWorkerConfigured=false;

async function loadLocalMonaco(){
  if(!monacoWorkerConfigured){
    const environment=globalThis as typeof globalThis&{MonacoEnvironment?:{getWorker?:(moduleId:string,label:string)=>Worker}};
    environment.MonacoEnvironment={
      ...environment.MonacoEnvironment,
      getWorker:()=>new EditorWorker(),
    };
    monacoWorkerConfigured=true;
  }
  monacoModulePromise??=import('monaco-editor/esm/vs/editor/editor.api');
  return monacoModulePromise;
}

export type CoreSpiritMonacoAdapter = {
  editor:any;
  setSource(source:string):void;
  revealPosition(line:number, column?:number):void;
  setDiagnostics(diagnostics:readonly CoreSpiritCompileDiagnostic[], source?:string):void;
  setSymbolInfo(symbols:readonly CoreSpiritCompileSymbol[]):void;
  dispose():void;
};

export async function mountCoreSpiritMonaco(container: HTMLElement, model: CoreSpiritEditorModel, onChange:(source:string)=>void): Promise<CoreSpiritMonacoAdapter> {
  if(typeof document==='undefined')throw new Error('Monaco requires a browser document');
  const monaco=await loadLocalMonaco();
  monaco.languages.register({id:'corespirit'});
  const escapeRegExp=(value:string)=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const keywordPattern=new RegExp('\\b(?:'+CORE_SPIRIT_LANGUAGE_KEYWORDS.map(escapeRegExp).join('|')+')\\b');
  monaco.languages.setMonarchTokensProvider('corespirit',{
    tokenizer:{root:[[/\/\/.*$/,'comment'],[keywordPattern,'keyword'],[/\b(open|high|low|close|volume|time)\b/,'variable'],[/\b[A-Za-z_][A-Za-z0-9_]*(?=\s*\()/,'function'],[/\b\d+(?:\.\d+)?\b/,'number'],[/'(?:[^'\\]|\\.)*'/,'string'],[/"(?:[^"\\]|\\.)*"/,'string'],[/[A-Za-z_][A-Za-z0-9_]*/,'identifier']]}
  });

  monaco.editor.defineTheme('corespirit-luxalgo-dark',{
    base:'vs-dark',
    inherit:true,
    rules:[
      {token:'comment',foreground:'7D899B',fontStyle:'italic'},
      {token:'keyword',foreground:'C792EA'},
      {token:'variable',foreground:'82AAFF'},
      {token:'function',foreground:'89B4FA'},
      {token:'number',foreground:'F78C6C'},
      {token:'string',foreground:'C3E88D'},
      {token:'identifier',foreground:'D6DEEB'},
    ],
    colors:{
      'editor.background':'#131722',
      'editor.foreground':'#D6DEEB',
      'editorGutter.background':'#131722',
      'editorLineNumber.foreground':'#647188',
      'editorLineNumber.activeForeground':'#C1CBD9',
      'editorCursor.foreground':'#A9C7FF',
      'editor.lineHighlightBackground':'#1B2232',
      'editor.selectionBackground':'#283D5E',
      'editor.inactiveSelectionBackground':'#212F45',
      'editorWhitespace.foreground':'#344055',
      'editorIndentGuide.background1':'#2B3444',
      'editorIndentGuide.activeBackground1':'#455570',
      'editorBracketMatch.background':'#26354C',
      'editorBracketMatch.border':'#5878A5',
      'editorWidget.background':'#1B2230',
      'editorWidget.border':'#303D52',
      'editorSuggestWidget.background':'#1B2230',
      'editorSuggestWidget.border':'#39475D',
      'editorSuggestWidget.selectedBackground':'#293C57',
      'editorError.foreground':'#F17078',
      'editorWarning.foreground':'#E5B567',
    },
  });
  let symbolInfo:readonly CoreSpiritCompileSymbol[]=[];
  const completionProvider=monaco.languages.registerCompletionItemProvider('corespirit',{triggerCharacters:['.','('],provideCompletionItems:(m:any,p:any)=>{
    const offset=m.getOffsetAt(p); const result=model.completionAt(offset);
    const prefix=String(result.prefix||'');
    const suggestions=result.completions.map((x:any)=>({label:x.label,kind:x.kind==='variable'?monaco.languages.CompletionItemKind.Variable:monaco.languages.CompletionItemKind.Function,detail:x.detail,insertText:x.insertText||x.label,range:undefined}));
    const seen=new Set(suggestions.map((x:any)=>String(x.label)));
    for(const symbol of symbolInfo){
      if(!symbol.name.startsWith(prefix)||seen.has(symbol.name))continue;
      suggestions.push({label:symbol.name,kind:symbol.kind==='type'?monaco.languages.CompletionItemKind.Class:monaco.languages.CompletionItemKind.Variable,detail:symbol.type,insertText:symbol.name,range:undefined});
      seen.add(symbol.name);
    }
    return {suggestions};
  }});
  const hoverProvider=monaco.languages.registerHoverProvider('corespirit',{provideHover:(m:any,p:any)=>{
    const word=m.getWordAtPosition(p); if(!word)return;
    const typed=symbolInfo.find(item=>item.name===word.word);
    const h=model.hover(word.word);
    if(typed)return {range:new monaco.Range(p.lineNumber,word.startColumn,p.lineNumber,word.endColumn),contents:[{value:`**${typed.name}: ${typed.type}**`},{value:typed.kind==='type'?'CoreScript user-defined type.':'Type resolved by the CoreSpirit compiler worker.'}]};
    if(!h)return;
    return {range:new monaco.Range(p.lineNumber,word.startColumn,p.lineNumber,word.endColumn),contents:[{value:`**${h.label}**`},{value:h.detail+(h.documentation?`\n\n${h.documentation}`:'')} ]};
  }});
  const definitionProvider=monaco.languages.registerDefinitionProvider('corespirit',{provideDefinition:(m:any,p:any)=>{
    const definition=model.definitionAt(m.getOffsetAt(p));
    if(!definition)return;
    return {uri:m.uri,range:new monaco.Range(definition.line,definition.column,definition.line,definition.column+definition.name.length)};
  }});
  const formattingProvider=monaco.languages.registerDocumentFormattingEditProvider('corespirit',{provideDocumentFormattingEdits:(m:any)=>[{range:m.getFullModelRange(),text:formatCoreSpiritSource(m.getValue())}]});
  const referenceRanges=(m:any,p:any)=>{
    const word=m.getWordAtPosition(p);
    if(!word)return [];
    const definitions=model.getSnapshot().definitions.filter(item=>item.name===word.word);
    if(definitions.length!==1)return [];
    const source=m.getValue();
    return model.getSnapshot().tokens
      .filter(token=>token.token==='identifier'&&source.split(/\\r?\\n/)[token.line-1]?.slice(token.column-1,token.column-1+token.length)===word.word)
      .map(token=>({uri:m.uri,range:new monaco.Range(token.line,token.column,token.line,token.column+token.length)}));
  };
  const referenceProvider=monaco.languages.registerReferenceProvider('corespirit',{
    provideReferences:(m:any,p:any)=>referenceRanges(m,p),
  });
  const renameProvider=monaco.languages.registerRenameProvider('corespirit',{
    resolveRenameLocation:(m:any,p:any)=>{
      const word=m.getWordAtPosition(p);
      if(!word)return {rejectReason:'Select a CoreSpirit variable to rename.'};
      const definitions=model.getSnapshot().definitions.filter(item=>item.name===word.word);
      if(definitions.length!==1||definitions[0]?.kind!=='variable')return {rejectReason:'Rename is available only for uniquely resolved local variables.'};
      return {range:new monaco.Range(p.lineNumber,word.startColumn,p.lineNumber,word.endColumn),text:word.word};
    },
    provideRenameEdits:(m:any,p:any,newName:string)=>{
      if(!/^[A-Za-z_][A-Za-z0-9_]*$/.test(newName))return {edits:[],rejectReason:'Use a valid CoreSpirit identifier.'};
      const word=m.getWordAtPosition(p);
      if(!word)return {edits:[],rejectReason:'No identifier is selected.'};
      const definitions=model.getSnapshot().definitions.filter(item=>item.name===word.word);
      if(definitions.length!==1||definitions[0]?.kind!=='variable')return {edits:[],rejectReason:'Rename is available only for uniquely resolved local variables.'};
      const references=referenceRanges(m,p);
      if(!references.length)return {edits:[],rejectReason:'No semantic references were resolved for this variable.'};
      return {edits:references.map((reference:any)=>({resource:reference.uri,edit:{range:reference.range,text:newName}}))};
    },
  });
  const codeActionProvider=monaco.languages.registerCodeActionProvider('corespirit',{
    provideCodeActions:(m:any,_range:any,context:any)=>{
      const actions=context.markers.flatMap((marker:any)=>{
        const diagnostic={message:String(marker.message??''),line:Number(marker.startLineNumber)||1,column:Number(marker.startColumn)||1,severity:marker.severity===monaco.MarkerSeverity.Warning?'warning':'error'};
        return model.codeActions(diagnostic).map(action=>{
          const start=positionAt(m.getValue(),action.edit?.start??0);
          const end=positionAt(m.getValue(),action.edit?.end??action.edit?.start??0);
          return {
            title:action.title,
            kind:action.kind==='refactor'?monaco.languages.CodeActionKind.Refactor:monaco.languages.CodeActionKind.QuickFix,
            edit:action.edit?{edits:[{resource:m.uri,edit:{range:new monaco.Range(start.lineNumber,start.column,end.lineNumber,end.column),text:action.edit.text}}]}:undefined,
          };
        });
      });
      return {actions,dispose:()=>{}};
    },
  });
  const foldingProvider=monaco.languages.registerFoldingRangeProvider('corespirit',{
    provideFoldingRanges:()=>model.getSnapshot().folds.map(item=>({
      start:item.startLine,
      end:item.endLine,
      kind:item.kind==='comment'?monaco.languages.FoldingRangeKind.Comment:monaco.languages.FoldingRangeKind.Region,
    })),
  });
  const inlayHintsProvider=monaco.languages.registerInlayHintsProvider('corespirit',{
    provideInlayHints:(m:any,range:any)=>{
      const source=m.getValue();
      const hints=model.getSnapshot().symbols
        .filter(symbol=>symbol.line>=range.startLineNumber&&symbol.line<=range.endLineNumber)
        .flatMap(symbol=>{
          const typed=symbolInfo.find(item=>item.name===symbol.name&&item.kind==='variable');
          if(!typed)return [];
          const position=new monaco.Position(symbol.line,symbol.column+symbol.name.length);
          return [{position,label:': '+typed.type,kind:monaco.languages.InlayHintKind.Type,paddingLeft:true,paddingRight:false}];
        });
      return {hints,dispose:()=>{}};
    },
  });
  const signatureHelpProvider=monaco.languages.registerSignatureHelpProvider('corespirit',{
    signatureHelpTriggerCharacters:['(',','],
    signatureHelpRetriggerCharacters:[','],
    provideSignatureHelp:(m:any,p:any)=>{
      const help=getCoreSpiritSignatureHelp(m.getValue(),m.getOffsetAt(p));
      if(!help)return null;
      const signature={
        label:help.label,
        documentation:help.documentation,
        parameters:help.parameters.map((label,index)=>({label,documentation:'Registered argument '+(index+1)+'. Arity comes from the CoreSpirit builtin contract.'})),
      };
      return {value:{signatures:[signature],activeSignature:0,activeParameter:help.activeParameter},dispose:()=>{}};
    },
  });
  const editor=monaco.editor.create(container,{value:model.getSource(),language:'corespirit',theme:'corespirit-luxalgo-dark',automaticLayout:true,minimap:{enabled:false},fontSize:13,lineHeight:22,fontFamily:"'JetBrains Mono','SFMono-Regular',Consolas,monospace",padding:{top:10,bottom:10},lineNumbers:'on',wordWrap:'on',tabSize:2,quickSuggestions:true,suggestOnTriggerCharacters:true,parameterHints:{enabled:true},scrollBeyondLastLine:false,scrollbar:{verticalScrollbarSize:8,horizontalScrollbarSize:8},cursorBlinking:'smooth',renderLineHighlight:'line',smoothScrolling:true,bracketPairColorization:{enabled:true},guides:{indentation:true,highlightActiveIndentation:true}});
  editor.addAction({id:'corespirit.format-document',label:'Format CoreSpirit document',keybindings:[monaco.KeyMod.Shift | monaco.KeyMod.Alt | monaco.KeyCode.KeyF],run:()=>editor.getAction('editor.action.formatDocument')?.run()});
  let suppressProgrammaticChange=false;
  const disposable=editor.onDidChangeModelContent(()=>{
    if(suppressProgrammaticChange){suppressProgrammaticChange=false;return;}
    onChange(editor.getValue());
  });
  const positionAt=(source:string,offset:number)=>{
    const safe=Math.max(0,Math.min(source.length,offset));
    const before=source.slice(0,safe);
    const line=before.split(/\r?\n/).length;
    return {lineNumber:line,column:safe-(before.lastIndexOf('\n')+1)+1};
  };
  return {
    editor,
    setSource:(source)=>{if(editor.getValue()===source)return;suppressProgrammaticChange=true;editor.setValue(source);},
    revealPosition:(line,column=1)=>{const position={lineNumber:Math.max(1,line),column:Math.max(1,column)};editor.revealPositionInCenter(position);editor.setPosition(position);editor.focus();},
    setSymbolInfo:(symbols)=>{symbolInfo=Object.freeze([...symbols]);},
    setDiagnostics:(diagnostics,source=model.getSource())=>{
      const activeModel=editor.getModel(); if(!activeModel)return;
      const markers=diagnostics.map(d=>{
        const start=typeof d.start==='number'?positionAt(source,d.start):{lineNumber:Math.max(1,d.line||1),column:Math.max(1,d.column||1)};
        const end=typeof d.end==='number'?positionAt(source,Math.max((d.start??0)+1,d.end)):{lineNumber:start.lineNumber,column:start.column+1};
        return {
          severity:d.severity==='error'?monaco.MarkerSeverity.Error:d.severity==='warning'?monaco.MarkerSeverity.Warning:monaco.MarkerSeverity.Info,
          message:d.message,
          startLineNumber:start.lineNumber,startColumn:start.column,
          endLineNumber:end.lineNumber,endColumn:Math.max(start.column+1,end.column),
          source:'CoreSpirit compiler',
          code:d.code,
        };
      });
      monaco.editor.setModelMarkers(activeModel,'corespirit-compiler',markers);
    },
    dispose:()=>{
      disposable.dispose();
      completionProvider.dispose();hoverProvider.dispose();definitionProvider.dispose();formattingProvider.dispose();signatureHelpProvider.dispose();referenceProvider.dispose();renameProvider.dispose();codeActionProvider.dispose();foldingProvider.dispose();inlayHintsProvider.dispose();
      const activeModel=editor.getModel();if(activeModel)monaco.editor.setModelMarkers(activeModel,'corespirit-compiler',[]);
      editor.dispose();
    },
  };
}
