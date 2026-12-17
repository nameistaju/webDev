import type { ToolId } from './tools.js';

export type ThemeMode = 'dark' | 'light';
export type CssUnit = 'px' | 'rem';
export type ColorFormat = 'hex' | 'rgb' | 'hsl' | 'oklch';

export interface ToolbarPosition {
  readonly x: number;
  readonly y: number;
}

export interface ViewportSize {
  readonly width: number;
  readonly height: number;
}

export interface ElementDimensions {
  readonly width: number;
  readonly height: number;
}

export interface StudioSettings {
  readonly theme: ThemeMode;
  readonly cssUnit: CssUnit;
  readonly colorFormat: ColorFormat;
  readonly defaultExpandedMore: boolean;
  readonly companionPort: number;
  readonly hiddenTools?: readonly ToolId[];
  readonly onboardingDismissed?: boolean;
}

export interface ToolbarUiState {
  readonly position: ToolbarPosition | null;
  readonly minimized: boolean;
  readonly moreExpanded: boolean | null;
  readonly activeTool: ToolId | null;
  readonly workspacePosition?: ToolbarPosition | null;
  readonly workspaceSize?: ElementDimensions | null;
  readonly workspaceMinimized?: boolean;
  readonly workspaceMaximized?: boolean;
}

export interface StudioStateSnapshot {
  readonly settings: StudioSettings;
  readonly uiState: ToolbarUiState;
}
