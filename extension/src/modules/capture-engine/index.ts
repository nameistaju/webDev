export {
  buildCaptureLabel,
  executePageCapture,
  type CaptureExecutionHooks,
} from './capture-coordinator.js';
export {
  computeSafeCanvasDimensions,
  copyImageDataUrlToClipboard,
  createThumbnailDataUrl,
  cropCanvasRegion,
  dataUrlToBlob,
  dataUrlToBytes,
  decodeDataUrlToCanvas,
  downloadDataUrlFile,
  estimateDataUrlByteSize,
  exportCapturesZip,
  sanitizeCaptureFilename,
} from './image-codec.js';
export {
  computeVerticalSliceOffsets,
  detectPrimaryScrollTarget,
  findFixedAndStickyElements,
  hideFixedElements,
  restoreFixedElements,
  scrollTargetTo,
  type FixedElementHandle,
  type ScrollTargetInfo,
} from './scroll-stitcher.js';
