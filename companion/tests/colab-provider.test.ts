import { COLAB_ALLOWED_TASKS, type WebsiteIntelligencePackage } from '@wis/shared-types';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  COLAB_MAX_UPLOAD_BYTES,
  clearColabProviderConfig,
  getColabRuntimeStatus,
  resetColabRuntimeStateForTests,
  runColabQwenInference,
  testColabConnection,
  updateColabProviderConfig,
  validateColabEndpointUrl,
} from '../src/colab-provider.js';
import {
  readLatestAiInterpretation,
  readLatestIntelligenceSnapshot,
  saveIntelligenceSnapshot,
  saveLatestAiInterpretation,
} from '../src/intelligence-store.js';
import { processJsonRpcMessage } from '../src/mcp-server.js';
import { runRoutedAiInterpretation } from '../src/model-router.js';
import { readColabBearerToken } from '../src/secret-store.js';
import { CompanionSecurityError } from '../src/security.js';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wis-colab-test-'));
  tempDirs.push(dir);
  return dir;
}

const SAMPLE_PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgo=';
const origEnv = { ...process.env };

function mockJsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  const textBody = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ 'content-type': 'application/json', ...headers }),
    text: () => Promise.resolve(textBody),
    json: () => Promise.resolve(body),
  } as unknown as Response;
}

function resolveFetchUrl(input: string | URL | Request): string {
  return typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
}

function createHealthyFetchMock(overrides?: {
  readonly statusBody?: unknown;
  readonly analyzeBody?: unknown;
}) {
  return vi.fn((input: string | URL | Request, _init?: RequestInit) => {
    const url = resolveFetchUrl(input);
    if (url.endsWith('/health')) {
      return Promise.resolve(
        mockJsonResponse(200, {
          status: 'ok',
          service: 'wis-colab-qwen-vl',
          timestamp_utc: '2026-12-14T12:00:00Z',
        }),
      );
    }
    if (url.endsWith('/v1/status')) {
      return Promise.resolve(
        mockJsonResponse(
          200,
          overrides?.statusBody ?? {
            status: 'ready',
            model: 'Qwen/Qwen3-VL-2B-Instruct',
            gpu: 'Tesla T4',
            limits: { max_upload_bytes: COLAB_MAX_UPLOAD_BYTES },
            supported_tasks: [...COLAB_ALLOWED_TASKS],
            busy: false,
            auth_token_configured: true,
          },
        ),
      );
    }
    if (url.endsWith('/v1/analyze-image')) {
      return Promise.resolve(
        mockJsonResponse(
          200,
          overrides?.analyzeBody ?? {
            task: 'website_screenshot',
            model: 'Qwen/Qwen3-VL-2B-Instruct',
            json_valid: true,
            processing_time_seconds: 1.42,
            output_tokens: 128,
            gpu_metrics: { device: 'Tesla T4', memory_allocated_mb: 5120 },
            image_preprocessing: { original_size: [1440, 900], processed_size: [1024, 640] },
            warnings: [],
            result: {
              summary: 'Dark editorial grid with violet primary CTA.',
              observed_evidence: ['Primary CTA button in violet accent band'],
              interpretations: ['High-contrast dark editorial hero hierarchy'],
              confidence: 'high',
              limitations: ['Static screenshot cannot capture hover transition easing curves.'],
              required_additional_evidence: ['Capture hover/active state keyframes in live tab'],
            },
          },
        ),
      );
    }
    return Promise.resolve(mockJsonResponse(404, { detail: 'Unexpected endpoint' }));
  });
}

afterEach(() => {
  process.env = { ...origEnv };
  resetColabRuntimeStateForTests();
  vi.restoreAllMocks();
});

afterAll(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

describe('Colab Qwen3-VL Provider (Mocked Contract & Security Verification)', () => {
  it('validates HTTPS ngrok tunnel URLs, blocks remote HTTP / private LAN / embedded creds, and allows explicit loopback HTTP dev mode', () => {
    expect(validateColabEndpointUrl('https://demo-worker.ngrok-free.app/')).toBe(
      'https://demo-worker.ngrok-free.app',
    );
    expect(() => validateColabEndpointUrl('http://demo-worker.ngrok-free.app', false)).toThrow(
      CompanionSecurityError,
    );
    expect(() => validateColabEndpointUrl('http://127.0.0.1:8000', false)).toThrow(
      CompanionSecurityError,
    );
    expect(validateColabEndpointUrl('http://127.0.0.1:8000/', true)).toBe('http://127.0.0.1:8000');
    expect(() => validateColabEndpointUrl('https://169.254.169.254', false)).toThrow(
      CompanionSecurityError,
    );
    expect(() => validateColabEndpointUrl('https://user:pass@example.com', false)).toThrow(
      CompanionSecurityError,
    );
  });

  it('stores bearer token locally without exposing it in status/config JSON and handles missing token cleanly', async () => {
    delete process.env['WIS_COLAB_TOKEN'];
    const baseDir = await makeTempDir();
    const secretToken = 'wis-inference-secret-998877';

    const urlOnly = await updateColabProviderConfig(
      { apiUrl: 'https://worker.ngrok-free.app' },
      { baseDir, disableOsKeychain: true },
    );
    expect(urlOnly.status).toBe('not-configured');
    expect(urlOnly.hasToken).toBe(false);

    const missingTokenProbe = await testColabConnection({ baseDir, disableOsKeychain: true });
    expect(missingTokenProbe.ok).toBe(false);
    expect(missingTokenProbe.status).toBe('not-configured');
    expect(missingTokenProbe.message).toMatch(/bearer token/i);

    const status = await updateColabProviderConfig(
      {
        apiUrl: 'https://worker.ngrok-free.app',
        bearerToken: secretToken,
      },
      { baseDir, disableOsKeychain: true },
    );

    expect(status.apiUrl).toBe('https://worker.ngrok-free.app');
    expect(status.hasToken).toBe(true);
    expect(status.status).toBe('disconnected');
    expect(JSON.stringify(status)).not.toContain(secretToken);

    const configRaw = await fs.readFile(path.join(baseDir, 'colab-config.json'), 'utf8');
    expect(configRaw).not.toContain(secretToken);

    const stored = await readColabBearerToken({ baseDir, disableOsKeychain: true });
    expect(stored.token).toBe(secretToken);

    const cleared = await clearColabProviderConfig({ baseDir, disableOsKeychain: true });
    expect(cleared.hasToken).toBe(false);
    expect(cleared.apiUrl).toBe('');
    expect(cleared.status).toBe('not-configured');
  });

  it('uses unauthenticated GET /health then authenticated GET /v1/status, never marking Ready from /health alone', async () => {
    delete process.env['WIS_COLAB_TOKEN'];
    const baseDir = await makeTempDir();
    const secretToken = 'wis-colab-status-token-123';
    const opts = { baseDir, disableOsKeychain: true, connectTimeoutMs: 500 };

    await updateColabProviderConfig(
      { apiUrl: 'https://worker.ngrok-free.app', bearerToken: secretToken },
      opts,
    );

    // 1. Healthy /health + /v1/status ready
    const healthyFetch = createHealthyFetchMock();
    vi.stubGlobal('fetch', healthyFetch);

    const okRes = await testColabConnection(opts);
    expect(okRes.ok).toBe(true);
    expect(okRes.status).toBe('connected');
    expect(okRes.modelName).toBe('Qwen/Qwen3-VL-2B-Instruct');
    expect(okRes.gpuName).toBe('Tesla T4');
    expect(okRes.serviceReachable).toBe(true);
    expect(okRes.modelReady).toBe(true);
    expect(okRes.supportedTasks).toEqual([...COLAB_ALLOWED_TASKS]);
    expect(JSON.stringify(okRes)).not.toContain(secretToken);

    // Verify GET /health did NOT receive Authorization, while GET /v1/status DID receive Bearer token
    expect(healthyFetch).toHaveBeenCalledTimes(2);
    const [healthCall, statusCall] = healthyFetch.mock.calls;
    expect(healthCall?.[0]).toBe('https://worker.ngrok-free.app/health');
    const healthHeaders = (healthCall?.[1]?.headers ?? {}) as Record<string, string>;
    expect(healthHeaders['Authorization']).toBeUndefined();

    expect(statusCall?.[0]).toBe('https://worker.ngrok-free.app/v1/status');
    const statusHeaders = (statusCall?.[1]?.headers ?? {}) as Record<string, string>;
    expect(statusHeaders['Authorization']).toBe(`Bearer ${secretToken}`);

    // 2. /health 200 alone when /v1/status returns network error -> service-reachable (NOT connected/Ready)
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string | URL | Request) => {
        const url = resolveFetchUrl(input);
        if (url.endsWith('/health')) {
          return Promise.resolve(
            mockJsonResponse(200, {
              status: 'ok',
              service: 'wis-colab-qwen-vl',
              timestamp_utc: '2026-12-14T12:00:00Z',
            }),
          );
        }
        return Promise.reject(new Error('Status socket reset'));
      }),
    );
    const reachOnly = await testColabConnection(opts);
    expect(reachOnly.ok).toBe(false);
    expect(reachOnly.status).toBe('service-reachable');
    expect(reachOnly.serviceReachable).toBe(true);
    expect(reachOnly.modelReady).toBe(false);

    // 3. /v1/status 401 invalid token -> auth-failed
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string | URL | Request) => {
        const url = resolveFetchUrl(input);
        if (url.endsWith('/health')) {
          return Promise.resolve(
            mockJsonResponse(200, { status: 'ok', service: 'wis', timestamp_utc: 'now' }),
          );
        }
        return Promise.resolve(mockJsonResponse(401, { detail: 'Invalid bearer token' }));
      }),
    );
    const authFail = await testColabConnection(opts);
    expect(authFail.ok).toBe(false);
    expect(authFail.status).toBe('auth-failed');
    expect(authFail.message).toContain('401');
    expect(authFail.message).not.toContain(secretToken);

    // 4. /v1/status 404 endpoint mismatch -> error
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string | URL | Request) => {
        const url = resolveFetchUrl(input);
        if (url.endsWith('/health')) {
          return Promise.resolve(
            mockJsonResponse(200, { status: 'ok', service: 'wis', timestamp_utc: 'now' }),
          );
        }
        return Promise.resolve(mockJsonResponse(404, { detail: 'Not Found' }));
      }),
    );
    const mismatch404 = await testColabConnection(opts);
    expect(mismatch404.ok).toBe(false);
    expect(mismatch404.status).toBe('error');
    expect(mismatch404.message).toMatch(/endpoint mismatch/i);

    // 5. /v1/status 503 model not loaded -> model-not-ready
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string | URL | Request) => {
        const url = resolveFetchUrl(input);
        if (url.endsWith('/health')) {
          return Promise.resolve(
            mockJsonResponse(200, { status: 'ok', service: 'wis', timestamp_utc: 'now' }),
          );
        }
        return Promise.resolve(mockJsonResponse(503, { detail: 'Model weights loading' }));
      }),
    );
    const notReady = await testColabConnection(opts);
    expect(notReady.ok).toBe(false);
    expect(notReady.status).toBe('model-not-ready');

    // 6. /v1/status busy: true or HTTP 429 -> gpu-busy
    vi.stubGlobal(
      'fetch',
      createHealthyFetchMock({
        statusBody: {
          status: 'busy',
          model: 'Qwen/Qwen3-VL-2B-Instruct',
          gpu: 'Tesla T4',
          busy: true,
          auth_token_configured: true,
        },
      }),
    );
    const busyRes = await testColabConnection(opts);
    expect(busyRes.ok).toBe(false);
    expect(busyRes.status).toBe('gpu-busy');
    expect(busyRes.gpuName).toBe('Tesla T4');

    // 7. Expired tunnel (530 & ngrok HTML 404 ERR_NGROK_3200) -> tunnel-expired
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockJsonResponse(530, 'Tunnel offline')));
    const expired530 = await testColabConnection(opts);
    expect(expired530.ok).toBe(false);
    expect(expired530.status).toBe('tunnel-expired');

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        mockJsonResponse(404, '<html>ERR_NGROK_3200: Endpoint is offline</html>', {
          'content-type': 'text/html',
        }),
      ),
    );
    const expiredNgrok = await testColabConnection(opts);
    expect(expiredNgrok.ok).toBe(false);
    expect(expiredNgrok.status).toBe('tunnel-expired');

    // 8. Malformed JSON from /v1/status -> error
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string | URL | Request) => {
        const url = resolveFetchUrl(input);
        if (url.endsWith('/health')) {
          return Promise.resolve(
            mockJsonResponse(200, { status: 'ok', service: 'wis', timestamp_utc: 'now' }),
          );
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          text: () => Promise.resolve('{invalid-json'),
        } as unknown as Response);
      }),
    );
    const badJson = await testColabConnection(opts);
    expect(badJson.ok).toBe(false);
    expect(badJson.status).toBe('error');
    expect(badJson.message).toMatch(/malformed json/i);

    // 9. Network timeout -> disconnected
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(Object.assign(new Error('Aborted'), { name: 'AbortError' })),
    );
    const timedOut = await testColabConnection(opts);
    expect(timedOut.ok).toBe(false);
    expect(timedOut.status).toBe('disconnected');
    expect(timedOut.message).toMatch(/timed out/i);
  });

  it('sends multipart POST /v1/analyze-image with FormData fields, Bearer token, no manual Content-Type, all allowed tasks, and parses envelope', async () => {
    delete process.env['WIS_COLAB_TOKEN'];
    const baseDir = await makeTempDir();
    const secretToken = 'wis-multipart-secret-777';
    const opts = { baseDir, disableOsKeychain: true };

    await updateColabProviderConfig(
      { apiUrl: 'https://qwen-worker.ngrok-free.app', bearerToken: secretToken },
      opts,
    );

    const capturedForms: {
      readonly url: string;
      readonly headers: Record<string, string>;
      readonly formData: FormData;
    }[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn((input: string | URL | Request, init?: RequestInit) => {
        const url = resolveFetchUrl(input);
        if (url.endsWith('/v1/analyze-image')) {
          capturedForms.push({
            url,
            headers: (init?.headers ?? {}) as Record<string, string>,
            formData: init?.body as FormData,
          });
          const rawTask = (init?.body as FormData).get('task');
          const requestedTask = typeof rawTask === 'string' ? rawTask : '';
          return Promise.resolve(
            mockJsonResponse(200, {
              task: requestedTask,
              model: 'Qwen/Qwen3-VL-2B-Instruct',
              json_valid: true,
              processing_time_seconds: 1.15,
              output_tokens: 140,
              gpu_metrics: { device: 'Tesla T4' },
              image_preprocessing: { width: 1024, height: 640 },
              warnings: [],
              result: {
                summary: `Completed ${requestedTask}`,
                observed_evidence: ['Header sticky bar visible'],
                interpretations: ['Editorial card rhythm with 24px gap feel'],
                confidence: 'medium',
                limitations: ['Single frame only'],
                required_additional_evidence: ['Scroll sequence needed'],
              },
            }),
          );
        }
        return Promise.resolve(mockJsonResponse(404, {}));
      }),
    );

    for (const allowedTask of COLAB_ALLOWED_TASKS) {
      const res = await runColabQwenInference({
        promptText: 'Inspect layout',
        task: 'vision',
        colabTask: allowedTask,
        maxDimension: 1024,
        maxNewTokens: 512,
        pageUrl: 'https://example.test/landing',
        evidenceSummary: 'Viewport: 1440x900',
        screenshotDataUrl: SAMPLE_PNG_DATA_URL,
        options: opts,
      });

      expect(res.task).toBe(allowedTask);
      expect(res.summary).toBe(`Completed ${allowedTask}`);
      expect(res.observedEvidence).toEqual(['Header sticky bar visible']);
      expect(res.interpretations).toEqual(['Editorial card rhythm with 24px gap feel']);
      expect(res.confidence).toBe('medium');
      expect(res.limitations).toEqual(['Single frame only']);
      expect(res.requiredAdditionalEvidence).toEqual(['Scroll sequence needed']);
      expect(res.usage?.outputTokens).toBe(140);
    }

    expect(capturedForms).toHaveLength(COLAB_ALLOWED_TASKS.length);
    const first = capturedForms[0]!;
    expect(first.url).toBe('https://qwen-worker.ngrok-free.app/v1/analyze-image');
    expect(first.headers['Authorization']).toBe(`Bearer ${secretToken}`);
    expect(first.headers['Content-Type']).toBeUndefined();
    expect(first.headers['content-type']).toBeUndefined();
    expect(first.formData).toBeInstanceOf(FormData);
    const fileField = first.formData.get('file');
    expect(fileField).toBeTruthy();
    expect(first.formData.get('task')).toBe('website_screenshot');
    expect(first.formData.get('max_dimension')).toBe('1024');
    expect(first.formData.get('max_new_tokens')).toBe('512');
    const extraContextVal = first.formData.get('extra_context');
    expect(typeof extraContextVal === 'string' ? extraContextVal : '').toContain(
      'Viewport: 1440x900',
    );

    // Missing token -> COLAB_NOT_CONFIGURED
    await clearColabProviderConfig(opts);
    await expect(
      runColabQwenInference({
        promptText: 'No auth',
        task: 'vision',
        pageUrl: 'https://example.test',
        evidenceSummary: 'obs',
        screenshotDataUrl: SAMPLE_PNG_DATA_URL,
        options: opts,
      }),
    ).rejects.toThrow(/not configured/i);
  });

  it('maps inference error codes (413, 415, 429 busy, 503 model not loaded, 404 mismatch, 401, 500, malformed JSON) cleanly', async () => {
    delete process.env['WIS_COLAB_TOKEN'];
    const baseDir = await makeTempDir();
    const secretToken = 'wis-err-token-456';
    const opts = { baseDir, disableOsKeychain: true };

    await updateColabProviderConfig(
      { apiUrl: 'https://qwen-worker.ngrok-free.app', bearerToken: secretToken },
      opts,
    );

    // Unsupported format rejected client-side before upload (415)
    await expect(
      runColabQwenInference({
        promptText: 'Bad format',
        task: 'vision',
        pageUrl: 'https://example.test',
        evidenceSummary: 'obs',
        screenshotDataUrl:
          'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
        options: opts,
      }),
    ).rejects.toThrow(/PNG, JPG\/JPEG, and WEBP/i);

    // > 10 MB upload rejected client-side (413)
    const oversizedBase64 = Buffer.alloc(COLAB_MAX_UPLOAD_BYTES + 128, 1).toString('base64');
    await expect(
      runColabQwenInference({
        promptText: 'Too big',
        task: 'vision',
        pageUrl: 'https://example.test',
        evidenceSummary: 'obs',
        screenshotDataUrl: `data:image/png;base64,${oversizedBase64}`,
        options: opts,
      }),
    ).rejects.toThrow(/10 MB/i);

    // 429 busy
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(mockJsonResponse(429, { detail: 'GPU busy' })),
    );
    await expect(
      runColabQwenInference({
        promptText: 'Busy test',
        task: 'vision',
        pageUrl: 'https://example.test',
        evidenceSummary: 'obs',
        screenshotDataUrl: SAMPLE_PNG_DATA_URL,
        options: opts,
      }),
    ).rejects.toThrow(/429/);
    expect((await getColabRuntimeStatus(opts)).status).toBe('gpu-busy');

    // 503 model not loaded
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(mockJsonResponse(503, { detail: 'Model not loaded' })),
    );
    await expect(
      runColabQwenInference({
        promptText: 'Not loaded test',
        task: 'vision',
        pageUrl: 'https://example.test',
        evidenceSummary: 'obs',
        screenshotDataUrl: SAMPLE_PNG_DATA_URL,
        options: opts,
      }),
    ).rejects.toThrow(/503/);
    expect((await getColabRuntimeStatus(opts)).status).toBe('model-not-ready');

    // 404 endpoint mismatch
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(mockJsonResponse(404, { detail: 'Not Found' })),
    );
    await expect(
      runColabQwenInference({
        promptText: '404 test',
        task: 'vision',
        pageUrl: 'https://example.test',
        evidenceSummary: 'obs',
        screenshotDataUrl: SAMPLE_PNG_DATA_URL,
        options: opts,
      }),
    ).rejects.toThrow(/endpoint mismatch/i);

    // 401 auth failed
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(mockJsonResponse(401, { detail: 'Unauthorized' })),
    );
    await expect(
      runColabQwenInference({
        promptText: '401 test',
        task: 'vision',
        pageUrl: 'https://example.test',
        evidenceSummary: 'obs',
        screenshotDataUrl: SAMPLE_PNG_DATA_URL,
        options: opts,
      }),
    ).rejects.toThrow(/401/);
    expect((await getColabRuntimeStatus(opts)).status).toBe('auth-failed');

    // 500 internal error
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(mockJsonResponse(500, { detail: 'CUDA OOM' })),
    );
    await expect(
      runColabQwenInference({
        promptText: '500 test',
        task: 'vision',
        pageUrl: 'https://example.test',
        evidenceSummary: 'obs',
        screenshotDataUrl: SAMPLE_PNG_DATA_URL,
        options: opts,
      }),
    ).rejects.toThrow(/500/);

    // Malformed JSON envelope
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: () => Promise.resolve('not-json'),
      }),
    );
    await expect(
      runColabQwenInference({
        promptText: 'Bad JSON test',
        task: 'vision',
        pageUrl: 'https://example.test',
        evidenceSummary: 'obs',
        screenshotDataUrl: SAMPLE_PNG_DATA_URL,
        options: opts,
      }),
    ).rejects.toThrow(/malformed json/i);
  });

  it('routes screenshot vision to Ready Colab worker, enforces consent, blocks concurrent inference, and serves MCP without token leakage', async () => {
    delete process.env['WIS_COLAB_TOKEN'];
    const baseDir = await makeTempDir();
    const intelRootParent = await makeTempDir();
    const secretToken = 'colab-bearer-never-leak-777';
    const opts = { baseDir, disableOsKeychain: true };

    await updateColabProviderConfig(
      { apiUrl: 'https://qwen-worker.ngrok-free.app', bearerToken: secretToken },
      opts,
    );

    vi.stubGlobal('fetch', createHealthyFetchMock());
    const health = await testColabConnection(opts);
    expect(health.ok).toBe(true);
    expect(health.status).toBe('connected');

    // Enforce explicit screenshot consent before calling Colab
    await expect(
      runRoutedAiInterpretation(
        {
          task: 'vision',
          pageUrl: 'https://example.test/hero',
          prompt: 'Analyze visual hierarchy',
          evidenceSummary: 'Viewport: 1440x900\nColors: #6D28D9',
          screenshotDataUrl: SAMPLE_PNG_DATA_URL,
        },
        {
          mode: 'hybrid-balanced',
          visionProvider: 'colab-qwen-vl',
          reasoningProvider: 'gemini',
          promptProvider: 'gemini',
          allowScreenshotTransmission: false,
        },
        opts,
      ),
    ).rejects.toThrow(/explicit opt-in/i);

    const visionResult = await runRoutedAiInterpretation(
      {
        task: 'vision',
        pageUrl: 'https://example.test/hero',
        prompt: 'Analyze visual hierarchy',
        evidenceSummary: 'Viewport: 1440x900\nColors: #6D28D9',
        screenshotDataUrl: SAMPLE_PNG_DATA_URL,
      },
      {
        mode: 'hybrid-balanced',
        visionProvider: 'colab-qwen-vl',
        reasoningProvider: 'gemini',
        promptProvider: 'gemini',
        allowScreenshotTransmission: true,
      },
      opts,
    );

    expect(visionResult.ok).toBe(true);
    expect(visionResult.provider).toBe('colab-qwen-vl');
    expect(visionResult.model).toBe('Qwen/Qwen3-VL-2B-Instruct');
    expect(visionResult.classifiedFindings?.[0]?.classification).toBe('observed');
    expect(visionResult.classifiedFindings?.[0]?.text).toBe('Viewport: 1440x900');
    expect(
      visionResult.classifiedFindings?.some(
        (f) => f.classification === 'inferred' && f.text.includes('editorial'),
      ),
    ).toBe(true);
    expect(visionResult.unknowns).toContain('Capture hover/active state keyframes in live tab');

    // Verify duplicate concurrent inference is rejected cleanly
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async () => {
        await firstGate;
        return mockJsonResponse(200, {
          task: 'website_screenshot',
          model: 'Qwen/Qwen3-VL-2B-Instruct',
          json_valid: true,
          result: { summary: 'done', observed_evidence: [], interpretations: [] },
        });
      }),
    );

    const p1 = runColabQwenInference({
      promptText: 'first',
      task: 'vision',
      pageUrl: 'https://example.test/hero',
      evidenceSummary: 'obs',
      screenshotDataUrl: SAMPLE_PNG_DATA_URL,
      options: opts,
    });
    await expect(
      runColabQwenInference({
        promptText: 'second',
        task: 'vision',
        pageUrl: 'https://example.test/hero',
        evidenceSummary: 'obs',
        screenshotDataUrl: SAMPLE_PNG_DATA_URL,
        options: opts,
      }),
    ).rejects.toThrow(/already running/i);
    releaseFirst();
    await p1;

    const snapshot: WebsiteIntelligencePackage = {
      schemaVersion: '1.0.0',
      id: 'snap-colab-01',
      createdAt: '2026-12-14T10:00:00.000Z',
      pageUrl: 'https://example.test/hero',
      pageTitle: 'Hero Fixture',
      viewport: { width: 1440, height: 900, devicePixelRatio: 1 },
      designMarkdown: '# Design System\nObserved: #6D28D9',
      designSystem: null,
      motion: null,
      interactions: [],
      responsive: null,
      assets: null,
      accessibility: null,
      selectedElement: null,
      technologies: [],
      screenshots: [],
      motionFrames: [],
      effectBriefs: [],
      recreationPrompt: '# Recreate Hero Fixture',
      missingData: [],
      limitations: [],
    };
    await saveIntelligenceSnapshot(intelRootParent, snapshot);
    const savedAi = await saveLatestAiInterpretation(intelRootParent, visionResult);
    expect(savedAi.enrichedSnapshotId).toBe('snap-colab-01');

    const latestSnap = await readLatestIntelligenceSnapshot(intelRootParent);
    expect(latestSnap?.designMarkdown).toContain('AI Visual Interpretation (Inferred');
    expect(latestSnap?.aiInterpretation?.provider).toBe('colab-qwen-vl');
    expect(JSON.stringify(latestSnap)).not.toContain(secretToken);

    const storedAi = await readLatestAiInterpretation(intelRootParent);
    expect(storedAi?.provider).toBe('colab-qwen-vl');

    const mcpResp = await processJsonRpcMessage(intelRootParent, {
      jsonrpc: '2.0',
      id: 42,
      method: 'tools/call',
      params: { name: 'get_ai_interpretation', arguments: {} },
    });
    const mcpText = (mcpResp as { result: { content: { text: string }[] } }).result.content[0]!
      .text;
    expect(mcpText).not.toContain(secretToken);
    expect(mcpText).not.toContain('qwen-worker.ngrok-free.app');
    const mcpJson = JSON.parse(mcpText) as {
      available: boolean;
      provider: string;
      classifiedFindings: unknown[];
    };
    expect(mcpJson.available).toBe(true);
    expect(mcpJson.provider).toBe('colab-qwen-vl');
    expect(mcpJson.classifiedFindings.length).toBeGreaterThan(0);

    const postStatus = await getColabRuntimeStatus(opts);
    expect(postStatus.lastInferenceAt).not.toBeNull();
  });
});
