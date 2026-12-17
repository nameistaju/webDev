import type {
  CompanionConfig,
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
  companionConfig: 'wis.companionConfig.v1',
} as const;

export const DEFAULT_COMPANION_CONFIG: CompanionConfig = {
  port: 47832,
  token: '',
  outputDir: '',
  allowPrivateNetworks: false,
};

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

  if (patch.companionPort !== undefined && next.companionPort !== current.companionPort) {
    const compResult = await storage.get([STORAGE_KEYS.companionConfig]);
    const compRaw = compResult[STORAGE_KEYS.companionConfig] as
      Partial<CompanionConfig> | undefined;
    if (compRaw) {
      await storage.set({
        [STORAGE_KEYS.companionConfig]: {
          ...DEFAULT_COMPANION_CONFIG,
          ...compRaw,
          port: next.companionPort,
        },
      });
    }
  }

  return next;
}

export async function resetSettings(storage: StoragePort): Promise<StudioSettings> {
  await storage.set({ [STORAGE_KEYS.settings]: DEFAULT_SETTINGS });
  await writeToolbarUiState(storage, { moreExpanded: DEFAULT_SETTINGS.defaultExpandedMore });
  const compResult = await storage.get([STORAGE_KEYS.companionConfig]);
  const compRaw = compResult[STORAGE_KEYS.companionConfig] as Partial<CompanionConfig> | undefined;
  if (compRaw) {
    await storage.set({
      [STORAGE_KEYS.companionConfig]: {
        ...DEFAULT_COMPANION_CONFIG,
        ...compRaw,
        port: DEFAULT_SETTINGS.companionPort,
      },
    });
  }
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

export function normalizeCompanionToken(raw: string): string {
  return raw
    .trim()
    .replace(/^Bearer\s+/i, '')
    .trim()
    .replace(/^["']+/, '')
    .replace(/["',;]+$/, '')
    .trim();
}

export async function readCompanionConfig(storage: StoragePort): Promise<CompanionConfig> {
  const result = await storage.get([STORAGE_KEYS.companionConfig]);
  const raw = result[STORAGE_KEYS.companionConfig] as Partial<CompanionConfig> | undefined;
  const settings = await readSettings(storage);
  const port =
    typeof raw?.port === 'number' &&
    Number.isInteger(raw.port) &&
    raw.port >= 1024 &&
    raw.port <= 65535
      ? raw.port
      : settings.companionPort;
  return {
    port,
    token: typeof raw?.token === 'string' ? normalizeCompanionToken(raw.token) : '',
    outputDir: typeof raw?.outputDir === 'string' ? raw.outputDir.trim() : '',
    allowPrivateNetworks: Boolean(raw?.allowPrivateNetworks),
  };
}

export async function writeCompanionConfig(
  storage: StoragePort,
  patch: Partial<CompanionConfig>,
): Promise<CompanionConfig> {
  const current = await readCompanionConfig(storage);
  const port =
    typeof patch.port === 'number' &&
    Number.isInteger(patch.port) &&
    patch.port >= 1024 &&
    patch.port <= 65535
      ? patch.port
      : current.port;
  const next: CompanionConfig = {
    port,
    token: typeof patch.token === 'string' ? normalizeCompanionToken(patch.token) : current.token,
    outputDir: typeof patch.outputDir === 'string' ? patch.outputDir.trim() : current.outputDir,
    allowPrivateNetworks:
      typeof patch.allowPrivateNetworks === 'boolean'
        ? patch.allowPrivateNetworks
        : current.allowPrivateNetworks,
  };
  await storage.set({ [STORAGE_KEYS.companionConfig]: next });
  if (port !== current.port) {
    const currentSettings = await readSettings(storage);
    if (currentSettings.companionPort !== port) {
      const nextSettings = sanitizeSettings({ companionPort: port }, currentSettings);
      await storage.set({ [STORAGE_KEYS.settings]: nextSettings });
    }
  }
  return next;
}
