import type {
  CaptureStorageListResult,
  CaptureStorageQuotaInfo,
  CaptureVisibleTabPayload,
  CaptureVisibleTabResult,
  ExtensionRequest,
  ExtensionResponse,
  ResponsivePreset,
  StoredCaptureRecord,
  StoredCaptureSummary,
  StoredComparisonRecord,
  StudioSettings,
  ThreeDRuntimeProbeResult,
  ToolbarUiState,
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
    setWindowBounds(width: number, height: number): Promise<WindowBoundsInfo> {
      return sendRequest<WindowBoundsInfo>({
        type: 'WINDOW_BOUNDS_SET',
        requestId: nextRequestId(),
        payload: { width, height },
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
  };
}
