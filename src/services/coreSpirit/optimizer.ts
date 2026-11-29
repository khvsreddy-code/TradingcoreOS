import type { CoreSpiritIrInstruction, CoreSpiritIrProgram } from './ir';
import { coreSpiritSourceMapFromInstructions } from './ir';
import { getCoreSpiritBuiltin } from './standardLibrary';

export type CoreSpiritOptimizationNode = Readonly<{
  instruction: number;
  op: CoreSpiritIrInstruction['op'];
  name?: string;
  dest?: string;
  dependencies: readonly number[];
  users: readonly number[];
  pure: boolean;
  deterministic: boolean;
  stateful: boolean;
  effectful: boolean;
  cacheable: boolean;
  estimatedBarWork: number;
  /** Longest data-dependency path ending at this instruction; not an execution schedule. */
  dependencyDepth: number;
  dependencyCriticalPathBarWork: number;
  fanOut: number;
}>;

export type CoreSpiritOptimizationPass = Readonly<{
  name: string;
  changed: boolean;
  instructionsBefore: number;
  instructionsAfter: number;
}>;

export type CoreSpiritOptimizationCost = Readonly<{
  estimatedBarWork: number;
  pureBarWork: number;
  effectBarWork: number;
  statefulBarWork: number;
  historyReadOps: number;
  sourceReadReuse: number;
  cseEliminated: number;
  deadPureInstructionsRemoved: number;
  peakLiveRegisters: number;
  chronologicalPasses: 1;
  estimatedSavedBarWork: number;
  /** Data-dependency DAG lower bound; branch/effect ordering is not reordered. */
  dependencyCriticalPathBarWork: number;
  maxDependencyDepth: number;
  maxFanOut: number;
}>;

export type CoreSpiritOptimizationPlan = Readonly<{
  version: 1;
  strategy: 'chronological-query-optimization';
  passes: readonly CoreSpiritOptimizationPass[];
  nodes: readonly CoreSpiritOptimizationNode[];
  roots: readonly number[];
  outputs: readonly number[];
  barriers: readonly number[];
  cost: CoreSpiritOptimizationCost;
  explanation: readonly string[];
}>;

const STATEFUL_CALLS = new Set([
  'ema','rma','wilder','rsi','atr','tr','trueRange','vwap','highest','lowest',
  'sma','wma','hma','cci','wpr','roc','vwma','valuewhen','stdev','variance','median','percentile','mad','beta','trendStrength',
]);

function pureDeterministicCall(ins: Extract<CoreSpiritIrInstruction, { op:'call' }>): boolean {
  if (ins.componentPure === true && ins.componentStateful !== true && ins.componentDeterministic !== false) return true;
  const builtin = getCoreSpiritBuiltin(ins.name);
  return Boolean(builtin?.pure) && !STATEFUL_CALLS.has(ins.name) && ins.componentStateful !== true && ins.componentDeterministic !== false;
}

/** Fold constants, safely reuse pure expression/input work, then emit a cost model. */
export function optimizeCoreSpiritIr(program: CoreSpiritIrProgram): CoreSpiritIrProgram {
  const before = program.entry.instructions;
  const folded = constantFold(before);
  const constantPassChanged = folded.some((instruction, index) => instruction !== before[index]);
  const cse = commonSubexpressionEliminate(folded);
  const dead = eliminateDeadPureValues(cse.instructions);
  const instructions = dead.instructions;
  const plan = buildOptimizationPlan(before, folded, cse.instructions, instructions, constantPassChanged, cse.eliminated, dead.removed, dead.skippedReason);
  return {
    ...program,
    entry: { ...program.entry, instructions },
    sourceMap: coreSpiritSourceMapFromInstructions(program.sourceId, instructions),
    diagnostics: [...program.diagnostics],
    optimizationPlan: plan,
  };
}

function constantFold(instructions: readonly CoreSpiritIrInstruction[]): CoreSpiritIrInstruction[] {
  const constants = new Map<string, number|string|boolean|null>();
  const blockStarts = new Set<number>([0]);
  for (let index = 0; index < instructions.length; index += 1) {
    const instruction = instructions[index]!;
    if (instruction.op !== 'jump' && instruction.op !== 'jumpIfFalse' && instruction.op !== 'eventGate') continue;
    if (Number.isInteger(instruction.target) && instruction.target >= 0 && instruction.target < instructions.length) blockStarts.add(instruction.target);
    if (index + 1 < instructions.length) blockStarts.add(index + 1);
  }
  return instructions.map((instruction, index): CoreSpiritIrInstruction => {
    // Constants are only propagated within a basic block. Cross-branch constant
    // propagation needs a dominance/data-flow analysis, not lexical instruction order.
    if (blockStarts.has(index)) constants.clear();
    const dest = 'dest' in instruction ? instruction.dest : undefined;
    // Capture operands before invalidating the destination: IR permits an assignment
    // to reuse its input register, so x = -x must still fold when the old x is constant.
    const unaryKnown = instruction.op === 'unary' && constants.has(instruction.operand);
    const unaryValue = instruction.op === 'unary' ? constants.get(instruction.operand) : undefined;
    const binaryKnown = instruction.op === 'binary' && constants.has(instruction.left) && constants.has(instruction.right);
    const binaryLeft = instruction.op === 'binary' ? constants.get(instruction.left) : undefined;
    const binaryRight = instruction.op === 'binary' ? constants.get(instruction.right) : undefined;
    const moveKnown = instruction.op === 'move' && constants.has(instruction.source);
    const moveValue = instruction.op === 'move' ? constants.get(instruction.source) : undefined;
    // Register names can be reused by non-constant definitions. Drop any previous
    // constant before considering the new destination value.
    if (dest) constants.delete(dest);
    if (instruction.op === 'const') {
      constants.set(instruction.dest, instruction.value);
      return instruction;
    }
    if (instruction.op === 'unary' && unaryKnown) {
      const folded = foldUnary(instruction.operator, unaryValue);
      constants.set(instruction.dest, folded);
      return { op:'const', dest:instruction.dest, value:folded, origin:instruction.origin };
    }
    if (instruction.op === 'binary' && binaryKnown) {
      const folded = foldBinary(instruction.operator, binaryLeft, binaryRight);
      constants.set(instruction.dest, folded);
      return { op:'const', dest:instruction.dest, value:folded, origin:instruction.origin };
    }
    if (instruction.op === 'move' && moveKnown) {
      constants.set(instruction.dest, moveValue!);
      return { op:'const', dest:instruction.dest, value:moveValue!, origin:instruction.origin };
    }
    return instruction;
  });
}

function cseKey(instruction: CoreSpiritIrInstruction): string | undefined {
  switch (instruction.op) {
    case 'loadSeries':
      return ['loadSeries',instruction.name,String(instruction.offset)].join('|');
    case 'unary':
      return ['unary',instruction.operator,instruction.operand].join('|');
    case 'binary': {
      const args = ['+','*','==','!=','and','or'].includes(instruction.operator)
        ? [instruction.left,instruction.right].sort()
        : [instruction.left,instruction.right];
      return ['binary',instruction.operator,...args].join('|');
    }
    case 'index':
      return ['index',instruction.seriesName ?? '',instruction.target,instruction.index].join('|');
    case 'call':
      if (!pureDeterministicCall(instruction)) return undefined;
      return ['call',instruction.name,instruction.componentId ?? '',instruction.args.join(','),JSON.stringify(instruction.seriesArgs ?? []),JSON.stringify(instruction.seriesSources ?? []),String(instruction.componentPure ?? ''),String(instruction.componentStateful ?? ''),String(instruction.componentDeterministic ?? '')].join('|');
    default:
      return undefined;
  }
}

function commonSubexpressionEliminate(instructions: readonly CoreSpiritIrInstruction[]): { instructions: CoreSpiritIrInstruction[]; eliminated: number } {
  // Do not reuse expressions across control-flow blocks: a value from one branch may
  // not dominate a later branch target, even when the expression text is identical.
  const blockStarts = new Set<number>([0]);
  for (let index = 0; index < instructions.length; index += 1) {
    const instruction = instructions[index]!;
    if (instruction.op !== 'jump' && instruction.op !== 'jumpIfFalse' && instruction.op !== 'eventGate') continue;
    if (Number.isInteger(instruction.target) && instruction.target >= 0 && instruction.target < instructions.length) {
      blockStarts.add(instruction.target);
    }
    if (index + 1 < instructions.length) blockStarts.add(index + 1);
  }

  let canonical = new Map<string, { dest: string; inputs: readonly string[] }>();
  const out: CoreSpiritIrInstruction[] = [];
  let eliminated = 0;
  for (let index = 0; index < instructions.length; index += 1) {
    if (blockStarts.has(index)) canonical = new Map<string, { dest: string; inputs: readonly string[] }>();
    const instruction = instructions[index]!;
    const dest = 'dest' in instruction ? instruction.dest : undefined;
    if (dest) {
      // Register names may be reused by assignments. Invalidate expressions that
      // depended on the old value before considering the new instruction.
      for (const [cachedKey, cached] of canonical) {
        if (cached.dest === dest || cached.inputs.includes(dest)) canonical.delete(cachedKey);
      }
    }
    const key = dest ? cseKey(instruction) : undefined;
    const cached = key ? canonical.get(key) : undefined;
    if (key && dest && cached && cached.dest !== dest) {
      out.push({ op:'move', dest, source:cached.dest, sourceKind:'register', origin:instruction.origin });
      eliminated += 1;
      continue;
    }
    out.push(instruction);
    if (key && dest) canonical.set(key, { dest, inputs: deps(instruction) });
  }
  return { instructions:out, eliminated };
}

function info(instruction: CoreSpiritIrInstruction) {
  if (instruction.op === 'const') return { pure:true,deterministic:true,stateful:false,effectful:false,cacheable:true,work:0.05 };
  if (instruction.op === 'move') return { pure:true,deterministic:true,stateful:false,effectful:false,cacheable:true,work:0.05 };
  if (instruction.op === 'loadSeries') return { pure:true,deterministic:true,stateful:false,effectful:false,cacheable:true,work:1 };
  if (instruction.op === 'unary') return { pure:true,deterministic:true,stateful:false,effectful:false,cacheable:true,work:0.75 };
  if (instruction.op === 'binary') return { pure:true,deterministic:true,stateful:false,effectful:false,cacheable:true,work:1 };
  if (instruction.op === 'index') return { pure:true,deterministic:true,stateful:false,effectful:false,cacheable:true,work:1.25 };
  if (instruction.op === 'loadState') return { pure:false,deterministic:true,stateful:true,effectful:false,cacheable:false,work:0.5 };
  if (instruction.op === 'setState') return { pure:false,deterministic:true,stateful:true,effectful:true,cacheable:false,work:0.25 };
  if (instruction.op === 'eventGate') return { pure:false,deterministic:true,stateful:false,effectful:true,cacheable:false,work:0.1 };
  if (instruction.op === 'setLocal') return { pure:false,deterministic:true,stateful:true,effectful:true,cacheable:false,work:0.25 };
  if (instruction.op === 'jump' || instruction.op === 'jumpIfFalse') return { pure:false,deterministic:true,stateful:false,effectful:true,cacheable:false,work:0.1 };
  if (instruction.op === 'emit') return { pure:false,deterministic:true,stateful:false,effectful:true,cacheable:false,work:0.5 };
  const stateful = instruction.componentStateful === true || STATEFUL_CALLS.has(instruction.name);
  const deterministic = instruction.componentDeterministic !== false && Boolean(instruction.componentDeterministic ?? getCoreSpiritBuiltin(instruction.name)?.pure);
  const pure = pureDeterministicCall(instruction);
  return { pure,deterministic,stateful,effectful:!deterministic || instruction.componentStateful === true,cacheable:pure && deterministic && !stateful,work:!deterministic ? 3 : stateful ? 2 : 1.5 };
}

function canDiscardPureValue(instruction: CoreSpiritIrInstruction): instruction is Extract<CoreSpiritIrInstruction, { dest: string }> {
  if (!('dest' in instruction) || !instruction.dest) return false;
  const metadata = info(instruction);
  return metadata.pure && metadata.deterministic && !metadata.effectful && !metadata.stateful;
}

/**
 * Remove only pure, deterministic, unused value-producing instructions.
 * All effects, stateful calls, emits, and control-flow instructions remain.
 * Branch targets are remapped so pruning does not change control-flow meaning.
 */
function eliminateDeadPureValues(instructions: readonly CoreSpiritIrInstruction[]): { instructions: CoreSpiritIrInstruction[]; removed: number; skippedReason?: string } {
  // This pass uses conservative linear liveness. Back-edges need fixed-point CFG
  // analysis; reused destinations across branch paths need reaching-definition analysis.
  const isControlFlow = (instruction: CoreSpiritIrInstruction): instruction is Extract<CoreSpiritIrInstruction, { target: number }> =>
    instruction.op === 'jump' || instruction.op === 'jumpIfFalse' || instruction.op === 'eventGate';
  const hasBackEdge = instructions.some((instruction, index) => isControlFlow(instruction) && Number.isFinite(instruction.target) && instruction.target <= index);
  if (hasBackEdge) return { instructions: [...instructions], removed: 0, skippedReason: 'Skipped dead-value elimination because a backward control-flow edge requires CFG liveness.' };
  const hasControlFlow = instructions.some(isControlFlow);
  const destinations = new Set<string>();
  const hasReusedDestination = instructions.some(instruction => {
    if (!('dest' in instruction) || !instruction.dest) return false;
    if (destinations.has(instruction.dest)) return true;
    destinations.add(instruction.dest);
    return false;
  });
  if (hasControlFlow && hasReusedDestination) {
    return { instructions: [...instructions], removed: 0, skippedReason: 'Skipped dead-value elimination because reused destinations across control-flow paths require reaching-definition analysis.' };
  }
  const keep = new Array<boolean>(instructions.length).fill(true);
  const liveRegisters = new Set<string>();
  for (let index = instructions.length - 1; index >= 0; index -= 1) {
    const instruction = instructions[index]!;
    const discardable = canDiscardPureValue(instruction);
    if (discardable && !liveRegisters.has(instruction.dest)) {
      keep[index] = false;
      continue;
    }
    if ('dest' in instruction && instruction.dest) liveRegisters.delete(instruction.dest);
    for (const register of deps(instruction)) liveRegisters.add(register);
  }

  const remap = new Array<number>(instructions.length + 1);
  let retainedBefore = 0;
  for (let index = 0; index <= instructions.length; index += 1) {
    remap[index] = retainedBefore;
    if (index < instructions.length && keep[index]) retainedBefore += 1;
  }
  const output: CoreSpiritIrInstruction[] = [];
  for (let index = 0; index < instructions.length; index += 1) {
    if (!keep[index]) continue;
    const instruction = instructions[index]!;
    if (instruction.op === 'jump' || instruction.op === 'jumpIfFalse' || instruction.op === 'eventGate') {
      const rawTarget = Number.isFinite(instruction.target) ? Math.trunc(instruction.target) : instructions.length;
      const target = Math.min(instructions.length, Math.max(0, rawTarget));
      output.push({ ...instruction, target: remap[target]! });
    } else {
      output.push(instruction);
    }
  }
  return { instructions: output, removed: instructions.length - output.length };
}

function deps(instruction: CoreSpiritIrInstruction): string[] {
  switch (instruction.op) {
    case 'move': return [instruction.source];
    case 'unary': return [instruction.operand];
    case 'binary': return [instruction.left,instruction.right];
    case 'call': return [...instruction.args, ...(instruction.seriesArgs ?? []), ...(instruction.seriesSources ?? []).map(source => source.ref)];
    case 'index': return [instruction.target,instruction.index];
    case 'setLocal':
    case 'setState': return [instruction.source];
    case 'jumpIfFalse': return [instruction.condition];
    case 'emit': return instruction.args;
    default: return [];
  }
}

function buildOptimizationPlan(
  original: readonly CoreSpiritIrInstruction[],
  folded: readonly CoreSpiritIrInstruction[],
  afterCse: readonly CoreSpiritIrInstruction[],
  instructions: readonly CoreSpiritIrInstruction[],
  constantPassChanged: boolean,
  eliminated: number,
  deadRemoved: number,
  deadSkipReason?: string,
): CoreSpiritOptimizationPlan {
  const producer = new Map<string,number>();
  const dependencyMap = new Map<number,number[]>();
  const userMap = new Map<number,number[]>();
  for (let index=0; index<instructions.length; index+=1) {
    const ds = deps(instructions[index]!).map(r=>producer.get(r)).filter((v):v is number=>v!==undefined);
    dependencyMap.set(index,ds);
    for (const d of ds) {
      const users = userMap.get(d) ?? [];
      users.push(index);
      userMap.set(d,users);
    }
    const instruction=instructions[index]!;
    if ('dest' in instruction && instruction.dest) producer.set(instruction.dest,index);
    if (instruction.op==='setLocal' || instruction.op==='setState') producer.set(instruction.name,index);
  }
  const dependencyDepthByInstruction = new Array<number>(instructions.length).fill(1);
  const dependencyCriticalPathByInstruction = new Array<number>(instructions.length).fill(0);
  let maxDependencyDepth = 0;
  let maxFanOut = 0;
  const nodes=instructions.map((instruction,index)=>{
    const x=info(instruction);
    const dependencies = dependencyMap.get(index) ?? [];
    const dependencyDepth = dependencies.length
      ? 1 + Math.max(...dependencies.map(dependency => dependencyDepthByInstruction[dependency] ?? 0))
      : 1;
    const longestDependencyWork = dependencies.reduce((longest, dependency) => Math.max(longest, dependencyCriticalPathByInstruction[dependency] ?? 0), 0);
    const dependencyCriticalPathBarWork = x.work + longestDependencyWork;
    const fanOut = (userMap.get(index) ?? []).length;
    dependencyDepthByInstruction[index] = dependencyDepth;
    dependencyCriticalPathByInstruction[index] = dependencyCriticalPathBarWork;
    maxDependencyDepth = Math.max(maxDependencyDepth, dependencyDepth);
    maxFanOut = Math.max(maxFanOut, fanOut);
    return Object.freeze({
      instruction:index,
      op:instruction.op,
      ...('name' in instruction && instruction.op==='call' ? {name:instruction.name}:{}),
      ...('dest' in instruction ? {dest:instruction.dest}:{}),
      dependencies:Object.freeze([...dependencies]),
      users:Object.freeze([...(userMap.get(index)??[])]),
      dependencyDepth,
      dependencyCriticalPathBarWork,
      fanOut,
      pure:x.pure, deterministic:x.deterministic, stateful:x.stateful, effectful:x.effectful, cacheable:x.cacheable,
      estimatedBarWork:x.work,
    });
  });
  const dependencyCriticalPathBarWork = dependencyCriticalPathByInstruction.reduce((longest, work) => Math.max(longest, work), 0);
  const historyReadOps=instructions.filter(i=>i.op==='loadSeries'||i.op==='index').length;
  const originalHistoryReadOps=original.filter(i=>i.op==='loadSeries'||i.op==='index').length;
  const afterCseHistoryReadOps=afterCse.filter(i=>i.op==='loadSeries'||i.op==='index').length;
  const sourceReadReuse=Math.max(0,originalHistoryReadOps-afterCseHistoryReadOps);
  const pureBarWork=nodes.filter(n=>n.pure&&!n.effectful).reduce((s,n)=>s+n.estimatedBarWork,0);
  const effectBarWork=nodes.filter(n=>n.effectful).reduce((s,n)=>s+n.estimatedBarWork,0);
  const statefulBarWork=nodes.filter(n=>n.stateful).reduce((s,n)=>s+n.estimatedBarWork,0);
  const estimatedBarWork=pureBarWork+effectBarWork;
  const originalWork=original.reduce((s,i)=>s+info(i).work,0);
  const lastUse=new Map<string,number>();
  instructions.forEach((instruction,index)=>{ for(const register of deps(instruction)) lastUse.set(register,index); });
  const live=new Set<string>();
  let peakLiveRegisters=0;
  for(let index=0;index<instructions.length;index+=1){
    const instruction=instructions[index]!;
    if('dest' in instruction && instruction.dest) live.add(instruction.dest);
    for(const register of deps(instruction)) if(lastUse.get(register)===index) live.delete(register);
    peakLiveRegisters=Math.max(peakLiveRegisters,live.size);
  }
  const roots=nodes.filter(n=>n.dependencies.length===0).map(n=>n.instruction);
  const barriers=nodes.filter(n=>n.effectful).map(n=>n.instruction);
  const outputs=nodes.filter(n=>n.op==='emit').map(n=>n.instruction);
  const estimatedSavedBarWork=Math.max(0,originalWork-estimatedBarWork);
  return Object.freeze({
    version:1,
    strategy:'chronological-query-optimization',
    passes:Object.freeze([
      Object.freeze({name:'constant-fold',changed:constantPassChanged,instructionsBefore:original.length,instructionsAfter:folded.length}),
      Object.freeze({name:'pure-cse-and-series-read-reuse',changed:eliminated>0,instructionsBefore:folded.length,instructionsAfter:afterCse.length}),
      Object.freeze({name:'dead-pure-value-elimination',changed:deadRemoved>0,instructionsBefore:afterCse.length,instructionsAfter:instructions.length}),
    ]),
    nodes:Object.freeze(nodes),
    roots:Object.freeze(roots),
    outputs:Object.freeze(outputs),
    barriers:Object.freeze(barriers),
    cost:Object.freeze({
      estimatedBarWork,pureBarWork,effectBarWork,statefulBarWork,historyReadOps,sourceReadReuse,cseEliminated:eliminated,deadPureInstructionsRemoved:deadRemoved,peakLiveRegisters,
      chronologicalPasses:1 as const,estimatedSavedBarWork,
      dependencyCriticalPathBarWork,
      maxDependencyDepth,
      maxFanOut,
    }),
    explanation:Object.freeze([
      'All execution remains one chronological bar traversal; no second semantic runtime is introduced.',
      sourceReadReuse>0 ? `Reused ${sourceReadReuse} repeated series read(s).` : 'No repeated series reads required reuse.',
      eliminated>0 ? `Eliminated ${eliminated} safe pure duplicate expression(s).` : 'No additional safe pure expression duplicates were found.',
      deadSkipReason ?? (deadRemoved>0 ? `Removed ${deadRemoved} dead pure value instruction(s) without dropping effects or stateful operations.` : 'No dead pure value instructions were found.'),
      'Stateful indicator calls remain ordered stream operators and are not aliased by generic CSE.',
      `Estimated peak temporary register pressure: ${peakLiveRegisters}.`,
      `Data-dependency critical path estimate: ${dependencyCriticalPathBarWork.toFixed(2)} work units across at most ${maxDependencyDepth} dependent instruction(s).`,
      `Maximum data-dependency fan-out: ${maxFanOut}; effect and branch order are preserved and are not rescheduled.`,
    ]),
  });
}

function foldUnary(operator:'!'|'+'|'-', value:unknown): number|boolean|null {
  if(operator==='!') return !Boolean(value);
  const n=Number(value);
  return Number.isFinite(n) ? (operator==='+' ? n : -n) : null;
}

function foldBinary(operator:string,left:unknown,right:unknown): number|boolean|null {
  if(['+','-','*','/','%','<','<=','>','>='].includes(operator)&&(left==null||right==null)) return null;
  const a=Number(left),b=Number(right);
  switch(operator){
    case '+':return a+b; case '-':return a-b; case '*':return a*b; case '/':return b===0?null:a/b; case '%':return a%b;
    case '==':return left===right; case '!=':return left!==right; case '<':return a<b; case '<=':return a<=b; case '>':return a>b; case '>=':return a>=b;
    case 'and':return Boolean(left)&&Boolean(right); case 'or':return Boolean(left)||Boolean(right);
    default:return null;
  }
}
