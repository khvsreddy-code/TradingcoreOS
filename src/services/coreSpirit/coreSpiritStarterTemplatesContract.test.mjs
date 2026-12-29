import assert from 'node:assert/strict';
import {compileCoreSpirit} from './coreSpiritPipeline.ts';
import {normalizeCoreSpiritSource} from './syntax.ts';
import {CORE_SPIRIT_BEGINNER_STARTER,CORE_SPIRIT_EDITOR_EXAMPLES,CORE_SPIRIT_LEVEL_STARTERS} from './coreSpiritStarterTemplates.ts';

assert.ok(CORE_SPIRIT_BEGINNER_STARTER.startsWith('edition@1.2'));
const LEVEL_TO_COMPILER_LAYER={beginner:'script',trader:'strategy',quant:'model',system:'automation'};
for(const level of ['beginner','trader','quant','system']){
  assert.ok(CORE_SPIRIT_LEVEL_STARTERS[level].startsWith('edition@1.2'),level+' starter must pin a source edition');
  const levelResult=compileCoreSpirit(CORE_SPIRIT_LEVEL_STARTERS[level],'corespirit-level-'+level,{layer:LEVEL_TO_COMPILER_LAYER[level]});
  assert.deepEqual(
    levelResult.diagnostics.filter(item=>item.severity==='error'),
    [],
    level+' starter must compile through the canonical pipeline: '+levelResult.diagnostics.map(item=>item.code+': '+item.message).join(' | '),
  );
  assert.ok(levelResult.ir,level+' starter must produce the shared typed IR');
}

assert.match(CORE_SPIRIT_BEGINNER_STARTER,/let fast = ta\.ema\(close, 9\)/);
assert.match(CORE_SPIRIT_BEGINNER_STARTER,/when fast > slow:/);
assert.match(CORE_SPIRIT_BEGINNER_STARTER,/show signal\("BUY"\)/);
assert.match(CORE_SPIRIT_BEGINNER_STARTER,/show line\(fast\)/);
const normalized=normalizeCoreSpiritSource(CORE_SPIRIT_BEGINNER_STARTER);
assert.doesNotMatch(normalized,/^\s*when\s/m,'surface WHEN must lower to the canonical conditional syntax');
assert.doesNotMatch(normalized,/^\s*show\s/m,'surface SHOW must lower to the canonical output ABI');
const compiled=compileCoreSpirit(CORE_SPIRIT_BEGINNER_STARTER,'corespirit-beginner-starter');
assert.deepEqual(compiled.diagnostics.filter(item=>item.severity==='error'),[],compiled.diagnostics.map(item=>item.message).join('\n'));
assert.ok(compiled.ir,'canonical beginner starter must compile to the shared typed IR');
for(const [name,source] of CORE_SPIRIT_EDITOR_EXAMPLES){
  const result=compileCoreSpirit(source,'corespirit-example-'+name.toLowerCase().replace(/[^a-z0-9]+/g,'-'));
  assert.deepEqual(result.diagnostics.filter(item=>item.severity==='error'),[],name+': '+result.diagnostics.map(item=>item.message).join('\n'));
  assert.ok(result.ir,name+' must use the shared compiler and typed IR');
}
console.log('CORESPIRIT_SHARED_STARTERS_USE_ONE_EDITION_AND_TYPED_IR_OK');
