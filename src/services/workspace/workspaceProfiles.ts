export type WorkspaceProfileId =
  | 'trading'
  | 'multi-chart'
  | 'indicator-development'
  | 'automation-monitoring'
  | 'quant-research';

export type WorkspaceProfile = Readonly<{
  id: WorkspaceProfileId;
  title: string;
  description: string;
  keywords: string;
  layout: string;
  panel: string;
}>;

/**
 * Profiles compose an existing Vela layout with one native dock panel. Vela's dock
 * intentionally exposes one visible panel at a time, so profiles do not promise
 * unsupported multi-panel arrangements.
 */
export const WORKSPACE_PROFILES: readonly WorkspaceProfile[] = Object.freeze([
  { id:'trading', title:'Trading layout', description:'Single execution chart with the saved watchlist ready in the dock.', keywords:'trade terminal execution watchlist chart', layout:'g1x1', panel:'tco.bookmarks' },
  { id:'multi-chart', title:'Multi-chart layout', description:'Four chart slots for cross-market comparison.', keywords:'multi chart grid comparison four', layout:'g2x2', panel:'tco.bookmarks' },
  { id:'indicator-development', title:'Indicator development', description:'Single chart with CoreSpirit Studio open beside it.', keywords:'indicator script build code editor development', layout:'g1x1', panel:'tco.corespirit-code' },
  { id:'automation-monitoring', title:'Automation monitoring', description:'Two chart slots with automation health and rule activity in the dock.', keywords:'automation workflow monitoring signals', layout:'g1x2', panel:'tco.automation' },
  { id:'quant-research', title:'Quant research', description:'Four chart slots with research context in the dock.', keywords:'quant research model dataset backtest', layout:'g2x2', panel:'tco.research' },
]);

export const WORKSPACE_PROFILE_PENDING_KEY = 'tradingcore:palette:pending-workspace-profile:v1';

export type WorkspaceProfileTarget = Readonly<{
  setLayout: (layout: string) => void;
  togglePanel: (panelId: string, open?: boolean) => void;
}>;

export function getWorkspaceProfile(id: string): WorkspaceProfile | undefined {
  return WORKSPACE_PROFILES.find((profile) => profile.id === id);
}

export function applyWorkspaceProfile(id: string, target: WorkspaceProfileTarget): boolean {
  const profile = getWorkspaceProfile(id);
  if (!profile) return false;
  target.setLayout(profile.layout);
  target.togglePanel(profile.panel, true);
  return true;
}
