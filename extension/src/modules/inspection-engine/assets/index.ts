export {
  classifyByExtensionOrMime,
  classifyDownloadableLink,
  isFaviconLinkRel,
  isLikelyIconFontElement,
  isLikelySvgIcon,
} from './asset-classifier.js';
export { AssetDeduplicator, buildDuplicateGroups } from './asset-deduplicator.js';
export {
  buildAssetsCsvExport,
  buildAssetsJsonExport,
  canAttemptAssetDownload,
  download3DModelPackageZip,
  downloadSelectedAssetsZip,
  downloadSingleAsset,
  toSafeSvgPreviewDataUri,
  triggerBlobDownload,
  type SelectedAssetsZipResult,
  type ZipExportOptions,
  type ZipExportProgress,
} from './asset-exporter.js';
export {
  collectAvailableFormats,
  filterAndSortAssets,
  getAssetDimensionBucket,
  getAssetFormatLabel,
} from './asset-filters.js';
export {
  GLTF_DECODER_AVAILABILITY,
  getUnsupportedCompressionReasons,
  inspectAndParse3DModelAsset,
  parse3DModelBytes,
  parseGlbBinaryHeaderAndJson,
  parseGltfJsonMetadata,
  type Inspect3DModelResult,
} from './gltf-parser.js';
export { scan3DModelsAndFrameworks } from './three-d-detector.js';
export {
  buildResourceTimingSizeMap,
  extractFontsFromDocuments,
  sanitizeInlineSvg,
} from './asset-metadata.js';
export {
  extractCssUrlTokens,
  extractExtensionFromPath,
  extractFilenameFromUrl,
  fnv1aHash,
  isUnsafeAssetUrl,
  mimeToExtension,
  parseSrcsetCandidates,
  resolveAssetUrl,
  sanitizeFilename,
} from './asset-normalizer.js';
export { scanPageAssets, type AssetScanOptions } from './asset-scanner.js';
