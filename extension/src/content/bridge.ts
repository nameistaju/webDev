import type {
  AiInterpretationRequest,
  AiInterpretationResult,
  AiRouterStatusResponse,
  AiRoutingPreferences,
  AssetLibraryStorageState,
  CaptureStorageListResult,
  CaptureStorageQuotaInfo,
  CaptureVisibleTabPayload,
  CaptureVisibleTabResult,
  CloneDiscoverRequest,
  CloneDiscoverResult,
  CloneJobSnapshot,
  CloneStartRequest,
  ColabConfigUpdateRequest,
  ColabRuntimeConfigStatus,
  ColabTestConnectionResult,
  CompanionCaptureRequest,
  CompanionCaptureResult,
  CompanionConfig,
  CompanionHealthInfo,
  DesignMdReferenceDoc,
  DisplayWorkArea,
  ExtensionRequest,
  ExtensionResponse,
  GeminiConfigUpdateRequest,
  GeminiRuntimeConfigStatus,
  GeminiTestConnectionResult,
  ResponsivePreset,
  StoredAssetRecord,
  StoredCaptureRecord,
  StoredCaptureSummary,
  StoredComparisonRecord,
  StudioSettings,
  ThreeDRuntimeProbeResult,
  ToolbarUiState,
  WebsiteIntelligencePackage,
  WindowBoundsInfo,
} from '@wis/shared-types';
import type { ToolbarBridge } from '../modules/toolbar/index.js';

function nextRequestId(): string {
  return crypto.randomUUID();
}

async function sendRequest<T>(request: ExtensionRequest): Promise<T> {
  const response = await chrome.runtime.sendMessage<ExtensionRequest, ExtensionResponse<T>>(
    request,
  );
  if (!response) {
    throw new Error('No response from extension background service worker');
  }
  if (!response.ok) {
    throw new Error(`${response.error.code}: ${response.error.message}`);
  }
  return response.data;
}

function readActiveDisplayWorkArea(): DisplayWorkArea | undefined {
  if (typeof window === 'undefined' || !window.screen) return undefined;
  const scr = window.screen as Screen & { availLeft?: number; availTop?: number };
  const width = Number(scr.availWidth);
  const height = Number(scr.availHeight);
  const left = Number.isFinite(scr.availLeft) ? Number(scr.availLeft) : 0;
  const top = Number.isFinite(scr.availTop) ? Number(scr.availTop) : 0;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 240 || height < 200) {
    return undefined;
  }
  return {
    left: Math.round(left),
    top: Math.round(top),
    width: Math.round(width),
    height: Math.round(height),
  };
}

export function createToolbarBridge(): ToolbarBridge {
  return {
    updateSettings(patch: Partial<StudioSettings>): Promise<StudioSettings> {
      return sendRequest<StudioSettings>({
        type: 'SETTINGS_SET',
        requestId: nextRequestId(),
        payload: patch,
      });
    },
    resetSettings(): Promise<StudioSettings> {
      return sendRequest<StudioSettings>({
        type: 'SETTINGS_RESET',
        requestId: nextRequestId(),
      });
    },
    updateUiState(patch: Partial<ToolbarUiState>): Promise<ToolbarUiState> {
      return sendRequest<ToolbarUiState>({
        type: 'TOOLBAR_STATE_SET',
        requestId: nextRequestId(),
        payload: patch,
      });
    },
    detect3DRuntime(): Promise<ThreeDRuntimeProbeResult | null> {
      return sendRequest<ThreeDRuntimeProbeResult | null>({
        type: 'DETECT_3D_RUNTIME',
        requestId: nextRequestId(),
      }).catch(() => null);
    },
    loadA11yEngine(): Promise<{ readonly loaded: boolean; readonly note?: string }> {
      return sendRequest<{ readonly loaded: boolean; readonly note?: string }>({
        type: 'A11Y_ENGINE_LOAD',
        requestId: nextRequestId(),
      }).catch((err) => ({
        loaded: false,
        note: err instanceof Error ? err.message : 'Unable to load lazy accessibility runner',
      }));
    },
    captureVisibleTab(payload?: CaptureVisibleTabPayload): Promise<string> {
      return sendRequest<CaptureVisibleTabResult>({
        type: 'CAPTURE_VISIBLE_TAB',
        requestId: nextRequestId(),
        ...(payload ? { payload } : {}),
      }).then((res) => res.dataUrl);
    },
    getWindowBounds(): Promise<WindowBoundsInfo> {
      return sendRequest<WindowBoundsInfo>({
        type: 'WINDOW_BOUNDS_GET',
        requestId: nextRequestId(),
      });
    },
    async openResponsiveFullTab(payload: {
      readonly url: string;
      readonly title: string;
      readonly html: string;
    }): Promise<void> {
      if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
        throw new Error('Extension runtime unavailable');
      }
      await chrome.runtime.sendMessage({
        type: 'WIS_OPEN_RESPONSIVE_TAB',
        ...payload,
      });
    },
    setWindowBounds(
      width: number,
      height: number,
      options?: { readonly left?: number; readonly top?: number },
    ): Promise<WindowBoundsInfo> {
      const displayWorkArea = readActiveDisplayWorkArea();
      return sendRequest<WindowBoundsInfo>({
        type: 'WINDOW_BOUNDS_SET',
        requestId: nextRequestId(),
        payload: {
          width,
          height,
          ...(options?.left !== undefined ? { left: options.left } : {}),
          ...(options?.top !== undefined ? { top: options.top } : {}),
          ...(displayWorkArea ? { displayWorkArea } : {}),
        },
      });
    },
    listCaptureStorage(): Promise<CaptureStorageListResult> {
      return sendRequest<CaptureStorageListResult>({
        type: 'CAPTURE_STORAGE_LIST',
        requestId: nextRequestId(),
      });
    },
    getCaptureRecord(id: string): Promise<StoredCaptureRecord | null> {
      return sendRequest<StoredCaptureRecord | null>({
        type: 'CAPTURE_STORAGE_GET',
        requestId: nextRequestId(),
        payload: { id },
      });
    },
    saveCaptureRecord(record: StoredCaptureRecord): Promise<{
      readonly saved: StoredCaptureSummary;
      readonly quota: CaptureStorageQuotaInfo;
    }> {
      return sendRequest({
        type: 'CAPTURE_STORAGE_SAVE',
        requestId: nextRequestId(),
        payload: { record },
      });
    },
    renameCaptureRecord(
      id: string,
      label: string,
    ): Promise<{
      readonly updated: StoredCaptureSummary | null;
    }> {
      return sendRequest({
        type: 'CAPTURE_STORAGE_RENAME',
        requestId: nextRequestId(),
        payload: { id, label },
      });
    },
    deleteCaptureRecord(id: string): Promise<{
      readonly deleted: boolean;
      readonly quota: CaptureStorageQuotaInfo;
    }> {
      return sendRequest({
        type: 'CAPTURE_STORAGE_DELETE',
        requestId: nextRequestId(),
        payload: { id },
      });
    },
    saveComparisonRecord(record: StoredComparisonRecord): Promise<{
      readonly saved: StoredComparisonRecord;
      readonly quota: CaptureStorageQuotaInfo;
    }> {
      return sendRequest({
        type: 'COMPARISON_STORAGE_SAVE',
        requestId: nextRequestId(),
        payload: { record },
      });
    },
    deleteComparisonRecord(id: string): Promise<{
      readonly deleted: boolean;
      readonly quota: CaptureStorageQuotaInfo;
    }> {
      return sendRequest({
        type: 'COMPARISON_STORAGE_DELETE',
        requestId: nextRequestId(),
        payload: { id },
      });
    },
    getResponsivePresets(): Promise<readonly ResponsivePreset[]> {
      return sendRequest<readonly ResponsivePreset[]>({
        type: 'RESPONSIVE_PRESETS_GET',
        requestId: nextRequestId(),
      });
    },
    setResponsivePresets(
      presets: readonly ResponsivePreset[],
    ): Promise<readonly ResponsivePreset[]> {
      return sendRequest<readonly ResponsivePreset[]>({
        type: 'RESPONSIVE_PRESETS_SET',
        requestId: nextRequestId(),
        payload: { presets },
      });
    },
    checkCompanionPermission(): Promise<{ readonly granted: boolean }> {
      return sendRequest<{ readonly granted: boolean }>({
        type: 'COMPANION_PERMISSION_CHECK',
        requestId: nextRequestId(),
      });
    },
    requestCompanionPermission(): Promise<{ readonly granted: boolean }> {
      return sendRequest<{ readonly granted: boolean }>({
        type: 'COMPANION_PERMISSION_REQUEST',
        requestId: nextRequestId(),
      });
    },
    getCompanionConfig(): Promise<CompanionConfig> {
      return sendRequest<CompanionConfig>({
        type: 'COMPANION_CONFIG_GET',
        requestId: nextRequestId(),
      });
    },
    setCompanionConfig(patch: Partial<CompanionConfig>): Promise<CompanionConfig> {
      return sendRequest<CompanionConfig>({
        type: 'COMPANION_CONFIG_SET',
        requestId: nextRequestId(),
        payload: patch,
      });
    },
    checkCompanionHealth(): Promise<CompanionHealthInfo> {
      return sendRequest<CompanionHealthInfo>({
        type: 'COMPANION_HEALTH',
        requestId: nextRequestId(),
      });
    },
    discoverClonePages(request: CloneDiscoverRequest): Promise<CloneDiscoverResult> {
      return sendRequest<CloneDiscoverResult>({
        type: 'CLONE_DISCOVER',
        requestId: nextRequestId(),
        payload: request,
      });
    },
    startCloneJob(request: CloneStartRequest): Promise<CloneJobSnapshot> {
      return sendRequest<CloneJobSnapshot>({
        type: 'CLONE_JOB_START',
        requestId: nextRequestId(),
        payload: request,
      });
    },
    getCloneJobStatus(jobId: string): Promise<CloneJobSnapshot> {
      return sendRequest<CloneJobSnapshot>({
        type: 'CLONE_JOB_STATUS',
        requestId: nextRequestId(),
        payload: { jobId },
      });
    },
    cancelCloneJob(jobId: string): Promise<CloneJobSnapshot> {
      return sendRequest<CloneJobSnapshot>({
        type: 'CLONE_JOB_CANCEL',
        requestId: nextRequestId(),
        payload: { jobId },
      });
    },
    cancelCloneJobPage(jobId: string): Promise<CloneJobSnapshot> {
      return sendRequest<CloneJobSnapshot>({
        type: 'CLONE_JOB_CANCEL_PAGE',
        requestId: nextRequestId(),
        payload: { jobId },
      });
    },
    retryCloneJobFailed(jobId: string): Promise<CloneJobSnapshot> {
      return sendRequest<CloneJobSnapshot>({
        type: 'CLONE_JOB_RETRY_FAILED',
        requestId: nextRequestId(),
        payload: { jobId },
      });
    },
    downloadCloneJobZipBase64(
      jobId: string,
    ): Promise<{ readonly filename: string; readonly base64: string }> {
      return sendRequest<{ readonly filename: string; readonly base64: string }>({
        type: 'CLONE_JOB_DOWNLOAD_ZIP',
        requestId: nextRequestId(),
        payload: { jobId },
      });
    },
    captureWithCompanion(request: CompanionCaptureRequest): Promise<CompanionCaptureResult> {
      return sendRequest<CompanionCaptureResult>({
        type: 'COMPANION_CAPTURE',
        requestId: nextRequestId(),
        payload: request,
      });
    },
    listAssetLibrary(): Promise<AssetLibraryStorageState> {
      return sendRequest<AssetLibraryStorageState>({
        type: 'ASSET_LIBRARY_LIST',
        requestId: nextRequestId(),
      });
    },
    createAssetCollection(name: string): Promise<AssetLibraryStorageState> {
      return sendRequest<AssetLibraryStorageState>({
        type: 'ASSET_LIBRARY_CREATE_COLLECTION',
        requestId: nextRequestId(),
        payload: { name },
      });
    },
    renameAssetCollection(id: string, name: string): Promise<AssetLibraryStorageState> {
      return sendRequest<AssetLibraryStorageState>({
        type: 'ASSET_LIBRARY_RENAME_COLLECTION',
        requestId: nextRequestId(),
        payload: { id, name },
      });
    },
    deleteAssetCollection(id: string): Promise<AssetLibraryStorageState> {
      return sendRequest<AssetLibraryStorageState>({
        type: 'ASSET_LIBRARY_DELETE_COLLECTION',
        requestId: nextRequestId(),
        payload: { id },
      });
    },
    addAssetsToCollection(
      collectionId: string,
      records: readonly StoredAssetRecord[],
    ): Promise<AssetLibraryStorageState> {
      return sendRequest<AssetLibraryStorageState>({
        type: 'ASSET_LIBRARY_ADD_TO_COLLECTION',
        requestId: nextRequestId(),
        payload: { collectionId, records },
      });
    },
    removeAssetFromCollection(
      collectionId: string,
      assetId: string,
    ): Promise<AssetLibraryStorageState> {
      return sendRequest<AssetLibraryStorageState>({
        type: 'ASSET_LIBRARY_REMOVE_FROM_COLLECTION',
        requestId: nextRequestId(),
        payload: { collectionId, assetId },
      });
    },
    deleteStoredAssetRecord(assetId: string): Promise<AssetLibraryStorageState> {
      return sendRequest<AssetLibraryStorageState>({
        type: 'ASSET_LIBRARY_DELETE_RECORD',
        requestId: nextRequestId(),
        payload: { assetId },
      });
    },
    clearAssetPreviewCache(): Promise<AssetLibraryStorageState> {
      return sendRequest<AssetLibraryStorageState>({
        type: 'ASSET_LIBRARY_CLEAR_CACHE',
        requestId: nextRequestId(),
      });
    },
    publishIntelligenceSnapshot(
      snapshot: WebsiteIntelligencePackage,
    ): Promise<{ readonly ok: boolean; readonly id: string; readonly snapshotDir: string }> {
      return sendRequest({
        type: 'INTELLIGENCE_SNAPSHOT_PUBLISH',
        requestId: nextRequestId(),
        payload: { snapshot },
      });
    },
    getAiRouterStatus(): Promise<AiRouterStatusResponse> {
      return sendRequest<AiRouterStatusResponse>({
        type: 'AI_ROUTER_STATUS_GET',
        requestId: nextRequestId(),
      });
    },
    setAiRouterPrefs(patch: Partial<AiRoutingPreferences>): Promise<AiRoutingPreferences> {
      return sendRequest<AiRoutingPreferences>({
        type: 'AI_ROUTER_PREFS_SET',
        requestId: nextRequestId(),
        payload: patch,
      });
    },
    interpretWithAi(request: AiInterpretationRequest): Promise<AiInterpretationResult> {
      return sendRequest<AiInterpretationResult>({
        type: 'AI_INTERPRET_RUN',
        requestId: nextRequestId(),
        payload: request,
      });
    },
    setColabConfig(patch: ColabConfigUpdateRequest): Promise<ColabRuntimeConfigStatus> {
      return sendRequest<ColabRuntimeConfigStatus>({
        type: 'AI_COLAB_CONFIG_SET',
        requestId: nextRequestId(),
        payload: patch,
      });
    },
    testColabConnection(): Promise<ColabTestConnectionResult> {
      return sendRequest<ColabTestConnectionResult>({
        type: 'AI_COLAB_TEST_CONNECTION',
        requestId: nextRequestId(),
      });
    },
    clearColabConfig(): Promise<ColabRuntimeConfigStatus> {
      return sendRequest<ColabRuntimeConfigStatus>({
        type: 'AI_COLAB_CLEAR',
        requestId: nextRequestId(),
      });
    },
    setGeminiConfig(patch: GeminiConfigUpdateRequest): Promise<GeminiRuntimeConfigStatus> {
      return sendRequest<GeminiRuntimeConfigStatus>({
        type: 'AI_GEMINI_CONFIG_SET',
        requestId: nextRequestId(),
        payload: patch,
      });
    },
    testGeminiConnection(): Promise<GeminiTestConnectionResult> {
      return sendRequest<GeminiTestConnectionResult>({
        type: 'AI_GEMINI_TEST_CONNECTION',
        requestId: nextRequestId(),
      });
    },
    clearGeminiConfig(): Promise<GeminiRuntimeConfigStatus> {
      return sendRequest<GeminiRuntimeConfigStatus>({
        type: 'AI_GEMINI_CLEAR',
        requestId: nextRequestId(),
      });
    },
    getDesignMdReference(id: string, allowNetworkFetch = true): Promise<DesignMdReferenceDoc> {
      return sendRequest<DesignMdReferenceDoc>({
        type: 'DESIGN_MD_GET_REFERENCE',
        requestId: nextRequestId(),
        payload: { id, allowNetworkFetch },
      });
    },
  };
}
