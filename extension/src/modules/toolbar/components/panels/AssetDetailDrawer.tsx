import type { ExtractedAsset } from '@wis/shared-types';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Music,
  X,
} from 'lucide-react';
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  canAttemptAssetDownload,
  getAssetFormatLabel,
  toSafeSvgPreviewDataUri,
  type Inspect3DModelResult,
} from '../../../inspection-engine/index.js';
import { getStudioTokens } from '../../styles/tokens.js';
import { copyText } from '../../utils/clipboard.js';

const LazyThreeDPreviewModal = lazy(() =>
  import('./ThreeDPreviewModal.js').then((mod) => ({ default: mod.ThreeDPreviewModal })),
);

function formatDuration(seconds: number | undefined): string | null {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return null;
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return mins > 0 ? `${mins}:${String(secs).padStart(2, '0')}` : `${seconds.toFixed(1)}s`;
}

interface AssetDetailDrawerProps {
  readonly asset: ExtractedAsset;
  readonly inspected3D?: Inspect3DModelResult | undefined;
  readonly loading3D: boolean;
  readonly expanded3D: boolean;
  readonly isDark: boolean;
  readonly isSelected?: boolean;
  readonly formatBytes: (bytes: number | null) => string;
  readonly isSafeHttpUrl: (url: string) => boolean;
  readonly onCopyUrl: (asset: ExtractedAsset) => void;
  readonly onDownloadOne: (asset: ExtractedAsset) => void;
  readonly onCancel3DLoad: () => void;
  readonly onToggleExpand3D: () => void;
  readonly onDownload3DPackage: (asset: ExtractedAsset) => void;
  readonly onInspectSourceElement?: (nodeId: string) => void;
  readonly onToggleSelect?: (assetId: string) => void;
  readonly onSaveToCollection?: (asset: ExtractedAsset) => void;
  readonly onClose: () => void;
}

export function AssetDetailDrawer({
  asset,
  inspected3D,
  loading3D,
  expanded3D,
  isDark,
  isSelected,
  formatBytes,
  isSafeHttpUrl,
  onCopyUrl,
  onDownloadOne,
  onCancel3DLoad,
  onToggleExpand3D,
  onDownload3DPackage,
  onInspectSourceElement,
  onToggleSelect,
  onSaveToCollection,
  onClose,
}: AssetDetailDrawerProps) {
  const tokens = getStudioTokens(isDark);
  const drawerRef = useRef<HTMLElement | null>(null);
  const [imgError, setImgError] = useState(false);
  const [imageZoom, setImageZoom] = useState<'fit' | 0.5 | 1 | 2>('fit');
  const [copiedAction, setCopiedAction] = useState<'url' | 'svg' | 'font' | 'meta' | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const canRenderMediaSrc = (url: string | undefined): url is string =>
    Boolean(
      url && (/^(?:https?:\/\/|blob:)/i.test(url) || /^data:(?:image|video|audio)\//i.test(url)),
    );

  const dims = asset.naturalDimensions ?? asset.renderedDimensions;
  const dlCheck = canAttemptAssetDownload(asset);
  const effectiveByteSize = inspected3D?.byteSize ?? asset.byteSize;
  const formatLabel = getAssetFormatLabel(asset);

  const scheduleCopiedReset = (kind: 'url' | 'svg' | 'font' | 'meta') => {
    setCopiedAction(kind);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopiedAction(null), 1800);
  };

  const renderVisualPreview = () => {
    if (asset.category === '3d-model') {
      return (
        <Suspense
          fallback={
            <div
              data-testid="wis-3d-loading"
              className={`rounded border px-2.5 py-4 text-[10px] ${tokens.badgeAccent}`}
            >
              Loading 3D preview engine...
            </div>
          }
        >
          <LazyThreeDPreviewModal
            asset={asset}
            gltfMeta={inspected3D?.gltf ?? asset.metadata.threeD?.gltf}
            verificationStatus={
              inspected3D?.verificationStatus ??
              asset.metadata.threeD?.verificationStatus ??
              'detected'
            }
            statusReason={inspected3D?.statusReason ?? asset.metadata.threeD?.statusReason}
            modelBytes={inspected3D?.modelBytes}
            isLoading={loading3D}
            isDark={isDark}
            embedded
            expanded={expanded3D}
            canvasHeight={190}
            onToggleExpand={onToggleExpand3D}
            onCancelLoad={onCancel3DLoad}
            onDownloadPackageZip={() => onDownload3DPackage(asset)}
            onClose={onClose}
          />
        </Suspense>
      );
    }

    if (asset.originRelation === 'inline' && asset.metadata.inlineMarkup) {
      const safeUri = toSafeSvgPreviewDataUri(asset.metadata.inlineMarkup);
      if (safeUri) {
        return (
          <div className="space-y-1">
            <div className="flex items-center justify-end gap-1">
              {(['fit', 0.5, 1, 2] as const).map((z) => (
                <button
                  key={String(z)}
                  type="button"
                  data-testid={`wis-detail-zoom-${z}`}
                  onClick={() => setImageZoom(z)}
                  className={`rounded border px-1.5 py-0.5 font-mono text-[9px] ${
                    imageZoom === z ? tokens.pillActive : tokens.btn
                  }`}
                >
                  {z === 'fit' ? 'Fit' : `${z}×`}
                </button>
              ))}
            </div>
            <div
              className={`flex h-40 w-full items-center justify-center overflow-auto rounded-lg border p-3 ${tokens.divider} ${tokens.checkerboardClass}`}
            >
              <img
                src={safeUri}
                alt={asset.altOrLabel ?? asset.filename}
                style={
                  imageZoom === 'fit'
                    ? undefined
                    : { transform: `scale(${imageZoom})`, transformOrigin: 'center center' }
                }
                className={
                  imageZoom === 'fit' ? 'max-h-full max-w-full object-contain' : 'object-contain'
                }
              />
            </div>
          </div>
        );
      }
    }

    if (
      (asset.category === 'raster-image' ||
        asset.category === 'background-image' ||
        asset.category === 'svg' ||
        (asset.category === 'icon' && asset.subtype !== 'icon-font')) &&
      !imgError &&
      canRenderMediaSrc(asset.resolvedUrl)
    ) {
      return (
        <div className="space-y-1">
          <div className="flex items-center justify-end gap-1">
            {(['fit', 0.5, 1, 2] as const).map((z) => (
              <button
                key={String(z)}
                type="button"
                data-testid={`wis-detail-zoom-${z}`}
                onClick={() => setImageZoom(z)}
                className={`rounded border px-1.5 py-0.5 font-mono text-[9px] ${
                  imageZoom === z ? tokens.pillActive : tokens.btn
                }`}
              >
                {z === 'fit' ? 'Fit' : `${z}×`}
              </button>
            ))}
          </div>
          <div
            className={`flex h-40 w-full items-center justify-center overflow-auto rounded-lg border p-3 ${tokens.divider} ${tokens.checkerboardClass}`}
          >
            <img
              src={asset.resolvedUrl}
              alt={asset.altOrLabel ?? asset.filename}
              onError={() => setImgError(true)}
              style={
                imageZoom === 'fit'
                  ? undefined
                  : { transform: `scale(${imageZoom})`, transformOrigin: 'center center' }
              }
              className={
                imageZoom === 'fit' ? 'max-h-full max-w-full object-contain' : 'object-contain'
              }
            />
          </div>
        </div>
      );
    }

    if (asset.category === 'video' && canRenderMediaSrc(asset.resolvedUrl)) {
      return (
        <video
          src={asset.resolvedUrl}
          poster={
            canRenderMediaSrc(asset.metadata.posterUrl) ? asset.metadata.posterUrl : undefined
          }
          controls
          preload="metadata"
          className="h-40 w-full rounded-lg border border-zinc-700/60 bg-black object-contain"
        />
      );
    }

    if (asset.category === 'audio' && canRenderMediaSrc(asset.resolvedUrl)) {
      return (
        <div
          className={`flex h-28 flex-col items-center justify-center gap-2 rounded-lg border p-3 ${tokens.subtleSurface}`}
        >
          <Music className="h-6 w-6 text-violet-400" aria-hidden="true" />
          <audio src={asset.resolvedUrl} controls preload="metadata" className="w-full" />
        </div>
      );
    }

    if (asset.category === 'font') {
      return (
        <div
          className={`flex h-32 flex-col items-center justify-center gap-1 rounded-lg border p-3 text-center ${tokens.subtleSurface}`}
        >
          <div className="text-2xl font-semibold tracking-tight">Aa Bb Cc 0123</div>
          <div className={`text-[10.5px] ${tokens.textSecondary}`}>
            {asset.metadata.fontFamily ?? asset.filename}
          </div>
          <div className={`text-[9.5px] ${tokens.textMuted}`}>
            {asset.metadata.fontWeight ?? 'normal'} · {asset.metadata.fontStyle ?? 'normal'}
            {asset.metadata.fontFormat ? ` · ${asset.metadata.fontFormat.toUpperCase()}` : ''}
          </div>
        </div>
      );
    }

    return (
      <div
        className={`flex h-32 flex-col items-center justify-center gap-1.5 rounded-lg border p-3 ${tokens.subtleSurface}`}
      >
        {asset.category === 'document' ? (
          <FileText className="h-7 w-7 text-violet-400" aria-hidden="true" />
        ) : (
          <ImageIcon className={`h-7 w-7 ${tokens.textMuted}`} aria-hidden="true" />
        )}
        <span className={`text-[10px] ${tokens.textMuted}`}>
          {imgError ? 'Preview blocked or unavailable in browser context' : formatLabel}
        </span>
      </div>
    );
  };

  const formattedDuration = formatDuration(asset.metadata.durationSeconds);

  return (
    <aside
      ref={drawerRef}
      data-testid="wis-asset-detail-drawer"
      aria-label={`Asset details for ${asset.filename}`}
      className={`flex min-h-0 flex-col gap-2.5 overflow-y-auto rounded-lg border p-2.5 ${tokens.cardSurface}`}
    >
      {/* Header */}
      <div className={`flex items-start justify-between gap-2 border-b pb-2 ${tokens.divider}`}>
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-1.5">
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold ${tokens.badgeAccent}`}
            >
              {formatLabel}
            </span>
            <h3 className="truncate font-mono text-[11px] font-semibold" title={asset.filename}>
              {asset.filename}
            </h3>
          </div>
          <div className={`text-[9.5px] ${tokens.textMuted}`}>
            {asset.category} · {asset.originRelation} · ×{asset.occurrences} occurrence
            {asset.occurrences === 1 ? '' : 's'}
          </div>
        </div>
        <button
          type="button"
          data-testid="wis-asset-detail-close"
          aria-label="Close asset details"
          title="Close details (Esc)"
          onClick={onClose}
          className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border transition ${tokens.btn}`}
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Preview Stage */}
      {renderVisualPreview()}

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid="wis-detail-copy-url"
          onClick={() => {
            onCopyUrl(asset);
            scheduleCopiedReset('url');
          }}
          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium transition ${tokens.btn}`}
        >
          {copiedAction === 'url' ? (
            <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
          ) : (
            <Copy className="h-3 w-3" aria-hidden="true" />
          )}
          {copiedAction === 'url' ? 'Copied' : 'Copy URL'}
        </button>

        {asset.metadata.inlineMarkup && (
          <button
            type="button"
            data-testid="wis-detail-copy-svg"
            onClick={() => {
              void copyText(asset.metadata.inlineMarkup!, drawerRef.current?.getRootNode()).then(
                (ok) => {
                  if (ok) scheduleCopiedReset('svg');
                },
              );
            }}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium transition ${tokens.btn}`}
          >
            {copiedAction === 'svg' ? (
              <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
            ) : (
              <Copy className="h-3 w-3" aria-hidden="true" />
            )}
            {copiedAction === 'svg' ? 'Copied SVG' : 'Copy SVG'}
          </button>
        )}

        {asset.metadata.fontFamily && (
          <button
            type="button"
            data-testid="wis-detail-copy-font-css"
            onClick={() => {
              const cssRule = `font-family: "${asset.metadata.fontFamily}", sans-serif;`;
              void copyText(cssRule, drawerRef.current?.getRootNode()).then((ok) => {
                if (ok) scheduleCopiedReset('font');
              });
            }}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium transition ${tokens.btn}`}
          >
            {copiedAction === 'font' ? (
              <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
            ) : (
              <Copy className="h-3 w-3" aria-hidden="true" />
            )}
            {copiedAction === 'font' ? 'Copied CSS' : 'Copy font-family'}
          </button>
        )}

        {isSafeHttpUrl(asset.resolvedUrl) && (
          <a
            href={asset.resolvedUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="wis-detail-open-url"
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium transition ${tokens.btn}`}
          >
            <ExternalLink className="h-3 w-3" aria-hidden="true" /> Open Source
          </a>
        )}

        <button
          type="button"
          data-testid="wis-detail-copy-meta"
          onClick={() => {
            const metaPayload = JSON.stringify(
              {
                id: asset.id,
                category: asset.category,
                subtype: asset.subtype,
                filename: asset.filename,
                resolvedUrl: asset.resolvedUrl,
                mimeType: asset.mimeType,
                dimensions: dims,
                byteSize: effectiveByteSize,
                discoveryMethod: asset.discoveryMethod ?? asset.subtype,
                usageConfidence: asset.usageConfidence ?? 'confirmed',
                occurrences: asset.occurrences,
                selector: asset.sourceElement.selector,
              },
              null,
              2,
            );
            void copyText(metaPayload, drawerRef.current?.getRootNode()).then((ok) => {
              if (ok) scheduleCopiedReset('meta');
            });
          }}
          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium transition ${tokens.btn}`}
        >
          {copiedAction === 'meta' ? (
            <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
          ) : (
            <Copy className="h-3 w-3" aria-hidden="true" />
          )}
          {copiedAction === 'meta' ? 'Copied Meta' : 'Copy Meta'}
        </button>

        {asset.sourceElement.nodeId && onInspectSourceElement && (
          <button
            type="button"
            data-testid="wis-detail-inspect-node"
            onClick={() => {
              if (asset.sourceElement.nodeId) {
                onInspectSourceElement(asset.sourceElement.nodeId);
              }
            }}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium transition ${tokens.btn}`}
          >
            Inspect Element
          </button>
        )}

        {onToggleSelect && (
          <button
            type="button"
            data-testid="wis-detail-toggle-select"
            onClick={() => onToggleSelect(asset.id)}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium transition ${
              isSelected ? tokens.pillActive : tokens.btn
            }`}
          >
            {isSelected ? 'Selected ✓' : 'Select'}
          </button>
        )}

        {onSaveToCollection && (
          <button
            type="button"
            data-testid="wis-detail-save-collection"
            onClick={() => onSaveToCollection(asset)}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium transition ${tokens.btn}`}
          >
            Save to Collection
          </button>
        )}

        <button
          type="button"
          data-testid="wis-detail-download"
          disabled={!dlCheck.supported}
          title={dlCheck.reason ?? 'Download asset file'}
          onClick={() => onDownloadOne(asset)}
          className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[10px] font-medium transition ${tokens.btnPrimary}`}
        >
          <Download className="h-3 w-3" aria-hidden="true" /> Download
        </button>
      </div>

      {/* Structured Metadata */}
      <dl className={`space-y-1.5 rounded-lg border p-2 text-[10px] ${tokens.subtleSurface}`}>
        <div>
          <dt className={`text-[9px] font-medium uppercase ${tokens.textMuted}`}>Resolved URL</dt>
          <dd className="mt-0.5 select-all break-all font-mono text-[9.5px]">
            {asset.resolvedUrl}
          </dd>
        </div>

        {asset.originalUrl && asset.originalUrl !== asset.resolvedUrl && (
          <div>
            <dt className={`text-[9px] font-medium uppercase ${tokens.textMuted}`}>Original URL</dt>
            <dd className="mt-0.5 select-all break-all font-mono text-[9.5px]">
              {asset.originalUrl}
            </dd>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 pt-0.5">
          <div>
            <dt className={`text-[9px] font-medium uppercase ${tokens.textMuted}`}>File Type</dt>
            <dd className="font-mono text-[10px]">
              {formatLabel} {asset.mimeType ? `(${asset.mimeType})` : ''}
            </dd>
          </div>

          <div>
            <dt className={`text-[9px] font-medium uppercase ${tokens.textMuted}`}>File Size</dt>
            <dd className="font-mono text-[10px]">
              {effectiveByteSize !== null ? formatBytes(effectiveByteSize) : 'Unknown'}
            </dd>
          </div>

          <div>
            <dt className={`text-[9px] font-medium uppercase ${tokens.textMuted}`}>Dimensions</dt>
            <dd className="font-mono text-[10px]">
              {dims ? `${dims.width} × ${dims.height} px` : 'Size unknown'}
            </dd>
          </div>

          <div>
            <dt className={`text-[9px] font-medium uppercase ${tokens.textMuted}`}>Occurrences</dt>
            <dd className="font-mono text-[10px]">
              ×{asset.occurrences} ({asset.status})
            </dd>
          </div>

          {formattedDuration && (
            <div>
              <dt className={`text-[9px] font-medium uppercase ${tokens.textMuted}`}>Duration</dt>
              <dd className="font-mono text-[10px]">{formattedDuration}</dd>
            </div>
          )}

          {asset.metadata.viewBox && (
            <div>
              <dt className={`text-[9px] font-medium uppercase ${tokens.textMuted}`}>viewBox</dt>
              <dd className="font-mono text-[10px]">{asset.metadata.viewBox}</dd>
            </div>
          )}
        </div>

        {asset.metadata.svgDescription && (
          <div>
            <dt className={`text-[9px] font-medium uppercase ${tokens.textMuted}`}>
              SVG Description
            </dt>
            <dd className="text-[10px]">{asset.metadata.svgDescription}</dd>
          </div>
        )}

        {asset.metadata.svgColors && asset.metadata.svgColors.length > 0 && (
          <div>
            <dt className={`text-[9px] font-medium uppercase ${tokens.textMuted}`}>
              SVG Fill &amp; Stroke Colors
            </dt>
            <dd className="mt-1 flex flex-wrap gap-1">
              {asset.metadata.svgColors.map((col) => (
                <span
                  key={col}
                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9px] ${tokens.divider}`}
                >
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-sm border border-zinc-500/40"
                    style={{ backgroundColor: col }}
                    aria-hidden="true"
                  />
                  {col}
                </span>
              ))}
            </dd>
          </div>
        )}

        {asset.category === 'font' && asset.metadata.fontFamily && (
          <div>
            <dt className={`text-[9px] font-medium uppercase ${tokens.textMuted}`}>
              Font Usage &amp; Status
            </dt>
            <dd className="text-[10px]">
              {asset.metadata.fontLoadStatus === 'loaded'
                ? 'Loaded in document.fonts'
                : 'Declared via @font-face (load status unconfirmed)'}{' '}
              ·{' '}
              {typeof asset.metadata.fontUsageCount === 'number' &&
              asset.metadata.fontUsageCount > 0
                ? `Computed on ${asset.metadata.fontUsageCount} element(s)${
                    asset.metadata.fontSampleTags?.length
                      ? ` (${asset.metadata.fontSampleTags.join(', ')})`
                      : ''
                  }`
                : 'Not observed in computed styles'}
            </dd>
          </div>
        )}

        {asset.altOrLabel && (
          <div>
            <dt className={`text-[9px] font-medium uppercase ${tokens.textMuted}`}>Alt / Label</dt>
            <dd className="text-[10px]">{asset.altOrLabel}</dd>
          </div>
        )}

        <div>
          <dt className={`text-[9px] font-medium uppercase ${tokens.textMuted}`}>Source Element</dt>
          <dd className="mt-0.5 break-all font-mono text-[9.5px]">
            &lt;{asset.sourceElement.tagName}&gt; · {asset.sourceElement.selector}
            {asset.sourceElement.inShadowDom ? ' · Shadow DOM' : ''}
            {asset.sourceElement.inIframe ? ' · iframe' : ''}
          </dd>
        </div>

        <div>
          <dt className={`text-[9px] font-medium uppercase ${tokens.textMuted}`}>
            Discovery &amp; Confidence
          </dt>
          <dd className="font-mono text-[9.5px]">
            {asset.discoveryMethod ?? asset.subtype} ·{' '}
            <span
              className={
                asset.usageConfidence === 'inferred' ? 'text-amber-300' : 'text-emerald-400'
              }
            >
              {asset.usageConfidence ?? 'confirmed'}
            </span>
          </dd>
        </div>

        {asset.additionalUsageRefs && asset.additionalUsageRefs.length > 1 && (
          <div data-testid="wis-detail-usage-refs">
            <dt className={`text-[9px] font-medium uppercase ${tokens.textMuted}`}>
              All Usage Selectors ({asset.additionalUsageRefs.length})
            </dt>
            <dd className="mt-0.5 space-y-0.5 font-mono text-[9px]">
              {asset.additionalUsageRefs.slice(0, 6).map((ref) => (
                <div key={ref.selector} className="truncate">
                  {ref.selector}
                </div>
              ))}
            </dd>
          </div>
        )}
      </dl>
    </aside>
  );
}
