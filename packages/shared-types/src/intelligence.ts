import type { A11yAuditReport } from './a11y.js';
import type { AnimationScanResult, DetectedAnimationEntry } from './animations.js';
import type { AssetScanResult } from './assets.js';
import type { DesignSystemSnapshot } from './design-system.js';
import type { ElementInspection } from './inspection.js';
import type { ResponsiveAuditResult } from './capture.js';
import type { AiSlopAuditReport, DesignMdMatchResult, TechStackAuditReport } from './phase13.js';

export type EvidenceConfidence =
  'observed' | 'interpreted' | 'inferred' | 'reference-derived' | 'unknown';

export interface ClassifiedAiFinding {
  readonly text: string;
  readonly classification: 'observed' | 'inferred' | 'reference-derived' | 'unknown';
  readonly source: string;
}

export interface IntelligenceProvenance {
  readonly source: string;
  readonly confidence: EvidenceConfidence;
  readonly limitations: readonly string[];
}

export interface MotionFrameReference {
  readonly id: string;
  readonly state: 'initial' | 'intermediate' | 'final';
  readonly timestampMs: number;
  readonly scrollY: number;
  readonly note: string;
  readonly dataUrl?: string;
}

export interface InteractionObservation {
  readonly selector: string;
  readonly tagName: string;
  readonly triggers: readonly (
    'hover' | 'focus' | 'active' | 'scroll' | 'load' | 'click' | 'unknown'
  )[];
  readonly observedTransitionProperties: readonly string[];
  readonly observedAnimationNames: readonly string[];
  readonly hasStickyOrFixed: boolean;
  readonly provenance: IntelligenceProvenance;
}

export interface TechnologyObservation {
  readonly name: string;
  readonly category: 'framework' | 'styling' | '3d-graphics' | 'motion' | 'build' | 'other';
  readonly confidence: 'high' | 'medium' | 'low';
  readonly evidence: readonly string[];
}

export interface EffectRecreationBrief {
  readonly id: string;
  readonly createdAt: string;
  readonly pageUrl: string;
  readonly title: string;
  readonly selector: string;
  readonly effectSummary: string;
  readonly elementHierarchy: readonly string[];
  readonly cssEvidence: Readonly<Record<string, string>>;
  readonly animationEvidence: readonly DetectedAnimationEntry[];
  readonly triggerInfo: readonly string[];
  readonly timingAndEasing: readonly string[];
  readonly requiredAssets: readonly string[];
  readonly frames: readonly MotionFrameReference[];
  readonly implementationApproach: string;
  readonly suggestedLibraries: readonly string[];
  readonly reactGuidance: string;
  readonly accessibilityConsiderations: readonly string[];
  readonly responsiveNotes: readonly string[];
  readonly validationChecklist: readonly string[];
  readonly antigravityPrompt: string;
  readonly limitations: readonly string[];
}

export interface WebsiteIntelligenceScreenshotRef {
  readonly id: string;
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly devicePixelRatio: number;
  readonly capturedAt: string;
  readonly mimeType: 'image/png' | 'image/jpeg';
  readonly relativePath: string;
  readonly dataUrl?: string;
}

export interface WebsiteIntelligencePackage {
  readonly schemaVersion: '1.0.0';
  readonly id: string;
  readonly createdAt: string;
  readonly pageUrl: string;
  readonly pageTitle: string;
  readonly viewport: {
    readonly width: number;
    readonly height: number;
    readonly devicePixelRatio: number;
  };
  readonly designMarkdown: string;
  readonly designSystem: DesignSystemSnapshot | null;
  readonly motion: AnimationScanResult | null;
  readonly interactions: readonly InteractionObservation[];
  readonly responsive: ResponsiveAuditResult | null;
  readonly assets: AssetScanResult | null;
  readonly accessibility: A11yAuditReport | null;
  readonly selectedElement: ElementInspection | null;
  readonly technologies: readonly TechnologyObservation[];
  readonly screenshots: readonly WebsiteIntelligenceScreenshotRef[];
  readonly motionFrames: readonly MotionFrameReference[];
  readonly effectBriefs: readonly EffectRecreationBrief[];
  readonly recreationPrompt: string;
  readonly aiInterpretation?: AiInterpretationResult | null;
  readonly referenceMatches?: readonly DesignMdMatchResult[];
  readonly techStackReport?: TechStackAuditReport | null;
  readonly aiSlopReport?: AiSlopAuditReport | null;
  readonly missingData: readonly string[];
  readonly limitations: readonly string[];
}

export type AiTaskKind = 'vision' | 'reasoning' | 'recreation-prompt';

export type AiProviderId =
  'offline-deterministic' | 'gemini' | 'openai-compatible' | 'colab-qwen-vl';

export type ColabProviderState =
  | 'not-configured'
  | 'disconnected'
  | 'connecting'
  | 'service-reachable'
  | 'model-not-ready'
  | 'connected'
  | 'gpu-busy'
  | 'inference-running'
  | 'auth-failed'
  | 'tunnel-expired'
  | 'error';

export const COLAB_ALLOWED_TASKS = [
  'website_screenshot',
  'visual_hierarchy',
  'component_recognition',
  'design_language',
  'effect_frame',
  'implementation_guidance',
] as const;

export type ColabAnalyzeTask = (typeof COLAB_ALLOWED_TASKS)[number];

export type ColabTokenStorageBackend = 'windows-dpapi' | 'env-var' | 'local-file-0600' | 'none';

export interface ColabRuntimeConfigStatus {
  readonly apiUrl: string;
  readonly hasToken: boolean;
  readonly tokenStorageBackend: ColabTokenStorageBackend;
  readonly allowLoopbackHttp: boolean;
  readonly status: ColabProviderState;
  readonly modelName: string | null;
  readonly gpuName: string | null;
  readonly serviceReachable?: boolean;
  readonly modelReady?: boolean;
  readonly gpuBusy?: boolean;
  readonly supportedTasks?: readonly string[];
  readonly maxUploadBytes?: number;
  readonly authTokenConfigured?: boolean;
  readonly lastCheckedAt: string | null;
  readonly lastInferenceAt: string | null;
  readonly lastError: string | null;
}

export interface ColabConfigUpdateRequest {
  readonly apiUrl?: string;
  readonly bearerToken?: string;
  readonly allowLoopbackHttp?: boolean;
}

export interface ColabTestConnectionResult {
  readonly ok: boolean;
  readonly status: ColabProviderState;
  readonly latencyMs: number;
  readonly modelName: string | null;
  readonly gpuName: string | null;
  readonly serviceReachable?: boolean;
  readonly modelReady?: boolean;
  readonly gpuBusy?: boolean;
  readonly supportedTasks?: readonly string[];
  readonly message: string;
  readonly colab: ColabRuntimeConfigStatus;
}

export interface AiProviderStatus {
  readonly id: AiProviderId;
  readonly label: string;
  readonly available: boolean;
  readonly configured: boolean;
  readonly defaultModel: string;
  readonly note: string;
}

export interface AiRoutingPreferences {
  readonly mode: 'hybrid-balanced' | 'offline-only' | 'manual';
  readonly visionProvider: AiProviderId;
  readonly reasoningProvider: AiProviderId;
  readonly promptProvider: AiProviderId;
  readonly visionModel?: string;
  readonly reasoningModel?: string;
  readonly promptModel?: string;
  readonly allowScreenshotTransmission: boolean;
}

export interface AiInterpretationRequest {
  readonly task: AiTaskKind;
  readonly colabTask?: ColabAnalyzeTask;
  readonly maxDimension?: number;
  readonly maxNewTokens?: number;
  readonly pageUrl: string;
  readonly prompt: string;
  readonly evidenceSummary: string;
  readonly screenshotDataUrl?: string;
  readonly providerOverride?: AiProviderId;
  readonly modelOverride?: string;
}

export interface AiInterpretationResult {
  readonly ok: boolean;
  readonly provider: AiProviderId;
  readonly model: string;
  readonly task: AiTaskKind;
  readonly createdAt?: string;
  readonly pageUrl?: string;
  readonly durationMs: number;
  readonly observedFacts: readonly string[];
  readonly aiInterpretations: readonly string[];
  readonly inferences: readonly string[];
  readonly unknowns: readonly string[];
  readonly classifiedFindings?: readonly ClassifiedAiFinding[];
  readonly evidenceReferences?: readonly string[];
  readonly limitations?: readonly string[];
  readonly summaryMarkdown: string;
  readonly usage?: {
    readonly inputTokens?: number;
    readonly outputTokens?: number;
  };
  readonly warning?: string;
}

export interface GeminiRuntimeConfigStatus {
  readonly hasApiKey: boolean;
  readonly keyStorageBackend: ColabTokenStorageBackend;
  readonly model: string;
  readonly lastCheckedAt: string | null;
  readonly lastError: string | null;
}

export interface GeminiConfigUpdateRequest {
  readonly apiKey?: string;
  readonly model?: string;
}

export interface GeminiTestConnectionResult {
  readonly ok: boolean;
  readonly latencyMs: number;
  readonly model: string;
  readonly message: string;
  readonly gemini: GeminiRuntimeConfigStatus;
}

export interface AiRouterStatusResponse {
  readonly companionConnected: boolean;
  readonly providers: readonly AiProviderStatus[];
  readonly preferences: AiRoutingPreferences;
  readonly gemini?: GeminiRuntimeConfigStatus;
  readonly colab?: ColabRuntimeConfigStatus;
  readonly mcpSnapshotDir: string;
  readonly latestSnapshotId: string | null;
}
