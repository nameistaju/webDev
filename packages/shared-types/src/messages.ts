import type {
  AssetLibraryStorageState,
  StoredAssetRecord,
  ThreeDRuntimeProbeResult,
} from './assets.js';
import type {
  CaptureImageFormat,
  CaptureStorageQuotaInfo,
  CompanionCaptureRequest,
  CompanionCaptureResult,
  DisplayWorkArea,
  ResponsivePreset,
  StoredCaptureRecord,
  StoredCaptureSummary,
  StoredComparisonRecord,
  WindowBoundsInfo,
} from './capture.js';
import type {
  CloneDiscoverRequest,
  CloneDiscoverResult,
  CloneJobSnapshot,
  CloneStartRequest,
  CompanionConfig,
  CompanionHealthInfo,
} from './cloning.js';
import type {
  AiInterpretationRequest,
  AiInterpretationResult,
  AiRouterStatusResponse,
  AiRoutingPreferences,
  ColabConfigUpdateRequest,
  ColabRuntimeConfigStatus,
  ColabTestConnectionResult,
  GeminiConfigUpdateRequest,
  GeminiRuntimeConfigStatus,
  GeminiTestConnectionResult,
  WebsiteIntelligencePackage,
} from './intelligence.js';
import type { DesignMdIndexEntry, DesignMdMatchResult, DesignMdReferenceDoc } from './phase13.js';
import type { StudioSettings, StudioStateSnapshot, ToolbarUiState } from './settings.js';

export type ErrorCode =
  | 'RESTRICTED_URL'
  | 'INVALID_MESSAGE'
  | 'NO_ACTIVE_TAB'
  | 'INJECTION_FAILED'
  | 'CAPTURE_FAILED'
  | 'QUOTA_EXCEEDED'
  | 'COMPANION_UNAVAILABLE'
  | 'COMPANION_AUTH_FAILED'
  | 'CLONE_FAILED'
  | 'PERMISSION_DENIED'
  | 'WINDOW_BOUNDS_ERROR'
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
  | { readonly type: 'A11Y_ENGINE_LOAD'; readonly requestId: string }
  | {
      readonly type: 'CAPTURE_VISIBLE_TAB';
      readonly requestId: string;
      readonly payload?: CaptureVisibleTabPayload;
    }
  | { readonly type: 'WINDOW_BOUNDS_GET'; readonly requestId: string }
  | {
      readonly type: 'WINDOW_BOUNDS_SET';
      readonly requestId: string;
      readonly payload: {
        readonly width: number;
        readonly height: number;
        readonly left?: number;
        readonly top?: number;
        readonly displayWorkArea?: DisplayWorkArea;
      };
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
    }
  | { readonly type: 'COMPANION_PERMISSION_CHECK'; readonly requestId: string }
  | { readonly type: 'COMPANION_PERMISSION_REQUEST'; readonly requestId: string }
  | { readonly type: 'COMPANION_CONFIG_GET'; readonly requestId: string }
  | {
      readonly type: 'COMPANION_CONFIG_SET';
      readonly requestId: string;
      readonly payload: Partial<CompanionConfig>;
    }
  | { readonly type: 'COMPANION_HEALTH'; readonly requestId: string }
  | {
      readonly type: 'CLONE_DISCOVER';
      readonly requestId: string;
      readonly payload: CloneDiscoverRequest;
    }
  | {
      readonly type: 'CLONE_JOB_START';
      readonly requestId: string;
      readonly payload: CloneStartRequest;
    }
  | {
      readonly type: 'CLONE_JOB_STATUS';
      readonly requestId: string;
      readonly payload: { readonly jobId: string };
    }
  | {
      readonly type: 'CLONE_JOB_CANCEL';
      readonly requestId: string;
      readonly payload: { readonly jobId: string };
    }
  | {
      readonly type: 'CLONE_JOB_CANCEL_PAGE';
      readonly requestId: string;
      readonly payload: { readonly jobId: string };
    }
  | {
      readonly type: 'CLONE_JOB_RETRY_FAILED';
      readonly requestId: string;
      readonly payload: { readonly jobId: string };
    }
  | {
      readonly type: 'CLONE_JOB_DOWNLOAD_ZIP';
      readonly requestId: string;
      readonly payload: { readonly jobId: string };
    }
  | {
      readonly type: 'COMPANION_CAPTURE';
      readonly requestId: string;
      readonly payload: CompanionCaptureRequest;
    }
  | { readonly type: 'ASSET_LIBRARY_LIST'; readonly requestId: string }
  | {
      readonly type: 'ASSET_LIBRARY_CREATE_COLLECTION';
      readonly requestId: string;
      readonly payload: { readonly name: string };
    }
  | {
      readonly type: 'ASSET_LIBRARY_RENAME_COLLECTION';
      readonly requestId: string;
      readonly payload: { readonly id: string; readonly name: string };
    }
  | {
      readonly type: 'ASSET_LIBRARY_DELETE_COLLECTION';
      readonly requestId: string;
      readonly payload: { readonly id: string };
    }
  | {
      readonly type: 'ASSET_LIBRARY_ADD_TO_COLLECTION';
      readonly requestId: string;
      readonly payload: {
        readonly collectionId: string;
        readonly records: readonly StoredAssetRecord[];
      };
    }
  | {
      readonly type: 'ASSET_LIBRARY_REMOVE_FROM_COLLECTION';
      readonly requestId: string;
      readonly payload: { readonly collectionId: string; readonly assetId: string };
    }
  | {
      readonly type: 'ASSET_LIBRARY_DELETE_RECORD';
      readonly requestId: string;
      readonly payload: { readonly assetId: string };
    }
  | { readonly type: 'ASSET_LIBRARY_CLEAR_CACHE'; readonly requestId: string }
  | {
      readonly type: 'INTELLIGENCE_SNAPSHOT_PUBLISH';
      readonly requestId: string;
      readonly payload: { readonly snapshot: WebsiteIntelligencePackage };
    }
  | { readonly type: 'AI_ROUTER_STATUS_GET'; readonly requestId: string }
  | {
      readonly type: 'AI_ROUTER_PREFS_SET';
      readonly requestId: string;
      readonly payload: Partial<AiRoutingPreferences>;
    }
  | {
      readonly type: 'AI_INTERPRET_RUN';
      readonly requestId: string;
      readonly payload: AiInterpretationRequest;
    }
  | {
      readonly type: 'AI_COLAB_CONFIG_SET';
      readonly requestId: string;
      readonly payload: ColabConfigUpdateRequest;
    }
  | {
      readonly type: 'AI_COLAB_TEST_CONNECTION';
      readonly requestId: string;
    }
  | {
      readonly type: 'AI_COLAB_CLEAR';
      readonly requestId: string;
    }
  | {
      readonly type: 'AI_GEMINI_CONFIG_SET';
      readonly requestId: string;
      readonly payload: GeminiConfigUpdateRequest;
    }
  | {
      readonly type: 'AI_GEMINI_TEST_CONNECTION';
      readonly requestId: string;
    }
  | {
      readonly type: 'AI_GEMINI_CLEAR';
      readonly requestId: string;
    }
  | {
      readonly type: 'DESIGN_MD_SEARCH';
      readonly requestId: string;
      readonly payload: {
        readonly query?: string;
        readonly category?: string;
        readonly limit?: number;
      };
    }
  | {
      readonly type: 'DESIGN_MD_GET_REFERENCE';
      readonly requestId: string;
      readonly payload: { readonly id: string; readonly allowNetworkFetch?: boolean };
    }
  | {
      readonly type: 'DESIGN_MD_MATCH';
      readonly requestId: string;
      readonly payload: {
        readonly colors: readonly string[];
        readonly fonts: readonly string[];
        readonly hasGrid: boolean;
        readonly hasFlex: boolean;
        readonly isDarkSurface: boolean;
        readonly categoryHint?: string;
        readonly excludedIds?: readonly string[];
      };
    };

export type {
  AiInterpretationRequest,
  AiInterpretationResult,
  AiRouterStatusResponse,
  AiRoutingPreferences,
  AssetLibraryStorageState,
  ColabConfigUpdateRequest,
  ColabRuntimeConfigStatus,
  ColabTestConnectionResult,
  GeminiConfigUpdateRequest,
  GeminiRuntimeConfigStatus,
  GeminiTestConnectionResult,
  DesignMdIndexEntry,
  DesignMdMatchResult,
  DesignMdReferenceDoc,
  StoredAssetRecord,
  WebsiteIntelligencePackage,
};

export type {
  CloneDiscoverResult,
  CloneJobSnapshot,
  CompanionCaptureRequest,
  CompanionCaptureResult,
  CompanionConfig,
  CompanionHealthInfo,
  ThreeDRuntimeProbeResult,
  WindowBoundsInfo,
};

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
    case 'A11Y_ENGINE_LOAD':
    case 'WINDOW_BOUNDS_GET':
    case 'CAPTURE_STORAGE_LIST':
    case 'RESPONSIVE_PRESETS_GET':
    case 'COMPANION_PERMISSION_CHECK':
    case 'COMPANION_PERMISSION_REQUEST':
    case 'COMPANION_CONFIG_GET':
    case 'COMPANION_HEALTH':
    case 'ASSET_LIBRARY_LIST':
    case 'ASSET_LIBRARY_CLEAR_CACHE':
    case 'AI_ROUTER_STATUS_GET':
    case 'AI_COLAB_TEST_CONNECTION':
    case 'AI_COLAB_CLEAR':
    case 'AI_GEMINI_TEST_CONNECTION':
    case 'AI_GEMINI_CLEAR':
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
    case 'COMPANION_CONFIG_SET':
    case 'CLONE_DISCOVER':
    case 'CLONE_JOB_START':
    case 'CLONE_JOB_STATUS':
    case 'CLONE_JOB_CANCEL':
    case 'CLONE_JOB_CANCEL_PAGE':
    case 'CLONE_JOB_RETRY_FAILED':
    case 'CLONE_JOB_DOWNLOAD_ZIP':
    case 'COMPANION_CAPTURE':
    case 'ASSET_LIBRARY_CREATE_COLLECTION':
    case 'ASSET_LIBRARY_RENAME_COLLECTION':
    case 'ASSET_LIBRARY_DELETE_COLLECTION':
    case 'ASSET_LIBRARY_ADD_TO_COLLECTION':
    case 'ASSET_LIBRARY_REMOVE_FROM_COLLECTION':
    case 'ASSET_LIBRARY_DELETE_RECORD':
    case 'INTELLIGENCE_SNAPSHOT_PUBLISH':
    case 'AI_ROUTER_PREFS_SET':
    case 'AI_INTERPRET_RUN':
    case 'AI_COLAB_CONFIG_SET':
    case 'AI_GEMINI_CONFIG_SET':
    case 'DESIGN_MD_SEARCH':
    case 'DESIGN_MD_GET_REFERENCE':
    case 'DESIGN_MD_MATCH':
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
