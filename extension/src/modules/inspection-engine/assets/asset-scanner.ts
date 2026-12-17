import type {
  AssetAvailabilityStatus,
  AssetDimensions,
  AssetDiscoveryMethod,
  AssetScanProgress,
  AssetScanResult,
  AssetSourceElementMeta,
  ExtractedAsset,
  ThreeDFrameworkDetection,
  ThreeDRuntimeProbeResult,
} from '@wis/shared-types';
import {
  buildCssSelector,
  scanAccessibleDom,
  type DomNodeRegistry,
} from '../../dom-engine/index.js';
import {
  classifyByExtensionOrMime,
  classifyDownloadableLink,
  isFaviconLinkRel,
  isLikelyIconFontElement,
  isLikelySvgIcon,
} from './asset-classifier.js';
import { AssetDeduplicator } from './asset-deduplicator.js';
import {
  buildResourceTimingSizeMap,
  extractFontsFromDocuments,
  sanitizeInlineSvg,
} from './asset-metadata.js';
import {
  extractCssUrlTokens,
  fnv1aHash,
  parseSrcsetCandidates,
  resolveAssetUrl,
} from './asset-normalizer.js';
import { scan3DModelsAndFrameworks } from './three-d-detector.js';

export interface AssetScanOptions {
  readonly maxNodes?: number;
  readonly batchSize?: number;
  readonly signal?: AbortSignal;
  readonly runtimeProbe?: ThreeDRuntimeProbeResult | null;
  readonly onProgress?: (progress: AssetScanProgress) => void;
}

const DEFAULT_MAX_NODES = 5000;
const DEFAULT_BATCH_SIZE = 120;

function yieldToMainThread(win: Window | null): Promise<void> {
  return new Promise((resolve) => {
    if (win && typeof win.requestAnimationFrame === 'function') {
      win.requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function readRenderedDimensions(el: Element): AssetDimensions | null {
  try {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) {
      return {
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
    }
  } catch {
    // Layout unavailable
  }
  return null;
}

function buildSourceMeta(
  element: Element,
  registry: DomNodeRegistry,
  inShadowDom: boolean,
  inIframe: boolean,
): AssetSourceElementMeta {
  return {
    tagName: element.tagName.toLowerCase(),
    selector: buildCssSelector(element),
    nodeId: registry.getOrAssignId(element),
    inShadowDom,
    inIframe,
  };
}

function subtypeToDiscoveryMethod(subtype: ExtractedAsset['subtype']): AssetDiscoveryMethod {
  switch (subtype) {
    case 'img':
      return 'img-element';
    case 'picture-source':
      return 'picture-source';
    case 'inline-svg':
    case 'svg-icon':
      return 'inline-svg';
    case 'external-svg':
      return 'external-svg';
    case 'svg-use':
      return 'svg-sprite-use';
    case 'favicon':
      return 'link-favicon';
    case 'font-face':
      return 'font-face';
    case 'font-loaded':
    case 'icon-font':
      return 'computed-font';
    case 'video':
      return 'video-element';
    case 'audio':
      return 'audio-element';
    case 'media-source':
      return 'media-source';
    case 'css-background':
      return 'css-background';
    case 'download-link':
      return 'download-link';
    default:
      return '3d-model-ref';
  }
}

export async function scanPageAssets(
  topDocument: Document,
  registry: DomNodeRegistry,
  options: AssetScanOptions = {},
): Promise<AssetScanResult> {
  const maxNodes = options.maxNodes ?? DEFAULT_MAX_NODES;
  const batchSize = Math.max(10, options.batchSize ?? DEFAULT_BATCH_SIZE);
  const signal = options.signal;
  const scannedAt = Date.now();
  const topWindow = topDocument.defaultView;
  const pageOrigin =
    topWindow?.location?.origin && topWindow.location.origin !== 'null'
      ? topWindow.location.origin
      : '';

  const dedup = new AssetDeduplicator();
  const traversal = scanAccessibleDom(topDocument, maxNodes + 1);
  const resourceSizes = buildResourceTimingSizeMap(topWindow);
  const inaccessibleSet = new Set<string>(
    traversal.limitations.filter((msg) => !msg.startsWith('DOM scan reached ')),
  );
  const nodesToScan = traversal.nodes.slice(0, maxNodes);
  const truncatedByLimit = traversal.nodes.length > maxNodes;

  if (signal?.aborted) {
    return buildResultSnapshot('cancelled', dedup, 0, truncatedByLimit, [], [], [], scannedAt);
  }

  options.onProgress?.({
    status: 'scanning',
    scannedNodes: 0,
    totalNodes: nodesToScan.length,
    foundAssets: 0,
  });

  const addUrlAsset = (
    element: Element,
    inShadowDom: boolean,
    inIframe: boolean,
    rawUrl: string,
    params: {
      forceCategory?: ExtractedAsset['category'];
      categoryFallback?: ExtractedAsset['category'];
      subtype: ExtractedAsset['subtype'];
      mimeHint?: string | null;
      naturalDimensions?: AssetDimensions | null;
      renderedDimensions?: AssetDimensions | null;
      altOrLabel?: string | null;
      status?: AssetAvailabilityStatus;
      metadata?: ExtractedAsset['metadata'];
    },
  ) => {
    const docBase = element.ownerDocument.baseURI || topDocument.baseURI || 'http://localhost/';
    const normalized = resolveAssetUrl(rawUrl, docBase, pageOrigin);
    if (!normalized) return;

    const mimeType = normalized.mimeType ?? params.mimeHint ?? null;
    const category =
      params.forceCategory ??
      classifyByExtensionOrMime(normalized.extension, mimeType, params.categoryFallback) ??
      params.categoryFallback;
    if (!category) return;

    const byteSize = normalized.byteSize ?? resourceSizes.get(normalized.resolvedUrl) ?? null;

    dedup.add(
      {
        id: `asset-${fnv1aHash(`${category}|${normalized.dedupKey}`)}`,
        category,
        subtype: params.subtype,
        originalUrl: normalized.originalUrl,
        resolvedUrl: normalized.resolvedUrl,
        filename: normalized.filename,
        extension: normalized.extension,
        mimeType,
        naturalDimensions: params.naturalDimensions ?? null,
        renderedDimensions: params.renderedDimensions ?? null,
        byteSize,
        altOrLabel: params.altOrLabel ?? null,
        sourceElement: buildSourceMeta(element, registry, inShadowDom, inIframe),
        discoveryMethod: subtypeToDiscoveryMethod(params.subtype),
        usageConfidence:
          params.subtype === 'font-loaded' || params.subtype === 'icon-font'
            ? 'inferred'
            : 'confirmed',
        ...(normalized.originRelation === 'data'
          ? { contentHash: fnv1aHash(normalized.resolvedUrl) }
          : {}),
        occurrences: 1,
        extractedAt: scannedAt,
        status: params.status ?? 'loaded',
        originRelation: normalized.originRelation,
        metadata: params.metadata ?? {},
      },
      normalized.dedupKey,
    );
  };

  let scannedNodes = 0;
  const fontUsageMap = new Map<string, { count: number; tags: Set<string> }>();

  for (let i = 0; i < nodesToScan.length; i += 1) {
    if (signal?.aborted) {
      return buildResultSnapshot(
        'cancelled',
        dedup,
        scannedNodes,
        truncatedByLimit,
        Array.from(inaccessibleSet),
        [],
        [],
        scannedAt,
      );
    }

    const { element, inShadowDom, inIframe } = nodesToScan[i]!;
    const tag = element.tagName.toLowerCase();
    scannedNodes += 1;

    if (tag === 'img') {
      const img = element as HTMLImageElement;
      const rendered = readRenderedDimensions(img);
      const natural =
        img.naturalWidth > 0 && img.naturalHeight > 0
          ? { width: img.naturalWidth, height: img.naturalHeight }
          : null;
      const loadingAttr = img.getAttribute('loading') ?? undefined;
      const srcsetAttr = img.getAttribute('srcset') ?? img.getAttribute('data-srcset') ?? undefined;
      const lazyRaw =
        img.getAttribute('data-src') ||
        img.getAttribute('data-lazy-src') ||
        img.getAttribute('data-original');
      const primaryRaw = img.currentSrc || img.getAttribute('src') || lazyRaw;
      const altText = img.getAttribute('alt') ?? undefined;
      const status: AssetAvailabilityStatus =
        loadingAttr === 'lazy' && (!img.complete || img.naturalWidth === 0)
          ? 'lazy'
          : lazyRaw && !img.getAttribute('src')
            ? 'lazy'
            : img.complete &&
                img.getAttribute('src') &&
                img.naturalWidth === 0 &&
                !img.currentSrc.startsWith('data:image/svg+xml')
              ? 'error'
              : 'loaded';

      const seenOnImg = new Set<string>();
      const imgBase = img.ownerDocument.baseURI || topDocument.baseURI || 'http://localhost/';

      if (primaryRaw) {
        const resolvedPrimary = resolveAssetUrl(primaryRaw, imgBase, pageOrigin);
        if (resolvedPrimary) seenOnImg.add(resolvedPrimary.dedupKey);
        addUrlAsset(img, inShadowDom, inIframe, primaryRaw, {
          categoryFallback: 'raster-image',
          subtype: 'img',
          naturalDimensions: natural,
          renderedDimensions: rendered,
          altOrLabel: altText?.trim() || null,
          status,
          metadata: {
            ...(altText !== undefined ? { altText } : {}),
            ...(srcsetAttr ? { srcset: srcsetAttr } : {}),
            ...(loadingAttr ? { loadingAttribute: loadingAttr } : {}),
          },
        });
      }

      if (srcsetAttr) {
        for (const candidate of parseSrcsetCandidates(srcsetAttr)) {
          const resolvedCandidate = resolveAssetUrl(candidate, imgBase, pageOrigin);
          if (!resolvedCandidate || seenOnImg.has(resolvedCandidate.dedupKey)) {
            continue;
          }
          seenOnImg.add(resolvedCandidate.dedupKey);
          addUrlAsset(img, inShadowDom, inIframe, candidate, {
            categoryFallback: 'raster-image',
            subtype: 'img',
            naturalDimensions: null,
            renderedDimensions: rendered,
            altOrLabel: altText?.trim() || null,
            status: status === 'error' ? 'error' : 'metadata-only',
            metadata: {
              ...(altText !== undefined ? { altText } : {}),
              srcset: srcsetAttr,
            },
          });
        }
      }
    } else if (tag === 'source') {
      const parent = element.parentElement;
      const parentTag = parent?.tagName.toLowerCase();
      if (parentTag === 'picture') {
        const siblingImg = parent?.querySelector('img');
        const activeImgUrl = siblingImg?.currentSrc
          ? resolveAssetUrl(
              siblingImg.currentSrc,
              siblingImg.ownerDocument.baseURI || topDocument.baseURI || 'http://localhost/',
              pageOrigin,
            )?.dedupKey
          : null;
        const srcsetAttr = element.getAttribute('srcset') ?? element.getAttribute('src');
        if (srcsetAttr) {
          const srcBase =
            element.ownerDocument.baseURI || topDocument.baseURI || 'http://localhost/';
          for (const candidate of parseSrcsetCandidates(srcsetAttr)) {
            const candidateResolved = resolveAssetUrl(candidate, srcBase, pageOrigin);
            if (activeImgUrl && candidateResolved?.dedupKey === activeImgUrl) {
              continue;
            }
            addUrlAsset(element, inShadowDom, inIframe, candidate, {
              categoryFallback: 'raster-image',
              subtype: 'picture-source',
              mimeHint: element.getAttribute('type'),
              status: 'metadata-only',
            });
          }
        }
      } else if (parentTag === 'video' || parentTag === 'audio') {
        const mediaParent = parent as HTMLMediaElement | null;
        const src = element.getAttribute('src');
        const srcBase = element.ownerDocument.baseURI || topDocument.baseURI || 'http://localhost/';
        const srcNorm = src ? resolveAssetUrl(src, srcBase, pageOrigin) : null;
        const parentCurrentNorm = mediaParent?.currentSrc
          ? resolveAssetUrl(mediaParent.currentSrc, srcBase, pageOrigin)
          : null;
        if (src && (!parentCurrentNorm || srcNorm?.dedupKey !== parentCurrentNorm.dedupKey)) {
          addUrlAsset(element, inShadowDom, inIframe, src, {
            categoryFallback: parentTag,
            subtype: 'media-source',
            mimeHint: element.getAttribute('type'),
            status: mediaParent && mediaParent.readyState > 0 ? 'loaded' : 'metadata-only',
          });
        }
      }
    } else if (element instanceof SVGElement && tag === 'svg') {
      const rendered = readRenderedDimensions(element);
      const isIcon = isLikelySvgIcon(element, rendered?.width ?? 0, rendered?.height ?? 0);
      const useEl = element.querySelector('use');
      const useHref = useEl?.getAttribute('href') || useEl?.getAttribute('xlink:href');

      if (useHref && !useHref.startsWith('#')) {
        addUrlAsset(element, inShadowDom, inIframe, useHref, {
          categoryFallback: isIcon ? 'icon' : 'svg',
          subtype: 'svg-use',
          renderedDimensions: rendered,
          altOrLabel: element.getAttribute('aria-label') || null,
          status: 'loaded',
        });
      } else if (useHref && useHref.startsWith('#') && useHref.length > 1) {
        const symbolId = useHref.slice(1);
        const symbolEl = topDocument.getElementById(symbolId);
        if (symbolEl) {
          const tempSvg = topDocument.createElementNS('http://www.w3.org/2000/svg', 'svg');
          const vb = symbolEl.getAttribute('viewBox') || element.getAttribute('viewBox');
          if (vb) tempSvg.setAttribute('viewBox', vb);
          tempSvg.innerHTML = symbolEl.innerHTML;
          const sanitizedSprite = sanitizeInlineSvg(tempSvg);
          if (sanitizedSprite.markup) {
            const contentHash = fnv1aHash(sanitizedSprite.markup);
            const category = isIcon ? 'icon' : 'svg';
            dedup.add(
              {
                id: `${category}-sprite-${contentHash}`,
                category,
                subtype: 'svg-use',
                originalUrl: `inline://svg-sprite/${symbolId}`,
                resolvedUrl: `inline://svg-sprite/${symbolId}`,
                filename: `${symbolId}.svg`,
                extension: 'svg',
                mimeType: 'image/svg+xml',
                naturalDimensions:
                  sanitizedSprite.width && sanitizedSprite.height
                    ? { width: sanitizedSprite.width, height: sanitizedSprite.height }
                    : null,
                renderedDimensions: rendered,
                byteSize: sanitizedSprite.byteSize,
                altOrLabel: sanitizedSprite.accessibleLabel || symbolId,
                sourceElement: buildSourceMeta(element, registry, inShadowDom, inIframe),
                discoveryMethod: 'svg-sprite-use',
                usageConfidence: 'confirmed',
                contentHash,
                occurrences: 1,
                extractedAt: scannedAt,
                status: 'inline',
                originRelation: 'inline',
                metadata: {
                  ...(sanitizedSprite.viewBox ? { viewBox: sanitizedSprite.viewBox } : {}),
                  ...(sanitizedSprite.accessibleLabel
                    ? { accessibleLabel: sanitizedSprite.accessibleLabel }
                    : {}),
                  inlineMarkup: sanitizedSprite.markup,
                },
              },
              `sprite-${symbolId}-${contentHash}`,
            );
          }
        }
      }

      const sanitized = sanitizeInlineSvg(element);
      if (sanitized.markup) {
        const contentHash = fnv1aHash(sanitized.markup);
        const category = isIcon ? 'icon' : 'svg';
        const natural =
          sanitized.width && sanitized.height
            ? { width: sanitized.width, height: sanitized.height }
            : null;
        dedup.add(
          {
            id: `${category}-inline-${contentHash}`,
            category,
            subtype: isIcon ? 'svg-icon' : 'inline-svg',
            originalUrl: `inline://svg/${contentHash}.svg`,
            resolvedUrl: `inline://svg/${contentHash}.svg`,
            filename: `${isIcon ? 'icon' : 'graphic'}-${contentHash.slice(0, 6)}.svg`,
            extension: 'svg',
            mimeType: 'image/svg+xml',
            naturalDimensions: natural,
            renderedDimensions: rendered,
            byteSize: sanitized.byteSize,
            altOrLabel: sanitized.accessibleLabel,
            sourceElement: buildSourceMeta(element, registry, inShadowDom, inIframe),
            discoveryMethod: isIcon ? 'inline-svg' : 'inline-svg',
            usageConfidence: 'confirmed',
            contentHash,
            occurrences: 1,
            extractedAt: scannedAt,
            status: 'inline',
            originRelation: 'inline',
            metadata: {
              ...(sanitized.viewBox ? { viewBox: sanitized.viewBox } : {}),
              ...(sanitized.svgTitle ? { svgTitle: sanitized.svgTitle } : {}),
              ...(sanitized.svgDescription ? { svgDescription: sanitized.svgDescription } : {}),
              ...(sanitized.svgColors.length > 0 ? { svgColors: sanitized.svgColors } : {}),
              ...(sanitized.accessibleLabel ? { accessibleLabel: sanitized.accessibleLabel } : {}),
              inlineMarkup: sanitized.markup,
            },
          },
          `inline-${contentHash}`,
        );
      }
    } else if (tag === 'link') {
      const rel = element.getAttribute('rel');
      const href = element.getAttribute('href');
      if (href && isFaviconLinkRel(rel)) {
        addUrlAsset(element, inShadowDom, inIframe, href, {
          forceCategory: 'icon',
          subtype: 'favicon',
          mimeHint: element.getAttribute('type'),
          altOrLabel: rel?.trim() || 'favicon',
          status: 'loaded',
        });
      }
    } else if (tag === 'video') {
      const video = element as HTMLVideoElement;
      const rendered = readRenderedDimensions(video);
      const natural =
        video.videoWidth > 0 && video.videoHeight > 0
          ? { width: video.videoWidth, height: video.videoHeight }
          : null;
      const duration =
        Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined;
      const rawPoster = video.getAttribute('poster') ?? undefined;
      const videoBase = video.ownerDocument.baseURI || topDocument.baseURI || 'http://localhost/';
      const resolvedPoster = rawPoster ? resolveAssetUrl(rawPoster, videoBase, pageOrigin) : null;
      const posterUrl = resolvedPoster?.resolvedUrl;
      const primarySrc = video.currentSrc || video.getAttribute('src');

      if (primarySrc) {
        addUrlAsset(video, inShadowDom, inIframe, primarySrc, {
          categoryFallback: 'video',
          subtype: 'video',
          naturalDimensions: natural,
          renderedDimensions: rendered,
          altOrLabel: video.getAttribute('aria-label') || video.getAttribute('title') || null,
          status: video.readyState > 0 ? 'loaded' : 'metadata-only',
          metadata: {
            ...(posterUrl ? { posterUrl } : {}),
            ...(duration !== undefined ? { durationSeconds: duration } : {}),
          },
        });
      }
      if (rawPoster && resolvedPoster) {
        addUrlAsset(video, inShadowDom, inIframe, rawPoster, {
          categoryFallback: 'raster-image',
          subtype: 'img',
          altOrLabel: 'Video poster',
          status: 'loaded',
        });
      }
    } else if (tag === 'audio') {
      const audio = element as HTMLAudioElement;
      const duration =
        Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : undefined;
      const primarySrc = audio.currentSrc || audio.getAttribute('src');
      if (primarySrc) {
        addUrlAsset(audio, inShadowDom, inIframe, primarySrc, {
          categoryFallback: 'audio',
          subtype: 'audio',
          altOrLabel: audio.getAttribute('aria-label') || audio.getAttribute('title') || null,
          status: audio.readyState > 0 ? 'loaded' : 'metadata-only',
          metadata: {
            ...(duration !== undefined ? { durationSeconds: duration } : {}),
          },
        });
      }
    } else if (tag === 'a') {
      const href = element.getAttribute('href');
      if (href) {
        const docBase = element.ownerDocument.baseURI || topDocument.baseURI || 'http://localhost/';
        const normalized = resolveAssetUrl(href, docBase, pageOrigin);
        if (normalized) {
          const hasDownload = element.hasAttribute('download');
          const mimeHint = element.getAttribute('type');
          const linkCat = classifyDownloadableLink(
            normalized.resolvedUrl,
            normalized.extension,
            mimeHint,
            hasDownload,
          );
          if (linkCat && linkCat !== '3d-model') {
            const linkText = element.textContent?.trim() || normalized.filename;
            const downloadName = element.getAttribute('download')?.trim();
            dedup.add(
              {
                id: `asset-${fnv1aHash(`${linkCat}|${normalized.dedupKey}`)}`,
                category: linkCat,
                subtype: 'download-link',
                originalUrl: normalized.originalUrl,
                resolvedUrl: normalized.resolvedUrl,
                filename: downloadName || normalized.filename,
                extension: normalized.extension,
                mimeType: normalized.mimeType ?? mimeHint ?? null,
                naturalDimensions: null,
                renderedDimensions: null,
                byteSize: normalized.byteSize ?? resourceSizes.get(normalized.resolvedUrl) ?? null,
                altOrLabel: linkText,
                sourceElement: buildSourceMeta(element, registry, inShadowDom, inIframe),
                occurrences: 1,
                extractedAt: scannedAt,
                status: 'metadata-only',
                originRelation: normalized.originRelation,
                metadata: {
                  linkText,
                },
              },
              normalized.dedupKey,
            );
          }
        }
      }
    }

    // Computed styles for CSS backgrounds & identifiable icon-font elements (read-only)
    if (tag !== 'script' && tag !== 'style' && tag !== 'link' && tag !== 'meta') {
      try {
        const computed = topWindow
          ? topWindow.getComputedStyle(element)
          : getComputedStyle(element);
        const cssImageSources: readonly { readonly prop: string; readonly val: string }[] = [
          { prop: 'background-image', val: computed.backgroundImage },
          {
            prop: 'mask-image',
            val: computed.maskImage || computed.getPropertyValue('-webkit-mask-image'),
          },
        ];
        const rendered = readRenderedDimensions(element);
        for (const cssSource of cssImageSources) {
          if (
            !cssSource.val ||
            cssSource.val === 'none' ||
            !cssSource.val.toLowerCase().includes('url(')
          ) {
            continue;
          }
          for (const rawBgUrl of extractCssUrlTokens(cssSource.val)) {
            const docBase =
              element.ownerDocument.baseURI || topDocument.baseURI || 'http://localhost/';
            const normalized = resolveAssetUrl(rawBgUrl, docBase, pageOrigin);
            if (!normalized) continue;
            dedup.add(
              {
                id: `bg-${fnv1aHash(normalized.dedupKey)}`,
                category: 'background-image',
                subtype: 'css-background',
                originalUrl: normalized.originalUrl,
                resolvedUrl: normalized.resolvedUrl,
                filename: normalized.filename,
                extension: normalized.extension,
                mimeType: normalized.mimeType,
                naturalDimensions: null,
                renderedDimensions: rendered,
                byteSize: normalized.byteSize ?? resourceSizes.get(normalized.resolvedUrl) ?? null,
                altOrLabel: `CSS ${cssSource.prop} on <${tag}>`,
                sourceElement: buildSourceMeta(element, registry, inShadowDom, inIframe),
                occurrences: 1,
                extractedAt: scannedAt,
                status: 'loaded',
                originRelation: normalized.originRelation,
                metadata: {
                  cssProperty: cssSource.prop,
                },
              },
              normalized.dedupKey,
            );
          }
        }

        if (computed.fontFamily) {
          for (const rawFam of computed.fontFamily.split(',')) {
            const cleanFam = rawFam
              .replace(/^["']|["']$/g, '')
              .trim()
              .toLowerCase();
            if (!cleanFam) continue;
            const entry = fontUsageMap.get(cleanFam) ?? { count: 0, tags: new Set<string>() };
            entry.count += 1;
            if (entry.tags.size < 4) entry.tags.add(tag);
            fontUsageMap.set(cleanFam, entry);
          }
        }

        if (
          (tag === 'i' || tag === 'span') &&
          isLikelyIconFontElement(element, computed.fontFamily)
        ) {
          const className = typeof element.className === 'string' ? element.className.trim() : '';
          const glyphKey = `icon-font://${computed.fontFamily}|${className}`;
          dedup.add(
            {
              id: `icon-font-${fnv1aHash(glyphKey)}`,
              category: 'icon',
              subtype: 'icon-font',
              originalUrl: glyphKey,
              resolvedUrl: glyphKey,
              filename: `${className.split(/\s+/)[0] || 'icon'}.glyph`,
              extension: null,
              mimeType: null,
              naturalDimensions: null,
              renderedDimensions: readRenderedDimensions(element),
              byteSize: null,
              altOrLabel: element.getAttribute('aria-label') || className || 'Icon font element',
              sourceElement: buildSourceMeta(element, registry, inShadowDom, inIframe),
              occurrences: 1,
              extractedAt: scannedAt,
              status: 'metadata-only',
              originRelation: 'inline',
              metadata: {
                fontFamily: computed.fontFamily,
              },
            },
            glyphKey,
          );
        }
      } catch {
        // Element style unavailable
      }
    }

    if (scannedNodes % batchSize === 0) {
      options.onProgress?.({
        status: 'scanning',
        scannedNodes,
        totalNodes: nodesToScan.length,
        foundAssets: dedup.getSize(),
      });
      await yieldToMainThread(topWindow);
    }
  }

  if (signal?.aborted) {
    return buildResultSnapshot(
      'cancelled',
      dedup,
      scannedNodes,
      truncatedByLimit,
      Array.from(inaccessibleSet),
      [],
      [],
      scannedAt,
    );
  }

  // Extract accessible @font-face declarations and handle CORS stylesheets honestly
  const fontExtraction = extractFontsFromDocuments(
    traversal.sameOriginDocuments,
    pageOrigin,
    scannedAt,
    resourceSizes,
  );
  for (const fontAsset of fontExtraction.assets) {
    const famKey = fontAsset.metadata.fontFamily?.toLowerCase();
    const usage = famKey ? fontUsageMap.get(famKey) : undefined;
    dedup.add(
      usage
        ? {
            ...fontAsset,
            metadata: {
              ...fontAsset.metadata,
              fontUsageCount: usage.count,
              fontSampleTags: Array.from(usage.tags),
            },
          }
        : fontAsset,
      fontAsset.resolvedUrl,
    );
  }
  for (const sheet of fontExtraction.inaccessibleStylesheets) {
    inaccessibleSet.add(sheet);
  }

  // Scan 3D models, associated dependencies, resource timing requests, and conservative frameworks
  const threeDScan = scan3DModelsAndFrameworks({
    topDocument,
    documents: traversal.sameOriginDocuments,
    nodes: nodesToScan,
    registry,
    resourceSizes,
    pageOrigin,
    scannedAt,
    runtimeProbe: options.runtimeProbe ?? null,
  });
  for (const threeDAsset of threeDScan.assets) {
    dedup.add(threeDAsset, threeDAsset.resolvedUrl);
  }

  options.onProgress?.({
    status: 'completed',
    scannedNodes,
    totalNodes: nodesToScan.length,
    foundAssets: dedup.getSize(),
  });

  return buildResultSnapshot(
    'completed',
    dedup,
    scannedNodes,
    truncatedByLimit,
    Array.from(inaccessibleSet),
    threeDScan.threeDFrameworks,
    threeDScan.threeDNotices,
    scannedAt,
  );
}

function buildResultSnapshot(
  status: AssetScanResult['status'],
  dedup: AssetDeduplicator,
  totalNodesScanned: number,
  truncatedByLimit: boolean,
  inaccessibleStylesheets: readonly string[],
  threeDFrameworks: readonly ThreeDFrameworkDetection[],
  threeDNotices: readonly string[],
  scannedAt: number,
): AssetScanResult {
  const limitations: string[] = [];
  if (inaccessibleStylesheets.length > 0) {
    limitations.push(
      `${inaccessibleStylesheets.length} cross-origin stylesheet or frame boundary could not be inspected due to browser CORS/Same-Origin security policies.`,
    );
  }
  if (truncatedByLimit) {
    limitations.push(
      `Scan stopped after ${totalNodesScanned} DOM nodes to protect page responsiveness.`,
    );
  }

  return {
    status,
    assets: dedup.getAll(),
    countsByCategory: dedup.getCountsByCategory(),
    totalOccurrences: dedup.getTotalOccurrences(),
    totalNodesScanned,
    truncatedByLimit,
    inaccessibleStylesheets,
    limitations,
    threeDFrameworks,
    threeDNotices,
    scannedAt,
  };
}
