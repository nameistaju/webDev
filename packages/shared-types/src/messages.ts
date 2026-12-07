import type { ThreeDRuntimeProbeResult } from './assets.js';
import type {
  CaptureImageFormat,
  CaptureStorageQuotaInfo,
  ResponsivePreset,
  StoredCaptureRecord,
  StoredCaptureSummary,
  StoredComparisonRecord,
  WindowBoundsInfo,
} from './capture.js';
import type { StudioSettings, StudioStateSnapshot, ToolbarUiState } from './settings.js';

export type ErrorCode =
  | 'RESTRICTED_URL'
  | 'INVALID_MESSAGE'
  | 'NO_ACTIVE_TAB'
  | 'INJECTION_FAILED'
  | 'CAPTURE_FAILED'
  | 'QUOTA_EXCEEDED'
  | 'STORAGE_ERROR'
  | 'INTERNAL_ERROR';

export interface CaptureVisibleTabPayload {
  readonly format?: CaptureImageFormat;
  readonly quality?: number;
}

export interface CaptureVisibleTabResult {
  readonly dataUrl: string;
}

export interface CaptureStorageListResult {
  readonly captures: readonly StoredCaptureSummary[];
  readonly comparisons: readonly StoredComparisonRecord[];
  readonly quota: CaptureStorageQuotaInfo;
}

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
  | { readonly type: 'DETECT_3D_RUNTIME'; readonly requestId: string }
  | {
      readonly type: 'CAPTURE_VISIBLE_TAB';
      readonly requestId: string;
      readonly payload?: CaptureVisibleTabPayload;
    }
  | { readonly type: 'WINDOW_BOUNDS_GET'; readonly requestId: string }
  | {
      readonly type: 'WINDOW_BOUNDS_SET';
      readonly requestId: string;
      readonly payload: { readonly width: number; readonly height: number };
    }
  | { readonly type: 'CAPTURE_STORAGE_LIST'; readonly requestId: string }
  | {
      readonly type: 'CAPTURE_STORAGE_GET';
      readonly requestId: string;
      readonly payload: { readonly id: string };
    }
  | {
      readonly type: 'CAPTURE_STORAGE_SAVE';
      readonly requestId: string;
      readonly payload: { readonly record: StoredCaptureRecord };
    }
  | {
      readonly type: 'CAPTURE_STORAGE_RENAME';
      readonly requestId: string;
      readonly payload: { readonly id: string; readonly label: string };
    }
  | {
      readonly type: 'CAPTURE_STORAGE_DELETE';
      readonly requestId: string;
      readonly payload: { readonly id: string };
    }
  | {
      readonly type: 'COMPARISON_STORAGE_SAVE';
      readonly requestId: string;
      readonly payload: { readonly record: StoredComparisonRecord };
    }
  | {
      readonly type: 'COMPARISON_STORAGE_DELETE';
      readonly requestId: string;
      readonly payload: { readonly id: string };
    }
  | { readonly type: 'RESPONSIVE_PRESETS_GET'; readonly requestId: string }
  | {
      readonly type: 'RESPONSIVE_PRESETS_SET';
      readonly requestId: string;
      readonly payload: { readonly presets: readonly ResponsivePreset[] };
    };

export type { ThreeDRuntimeProbeResult, WindowBoundsInfo };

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
    case 'WINDOW_BOUNDS_GET':
    case 'CAPTURE_STORAGE_LIST':
    case 'RESPONSIVE_PRESETS_GET':
      return true;
    case 'CAPTURE_VISIBLE_TAB':
      return value.payload === undefined || isRecord(value.payload);
    case 'SETTINGS_SET':
    case 'TOOLBAR_STATE_SET':
    case 'WINDOW_BOUNDS_SET':
    case 'CAPTURE_STORAGE_GET':
    case 'CAPTURE_STORAGE_SAVE':
    case 'CAPTURE_STORAGE_RENAME':
    case 'CAPTURE_STORAGE_DELETE':
    case 'COMPARISON_STORAGE_SAVE':
    case 'COMPARISON_STORAGE_DELETE':
    case 'RESPONSIVE_PRESETS_SET':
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
