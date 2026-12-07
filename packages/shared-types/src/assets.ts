export type AssetCategory =
  | 'raster-image'
  | 'svg'
  | 'icon'
  | 'font'
  | 'video'
  | 'audio'
  | 'background-image'
  | 'document'
  | '3d-model';

export type AssetSubtype =
  | 'img'
  | 'picture-source'
  | 'inline-svg'
  | 'external-svg'
  | 'svg-use'
  | 'favicon'
  | 'svg-icon'
  | 'icon-font'
  | 'font-face'
  | 'font-loaded'
  | 'video'
  | 'audio'
  | 'media-source'
  | 'css-background'
  | 'download-link'
  | 'glb'
  | 'gltf'
  | 'obj'
  | 'fbx'
  | 'stl'
  | 'usdz'
  | '3ds'
  | 'gltf-buffer'
  | 'ktx-texture'
  | 'draco-resource'
  | 'meshopt-resource'
  | 'env-map'
  | 'unknown';

export type ThreeDFrameworkId =
  'threejs' | 'react-three-fiber' | 'babylonjs' | 'playcanvas' | 'webgl' | 'webgpu';

export type ThreeDConfidence = 'high' | 'medium' | 'low';

export type ThreeDVerificationStatus =
  | 'detected'
  | 'request-observed'
  | 'accessible'
  | 'parsed'
  | 'preview-available'
  | 'dependencies-incomplete'
  | 'unsupported';

export interface ThreeDFrameworkDetection {
  readonly framework: ThreeDFrameworkId;
  readonly label: string;
  readonly confidence: ThreeDConfidence;
  readonly evidence: readonly string[];
  readonly canvasCount: number;
  readonly canvasDimensions: readonly AssetDimensions[];
  readonly modelFilesIdentified: boolean;
  readonly associatedModelUrls: readonly string[];
}

export interface ThreeDRuntimeProbeResult {
  readonly detected: readonly ThreeDFrameworkDetection[];
  readonly canvasCount: number;
  readonly canvasDimensions: readonly AssetDimensions[];
  readonly webgpuSupported: boolean;
  readonly webglDetected: boolean;
  readonly limitations: readonly string[];
}

export interface ThreeDDependencyRef {
  readonly kind: 'buffer' | 'image' | 'ktx' | 'draco' | 'meshopt' | 'env-map';
  readonly uri: string;
  readonly resolvedUrl: string | null;
  readonly byteLength?: number;
  readonly accessible?: boolean;
  readonly missing?: boolean;
  readonly error?: string;
}

export interface GltfParsedMetadata {
  readonly format: 'glb' | 'gltf';
  readonly generator?: string;
  readonly version: string;
  readonly sceneCount: number;
  readonly nodeCount: number;
  readonly meshCount: number;
  readonly primitiveCount: number;
  readonly materialCount: number;
  readonly textureCount: number;
  readonly animationCount: number;
  readonly skinCount: number;
  readonly hasSkins: boolean;
  readonly cameraCount: number;
  readonly extensionsUsed: readonly string[];
  readonly extensionsRequired: readonly string[];
  readonly hasDraco: boolean;
  readonly hasMeshopt: boolean;
  readonly isSelfContained: boolean;
  readonly externalDependencies: readonly ThreeDDependencyRef[];
  readonly glbHeader?: {
    readonly version: number;
    readonly byteLength: number;
  };
  readonly parseError?: string;
}

export interface ThreeDAssetMetadata {
  readonly formatLabel: string;
  readonly isPriorityFormat: boolean;
  readonly verificationStatus: ThreeDVerificationStatus;
  readonly statusReason?: string;
  readonly observedVia: readonly (
    'dom' | 'resource-timing' | 'script-url' | 'css' | 'dependency'
  )[];
  readonly associatedFramework?: ThreeDFrameworkId;
  readonly parentModelUrl?: string;
  readonly gltf?: GltfParsedMetadata;
}

export type AssetAvailabilityStatus =
  'loaded' | 'lazy' | 'error' | 'restricted' | 'metadata-only' | 'inline';

export type AssetOriginRelation = 'same-origin' | 'cross-origin' | 'data' | 'blob' | 'inline';

export interface AssetDimensions {
  readonly width: number;
  readonly height: number;
}

export interface AssetSourceElementMeta {
  readonly tagName: string;
  readonly selector: string;
  readonly nodeId?: string;
  readonly inShadowDom: boolean;
  readonly inIframe: boolean;
}

export interface AssetCategoryMetadata {
  readonly altText?: string;
  readonly srcset?: string;
  readonly loadingAttribute?: string;
  readonly viewBox?: string;
  readonly svgTitle?: string;
  readonly svgDescription?: string;
  readonly svgColors?: readonly string[];
  readonly accessibleLabel?: string;
  readonly inlineMarkup?: string;
  readonly fontFamily?: string;
  readonly fontWeight?: string;
  readonly fontStyle?: string;
  readonly fontFormat?: string;
  readonly fontLoadStatus?: string;
  readonly fontUsageCount?: number;
  readonly fontSampleTags?: readonly string[];
  readonly posterUrl?: string;
  readonly durationSeconds?: number;
  readonly linkText?: string;
  readonly cssProperty?: string;
  readonly threeD?: ThreeDAssetMetadata;
}

export interface ExtractedAsset {
  readonly id: string;
  readonly category: AssetCategory;
  readonly subtype: AssetSubtype;
  readonly originalUrl: string;
  readonly resolvedUrl: string;
  readonly filename: string;
  readonly extension: string | null;
  readonly mimeType: string | null;
  readonly naturalDimensions: AssetDimensions | null;
  readonly renderedDimensions: AssetDimensions | null;
  readonly byteSize: number | null;
  readonly altOrLabel: string | null;
  readonly sourceElement: AssetSourceElementMeta;
  readonly occurrences: number;
  readonly extractedAt: number;
  readonly status: AssetAvailabilityStatus;
  readonly originRelation: AssetOriginRelation;
  readonly metadata: AssetCategoryMetadata;
}

export type AssetSortBy =
  'discovery' | 'occurrences' | 'category' | 'filename' | 'dimensions' | 'size';

export type AssetDimensionBucket = 'all' | 'large' | 'medium' | 'small' | 'unknown';
export type AssetFileSizeBucket = 'all' | 'known' | 'lt50kb' | '50kb-500kb' | 'gt500kb';
export type AssetDuplicateFilter = 'all' | 'duplicates' | 'unique';

export interface AssetFilterCriteria {
  readonly category: AssetCategory | 'all';
  readonly search: string;
  readonly sortBy: AssetSortBy;
  readonly format?: string;
  readonly dimensionBucket?: AssetDimensionBucket;
  readonly fileSizeBucket?: AssetFileSizeBucket;
  readonly duplicateStatus?: AssetDuplicateFilter;
  readonly onlyLoaded?: boolean;
}

export type AssetScanStatus = 'idle' | 'scanning' | 'completed' | 'cancelled' | 'error';

export interface AssetScanProgress {
  readonly status: AssetScanStatus;
  readonly scannedNodes: number;
  readonly totalNodes: number;
  readonly foundAssets: number;
}

export interface AssetScanResult {
  readonly status: AssetScanStatus;
  readonly assets: readonly ExtractedAsset[];
  readonly countsByCategory: Readonly<Record<AssetCategory, number>>;
  readonly totalOccurrences: number;
  readonly totalNodesScanned: number;
  readonly truncatedByLimit: boolean;
  readonly inaccessibleStylesheets: readonly string[];
  readonly limitations: readonly string[];
  readonly threeDFrameworks: readonly ThreeDFrameworkDetection[];
  readonly threeDNotices: readonly string[];
  readonly scannedAt: number;
}

export interface AssetDownloadItemOutcome {
  readonly assetId: string;
  readonly filename: string;
  readonly ok: boolean;
  readonly error?: string;
  readonly byteSize?: number;
}
