import type { StudioSettings, StudioStateSnapshot, ToolbarUiState } from '@wis/shared-types';
import { isToolId } from './registry.js';

export const DEFAULT_SETTINGS: StudioSettings = {
  theme: 'dark',
  cssUnit: 'px',
  colorFormat: 'hex',
  defaultExpandedMore: false,
  companionPort: 47832,
};

export const DEFAULT_TOOLBAR_UI_STATE: ToolbarUiState = {
  position: null,
  minimized: false,
  moreExpanded: null,
  activeTool: null,
  workspacePosition: null,
  workspaceSize: null,
  workspaceMinimized: false,
  workspaceMaximized: false,
};

export const DEFAULT_STUDIO_SNAPSHOT: StudioStateSnapshot = {
  settings: DEFAULT_SETTINGS,
  uiState: DEFAULT_TOOLBAR_UI_STATE,
};

export function sanitizeSettings(
  input: Partial<StudioSettings> | undefined,
  base: StudioSettings = DEFAULT_SETTINGS,
): StudioSettings {
  if (!input) return base;

  const theme = input.theme === 'dark' || input.theme === 'light' ? input.theme : base.theme;
  const cssUnit = input.cssUnit === 'px' || input.cssUnit === 'rem' ? input.cssUnit : base.cssUnit;
  const colorFormat =
    input.colorFormat === 'hex' ||
    input.colorFormat === 'rgb' ||
    input.colorFormat === 'hsl' ||
    input.colorFormat === 'oklch'
      ? input.colorFormat
      : base.colorFormat;
  const defaultExpandedMore =
    typeof input.defaultExpandedMore === 'boolean'
      ? input.defaultExpandedMore
      : base.defaultExpandedMore;

  const port = input.companionPort;
  const companionPort =
    typeof port === 'number' && Number.isInteger(port) && port >= 1024 && port <= 65535
      ? port
      : base.companionPort;

  return {
    theme,
    cssUnit,
    colorFormat,
    defaultExpandedMore,
    companionPort,
  };
}

export function sanitizeToolbarUiState(
  input: Partial<ToolbarUiState> | undefined,
  base: ToolbarUiState = DEFAULT_TOOLBAR_UI_STATE,
): ToolbarUiState {
  if (!input) return base;

  let position = base.position;
  if (input.position === null) {
    position = null;
  } else if (
    input.position &&
    typeof input.position.x === 'number' &&
    Number.isFinite(input.position.x) &&
    typeof input.position.y === 'number' &&
    Number.isFinite(input.position.y)
  ) {
    position = { x: Math.round(input.position.x), y: Math.round(input.position.y) };
  }

  const minimized = typeof input.minimized === 'boolean' ? input.minimized : base.minimized;
  const moreExpanded =
    input.moreExpanded === null
      ? null
      : typeof input.moreExpanded === 'boolean'
        ? input.moreExpanded
        : base.moreExpanded;

  let activeTool = base.activeTool;
  if (input.activeTool === null) {
    activeTool = null;
  } else if (isToolId(input.activeTool)) {
    activeTool = input.activeTool;
  }

  let workspacePosition = base.workspacePosition ?? null;
  if (input.workspacePosition === null) {
    workspacePosition = null;
  } else if (
    input.workspacePosition &&
    typeof input.workspacePosition.x === 'number' &&
    Number.isFinite(input.workspacePosition.x) &&
    typeof input.workspacePosition.y === 'number' &&
    Number.isFinite(input.workspacePosition.y)
  ) {
    workspacePosition = {
      x: Math.round(input.workspacePosition.x),
      y: Math.round(input.workspacePosition.y),
    };
  }

  let workspaceSize = base.workspaceSize ?? null;
  if (input.workspaceSize === null) {
    workspaceSize = null;
  } else if (
    input.workspaceSize &&
    typeof input.workspaceSize.width === 'number' &&
    Number.isFinite(input.workspaceSize.width) &&
    input.workspaceSize.width >= 240 &&
    typeof input.workspaceSize.height === 'number' &&
    Number.isFinite(input.workspaceSize.height) &&
    input.workspaceSize.height >= 180
  ) {
    workspaceSize = {
      width: Math.round(input.workspaceSize.width),
      height: Math.round(input.workspaceSize.height),
    };
  }

  const workspaceMinimized =
    typeof input.workspaceMinimized === 'boolean'
      ? input.workspaceMinimized
      : (base.workspaceMinimized ?? false);
  const workspaceMaximized =
    typeof input.workspaceMaximized === 'boolean'
      ? input.workspaceMaximized
      : (base.workspaceMaximized ?? false);

  return {
    position,
    minimized,
    moreExpanded,
    activeTool,
    workspacePosition,
    workspaceSize,
    workspaceMinimized,
    workspaceMaximized,
  };
}
