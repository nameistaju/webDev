import {
  isExtensionRequest,
  type CaptureImageFormat,
  type ContentCommand,
  type ContentPingAck,
  type DisplayWorkArea,
  type ExtensionResponse,
  type StudioSettings,
  type StudioStateSnapshot,
  type ThreeDRuntimeProbeResult,
  type ToolbarUiState,
  type WindowBoundsInfo,
} from '@wis/shared-types';
import {
  BUNDLED_DESIGN_MD_INDEX,
  createErrorResponse,
  createSuccessResponse,
  isRestrictedBrowserUrl,
  matchDesignMdReferences,
  searchDesignMdIndex,
  toErrorMessage,
} from '@wis/shared-utils';
import type { AssetStorePort } from './asset-store.js';
import type { CaptureStorePort } from './capture-store.js';
import { CompanionHttpError, type CompanionClientPort } from './companion-client.js';
import {
  readCompanionConfig,
  readResponsivePresets,
  readSettings,
  readStudioSnapshot,
  readToolbarUiState,
  resetSettings,
  writeCompanionConfig,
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
  readonly assetStore?: AssetStorePort;
  readonly companionClient?: CompanionClientPort;
  queryActiveTab(): Promise<TabInfo | undefined>;
  sendTabCommand(tabId: number, command: ContentCommand): Promise<ContentPingAck | void>;
  injectContentScript(tabId: number): Promise<void>;
  setTabWarningBadge(tabId: number, title: string): Promise<void>;
  clearTabBadge(tabId: number): Promise<void>;
  probe3DRuntime(tabId: number): Promise<ThreeDRuntimeProbeResult | null>;
  loadA11yEngine?(tabId: number): Promise<{ readonly loaded: boolean; readonly note?: string }>;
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
    options?: {
      readonly left?: number;
      readonly top?: number;
      readonly displayWorkArea?: DisplayWorkArea;
    },
  ): Promise<WindowBoundsInfo>;
  checkCompanionPermission?(): Promise<boolean>;
  requestCompanionPermission?(): Promise<boolean>;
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
    let lastSendError: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await adapter.sendTabCommand(tab.id, { type: 'WIS_OPEN_TOOLBAR', snapshot });
        return { action: 'injected' };
      } catch (sendErr) {
        lastSendError = sendErr;
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 60));
        }
      }
    }
    throw lastSendError;
  } catch (error) {
    const rawMsg = toErrorMessage(error);
    const isFileUrl = Boolean(tab.url?.trim().toLowerCase().startsWith('file://'));
    const tooltip = isFileUrl
      ? 'Enable "Allow access to file URLs" for Web Inspector Studio in chrome://extensions.'
      : `Injection failed: ${rawMsg}`;
    await adapter.setTabWarningBadge(tab.id, tooltip);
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
      case 'A11Y_ENGINE_LOAD': {
        if (!adapter.loadA11yEngine) {
          return createSuccessResponse(rawMessage.requestId, {
            loaded: false,
            note: 'Lazy script injection adapter unavailable in current context.',
          });
        }
        let targetTabId = senderTabId;
        if (typeof targetTabId !== 'number') {
          const activeTab = await adapter.queryActiveTab();
          targetTabId = activeTab?.id;
        }
        if (typeof targetTabId !== 'number') {
          return createSuccessResponse(rawMessage.requestId, {
            loaded: false,
            note: 'Unable to resolve active tab for Accessibility engine injection.',
          });
        }
        try {
          const res = await adapter.loadA11yEngine(targetTabId);
          return createSuccessResponse(rawMessage.requestId, res);
        } catch (err) {
          return createSuccessResponse(rawMessage.requestId, {
            loaded: false,
            note: toErrorMessage(err),
          });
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
        try {
          const bounds = await adapter.getWindowBounds(senderTabId);
          return createSuccessResponse(rawMessage.requestId, bounds);
        } catch (err) {
          return createErrorResponse(
            rawMessage.requestId,
            'WINDOW_BOUNDS_ERROR',
            toErrorMessage(err),
          );
        }
      }
      case 'WINDOW_BOUNDS_SET': {
        if (!adapter.setWindowBounds) {
          return createErrorResponse(
            rawMessage.requestId,
            'INTERNAL_ERROR',
            'Window resizing unavailable in current context',
          );
        }
        try {
          const width = Math.max(240, Math.min(3840, Math.round(rawMessage.payload.width)));
          const height = Math.max(240, Math.min(2400, Math.round(rawMessage.payload.height)));
          const boundsOptions = {
            ...(typeof rawMessage.payload.left === 'number' &&
            Number.isFinite(rawMessage.payload.left)
              ? { left: Math.round(rawMessage.payload.left) }
              : {}),
            ...(typeof rawMessage.payload.top === 'number' &&
            Number.isFinite(rawMessage.payload.top)
              ? { top: Math.round(rawMessage.payload.top) }
              : {}),
            ...(rawMessage.payload.displayWorkArea
              ? { displayWorkArea: rawMessage.payload.displayWorkArea }
              : {}),
          };
          const bounds = await adapter.setWindowBounds(senderTabId, width, height, boundsOptions);
          return createSuccessResponse(rawMessage.requestId, bounds);
        } catch (err) {
          return createErrorResponse(
            rawMessage.requestId,
            'WINDOW_BOUNDS_ERROR',
            toErrorMessage(err),
          );
        }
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
            msg.toLowerCase().includes('limit') ||
              msg.toLowerCase().includes('budget') ||
              msg.toLowerCase().includes('quota')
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
      case 'ASSET_LIBRARY_LIST': {
        if (!adapter.assetStore) {
          return createErrorResponse(
            rawMessage.requestId,
            'STORAGE_ERROR',
            'Asset Library IndexedDB store is unavailable',
          );
        }
        return createSuccessResponse(rawMessage.requestId, await adapter.assetStore.list());
      }
      case 'ASSET_LIBRARY_CREATE_COLLECTION': {
        if (!adapter.assetStore) {
          return createErrorResponse(
            rawMessage.requestId,
            'STORAGE_ERROR',
            'Asset Library IndexedDB store is unavailable',
          );
        }
        try {
          return createSuccessResponse(
            rawMessage.requestId,
            await adapter.assetStore.createCollection(rawMessage.payload.name),
          );
        } catch (error) {
          const msg = toErrorMessage(error);
          return createErrorResponse(
            rawMessage.requestId,
            msg.toLowerCase().includes('limit') || msg.toLowerCase().includes('quota')
              ? 'QUOTA_EXCEEDED'
              : 'STORAGE_ERROR',
            msg,
          );
        }
      }
      case 'ASSET_LIBRARY_RENAME_COLLECTION': {
        if (!adapter.assetStore) {
          return createErrorResponse(
            rawMessage.requestId,
            'STORAGE_ERROR',
            'Asset Library IndexedDB store is unavailable',
          );
        }
        return createSuccessResponse(
          rawMessage.requestId,
          await adapter.assetStore.renameCollection(rawMessage.payload.id, rawMessage.payload.name),
        );
      }
      case 'ASSET_LIBRARY_DELETE_COLLECTION': {
        if (!adapter.assetStore) {
          return createErrorResponse(
            rawMessage.requestId,
            'STORAGE_ERROR',
            'Asset Library IndexedDB store is unavailable',
          );
        }
        return createSuccessResponse(
          rawMessage.requestId,
          await adapter.assetStore.deleteCollection(rawMessage.payload.id),
        );
      }
      case 'ASSET_LIBRARY_ADD_TO_COLLECTION': {
        if (!adapter.assetStore) {
          return createErrorResponse(
            rawMessage.requestId,
            'STORAGE_ERROR',
            'Asset Library IndexedDB store is unavailable',
          );
        }
        try {
          return createSuccessResponse(
            rawMessage.requestId,
            await adapter.assetStore.addToCollection(
              rawMessage.payload.collectionId,
              rawMessage.payload.records,
            ),
          );
        } catch (error) {
          const msg = toErrorMessage(error);
          return createErrorResponse(
            rawMessage.requestId,
            msg.toLowerCase().includes('limit') ||
              msg.toLowerCase().includes('budget') ||
              msg.toLowerCase().includes('quota')
              ? 'QUOTA_EXCEEDED'
              : 'STORAGE_ERROR',
            msg,
          );
        }
      }
      case 'ASSET_LIBRARY_REMOVE_FROM_COLLECTION': {
        if (!adapter.assetStore) {
          return createErrorResponse(
            rawMessage.requestId,
            'STORAGE_ERROR',
            'Asset Library IndexedDB store is unavailable',
          );
        }
        return createSuccessResponse(
          rawMessage.requestId,
          await adapter.assetStore.removeFromCollection(
            rawMessage.payload.collectionId,
            rawMessage.payload.assetId,
          ),
        );
      }
      case 'ASSET_LIBRARY_DELETE_RECORD': {
        if (!adapter.assetStore) {
          return createErrorResponse(
            rawMessage.requestId,
            'STORAGE_ERROR',
            'Asset Library IndexedDB store is unavailable',
          );
        }
        return createSuccessResponse(
          rawMessage.requestId,
          await adapter.assetStore.deleteAssetRecord(rawMessage.payload.assetId),
        );
      }
      case 'ASSET_LIBRARY_CLEAR_CACHE': {
        if (!adapter.assetStore) {
          return createErrorResponse(
            rawMessage.requestId,
            'STORAGE_ERROR',
            'Asset Library IndexedDB store is unavailable',
          );
        }
        return createSuccessResponse(
          rawMessage.requestId,
          await adapter.assetStore.clearPreviewCache(),
        );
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
            msg.toLowerCase().includes('limit') ||
              msg.toLowerCase().includes('budget') ||
              msg.toLowerCase().includes('quota')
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
      case 'COMPANION_PERMISSION_CHECK': {
        const granted = adapter.checkCompanionPermission
          ? await adapter.checkCompanionPermission()
          : false;
        return createSuccessResponse(rawMessage.requestId, { granted });
      }
      case 'COMPANION_PERMISSION_REQUEST': {
        const granted = adapter.requestCompanionPermission
          ? await adapter.requestCompanionPermission()
          : false;
        if (!granted) {
          return createErrorResponse(
            rawMessage.requestId,
            'PERMISSION_DENIED',
            'Permission for http://127.0.0.1/* was declined.',
          );
        }
        return createSuccessResponse(rawMessage.requestId, { granted: true });
      }
      case 'COMPANION_CONFIG_GET': {
        const config = await readCompanionConfig(adapter.storage);
        return createSuccessResponse(rawMessage.requestId, config);
      }
      case 'COMPANION_CONFIG_SET': {
        const config = await writeCompanionConfig(adapter.storage, rawMessage.payload);
        return createSuccessResponse(rawMessage.requestId, config);
      }
      case 'DESIGN_MD_SEARCH': {
        return createSuccessResponse(rawMessage.requestId, {
          entries: searchDesignMdIndex(BUNDLED_DESIGN_MD_INDEX, rawMessage.payload),
          sourceMode: 'bundled-offline-index',
        });
      }
      case 'DESIGN_MD_MATCH': {
        return createSuccessResponse(rawMessage.requestId, {
          matches: matchDesignMdReferences(rawMessage.payload, BUNDLED_DESIGN_MD_INDEX),
        });
      }
      case 'COMPANION_HEALTH':
      case 'CLONE_DISCOVER':
      case 'CLONE_JOB_START':
      case 'CLONE_JOB_STATUS':
      case 'CLONE_JOB_CANCEL':
      case 'CLONE_JOB_CANCEL_PAGE':
      case 'CLONE_JOB_RETRY_FAILED':
      case 'CLONE_JOB_DOWNLOAD_ZIP':
      case 'COMPANION_CAPTURE':
      case 'INTELLIGENCE_SNAPSHOT_PUBLISH':
      case 'AI_ROUTER_STATUS_GET':
      case 'AI_ROUTER_PREFS_SET':
      case 'AI_INTERPRET_RUN':
      case 'AI_COLAB_CONFIG_SET':
      case 'AI_COLAB_TEST_CONNECTION':
      case 'AI_COLAB_CLEAR':
      case 'AI_GEMINI_CONFIG_SET':
      case 'AI_GEMINI_TEST_CONNECTION':
      case 'AI_GEMINI_CLEAR':
      case 'DESIGN_MD_GET_REFERENCE': {
        if (!adapter.companionClient) {
          return createErrorResponse(
            rawMessage.requestId,
            'COMPANION_UNAVAILABLE',
            'Companion HTTP client is unavailable in this environment.',
          );
        }
        const config = await readCompanionConfig(adapter.storage);
        try {
          switch (rawMessage.type) {
            case 'COMPANION_HEALTH':
              return createSuccessResponse(
                rawMessage.requestId,
                await adapter.companionClient.health(config),
              );
            case 'CLONE_DISCOVER':
              return createSuccessResponse(
                rawMessage.requestId,
                await adapter.companionClient.discover(config, {
                  ...rawMessage.payload,
                  allowPrivateNetworks: Boolean(
                    rawMessage.payload.allowPrivateNetworks ?? config.allowPrivateNetworks,
                  ),
                }),
              );
            case 'CLONE_JOB_START':
              return createSuccessResponse(
                rawMessage.requestId,
                await adapter.companionClient.startJob(config, {
                  ...rawMessage.payload,
                  ...(rawMessage.payload.outputDir === undefined && config.outputDir
                    ? { outputDir: config.outputDir }
                    : {}),
                  allowPrivateNetworks: Boolean(
                    rawMessage.payload.allowPrivateNetworks ?? config.allowPrivateNetworks,
                  ),
                }),
              );
            case 'CLONE_JOB_STATUS':
              return createSuccessResponse(
                rawMessage.requestId,
                await adapter.companionClient.getJobStatus(config, rawMessage.payload.jobId),
              );
            case 'CLONE_JOB_CANCEL':
              return createSuccessResponse(
                rawMessage.requestId,
                await adapter.companionClient.cancelJob(config, rawMessage.payload.jobId),
              );
            case 'CLONE_JOB_CANCEL_PAGE':
              return createSuccessResponse(
                rawMessage.requestId,
                await adapter.companionClient.cancelJobPage(config, rawMessage.payload.jobId),
              );
            case 'CLONE_JOB_RETRY_FAILED':
              return createSuccessResponse(
                rawMessage.requestId,
                await adapter.companionClient.retryFailedPages(config, rawMessage.payload.jobId),
              );
            case 'CLONE_JOB_DOWNLOAD_ZIP':
              return createSuccessResponse(
                rawMessage.requestId,
                await adapter.companionClient.downloadJobZipBase64(
                  config,
                  rawMessage.payload.jobId,
                ),
              );
            case 'COMPANION_CAPTURE':
              if (!adapter.companionClient.capture) {
                return createErrorResponse(
                  rawMessage.requestId,
                  'CAPTURE_FAILED',
                  'Companion high-resolution screenshot endpoint unavailable.',
                );
              }
              return createSuccessResponse(
                rawMessage.requestId,
                await adapter.companionClient.capture(config, {
                  ...rawMessage.payload,
                  allowPrivateNetworks: Boolean(
                    rawMessage.payload.allowPrivateNetworks ?? config.allowPrivateNetworks,
                  ),
                }),
              );
            case 'INTELLIGENCE_SNAPSHOT_PUBLISH':
              if (!adapter.companionClient.publishIntelligence) {
                return createErrorResponse(
                  rawMessage.requestId,
                  'COMPANION_UNAVAILABLE',
                  'Companion intelligence endpoint unavailable.',
                );
              }
              return createSuccessResponse(
                rawMessage.requestId,
                await adapter.companionClient.publishIntelligence(
                  config,
                  rawMessage.payload.snapshot,
                ),
              );
            case 'AI_ROUTER_STATUS_GET':
              if (!adapter.companionClient.getAiStatus) {
                return createErrorResponse(
                  rawMessage.requestId,
                  'COMPANION_UNAVAILABLE',
                  'Companion AI router unavailable.',
                );
              }
              return createSuccessResponse(
                rawMessage.requestId,
                await adapter.companionClient.getAiStatus(config),
              );
            case 'AI_ROUTER_PREFS_SET':
              if (!adapter.companionClient.setAiPrefs) {
                return createErrorResponse(
                  rawMessage.requestId,
                  'COMPANION_UNAVAILABLE',
                  'Companion AI preferences endpoint unavailable.',
                );
              }
              return createSuccessResponse(
                rawMessage.requestId,
                await adapter.companionClient.setAiPrefs(config, rawMessage.payload),
              );
            case 'AI_INTERPRET_RUN':
              if (!adapter.companionClient.interpretAi) {
                return createErrorResponse(
                  rawMessage.requestId,
                  'COMPANION_UNAVAILABLE',
                  'Companion AI interpreter unavailable.',
                );
              }
              return createSuccessResponse(
                rawMessage.requestId,
                await adapter.companionClient.interpretAi(config, rawMessage.payload),
              );
            case 'AI_COLAB_CONFIG_SET':
              if (!adapter.companionClient.setColabConfig) {
                return createErrorResponse(
                  rawMessage.requestId,
                  'COMPANION_UNAVAILABLE',
                  'Companion Colab configuration endpoint unavailable.',
                );
              }
              return createSuccessResponse(
                rawMessage.requestId,
                await adapter.companionClient.setColabConfig(config, rawMessage.payload),
              );
            case 'AI_COLAB_TEST_CONNECTION':
              if (!adapter.companionClient.testColabConnection) {
                return createErrorResponse(
                  rawMessage.requestId,
                  'COMPANION_UNAVAILABLE',
                  'Companion Colab health test endpoint unavailable.',
                );
              }
              return createSuccessResponse(
                rawMessage.requestId,
                await adapter.companionClient.testColabConnection(config),
              );
            case 'AI_COLAB_CLEAR':
              if (!adapter.companionClient.clearColabConfig) {
                return createErrorResponse(
                  rawMessage.requestId,
                  'COMPANION_UNAVAILABLE',
                  'Companion Colab credential clear endpoint unavailable.',
                );
              }
              return createSuccessResponse(
                rawMessage.requestId,
                await adapter.companionClient.clearColabConfig(config),
              );
            case 'AI_GEMINI_CONFIG_SET':
              if (!adapter.companionClient.setGeminiConfig) {
                return createErrorResponse(
                  rawMessage.requestId,
                  'COMPANION_UNAVAILABLE',
                  'Companion Gemini configuration endpoint unavailable.',
                );
              }
              return createSuccessResponse(
                rawMessage.requestId,
                await adapter.companionClient.setGeminiConfig(config, rawMessage.payload),
              );
            case 'AI_GEMINI_TEST_CONNECTION':
              if (!adapter.companionClient.testGeminiConnection) {
                return createErrorResponse(
                  rawMessage.requestId,
                  'COMPANION_UNAVAILABLE',
                  'Companion Gemini connection test endpoint unavailable.',
                );
              }
              return createSuccessResponse(
                rawMessage.requestId,
                await adapter.companionClient.testGeminiConnection(config),
              );
            case 'AI_GEMINI_CLEAR':
              if (!adapter.companionClient.clearGeminiConfig) {
                return createErrorResponse(
                  rawMessage.requestId,
                  'COMPANION_UNAVAILABLE',
                  'Companion Gemini key clear endpoint unavailable.',
                );
              }
              return createSuccessResponse(
                rawMessage.requestId,
                await adapter.companionClient.clearGeminiConfig(config),
              );
            case 'DESIGN_MD_GET_REFERENCE':
              if (!adapter.companionClient.getDesignMdReference) {
                return createErrorResponse(
                  rawMessage.requestId,
                  'COMPANION_UNAVAILABLE',
                  'Companion design-md reference endpoint unavailable.',
                );
              }
              return createSuccessResponse(
                rawMessage.requestId,
                await adapter.companionClient.getDesignMdReference(
                  config,
                  rawMessage.payload.id,
                  rawMessage.payload.allowNetworkFetch,
                ),
              );
          }
        } catch (err) {
          if (err instanceof CompanionHttpError) {
            return createErrorResponse(rawMessage.requestId, err.code, err.message);
          }
          return createErrorResponse(rawMessage.requestId, 'CLONE_FAILED', toErrorMessage(err));
        }
      }
    }
  } catch (error) {
    return createErrorResponse(rawMessage.requestId, 'STORAGE_ERROR', toErrorMessage(error));
  }
}
