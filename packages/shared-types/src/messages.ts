import type { ThreeDRuntimeProbeResult } from './assets.js';
import type { StudioSettings, StudioStateSnapshot, ToolbarUiState } from './settings.js';

export type ErrorCode =
  | 'RESTRICTED_URL'
  | 'INVALID_MESSAGE'
  | 'NO_ACTIVE_TAB'
  | 'INJECTION_FAILED'
  | 'STORAGE_ERROR'
  | 'INTERNAL_ERROR';

export type ExtensionRequest =
  | { readonly type: 'SETTINGS_GET'; readonly requestId: string }
  | {
      readonly type: 'SETTINGS_SET';
      readonly requestId: string;
      readonly payload: Partial<StudioSettings>;
    }
  | { readonly type: 'SETTINGS_RESET'; readonly requestId: string }
  | { readonly type: 'TOOLBAR_STATE_GET'; readonly requestId: string }
  | {
      readonly type: 'TOOLBAR_STATE_SET';
      readonly requestId: string;
      readonly payload: Partial<ToolbarUiState>;
    }
  | { readonly type: 'STUDIO_SNAPSHOT_GET'; readonly requestId: string }
  | { readonly type: 'DETECT_3D_RUNTIME'; readonly requestId: string };

export type { ThreeDRuntimeProbeResult };

export interface ExtensionError {
  readonly code: ErrorCode;
  readonly message: string;
}

export type ExtensionResponse<T = unknown> =
  | { readonly ok: true; readonly requestId: string; readonly data: T }
  | { readonly ok: false; readonly requestId: string; readonly error: ExtensionError };

export type ContentCommand =
  | { readonly type: 'WIS_PING' }
  | { readonly type: 'WIS_TOGGLE_TOOLBAR'; readonly snapshot: StudioStateSnapshot }
  | { readonly type: 'WIS_OPEN_TOOLBAR'; readonly snapshot: StudioStateSnapshot }
  | { readonly type: 'WIS_CLOSE_TOOLBAR' };

export interface ContentPingAck {
  readonly ok: true;
  readonly mounted: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isExtensionRequest(value: unknown): value is ExtensionRequest {
  if (!isRecord(value)) return false;
  if (typeof value.type !== 'string' || typeof value.requestId !== 'string') return false;

  switch (value.type) {
    case 'SETTINGS_GET':
    case 'SETTINGS_RESET':
    case 'TOOLBAR_STATE_GET':
    case 'STUDIO_SNAPSHOT_GET':
    case 'DETECT_3D_RUNTIME':
      return true;
    case 'SETTINGS_SET':
    case 'TOOLBAR_STATE_SET':
      return isRecord(value.payload);
    default:
      return false;
  }
}

export function isContentCommand(value: unknown): value is ContentCommand {
  if (!isRecord(value) || typeof value.type !== 'string') return false;
  switch (value.type) {
    case 'WIS_PING':
    case 'WIS_CLOSE_TOOLBAR':
      return true;
    case 'WIS_TOGGLE_TOOLBAR':
    case 'WIS_OPEN_TOOLBAR':
      return isRecord(value.snapshot);
    default:
      return false;
  }
}
