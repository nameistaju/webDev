import type {
  CaptureStorageLimits,
  ResponsivePreset,
  StudioSettings,
  StudioStateSnapshot,
  ToolbarUiState,
} from '@wis/shared-types';
import { isToolId } from './registry.js';

export const DEFAULT_CAPTURE_STORAGE_LIMITS: CaptureStorageLimits = {
  maxCaptures: 24,
  maxComparisons: 12,
  maxTotalBytes: 40 * 1024 * 1024,
};

export const DEFAULT_RESPONSIVE_PRESETS: readonly ResponsivePreset[] = [
  {
    id: 'mobile-se',
    name: 'Mobile SE',
    width: 320,
    height: 568,
    category: 'mobile',
    builtIn: true,
  },
  {
    id: 'iphone-mini',
    name: 'Mobile S',
    width: 375,
    height: 812,
    category: 'mobile',
    builtIn: true,
  },
  { id: 'iphone-14', name: 'Mobile M', width: 390, height: 844, category: 'mobile', builtIn: true },
  { id: 'mobile-lg', name: 'Mobile L', width: 430, height: 932, category: 'mobile', builtIn: true },
  { id: 'tablet-768', name: 'Tablet', width: 768, height: 1024, category: 'tablet', builtIn: true },
  {
    id: 'tablet-landscape',
    name: 'Tablet Landscape',
    width: 1024,
    height: 768,
    category: 'tablet',
    builtIn: true,
  },
  {
    id: 'laptop-1280',
    name: 'Laptop S',
    width: 1280,
    height: 800,
    category: 'laptop',
    builtIn: true,
  },
  {
    id: 'laptop-1366',
    name: 'Laptop',
    width: 1366,
    height: 768,
    category: 'laptop',
    builtIn: true,
  },
  {
    id: 'desktop-1440',
    name: 'Desktop',
    width: 1440,
    height: 900,
    category: 'desktop',
    builtIn: true,
  },
  {
    id: 'desktop-hd',
    name: 'Full HD',
    width: 1920,
    height: 1080,
    category: 'desktop',
    builtIn: true,
  },
];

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

  const hiddenTools = Array.isArray(input.hiddenTools)
    ? input.hiddenTools.filter((id): id is NonNullable<StudioSettings['hiddenTools']>[number] =>
        isToolId(id),
      )
    : base.hiddenTools;
  const onboardingDismissed =
    typeof input.onboardingDismissed === 'boolean'
      ? input.onboardingDismissed
      : base.onboardingDismissed;

  return {
    theme,
    cssUnit,
    colorFormat,
    defaultExpandedMore,
    companionPort,
    ...(hiddenTools && hiddenTools.length > 0 ? { hiddenTools } : {}),
    ...(onboardingDismissed !== undefined ? { onboardingDismissed } : {}),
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

function classifyPresetCategory(width: number): ResponsivePreset['category'] {
  if (width < 640) return 'mobile';
  if (width < 1024) return 'tablet';
  if (width < 1400) return 'laptop';
  return 'desktop';
}

export function sanitizeResponsivePresets(raw: unknown): readonly ResponsivePreset[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_RESPONSIVE_PRESETS;
  }

  const seenIds = new Set<string>();
  const valid: ResponsivePreset[] = [];
  for (const entry of raw as readonly unknown[]) {
    if (typeof entry !== 'object' || entry === null) continue;
    const item = entry as Record<string, unknown>;
    const rawId = item.id;
    const rawName = item.name;
    const rawWidth = item.width;
    const rawHeight = item.height;
    const rawCategory = item.category;
    const rawBuiltIn = item.builtIn;

    if (
      typeof rawId !== 'string' ||
      !rawId.trim() ||
      seenIds.has(rawId) ||
      typeof rawName !== 'string' ||
      !rawName.trim() ||
      typeof rawWidth !== 'number' ||
      typeof rawHeight !== 'number' ||
      !Number.isFinite(rawWidth) ||
      !Number.isFinite(rawHeight)
    ) {
      continue;
    }

    const id = rawId.trim();
    const width = Math.max(240, Math.min(3840, Math.round(rawWidth)));
    const height = Math.max(240, Math.min(3840, Math.round(rawHeight)));
    const builtIn = Boolean(rawBuiltIn);
    const category =
      builtIn &&
      (rawCategory === 'mobile' ||
        rawCategory === 'tablet' ||
        rawCategory === 'laptop' ||
        rawCategory === 'desktop' ||
        rawCategory === 'custom')
        ? rawCategory
        : classifyPresetCategory(width);

    seenIds.add(id);
    valid.push({
      id,
      name: rawName.trim().slice(0, 48),
      width,
      height,
      category,
      builtIn,
    });
  }

  return valid.length > 0 ? valid.slice(0, 24) : DEFAULT_RESPONSIVE_PRESETS;
}
