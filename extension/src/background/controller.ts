import {
  isExtensionRequest,
  type ContentCommand,
  type ContentPingAck,
  type ExtensionResponse,
  type StudioSettings,
  type StudioStateSnapshot,
  type ToolbarUiState,
} from '@wis/shared-types';
import {
  createErrorResponse,
  createSuccessResponse,
  isRestrictedBrowserUrl,
  toErrorMessage,
} from '@wis/shared-utils';
import {
  readSettings,
  readStudioSnapshot,
  readToolbarUiState,
  resetSettings,
  writeSettings,
  writeToolbarUiState,
  type StoragePort,
} from './storage.js';

export interface TabInfo {
  readonly id?: number | undefined;
  readonly url?: string | undefined;
}

export interface BackgroundAdapter {
  readonly storage: StoragePort;
  queryActiveTab(): Promise<TabInfo | undefined>;
  sendTabCommand(tabId: number, command: ContentCommand): Promise<ContentPingAck | void>;
  injectContentScript(tabId: number): Promise<void>;
  setTabWarningBadge(tabId: number, title: string): Promise<void>;
  clearTabBadge(tabId: number): Promise<void>;
}

export async function toggleToolbarOnTab(
  adapter: BackgroundAdapter,
  tab: TabInfo | undefined,
): Promise<{ action: 'toggled' | 'injected' | 'blocked'; reason?: string }> {
  if (!tab || typeof tab.id !== 'number') {
    return { action: 'blocked', reason: 'NO_ACTIVE_TAB' };
  }

  if (isRestrictedBrowserUrl(tab.url)) {
    await adapter.setTabWarningBadge(
      tab.id,
      'Web Inspector Studio cannot inspect internal browser or store pages.',
    );
    return { action: 'blocked', reason: 'RESTRICTED_URL' };
  }

  await adapter.clearTabBadge(tab.id);
  const snapshot: StudioStateSnapshot = await readStudioSnapshot(adapter.storage);

  let alreadyMounted: boolean;
  try {
    const ack = await adapter.sendTabCommand(tab.id, { type: 'WIS_PING' });
    alreadyMounted = Boolean(ack && ack.ok);
  } catch {
    alreadyMounted = false;
  }

  if (alreadyMounted) {
    await adapter.sendTabCommand(tab.id, { type: 'WIS_TOGGLE_TOOLBAR', snapshot });
    return { action: 'toggled' };
  }

  try {
    await adapter.injectContentScript(tab.id);
    await adapter.sendTabCommand(tab.id, { type: 'WIS_OPEN_TOOLBAR', snapshot });
    return { action: 'injected' };
  } catch (error) {
    await adapter.setTabWarningBadge(tab.id, `Injection failed: ${toErrorMessage(error)}`);
    return { action: 'blocked', reason: 'INJECTION_FAILED' };
  }
}

export async function handleExtensionMessage(
  adapter: BackgroundAdapter,
  rawMessage: unknown,
): Promise<ExtensionResponse> {
  if (!isExtensionRequest(rawMessage)) {
    const fallbackId =
      typeof rawMessage === 'object' &&
      rawMessage !== null &&
      'requestId' in rawMessage &&
      typeof (rawMessage as { requestId?: unknown }).requestId === 'string'
        ? (rawMessage as { requestId: string }).requestId
        : 'unknown';
    return createErrorResponse(fallbackId, 'INVALID_MESSAGE', 'Malformed extension request');
  }

  try {
    switch (rawMessage.type) {
      case 'SETTINGS_GET': {
        const settings: StudioSettings = await readSettings(adapter.storage);
        return createSuccessResponse(rawMessage.requestId, settings);
      }
      case 'SETTINGS_SET': {
        const settings = await writeSettings(adapter.storage, rawMessage.payload);
        return createSuccessResponse(rawMessage.requestId, settings);
      }
      case 'SETTINGS_RESET': {
        const settings = await resetSettings(adapter.storage);
        return createSuccessResponse(rawMessage.requestId, settings);
      }
      case 'TOOLBAR_STATE_GET': {
        const uiState: ToolbarUiState = await readToolbarUiState(adapter.storage);
        return createSuccessResponse(rawMessage.requestId, uiState);
      }
      case 'TOOLBAR_STATE_SET': {
        const uiState = await writeToolbarUiState(adapter.storage, rawMessage.payload);
        return createSuccessResponse(rawMessage.requestId, uiState);
      }
      case 'STUDIO_SNAPSHOT_GET': {
        const snapshot = await readStudioSnapshot(adapter.storage);
        return createSuccessResponse(rawMessage.requestId, snapshot);
      }
    }
  } catch (error) {
    return createErrorResponse(rawMessage.requestId, 'STORAGE_ERROR', toErrorMessage(error));
  }
}
