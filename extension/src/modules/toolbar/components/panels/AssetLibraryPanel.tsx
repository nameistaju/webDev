import { formatBytes } from '@wis/shared-utils';
import type {
  AssetCategory,
  AssetCollection,
  AssetDimensionBucket,
  AssetDuplicateFilter,
  AssetDuplicateGroup,
  AssetDownloadItemOutcome,
  AssetFileSizeBucket,
  AssetLibraryStorageState,
  AssetOriginScopeFilter,
  AssetScanProgress,
  AssetScanResult,
  AssetSortBy,
  AssetStatusScopeFilter,
  ExtractedAsset,
  GltfParsedMetadata,
  ThreeDVerificationStatus,
} from '@wis/shared-types';
import {
  Archive,
  Box,
  CheckSquare,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Film,
  FolderPlus,
  Grid,
  Image as ImageIcon,
  List,
  Music,
  Palette,
  RefreshCw,
  Search,
  Settings,
  Square,
  Trash2,
  Type,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildDuplicateGroups,
  canAttemptAssetDownload,
  collectAvailableFormats,
  filterAndSortAssets,
  getAssetFormatLabel,
  toSafeSvgPreviewDataUri,
  type Inspect3DModelResult,
  type SelectedAssetsZipResult,
  type ZipExportOptions,
  type ZipExportProgress,
} from '../../../inspection-engine/index.js';
import { getStudioTokens } from '../../styles/tokens.js';
import { copyText } from '../../utils/clipboard.js';
import { AssetDetailDrawer } from './AssetDetailDrawer.js';

interface AssetLibraryPanelProps {
  readonly result: AssetScanResult | null;
  readonly progress: AssetScanProgress | null;
  readonly isScanning: boolean;
  readonly isDark: boolean;
  readonly workspaceMode?: 'compact' | 'library';
  readonly pageUrl?: string;
  readonly collectionsState?: AssetLibraryStorageState | null;
  readonly onRegisterEscapeHandler?: (handler: (() => boolean) | null) => void;
  readonly onRescan: () => void;
  readonly onCancelScan: () => void;
  readonly onDownloadSingle: (asset: ExtractedAsset) => Promise<AssetDownloadItemOutcome>;
  readonly onInspect3DModel: (
    asset: ExtractedAsset,
    signal?: AbortSignal,
  ) => Promise<Inspect3DModelResult>;
  readonly onDownload3DPackage: (
    asset: ExtractedAsset,
    gltf: GltfParsedMetadata,
  ) => Promise<{
    readonly ok: boolean;
    readonly exportedCount: number;
    readonly outcomes: readonly AssetDownloadItemOutcome[];
    readonly error?: string;
  }>;
  readonly onExportJson: (
    result: AssetScanResult,
    extra?: {
      readonly collections?: readonly AssetCollection[];
      readonly duplicateGroups?: readonly AssetDuplicateGroup[];
    },
  ) => boolean;
  readonly onExportCsv: (assets: readonly ExtractedAsset[]) => boolean;
  readonly onDownloadZip: (
    assets: readonly ExtractedAsset[],
    options?: ZipExportOptions,
  ) => Promise<SelectedAssetsZipResult>;
  readonly onCreateCollection?: (name: string) => Promise<void>;
  readonly onRenameCollection?: (id: string, name: string) => Promise<void>;
  readonly onDeleteCollection?: (id: string) => Promise<void>;
  readonly onSaveAssetsToCollection?: (
    collectionId: string,
    assets: readonly ExtractedAsset[],
    cachePreview: boolean,
  ) => Promise<void>;
  readonly onRemoveAssetFromCollection?: (collectionId: string, assetId: string) => Promise<void>;
  readonly onDeleteStoredAssetRecord?: (assetId: string) => Promise<void>;
  readonly onClearAssetCache?: () => Promise<void>;
  readonly onInspectNode?: (nodeId: string) => void;
  readonly onOpenDesignSystem?: () => void;
}

const CATEGORY_TABS: readonly { readonly id: AssetCategory | 'all'; readonly label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'raster-image', label: 'Images' },
  { id: 'svg', label: 'SVGs' },
  { id: 'icon', label: 'Icons' },
  { id: 'font', label: 'Fonts' },
  { id: 'video', label: 'Videos' },
  { id: 'audio', label: 'Audio' },
  { id: 'background-image', label: 'Backgrounds' },
  { id: '3d-model', label: '3D Models' },
  { id: 'document', label: 'Documents' },
];

const DIMENSION_FILTERS: readonly { readonly id: AssetDimensionBucket; readonly label: string }[] =
  [
    { id: 'all', label: 'Any size' },
    { id: 'large', label: 'Large' },
    { id: 'medium', label: 'Medium' },
    { id: 'small', label: 'Small' },
  ];

const PAGE_WINDOW_SIZE = 60;

function isSafeHttpUrl(url: string): boolean {
  return url.startsWith('http://') || url.startsWith('https://');
}

function isRenderableMediaUrl(url: string | undefined): url is string {
  return Boolean(
    url && (/^(?:https?:\/\/|blob:)/i.test(url) || /^data:(?:image|video|audio)\//i.test(url)),
  );
}

function formatThreeDStatusLabel(status: ThreeDVerificationStatus): string {
  switch (status) {
    case 'detected':
      return 'Detected';
    case 'request-observed':
      return 'Request observed';
    case 'accessible':
      return 'Accessible';
    case 'parsed':
      return 'Parsed';
    case 'preview-available':
      return 'Preview available';
    case 'dependencies-incomplete':
      return 'Dependencies incomplete';
    case 'unsupported':
      return 'Unsupported';
  }
}

export function AssetLibraryPanel({
  result,
  progress,
  isScanning,
  isDark,
  workspaceMode = 'compact',
  pageUrl,
  collectionsState,
  onRegisterEscapeHandler,
  onRescan,
  onCancelScan,
  onDownloadSingle,
  onInspect3DModel,
  onDownload3DPackage,
  onExportJson,
  onExportCsv,
  onDownloadZip,
  onCreateCollection,
  onRenameCollection,
  onDeleteCollection,
  onSaveAssetsToCollection,
  onRemoveAssetFromCollection,
  onDeleteStoredAssetRecord,
  onClearAssetCache,
  onInspectNode,
  onOpenDesignSystem,
}: AssetLibraryPanelProps) {
  const tokens = useMemo(() => getStudioTokens(isDark), [isDark]);

  const [activeTab, setActiveTab] = useState<'browser' | 'duplicates' | 'collections' | 'storage'>(
    'browser',
  );
  const [librarySettingsOpen, setLibrarySettingsOpen] = useState(false);
  const [organizeZipByCategory, setOrganizeZipByCategory] = useState(workspaceMode === 'library');
  const [cachePreviewsOnSave, setCachePreviewsOnSave] = useState(true);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [activeCollectionId, setActiveCollectionId] = useState<string>('');
  const [renamingCollectionId, setRenamingCollectionId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const [category, setCategory] = useState<AssetCategory | 'all'>('all');
  const [formatFilter, setFormatFilter] = useState<string>('all');
  const [dimensionBucket, setDimensionBucket] = useState<AssetDimensionBucket>('all');
  const [fileSizeBucket, setFileSizeBucket] = useState<AssetFileSizeBucket>('all');
  const [duplicateStatus, setDuplicateStatus] = useState<AssetDuplicateFilter>('all');
  const [originScope, setOriginScope] = useState<AssetOriginScopeFilter>('all');
  const [statusScope, setStatusScope] = useState<AssetStatusScopeFilter>('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sortBy, setSortBy] = useState<AssetSortBy>('occurrences');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [isZipping, setIsZipping] = useState(false);
  const [zipProgress, setZipProgress] = useState<ZipExportProgress | null>(null);
  const zipAbortRef = useRef<AbortController | null>(null);
  const [renderLimit, setRenderLimit] = useState(PAGE_WINDOW_SIZE);

  // Detail Drawer & 3D Viewer state
  const [detailAssetId, setDetailAssetId] = useState<string | null>(null);
  const [expanded3D, setExpanded3D] = useState(false);
  const [inspected3D, setInspected3D] = useState<Record<string, Inspect3DModelResult>>({});
  const [loading3D, setLoading3D] = useState(false);

  const [itemStatus, setItemStatus] = useState<
    Record<string, { readonly ok: boolean; readonly text: string }>
  >({});
  const [loadedThumbs, setLoadedThumbs] = useState<Record<string, boolean>>({});
  const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>({});
  const [bannerStatus, setBannerStatus] = useState<{
    readonly ok: boolean;
    readonly text: string;
  } | null>(null);

  const panelRootRef = useRef<HTMLDivElement | null>(null);
  const feedbackTimer = useRef<number | null>(null);
  const abort3DRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      if (feedbackTimer.current !== null) {
        window.clearTimeout(feedbackTimer.current);
      }
      abort3DRef.current?.abort();
      zipAbortRef.current?.abort();
    };
  }, []);

  // Debounce search only when asset count is large so small/medium scans react instantaneously
  useEffect(() => {
    const assetCount = result?.assets.length ?? 0;
    if (assetCount <= 150) {
      setDebouncedSearch(searchInput);
      return undefined;
    }
    const timer = window.setTimeout(() => setDebouncedSearch(searchInput), 140);
    return () => window.clearTimeout(timer);
  }, [result?.assets.length, searchInput]);

  // Register Escape stack for 3D expansion & detail drawer
  useEffect(() => {
    if (!onRegisterEscapeHandler) return undefined;
    const handler = () => {
      if (expanded3D) {
        setExpanded3D(false);
        return true;
      }
      if (detailAssetId) {
        abort3DRef.current?.abort();
        setDetailAssetId(null);
        setLoading3D(false);
        return true;
      }
      return false;
    };
    onRegisterEscapeHandler(handler);
    return () => onRegisterEscapeHandler(null);
  }, [detailAssetId, expanded3D, onRegisterEscapeHandler]);

  const showBanner = useCallback((ok: boolean, text: string) => {
    setBannerStatus({ ok, text });
    if (feedbackTimer.current !== null) {
      window.clearTimeout(feedbackTimer.current);
    }
    feedbackTimer.current = window.setTimeout(() => setBannerStatus(null), 3500);
  }, []);

  const availableFormats = useMemo(
    () => (result ? collectAvailableFormats(result.assets).slice(0, 8) : []),
    [result],
  );

  const hasKnownFileSizes = useMemo(
    () => Boolean(result?.assets.some((a) => a.byteSize !== null && Number.isFinite(a.byteSize))),
    [result],
  );

  const duplicateGroups = useMemo(
    () => (result ? buildDuplicateGroups(result.assets) : []),
    [result],
  );

  const downloadableAssetsCount = useMemo(
    () =>
      (result?.assets ?? []).filter(
        (a) => canAttemptAssetDownload(a).supported && a.status !== 'error',
      ).length,
    [result],
  );

  const failedAssetsCount = useMemo(
    () =>
      (result?.assets ?? []).filter((a) => a.status === 'error' || a.status === 'restricted')
        .length,
    [result],
  );

  const filteredAssets = useMemo(() => {
    if (!result) return [];
    return filterAndSortAssets(result.assets, {
      category,
      search: debouncedSearch,
      sortBy,
      format: formatFilter,
      dimensionBucket,
      fileSizeBucket,
      duplicateStatus,
      originScope,
      statusScope,
    });
  }, [
    category,
    debouncedSearch,
    dimensionBucket,
    duplicateStatus,
    fileSizeBucket,
    formatFilter,
    originScope,
    result,
    sortBy,
    statusScope,
  ]);

  const visibleAssets = useMemo(
    () => filteredAssets.slice(0, renderLimit),
    [filteredAssets, renderLimit],
  );

  const selectedAssets = useMemo(
    () => (result ? result.assets.filter((a) => selectedIds[a.id]) : []),
    [result, selectedIds],
  );

  const detailAsset = useMemo(
    () =>
      result && detailAssetId ? (result.assets.find((a) => a.id === detailAssetId) ?? null) : null,
    [detailAssetId, result],
  );

  const setPerItemStatus = useCallback((assetId: string, ok: boolean, text: string) => {
    setItemStatus((prev) => ({ ...prev, [assetId]: { ok, text } }));
  }, []);

  const handleCopyUrl = useCallback(
    async (asset: ExtractedAsset, idx?: number) => {
      const ok = await copyText(asset.resolvedUrl, panelRootRef.current?.getRootNode());
      if (typeof idx === 'number') {
        setPerItemStatus(asset.id, ok, ok ? 'Copied URL' : 'Clipboard unavailable');
      }
      showBanner(ok, ok ? `Copied URL for ${asset.filename}` : 'Clipboard access blocked');
    },
    [setPerItemStatus, showBanner],
  );

  const handleCopyMultipleUrls = useCallback(
    async (items: readonly ExtractedAsset[]) => {
      const urls = items
        .map((a) => a.resolvedUrl)
        .filter((u) => !u.startsWith('icon-font://'))
        .join('\n');
      if (!urls) {
        showBanner(false, 'No copyable URLs in current selection');
        return;
      }
      const ok = await copyText(urls, panelRootRef.current?.getRootNode());
      showBanner(
        ok,
        ok ? `Copied ${items.length} URL(s) to clipboard` : 'Clipboard access blocked',
      );
    },
    [showBanner],
  );

  const handleDownloadOne = useCallback(
    async (asset: ExtractedAsset) => {
      const outcome = await onDownloadSingle(asset);
      if (outcome.ok) {
        setPerItemStatus(asset.id, true, 'Downloaded');
        showBanner(true, `Downloaded ${asset.filename}`);
      } else {
        setPerItemStatus(asset.id, false, outcome.error ?? 'Failed');
        showBanner(false, outcome.error ?? 'Download blocked');
      }
    },
    [onDownloadSingle, setPerItemStatus, showBanner],
  );

  const handleToggleAllVisible = () => {
    if (filteredAssets.length === 0) return;
    const allChecked = filteredAssets.every((a) => selectedIds[a.id]);
    const next = { ...selectedIds };
    for (const item of filteredAssets) {
      if (allChecked) {
        delete next[item.id];
      } else {
        next[item.id] = true;
      }
    }
    setSelectedIds(next);
  };

  const handleDeselectAll = () => {
    setSelectedIds({});
  };

  const handleInvertVisibleSelection = () => {
    const next = { ...selectedIds };
    for (const item of filteredAssets) {
      if (next[item.id]) delete next[item.id];
      else next[item.id] = true;
    }
    setSelectedIds(next);
  };

  const handleSelectCurrentCategory = () => {
    if (!result) return;
    const targets =
      category === 'all' ? result.assets : result.assets.filter((a) => a.category === category);
    const next = { ...selectedIds };
    for (const item of targets) next[item.id] = true;
    setSelectedIds(next);
  };

  const resolvedTargetCollectionId = useMemo(() => {
    const list = collectionsState?.collections ?? [];
    if (activeCollectionId && list.some((c) => c.id === activeCollectionId)) {
      return activeCollectionId;
    }
    return list[0]?.id ?? '';
  }, [activeCollectionId, collectionsState?.collections]);

  const handleSaveTargetsToCollection = async (items: readonly ExtractedAsset[]) => {
    if (!onSaveAssetsToCollection || !onCreateCollection || items.length === 0) return;
    const colId = resolvedTargetCollectionId;
    if (!colId) {
      await onCreateCollection('Saved Assets');
      showBanner(
        true,
        'Created "Saved Assets" collection — click Save again or manage in Collections.',
      );
      return;
    }
    await onSaveAssetsToCollection(colId, items, cachePreviewsOnSave);
    showBanner(true, `Saved ${items.length} asset(s) to collection.`);
  };

  const handleExportZip = async (itemsOverride?: readonly ExtractedAsset[]) => {
    const targets = itemsOverride ?? (selectedAssets.length > 0 ? selectedAssets : filteredAssets);
    if (targets.length === 0 || isZipping) return;
    zipAbortRef.current?.abort();
    const ctrl = new AbortController();
    zipAbortRef.current = ctrl;
    setIsZipping(true);
    setZipProgress({
      completed: 0,
      total: targets.length,
      failedCount: 0,
      currentFilename: targets[0]?.filename ?? '',
    });
    try {
      const zipOutcome = await onDownloadZip(targets, {
        organizeByCategory: organizeZipByCategory,
        signal: ctrl.signal,
        onProgress: (p) => setZipProgress(p),
      });
      if (zipOutcome.cancelled) {
        showBanner(false, zipOutcome.error ?? 'ZIP export cancelled.');
      } else if (zipOutcome.ok) {
        const failed = zipOutcome.outcomes.filter((o) => !o.ok);
        if (failed.length > 0 || zipOutcome.partialFailure) {
          const summary = failed
            .slice(0, 2)
            .map((f) => `${f.filename} (${f.error ?? 'unavailable'})`)
            .join(', ');
          const extra = failed.length > 2 ? ` +${failed.length - 2} more` : '';
          showBanner(
            false,
            `Partial ZIP export: packaged ${zipOutcome.exportedCount}, skipped ${failed.length} failed (${summary}${extra})`,
          );
        } else if (zipOutcome.duplicateSkippedCount > 0) {
          showBanner(
            true,
            `Exported ${zipOutcome.exportedCount} unique asset(s) to ZIP (${zipOutcome.duplicateSkippedCount} duplicate URL(s) deduplicated)`,
          );
        } else {
          showBanner(true, `Exported ${zipOutcome.exportedCount} asset(s) to ZIP`);
        }
      } else {
        showBanner(false, zipOutcome.error ?? 'ZIP export failed');
      }
    } finally {
      if (zipAbortRef.current === ctrl) {
        zipAbortRef.current = null;
      }
      setIsZipping(false);
      setZipProgress(null);
    }
  };

  const handleOpenAssetDetail = async (asset: ExtractedAsset) => {
    abort3DRef.current?.abort();
    setExpanded3D(false);
    setDetailAssetId(asset.id);
    if (asset.category !== '3d-model') {
      setLoading3D(false);
      return;
    }
    if (inspected3D[asset.id]) {
      setLoading3D(false);
      return;
    }
    const ctrl = new AbortController();
    abort3DRef.current = ctrl;
    setLoading3D(true);
    try {
      const outcome = await onInspect3DModel(asset, ctrl.signal);
      if (abort3DRef.current === ctrl) {
        setInspected3D((prev) => ({ ...prev, [asset.id]: outcome }));
      }
    } catch (err) {
      if (
        !(err instanceof DOMException && err.name === 'AbortError') &&
        abort3DRef.current === ctrl
      ) {
        setInspected3D((prev) => ({
          ...prev,
          [asset.id]: {
            verificationStatus: 'unsupported',
            statusReason: err instanceof Error ? err.message : 'Failed to inspect 3D asset',
            byteSize: asset.byteSize,
          },
        }));
      }
    } finally {
      if (abort3DRef.current === ctrl) {
        setLoading3D(false);
      }
    }
  };

  const handleDownload3DPackage = async (asset: ExtractedAsset) => {
    const inspected = inspected3D[asset.id];
    if (!inspected?.gltf) return;
    const outcome = await onDownload3DPackage(asset, inspected.gltf);
    if (outcome.ok) {
      showBanner(true, `Exported ${outcome.exportedCount} file(s) in 3D ZIP package`);
    } else {
      showBanner(false, outcome.error ?? '3D ZIP export failed');
    }
  };

  const renderThumbnail = (asset: ExtractedAsset, sizeClass: string) => {
    const isFailed = Boolean(failedThumbs[asset.id]);
    const isLoaded = Boolean(loadedThumbs[asset.id]);

    if (asset.originRelation === 'inline' && asset.metadata.inlineMarkup) {
      const safeUri = toSafeSvgPreviewDataUri(asset.metadata.inlineMarkup);
      if (safeUri) {
        return (
          <img
            src={safeUri}
            alt={asset.altOrLabel ?? asset.filename}
            loading="lazy"
            className={`${sizeClass} object-contain p-1`}
          />
        );
      }
    }

    if (
      !isFailed &&
      isRenderableMediaUrl(asset.resolvedUrl) &&
      (asset.category === 'raster-image' ||
        asset.category === 'background-image' ||
        asset.category === 'svg' ||
        (asset.category === 'icon' && asset.subtype !== 'icon-font'))
    ) {
      return (
        <div className="relative flex h-full w-full items-center justify-center">
          {!isLoaded && (
            <div aria-hidden="true" className="absolute inset-0 animate-pulse bg-zinc-500/10" />
          )}
          <img
            src={asset.resolvedUrl}
            alt={asset.altOrLabel ?? asset.filename}
            loading="lazy"
            decoding="async"
            onLoad={() => setLoadedThumbs((p) => (p[asset.id] ? p : { ...p, [asset.id]: true }))}
            onError={() => setFailedThumbs((p) => (p[asset.id] ? p : { ...p, [asset.id]: true }))}
            className={`${sizeClass} object-contain p-1 transition-opacity ${
              isLoaded ? 'opacity-100' : 'opacity-90'
            }`}
          />
        </div>
      );
    }

    if (asset.category === 'font') {
      return (
        <div className="flex flex-col items-center justify-center text-violet-400">
          <Type className="h-4 w-4" aria-hidden="true" />
          <span className="text-[10px] font-semibold">Aa</span>
        </div>
      );
    }

    if (asset.category === 'video') {
      if (isRenderableMediaUrl(asset.metadata.posterUrl) && !isFailed) {
        return (
          <img
            src={asset.metadata.posterUrl}
            alt={asset.altOrLabel ?? asset.filename}
            loading="lazy"
            onError={() => setFailedThumbs((p) => ({ ...p, [asset.id]: true }))}
            className="h-full w-full object-cover"
          />
        );
      }
      return <Film className="h-5 w-5 text-violet-400" aria-hidden="true" />;
    }

    if (asset.category === 'audio') {
      return <Music className="h-5 w-5 text-violet-400" aria-hidden="true" />;
    }

    if (asset.category === 'document') {
      return <FileText className="h-5 w-5 text-violet-400" aria-hidden="true" />;
    }

    if (asset.category === '3d-model') {
      return (
        <div className="flex flex-col items-center gap-0.5 text-violet-400">
          <Box className="h-5 w-5" aria-hidden="true" />
          <span className="font-mono text-[9px] font-semibold">3D</span>
        </div>
      );
    }

    return <ImageIcon className={`h-5 w-5 ${tokens.textMuted}`} aria-hidden="true" />;
  };

  const totalUnique = result?.assets.length ?? 0;
  const zipTargets = selectedAssets.length > 0 ? selectedAssets : filteredAssets;
  const copyTargets = selectedAssets.length > 0 ? selectedAssets : filteredAssets;
  const isAllVisibleSelected =
    filteredAssets.length > 0 && filteredAssets.every((a) => selectedIds[a.id]);

  return (
    <div
      ref={panelRootRef}
      data-testid="wis-panel-assets"
      className="flex min-h-0 flex-1 flex-col gap-1.5 text-[11px]"
    >
      {/* Top Compact Bar: Sub-tabs + Summary + Actions */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5">
        <div
          className="flex flex-wrap items-center gap-1"
          role="tablist"
          aria-label="Asset workspace tabs"
        >
          {(
            [
              { id: 'browser', label: `Browser (${filteredAssets.length})` },
              { id: 'duplicates', label: `Duplicates (${duplicateGroups.length})` },
              {
                id: 'collections',
                label: `Collections (${collectionsState?.collections.length ?? 0})`,
              },
              { id: 'storage', label: 'Storage' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              data-testid={`wis-assets-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-md border px-2 py-0.5 text-[10px] font-medium ${
                activeTab === tab.id ? tokens.pillActive : tokens.btn
              }`}
            >
              {tab.label}
            </button>
          ))}
          <span data-testid="wis-assets-summary" className={`ml-1 text-[10px] ${tokens.textMuted}`}>
            {isScanning && progress
              ? `Scanning ${progress.scannedNodes}/${progress.totalNodes} (${progress.foundAssets} found)`
              : result?.status === 'cancelled'
                ? 'Scan cancelled'
                : `${filteredAssets.length}/${totalUnique} · ${result?.totalOccurrences ?? 0} refs · ${downloadableAssetsCount} ok · ${failedAssetsCount} failed`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {workspaceMode === 'library' && onOpenDesignSystem && (
            <button
              type="button"
              data-testid="wis-assets-open-ds"
              onClick={onOpenDesignSystem}
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${tokens.btn}`}
            >
              <Palette className="h-3 w-3" aria-hidden="true" /> Tokens
            </button>
          )}
          {workspaceMode === 'library' && (
            <button
              type="button"
              data-testid="wis-assets-settings-toggle"
              aria-expanded={librarySettingsOpen}
              onClick={() => setLibrarySettingsOpen((v) => !v)}
              title="Asset Library Settings"
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${librarySettingsOpen ? tokens.pillActive : tokens.btn}`}
            >
              <Settings className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
          {isScanning ? (
            <button
              type="button"
              data-testid="wis-assets-cancel"
              onClick={onCancelScan}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium transition ${tokens.bannerWarning}`}
            >
              <XCircle className="h-3 w-3" aria-hidden="true" /> Cancel
            </button>
          ) : (
            <button
              type="button"
              data-testid="wis-assets-rescan"
              onClick={onRescan}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium transition ${tokens.btn}`}
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" /> Rescan
            </button>
          )}
          <button
            type="button"
            data-testid="wis-assets-copy-urls"
            disabled={copyTargets.length === 0}
            onClick={() => void handleCopyMultipleUrls(copyTargets)}
            className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition ${tokens.btn}`}
          >
            <Copy className="h-3 w-3" aria-hidden="true" /> URLs
          </button>
          <button
            type="button"
            data-testid="wis-assets-export-json"
            disabled={!result || result.assets.length === 0}
            onClick={() => {
              if (result) {
                const ok = onExportJson(result, {
                  collections: collectionsState?.collections ?? [],
                  duplicateGroups,
                });
                showBanner(ok, ok ? 'Exported JSON metadata' : 'JSON download unavailable');
              }
            }}
            className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition ${tokens.btn}`}
          >
            JSON
          </button>
          <button
            type="button"
            data-testid="wis-assets-export-csv"
            disabled={filteredAssets.length === 0}
            onClick={() => {
              const ok = onExportCsv(filteredAssets);
              showBanner(
                ok,
                ok ? `Exported ${filteredAssets.length} row(s) to CSV` : 'CSV download unavailable',
              );
            }}
            className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition ${tokens.btn}`}
          >
            CSV
          </button>
          <button
            type="button"
            data-testid="wis-assets-export-zip"
            disabled={zipTargets.length === 0 || isZipping}
            onClick={() => void handleExportZip()}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${tokens.btnPrimary}`}
          >
            <Archive className="h-3 w-3" aria-hidden="true" />
            {isZipping ? 'Zipping...' : `ZIP ${zipTargets.length}`}
          </button>
          {isZipping && (
            <button
              type="button"
              data-testid="wis-assets-cancel-zip"
              onClick={() => zipAbortRef.current?.abort()}
              className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${tokens.bannerWarning}`}
            >
              Cancel
            </button>
          )}
        </div>
      </div>

      {workspaceMode === 'library' && (
        <div data-testid="wis-asset-library-header" className="hidden" aria-hidden="true">
          {pageUrl ?? ''}
        </div>
      )}

      {librarySettingsOpen && (
        <div
          data-testid="wis-assets-settings"
          className={`flex shrink-0 flex-wrap items-center gap-3 rounded-lg border px-2.5 py-1 text-[10px] ${tokens.subtleSurface}`}
        >
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={organizeZipByCategory}
              onChange={(e) => setOrganizeZipByCategory(e.target.checked)}
            />
            <span>Organize ZIP into category subfolders</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={cachePreviewsOnSave}
              onChange={(e) => setCachePreviewsOnSave(e.target.checked)}
            />
            <span>Cache small previews in IndexedDB</span>
          </label>
        </div>
      )}

      {isZipping && zipProgress && (
        <div
          data-testid="wis-assets-zip-progress"
          className={`flex shrink-0 items-center justify-between rounded border px-2.5 py-1 text-[10px] ${tokens.subtleSurface}`}
        >
          <span>
            Packaging ZIP: {zipProgress.completed}/{zipProgress.total} (
            {zipProgress.currentFilename})
          </span>
          {zipProgress.failedCount > 0 && (
            <span className="text-amber-300">{zipProgress.failedCount} failed</span>
          )}
        </div>
      )}

      {/* Single-Line Scrollable Category Strip */}
      <div
        className="wis-dock-scroll flex shrink-0 flex-nowrap items-center gap-1 overflow-x-auto pb-0.5"
        role="group"
        aria-label="Asset categories"
      >
        {CATEGORY_TABS.map((tab) => {
          const count = tab.id === 'all' ? totalUnique : (result?.countsByCategory[tab.id] ?? 0);
          const active = category === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`wis-assets-cat-${tab.id}`}
              aria-pressed={active}
              onClick={() => {
                setCategory(tab.id);
                setRenderLimit(PAGE_WINDOW_SIZE);
              }}
              className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium transition ${
                active ? tokens.pillActive : tokens.btn
              }`}
            >
              {tab.label} <span className="tabular-nums opacity-80">({count})</span>
            </button>
          );
        })}
      </div>

      {/* Compact Search + Sort + View + Collapsible Advanced Filters */}
      <div className="shrink-0 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative min-w-[160px] flex-1">
            <Search
              className={`pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 ${tokens.textMuted}`}
              aria-hidden="true"
            />
            <input
              type="text"
              data-testid="wis-assets-search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search filename, URL, alt text, font..."
              aria-label="Search assets"
              className={`w-full rounded-md border py-1 pr-2 pl-7 text-[10.5px] outline-none ${tokens.input}`}
            />
          </div>

          <select
            data-testid="wis-assets-sort"
            aria-label="Sort assets"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as AssetSortBy)}
            className={`rounded-md border px-1.5 py-1 text-[10px] outline-none ${tokens.input}`}
          >
            <option value="occurrences">Sort: Occurrences</option>
            <option value="discovery">Sort: Discovery order</option>
            <option value="filename">Sort: Name</option>
            <option value="category">Sort: Type</option>
            <option value="dimensions">Sort: Dimensions</option>
            <option value="size">Sort: File size</option>
          </select>

          <button
            type="button"
            data-testid="wis-assets-select-all"
            disabled={filteredAssets.length === 0}
            onClick={handleToggleAllVisible}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-medium transition ${tokens.btn}`}
          >
            {isAllVisibleSelected ? (
              <CheckSquare className="h-3 w-3 text-violet-400" aria-hidden="true" />
            ) : (
              <Square className="h-3 w-3" aria-hidden="true" />
            )}
            {isAllVisibleSelected ? 'Deselect' : 'Select all'}
          </button>

          <button
            type="button"
            data-testid="wis-assets-view-toggle"
            aria-label={viewMode === 'grid' ? 'Switch to list layout' : 'Switch to grid layout'}
            title={viewMode === 'grid' ? 'List view' : 'Grid view'}
            onClick={() => setViewMode((m) => (m === 'grid' ? 'list' : 'grid'))}
            className={`inline-flex items-center gap-1 rounded-md border p-1 transition ${tokens.btn}`}
          >
            {viewMode === 'grid' ? (
              <List className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Grid className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Collapsible Secondary Filters (Format, Size, Source, Status, Invert) */}
        <details className={`rounded-md border ${tokens.subtleSurface}`}>
          <summary
            className={`flex cursor-pointer items-center justify-between px-2 py-0.5 text-[9.5px] font-medium select-none ${tokens.textMuted}`}
          >
            <span>
              Filters
              {(formatFilter !== 'all' ||
                dimensionBucket !== 'all' ||
                fileSizeBucket !== 'all' ||
                duplicateStatus !== 'all' ||
                originScope !== 'all' ||
                statusScope !== 'all') && <span className="ml-1 text-violet-400">· Active</span>}
            </span>
            <span className="text-[9px] opacity-75">Format · Size · Source · Status</span>
          </summary>
          <div className="space-y-1.5 px-2 pt-1 pb-1.5">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <div
                className="flex flex-wrap items-center gap-1"
                role="group"
                aria-label="File formats"
              >
                <button
                  type="button"
                  data-testid="wis-assets-fmt-all"
                  aria-pressed={formatFilter === 'all'}
                  onClick={() => setFormatFilter('all')}
                  className={`rounded-full border px-2 py-0.5 text-[9.5px] font-medium transition ${
                    formatFilter === 'all' ? tokens.pillActive : tokens.btn
                  }`}
                >
                  All
                </button>
                {availableFormats.map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    data-testid={`wis-assets-fmt-${fmt.toLowerCase()}`}
                    aria-pressed={formatFilter === fmt}
                    onClick={() => setFormatFilter((prev) => (prev === fmt ? 'all' : fmt))}
                    className={`rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-medium transition ${
                      formatFilter === fmt ? tokens.pillActive : tokens.btn
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
              <div
                className="flex flex-wrap items-center gap-1"
                role="group"
                aria-label="Image dimensions"
              >
                {DIMENSION_FILTERS.map((bucket) => (
                  <button
                    key={bucket.id}
                    type="button"
                    data-testid={`wis-assets-dim-${bucket.id}`}
                    aria-pressed={dimensionBucket === bucket.id}
                    onClick={() => setDimensionBucket(bucket.id)}
                    className={`rounded-full border px-2 py-0.5 text-[9.5px] font-medium transition ${
                      dimensionBucket === bucket.id ? tokens.pillActive : tokens.btn
                    }`}
                  >
                    {bucket.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {hasKnownFileSizes && (
                <select
                  data-testid="wis-assets-filesize-filter"
                  aria-label="Filter by known file size"
                  value={fileSizeBucket}
                  onChange={(e) => setFileSizeBucket(e.target.value as AssetFileSizeBucket)}
                  className={`rounded-md border px-1.5 py-0.5 text-[10px] outline-none ${tokens.input}`}
                >
                  <option value="all">Size: All</option>
                  <option value="known">Size: Known only</option>
                  <option value="lt50kb">&lt; 50 KB</option>
                  <option value="50kb-500kb">50–500 KB</option>
                  <option value="gt500kb">&gt; 500 KB</option>
                </select>
              )}
              <select
                data-testid="wis-assets-duplicate-filter"
                aria-label="Filter by duplicate status"
                value={duplicateStatus}
                onChange={(e) => setDuplicateStatus(e.target.value as AssetDuplicateFilter)}
                className={`rounded-md border px-1.5 py-0.5 text-[10px] outline-none ${tokens.input}`}
              >
                <option value="all">Duplicates: All</option>
                <option value="duplicates">Repeated (&gt;1×)</option>
                <option value="unique">Single (1×)</option>
              </select>
              <select
                data-testid="wis-assets-origin-filter"
                aria-label="Filter by inline vs external"
                value={originScope}
                onChange={(e) => setOriginScope(e.target.value as AssetOriginScopeFilter)}
                className={`rounded-md border px-1.5 py-0.5 text-[10px] outline-none ${tokens.input}`}
              >
                <option value="all">Source: All</option>
                <option value="inline">Inline / Data</option>
                <option value="external">External URL</option>
              </select>
              <select
                data-testid="wis-assets-status-filter"
                aria-label="Filter by download status"
                value={statusScope}
                onChange={(e) => setStatusScope(e.target.value as AssetStatusScopeFilter)}
                className={`rounded-md border px-1.5 py-0.5 text-[10px] outline-none ${tokens.input}`}
              >
                <option value="all">Status: All</option>
                <option value="downloadable">Downloadable</option>
                <option value="failed">Failed / Restricted</option>
              </select>
              <button
                type="button"
                data-testid="wis-assets-invert-selection"
                disabled={filteredAssets.length === 0}
                onClick={handleInvertVisibleSelection}
                className={`rounded-md border px-2 py-0.5 text-[10px] font-medium transition ${tokens.btn}`}
              >
                Invert
              </button>
              {category !== 'all' && (
                <button
                  type="button"
                  data-testid="wis-assets-select-category"
                  onClick={handleSelectCurrentCategory}
                  className={`rounded-md border px-2 py-0.5 text-[10px] font-medium transition ${tokens.btn}`}
                >
                  Select Category
                </button>
              )}
            </div>
          </div>
        </details>
      </div>

      {/* Live Action Status Banner */}
      {bannerStatus && (
        <div
          role="status"
          aria-live="polite"
          data-testid="wis-assets-banner"
          className={`rounded-md border px-2.5 py-1 text-[10px] ${
            bannerStatus.ok ? tokens.bannerSuccess : tokens.bannerWarning
          }`}
        >
          {bannerStatus.text}
        </div>
      )}

      {/* Contextual Multi-Select Action Bar (Section 5) */}
      {selectedAssets.length > 0 && (
        <div
          data-testid="wis-assets-bulk-bar"
          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 ${tokens.badgeAccent}`}
        >
          <span className="text-[10.5px] font-semibold">
            {selectedAssets.length} asset{selectedAssets.length === 1 ? '' : 's'} selected
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="wis-assets-bulk-zip"
              disabled={isZipping}
              onClick={() => void handleExportZip(selectedAssets)}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold transition ${tokens.btnPrimary}`}
            >
              <Download className="h-3 w-3" aria-hidden="true" /> Download Selected
            </button>
            <button
              type="button"
              data-testid="wis-assets-bulk-copy"
              onClick={() => void handleCopyMultipleUrls(selectedAssets)}
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium transition ${tokens.btn}`}
            >
              <Copy className="h-3 w-3" aria-hidden="true" /> Copy URLs
            </button>
            <button
              type="button"
              data-testid="wis-assets-bulk-csv"
              onClick={() => {
                const ok = onExportCsv(selectedAssets);
                showBanner(
                  ok,
                  ok ? `Exported ${selectedAssets.length} selected row(s)` : 'CSV blocked',
                );
              }}
              className={`rounded border px-2 py-0.5 text-[10px] font-medium transition ${tokens.btn}`}
            >
              Export Metadata CSV
            </button>
            {onSaveAssetsToCollection && (
              <button
                type="button"
                data-testid="wis-assets-bulk-save-collection"
                onClick={() => void handleSaveTargetsToCollection(selectedAssets)}
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium transition ${tokens.btn}`}
              >
                <FolderPlus className="h-3 w-3" aria-hidden="true" /> Save to Collection
              </button>
            )}
            <button
              type="button"
              data-testid="wis-assets-deselect-all"
              onClick={handleDeselectAll}
              className={`rounded border px-2 py-0.5 text-[10px] font-medium transition ${tokens.btn}`}
            >
              Deselect all
            </button>
          </div>
        </div>
      )}

      {/* Compact Collapsible Scan Notices & 3D Scene Info (never crowds out the asset grid) */}
      {result &&
        (result.limitations.length > 0 ||
          ((category === '3d-model' || category === 'all') &&
            (result.threeDFrameworks.length > 0 || result.threeDNotices.length > 0))) && (
          <div className="flex shrink-0 flex-col gap-1">
            {result.limitations.length > 0 && (
              <details
                data-testid="wis-assets-limitations"
                className={`rounded-md border px-2 py-0.5 text-[9.5px] ${tokens.bannerWarning}`}
              >
                <summary className="cursor-pointer font-medium select-none">
                  Scan notice ({result.limitations.length}) — click for CORS / scan-limit details
                </summary>
                <div className="pt-1 opacity-95">{result.limitations.join(' ')}</div>
              </details>
            )}

            {(category === '3d-model' || category === 'all') &&
              (result.threeDFrameworks.length > 0 || result.threeDNotices.length > 0) && (
                <details
                  data-testid="wis-3d-frameworks"
                  open={category === '3d-model'}
                  className={`rounded-md border px-2 py-0.5 text-[9.5px] ${tokens.cardSurface}`}
                >
                  <summary className="flex cursor-pointer items-center justify-between font-medium text-violet-400 select-none">
                    <span>
                      3D Runtime Detected (
                      {result.threeDFrameworks.map((fw) => fw.label).join(', ') || 'Scene'})
                    </span>
                    {result.threeDFrameworks[0] && (
                      <span className={`text-[9px] ${tokens.textMuted}`}>
                        Canvases: {result.threeDFrameworks[0].canvasCount}
                        {result.threeDFrameworks[0].canvasDimensions[0]
                          ? ` (${result.threeDFrameworks[0].canvasDimensions[0].width}×${result.threeDFrameworks[0].canvasDimensions[0].height})`
                          : ''}
                      </span>
                    )}
                  </summary>
                  <div className="mt-1 space-y-1 pb-1">
                    {result.threeDFrameworks.map((fw) => (
                      <div
                        key={fw.framework}
                        className={`space-y-0.5 border-t pt-1 ${tokens.divider}`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold">{fw.label}</span>
                            <span className={`text-[9px] ${tokens.textMuted}`}>
                              {fw.framework === 'webgl' || fw.framework === 'webgpu'
                                ? 'Canvas API'
                                : '3D Runtime'}
                            </span>
                          </div>
                          <div className="flex items-center gap-1">
                            <span
                              className={`rounded px-1 py-0.5 text-[9px] uppercase ${tokens.badgeAccent}`}
                            >
                              {fw.confidence} confidence
                            </span>
                            <span
                              className={`text-[9px] ${fw.modelFilesIdentified ? 'text-emerald-400' : 'text-amber-400'}`}
                            >
                              {fw.modelFilesIdentified ? 'Model URLs found' : 'No model URLs found'}
                            </span>
                          </div>
                        </div>
                        <div className={`text-[9px] ${tokens.textMuted}`}>
                          {fw.evidence.join(' · ')}
                        </div>
                      </div>
                    ))}
                    {result.threeDNotices.length > 0 && (
                      <div
                        data-testid="wis-3d-notices"
                        className={`rounded border px-1.5 py-1 text-[9.5px] ${tokens.bannerWarning}`}
                      >
                        {result.threeDNotices.join(' ')}
                      </div>
                    )}
                  </div>
                </details>
              )}
          </div>
        )}

      {/* DUPLICATES VIEW */}
      {activeTab === 'duplicates' && (
        <div
          data-testid="wis-assets-duplicates-view"
          className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1"
        >
          {duplicateGroups.length === 0 ? (
            <div
              className={`rounded-lg border p-6 text-center text-[11px] ${tokens.subtleSurface} ${tokens.textMuted}`}
            >
              No exact-URL, normalized-URL, hash, or multi-DOM duplicates detected in this scan.
            </div>
          ) : (
            duplicateGroups.map((group) => (
              <div
                key={group.groupId}
                data-testid={`wis-dup-group-${group.matchKind}`}
                className={`space-y-1 rounded-lg border p-2.5 text-[10.5px] ${tokens.cardSurface}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span
                    className={`rounded border px-1.5 py-0.5 font-mono text-[9px] uppercase ${tokens.badgeAccent}`}
                  >
                    {group.matchKind}
                  </span>
                  <span className="font-mono text-[10px]">
                    {group.totalOccurrences} reference(s) · {group.assetIds.length} unique asset(s)
                  </span>
                </div>
                <div className="truncate font-mono text-[10px]">{group.keyLabel}</div>
                <div className="space-y-0.5">
                  {group.selectors.slice(0, 8).map((sel) => (
                    <div
                      key={sel}
                      className={`truncate font-mono text-[9.5px] ${tokens.textMuted}`}
                    >
                      • {sel}
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {group.assetIds.map((aid) => {
                    const matched = result?.assets.find((a) => a.id === aid);
                    if (!matched) return null;
                    return (
                      <button
                        key={aid}
                        type="button"
                        onClick={() => {
                          setActiveTab('browser');
                          void handleOpenAssetDetail(matched);
                        }}
                        className={`rounded border px-2 py-0.5 text-[9.5px] ${tokens.btn}`}
                      >
                        Inspect {matched.filename}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* COLLECTIONS VIEW */}
      {activeTab === 'collections' && (
        <div
          data-testid="wis-assets-collections-view"
          className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1"
        >
          <div
            className={`flex flex-wrap items-center gap-1.5 rounded-lg border p-2 ${tokens.cardSurface}`}
          >
            <input
              type="text"
              data-testid="wis-collection-new-name"
              value={newCollectionName}
              onChange={(e) => setNewCollectionName(e.target.value)}
              placeholder="New collection name…"
              className={`min-w-[160px] flex-1 rounded border px-2 py-1 text-[10.5px] ${tokens.input}`}
            />
            <button
              type="button"
              data-testid="wis-collection-create-btn"
              disabled={!onCreateCollection}
              onClick={() => {
                if (!onCreateCollection) return;
                const name = newCollectionName.trim() || 'Untitled Collection';
                void onCreateCollection(name).then(() => {
                  setNewCollectionName('');
                  showBanner(true, `Created collection "${name}".`);
                });
              }}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[10.5px] font-semibold ${tokens.btnPrimary}`}
            >
              <FolderPlus className="h-3 w-3" aria-hidden="true" /> Create Collection
            </button>
          </div>

          {!collectionsState || collectionsState.collections.length === 0 ? (
            <div
              className={`rounded-lg border p-6 text-center text-[11px] ${tokens.subtleSurface} ${tokens.textMuted}`}
            >
              No saved collections yet. Create a collection above, select assets in Browser view,
              and click Save to Collection.
            </div>
          ) : (
            collectionsState.collections.map((col) => {
              const records = col.assetIds
                .map((aid) => collectionsState.savedAssets.find((r) => r.id === aid))
                .filter((r): r is NonNullable<typeof r> => Boolean(r));
              const extractedItems = records.map((r) => r.asset);
              return (
                <div
                  key={col.id}
                  data-testid={`wis-collection-card-${col.id}`}
                  className={`space-y-2 rounded-lg border p-2.5 ${tokens.cardSurface}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {renamingCollectionId === col.id ? (
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          className={`rounded border px-2 py-0.5 text-[10.5px] ${tokens.input}`}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (onRenameCollection) {
                              void onRenameCollection(col.id, renameDraft).then(() => {
                                setRenamingCollectionId(null);
                              });
                            }
                          }}
                          className={`rounded border px-2 py-0.5 text-[10px] ${tokens.btnPrimary}`}
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <div>
                        <div className="text-[11px] font-semibold">
                          {col.name}{' '}
                          <span className={`font-mono text-[10px] ${tokens.textMuted}`}>
                            ({records.length})
                          </span>
                        </div>
                        <div className={`text-[9.5px] ${tokens.textMuted}`}>
                          Local IndexedDB metadata · Updated{' '}
                          {new Date(col.updatedAt).toLocaleString()}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveCollectionId(col.id);
                          showBanner(true, `Active target collection set to "${col.name}".`);
                        }}
                        className={`rounded border px-2 py-0.5 text-[9.5px] ${
                          resolvedTargetCollectionId === col.id ? tokens.pillActive : tokens.btn
                        }`}
                      >
                        {resolvedTargetCollectionId === col.id ? 'Target ✓' : 'Set Target'}
                      </button>
                      <button
                        type="button"
                        disabled={extractedItems.length === 0}
                        onClick={() => void handleExportZip(extractedItems)}
                        className={`rounded border px-2 py-0.5 text-[9.5px] ${tokens.btnPrimary}`}
                      >
                        ZIP
                      </button>
                      <button
                        type="button"
                        disabled={extractedItems.length === 0}
                        onClick={() => onExportCsv(extractedItems)}
                        className={`rounded border px-2 py-0.5 text-[9.5px] ${tokens.btn}`}
                      >
                        CSV
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingCollectionId(col.id);
                          setRenameDraft(col.name);
                        }}
                        className={`rounded border px-2 py-0.5 text-[9.5px] ${tokens.btn}`}
                      >
                        Rename
                      </button>
                      {onDeleteCollection && (
                        <button
                          type="button"
                          onClick={() => void onDeleteCollection(col.id)}
                          className={`rounded border px-2 py-0.5 text-[9.5px] ${tokens.btnDanger}`}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>

                  {records.length > 0 && (
                    <div className="space-y-1">
                      {records.map((rec) => (
                        <div
                          key={rec.id}
                          className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2 py-1 text-[10px] ${tokens.subtleSurface}`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-mono font-medium">
                              {rec.asset.filename}
                            </div>
                            <div className={`truncate font-mono text-[9px] ${tokens.textMuted}`}>
                              {rec.storageOriginType === 'cached-preview'
                                ? 'Cached Offline Preview (IndexedDB)'
                                : rec.storageOriginType === 'downloaded-local'
                                  ? 'Downloaded Local Asset'
                                  : 'Saved Source URL Reference (online URL — not offline bytes)'}{' '}
                              · {rec.asset.category}
                            </div>
                          </div>
                          {onRemoveAssetFromCollection && (
                            <button
                              type="button"
                              onClick={() => void onRemoveAssetFromCollection(col.id, rec.id)}
                              className={`rounded border px-1.5 py-0.5 text-[9.5px] ${tokens.btn}`}
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* STORAGE VIEW */}
      {activeTab === 'storage' && (
        <div
          data-testid="wis-assets-storage-view"
          className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1"
        >
          <div className={`space-y-2 rounded-lg border p-3 text-[10.5px] ${tokens.cardSurface}`}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-semibold">
                <Database className="h-3.5 w-3.5 text-violet-400" aria-hidden="true" />
                <span>Local Asset Library Storage (Extension IndexedDB)</span>
              </div>
              <span className="font-mono text-[10px]">
                {formatBytes(collectionsState?.quota.totalBytes ?? 0) || '0 B'} /{' '}
                {formatBytes(collectionsState?.quota.maxBytes ?? 30 * 1024 * 1024)}
              </span>
            </div>

            <div className={`rounded border p-2 text-[10px] ${tokens.subtleSurface}`}>
              Deleting collections, saved records, or cached previews affects only local extension
              IndexedDB storage. It never modifies or deletes any remote website resource or files
              on your disk.
            </div>

            <div className="grid grid-cols-3 gap-2 text-[10px]">
              <div className={`rounded border px-2 py-1.5 ${tokens.subtleSurface}`}>
                <div className={tokens.textMuted}>Collections</div>
                <div className="font-mono text-xs font-bold">
                  {collectionsState?.quota.collectionCount ?? 0}
                </div>
              </div>
              <div className={`rounded border px-2 py-1.5 ${tokens.subtleSurface}`}>
                <div className={tokens.textMuted}>Saved Records</div>
                <div className="font-mono text-xs font-bold">
                  {collectionsState?.quota.savedAssetCount ?? 0}
                </div>
              </div>
              <div className={`rounded border px-2 py-1.5 ${tokens.subtleSurface}`}>
                <div className={tokens.textMuted}>Cached Previews</div>
                <div className="font-mono text-xs font-bold">
                  {collectionsState?.quota.cachedPreviewCount ?? 0}
                </div>
              </div>
            </div>

            {onClearAssetCache && (
              <button
                type="button"
                data-testid="wis-assets-clear-cache"
                onClick={() => {
                  void onClearAssetCache().then(() =>
                    showBanner(
                      true,
                      'Cleared local preview bytes cleanly (collection links preserved).',
                    ),
                  );
                }}
                className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[10.5px] font-medium ${tokens.btnDanger}`}
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" /> Clear Cached Preview Bytes
              </button>
            )}
          </div>

          {collectionsState && collectionsState.savedAssets.length > 0 && (
            <div className={`space-y-1 rounded-lg border p-2.5 ${tokens.cardSurface}`}>
              <div className="text-[11px] font-semibold">
                Saved Asset Records ({collectionsState.savedAssets.length})
              </div>
              {collectionsState.savedAssets.map((rec) => (
                <div
                  key={rec.id}
                  className={`flex items-center justify-between gap-2 rounded border px-2 py-1 text-[10px] ${tokens.subtleSurface}`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-mono">{rec.asset.filename}</div>
                    <div className={`text-[9px] ${tokens.textMuted}`}>
                      {rec.storageOriginType} · {formatBytes(rec.byteSize) || 'metadata only'}
                    </div>
                  </div>
                  {onDeleteStoredAssetRecord && (
                    <button
                      type="button"
                      onClick={() => void onDeleteStoredAssetRecord(rec.id)}
                      className={`rounded border px-1.5 py-0.5 text-[9.5px] ${tokens.btnDanger}`}
                    >
                      Delete Record
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main Split Workspace: Asset Grid/List + Optional Detail/3D Drawer */}
      {activeTab === 'browser' && (
        <div className="@container relative flex min-h-0 flex-1 gap-2.5 overflow-hidden">
          {/* Scrollable Grid / List */}
          <div
            data-testid="wis-assets-list-scroll"
            onScroll={(e) => {
              const el = e.currentTarget;
              if (
                renderLimit < filteredAssets.length &&
                el.scrollHeight - el.scrollTop - el.clientHeight < 160
              ) {
                setRenderLimit((prev) => prev + PAGE_WINDOW_SIZE);
              }
            }}
            className={`min-h-0 flex-1 overflow-y-auto pr-1 ${
              expanded3D ? 'hidden' : detailAsset ? 'hidden @[620px]:block' : 'block'
            }`}
          >
            {filteredAssets.length === 0 ? (
              <div
                data-testid="wis-assets-empty"
                className={`rounded-lg border py-8 text-center text-[11px] ${tokens.subtleSurface} ${tokens.textMuted}`}
              >
                {isScanning
                  ? 'Scanning webpage for images, SVGs, fonts, media, 3D scenes, and downloadable files...'
                  : 'No matching assets found for the current filters.'}
              </div>
            ) : (
              <>
                <div
                  data-testid="wis-assets-collection"
                  data-layout={viewMode}
                  className={
                    viewMode === 'grid'
                      ? detailAsset
                        ? 'grid grid-cols-1 gap-2 sm:grid-cols-2'
                        : 'grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3'
                      : 'space-y-1.5'
                  }
                >
                  {visibleAssets.map((asset, idx) => {
                    const dims = asset.naturalDimensions ?? asset.renderedDimensions;
                    const dlCheck = canAttemptAssetDownload(asset);
                    const feedback = itemStatus[asset.id];
                    const isChecked = Boolean(selectedIds[asset.id]);
                    const isDetailActive = detailAsset?.id === asset.id;
                    const formatLabel = getAssetFormatLabel(asset);
                    const knownBytes = inspected3D[asset.id]?.byteSize ?? asset.byteSize;

                    return (
                      <article
                        key={asset.id}
                        data-testid={`wis-asset-item-${idx}`}
                        className={`wis-asset-card flex flex-col justify-between rounded-lg border p-2 transition ${
                          isDetailActive ? tokens.pillActive : tokens.cardSurface
                        }`}
                      >
                        {viewMode === 'grid' ? (
                          <>
                            {/* Uniform Grid Thumbnail Stage */}
                            <div className="relative">
                              <input
                                type="checkbox"
                                data-testid={`wis-asset-select-${idx}`}
                                aria-label={`Select ${asset.filename}`}
                                checked={isChecked}
                                onChange={(e) =>
                                  setSelectedIds((prev) => ({
                                    ...prev,
                                    [asset.id]: e.target.checked,
                                  }))
                                }
                                className="absolute top-1.5 left-1.5 z-10 h-3.5 w-3.5 cursor-pointer rounded accent-violet-500"
                              />

                              {asset.occurrences > 1 && (
                                <span
                                  title={`Referenced ${asset.occurrences} times`}
                                  className={`pointer-events-none absolute top-1.5 right-1.5 z-10 rounded px-1 py-0.5 font-mono text-[9px] font-semibold ${tokens.badgeAccent}`}
                                >
                                  ×{asset.occurrences}
                                </span>
                              )}

                              <button
                                type="button"
                                data-testid={`wis-asset-open-detail-${idx}`}
                                aria-label={`Inspect details for ${asset.filename}`}
                                onClick={() => void handleOpenAssetDetail(asset)}
                                className={`flex h-24 w-full items-center justify-center overflow-hidden rounded-md border ${tokens.divider} ${tokens.checkerboardClass} ${tokens.focusRing}`}
                              >
                                {renderThumbnail(asset, 'h-full w-full')}
                              </button>
                            </div>

                            {/* Card Metadata */}
                            <div className="mt-1.5 min-w-0 space-y-0.5">
                              <div
                                className={`flex flex-wrap items-center gap-1 font-mono text-[9.5px] ${tokens.textMuted}`}
                              >
                                <span className="font-semibold">{formatLabel}</span>
                                <span>·</span>
                                <span>
                                  {dims ? `${dims.width} × ${dims.height}` : 'Size unknown'}
                                </span>
                                {knownBytes !== null && <span>· {formatBytes(knownBytes)}</span>}
                              </div>

                              <button
                                type="button"
                                onClick={() => void handleOpenAssetDetail(asset)}
                                title={asset.filename}
                                className={`block w-full truncate text-left font-mono text-[10.5px] font-semibold hover:text-violet-400 ${tokens.focusRing}`}
                              >
                                {asset.filename}
                              </button>

                              <div
                                className={`flex items-center justify-between gap-1 text-[9px] ${tokens.textMuted}`}
                              >
                                <span className="truncate">
                                  &lt;{asset.sourceElement.tagName}&gt; · {asset.originRelation}
                                </span>
                                {asset.category === '3d-model' && asset.metadata.threeD && (
                                  <span
                                    data-testid={`wis-3d-status-${idx}`}
                                    className={`shrink-0 rounded px-1 py-0.5 ${tokens.badgeAccent}`}
                                  >
                                    {formatThreeDStatusLabel(
                                      inspected3D[asset.id]?.verificationStatus ??
                                        asset.metadata.threeD.verificationStatus,
                                    )}
                                  </span>
                                )}
                              </div>
                            </div>
                          </>
                        ) : (
                          /* Compact List Row */
                          <div className="flex items-start gap-2">
                            <input
                              type="checkbox"
                              data-testid={`wis-asset-select-${idx}`}
                              aria-label={`Select ${asset.filename}`}
                              checked={isChecked}
                              onChange={(e) =>
                                setSelectedIds((prev) => ({
                                  ...prev,
                                  [asset.id]: e.target.checked,
                                }))
                              }
                              className="mt-1 shrink-0 accent-violet-500"
                            />

                            <button
                              type="button"
                              data-testid={`wis-asset-open-detail-${idx}`}
                              aria-label={`Inspect details for ${asset.filename}`}
                              onClick={() => void handleOpenAssetDetail(asset)}
                              className={`flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded border ${tokens.divider} ${tokens.checkerboardClass} ${tokens.focusRing}`}
                            >
                              {renderThumbnail(asset, 'h-full w-full')}
                            </button>

                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex items-center justify-between gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleOpenAssetDetail(asset)}
                                  title={asset.filename}
                                  className={`truncate text-left font-mono text-[10.5px] font-semibold hover:text-violet-400 ${tokens.focusRing}`}
                                >
                                  {asset.filename}
                                </button>
                                <span
                                  className={`shrink-0 rounded px-1 py-0.5 font-mono text-[9px] ${tokens.badgeAccent}`}
                                >
                                  ×{asset.occurrences}
                                </span>
                              </div>

                              <div
                                className={`flex flex-wrap items-center gap-1 text-[9.5px] ${tokens.textMuted}`}
                              >
                                <span>{formatLabel}</span>
                                <span>
                                  · {dims ? `${dims.width}×${dims.height}` : 'Size unknown'}
                                </span>
                                {knownBytes !== null && <span>· {formatBytes(knownBytes)}</span>}
                                {asset.category === '3d-model' && asset.metadata.threeD && (
                                  <span
                                    data-testid={`wis-3d-status-${idx}`}
                                    className={`rounded px-1 py-0.5 text-[9px] ${tokens.badgeAccent}`}
                                  >
                                    {formatThreeDStatusLabel(
                                      inspected3D[asset.id]?.verificationStatus ??
                                        asset.metadata.threeD.verificationStatus,
                                    )}
                                  </span>
                                )}
                              </div>

                              <div
                                className={`truncate font-mono text-[9px] ${tokens.textMuted}`}
                                title={asset.resolvedUrl}
                              >
                                {asset.resolvedUrl}
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Card Footer Actions */}
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-1 border-t border-zinc-500/15 pt-1.5">
                          <div className="flex flex-wrap items-center gap-1">
                            <button
                              type="button"
                              data-testid={`wis-asset-copy-${idx}`}
                              title="Copy asset URL"
                              aria-label={`Copy URL for ${asset.filename}`}
                              onClick={() => void handleCopyUrl(asset, idx)}
                              className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[9.5px] transition ${tokens.btn}`}
                            >
                              <Copy className="h-2.5 w-2.5" aria-hidden="true" /> Copy
                            </button>

                            {isSafeHttpUrl(asset.resolvedUrl) && (
                              <a
                                href={asset.resolvedUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                data-testid={`wis-asset-open-${idx}`}
                                aria-label={`Open ${asset.filename} in new tab`}
                                className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[9.5px] transition ${tokens.btn}`}
                              >
                                <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                              </a>
                            )}

                            {asset.category === '3d-model' && (
                              <button
                                type="button"
                                data-testid={`wis-asset-3d-inspect-${idx}`}
                                onClick={() => void handleOpenAssetDetail(asset)}
                                className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[9.5px] font-medium transition ${tokens.btn}`}
                              >
                                <Eye className="h-2.5 w-2.5" aria-hidden="true" /> Preview
                              </button>
                            )}

                            <button
                              type="button"
                              data-testid={`wis-asset-download-${idx}`}
                              disabled={!dlCheck.supported}
                              title={dlCheck.reason ?? `Download ${asset.filename}`}
                              aria-label={`Download ${asset.filename}`}
                              onClick={() => void handleDownloadOne(asset)}
                              className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[9.5px] transition ${tokens.btn}`}
                            >
                              <Download className="h-2.5 w-2.5" aria-hidden="true" />
                            </button>
                          </div>

                          {feedback && (
                            <span
                              data-testid={`wis-asset-feedback-${idx}`}
                              className={`text-[9px] font-medium ${feedback.ok ? 'text-emerald-400' : 'text-amber-400'}`}
                            >
                              {feedback.text}
                            </span>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>

                {renderLimit < filteredAssets.length && (
                  <div className="mt-2 text-center">
                    <button
                      type="button"
                      data-testid="wis-assets-load-more"
                      onClick={() => setRenderLimit((prev) => prev + PAGE_WINDOW_SIZE)}
                      className={`rounded-md border px-3 py-1 text-[10px] font-medium transition ${tokens.btn}`}
                    >
                      Show more ({filteredAssets.length - renderLimit} remaining)
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Integrated Side Detail Drawer / Expanded 3D Overlay (Section 6) */}
          {detailAsset && (
            <div
              {...(expanded3D
                ? {
                    role: 'dialog',
                    'aria-modal': 'true',
                    'aria-label': `Expanded preview for ${detailAsset.filename}`,
                  }
                : {})}
              className={
                expanded3D
                  ? `absolute inset-0 z-20 flex min-h-0 flex-col rounded-lg ${isDark ? 'bg-[#0c0d12]' : 'bg-white'}`
                  : 'flex min-h-0 w-full shrink-0 flex-col @[620px]:w-[300px] @[720px]:w-[320px]'
              }
            >
              <AssetDetailDrawer
                key={detailAsset.id}
                asset={detailAsset}
                inspected3D={inspected3D[detailAsset.id]}
                loading3D={loading3D}
                expanded3D={expanded3D}
                isDark={isDark}
                isSelected={Boolean(selectedIds[detailAsset.id])}
                formatBytes={formatBytes}
                isSafeHttpUrl={isSafeHttpUrl}
                onCopyUrl={(item) => void handleCopyUrl(item)}
                onDownloadOne={(item) => void handleDownloadOne(item)}
                onCancel3DLoad={() => {
                  abort3DRef.current?.abort();
                  setLoading3D(false);
                }}
                onToggleExpand3D={() => setExpanded3D((v) => !v)}
                onDownload3DPackage={(item) => void handleDownload3DPackage(item)}
                {...(onInspectNode ? { onInspectSourceElement: onInspectNode } : {})}
                onToggleSelect={(aid) =>
                  setSelectedIds((prev) => {
                    const next = { ...prev };
                    if (next[aid]) delete next[aid];
                    else next[aid] = true;
                    return next;
                  })
                }
                {...(onSaveAssetsToCollection && onCreateCollection
                  ? {
                      onSaveToCollection: (item: ExtractedAsset) =>
                        void handleSaveTargetsToCollection([item]),
                    }
                  : {})}
                onClose={() => {
                  abort3DRef.current?.abort();
                  setExpanded3D(false);
                  setDetailAssetId(null);
                  setLoading3D(false);
                }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
