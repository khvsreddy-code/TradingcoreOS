import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const app=read('./App.tsx');
const routes=read('./routing/appRoutes.ts');
const workspaceShell=read('./components/workspace/WorkspaceModuleShell.tsx');
const routeShell=read('./appShells/TradingWorkspaceShell.tsx');
const live=read('./LiveTradingWorkspace.tsx');
const velaChrome=read('./services/core/chart/tcoVelaChrome.ts');
const velaDocument=read('../vendor/vela/src/state/document.ts');
const monaco=read('./services/coreSpirit/monacoAdapter.ts');
const dashboard=read('./pages/DashboardPage.tsx');
const operations=read('./components/workspace/DashboardOperationsPanel.tsx');
const errorJournal=read('./components/workspace/CoreSpiritErrorJournalHost.tsx');
const css=read('./index.css');

for(const [label,fragment] of [
  ['Home',"{ path: '/dashboard', label: 'Home'"],
  ['Trade',"{ path: '/live', label: 'Trade'"],
  ['Analyze',"{ path: '/indicators', label: 'Analyze'"],
  ['Build',"{ path: '/corespirit', label: 'Build'"],
  ['Automate',"{ path: '/automations', label: 'Automate'"],
  ['Research',"{ path: '/models', label: 'Research'"],
  ['Portfolio',"{ path: '/portfolio', label: 'Portfolio'"],
])assert.ok(workspaceShell.includes(fragment),label+' is part of the primary workspace navigation');

assert.ok(app.includes("lazy(() => import('./appShells/TradingWorkspaceShell')"),'the main workspace shell remains route-lazy-loaded');
for(const route of ['/dashboard','/live','/corespirit','/corespirit/docs','/indicators','/models','/automations','/portfolio']) {
  assert.ok(routes.includes("'"+route+"'"),'route '+route+' remains registered');
}
for(const page of ['DashboardPage','ModelsPage','AutomationsPage','IndicatorsPage','PortfolioPage','CoreSpiritDocsPage','CoreSpiritEditorPage']) {
  assert.ok(routeShell.includes("lazy(() => import('../pages/"+page+"'"),'page '+page+' remains lazy-loaded');
}

assert.ok(velaChrome.includes('persistActiveTcoVelaSavedWorkspace')&&velaChrome.includes('loadTcoVelaSavedWorkspaces'),'Vela named workspaces can be saved and restored');
assert.ok(live.includes('registerVelaWorkspaceLayouts')&&live.includes('persistActiveTcoVelaSavedWorkspace'),'live shell owns layout presets and named workspace saves');
assert.ok(velaDocument.includes('paneHeightWeights'),'resizable pane weights are encoded in the versioned Vela document');

assert.ok(monaco.includes("import('monaco-editor/esm/vs/editor/editor.api')"),'Monaco is loaded through a lazy local ESM import');
assert.ok(monaco.includes("from 'monaco-editor/esm/vs/editor/editor.worker?worker'"),'Monaco uses a locally bundled editor worker');
assert.ok(!monaco.includes('jsdelivr.net')&&!monaco.includes('unpkg.com'),'Monaco has no runtime CDN dependency');

assert.ok(dashboard.includes('MARKET_INDEXES')&&dashboard.includes('liveChanges'),'dashboard computes market status from observed quotes');

assert.ok(dashboard.includes('loadDefaultTerminalWatchlist'),'dashboard reads the authenticated terminal Main watchlist');
assert.ok(dashboard.includes('watchlistState===\\'unavailable\\''),'dashboard reports a watchlist load failure separately');
assert.ok(dashboard.includes("order.status === 'PENDING'"),'only broker-persisted pending orders are shown as outstanding');
assert.ok(dashboard.includes('snapshot?.orders'),'outstanding orders come from the broker portfolio snapshot');
assert.ok(dashboard.includes('grossMarketValueKnown')&&dashboard.includes('Math.abs(quantity * ltp)'),'gross market value uses observed quantities and prices only');
assert.ok(dashboard.includes('item.live&&change!=null'),'watchlist percentage changes are shown only for fresh quote snapshots');
assert.ok(dashboard.includes('No QUOTE')||dashboard.includes('NO QUOTE'),'missing watchlist prices are visibly unavailable');

assert.ok(operations.includes('MARKET DATA FRESHNESS')&&operations.includes('AUTOMATION ACTIVITY'),'dashboard includes feed and automation health');
assert.ok(operations.includes('telemetryState===\'unavailable\''),'dashboard distinguishes unavailable telemetry from zero');
assert.ok(operations.includes('CORESPIRIT EXECUTION ERRORS'),'dashboard surfaces recent CoreSpirit errors');
assert.ok(errorJournal.includes("window.addEventListener('tco:corespirit:lifecycle'"),'CoreSpirit failures are journaled at the authenticated workspace shell boundary');
assert.ok(app.includes('<CoreSpiritErrorJournalHost />'),'the error journal host stays mounted across workspace routes');

assert.ok(workspaceShell.includes('Skip to workspace content'),'workspace shell supports keyboard skip navigation');
assert.ok(css.includes('.tco-stitch-nav-item { min-height: 44px;')&&css.includes('font-size: 12px;'),'primary navigation meets readable typography and target size');
assert.ok(css.includes('.tco-stitch-shell :where(button,a,input,select,textarea,[role="button"]):focus-visible'),'workspace controls have a shared visible focus treatment');
assert.ok(workspaceShell.includes('text-[13px] font-semibold font-mono uppercase'),'shared panel headers have stronger typographic hierarchy');

console.log('WORKSPACE_APPLICATION_ARCHITECTURE_CONTRACT_OK');
