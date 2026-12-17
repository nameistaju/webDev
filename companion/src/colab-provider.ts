import {
  COLAB_ALLOWED_TASKS,
  type ColabAnalyzeTask,
  type ColabConfigUpdateRequest,
  type ColabProviderState,
  type ColabRuntimeConfigStatus,
  type ColabTestConnectionResult,
} from '@wis/shared-types';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getDefaultCompanionDir } from './config.js';
import {
  clearColabBearerToken,
  getColabTokenStatus,
  readColabBearerToken,
  saveColabBearerToken,
  type SecretStoreOptions,
} from './secret-store.js';
import { CompanionSecurityError, isPrivateOrReservedIp } from './security.js';

export const COLAB_CONNECT_TIMEOUT_MS = 10_000;
export const COLAB_INFERENCE_TIMEOUT_MS = 60_000;
export const COLAB_MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const COLAB_DEFAULT_MAX_DIMENSION = 1024;
export const COLAB_DEFAULT_MAX_NEW_TOKENS = 1024;
export const COLAB_SUPPORTED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
export const DEFAULT_COLAB_MODEL = 'Qwen/Qwen3-VL-2B-Instruct';

const COLAB_CONFIG_FILENAME = 'colab-config.json';

interface PersistedColabConfig {
  readonly apiUrl: string;
  readonly allowLoopbackHttp: boolean;
  readonly modelName: string | null;
  readonly gpuName: string | null;
  readonly serviceReachable: boolean;
  readonly modelReady: boolean;
  readonly gpuBusy: boolean;
  readonly supportedTasks: readonly string[];
  readonly maxUploadBytes: number | null;
  readonly authTokenConfigured: boolean | null;
  readonly lastCheckedAt: string | null;
  readonly lastInferenceAt: string | null;
  readonly lastError: string | null;
}

export interface ColabProviderOptions extends SecretStoreOptions {
  readonly connectTimeoutMs?: number;
  readonly inferenceTimeoutMs?: number;
}

export interface ColabInferenceResult {
  readonly task: ColabAnalyzeTask;
  readonly model: string;
  readonly summary: string;
  readonly observedEvidence: readonly string[];
  readonly interpretations: readonly string[];
  readonly confidence: string | null;
  readonly limitations: readonly string[];
  readonly requiredAdditionalEvidence: readonly string[];
  readonly jsonValid: boolean;
  readonly warnings: readonly string[];
  readonly processingTimeSeconds?: number;
  readonly outputTokens?: number;
  readonly rawText: string;
  readonly usage?: { readonly inputTokens?: number; readonly outputTokens?: number };
}

const DEFAULT_PERSISTED: PersistedColabConfig = {
  apiUrl: '',
  allowLoopbackHttp: false,
  modelName: null,
  gpuName: null,
  serviceReachable: false,
  modelReady: false,
  gpuBusy: false,
  supportedTasks: [],
  maxUploadBytes: null,
  authTokenConfigured: null,
  lastCheckedAt: null,
  lastInferenceAt: null,
  lastError: null,
};

let runtimeState: ColabProviderState = 'not-configured';
let inFlightColabInference = false;

export function resetColabRuntimeStateForTests(): void {
  runtimeState = 'not-configured';
  inFlightColabInference = false;
}

function getColabConfigPath(options?: ColabProviderOptions): string {
  return path.join(options?.baseDir ?? getDefaultCompanionDir(), COLAB_CONFIG_FILENAME);
}

function sanitizeErrorMessage(raw: string, secret?: string | null): string {
  let clean = raw;
  if (secret && secret.length >= 4) {
    clean = clean.split(secret).join('[REDACTED]');
  }
  return clean.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]').slice(0, 300);
}

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === '127.0.0.1' || lower === 'localhost' || lower === '[::1]' || lower === '::1';
}

export function validateColabEndpointUrl(rawUrl: string, allowLoopbackHttp = false): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return '';
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new CompanionSecurityError(
      'INVALID_COLAB_URL',
      'Colab API URL must be a valid https:// tunnel URL (or http://127.0.0.1 for local dev).',
      400,
    );
  }

  if (parsed.username || parsed.password) {
    throw new CompanionSecurityError(
      'INVALID_COLAB_URL',
      'Colab API URL must not embed credentials.',
      400,
    );
  }

  if (parsed.search || parsed.hash) {
    throw new CompanionSecurityError(
      'INVALID_COLAB_URL',
      'Colab API URL must be a base endpoint without query parameters or fragments.',
      400,
    );
  }

  const loopback = isLoopbackHost(parsed.hostname);
  if (parsed.protocol === 'https:') {
    if (!loopback && isPrivateOrReservedIp(parsed.hostname)) {
      throw new CompanionSecurityError(
        'INVALID_COLAB_URL',
        'Private LAN or metadata IP addresses are blocked for remote Colab endpoints.',
        400,
      );
    }
    return parsed.toString().replace(/\/+$/, '');
  }

  if (parsed.protocol === 'http:') {
    if (!allowLoopbackHttp || !loopback) {
      throw new CompanionSecurityError(
        'INVALID_COLAB_URL',
        'Remote Colab endpoints must use HTTPS. Enable local loopback HTTP only for 127.0.0.1/localhost development.',
        400,
      );
    }
    return parsed.toString().replace(/\/+$/, '');
  }

  throw new CompanionSecurityError(
    'INVALID_COLAB_URL',
    `Unsupported protocol "${parsed.protocol}" for Colab API endpoint.`,
    400,
  );
}

async function readPersistedColabConfig(
  options?: ColabProviderOptions,
): Promise<PersistedColabConfig> {
  const envUrl = process.env['WIS_COLAB_API_URL']?.trim();
  const filePath = getColabConfigPath(options);
  try {
    const parsed = JSON.parse(await fs.readFile(filePath, 'utf8')) as Partial<PersistedColabConfig>;
    return {
      apiUrl:
        typeof parsed.apiUrl === 'string' && parsed.apiUrl.trim()
          ? parsed.apiUrl.trim()
          : (envUrl ?? ''),
      allowLoopbackHttp: Boolean(parsed.allowLoopbackHttp),
      modelName: typeof parsed.modelName === 'string' ? parsed.modelName : null,
      gpuName: typeof parsed.gpuName === 'string' ? parsed.gpuName : null,
      serviceReachable: Boolean(parsed.serviceReachable),
      modelReady: Boolean(parsed.modelReady),
      gpuBusy: Boolean(parsed.gpuBusy),
      supportedTasks: Array.isArray(parsed.supportedTasks)
        ? parsed.supportedTasks.filter((t): t is string => typeof t === 'string')
        : [],
      maxUploadBytes: typeof parsed.maxUploadBytes === 'number' ? parsed.maxUploadBytes : null,
      authTokenConfigured:
        typeof parsed.authTokenConfigured === 'boolean' ? parsed.authTokenConfigured : null,
      lastCheckedAt: typeof parsed.lastCheckedAt === 'string' ? parsed.lastCheckedAt : null,
      lastInferenceAt: typeof parsed.lastInferenceAt === 'string' ? parsed.lastInferenceAt : null,
      lastError: typeof parsed.lastError === 'string' ? parsed.lastError : null,
    };
  } catch {
    return {
      ...DEFAULT_PERSISTED,
      apiUrl: envUrl ?? '',
    };
  }
}

async function writePersistedColabConfig(
  config: PersistedColabConfig,
  options?: ColabProviderOptions,
): Promise<void> {
  const filePath = getColabConfigPath(options);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(config, null, 2), { encoding: 'utf8', mode: 0o600 });
}

export async function getColabRuntimeStatus(
  options?: ColabProviderOptions,
): Promise<ColabRuntimeConfigStatus> {
  const persisted = await readPersistedColabConfig(options);
  const tokenMeta = await getColabTokenStatus(options);
  const isConfigured = Boolean(persisted.apiUrl && tokenMeta.hasToken);

  let effectiveStatus: ColabProviderState = runtimeState;
  if (!isConfigured) {
    effectiveStatus = 'not-configured';
  } else if (runtimeState === 'not-configured') {
    effectiveStatus = persisted.lastError ? 'error' : 'disconnected';
  }

  return {
    apiUrl: persisted.apiUrl,
    hasToken: tokenMeta.hasToken,
    tokenStorageBackend: tokenMeta.backend,
    allowLoopbackHttp: persisted.allowLoopbackHttp,
    status: effectiveStatus,
    modelName: persisted.modelName,
    gpuName: persisted.gpuName,
    serviceReachable: persisted.serviceReachable,
    modelReady: persisted.modelReady,
    gpuBusy: persisted.gpuBusy,
    supportedTasks: persisted.supportedTasks,
    ...(persisted.maxUploadBytes !== null ? { maxUploadBytes: persisted.maxUploadBytes } : {}),
    ...(persisted.authTokenConfigured !== null
      ? { authTokenConfigured: persisted.authTokenConfigured }
      : {}),
    lastCheckedAt: persisted.lastCheckedAt,
    lastInferenceAt: persisted.lastInferenceAt,
    lastError: persisted.lastError,
  };
}

export async function updateColabProviderConfig(
  patch: ColabConfigUpdateRequest,
  options?: ColabProviderOptions,
): Promise<ColabRuntimeConfigStatus> {
  const current = await readPersistedColabConfig(options);
  const nextAllowLoopback =
    typeof patch.allowLoopbackHttp === 'boolean'
      ? patch.allowLoopbackHttp
      : current.allowLoopbackHttp;
  const nextUrl =
    patch.apiUrl !== undefined
      ? validateColabEndpointUrl(patch.apiUrl, nextAllowLoopback)
      : current.apiUrl
        ? validateColabEndpointUrl(current.apiUrl, nextAllowLoopback)
        : '';

  if (patch.bearerToken !== undefined) {
    await saveColabBearerToken(patch.bearerToken, options);
  }

  const urlChanged = nextUrl !== current.apiUrl;
  const nextPersisted: PersistedColabConfig = {
    ...current,
    apiUrl: nextUrl,
    allowLoopbackHttp: nextAllowLoopback,
    ...(urlChanged
      ? {
          modelName: null,
          gpuName: null,
          serviceReachable: false,
          modelReady: false,
          gpuBusy: false,
          supportedTasks: [],
          maxUploadBytes: null,
          authTokenConfigured: null,
        }
      : {}),
    lastError: null,
  };
  await writePersistedColabConfig(nextPersisted, options);

  const tokenMeta = await getColabTokenStatus(options);
  runtimeState = nextUrl && tokenMeta.hasToken ? 'disconnected' : 'not-configured';

  return getColabRuntimeStatus(options);
}

export async function clearColabProviderConfig(
  options?: ColabProviderOptions,
): Promise<ColabRuntimeConfigStatus> {
  await clearColabBearerToken(options);
  await writePersistedColabConfig(DEFAULT_PERSISTED, options);
  runtimeState = 'not-configured';
  return getColabRuntimeStatus(options);
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function asNonEmptyString(val: unknown): string | null {
  return typeof val === 'string' && val.trim() ? val.trim() : null;
}

function toStringList(val: unknown): readonly string[] {
  if (!Array.isArray(val)) {
    const single = asNonEmptyString(val);
    return single ? [single] : [];
  }
  const out: string[] = [];
  for (const item of val) {
    if (typeof item === 'string' && item.trim()) {
      out.push(item.trim());
    } else {
      const rec = asRecord(item);
      if (rec) {
        const text =
          asNonEmptyString(rec['text']) ??
          asNonEmptyString(rec['summary']) ??
          asNonEmptyString(rec['description']) ??
          asNonEmptyString(rec['detail']) ??
          asNonEmptyString(rec['label']);
        if (text) {
          out.push(text);
        } else {
          out.push(JSON.stringify(rec));
        }
      }
    }
  }
  return out;
}

async function readErrorSnippet(res: Response, secret?: string | null): Promise<string> {
  try {
    const rawText = typeof res.text === 'function' ? await res.text() : '';
    if (!rawText.trim()) return '';
    try {
      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      const detail =
        asNonEmptyString(parsed['detail']) ??
        asNonEmptyString(parsed['message']) ??
        asNonEmptyString(parsed['error']) ??
        rawText;
      return sanitizeErrorMessage(detail, secret);
    } catch {
      return sanitizeErrorMessage(rawText, secret);
    }
  } catch {
    return '';
  }
}

function getHeaderCaseInsensitive(res: Response, name: string): string {
  try {
    const headers = res.headers as { get?: (k: string) => string | null } | undefined;
    return headers && typeof headers.get === 'function' ? (headers.get(name) ?? '') : '';
  } catch {
    return '';
  }
}

function isNgrokExpiredResponse(status: number, snippet: string, contentType: string): boolean {
  if (status === 502 || status === 530) return true;
  if (
    status === 404 &&
    (/err_ngrok|ngrok|tunnel .* not found|is offline|failed to complete tunnel connection/i.test(
      snippet,
    ) ||
      contentType.toLowerCase().includes('text/html'))
  ) {
    return true;
  }
  return false;
}

function classifyColabHttpError(
  status: number,
  endpointPath: string,
  snippet: string,
  contentType: string,
): {
  readonly state: ColabProviderState;
  readonly message: string;
} {
  const detailSuffix = snippet ? ` (${snippet})` : '';
  if (status === 400) {
    return {
      state: 'error',
      message: `Colab rejected the request parameters on ${endpointPath} (HTTP 400)${detailSuffix}.`,
    };
  }
  if (status === 401 || status === 403) {
    return {
      state: 'auth-failed',
      message: `Authentication failure on Colab ${endpointPath} (HTTP ${status}). Verify WIS_INFERENCE_TOKEN matches the notebook bearer token.`,
    };
  }
  if (status === 404) {
    if (isNgrokExpiredResponse(status, snippet, contentType)) {
      return {
        state: 'tunnel-expired',
        message: `Colab ngrok tunnel expired or offline (HTTP 404). Restart the Colab notebook and update the HTTPS ngrok URL.`,
      };
    }
    return {
      state: 'error',
      message: `Colab endpoint mismatch on ${endpointPath} (HTTP 404). Expected /health, /v1/status, and /v1/analyze-image${detailSuffix}.`,
    };
  }
  if (status === 413) {
    return {
      state: 'error',
      message: `Screenshot exceeds Colab's 10 MB upload limit (HTTP 413)${detailSuffix}.`,
    };
  }
  if (status === 415) {
    return {
      state: 'error',
      message: `Colab rejected unsupported image format (HTTP 415). Use PNG, JPEG, or WEBP${detailSuffix}.`,
    };
  }
  if (status === 429) {
    return {
      state: 'gpu-busy',
      message: `Colab GPU worker is busy processing another request (HTTP 429). Retry once the GPU finishes${detailSuffix}.`,
    };
  }
  if (status === 502 || status === 530) {
    return {
      state: 'tunnel-expired',
      message: `Colab tunnel expired or unreachable (HTTP ${status}). Restart the Colab notebook and update the ngrok URL.`,
    };
  }
  if (status === 503) {
    return {
      state: 'model-not-ready',
      message: `Colab service is reachable, but the Qwen3-VL model is loading or not ready (HTTP 503)${detailSuffix}.`,
    };
  }
  if (status >= 500) {
    return {
      state: 'error',
      message: `Colab worker internal server error on ${endpointPath} (HTTP ${status})${detailSuffix}.`,
    };
  }
  return {
    state: 'error',
    message: `Colab worker returned HTTP ${status} on ${endpointPath}${detailSuffix}.`,
  };
}

async function parseJsonStrict(
  res: Response,
  contextLabel: string,
  secret?: string | null,
): Promise<Record<string, unknown>> {
  let rawText = '';
  if (typeof res.text === 'function') {
    rawText = await res.text();
  } else if (typeof res.json === 'function') {
    const val = (await res.json()) as unknown;
    const rec = asRecord(val);
    if (!rec) {
      throw new Error(`Malformed JSON object returned by Colab ${contextLabel}.`);
    }
    return rec;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    const preview = sanitizeErrorMessage(rawText.trim(), secret).slice(0, 120);
    throw new Error(
      `Malformed JSON returned by Colab ${contextLabel}${preview ? `: ${preview}` : ''}.`,
      { cause: err },
    );
  }
  const rec = asRecord(parsed);
  if (!rec) {
    throw new Error(`Malformed JSON envelope returned by Colab ${contextLabel}: expected object.`);
  }
  return rec;
}

function extractStatusMetadata(body: Record<string, unknown>): {
  readonly statusText: string;
  readonly modelName: string | null;
  readonly modelLoaded: boolean | null;
  readonly gpuName: string | null;
  readonly busy: boolean;
  readonly supportedTasks: readonly string[];
  readonly maxUploadBytes: number | null;
  readonly authTokenConfigured: boolean | null;
} {
  const statusText = (asNonEmptyString(body['status']) ?? '').toLowerCase();

  let modelName: string | null = asNonEmptyString(body['model']);
  let modelLoaded: boolean | null = null;
  const modelRec = asRecord(body['model']);
  if (modelRec) {
    modelName =
      asNonEmptyString(modelRec['name']) ??
      asNonEmptyString(modelRec['id']) ??
      asNonEmptyString(modelRec['model_id']) ??
      asNonEmptyString(modelRec['model_name']);
    if (typeof modelRec['loaded'] === 'boolean') {
      modelLoaded = modelRec['loaded'];
    } else if (typeof modelRec['ready'] === 'boolean') {
      modelLoaded = modelRec['ready'];
    }
  }
  if (modelLoaded === null && typeof body['model_loaded'] === 'boolean') {
    modelLoaded = body['model_loaded'];
  }

  let gpuName: string | null =
    asNonEmptyString(body['gpu']) ?? asNonEmptyString(body['device']) ?? null;
  const gpuRec = asRecord(body['gpu']);
  if (gpuRec) {
    const gName =
      asNonEmptyString(gpuRec['name']) ??
      asNonEmptyString(gpuRec['device']) ??
      asNonEmptyString(gpuRec['gpu_name']);
    const vramGb =
      typeof gpuRec['total_vram_gb'] === 'number'
        ? `${gpuRec['total_vram_gb'].toFixed(1)} GB`
        : typeof gpuRec['vram_gb'] === 'number'
          ? `${gpuRec['vram_gb'].toFixed(1)} GB`
          : null;
    gpuName = gName ? (vramGb ? `${gName} (${vramGb})` : gName) : vramGb;
  }

  const busy = body['busy'] === true || statusText === 'busy';
  const supportedTasks = Array.isArray(body['supported_tasks'])
    ? body['supported_tasks'].filter((t): t is string => typeof t === 'string')
    : [];

  let maxUploadBytes: number | null = null;
  const limitsRec = asRecord(body['limits']);
  if (limitsRec) {
    if (typeof limitsRec['max_upload_bytes'] === 'number') {
      maxUploadBytes = limitsRec['max_upload_bytes'];
    } else if (typeof limitsRec['max_upload_mb'] === 'number') {
      maxUploadBytes = Math.round(limitsRec['max_upload_mb'] * 1024 * 1024);
    }
  }

  const authTokenConfigured =
    typeof body['auth_token_configured'] === 'boolean' ? body['auth_token_configured'] : null;

  return {
    statusText,
    modelName,
    modelLoaded,
    gpuName,
    busy,
    supportedTasks,
    maxUploadBytes,
    authTokenConfigured,
  };
}

export async function testColabConnection(
  options?: ColabProviderOptions,
): Promise<ColabTestConnectionResult> {
  const startMs = Date.now();
  const persisted = await readPersistedColabConfig(options);
  const { token } = await readColabBearerToken(options);

  if (!persisted.apiUrl || !token) {
    runtimeState = 'not-configured';
    const message = !persisted.apiUrl
      ? 'Configure the temporary HTTPS Colab ngrok URL first.'
      : 'Configure the Colab bearer token (WIS_INFERENCE_TOKEN) first.';
    const colab = await getColabRuntimeStatus(options);
    return {
      ok: false,
      status: 'not-configured',
      latencyMs: Date.now() - startMs,
      modelName: null,
      gpuName: null,
      serviceReachable: false,
      modelReady: false,
      gpuBusy: false,
      message,
      colab,
    };
  }

  const safeUrl = validateColabEndpointUrl(persisted.apiUrl, persisted.allowLoopbackHttp);
  runtimeState = 'connecting';

  const controller = new AbortController();
  const timeoutMs = options?.connectTimeoutMs ?? COLAB_CONNECT_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let serviceReachable = false;

  try {
    // Stage 1: Unauthenticated liveness check on GET /health
    // NOTE: /health 200 proves service liveness ONLY — it NEVER marks the provider Ready.
    const healthRes = await fetch(`${safeUrl}/health`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'ngrok-skip-browser-warning': 'true',
      },
      signal: controller.signal,
    });

    if (!healthRes.ok) {
      const snippet = await readErrorSnippet(healthRes, token);
      const classified = classifyColabHttpError(
        healthRes.status,
        '/health',
        snippet,
        getHeaderCaseInsensitive(healthRes, 'content-type'),
      );
      runtimeState = classified.state;
      await writePersistedColabConfig(
        {
          ...persisted,
          serviceReachable: false,
          modelReady: false,
          gpuBusy: false,
          lastCheckedAt: new Date().toISOString(),
          lastError: classified.message,
        },
        options,
      );
      const colab = await getColabRuntimeStatus(options);
      return {
        ok: false,
        status: classified.state,
        latencyMs: Date.now() - startMs,
        modelName: persisted.modelName,
        gpuName: persisted.gpuName,
        serviceReachable: false,
        modelReady: false,
        gpuBusy: false,
        message: classified.message,
        colab,
      };
    }

    await parseJsonStrict(healthRes, '/health', token);
    serviceReachable = true;
    runtimeState = 'service-reachable';

    // Stage 2: Authenticated readiness check on GET /v1/status
    const statusRes = await fetch(`${safeUrl}/v1/status`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'ngrok-skip-browser-warning': 'true',
      },
      signal: controller.signal,
    });

    if (!statusRes.ok) {
      const snippet = await readErrorSnippet(statusRes, token);
      const classified = classifyColabHttpError(
        statusRes.status,
        '/v1/status',
        snippet,
        getHeaderCaseInsensitive(statusRes, 'content-type'),
      );
      runtimeState = classified.state;
      await writePersistedColabConfig(
        {
          ...persisted,
          serviceReachable: true,
          modelReady: false,
          gpuBusy: classified.state === 'gpu-busy',
          lastCheckedAt: new Date().toISOString(),
          lastError: classified.message,
        },
        options,
      );
      const colab = await getColabRuntimeStatus(options);
      return {
        ok: false,
        status: classified.state,
        latencyMs: Date.now() - startMs,
        modelName: persisted.modelName,
        gpuName: persisted.gpuName,
        serviceReachable: true,
        modelReady: false,
        gpuBusy: classified.state === 'gpu-busy',
        message: classified.message,
        colab,
      };
    }

    const statusBody = await parseJsonStrict(statusRes, '/v1/status', token);
    const meta = extractStatusMetadata(statusBody);
    const checkedAt = new Date().toISOString();

    if (meta.busy) {
      const busyMsg = `Colab GPU worker is currently busy (${meta.modelName ?? 'Qwen3-VL'}${meta.gpuName ? ` on ${meta.gpuName}` : ''}).`;
      runtimeState = 'gpu-busy';
      await writePersistedColabConfig(
        {
          ...persisted,
          modelName: meta.modelName,
          gpuName: meta.gpuName,
          serviceReachable: true,
          modelReady: true,
          gpuBusy: true,
          supportedTasks: meta.supportedTasks,
          maxUploadBytes: meta.maxUploadBytes,
          authTokenConfigured: meta.authTokenConfigured,
          lastCheckedAt: checkedAt,
          lastError: busyMsg,
        },
        options,
      );
      const colab = await getColabRuntimeStatus(options);
      return {
        ok: false,
        status: 'gpu-busy',
        latencyMs: Date.now() - startMs,
        modelName: meta.modelName,
        gpuName: meta.gpuName,
        serviceReachable: true,
        modelReady: true,
        gpuBusy: true,
        supportedTasks: meta.supportedTasks,
        message: busyMsg,
        colab,
      };
    }

    const explicitlyNotReady =
      meta.modelLoaded === false ||
      [
        'loading',
        'not_ready',
        'not-ready',
        'unloaded',
        'initializing',
        'starting',
        'error',
      ].includes(meta.statusText) ||
      !meta.modelName;

    if (explicitlyNotReady) {
      const notReadyMsg =
        'Colab service is reachable (/health OK), but the model is still loading or not ready on /v1/status.';
      runtimeState = 'model-not-ready';
      await writePersistedColabConfig(
        {
          ...persisted,
          modelName: meta.modelName,
          gpuName: meta.gpuName,
          serviceReachable: true,
          modelReady: false,
          gpuBusy: false,
          supportedTasks: meta.supportedTasks,
          maxUploadBytes: meta.maxUploadBytes,
          authTokenConfigured: meta.authTokenConfigured,
          lastCheckedAt: checkedAt,
          lastError: notReadyMsg,
        },
        options,
      );
      const colab = await getColabRuntimeStatus(options);
      return {
        ok: false,
        status: 'model-not-ready',
        latencyMs: Date.now() - startMs,
        modelName: meta.modelName,
        gpuName: meta.gpuName,
        serviceReachable: true,
        modelReady: false,
        gpuBusy: false,
        supportedTasks: meta.supportedTasks,
        message: notReadyMsg,
        colab,
      };
    }

    runtimeState = 'connected';
    await writePersistedColabConfig(
      {
        ...persisted,
        modelName: meta.modelName,
        gpuName: meta.gpuName,
        serviceReachable: true,
        modelReady: true,
        gpuBusy: false,
        supportedTasks: meta.supportedTasks,
        maxUploadBytes: meta.maxUploadBytes,
        authTokenConfigured: meta.authTokenConfigured,
        lastCheckedAt: checkedAt,
        lastError: null,
      },
      options,
    );
    const colab = await getColabRuntimeStatus(options);
    return {
      ok: true,
      status: 'connected',
      latencyMs: Date.now() - startMs,
      modelName: meta.modelName,
      gpuName: meta.gpuName,
      serviceReachable: true,
      modelReady: true,
      gpuBusy: false,
      supportedTasks: meta.supportedTasks,
      message: `Colab worker ready (${meta.modelName}${meta.gpuName ? ` on ${meta.gpuName}` : ''}).`,
      colab,
    };
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    const isMalformed = err instanceof Error && err.message.includes('Malformed JSON');
    const nextState: ColabProviderState = isMalformed
      ? 'error'
      : serviceReachable
        ? 'service-reachable'
        : 'disconnected';
    const message = isTimeout
      ? `Colab ${serviceReachable ? '/v1/status' : '/health'} check timed out after ${Math.round(timeoutMs / 1000)}s.`
      : sanitizeErrorMessage(
          err instanceof Error
            ? serviceReachable
              ? err.message
              : `Unable to reach Colab tunnel (${err.message}). Verify the notebook and ngrok tunnel are running.`
            : 'Unable to reach Colab tunnel.',
          token,
        );
    runtimeState = nextState;
    await writePersistedColabConfig(
      {
        ...persisted,
        serviceReachable,
        modelReady: false,
        gpuBusy: false,
        lastCheckedAt: new Date().toISOString(),
        lastError: message,
      },
      options,
    );
    const colab = await getColabRuntimeStatus(options);
    return {
      ok: false,
      status: nextState,
      latencyMs: Date.now() - startMs,
      modelName: persisted.modelName,
      gpuName: persisted.gpuName,
      serviceReachable,
      modelReady: false,
      gpuBusy: false,
      message,
      colab,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function resolveColabAnalyzeTask(
  task: string,
  explicitColabTask?: string,
): ColabAnalyzeTask {
  if (explicitColabTask !== undefined) {
    if ((COLAB_ALLOWED_TASKS as readonly string[]).includes(explicitColabTask)) {
      return explicitColabTask as ColabAnalyzeTask;
    }
    throw new CompanionSecurityError(
      'INVALID_COLAB_TASK',
      `Unsupported Colab task "${explicitColabTask}". Allowed tasks: ${COLAB_ALLOWED_TASKS.join(', ')}.`,
      400,
    );
  }

  if ((COLAB_ALLOWED_TASKS as readonly string[]).includes(task)) {
    return task as ColabAnalyzeTask;
  }

  switch (task) {
    case 'vision':
      return 'website_screenshot';
    case 'reasoning':
      return 'design_language';
    case 'recreation-prompt':
      return 'implementation_guidance';
    default:
      throw new CompanionSecurityError(
        'INVALID_COLAB_TASK',
        `Unsupported Colab task "${task}". Allowed tasks: ${COLAB_ALLOWED_TASKS.join(', ')}.`,
        400,
      );
  }
}

function decodeColabScreenshot(screenshotDataUrl?: string): {
  readonly bytes: Uint8Array;
  readonly mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  readonly filename: string;
} {
  if (!screenshotDataUrl || !screenshotDataUrl.trim()) {
    throw new CompanionSecurityError(
      'COLAB_IMAGE_REQUIRED',
      'Colab POST /v1/analyze-image requires a PNG, JPEG, or WEBP screenshot.',
      400,
    );
  }

  const match = /^data:([^;,\s]+);base64,(.+)$/is.exec(screenshotDataUrl.trim());
  if (!match?.[1] || !match[2]) {
    throw new CompanionSecurityError(
      'COLAB_UNSUPPORTED_MEDIA_TYPE',
      'Invalid image payload. Expected a base64 PNG, JPEG, or WEBP data URL.',
      415,
    );
  }

  const rawMime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  if (!COLAB_SUPPORTED_IMAGE_MIMES.has(rawMime)) {
    throw new CompanionSecurityError(
      'COLAB_UNSUPPORTED_MEDIA_TYPE',
      `Unsupported image format "${rawMime}". Colab accepts PNG, JPG/JPEG, and WEBP only.`,
      415,
    );
  }

  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (buffer.byteLength === 0) {
    throw new CompanionSecurityError('COLAB_IMAGE_REQUIRED', 'Screenshot image is empty.', 400);
  }
  if (buffer.byteLength > COLAB_MAX_UPLOAD_BYTES) {
    throw new CompanionSecurityError(
      'COLAB_PAYLOAD_TOO_LARGE',
      `Screenshot size (${(buffer.byteLength / (1024 * 1024)).toFixed(2)} MB) exceeds Colab 10 MB upload limit.`,
      413,
    );
  }

  const mimeType = rawMime as 'image/png' | 'image/jpeg' | 'image/webp';
  const ext = mimeType === 'image/jpeg' ? 'jpg' : mimeType === 'image/webp' ? 'webp' : 'png';
  return {
    bytes: buffer,
    mimeType,
    filename: `screenshot.${ext}`,
  };
}

function parseAnalyzeImageEnvelope(
  envelope: Record<string, unknown>,
  fallbackTask: ColabAnalyzeTask,
  fallbackModel: string,
): {
  readonly result: ColabInferenceResult;
  readonly gpuName: string | null;
} {
  const resultRaw = envelope['result'];
  const resultRec = asRecord(resultRaw);
  const resultText = asNonEmptyString(resultRaw);

  if (!resultRec && !resultText) {
    throw new Error(
      'Malformed JSON envelope from Colab /v1/analyze-image: missing "result" payload.',
    );
  }

  const taskVal = asNonEmptyString(envelope['task']);
  const task: ColabAnalyzeTask =
    taskVal && (COLAB_ALLOWED_TASKS as readonly string[]).includes(taskVal)
      ? (taskVal as ColabAnalyzeTask)
      : fallbackTask;

  const model = asNonEmptyString(envelope['model']) ?? fallbackModel;
  const jsonValid = envelope['json_valid'] !== false;
  const processingTimeSeconds =
    typeof envelope['processing_time_seconds'] === 'number'
      ? envelope['processing_time_seconds']
      : undefined;
  const outputTokens =
    typeof envelope['output_tokens'] === 'number' ? envelope['output_tokens'] : undefined;

  const warningsList = [...toStringList(envelope['warnings'])];
  if (!jsonValid) {
    warningsList.push(
      'Colab returned json_valid=false; structured sections reflect best-effort extraction.',
    );
  }

  let gpuName: string | null = null;
  const gpuRec = asRecord(envelope['gpu_metrics']);
  if (gpuRec) {
    gpuName =
      asNonEmptyString(gpuRec['name']) ??
      asNonEmptyString(gpuRec['device']) ??
      asNonEmptyString(gpuRec['gpu_name']);
  }

  const summary = resultRec
    ? (asNonEmptyString(resultRec['summary']) ??
      asNonEmptyString(resultRec['overview']) ??
      JSON.stringify(resultRec))
    : resultText!;
  const observedEvidence = resultRec ? toStringList(resultRec['observed_evidence']) : [];
  const interpretations = resultRec
    ? toStringList(resultRec['interpretations'])
    : resultText
      ? [resultText]
      : [];
  const confidence = resultRec
    ? (asNonEmptyString(resultRec['confidence']) ??
      (typeof resultRec['confidence'] === 'number' ? String(resultRec['confidence']) : null))
    : null;
  const limitations = resultRec ? toStringList(resultRec['limitations']) : [];
  const requiredAdditionalEvidence = resultRec
    ? toStringList(resultRec['required_additional_evidence'])
    : [];

  return {
    gpuName,
    result: {
      task,
      model,
      summary,
      observedEvidence,
      interpretations,
      confidence,
      limitations,
      requiredAdditionalEvidence,
      jsonValid,
      warnings: warningsList,
      ...(processingTimeSeconds !== undefined ? { processingTimeSeconds } : {}),
      ...(outputTokens !== undefined ? { outputTokens } : {}),
      rawText: JSON.stringify(envelope),
      ...(outputTokens !== undefined ? { usage: { outputTokens } } : {}),
    },
  };
}

export async function runColabQwenInference(params: {
  readonly promptText: string;
  readonly task: string;
  readonly colabTask?: ColabAnalyzeTask;
  readonly maxDimension?: number;
  readonly maxNewTokens?: number;
  readonly pageUrl: string;
  readonly evidenceSummary: string;
  readonly screenshotDataUrl?: string;
  readonly modelOverride?: string;
  readonly options?: ColabProviderOptions;
}): Promise<ColabInferenceResult> {
  if (inFlightColabInference) {
    throw new CompanionSecurityError(
      'COLAB_INFERENCE_BUSY',
      'A Colab Qwen3-VL inference request is already running. Wait for it to finish before starting another.',
      409,
    );
  }
  inFlightColabInference = true;

  let timer: ReturnType<typeof setTimeout> | null = null;
  let token: string | null = null;
  let persisted: PersistedColabConfig | null = null;
  const timeoutMs = params.options?.inferenceTimeoutMs ?? COLAB_INFERENCE_TIMEOUT_MS;

  try {
    persisted = await readPersistedColabConfig(params.options);
    const tokenRes = await readColabBearerToken(params.options);
    token = tokenRes.token;
    if (!persisted.apiUrl || !token) {
      runtimeState = 'not-configured';
      throw new CompanionSecurityError(
        'COLAB_NOT_CONFIGURED',
        'Colab Qwen3-VL provider is not configured (missing URL or bearer token).',
        401,
      );
    }

    const safeUrl = validateColabEndpointUrl(persisted.apiUrl, persisted.allowLoopbackHttp);
    const colabTask = resolveColabAnalyzeTask(params.task, params.colabTask);
    const decodedImage = decodeColabScreenshot(params.screenshotDataUrl);
    const fallbackModel =
      params.modelOverride?.trim() || persisted.modelName || DEFAULT_COLAB_MODEL;

    const maxDimension =
      typeof params.maxDimension === 'number' && Number.isFinite(params.maxDimension)
        ? Math.min(4096, Math.max(128, Math.round(params.maxDimension)))
        : COLAB_DEFAULT_MAX_DIMENSION;
    const maxNewTokens =
      typeof params.maxNewTokens === 'number' && Number.isFinite(params.maxNewTokens)
        ? Math.min(4096, Math.max(64, Math.round(params.maxNewTokens)))
        : COLAB_DEFAULT_MAX_NEW_TOKENS;

    const extraContext = [
      `Page URL: ${params.pageUrl}`,
      params.promptText.trim() ? `Prompt: ${params.promptText.trim()}` : '',
      params.evidenceSummary.trim() ? `Browser Evidence:\n${params.evidenceSummary.trim()}` : '',
    ]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 12_000);

    const formData = new FormData();
    const imageArrayBuffer = new ArrayBuffer(decodedImage.bytes.byteLength);
    new Uint8Array(imageArrayBuffer).set(decodedImage.bytes);
    formData.append(
      'file',
      new Blob([imageArrayBuffer], { type: decodedImage.mimeType }),
      decodedImage.filename,
    );
    formData.append('task', colabTask);
    formData.append('max_dimension', String(maxDimension));
    formData.append('max_new_tokens', String(maxNewTokens));
    if (extraContext) {
      formData.append('extra_context', extraContext);
    }

    runtimeState = 'inference-running';
    const controller = new AbortController();
    timer = setTimeout(() => controller.abort(), timeoutMs);

    // IMPORTANT: Do NOT set Content-Type manually so fetch generates the multipart/form-data boundary.
    const res = await fetch(`${safeUrl}/v1/analyze-image`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'ngrok-skip-browser-warning': 'true',
      },
      body: formData,
      signal: controller.signal,
    });

    if (!res.ok) {
      const snippet = await readErrorSnippet(res, token);
      const classified = classifyColabHttpError(
        res.status,
        '/v1/analyze-image',
        snippet,
        getHeaderCaseInsensitive(res, 'content-type'),
      );
      runtimeState = classified.state;
      await writePersistedColabConfig(
        {
          ...persisted,
          ...(classified.state === 'tunnel-expired' ? { serviceReachable: false } : {}),
          ...(classified.state === 'model-not-ready' ? { modelReady: false } : {}),
          gpuBusy: classified.state === 'gpu-busy',
          lastError: classified.message,
        },
        params.options,
      );
      throw new Error(classified.message);
    }

    const envelope = await parseJsonStrict(res, '/v1/analyze-image', token);
    const { result, gpuName } = parseAnalyzeImageEnvelope(envelope, colabTask, fallbackModel);

    runtimeState = 'connected';
    await writePersistedColabConfig(
      {
        ...persisted,
        modelName: result.model,
        gpuName: gpuName ?? persisted.gpuName,
        serviceReachable: true,
        modelReady: true,
        gpuBusy: false,
        lastInferenceAt: new Date().toISOString(),
        lastError: null,
      },
      params.options,
    );

    return result;
  } catch (err) {
    if (err instanceof CompanionSecurityError) throw err;
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    const message = isTimeout
      ? `Colab inference timed out after ${Math.round(timeoutMs / 1000)}s.`
      : sanitizeErrorMessage(
          err instanceof Error ? err.message : 'Colab inference request failed.',
          token,
        );
    if (runtimeState === 'inference-running') {
      runtimeState =
        err instanceof Error && err.message.includes('Malformed JSON') ? 'error' : 'disconnected';
    }
    if (persisted) {
      await writePersistedColabConfig({ ...persisted, lastError: message }, params.options);
    }
    throw new Error(message, { cause: err });
  } finally {
    if (timer) clearTimeout(timer);
    inFlightColabInference = false;
  }
}
