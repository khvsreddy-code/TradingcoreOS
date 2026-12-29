import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const adapter=read('./services/coreSpirit/monacoAdapter.ts');
const packageJson=JSON.parse(read('../package.json'));
const lock=JSON.parse(read('../package-lock.json'));
assert.equal(packageJson.dependencies['monaco-editor'],'0.52.2');
assert.equal(lock.packages['node_modules/monaco-editor']?.version,'0.52.2');
assert.ok(adapter.includes("import('monaco-editor/esm/vs/editor/editor.api')"),'editor API is bundled from the local ESM entrypoint');
assert.ok(adapter.includes("monaco-editor/esm/vs/editor/editor.worker?worker"),'editor worker is bundled by Vite');
assert.ok(adapter.includes("monaco-editor/min/vs/editor/editor.main.css"),'editor styles are included in the lazy IDE graph');
assert.ok(!adapter.includes('cdn.jsdelivr.net')&&!adapter.includes('MONACO_LOADER')&&!adapter.includes('window.require'),'runtime editor initialization no longer depends on an AMD CDN');

for(const provider of [
  'registerReferenceProvider',
  'registerRenameProvider',
  'registerCodeActionProvider',
  'registerFoldingRangeProvider',
  'registerInlayHintsProvider',
])assert.ok(adapter.includes(provider),'Monaco registers '+provider);
assert.ok(adapter.includes("source.split(/\\r?\\n/)"),'semantic reference lookup splits CRLF and LF source correctly');
assert.ok(adapter.includes("definitions.length!==1"),'rename fails closed when a variable cannot be uniquely resolved');

console.log('LOCAL_MONACO_BUNDLE_CONTRACT_OK');
