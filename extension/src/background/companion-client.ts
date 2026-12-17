import type {
  AiInterpretationRequest,
  AiInterpretationResult,
  AiRouterStatusResponse,
  AiRoutingPreferences,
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
  GeminiConfigUpdateRequest,
  GeminiRuntimeConfigStatus,
  GeminiTestConnectionResult,
  WebsiteIntelligencePackage,
} from '@wis/shared-types';

export class CompanionHttpError extends Error {
  readonly code: 'COMPANION_UNAVAILABLE' | 'COMPANION_AUTH_FAILED' | 'CLONE_FAILED';

  constructor(
    code: 'COMPANION_UNAVAILABLE' | 'COMPANION_AUTH_FAILED' | 'CLONE_FAILED',
    message: string,
  ) {
    super(message);
    this.code = code;
  }
}

export interface CompanionClientPort {
  health(config: CompanionConfig): Promise<CompanionHealthInfo>;
  discover(config: CompanionConfig, request: CloneDiscoverRequest): Promise<CloneDiscoverResult>;
  startJob(config: CompanionConfig, request: CloneStartRequest): Promise<CloneJobSnapshot>;
  getJobStatus(config: CompanionConfig, jobId: string): Promise<CloneJobSnapshot>;
  cancelJob(config: CompanionConfig, jobId: string): Promise<CloneJobSnapshot>;
  cancelJobPage(config: CompanionConfig, jobId: string): Promise<CloneJobSnapshot>;
  retryFailedPages(config: CompanionConfig, jobId: string): Promise<CloneJobSnapshot>;
  downloadJobZipBase64(
    config: CompanionConfig,
    jobId: string,
  ): Promise<{ readonly filename: string; readonly base64: string }>;
  capture?(
    config: CompanionConfig,
    request: CompanionCaptureRequest,
  ): Promise<CompanionCaptureResult>;
  publishIntelligence?(
    config: CompanionConfig,
    snapshot: WebsiteIntelligencePackage,
  ): Promise<{ readonly ok: boolean; readonly id: string; readonly snapshotDir: string }>;
  getAiStatus?(config: CompanionConfig): Promise<AiRouterStatusResponse>;
  setAiPrefs?(
    config: CompanionConfig,
    patch: Partial<AiRoutingPreferences>,
  ): Promise<AiRoutingPreferences>;
  interpretAi?(
    config: CompanionConfig,
    request: AiInterpretationRequest,
  ): Promise<AiInterpretationResult>;
  setColabConfig?(
    config: CompanionConfig,
    patch: ColabConfigUpdateRequest,
  ): Promise<ColabRuntimeConfigStatus>;
  testColabConnection?(config: CompanionConfig): Promise<ColabTestConnectionResult>;
  clearColabConfig?(config: CompanionConfig): Promise<ColabRuntimeConfigStatus>;
  setGeminiConfig?(
    config: CompanionConfig,
    patch: GeminiConfigUpdateRequest,
  ): Promise<GeminiRuntimeConfigStatus>;
  testGeminiConnection?(config: CompanionConfig): Promise<GeminiTestConnectionResult>;
  clearGeminiConfig?(config: CompanionConfig): Promise<GeminiRuntimeConfigStatus>;
  getDesignMdReference?(
    config: CompanionConfig,
    id: string,
    allowNetworkFetch?: boolean,
  ): Promise<DesignMdReferenceDoc>;
}

const SAFE_JOB_ID_RE = /^[a-zA-Z0-9-]+$/;

function assertValidJobId(jobId: string): string {
  if (!SAFE_JOB_ID_RE.test(jobId)) {
    throw new CompanionHttpError('CLONE_FAILED', 'Invalid clone job identifier.');
  }
  return jobId;
}

function buildLoopbackBaseUrl(port: number): string {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new CompanionHttpError('COMPANION_UNAVAILABLE', 'Invalid companion loopback port.');
  }
  return `http://127.0.0.1:${port}`;
}

async function companionFetchJson<T>(
  config: CompanionConfig,
  pathSuffix: string,
  init: { readonly method: 'GET' | 'POST'; readonly body?: unknown; readonly timeoutMs: number },
): Promise<T> {
  const baseUrl = buildLoopbackBaseUrl(config.port);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.timeoutMs);

  try {
    const response = await fetch(`${baseUrl}${pathSuffix}`, {
      method: init.method,
      headers: {
        ...(config.token ? { Authorization: `Bearer ${config.token}` } : {}),
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      signal: controller.signal,
    });

    if (response.status === 401 || response.status === 403) {
      let msg = 'Companion authentication or security check failed.';
      try {
        const errJson = (await response.json()) as { readonly message?: string };
        if (errJson.message) msg = errJson.message;
      } catch {
        // ignore
      }
      throw new CompanionHttpError(
        response.status === 401 ? 'COMPANION_AUTH_FAILED' : 'CLONE_FAILED',
        msg,
      );
    }

    if (!response.ok) {
      let msg = `Companion HTTP ${response.status}`;
      try {
        const errJson = (await response.json()) as { readonly message?: string };
        if (errJson.message) msg = errJson.message;
      } catch {
        // ignore
      }
      throw new CompanionHttpError('CLONE_FAILED', msg);
    }

    return (await response.json()) as T;
  } catch (err) {
    if (err instanceof CompanionHttpError) throw err;
    throw new CompanionHttpError(
      'COMPANION_UNAVAILABLE',
      err instanceof Error && err.name === 'AbortError'
        ? `Local companion timed out on ${baseUrl}${pathSuffix}`
        : `Local companion unreachable at ${baseUrl}. Start \`npm run start\` inside companion/ or use Standalone In-Browser mode.`,
    );
  } finally {
    clearTimeout(timer);
  }
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function createCompanionHttpClient(): CompanionClientPort {
  return {
    health(config) {
      return companionFetchJson<CompanionHealthInfo>(config, '/health', {
        method: 'GET',
        timeoutMs: 3500,
      });
    },
    discover(config, request) {
      return companionFetchJson<CloneDiscoverResult>(config, '/discover', {
        method: 'POST',
        body: request,
        timeoutMs: 25_000,
      });
    },
    capture(config, request) {
      return companionFetchJson<CompanionCaptureResult>(config, '/capture', {
        method: 'POST',
        body: request,
        timeoutMs: 35_000,
      });
    },
    publishIntelligence(config, snapshot) {
      return companionFetchJson<{
        readonly ok: boolean;
        readonly id: string;
        readonly snapshotDir: string;
      }>(config, '/intelligence', {
        method: 'POST',
        body: { snapshot },
        timeoutMs: 12_000,
      });
    },
    getAiStatus(config) {
      return companionFetchJson<AiRouterStatusResponse>(config, '/ai/status', {
        method: 'GET',
        timeoutMs: 4_000,
      });
    },
    setAiPrefs(config, patch) {
      return companionFetchJson<AiRoutingPreferences>(config, '/ai/prefs', {
        method: 'POST',
        body: patch,
        timeoutMs: 4_000,
      });
    },
    interpretAi(config, request) {
      return companionFetchJson<AiInterpretationResult>(config, '/ai/interpret', {
        method: 'POST',
        body: request,
        timeoutMs: 65_000,
      });
    },
    setColabConfig(config, patch) {
      return companionFetchJson<ColabRuntimeConfigStatus>(config, '/ai/colab/config', {
        method: 'POST',
        body: patch,
        timeoutMs: 8_000,
      });
    },
    testColabConnection(config) {
      return companionFetchJson<ColabTestConnectionResult>(config, '/ai/colab/test', {
        method: 'POST',
        body: {},
        timeoutMs: 14_000,
      });
    },
    clearColabConfig(config) {
      return companionFetchJson<ColabRuntimeConfigStatus>(config, '/ai/colab/clear', {
        method: 'POST',
        body: {},
        timeoutMs: 6_000,
      });
    },
    setGeminiConfig(config, patch) {
      return companionFetchJson<GeminiRuntimeConfigStatus>(config, '/ai/gemini/config', {
        method: 'POST',
        body: patch,
        timeoutMs: 8_000,
      });
    },
    testGeminiConnection(config) {
      return companionFetchJson<GeminiTestConnectionResult>(config, '/ai/gemini/test', {
        method: 'POST',
        body: {},
        timeoutMs: 14_000,
      });
    },
    clearGeminiConfig(config) {
      return companionFetchJson<GeminiRuntimeConfigStatus>(config, '/ai/gemini/clear', {
        method: 'POST',
        body: {},
        timeoutMs: 6_000,
      });
    },
    getDesignMdReference(config, id, allowNetworkFetch = true) {
      return companionFetchJson<DesignMdReferenceDoc>(config, '/design-md/reference', {
        method: 'POST',
        body: { id, allowNetworkFetch },
        timeoutMs: 10_000,
      });
    },
    startJob(config, request) {
      return companionFetchJson<CloneJobSnapshot>(config, '/jobs', {
        method: 'POST',
        body: request,
        timeoutMs: 8_000,
      });
    },
    getJobStatus(config, jobId) {
      return companionFetchJson<CloneJobSnapshot>(config, `/jobs/${assertValidJobId(jobId)}`, {
        method: 'GET',
        timeoutMs: 4_000,
      });
    },
    cancelJob(config, jobId) {
      return companionFetchJson<CloneJobSnapshot>(
        config,
        `/jobs/${assertValidJobId(jobId)}/cancel`,
        {
          method: 'POST',
          body: {},
          timeoutMs: 4_000,
        },
      );
    },
    cancelJobPage(config, jobId) {
      return companionFetchJson<CloneJobSnapshot>(
        config,
        `/jobs/${assertValidJobId(jobId)}/cancel-page`,
        {
          method: 'POST',
          body: {},
          timeoutMs: 4_000,
        },
      );
    },
    retryFailedPages(config, jobId) {
      return companionFetchJson<CloneJobSnapshot>(
        config,
        `/jobs/${assertValidJobId(jobId)}/retry-failed`,
        {
          method: 'POST',
          body: {},
          timeoutMs: 8_000,
        },
      );
    },
    async downloadJobZipBase64(config, jobId) {
      const baseUrl = buildLoopbackBaseUrl(config.port);
      const id = assertValidJobId(jobId);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25_000);
      try {
        const res = await fetch(`${baseUrl}/jobs/${id}/zip`, {
          method: 'GET',
          headers: config.token ? { Authorization: `Bearer ${config.token}` } : {},
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new CompanionHttpError(
            res.status === 401 ? 'COMPANION_AUTH_FAILED' : 'CLONE_FAILED',
            `ZIP download failed (${res.status})`,
          );
        }
        const disp = res.headers.get('content-disposition') ?? '';
        const nameMatch = /filename="([^"]+)"/.exec(disp);
        const filename = nameMatch?.[1] ?? `cloned-website-${id.slice(0, 6)}.zip`;
        const buf = await res.arrayBuffer();
        return {
          filename,
          base64: uint8ArrayToBase64(new Uint8Array(buf)),
        };
      } catch (err) {
        if (err instanceof CompanionHttpError) throw err;
        throw new CompanionHttpError(
          'COMPANION_UNAVAILABLE',
          'Failed to download ZIP from companion.',
        );
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
