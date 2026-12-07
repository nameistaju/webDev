import type {
  ExtensionRequest,
  ExtensionResponse,
  StudioSettings,
  ThreeDRuntimeProbeResult,
  ToolbarUiState,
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
  };
}
