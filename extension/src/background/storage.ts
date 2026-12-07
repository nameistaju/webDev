import type {
  ResponsivePreset,
  StudioSettings,
  StudioStateSnapshot,
  ToolbarUiState,
} from '@wis/shared-types';
import {
  DEFAULT_SETTINGS,
  DEFAULT_TOOLBAR_UI_STATE,
  sanitizeResponsivePresets,
  sanitizeSettings,
  sanitizeToolbarUiState,
} from '@wis/shared-utils';

export const STORAGE_KEYS = {
  settings: 'wis.settings.v1',
  uiState: 'wis.uiState.v1',
  responsivePresets: 'wis.responsivePresets.v1',
} as const;

export interface StoragePort {
  get(keys: string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export async function readSettings(storage: StoragePort): Promise<StudioSettings> {
  const result = await storage.get([STORAGE_KEYS.settings]);
  const raw = result[STORAGE_KEYS.settings] as Partial<StudioSettings> | undefined;
  return sanitizeSettings(raw, DEFAULT_SETTINGS);
}

export async function writeSettings(
  storage: StoragePort,
  patch: Partial<StudioSettings>,
): Promise<StudioSettings> {
  const current = await readSettings(storage);
  const next = sanitizeSettings(patch, current);
  await storage.set({ [STORAGE_KEYS.settings]: next });

  if (patch.defaultExpandedMore !== undefined) {
    await writeToolbarUiState(storage, { moreExpanded: next.defaultExpandedMore });
  }

  return next;
}

export async function resetSettings(storage: StoragePort): Promise<StudioSettings> {
  await storage.set({ [STORAGE_KEYS.settings]: DEFAULT_SETTINGS });
  await writeToolbarUiState(storage, { moreExpanded: DEFAULT_SETTINGS.defaultExpandedMore });
  return DEFAULT_SETTINGS;
}

export async function readToolbarUiState(
  storage: StoragePort,
  settings?: StudioSettings,
): Promise<ToolbarUiState> {
  const resolvedSettings = settings ?? (await readSettings(storage));
  const result = await storage.get([STORAGE_KEYS.uiState]);
  const raw = result[STORAGE_KEYS.uiState] as Partial<ToolbarUiState> | undefined;
  const sanitized = sanitizeToolbarUiState(raw, DEFAULT_TOOLBAR_UI_STATE);
  return {
    ...sanitized,
    moreExpanded: sanitized.moreExpanded ?? resolvedSettings.defaultExpandedMore,
  };
}

export async function writeToolbarUiState(
  storage: StoragePort,
  patch: Partial<ToolbarUiState>,
): Promise<ToolbarUiState> {
  const current = await readToolbarUiState(storage);
  const next = sanitizeToolbarUiState(patch, current);
  await storage.set({ [STORAGE_KEYS.uiState]: next });
  return next;
}

export async function readStudioSnapshot(storage: StoragePort): Promise<StudioStateSnapshot> {
  // Always load persisted settings before establishing initial UI state.
  const settings = await readSettings(storage);
  const uiState = await readToolbarUiState(storage, settings);
  return { settings, uiState };
}

export async function readResponsivePresets(
  storage: StoragePort,
): Promise<readonly ResponsivePreset[]> {
  const result = await storage.get([STORAGE_KEYS.responsivePresets]);
  const raw = result[STORAGE_KEYS.responsivePresets] as readonly ResponsivePreset[] | undefined;
  return sanitizeResponsivePresets(raw);
}

export async function writeResponsivePresets(
  storage: StoragePort,
  presets: readonly ResponsivePreset[],
): Promise<readonly ResponsivePreset[]> {
  const sanitized = sanitizeResponsivePresets(presets);
  await storage.set({ [STORAGE_KEYS.responsivePresets]: sanitized });
  return sanitized;
}
