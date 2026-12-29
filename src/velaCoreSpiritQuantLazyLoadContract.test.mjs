import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const chrome=read('./services/core/chart/tcoVelaChrome.ts');
const assistant=read('./components/workspace/CoreSpiritChartAssistant.tsx');

assert.ok(!chrome.includes("from '../../../components/workspace/CoreSpiritChartAssistant'"),
  'the chart chrome must not statically import the quant assistant');
assert.ok(chrome.includes("import('../../../components/workspace/CoreSpiritChartAssistant')"),
  'the quant assistant must be loaded only when its dock panel mounts');
assert.ok(chrome.includes('assistantModulePromise ??= import('),
  'repeated renders share one in-flight assistant module load');
assert.ok(chrome.includes('if(destroyed||generation!==renderGeneration)return;'),
  'late module-load continuations cannot mount into a destroyed or superseded panel');
assert.ok(chrome.includes('onOpen:render')&&chrome.includes('onChart:render'),
  'reopening the quant panel and changing chart context refresh the deferred assistant');
assert.ok(chrome.includes('reactRoot.unmount()')&&chrome.includes('destroyed=true'),
  'panel teardown cancels future React mounts');
assert.ok(chrome.includes('CoreSpirit Quant could not load. Reopen the panel to retry.'),
  'dynamic-load failure is visible and a later open can retry');
assert.ok(assistant.includes('/api/corespirit/copilot/chat/stream'),
  'the deferred assistant retains its existing authenticated streaming endpoint');
console.log('VELA_CORESPIRIT_QUANT_LAZY_LOAD_OK');
