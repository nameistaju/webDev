import {
  isExtensionRequest,
  type CaptureImageFormat,
  type ContentCommand,
  type ContentPingAck,
  type ExtensionResponse,
  type StudioSettings,
  type StudioStateSnapshot,
  type ThreeDRuntimeProbeResult,
  type ToolbarUiState,
  type WindowBoundsInfo,
} from '@wis/shared-types';
import {
  createErrorResponse,
  createSuccessResponse,
  isRestrictedBrowserUrl,
  toErrorMessage,
} from '@wis/shared-utils';
import type { CaptureStorePort } from './capture-store.js';
import {
  readResponsivePresets,
  readSettings,
  readStudioSnapshot,
  readToolbarUiState,
  resetSettings,
  writeResponsivePresets,
  writeSettings,
  writeToolbarUiState,
  type StoragePort,
} from './storage.js';

export interface TabInfo {
  readonly id?: number | undefined;
  readonly url?: string | undefined;
  readonly windowId?: number | undefined;
}

export interface BackgroundAdapter {
  readonly storage: StoragePort;
  readonly captureStore?: CaptureStorePort;
  queryActiveTab(): Promise<TabInfo | undefined>;
  sendTabCommand(tabId: number, command: ContentCommand): Promise<ContentPingAck | void>;
  injectContentScript(tabId: number): Promise<void>;
  setTabWarningBadge(tabId: number, title: string): Promise<void>;
  clearTabBadge(tabId: number): Promise<void>;
  probe3DRuntime(tabId: number): Promise<ThreeDRuntimeProbeResult | null>;
  captureVisibleTab?(
    tabId: number | undefined,
    format: CaptureImageFormat,
    quality?: number,
  ): Promise<string>;
  getWindowBounds?(tabId: number | undefined): Promise<WindowBoundsInfo>;
  setWindowBounds?(
    tabId: number | undefined,
    width: number,
    height: number,
  ): Promise<WindowBoundsInfo>;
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
  senderTabId?: number,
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
      case 'DETECT_3D_RUNTIME': {
        let targetTabId = senderTabId;
        if (typeof targetTabId !== 'number') {
          const activeTab = await adapter.queryActiveTab();
          targetTabId = activeTab?.id;
        }
        if (typeof targetTabId !== 'number') {
          return createSuccessResponse(rawMessage.requestId, null);
        }
        try {
          const probeResult = await adapter.probe3DRuntime(targetTabId);
          return createSuccessResponse(rawMessage.requestId, probeResult);
        } catch {
          return createSuccessResponse(rawMessage.requestId, null);
        }
      }
      case 'CAPTURE_VISIBLE_TAB': {
        if (!adapter.captureVisibleTab) {
          return createErrorResponse(
            rawMessage.requestId,
            'CAPTURE_FAILED',
            'Visible tab capture adapter unavailable in current context',
          );
        }
        try {
          const format: CaptureImageFormat = rawMessage.payload?.format === 'jpeg' ? 'jpeg' : 'png';
          const quality = rawMessage.payload?.quality;
          const dataUrl = await adapter.captureVisibleTab(senderTabId, format, quality);
          return createSuccessResponse(rawMessage.requestId, { dataUrl });
        } catch (error) {
          return createErrorResponse(rawMessage.requestId, 'CAPTURE_FAILED', toErrorMessage(error));
        }
      }
      case 'WINDOW_BOUNDS_GET': {
        if (!adapter.getWindowBounds) {
          return createErrorResponse(
            rawMessage.requestId,
            'INTERNAL_ERROR',
            'Window bounds inspection unavailable in current context',
          );
        }
        const bounds = await adapter.getWindowBounds(senderTabId);
        return createSuccessResponse(rawMessage.requestId, bounds);
      }
      case 'WINDOW_BOUNDS_SET': {
        if (!adapter.setWindowBounds) {
          return createErrorResponse(
            rawMessage.requestId,
            'INTERNAL_ERROR',
            'Window resizing unavailable in current context',
          );
        }
        const width = Math.max(240, Math.min(3840, Math.round(rawMessage.payload.width)));
        const height = Math.max(240, Math.min(2400, Math.round(rawMessage.payload.height)));
        const bounds = await adapter.setWindowBounds(senderTabId, width, height);
        return createSuccessResponse(rawMessage.requestId, bounds);
      }
      case 'CAPTURE_STORAGE_LIST': {
        if (!adapter.captureStore) {
          return createErrorResponse(
            rawMessage.requestId,
            'STORAGE_ERROR',
            'Local capture IndexedDB store is unavailable',
          );
        }
        const list = await adapter.captureStore.list();
        return createSuccessResponse(rawMessage.requestId, list);
      }
      case 'CAPTURE_STORAGE_GET': {
        if (!adapter.captureStore) {
          return createErrorResponse(
            rawMessage.requestId,
            'STORAGE_ERROR',
            'Local capture IndexedDB store is unavailable',
          );
        }
        const record = await adapter.captureStore.getCapture(rawMessage.payload.id);
        return createSuccessResponse(rawMessage.requestId, record);
      }
      case 'CAPTURE_STORAGE_SAVE': {
        if (!adapter.captureStore) {
          return createErrorResponse(
            rawMessage.requestId,
            'STORAGE_ERROR',
            'Local capture IndexedDB store is unavailable',
          );
        }
        try {
          const result = await adapter.captureStore.saveCapture(rawMessage.payload.record);
          return createSuccessResponse(rawMessage.requestId, result);
        } catch (error) {
          const msg = toErrorMessage(error);
          return createErrorResponse(
            rawMessage.requestId,
            msg.toLowerCase().includes('limit') || msg.toLowerCase().includes('budget')
              ? 'QUOTA_EXCEEDED'
              : 'STORAGE_ERROR',
            msg,
          );
        }
      }
      case 'CAPTURE_STORAGE_RENAME': {
        if (!adapter.captureStore) {
          return createErrorResponse(
            rawMessage.requestId,
            'STORAGE_ERROR',
            'Local capture IndexedDB store is unavailable',
          );
        }
        const res = await adapter.captureStore.renameCapture(
          rawMessage.payload.id,
          rawMessage.payload.label,
        );
        return createSuccessResponse(rawMessage.requestId, res);
      }
      case 'CAPTURE_STORAGE_DELETE': {
        if (!adapter.captureStore) {
          return createErrorResponse(
            rawMessage.requestId,
            'STORAGE_ERROR',
            'Local capture IndexedDB store is unavailable',
          );
        }
        const res = await adapter.captureStore.deleteCapture(rawMessage.payload.id);
        return createSuccessResponse(rawMessage.requestId, res);
      }
      case 'COMPARISON_STORAGE_SAVE': {
        if (!adapter.captureStore) {
          return createErrorResponse(
            rawMessage.requestId,
            'STORAGE_ERROR',
            'Local capture IndexedDB store is unavailable',
          );
        }
        try {
          const res = await adapter.captureStore.saveComparison(rawMessage.payload.record);
          return createSuccessResponse(rawMessage.requestId, res);
        } catch (error) {
          const msg = toErrorMessage(error);
          return createErrorResponse(
            rawMessage.requestId,
            msg.toLowerCase().includes('limit') || msg.toLowerCase().includes('budget')
              ? 'QUOTA_EXCEEDED'
              : 'STORAGE_ERROR',
            msg,
          );
        }
      }
      case 'COMPARISON_STORAGE_DELETE': {
        if (!adapter.captureStore) {
          return createErrorResponse(
            rawMessage.requestId,
            'STORAGE_ERROR',
            'Local capture IndexedDB store is unavailable',
          );
        }
        const res = await adapter.captureStore.deleteComparison(rawMessage.payload.id);
        return createSuccessResponse(rawMessage.requestId, res);
      }
      case 'RESPONSIVE_PRESETS_GET': {
        const presets = await readResponsivePresets(adapter.storage);
        return createSuccessResponse(rawMessage.requestId, presets);
      }
      case 'RESPONSIVE_PRESETS_SET': {
        const presets = await writeResponsivePresets(adapter.storage, rawMessage.payload.presets);
        return createSuccessResponse(rawMessage.requestId, presets);
      }
    }
  } catch (error) {
    return createErrorResponse(rawMessage.requestId, 'STORAGE_ERROR', toErrorMessage(error));
  }
}
