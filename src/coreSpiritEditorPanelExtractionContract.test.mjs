import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const page=read('./pages/CoreSpiritEditorPage.tsx');
const panels=read('./components/corespirit/CoreSpiritAnalysisPanels.tsx');
assert.ok(page.includes('new CoreSpiritEditorModel(initialSource)'),'the editor page continues to own the shared editor model');
assert.ok(page.includes('mountCoreSpiritMonaco'),'the full IDE continues to use the shared Monaco adapter');
assert.ok(page.includes('<CoreSpiritAnalysisPanels inspection={sourceInspection} source={source} />'),'the page delegates inspection UI through a typed snapshot');
assert.ok(page.includes('<CoreSpiritCodeSurface'),'the editor canvas is delegated to a focused component');
const codeSurface=read('./components/corespirit/CoreSpiritCodeSurface.tsx');
assert.ok(codeSurface.includes('aria-label="CoreSpirit source editor"'),'the extracted editor preserves an accessible source control');
assert.ok(codeSurface.includes('onCompletionMouseDown'),'completion edits remain delegated to the page-owned editor model');
assert.ok(!codeSurface.includes('from \'../workspace/WorkspaceModuleShell\''),'the canvas does not own a duplicate panel shell');
assert.ok(page.includes('<Panel title="SCRIPT EDITOR"'),'the editor page retains ownership of panel chrome and diagnostics');

assert.ok(page.includes('<Panel title="RUNTIME INSPECTOR"'),'the IDE retains its runtime output and execution inspector');
assert.ok(page.includes('<Panel title="VISUAL DEBUGGER"'),'the IDE retains per-bar state and execution-trace inspection');
assert.ok(page.includes('<Panel title="FEATURE AVAILABILITY"'),'the IDE exposes compiler-backed capability and dependency information');
assert.ok(page.includes('runtimeInspector.debugger.executionPath'),'the debugger displays actual per-bar instruction traces');
assert.ok(page.includes('runtimeInspector.debugger.frames[0]?.state'),'the debugger displays captured variable state');
assert.ok(page.includes('sourceInspection.maxLookback'),'the inspector exposes compiler-derived lookback usage');

assert.ok(panels.includes('CoreSpiritSourceInspection'),'the extracted component consumes the canonical immutable inspection type');
assert.ok(panels.includes('inspection.executionPlanVisualization'),'the execution plan remains derived from compiler inspection');
assert.ok(panels.includes('inspection.effectAnnotations'),'semantic effect annotations remain visible');
console.log('CORESPIRIT_EDITOR_PANEL_EXTRACTION_CONTRACT_OK');
