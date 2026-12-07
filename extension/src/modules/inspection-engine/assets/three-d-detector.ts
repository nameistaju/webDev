import type {
  AssetDimensions,
  AssetSubtype,
  ExtractedAsset,
  ThreeDConfidence,
  ThreeDFrameworkDetection,
  ThreeDFrameworkId,
  ThreeDRuntimeProbeResult,
} from '@wis/shared-types';
import type { TraversedNode } from '../../dom-engine/index.js';
import { buildCssSelector, type DomNodeRegistry } from '../../dom-engine/index.js';
import { fnv1aHash, resolveAssetUrl } from './asset-normalizer.js';

const PRIORITY_1_3D_EXTS = new Set(['glb', 'gltf']);
const PRIORITY_2_3D_EXTS = new Set(['obj', 'fbx', 'stl', 'usdz', '3ds']);
const ALL_MODEL_EXTS = new Set([...PRIORITY_1_3D_EXTS, ...PRIORITY_2_3D_EXTS]);
const SUPPORT_TEXTURE_EXTS = new Set(['ktx', 'ktx2', 'hdr', 'exr']);

const SCRIPT_3D_URL_REGEX =
  /['"`]([^'"`\s<>]{1,400}\.(?:glb|gltf|obj|fbx|stl|usdz|3ds|ktx2?|hdr|exr)(?:\?[^'"`\s<>]*)?)['"`]/gi;

interface Discovered3DCandidate {
  readonly resolvedUrl: string;
  readonly originalUrl: string;
  readonly filename: string;
  readonly extension: string | null;
  readonly byteSize: number | null;
  readonly originRelation: ExtractedAsset['originRelation'];
  readonly subtype: AssetSubtype;
  readonly formatLabel: string;
  readonly isPriorityFormat: boolean;
  readonly observedVia: Set<'dom' | 'resource-timing' | 'script-url' | 'css' | 'dependency'>;
  readonly sourceTag: string;
  readonly sourceSelector: string;
  readonly sourceNodeId?: string;
  readonly inShadowDom: boolean;
  readonly inIframe: boolean;
  readonly parentModelUrl?: string;
  readonly altOrLabel: string | null;
}

function subtypeFromExtension(ext: string | null): {
  readonly subtype: AssetSubtype;
  readonly formatLabel: string;
  readonly isPriorityFormat: boolean;
} | null {
  if (!ext) return null;
  switch (ext.toLowerCase()) {
    case 'glb':
      return { subtype: 'glb', formatLabel: 'GLB', isPriorityFormat: true };
    case 'gltf':
      return { subtype: 'gltf', formatLabel: 'glTF', isPriorityFormat: true };
    case 'obj':
      return { subtype: 'obj', formatLabel: 'OBJ', isPriorityFormat: false };
    case 'fbx':
      return { subtype: 'fbx', formatLabel: 'FBX', isPriorityFormat: false };
    case 'stl':
      return { subtype: 'stl', formatLabel: 'STL', isPriorityFormat: false };
    case 'usdz':
      return { subtype: 'usdz', formatLabel: 'USDZ', isPriorityFormat: false };
    case '3ds':
      return { subtype: '3ds', formatLabel: '3DS', isPriorityFormat: false };
    case 'ktx':
    case 'ktx2':
      return { subtype: 'ktx-texture', formatLabel: ext.toUpperCase(), isPriorityFormat: false };
    case 'hdr':
    case 'exr':
      return {
        subtype: 'env-map',
        formatLabel: `${ext.toUpperCase()} Env`,
        isPriorityFormat: false,
      };
    default:
      return null;
  }
}

export function scan3DModelsAndFrameworks(params: {
  readonly topDocument: Document;
  readonly documents: readonly Document[];
  readonly nodes: readonly TraversedNode[];
  readonly registry: DomNodeRegistry;
  readonly resourceSizes: ReadonlyMap<string, number>;
  readonly pageOrigin: string;
  readonly scannedAt: number;
  readonly runtimeProbe: ThreeDRuntimeProbeResult | null;
}): {
  readonly assets: readonly ExtractedAsset[];
  readonly threeDFrameworks: readonly ThreeDFrameworkDetection[];
  readonly threeDNotices: readonly string[];
} {
  const {
    topDocument,
    documents,
    nodes,
    registry,
    resourceSizes,
    pageOrigin,
    scannedAt,
    runtimeProbe,
  } = params;

  const topWindow = topDocument.defaultView;
  const candidates = new Map<string, Discovered3DCandidate>();
  const associatedDirs = new Set<string>();
  const dracoOrMeshoptTimingUrls: string[] = [];

  const upsertCandidate = (
    rawUrl: string,
    baseUrl: string,
    via: 'dom' | 'resource-timing' | 'script-url' | 'dependency',
    sourceInfo: {
      tagName: string;
      selector: string;
      nodeId?: string;
      inShadowDom: boolean;
      inIframe: boolean;
      altOrLabel?: string | null;
      overrideSubtype?: AssetSubtype;
      overrideLabel?: string;
      parentModelUrl?: string;
    },
  ) => {
    const normalized = resolveAssetUrl(rawUrl, baseUrl, pageOrigin);
    if (!normalized) return;

    const extInfo = sourceInfo.overrideSubtype
      ? {
          subtype: sourceInfo.overrideSubtype,
          formatLabel: sourceInfo.overrideLabel ?? (normalized.extension?.toUpperCase() || '3D'),
          isPriorityFormat: false,
        }
      : subtypeFromExtension(normalized.extension);

    if (!extInfo) return;

    if (
      extInfo.subtype === 'glb' ||
      extInfo.subtype === 'gltf' ||
      extInfo.subtype === 'obj' ||
      extInfo.subtype === 'fbx'
    ) {
      const lastSlash = normalized.resolvedUrl.lastIndexOf('/');
      if (lastSlash > 0) {
        associatedDirs.add(normalized.resolvedUrl.slice(0, lastSlash + 1));
      }
    }

    const existing = candidates.get(normalized.dedupKey);
    if (existing) {
      existing.observedVia.add(via);
      return;
    }

    candidates.set(normalized.dedupKey, {
      resolvedUrl: normalized.resolvedUrl,
      originalUrl: normalized.originalUrl,
      filename: normalized.filename,
      extension: normalized.extension,
      byteSize: normalized.byteSize ?? resourceSizes.get(normalized.resolvedUrl) ?? null,
      originRelation: normalized.originRelation,
      subtype: extInfo.subtype,
      formatLabel: extInfo.formatLabel,
      isPriorityFormat: extInfo.isPriorityFormat,
      observedVia: new Set([via]),
      sourceTag: sourceInfo.tagName,
      sourceSelector: sourceInfo.selector,
      ...(sourceInfo.nodeId ? { sourceNodeId: sourceInfo.nodeId } : {}),
      inShadowDom: sourceInfo.inShadowDom,
      inIframe: sourceInfo.inIframe,
      ...(sourceInfo.parentModelUrl ? { parentModelUrl: sourceInfo.parentModelUrl } : {}),
      altOrLabel: sourceInfo.altOrLabel ?? null,
    });
  };

  // 1. Scan DOM attributes (<model-viewer>, <a-asset-item>, <a href>, <source>, [data-model], [data-src])
  for (const { element, inShadowDom, inIframe } of nodes) {
    const tag = element.tagName.toLowerCase();
    const baseUrl = element.ownerDocument.baseURI || topDocument.baseURI || 'http://localhost/';
    const sourceSelector = buildCssSelector(element);
    const nodeId = registry.getOrAssignId(element);

    const modelAttr =
      tag === 'model-viewer' || tag === 'a-asset-item'
        ? element.getAttribute('src')
        : element.getAttribute('data-model') ||
          element.getAttribute('data-gltf') ||
          element.getAttribute('data-glb');

    if (modelAttr) {
      upsertCandidate(modelAttr, baseUrl, 'dom', {
        tagName: tag,
        selector: sourceSelector,
        nodeId,
        inShadowDom,
        inIframe,
        altOrLabel: element.getAttribute('alt') || element.getAttribute('aria-label') || null,
      });
    }

    if (tag === 'model-viewer') {
      const envImg =
        element.getAttribute('environment-image') || element.getAttribute('skybox-image');
      if (envImg) {
        upsertCandidate(envImg, baseUrl, 'dom', {
          tagName: tag,
          selector: sourceSelector,
          nodeId,
          inShadowDom,
          inIframe,
          overrideSubtype: 'env-map',
          overrideLabel: 'Environment Map',
          altOrLabel: 'Model Viewer Environment',
        });
      }
    }

    if (tag === 'a' || tag === 'source') {
      const refUrl = element.getAttribute(tag === 'a' ? 'href' : 'src');
      if (refUrl) {
        upsertCandidate(refUrl, baseUrl, 'dom', {
          tagName: tag,
          selector: sourceSelector,
          nodeId,
          inShadowDom,
          inIframe,
          altOrLabel: element.textContent?.trim() || null,
        });
      }
    }

    if (tag === 'script' && element.textContent) {
      SCRIPT_3D_URL_REGEX.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = SCRIPT_3D_URL_REGEX.exec(element.textContent)) !== null) {
        if (match[1]) {
          upsertCandidate(match[1], baseUrl, 'script-url', {
            tagName: 'script',
            selector: sourceSelector,
            nodeId,
            inShadowDom,
            inIframe,
          });
        }
      }
    }
  }

  // 2. Observe existing PerformanceResourceTiming entries (zero host fetch/XHR interception)
  const allResourceNames: string[] = [];
  for (const doc of documents) {
    const win = doc.defaultView ?? topWindow;
    if (!win?.performance || typeof win.performance.getEntriesByType !== 'function') continue;
    try {
      const entries = win.performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      for (const entry of entries) {
        if (!entry.name) continue;
        allResourceNames.push(entry.name);
        const docBase = doc.baseURI || 'http://localhost/';
        const resolved = resolveAssetUrl(entry.name, docBase, pageOrigin);
        if (!resolved) continue;

        if (
          resolved.extension &&
          (ALL_MODEL_EXTS.has(resolved.extension) || SUPPORT_TEXTURE_EXTS.has(resolved.extension))
        ) {
          upsertCandidate(entry.name, docBase, 'resource-timing', {
            tagName: 'network-resource',
            selector: entry.initiatorType || 'resource',
            inShadowDom: false,
            inIframe: doc !== topDocument,
          });
        } else if (
          /draco|meshopt/i.test(resolved.filename) &&
          (resolved.extension === 'wasm' || resolved.extension === 'js')
        ) {
          dracoOrMeshoptTimingUrls.push(entry.name);
        }
      }
    } catch {
      // Resource timing unavailable
    }
  }

  // Associate Draco/Meshopt decoders & .bin buffers ONLY when model context exists
  if (candidates.size > 0) {
    const firstModelUrl = Array.from(candidates.values()).find(
      (c) => c.subtype === 'glb' || c.subtype === 'gltf',
    )?.resolvedUrl;

    for (const url of dracoOrMeshoptTimingUrls) {
      const isDraco = /draco/i.test(url);
      upsertCandidate(url, topDocument.baseURI || 'http://localhost/', 'resource-timing', {
        tagName: 'network-resource',
        selector: 'decoder-resource',
        inShadowDom: false,
        inIframe: false,
        overrideSubtype: isDraco ? 'draco-resource' : 'meshopt-resource',
        overrideLabel: isDraco ? 'Draco Decoder' : 'Meshopt Decoder',
        ...(firstModelUrl ? { parentModelUrl: firstModelUrl } : {}),
      });
    }

    // Associate observed `.bin` resources only if sharing directory with an observed model
    for (const name of allResourceNames) {
      const normalized = resolveAssetUrl(
        name,
        topDocument.baseURI || 'http://localhost/',
        pageOrigin,
      );
      if (!normalized || normalized.extension !== 'bin') continue;
      const matchingDir = Array.from(associatedDirs).find((dir) =>
        normalized.resolvedUrl.startsWith(dir),
      );
      if (matchingDir) {
        upsertCandidate(normalized.resolvedUrl, normalized.resolvedUrl, 'resource-timing', {
          tagName: 'network-resource',
          selector: 'gltf-buffer',
          inShadowDom: false,
          inIframe: false,
          overrideSubtype: 'gltf-buffer',
          overrideLabel: 'glTF Buffer (.bin)',
          ...(firstModelUrl ? { parentModelUrl: firstModelUrl } : {}),
        });
      }
    }
  }

  // 3. Build conservative framework summary
  const detectedMap = new Map<ThreeDFrameworkId, ThreeDFrameworkDetection>();
  if (runtimeProbe) {
    for (const item of runtimeProbe.detected) {
      detectedMap.set(item.framework, item);
    }
  }

  // Fallback / isolated-world DOM canvas check ONLY when runtimeProbe was null (e.g., unit tests or restricted probe)
  const domCanvases = Array.from(topDocument.querySelectorAll('canvas'));
  const canvasDimensions: AssetDimensions[] = [];
  for (const canvas of domCanvases) {
    const rect = canvas.getBoundingClientRect();
    const w = Math.round(rect.width || canvas.width || 0);
    const h = Math.round(rect.height || canvas.height || 0);
    if (w > 0 || h > 0) canvasDimensions.push({ width: w, height: h });
  }

  const winAny = topWindow as unknown as {
    __THREE__?: string;
    THREE?: { REVISION?: string };
    BABYLON?: { Engine?: unknown };
    pc?: { Application?: unknown };
  } | null;

  if (!runtimeProbe && winAny) {
    if (winAny.__THREE__ || winAny.THREE?.REVISION) {
      const rev = winAny.__THREE__ || winAny.THREE?.REVISION || 'unknown';
      detectedMap.set('threejs', {
        framework: 'threejs',
        label: 'Three.js',
        confidence: 'high',
        evidence: [`THREE runtime detected (${rev})`],
        canvasCount: domCanvases.length,
        canvasDimensions,
        modelFilesIdentified: false,
        associatedModelUrls: [],
      });
    }
    if (winAny.BABYLON?.Engine) {
      detectedMap.set('babylonjs', {
        framework: 'babylonjs',
        label: 'Babylon.js',
        confidence: 'high',
        evidence: ['BABYLON.Engine runtime detected'],
        canvasCount: domCanvases.length,
        canvasDimensions,
        modelFilesIdentified: false,
        associatedModelUrls: [],
      });
    }
    if (winAny.pc?.Application) {
      detectedMap.set('playcanvas', {
        framework: 'playcanvas',
        label: 'PlayCanvas',
        confidence: 'high',
        evidence: ['pc.Application runtime detected'],
        canvasCount: domCanvases.length,
        canvasDimensions,
        modelFilesIdentified: false,
        associatedModelUrls: [],
      });
    }
  }

  // Conservative <model-viewer> DOM evidence
  const hasModelViewer = nodes.some((n) => n.element.tagName.toLowerCase() === 'model-viewer');
  if (hasModelViewer && !detectedMap.has('threejs')) {
    detectedMap.set('threejs', {
      framework: 'threejs',
      label: 'Three.js (via <model-viewer>)',
      confidence: 'medium',
      evidence: ['<model-viewer> custom element present'],
      canvasCount: runtimeProbe?.canvasCount ?? domCanvases.length,
      canvasDimensions: runtimeProbe?.canvasDimensions ?? canvasDimensions,
      modelFilesIdentified: false,
      associatedModelUrls: [],
    });
  }

  const discoveredModelUrls = Array.from(candidates.values())
    .filter(
      (c) => c.subtype === 'glb' || c.subtype === 'gltf' || ALL_MODEL_EXTS.has(c.extension ?? ''),
    )
    .map((c) => c.resolvedUrl);
  const modelFilesIdentified = discoveredModelUrls.length > 0;

  const primaryFramework: ThreeDFrameworkId | undefined = detectedMap.has('react-three-fiber')
    ? 'react-three-fiber'
    : detectedMap.has('threejs')
      ? 'threejs'
      : detectedMap.has('babylonjs')
        ? 'babylonjs'
        : detectedMap.has('playcanvas')
          ? 'playcanvas'
          : detectedMap.has('webgl')
            ? 'webgl'
            : detectedMap.has('webgpu')
              ? 'webgpu'
              : undefined;

  const threeDFrameworks: ThreeDFrameworkDetection[] = Array.from(detectedMap.values()).map(
    (fw) => ({
      ...fw,
      modelFilesIdentified,
      associatedModelUrls: discoveredModelUrls,
    }),
  );

  const threeDNotices: string[] = [];
  if (threeDFrameworks.length > 0 && !modelFilesIdentified) {
    threeDNotices.push(
      '3D rendering scene detected, but no standalone model file URL was discoverable (procedural JavaScript geometry, streamed buffers, or inline scene construction cannot be recovered automatically).',
    );
  }
  if (threeDFrameworks.length === 0 && domCanvases.length > 0 && !runtimeProbe) {
    // Do not fabricate WebGL/Three.js detection if neither runtime globals nor probe data confirmed it
    const confidenceNote: ThreeDConfidence | null = null;
    void confidenceNote;
  }

  const assets: ExtractedAsset[] = Array.from(candidates.values()).map((c) => {
    const requestObserved = c.observedVia.has('resource-timing');
    const isPreviewCandidate = c.subtype === 'glb' || c.subtype === 'gltf';
    return {
      id: `3d-${fnv1aHash(`${c.subtype}|${c.resolvedUrl}`)}`,
      category: '3d-model',
      subtype: c.subtype,
      originalUrl: c.originalUrl,
      resolvedUrl: c.resolvedUrl,
      filename: c.filename,
      extension: c.extension,
      mimeType:
        c.subtype === 'glb' ? 'model/gltf-binary' : c.subtype === 'gltf' ? 'model/gltf+json' : null,
      naturalDimensions: null,
      renderedDimensions: null,
      byteSize: c.byteSize,
      altOrLabel: c.altOrLabel,
      sourceElement: {
        tagName: c.sourceTag,
        selector: c.sourceSelector,
        ...(c.sourceNodeId ? { nodeId: c.sourceNodeId } : {}),
        inShadowDom: c.inShadowDom,
        inIframe: c.inIframe,
      },
      occurrences: 1,
      extractedAt: scannedAt,
      status: requestObserved ? 'loaded' : 'metadata-only',
      originRelation: c.originRelation,
      metadata: {
        threeD: {
          formatLabel: c.formatLabel,
          isPriorityFormat: c.isPriorityFormat,
          verificationStatus: requestObserved ? 'request-observed' : 'detected',
          statusReason: isPreviewCandidate
            ? requestObserved
              ? 'Resource request observed; click Parse & Preview to inspect metadata or load preview.'
              : 'Model reference discovered in DOM/script; click Parse & Preview to verify access.'
            : `${c.formatLabel} resource detected; metadata inspection/preview unsupported for this format.`,
          observedVia: Array.from(c.observedVia),
          ...(primaryFramework ? { associatedFramework: primaryFramework } : {}),
          ...(c.parentModelUrl ? { parentModelUrl: c.parentModelUrl } : {}),
        },
      },
    };
  });

  return {
    assets,
    threeDFrameworks,
    threeDNotices,
  };
}
