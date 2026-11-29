import { CoreSpiritAst, CoreSpiritAstNode, CoreSpiritSpan } from './ast';
import { CoreSpiritLexer, CoreSpiritSyntaxError, CoreSpiritToken } from './lexer';

export type CoreSpiritProgramDeclaration = Readonly<{
  kind: 'indicator' | 'strategy' | 'automation' | 'prediction';
  title: string;
}>;

/** Read the canonical outer program header without interpreting the body. */
export function readCoreSpiritProgramDeclaration(source: string): CoreSpiritProgramDeclaration | undefined {
  const lines=String(source ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  for (const raw of lines) {
    const line=raw.trim();
    if (!line || line.startsWith('//') || /^edition@/i.test(line) || /^requires\s+/i.test(line)) continue;
    const match=line.match(/^(indicator|strategy|automation|prediction)\s+(?:"((?:\\.|[^"])*)"|'((?:\\.|[^'])*)')\s*\{/i);
    if (!match) return undefined;
    const kind=match[1]!.toLowerCase() as CoreSpiritProgramDeclaration['kind'];
    const encoded=match[2] ?? match[3] ?? '';
    const title=encoded.replace(/\\(["'\\nrt])/g, (_all, token:string) => token === 'n' ? '\n' : token === 'r' ? '\r' : token === 't' ? '\t' : token);
    return Object.freeze({kind,title});
  }
  return undefined;
}


/**
 * Extract the outer program block before the line-oriented sugar normalizer.
 * Braces inside strings and comments do not affect nesting, so compact and
 * multiline spellings produce the same canonical statement stream.
 */
export function unwrapCoreSpiritProgramSource(source: string): { declaration: CoreSpiritProgramDeclaration; source: string } | undefined {
  const text=String(source ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const pattern=/^[ \t]*(indicator|strategy|automation|prediction)\s+(?:"((?:\\.|[^"])*)"|'((?:\\.|[^'])*)')\s*\{/gim;
  const match=pattern.exec(text);
  if(!match) return undefined;
  const kind=match[1]!.toLowerCase() as CoreSpiritProgramDeclaration['kind'];
  const encoded=match[2] ?? match[3] ?? '';
  const title=encoded.replace(/\\(["'\\nrt])/g, (_all, token:string) => token === 'n' ? '\n' : token === 'r' ? '\r' : token === 't' ? '\t' : token);
  const openIndex=match.index + match[0].lastIndexOf('{');
  let depth=1;
  let quote: '"' | "'" | null=null;
  let escaped=false;
  for(let index=openIndex+1;index<text.length;index+=1){
    const character=text[index]!;
    const next=text[index+1] ?? '';
    if(quote){
      if(escaped){escaped=false;continue;}
      if(character==='\\'){escaped=true;continue;}
      if(character===quote)quote=null;
      continue;
    }
    if(character==='"'||character==="'"){quote=character;continue;}
    if(character==='/'&&next==='/'){
      const newline=text.indexOf('\n',index+2);
      index=newline<0?text.length:newline;
      continue;
    }
    if(character==='/'&&next==='*'){
      const close=text.indexOf('*/',index+2);
      if(close<0)return undefined;
      index=close+1;
      continue;
    }
    if(character==='{')depth+=1;
    else if(character==='}'){
      depth-=1;
      if(depth===0){
        if(text.slice(index+1).trim())return undefined;
        const prefix=text.slice(0,match.index);
        const inner=text.slice(openIndex+1,index);
        return {declaration:Object.freeze({kind,title}),source:prefix+inner};
      }
    }
  }
  return undefined;
}

export class CoreSpiritParser {
  private readonly tokens: CoreSpiritToken[];
  private readonly pineFrontend:boolean;
  private readonly languageEdition:'1.0'|'1.2';
  private i=0;
  constructor(source:string, options:{pine?:boolean;edition?:'1.0'|'1.2'}={}) {
    this.tokens=new CoreSpiritLexer(source).tokenize();
    this.pineFrontend=options.pine===true;
    this.languageEdition=options.edition ?? '1.0';
  }

  parse(): CoreSpiritAst {
    const detailed=this.parseDetailed();
    if(detailed.diagnostics.length){
      throw new CoreSpiritSyntaxError(
        detailed.diagnostics[0].message,
        {
          offset:detailed.diagnostics[0].start ?? 0,
          line:detailed.diagnostics[0].line ?? 1,
          column:detailed.diagnostics[0].column ?? 1,
        },
      );
    }
    return detailed.ast;
  }

  parseDetailed(): { ast: CoreSpiritAst; diagnostics: Array<{message:string; line:number; column:number; start:number; end:number}> } {
    const body:CoreSpiritAstNode[]=[];
    const diagnostics:Array<{message:string;line:number;column:number;start:number;end:number}>=[];
    const declaration=this.parseProgramDeclarationHeader();
    while(!this.check('eof') && !(declaration && this.check('rightBrace'))){
      const statementStart = this.i;
      try { body.push(this.statement()); }
      catch(error){
        const e=error instanceof CoreSpiritSyntaxError
          ? error
          : new CoreSpiritSyntaxError(String(error), {offset:this.peek().offset,line:this.peek().line,column:this.peek().column});
        diagnostics.push({
          message:e.message.replace(/ at \d+:\d+$/,''),
          line:e.position.line,
          column:e.position.column,
          start:e.position.offset,
          end:e.position.offset+Math.max(1,this.peek().lexeme.length),
        });
        this.synchronize();
      }
      // Recovery must always advance, except at the outer program delimiter.
      if (this.i === statementStart && !this.check('eof') && !(declaration && this.check('rightBrace'))) this.advance();
    }
    if(declaration){
      if(!this.match('rightBrace')){
        const token=this.peek();
        diagnostics.push({message:'Expected } to close the program declaration',line:token.line,column:token.column,start:token.offset,end:token.offset+1});
      }
      if(!this.check('eof')){
        const token=this.peek();
        diagnostics.push({message:'Unexpected tokens after the program declaration',line:token.line,column:token.column,start:token.offset,end:token.offset+Math.max(1,token.lexeme.length)});
      }
    }
    return {ast:{type:'program',body,...(declaration?{programKind:declaration.kind,programTitle:declaration.title}:{})},diagnostics};
  }

  private parseProgramDeclarationHeader(): CoreSpiritProgramDeclaration | undefined {
    const token=this.peek();
    if(token.type!=='identifier' || !['indicator','strategy','automation','prediction'].includes(token.lexeme.toLowerCase())) return undefined;
    if(this.peek(1).type!=='string' || this.peek(2).type!=='leftBrace') return undefined;
    this.advance();
    const titleToken=this.advance();
    this.advance();
    return Object.freeze({kind:token.lexeme.toLowerCase() as CoreSpiritProgramDeclaration['kind'],title:String(titleToken.value ?? '')});
  }

  private statement():CoreSpiritAstNode {
    const annotations=this.parseAnnotations();
    let node:CoreSpiritAstNode;
    if(this.check('identifier') && this.peek().lexeme==='fn') node=this.functionDeclaration();
    else if(this.check('identifier') && this.peek().lexeme==='return') node=this.returnStatement();
    else if(this.check('identifier') && this.peek().lexeme==='const') node=this.constStatement();
    else if(this.match('type')) node=this.typeDeclaration();
    else if(this.match('let')) node=this.letStatement();
    else if(this.match('var','varip')) node=this.pineVariableDeclaration(this.previous().type as 'var'|'varip');
    else if(this.pineFrontend && this.check('identifier') && this.pineVariableDeclarationAhead()) node=this.pineVariableDeclaration();
    else if(this.match('on')) node=this.onEventStatement();
    else if(this.match('if')) node=this.ifStatement();
    else if(this.match('coreWhile')) node=this.whileStatement();
    else if(this.match('coreFor')) node=this.forEachStatement();
    else if(this.match('coreBreak')) { const token=this.previous(); this.match('semicolon'); node={type:'break',span:this.tokenSpan(token)}; }
    else if(this.match('coreContinue')) { const token=this.previous(); this.match('semicolon'); node={type:'continue',span:this.tokenSpan(token)}; }
    else if(this.check('identifier') && this.peek(1).type === 'colonEqual') node=this.assignmentStatement();
    else {
      const expression=this.expression();
      this.match('semicolon');
      node={type:'expressionStatement',expression,span:this.span(expression)};
    }
    if(annotations.length) (node as any).annotations=annotations;
    return node;
  }

  private parseAnnotations():Array<{name:string;args:string[];span?:CoreSpiritSpan}> {
    const annotations:Array<{name:string;args:string[];span?:CoreSpiritSpan}>=[];
    while(this.match('at')){
      const at=this.previous();
      const nameToken=this.consume('identifier','Expected annotation name after @');
      const args:string[]=[];
      let end=nameToken;
      if(this.match('leftParen')){
        if(!this.check('rightParen')){
          do {
            const token=this.peek();
            if(this.match('identifier','string','number','true','false','null')) {
              args.push(String(this.previous().value ?? this.previous().lexeme));
              end=this.previous();
            } else {
              throw this.error('Expected annotation argument');
            }
          } while(this.match('comma'));
        }
        end=this.consume('rightParen','Expected ) after annotation arguments');
      }
      annotations.push({name:nameToken.lexeme,args,span:this.makeSpan(at,end)});
    }
    return annotations;
  }

  private functionDeclaration():CoreSpiritAstNode {
    const start=this.consume('identifier','Expected fn keyword');
    const name=this.consume('identifier','Expected function name after fn');
    this.consume('leftParen','Expected ( after function name');
    const parameters:Array<{name:string;declaredType:string;span?:CoreSpiritSpan}>=[];
    if(!this.check('rightParen')) {
      do {
        const parameter=this.consume('identifier','Expected function parameter name');
        this.consume('colon','Expected : after function parameter');
        const declaredType=this.typeName();
        parameters.push({name:parameter.lexeme,declaredType,span:this.makeSpan(parameter,this.previous())});
      } while(this.match('comma'));
    }
    this.consume('rightParen','Expected ) after function parameters');
    this.consume('minus','Expected -> before function return type');
    this.consume('greater','Expected -> before function return type');
    const returnType=this.typeName();
    const body=this.block();
    return {type:'functionDeclaration',name:name.lexeme,parameters,returnType,body,span:this.makeSpan(start,this.previous())};
  }

  private returnStatement():CoreSpiritAstNode {
    const start=this.consume('identifier','Expected return keyword');
    const expression=this.expression();
    this.match('semicolon');
    return {type:'return',expression,span:this.makeSpan(start,this.previous())};
  }

  private constStatement():CoreSpiritAstNode {
    const start=this.consume('identifier','Expected const keyword');
    const declaration=this.letStatement();
    if(declaration.type!=='let') throw this.error('Expected constant declaration');
    return {...declaration,constant:true,span:this.makeSpan(start,this.previous())};
  }

  private assignmentStatement():CoreSpiritAstNode {
    const name=this.consume('identifier','Expected state variable name before :=');
    this.consume('colonEqual','Expected := after state variable name');
    const expression=this.expression();
    this.match('semicolon');
    return {
      type:'assignment',
      name:name.lexeme,
      expression,
      span:this.makeSpan(name,this.previous()),
    };
  }

  private onEventStatement():CoreSpiritAstNode {
    const start=this.previous();
    const nameToken=this.consume('identifier','Expected event name after on');
    const parts=[nameToken.lexeme];
    while(this.match('dot')) parts.push(this.consume('identifier','Expected event segment after .').lexeme);
    let eventName=parts.join('.');
    if(this.match('leftParen')){
      const args:CoreSpiritAstNode[]=[];
      if(!this.check('rightParen')) { do { args.push(this.expression()); } while(this.match('comma')); }
      const endToken=this.consume('rightParen','Expected ) after event filter');
      const rendered=args.map(arg=>this.eventExpressionText(arg)).join(', ');
      eventName = `${eventName}(${rendered})`;
      void endToken;
    }
    const body=this.block();
    return { type:'onEvent', eventName, body, span:this.makeSpan(start,this.previous()) };
  }

  private eventExpressionText(node:CoreSpiritAstNode):string {
    switch(node.type){
      case 'string': return JSON.stringify(node.value);
      case 'number': return String(node.value);
      case 'boolean': return node.value ? 'true' : 'false';
      case 'null': return 'null';
      case 'identifier': return node.name;
      case 'member': return `${this.eventExpressionText(node.target)}.${node.member}`;
      case 'call': return `${node.name}(${node.args.map(arg=>this.eventExpressionText(arg)).join(', ')})`;
      default: return node.type;
    }
  }
  private typeDeclaration():CoreSpiritAstNode {
    const start=this.previous();
    const name=this.consume('identifier','Expected type name');
    this.consume('leftBrace','Expected { after type name');
    const fields:any[]=[];
    while(!this.check('rightBrace')&&!this.check('eof')){
      const field=this.consume('identifier','Expected field name');
      this.consume('colon','Expected : after field name');
      const typeStart=this.peek();
      const typeName=this.typeName();
      fields.push({
        name:field.lexeme,
        typeName,
        span:this.makeSpan(field,typeStart),
      });
      this.match('semicolon');
    }
    const end=this.consume('rightBrace','Expected } after type declaration');
    return {type:'typeDeclaration',name:name.lexeme,fields,span:this.makeSpan(start,end)} as any;
  }

  private pineVariableDeclarationAhead():boolean {
    if(!this.check('identifier')) return false;
    if(this.peek(1).type==='equal') return true;
    const start=this.i;
    try {
      this.typeName();
      const matches=this.check('identifier') && this.peek(1).type==='equal';
      this.i=start;
      return matches;
    } catch {
      this.i=start;
      return false;
    }
  }

  /** Parse Pine declarations without rewriting source text or invalidating source spans. */
  private pineVariableDeclaration(mode?:'var'|'varip'):CoreSpiritAstNode {
    const start=mode ? this.previous() : this.peek();
    const typeStart=this.i;
    let valueType:string|undefined;
    if(this.check('identifier')){
      const candidate=this.typeName();
      if(this.check('identifier')) valueType=candidate;
      else this.i=typeStart;
    }
    const name=this.consume('identifier',`Expected variable name after ${mode ?? 'typed'} declaration`);
    this.consume('equal',`Expected = after ${mode ?? 'typed'} variable name`);
    const expression=this.expression();
    this.match('semicolon');
    const container=mode==='varip'?'intrabar':'state';
    return {
      type:'let',
      name:name.lexeme,
      declaredType:valueType ? (mode ? `${container}<${valueType}>` : valueType) : undefined,
      expression,
      ...(mode ? {pineMode:mode} : {}),
      span:this.makeSpan(start,this.previous()),
    };
  }

  private letStatement():CoreSpiritAstNode {
    const name=this.consume('identifier','Expected variable name');
    let declaredType:string|undefined;
    if(this.match('colon')) declaredType=this.typeName();
    this.consume('equal','Expected = after variable name');
    const expression=this.expression();
    this.match('semicolon');
    return {
      type:'let',
      name:name.lexeme,
      declaredType,
      expression,
      span:this.makeSpan(name,this.previous()),
    };
  }

  private typeName():string {
    const base=this.consume('identifier','Expected type name').lexeme;
    if(!this.match('less')) return base;

    const args:string[]=[];
    do { args.push(this.typeName()); } while(this.match('comma'));
    this.consume('greater','Expected > after generic type');
    return `${base}<${args.join(',')}>`;
  }

  private whileStatement():CoreSpiritAstNode {
    const start=this.previous();
    this.consume('leftParen','Expected ( after while');
    const condition=this.expression();
    this.consume('rightParen','Expected ) after while condition');
    const body=this.block();
    return {type:'while',condition,body,span:this.makeSpan(start,this.previous())};
  }

  private forEachStatement():CoreSpiritAstNode {
    const start=this.previous();
    this.consume('leftParen','Expected ( after for');
    this.match('let');
    const name=this.consume('identifier','Expected loop variable after for');
    this.consume('coreIn','Expected in after loop variable');
    const iterable=this.expression();
    this.consume('rightParen','Expected ) after for iterable');
    const body=this.block();
    return {type:'forEach',name:name.lexeme,iterable,body,span:this.makeSpan(start,this.previous())};
  }

  private ifStatement():CoreSpiritAstNode {
    const start=this.previous();
    this.consume('leftParen','Expected ( after if');
    const condition=this.expression();
    this.consume('rightParen','Expected ) after condition');
    const thenBranch=this.block();
    let elseBranch:CoreSpiritAstNode[]|undefined;
    if(this.match('else')) elseBranch=this.block();
    return {type:'if',condition,thenBranch,elseBranch,span:this.makeSpan(start,this.previous())};
  }

  private block():CoreSpiritAstNode[]{
    this.consume('leftBrace','Expected {');
    const body:CoreSpiritAstNode[]=[];
    while(!this.check('rightBrace')&&!this.check('eof')) body.push(this.statement());
    this.consume('rightBrace','Expected }');
    return body;
  }

  private expression(){return this.conditional();}
  /** Pine ternary is right-associative and lower precedence than boolean operators. */
  private conditional():CoreSpiritAstNode {
    const condition=this.or();
    if(!this.match('question')) return condition;
    const whenTrue=this.conditional();
    this.consume('colon',"Expected : between ternary branches");
    const whenFalse=this.conditional();
    return {type:'conditional',condition,whenTrue,whenFalse,span:this.makeSpanFrom(condition,whenFalse)};
  }
  private or(){let e=this.and();while(this.match('or'))e=this.binary(e,this.previous().lexeme,this.and());return e;}
  private and(){let e=this.equality();while(this.match('and'))e=this.binary(e,this.previous().lexeme,this.equality());return e;}
  private equality(){let e=this.comparison();while(this.match('equalEqual','bangEqual'))e=this.binary(e,this.previous().lexeme,this.comparison());return e;}
  private comparison(){let e=this.term();while(this.match('less','lessEqual','greater','greaterEqual'))e=this.binary(e,this.previous().lexeme,this.term());return e;}
  private term(){let e=this.factor();while(this.match('plus','minus'))e=this.binary(e,this.previous().lexeme,this.factor());return e;}
  private factor(){let e=this.unary();while(this.match('star','slash','percent'))e=this.binary(e,this.previous().lexeme,this.unary());return e;}

  private unary():CoreSpiritAstNode {
    if(this.match('bang','minus','plus')){
      const op=this.previous();
      return {type:'unary',operator:op.lexeme as '!'|'+'|'-',operand:this.unary(),span:this.makeSpan(op,this.previous())};
    }
    return this.postfix();
  }

  private postfix():CoreSpiritAstNode {
    let e=this.primary();
    while(true){
      if(this.match('leftBracket')){
        const idx=this.expression();
        const end=this.consume('rightBracket','Expected ]');
        e={type:'index',target:e,index:idx,span:this.makeSpanFrom(e,end)};
      } else if(this.match('dot')){
        const member=this.consume('identifier','Expected member name after .');
        e={type:'member',target:e,member:member.lexeme,span:this.makeSpanFrom(e,member)};
      } else if(this.match('leftParen')){
        const args:CoreSpiritAstNode[]=[];
        if(!this.check('rightParen')){
          do { args.push(this.expression()); } while(this.match('comma'));
        }
        const end=this.consume('rightParen','Expected )');
        if(e.type==='identifier'){
          e={type:'call',name:e.name,args,span:this.makeSpanFrom(e,end)};
        } else if(e.type==='member'){
          e={type:'memberCall',target:e.target,member:e.member,args,span:this.makeSpanFrom(e,end)};
        } else {
          throw this.error('Only named functions or namespace members can be called');
        }
      } else break;
    }
    return e;
  }

  private primary():CoreSpiritAstNode {
    if(this.check('identifier') && this.peek().lexeme==='switch' && this.peek(1).type==='leftParen') {
      if(this.languageEdition!=='1.2') throw this.error('Native switch expressions require edition@1.2');
      return this.coreSwitchExpression();
    }
    if(this.pineFrontend && this.check('identifier') && this.peek().lexeme==='switch') return this.pineSwitchExpression();
    if(this.match('leftBracket')) {
      const start=this.previous();
      const elements:CoreSpiritAstNode[]=[];
      if(!this.check('rightBracket')) { do { elements.push(this.expression()); } while(this.match('comma')); }
      const end=this.consume('rightBracket','Expected ] after array literal');
      return {type:'arrayLiteral',elements,span:this.makeSpan(start,end)};
    }
    if(this.match('leftBrace')) {
      const start=this.previous();
      const entries:Array<{key:string;value:CoreSpiritAstNode}> = [];
      const keys=new Set<string>();
      if(!this.check('rightBrace')) {
        do {
          if(!this.match('identifier','string')) throw this.error('Map literal keys must be identifiers or strings');
          const key=String(this.previous().value ?? this.previous().lexeme);
          if(keys.has(key)) throw this.error(`Duplicate map key '${key}'`);
          keys.add(key);
          this.consume('colon','Expected : after map key');
          entries.push({key,value:this.expression()});
        } while(this.match('comma'));
      }
      const end=this.consume('rightBrace','Expected } after map literal');
      return {type:'mapLiteral',entries,span:this.makeSpan(start,end)};
    }
    if(this.match('number')) return {type:'number',value:this.previous().value as number,span:this.tokenSpan(this.previous())};
    if(this.match('string')) return {type:'string',value:this.previous().value as string,span:this.tokenSpan(this.previous())};
    if(this.match('true','false')) return {type:'boolean',value:this.previous().value as boolean,span:this.tokenSpan(this.previous())};
    if(this.match('null')) return {type:'null',value:null,span:this.tokenSpan(this.previous())};
    if(this.match('identifier')) return {type:'identifier',name:this.previous().lexeme,span:this.tokenSpan(this.previous())};
    if(this.match('leftParen')) { const e=this.expression(); this.consume('rightParen','Expected )'); return e; }
    throw this.error('Expected expression');
  }

  /**
   * Native CoreSpirit switch expressions use an explicit subject and named arms.
   * A default is mandatory until nominal enum identity and exhaustive matching
   * are implemented; this prevents an implicit null branch from entering typed IR.
   */
  private coreSwitchExpression():CoreSpiritAstNode {
    const start=this.consume('identifier','Expected switch');
    this.consume('leftParen','Expected ( after switch');
    const subject=this.expression();
    this.consume('rightParen','Expected ) after switch subject');
    this.consume('leftBrace','Expected { after switch subject');

    const arms:Array<{matches:CoreSpiritAstNode[];value:CoreSpiritAstNode;span?:CoreSpiritSpan}>=[];
    let defaultValue:CoreSpiritAstNode|undefined;
    while(!this.check('rightBrace')&&!this.check('eof')){
      const label=this.peek();
      if(label.type!=='identifier'||(label.lexeme!=='case'&&label.lexeme!=='default'))
        throw this.error("Expected 'case' or 'default' in switch expression");
      this.advance();

      if(label.lexeme==='case'){
        if(defaultValue) throw this.error('The default switch arm must be last');
        const matches=[this.switchPattern()];
        while(this.match('comma')) matches.push(this.switchPattern());
        this.consume('fatArrow','Expected => after switch case patterns');
        const value=this.expression();
        arms.push({matches,value,span:this.makeSpan(label,this.previous())});
        this.match('semicolon');
        continue;
      }

      if(defaultValue) throw this.error('A switch expression can contain only one default arm');
      this.consume('fatArrow','Expected => after default');
      defaultValue=this.expression();
      this.match('semicolon');
      if(!this.check('rightBrace')) throw this.error('The default switch arm must be last');
      break;
    }

    const end=this.consume('rightBrace','Expected } after switch expression');
    if(!arms.length) throw new CoreSpiritSyntaxError('A switch expression requires at least one case arm',{
      offset:end.offset,line:end.line,column:end.column,
    });
    if(!defaultValue) throw new CoreSpiritSyntaxError(
      'A native switch expression requires a default arm until nominal enum exhaustiveness is available',
      {offset:end.offset,line:end.line,column:end.column},
    );
    return {type:'switch',subject,arms,defaultValue,span:this.makeSpan(start,end)};
  }

  /** Switch patterns are literals or statically named values; calls/effects are not patterns. */
  private switchPattern():CoreSpiritAstNode {
    const pattern=this.expression();
    const isLiteral=pattern.type==='number'||pattern.type==='string'||pattern.type==='boolean';
    const isNamed=pattern.type==='identifier'||pattern.type==='member';
    const isSignedNumber=pattern.type==='unary'&&
      (pattern.operator==='-'||pattern.operator==='+')&&pattern.operand.type==='number';
    if(!isLiteral&&!isNamed&&!isSignedNumber)
      throw this.error('Switch patterns must be literals, identifiers, or qualified enum members');
    return pattern;
  }

  /** Pine switch expressions with scalar expression-valued arms. */
  private pineSwitchExpression():CoreSpiritAstNode {
    const start=this.consume('identifier','Expected switch');
    let first=start;
    let cursor=this.i-1;
    while(cursor>0 && this.tokens[cursor-1]!.line===start.line) cursor--;
    first=this.tokens[cursor] ?? start;
    const baseColumn=first.column;
    const subject=this.peek().line===start.line ? this.expression() : undefined;
    const arms:Array<{matches:CoreSpiritAstNode[];value:CoreSpiritAstNode;span?:CoreSpiritSpan}>=[];
    let defaultValue:CoreSpiritAstNode|undefined;
    while(!this.check('eof') && this.peek().line>this.previous().line && this.peek().column>baseColumn) {
      const armStart=this.peek();
      if(this.match('fatArrow')) {
        if(defaultValue) throw this.error('A switch expression can contain only one default arm');
        defaultValue=this.expression();
        if(!this.check('eof') && this.peek().line>this.previous().line && this.peek().column>baseColumn)
          throw this.error('The default switch arm must be last');
        break;
      }
      const matches=[this.expression()];
      while(this.match('comma')) matches.push(this.expression());
      this.consume('fatArrow','Expected => after switch match expression');
      const value=this.expression();
      arms.push({matches,value,span:this.makeSpan(armStart,this.previous())});
    }
    if(!arms.length && !defaultValue) throw this.error('Switch expression requires at least one match or a default arm');
    return {type:'switch',subject,arms,defaultValue,span:this.makeSpan(start,this.previous())};
  }

  private binary(left:CoreSpiritAstNode,operator:string,right:CoreSpiritAstNode):CoreSpiritAstNode {
    return {type:'binary',operator:operator as any,left,right,span:this.makeSpanFrom(left,right)};
  }

  private synchronize(){
    while(!this.check('eof')){
      if(this.match('semicolon')) return;
      if(this.check('rightBrace')) return;
      this.advance();
    }
  }

  private match(...types:any[]){
    if(types.some(t=>this.check(t))){this.advance();return true;}
    return false;
  }

  private check(type:any){return this.peek().type===type;}
  private advance(){if(!this.check('eof'))this.i++;return this.previous();}
  private consume(type:any,message:string){if(this.check(type))return this.advance();throw this.error(message);}
  private peek(offset=0){return this.tokens[this.i+offset] ?? this.tokens[this.tokens.length-1]!;}
  private previous(){return this.tokens[Math.max(0,this.i-1)]!;}
  private error(message:string){const t=this.peek();return new CoreSpiritSyntaxError(message,{offset:t.offset,line:t.line,column:t.column});}
  private tokenSpan(t:CoreSpiritToken):CoreSpiritSpan{return {start:t.offset,end:t.offset+t.lexeme.length,line:t.line,column:t.column};}
  private makeSpan(a:CoreSpiritToken,b:CoreSpiritToken):CoreSpiritSpan{return {start:a.offset,end:b.offset+b.lexeme.length,line:a.line,column:a.column};}
  private makeSpanFrom(a:CoreSpiritAstNode,b:CoreSpiritToken|CoreSpiritAstNode):CoreSpiritSpan{const as=(a as any).span;const bs=(b as any).span??this.tokenSpan(b as CoreSpiritToken);return {start:as?.start??0,end:bs?.end??as?.end??0,line:as?.line??1,column:as?.column??1};}
  private span(n:CoreSpiritAstNode){return (n as any).span;}
}
