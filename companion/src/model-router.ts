import type {
  AiInterpretationRequest,
  AiInterpretationResult,
  AiProviderId,
  AiProviderStatus,
  AiRoutingPreferences,
  ClassifiedAiFinding,
  ColabRuntimeConfigStatus,
  GeminiConfigUpdateRequest,
  GeminiRuntimeConfigStatus,
  GeminiTestConnectionResult,
} from '@wis/shared-types';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_COLAB_MODEL,
  getColabRuntimeStatus,
  runColabQwenInference,
  type ColabProviderOptions,
} from './colab-provider.js';
import { getDefaultCompanionDir } from './config.js';
import {
  clearGeminiApiKey,
  getGeminiApiKeyStatus,
  readGeminiApiKey,
  saveGeminiApiKey,
  type SecretStoreOptions,
} from './secret-store.js';
import { CompanionSecurityError } from './security.js';

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_CONFIG_FILENAME = 'gemini-config.json';

interface PersistedGeminiConfig {
  readonly model: string;
  readonly lastCheckedAt: string | null;
  readonly lastError: string | null;
}

const DEFAULT_PREFERENCES: AiRoutingPreferences = {
  mode: 'hybrid-balanced',
  visionProvider: 'gemini',
  reasoningProvider: 'gemini',
  promptProvider: 'gemini',
  visionModel: DEFAULT_GEMINI_MODEL,
  reasoningModel: DEFAULT_GEMINI_MODEL,
  promptModel: DEFAULT_GEMINI_MODEL,
  allowScreenshotTransmission: false,
};

const AI_REQUEST_TIMEOUT_MS = 25_000;

export async function readAiRoutingPreferences(configPath?: string): Promise<AiRoutingPreferences> {
  const filePath = configPath ?? path.join(getDefaultCompanionDir(), 'ai-routing-prefs.json');
  try {
    const raw = JSON.parse(await fs.readFile(filePath, 'utf8')) as Partial<AiRoutingPreferences>;
    return {
      ...DEFAULT_PREFERENCES,
      ...(raw.mode ? { mode: raw.mode } : {}),
      ...(raw.visionProvider ? { visionProvider: raw.visionProvider } : {}),
      ...(raw.reasoningProvider ? { reasoningProvider: raw.reasoningProvider } : {}),
      ...(raw.promptProvider ? { promptProvider: raw.promptProvider } : {}),
      ...(typeof raw.visionModel === 'string' && raw.visionModel.trim()
        ? { visionModel: raw.visionModel.trim() }
        : {}),
      ...(typeof raw.reasoningModel === 'string' && raw.reasoningModel.trim()
        ? { reasoningModel: raw.reasoningModel.trim() }
        : {}),
      ...(typeof raw.promptModel === 'string' && raw.promptModel.trim()
        ? { promptModel: raw.promptModel.trim() }
        : {}),
      allowScreenshotTransmission: Boolean(raw.allowScreenshotTransmission),
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export async function writeAiRoutingPreferences(
  patch: Partial<AiRoutingPreferences>,
  configPath?: string,
): Promise<AiRoutingPreferences> {
  const filePath = configPath ?? path.join(getDefaultCompanionDir(), 'ai-routing-prefs.json');
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const current = await readAiRoutingPreferences(filePath);
  const next: AiRoutingPreferences = {
    ...current,
    ...(patch.mode === 'hybrid-balanced' || patch.mode === 'offline-only' || patch.mode === 'manual'
      ? { mode: patch.mode }
      : {}),
    ...(patch.visionProvider ? { visionProvider: patch.visionProvider } : {}),
    ...(patch.reasoningProvider ? { reasoningProvider: patch.reasoningProvider } : {}),
    ...(patch.promptProvider ? { promptProvider: patch.promptProvider } : {}),
    ...(patch.visionModel !== undefined ? { visionModel: patch.visionModel.trim() } : {}),
    ...(patch.reasoningModel !== undefined ? { reasoningModel: patch.reasoningModel.trim() } : {}),
    ...(patch.promptModel !== undefined ? { promptModel: patch.promptModel.trim() } : {}),
    ...(typeof patch.allowScreenshotTransmission === 'boolean'
      ? { allowScreenshotTransmission: patch.allowScreenshotTransmission }
      : {}),
  };
  await fs.writeFile(filePath, JSON.stringify(next, null, 2), { mode: 0o600 });
  return next;
}

async function readPersistedGeminiConfig(
  options?: SecretStoreOptions,
): Promise<PersistedGeminiConfig> {
  const envModel = process.env['WIS_GEMINI_MODEL']?.trim() || DEFAULT_GEMINI_MODEL;
  const filePath = path.join(options?.baseDir ?? getDefaultCompanionDir(), GEMINI_CONFIG_FILENAME);
  try {
    const parsed = JSON.parse(
      await fs.readFile(filePath, 'utf8'),
    ) as Partial<PersistedGeminiConfig>;
    return {
      model:
        typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model.trim() : envModel,
      lastCheckedAt: typeof parsed.lastCheckedAt === 'string' ? parsed.lastCheckedAt : null,
      lastError: typeof parsed.lastError === 'string' ? parsed.lastError : null,
    };
  } catch {
    return {
      model: envModel,
      lastCheckedAt: null,
      lastError: null,
    };
  }
}

async function writePersistedGeminiConfig(
  config: PersistedGeminiConfig,
  options?: SecretStoreOptions,
): Promise<void> {
  const filePath = path.join(options?.baseDir ?? getDefaultCompanionDir(), GEMINI_CONFIG_FILENAME);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(config, null, 2), { encoding: 'utf8', mode: 0o600 });
}

export async function getGeminiRuntimeStatus(
  options?: SecretStoreOptions,
): Promise<GeminiRuntimeConfigStatus> {
  const persisted = await readPersistedGeminiConfig(options);
  const keyStatus = await getGeminiApiKeyStatus(options);
  return {
    hasApiKey: keyStatus.hasApiKey,
    keyStorageBackend: keyStatus.backend,
    model: persisted.model,
    lastCheckedAt: persisted.lastCheckedAt,
    lastError: persisted.lastError,
  };
}

export async function updateGeminiProviderConfig(
  patch: GeminiConfigUpdateRequest,
  options?: SecretStoreOptions,
): Promise<GeminiRuntimeConfigStatus> {
  const current = await readPersistedGeminiConfig(options);
  if (patch.apiKey !== undefined) {
    await saveGeminiApiKey(patch.apiKey, options);
  }
  const nextModel =
    typeof patch.model === 'string' && patch.model.trim() ? patch.model.trim() : current.model;
  await writePersistedGeminiConfig(
    {
      model: nextModel,
      lastCheckedAt: current.lastCheckedAt,
      lastError: null,
    },
    options,
  );
  return getGeminiRuntimeStatus(options);
}

export async function clearGeminiProviderConfig(
  options?: SecretStoreOptions,
): Promise<GeminiRuntimeConfigStatus> {
  await clearGeminiApiKey(options);
  await writePersistedGeminiConfig(
    {
      model: DEFAULT_GEMINI_MODEL,
      lastCheckedAt: null,
      lastError: null,
    },
    options,
  );
  return getGeminiRuntimeStatus(options);
}

export async function testGeminiConnection(
  options?: SecretStoreOptions,
): Promise<GeminiTestConnectionResult> {
  const startMs = Date.now();
  const persisted = await readPersistedGeminiConfig(options);
  const { apiKey } = await readGeminiApiKey(options);
  if (!apiKey) {
    const gemini = await getGeminiRuntimeStatus(options);
    return {
      ok: false,
      latencyMs: Date.now() - startMs,
      model: persisted.model,
      message: 'Configure your Google Gemini API key first (from aistudio.google.com/apikey).',
      gemini,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(persisted.model)}`;
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        'x-goog-api-key': apiKey,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    const checkedAt = new Date().toISOString();
    if (!res.ok) {
      const msg =
        res.status === 400 || res.status === 401 || res.status === 403
          ? `Gemini rejected the API key (HTTP ${res.status}). Check your key at aistudio.google.com/apikey.`
          : `Gemini model check failed (HTTP ${res.status}).`;
      await writePersistedGeminiConfig(
        { ...persisted, lastCheckedAt: checkedAt, lastError: msg },
        options,
      );
      const gemini = await getGeminiRuntimeStatus(options);
      return {
        ok: false,
        latencyMs: Date.now() - startMs,
        model: persisted.model,
        message: msg,
        gemini,
      };
    }

    await writePersistedGeminiConfig(
      { ...persisted, lastCheckedAt: checkedAt, lastError: null },
      options,
    );
    const gemini = await getGeminiRuntimeStatus(options);
    return {
      ok: true,
      latencyMs: Date.now() - startMs,
      model: persisted.model,
      message: `Connected to Google Gemini (${persisted.model}).`,
      gemini,
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'Gemini connection check timed out after 10s.'
        : 'Unable to reach Google Gemini API. Check your internet connection.';
    await writePersistedGeminiConfig(
      { ...persisted, lastCheckedAt: new Date().toISOString(), lastError: msg },
      options,
    );
    const gemini = await getGeminiRuntimeStatus(options);
    return {
      ok: false,
      latencyMs: Date.now() - startMs,
      model: persisted.model,
      message: msg,
      gemini,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function getAiProviderStatuses(colabOptions?: ColabProviderOptions): Promise<{
  readonly providers: readonly AiProviderStatus[];
  readonly gemini: GeminiRuntimeConfigStatus;
  readonly colab: ColabRuntimeConfigStatus;
}> {
  const gemini = await getGeminiRuntimeStatus(colabOptions);
  const hasGemini = gemini.hasApiKey;
  const openAiBase = process.env['WIS_AI_BASE_URL']?.trim();
  const hasOpenAi = Boolean(openAiBase && process.env['WIS_AI_API_KEY']?.trim());
  const colab = await getColabRuntimeStatus(colabOptions);
  const colabConfigured = Boolean(colab.apiUrl && colab.hasToken);
  const colabStateNote = (() => {
    switch (colab.status) {
      case 'not-configured':
        return 'Temporary GPU worker (manual start). Configure HTTPS ngrok tunnel URL & bearer token in AI & MCP settings.';
      case 'connected':
        return `Ready on temporary Colab worker (${colab.modelName || DEFAULT_COLAB_MODEL}${colab.gpuName ? ` · ${colab.gpuName}` : ''}).`;
      case 'inference-running':
        return `Running inference on temporary Colab worker (${colab.modelName || DEFAULT_COLAB_MODEL}).`;
      case 'service-reachable':
        return (
          colab.lastError ||
          'Colab /health is reachable, but /v1/status has not confirmed model readiness.'
        );
      case 'model-not-ready':
        return (
          colab.lastError ||
          'Colab service is reachable, but the Qwen3-VL model is still loading or not ready.'
        );
      case 'gpu-busy':
        return colab.lastError || 'Colab GPU worker is currently busy with another request.';
      case 'auth-failed':
        return (
          colab.lastError || 'Authentication failed on /v1/status. Verify your Colab bearer token.'
        );
      case 'tunnel-expired':
        return (
          colab.lastError ||
          'Colab ngrok tunnel expired or offline. Restart Colab notebook and update the URL.'
        );
      default:
        return (
          colab.lastError ||
          'Configured but not currently ready. Start Colab notebook manually and click Test Connection.'
        );
    }
  })();

  const providers: AiProviderStatus[] = [
    {
      id: 'offline-deterministic',
      label: 'Offline Deterministic Synthesizer',
      available: true,
      configured: true,
      defaultModel: 'deterministic-v1',
      note: 'Always available offline with zero external requests or API cost.',
    },
    {
      id: 'colab-qwen-vl',
      label: 'Google Colab Qwen3-VL (On-Demand GPU Vision)',
      available: colab.status === 'connected',
      configured: colabConfigured,
      defaultModel: colab.modelName || DEFAULT_COLAB_MODEL,
      note: colabStateNote,
    },
    {
      id: 'gemini',
      label: 'Google Gemini (Vision + Reasoning)',
      available: hasGemini,
      configured: hasGemini,
      defaultModel: gemini.model || DEFAULT_GEMINI_MODEL,
      note: hasGemini
        ? `Configured via ${gemini.keyStorageBackend} (${gemini.model || DEFAULT_GEMINI_MODEL}).`
        : 'Paste your free-tier Gemini API key from aistudio.google.com/apikey in Settings -> AI & MCP.',
    },
    {
      id: 'openai-compatible',
      label: 'OpenAI-Compatible Hosted Endpoint',
      available: hasOpenAi,
      configured: hasOpenAi,
      defaultModel: process.env['WIS_AI_MODEL']?.trim() || 'Qwen/Qwen3-VL-8B-Instruct',
      note: hasOpenAi
        ? `Configured via WIS_AI_BASE_URL (${openAiBase}).`
        : 'Set WIS_AI_BASE_URL and WIS_AI_API_KEY in OS environment to enable hosted/custom endpoints.',
    },
  ];

  return { providers, gemini, colab };
}

function chooseProviderAndModel(
  req: AiInterpretationRequest,
  prefs: AiRoutingPreferences,
  statuses: readonly AiProviderStatus[],
): { readonly provider: AiProviderId; readonly model: string; readonly fallbackReason?: string } {
  if (prefs.mode === 'offline-only') {
    return {
      provider: 'offline-deterministic',
      model: 'deterministic-v1',
      fallbackReason: 'AI routing mode is set to offline-only.',
    };
  }

  const statusMap = new Map(statuses.map((s) => [s.id, s]));
  const preferred =
    req.providerOverride ??
    (req.task === 'vision'
      ? prefs.visionProvider
      : req.task === 'reasoning'
        ? prefs.reasoningProvider
        : prefs.promptProvider);

  const requestedModel =
    req.modelOverride?.trim() ||
    (req.task === 'vision'
      ? prefs.visionModel
      : req.task === 'reasoning'
        ? prefs.reasoningModel
        : prefs.promptModel);

  const isUsable = (id: AiProviderId): boolean => {
    const st = statusMap.get(id);
    if (!st) return false;
    if (id === 'colab-qwen-vl') {
      // In manual mode or explicit override, allow configured Colab even before explicit health probe;
      // in hybrid-balanced mode, prefer Colab only when connected.
      if (req.providerOverride === 'colab-qwen-vl' || prefs.mode === 'manual') {
        return st.configured;
      }
      return st.configured && st.available;
    }
    return st.configured;
  };

  // Hybrid + Balanced intelligent task routing:
  // - Screenshot visual interpretation -> Colab Qwen3-VL when connected, then Gemini, then OpenAI-compatible
  // - Complex reasoning & recreation prompt synthesis -> Gemini when configured, then Colab when connected, then OpenAI-compatible
  if (prefs.mode === 'hybrid-balanced' && !req.providerOverride) {
    const priorityOrder: readonly AiProviderId[] = Array.from(
      new Set<AiProviderId>([preferred, 'gemini', 'colab-qwen-vl', 'openai-compatible']),
    );

    for (const candidate of priorityOrder) {
      if (isUsable(candidate)) {
        const st = statusMap.get(candidate)!;
        return {
          provider: candidate,
          model: candidate === preferred && requestedModel ? requestedModel : st.defaultModel,
          ...(candidate !== preferred
            ? {
                fallbackReason: `Preferred provider "${preferred}" not active; routed ${req.task} task to ${st.label}.`,
              }
            : {}),
        };
      }
    }
  } else if (isUsable(preferred)) {
    const chosenStatus = statusMap.get(preferred)!;
    return {
      provider: preferred,
      model: requestedModel || chosenStatus.defaultModel,
    };
  }

  return {
    provider: 'offline-deterministic',
    model: 'deterministic-v1',
    fallbackReason: `No connected/configured external AI provider available (checked Colab Qwen3-VL, GEMINI_API_KEY, and WIS_AI_API_KEY). Returned deterministic analysis without external calls.`,
  };
}

function buildStructuredPrompt(req: AiInterpretationRequest): string {
  return [
    `You are a design-engineering analyst helping recreate a UI or effect in Antigravity.`,
    `Task: ${req.task} | Reference URL: ${req.pageUrl}`,
    `User Request: ${req.prompt}`,
    ``,
    `Browser-Observed Evidence (Authoritative — takes precedence over visual guesses):`,
    req.evidenceSummary.slice(0, 14_000),
    ``,
    `STRICT EVIDENCE RULES:`,
    `- NEVER invent exact CSS values not measured in the browser evidence above.`,
    `- NEVER invent DOM selectors or hidden component structures.`,
    `- NEVER invent animation durations, delays, or easing curves from a static screenshot.`,
    `- NEVER claim hover/click/scroll interactions unless observed in the browser evidence.`,
    `- NEVER claim framework or library usage without supporting evidence.`,
    `- Clearly label visual judgments as interpretations/inferences and list gaps in "unknowns".`,
    ``,
    `Respond in valid JSON ONLY matching this exact schema:`,
    `{`,
    `  "observedFacts": ["string"],`,
    `  "aiInterpretations": ["string"],`,
    `  "inferences": ["string"],`,
    `  "unknowns": ["string"],`,
    `  "summaryMarkdown": "string"`,
    `}`,
  ].join('\n');
}

function extractBrowserObservedLines(evidenceSummary: string): readonly string[] {
  return evidenceSummary
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 14);
}

function buildClassifiedFindings(params: {
  readonly browserObserved: readonly string[];
  readonly aiInterpretations: readonly string[];
  readonly inferences: readonly string[];
  readonly unknowns: readonly string[];
  readonly providerLabel: string;
}): readonly ClassifiedAiFinding[] {
  const out: ClassifiedAiFinding[] = [];
  for (const line of params.browserObserved) {
    out.push({
      text: line,
      classification: 'observed',
      source: 'Browser DOM/CSS/Motion Extraction (Authoritative)',
    });
  }
  for (const interp of params.aiInterpretations) {
    out.push({
      text: interp,
      classification: 'inferred',
      source: `${params.providerLabel} (AI Visual/Design Interpretation)`,
    });
  }
  for (const inf of params.inferences) {
    out.push({
      text: inf,
      classification: 'inferred',
      source: `${params.providerLabel} (AI Inference)`,
    });
  }
  for (const unk of params.unknowns) {
    out.push({
      text: unk,
      classification: 'unknown',
      source: 'Unestablished / Requires Verification',
    });
  }
  return out;
}

function parseAiJsonSections(rawText: string): {
  readonly observedFacts: readonly string[];
  readonly aiInterpretations: readonly string[];
  readonly inferences: readonly string[];
  readonly unknowns: readonly string[];
  readonly summaryMarkdown: string;
} {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '');
  try {
    const parsed = JSON.parse(cleaned) as Partial<{
      observedFacts: unknown;
      aiInterpretations: unknown;
      inferences: unknown;
      unknowns: unknown;
      summaryMarkdown: unknown;
    }>;
    const toStrArr = (v: unknown) =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
    return {
      observedFacts: toStrArr(parsed.observedFacts),
      aiInterpretations: toStrArr(parsed.aiInterpretations),
      inferences: toStrArr(parsed.inferences),
      unknowns: toStrArr(parsed.unknowns),
      summaryMarkdown:
        typeof parsed.summaryMarkdown === 'string' && parsed.summaryMarkdown.trim()
          ? parsed.summaryMarkdown
          : cleaned,
    };
  } catch {
    return {
      observedFacts: [],
      aiInterpretations: [cleaned.slice(0, 4000)],
      inferences: [],
      unknowns: ['Model response was plain text instead of strict JSON.'],
      summaryMarkdown: cleaned,
    };
  }
}

export async function runRoutedAiInterpretation(
  req: AiInterpretationRequest,
  prefs: AiRoutingPreferences,
  colabOptions?: ColabProviderOptions,
): Promise<AiInterpretationResult> {
  const startMs = Date.now();
  const { providers: statuses } = await getAiProviderStatuses(colabOptions);
  const route = chooseProviderAndModel(req, prefs, statuses);
  const browserObserved = extractBrowserObservedLines(req.evidenceSummary);
  const evidenceReferences = [
    `page:${req.pageUrl}`,
    ...(req.screenshotDataUrl && prefs.allowScreenshotTransmission
      ? ['visual:captured-screenshot']
      : []),
  ];
  const baseLimitations = [
    'Browser-observed DOM/CSS/Motion values take precedence over AI visual interpretation.',
    'A single screenshot cannot establish animation timing, hover states, or JS event handlers.',
  ];

  if (
    req.screenshotDataUrl &&
    !prefs.allowScreenshotTransmission &&
    route.provider !== 'offline-deterministic'
  ) {
    throw new CompanionSecurityError(
      'AI_SCREENSHOT_CONSENT_REQUIRED',
      'Sending screenshots to external AI providers requires explicit opt-in in Settings / Companion AI Preferences.',
      403,
    );
  }

  if (route.provider === 'offline-deterministic') {
    const unknowns = [
      'External AI visual reasoning was not invoked (offline deterministic mode).',
      ...(req.screenshotDataUrl
        ? ['Screenshot pixels were kept local and not sent to any model.']
        : []),
    ];
    const aiInterpretations = [
      'Deterministic synthesis compiled directly from extracted browser DOM, CSS, and motion metadata.',
    ];
    return {
      ok: true,
      provider: 'offline-deterministic',
      model: 'deterministic-v1',
      task: req.task,
      createdAt: new Date().toISOString(),
      pageUrl: req.pageUrl,
      durationMs: Date.now() - startMs,
      observedFacts: browserObserved,
      aiInterpretations,
      inferences: [],
      unknowns,
      classifiedFindings: buildClassifiedFindings({
        browserObserved,
        aiInterpretations,
        inferences: [],
        unknowns,
        providerLabel: 'offline-deterministic',
      }),
      evidenceReferences,
      limitations: baseLimitations,
      summaryMarkdown: [
        `### Deterministic Evidence Summary (${req.task})`,
        ...browserObserved.map((l) => `- ${l}`),
      ].join('\n'),
      ...(route.fallbackReason ? { warning: route.fallbackReason } : {}),
    };
  }

  const promptText = buildStructuredPrompt(req);

  try {
    if (route.provider === 'colab-qwen-vl') {
      const colabRes = await runColabQwenInference({
        promptText,
        task: req.task,
        ...(req.colabTask ? { colabTask: req.colabTask } : {}),
        ...(req.maxDimension !== undefined ? { maxDimension: req.maxDimension } : {}),
        ...(req.maxNewTokens !== undefined ? { maxNewTokens: req.maxNewTokens } : {}),
        pageUrl: req.pageUrl,
        evidenceSummary: req.evidenceSummary,
        ...(req.screenshotDataUrl && prefs.allowScreenshotTransmission
          ? { screenshotDataUrl: req.screenshotDataUrl }
          : {}),
        modelOverride: route.model,
        ...(colabOptions ? { options: colabOptions } : {}),
      });

      const aiInterpretations = [
        ...colabRes.interpretations,
        ...colabRes.observedEvidence
          .filter((item) => !colabRes.interpretations.includes(item))
          .map((item) => `[Visual Observation] ${item}`),
      ];
      const inferences = colabRes.confidence ? [`Colab confidence: ${colabRes.confidence}`] : [];
      const unknowns =
        colabRes.requiredAdditionalEvidence.length > 0
          ? colabRes.requiredAdditionalEvidence
          : ['Hover/click interactions and runtime JS state require live browser observation.'];
      const combinedLimitations = Array.from(
        new Set([
          ...baseLimitations,
          'Colab Qwen3-VL visual interpretation is inferred from the provided screenshot and cannot override measured CSS/DOM values.',
          ...colabRes.limitations,
        ]),
      );
      const combinedWarnings = [
        ...(route.fallbackReason ? [route.fallbackReason] : []),
        ...colabRes.warnings,
      ];
      const summaryLines = [
        colabRes.summary,
        ...(colabRes.confidence ? [`\n**Confidence:** ${colabRes.confidence}`] : []),
        ...(colabRes.processingTimeSeconds !== undefined
          ? [`**Colab processing time:** ${colabRes.processingTimeSeconds.toFixed(2)}s`]
          : []),
      ];

      return {
        ok: true,
        provider: 'colab-qwen-vl',
        model: colabRes.model,
        task: req.task,
        createdAt: new Date().toISOString(),
        pageUrl: req.pageUrl,
        durationMs: Date.now() - startMs,
        observedFacts: browserObserved,
        aiInterpretations,
        inferences,
        unknowns,
        classifiedFindings: buildClassifiedFindings({
          browserObserved,
          aiInterpretations,
          inferences,
          unknowns,
          providerLabel: `colab-qwen-vl (${colabRes.model})`,
        }),
        evidenceReferences,
        limitations: combinedLimitations,
        summaryMarkdown: summaryLines.join('\n'),
        ...(colabRes.usage ? { usage: colabRes.usage } : {}),
        ...(combinedWarnings.length > 0 ? { warning: combinedWarnings.join(' | ') } : {}),
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), AI_REQUEST_TIMEOUT_MS);

    try {
      if (route.provider === 'gemini') {
        const { apiKey } = await readGeminiApiKey(colabOptions);
        if (!apiKey) {
          throw new CompanionSecurityError(
            'GEMINI_NOT_CONFIGURED',
            'Google Gemini API key is not configured.',
            401,
          );
        }
        const parts: Record<string, unknown>[] = [{ text: promptText }];
        if (req.screenshotDataUrl && prefs.allowScreenshotTransmission) {
          const match = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/i.exec(
            req.screenshotDataUrl,
          );
          if (match?.[1] && match[2]) {
            parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
          }
        }
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(route.model)}:generateContent`;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
          }),
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`Gemini HTTP ${res.status}`);
        }
        const json = (await res.json()) as {
          readonly candidates?: {
            readonly content?: { readonly parts?: { readonly text?: string }[] };
          }[];
          readonly usageMetadata?: {
            readonly promptTokenCount?: number;
            readonly candidatesTokenCount?: number;
          };
        };
        const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
        const sections = parseAiJsonSections(rawText);
        const observedFacts =
          sections.observedFacts.length > 0 ? sections.observedFacts : browserObserved;
        return {
          ok: true,
          provider: 'gemini',
          model: route.model,
          task: req.task,
          createdAt: new Date().toISOString(),
          pageUrl: req.pageUrl,
          durationMs: Date.now() - startMs,
          observedFacts,
          aiInterpretations: sections.aiInterpretations,
          inferences: sections.inferences,
          unknowns: sections.unknowns,
          classifiedFindings: buildClassifiedFindings({
            browserObserved,
            aiInterpretations: sections.aiInterpretations,
            inferences: sections.inferences,
            unknowns: sections.unknowns,
            providerLabel: `gemini (${route.model})`,
          }),
          evidenceReferences,
          limitations: baseLimitations,
          summaryMarkdown: sections.summaryMarkdown,
          ...(json.usageMetadata
            ? {
                usage: {
                  ...(typeof json.usageMetadata.promptTokenCount === 'number'
                    ? { inputTokens: json.usageMetadata.promptTokenCount }
                    : {}),
                  ...(typeof json.usageMetadata.candidatesTokenCount === 'number'
                    ? { outputTokens: json.usageMetadata.candidatesTokenCount }
                    : {}),
                },
              }
            : {}),
          ...(route.fallbackReason ? { warning: route.fallbackReason } : {}),
        };
      }

      // OpenAI-compatible provider (HTTPS or loopback only)
      const rawBase = process.env['WIS_AI_BASE_URL']!.trim().replace(/\/+$/, '');
      const parsedBase = new URL(rawBase);
      const isSafeEndpoint =
        parsedBase.protocol === 'https:' ||
        (parsedBase.protocol === 'http:' &&
          (parsedBase.hostname === '127.0.0.1' || parsedBase.hostname === 'localhost'));
      if (!isSafeEndpoint) {
        throw new CompanionSecurityError(
          'UNSAFE_AI_ENDPOINT',
          'OpenAI-compatible endpoint must use https:// or local 127.0.0.1.',
          400,
        );
      }
      const apiKey = process.env['WIS_AI_API_KEY']!.trim();
      const content: unknown[] = [{ type: 'text', text: promptText }];
      if (req.screenshotDataUrl && prefs.allowScreenshotTransmission) {
        content.push({ type: 'image_url', image_url: { url: req.screenshotDataUrl } });
      }
      const res = await fetch(`${rawBase}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: route.model,
          temperature: 0.2,
          messages: [{ role: 'user', content }],
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`Provider HTTP ${res.status}`);
      }
      const json = (await res.json()) as {
        readonly choices?: { readonly message?: { readonly content?: string } }[];
        readonly usage?: { readonly prompt_tokens?: number; readonly completion_tokens?: number };
      };
      const rawText = json.choices?.[0]?.message?.content ?? '';
      const sections = parseAiJsonSections(rawText);
      const observedFacts =
        sections.observedFacts.length > 0 ? sections.observedFacts : browserObserved;
      return {
        ok: true,
        provider: 'openai-compatible',
        model: route.model,
        task: req.task,
        createdAt: new Date().toISOString(),
        pageUrl: req.pageUrl,
        durationMs: Date.now() - startMs,
        observedFacts,
        aiInterpretations: sections.aiInterpretations,
        inferences: sections.inferences,
        unknowns: sections.unknowns,
        classifiedFindings: buildClassifiedFindings({
          browserObserved,
          aiInterpretations: sections.aiInterpretations,
          inferences: sections.inferences,
          unknowns: sections.unknowns,
          providerLabel: `openai-compatible (${route.model})`,
        }),
        evidenceReferences,
        limitations: baseLimitations,
        summaryMarkdown: sections.summaryMarkdown,
        ...(json.usage
          ? {
              usage: {
                ...(typeof json.usage.prompt_tokens === 'number'
                  ? { inputTokens: json.usage.prompt_tokens }
                  : {}),
                ...(typeof json.usage.completion_tokens === 'number'
                  ? { outputTokens: json.usage.completion_tokens }
                  : {}),
              },
            }
          : {}),
        ...(route.fallbackReason ? { warning: route.fallbackReason } : {}),
      };
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    if (err instanceof CompanionSecurityError) throw err;
    const msg = err instanceof Error ? err.message : 'AI provider request failed';
    // Graceful degradation back to offline deterministic output with explicit warning
    const fallback = await runRoutedAiInterpretation(
      req,
      { ...prefs, mode: 'offline-only' },
      colabOptions,
    );
    return {
      ...fallback,
      warning: `Provider "${route.provider}" failed (${msg}); fell back to offline deterministic synthesis.`,
    };
  }
}
