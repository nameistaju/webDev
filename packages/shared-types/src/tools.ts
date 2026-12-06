export type ToolGroup = 'main' | 'more';

export type ToolStatus = 'ready' | 'planned';

export type ToolId =
  // 14 Original Toolbar Tools
  | 'inspect'
  | 'clone-page'
  | 'design-md'
  | 'assets'
  | 'colors'
  | 'fonts'
  | 'measure'
  | 'edit-text'
  | 'capture'
  | 'responsive'
  | 'arrange'
  | 'swap-font'
  | 'ai-slop'
  | 'tech-stack'
  // 7 Additional Tools
  | 'flex-grid'
  | 'a11y'
  | 'design-system'
  | 'visual-diff'
  | 'dom-layers'
  | 'animations'
  | 'asset-library';

export interface ToolDefinition {
  readonly id: ToolId;
  readonly label: string;
  readonly shortLabel: string;
  readonly group: ToolGroup;
  readonly status: ToolStatus;
  readonly plannedPhase: 2 | 3 | 4 | 5;
  readonly description: string;
  readonly shortcutHint?: string;
}
