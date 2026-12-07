import type {
  ExtractedAsset,
  GltfParsedMetadata,
  ThreeDVerificationStatus,
} from '@wis/shared-types';
import { Archive, Expand, Maximize, Minimize2, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  AmbientLight,
  AxesHelper,
  Box3,
  type BufferGeometry,
  Color,
  DirectionalLight,
  GridHelper,
  LoadingManager,
  Material,
  Mesh,
  type Object3D,
  PerspectiveCamera,
  Scene,
  Texture,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { getUnsupportedCompressionReasons } from '../../../inspection-engine/index.js';
import { getStudioTokens } from '../../styles/tokens.js';

interface ThreeDPreviewModalProps {
  readonly asset: ExtractedAsset;
  readonly gltfMeta?: GltfParsedMetadata | undefined;
  readonly verificationStatus: ThreeDVerificationStatus;
  readonly statusReason?: string | undefined;
  readonly modelBytes?: Uint8Array | undefined;
  readonly isLoading: boolean;
  readonly isDark: boolean;
  readonly embedded?: boolean;
  readonly expanded?: boolean;
  readonly canvasHeight?: number;
  readonly onToggleExpand?: () => void;
  readonly onCancelLoad?: () => void;
  readonly onDownloadPackageZip?: () => void;
  readonly onClose: () => void;
}

type PreviewBackground = 'dark' | 'slate' | 'light';

const BG_COLORS: Readonly<Record<PreviewBackground, number>> = {
  dark: 0x0f172a,
  slate: 0x334155,
  light: 0xf1f5f9,
};

function disposeObjectTree(root: Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof Mesh) {
      const geometry = obj.geometry as BufferGeometry | undefined;
      geometry?.dispose();
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of materials) {
        if (!(mat instanceof Material)) continue;
        for (const val of Object.values(mat as unknown as Record<string, unknown>)) {
          if (val instanceof Texture) {
            val.dispose();
          }
        }
        mat.dispose();
      }
    }
  });
}

function fitCameraToObject(
  camera: PerspectiveCamera,
  controls: OrbitControls,
  target: Object3D,
): {
  readonly position: Vector3;
  readonly target: Vector3;
  readonly size: { readonly x: number; readonly y: number; readonly z: number };
} {
  const box = new Box3().setFromObject(target);
  const center = box.isEmpty() ? new Vector3(0, 0, 0) : box.getCenter(new Vector3());
  const size = box.isEmpty() ? new Vector3(1, 1, 1) : box.getSize(new Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 0.5);
  const fovRad = (camera.fov * Math.PI) / 180;
  const dist = (maxDim / (2 * Math.tan(fovRad / 2))) * 1.75;
  const nextPos = new Vector3(center.x + dist * 0.7, center.y + dist * 0.5, center.z + dist);

  camera.position.copy(nextPos);
  camera.near = Math.max(0.01, maxDim / 200);
  camera.far = Math.max(100, dist * 20);
  camera.updateProjectionMatrix();
  controls.target.copy(center);
  controls.update();
  return {
    position: nextPos,
    target: center.clone(),
    size: {
      x: Number(size.x.toFixed(2)),
      y: Number(size.y.toFixed(2)),
      z: Number(size.z.toFixed(2)),
    },
  };
}

function formatThreeDDecodeError(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (/DRACOLoader|KHR_draco_mesh_compression/i.test(raw)) {
    return '3D preview unsupported: Draco compression (KHR_draco_mesh_compression) decoder is unavailable in-bundle.';
  }
  if (/MeshoptDecoder|EXT_meshopt_compression|KHR_meshopt_compression/i.test(raw)) {
    return '3D preview unsupported: Meshopt compression (EXT_meshopt_compression / KHR_meshopt_compression) decoder is unavailable in-bundle.';
  }
  return raw || 'Failed to decode 3D model geometry';
}

export function ThreeDPreviewModal({
  asset,
  gltfMeta,
  verificationStatus,
  statusReason,
  modelBytes,
  isLoading,
  isDark,
  embedded = false,
  expanded = false,
  canvasHeight = 190,
  onToggleExpand,
  onCancelLoad,
  onDownloadPackageZip,
  onClose,
}: ThreeDPreviewModalProps) {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const [showGrid, setShowGrid] = useState(true);
  const [showAxes, setShowAxes] = useState(true);
  const [wireframe, setWireframe] = useState(false);
  const [bgMode, setBgMode] = useState<PreviewBackground>('dark');
  const [renderError, setRenderError] = useState<string | null>(null);
  const [prevSource, setPrevSource] = useState<{
    readonly url: string;
    readonly bytes: Uint8Array | undefined;
  }>({ url: asset.resolvedUrl, bytes: modelBytes });
  if (prevSource.url !== asset.resolvedUrl || prevSource.bytes !== modelBytes) {
    setPrevSource({ url: asset.resolvedUrl, bytes: modelBytes });
    if (renderError !== null) {
      setRenderError(null);
    }
  }
  const [previewReady, setPreviewReady] = useState(false);
  const [modelDimensions, setModelDimensions] = useState<{
    readonly x: number;
    readonly y: number;
    readonly z: number;
  } | null>(null);

  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<PerspectiveCamera | null>(null);
  const loadedRootRef = useRef<Object3D | null>(null);
  const gridRef = useRef<GridHelper | null>(null);
  const axesRef = useRef<AxesHelper | null>(null);
  const sceneRef = useRef<Scene | null>(null);
  const rendererRef = useRef<WebGLRenderer | null>(null);
  const initialViewRef = useRef<{ position: Vector3; target: Vector3 } | null>(null);

  const tokens = getStudioTokens(isDark);
  const targetHeight = expanded ? 280 : canvasHeight;
  const unsupportedDecoders = gltfMeta ? getUnsupportedCompressionReasons(gltfMeta) : [];
  const compressionUnsupportedReason =
    unsupportedDecoders.length > 0
      ? `3D preview unsupported: required ${unsupportedDecoders.join(' and ')} decoder is unavailable (external Draco/Meshopt WASM decoders are not bundled).`
      : null;
  const canRenderPreview =
    verificationStatus === 'preview-available' &&
    Boolean(modelBytes) &&
    !compressionUnsupportedReason;

  useEffect(() => {
    if (gridRef.current) gridRef.current.visible = showGrid;
  }, [showGrid]);

  useEffect(() => {
    if (axesRef.current) axesRef.current.visible = showAxes;
  }, [showAxes]);

  useEffect(() => {
    if (sceneRef.current) {
      sceneRef.current.background = new Color(BG_COLORS[bgMode]);
    }
  }, [bgMode]);

  useEffect(() => {
    const root = loadedRootRef.current;
    if (!root) return;
    root.traverse((obj) => {
      if (obj instanceof Mesh) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m && 'wireframe' in m) {
            (m as Material & { wireframe: boolean }).wireframe = wireframe;
          }
        }
      }
    });
  }, [wireframe, previewReady]);

  useEffect(() => {
    const container = canvasHostRef.current;
    if (!container || !canRenderPreview || !modelBytes) {
      return undefined;
    }

    let disposed = false;
    let rafId = 0;
    let renderer: WebGLRenderer | null = null;
    let controls: OrbitControls | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let contextLostHandler: ((event: Event) => void) | null = null;

    const cleanupResources = () => {
      resizeObserver?.disconnect();
      resizeObserver = null;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (renderer && contextLostHandler) {
        renderer.domElement.removeEventListener('webglcontextlost', contextLostHandler);
        contextLostHandler = null;
      }
      controls?.dispose();
      controls = null;
      controlsRef.current = null;
      if (loadedRootRef.current) {
        disposeObjectTree(loadedRootRef.current);
        loadedRootRef.current = null;
      }
      gridRef.current?.dispose();
      gridRef.current = null;
      axesRef.current?.dispose();
      axesRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      rendererRef.current = null;
      renderer?.dispose();
      renderer = null;
      container.replaceChildren();
    };

    try {
      const width = Math.max(220, container.clientWidth || 300);
      const height = targetHeight;
      const scene = new Scene();
      scene.background = new Color(BG_COLORS[bgMode]);
      sceneRef.current = scene;

      const camera = new PerspectiveCamera(45, width / height, 0.05, 500);
      camera.position.set(2.5, 1.8, 3);
      cameraRef.current = camera;

      renderer = new WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' });
      rendererRef.current = renderer;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = `${height}px`;
      renderer.domElement.style.display = 'block';
      renderer.domElement.setAttribute('data-testid', 'wis-3d-canvas');
      contextLostHandler = (event: Event) => {
        event.preventDefault();
        if (!disposed) {
          setRenderError('WebGL context was lost during 3D preview.');
        }
      };
      renderer.domElement.addEventListener('webglcontextlost', contextLostHandler);
      container.replaceChildren(renderer.domElement);

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => {
          if (disposed || !renderer || !cameraRef.current) return;
          const nextW = Math.max(200, container.clientWidth || width);
          const nextH = Math.max(150, container.clientHeight || height);
          cameraRef.current.aspect = nextW / nextH;
          cameraRef.current.updateProjectionMatrix();
          renderer.setSize(nextW, nextH, false);
        });
        resizeObserver.observe(container);
      }

      const ambient = new AmbientLight(0xffffff, 0.85);
      const dir = new DirectionalLight(0xffffff, 1.35);
      dir.position.set(4, 7, 5);
      scene.add(ambient, dir);

      const grid = new GridHelper(8, 16, 0x6d28d9, 0x475569);
      grid.visible = showGrid;
      gridRef.current = grid;
      scene.add(grid);

      const axes = new AxesHelper(1.5);
      axes.visible = showAxes;
      axesRef.current = axes;
      scene.add(axes);

      controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controlsRef.current = controls;

      const manager = new LoadingManager();
      manager.setURLModifier((url) => {
        const trimmed = url.trim();
        if (
          /^(?:javascript|vbscript|file):/i.test(trimmed) ||
          /^data:(?:text\/html|application\/xhtml)/i.test(trimmed)
        ) {
          return 'about:blank';
        }
        return url;
      });
      const loader = new GLTFLoader(manager);
      const basePath = /^https?:\/\//i.test(asset.resolvedUrl)
        ? new URL('.', asset.resolvedUrl).href
        : '';

      const bufCopy = new Uint8Array(modelBytes.byteLength);
      bufCopy.set(modelBytes);

      loader.parse(
        bufCopy.buffer,
        basePath,
        (gltf) => {
          if (disposed) {
            disposeObjectTree(gltf.scene);
            return;
          }
          loadedRootRef.current = gltf.scene;
          scene.add(gltf.scene);
          const fitted = fitCameraToObject(camera, controls!, gltf.scene);
          initialViewRef.current = fitted;
          setModelDimensions(fitted.size);
          setRenderError(null);
          setPreviewReady(true);
        },
        (err) => {
          if (!disposed) {
            setRenderError(formatThreeDDecodeError(err));
          }
        },
      );

      const animate = () => {
        if (disposed || !renderer || !controls) return;
        rafId = window.requestAnimationFrame(animate);
        controls.update();
        renderer.render(scene, camera);
      };
      animate();
    } catch (err) {
      cleanupResources();
      queueMicrotask(() => {
        if (!disposed) {
          const msg = formatThreeDDecodeError(err);
          setRenderError(
            rendererRef.current === null && !/compression|Draco|Meshopt/i.test(msg)
              ? `WebGL preview unavailable: ${msg}`
              : msg,
          );
        }
      });
    }

    return () => {
      disposed = true;
      setPreviewReady(false);
      setModelDimensions(null);
      cleanupResources();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset.resolvedUrl, canRenderPreview, modelBytes]);

  const handleFit = () => {
    if (cameraRef.current && controlsRef.current && loadedRootRef.current) {
      initialViewRef.current = fitCameraToObject(
        cameraRef.current,
        controlsRef.current,
        loadedRootRef.current,
      );
    }
  };

  const handleResetCam = () => {
    if (cameraRef.current && controlsRef.current && initialViewRef.current) {
      cameraRef.current.position.copy(initialViewRef.current.position);
      controlsRef.current.target.copy(initialViewRef.current.target);
      controlsRef.current.update();
    }
  };

  return (
    <div
      data-testid="wis-3d-preview-panel"
      className={`space-y-2 rounded-lg border p-2.5 ${tokens.cardSurface}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          {!embedded && (
            <div className="truncate font-mono text-[10.5px] font-semibold text-violet-400">
              {asset.filename}
            </div>
          )}
          <div className={`text-[9.5px] ${tokens.textMuted}`}>
            Interactive Viewer · {verificationStatus}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {gltfMeta && !gltfMeta.parseError && onDownloadPackageZip && (
            <button
              type="button"
              data-testid="wis-3d-download-zip"
              disabled={
                verificationStatus === 'dependencies-incomplete' ||
                gltfMeta.externalDependencies.some((d) => d.missing || d.accessible === false)
              }
              title={
                verificationStatus === 'dependencies-incomplete' ||
                gltfMeta.externalDependencies.some((d) => d.missing || d.accessible === false)
                  ? 'Missing external dependencies'
                  : 'Download model package ZIP'
              }
              onClick={onDownloadPackageZip}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[9.5px] font-medium transition ${tokens.btn}`}
            >
              <Archive className="h-3 w-3 shrink-0" aria-hidden="true" />
              Package ZIP
            </button>
          )}

          {onToggleExpand && (
            <button
              type="button"
              data-testid="wis-3d-expand-toggle"
              aria-label={expanded ? 'Collapse 3D viewer' : 'Expand 3D viewer'}
              title={expanded ? 'Collapse viewer' : 'Expand viewer'}
              onClick={onToggleExpand}
              className={`rounded border p-1 transition ${tokens.btn}`}
            >
              {expanded ? (
                <Minimize2 className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Expand className="h-3 w-3" aria-hidden="true" />
              )}
            </button>
          )}

          <button
            type="button"
            data-testid="wis-3d-close"
            onClick={onClose}
            aria-label="Close 3D preview"
            title="Close 3D preview"
            className={`rounded border p-1 transition ${tokens.btn}`}
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Preview Controls */}
      {canRenderPreview && !renderError && (
        <div data-testid="wis-3d-preview-controls" className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-testid="wis-3d-fit"
            onClick={handleFit}
            className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[9.5px] transition ${tokens.btn}`}
          >
            <Maximize className="h-2.5 w-2.5" aria-hidden="true" /> Fit
          </button>
          <button
            type="button"
            data-testid="wis-3d-reset-cam"
            onClick={handleResetCam}
            className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[9.5px] transition ${tokens.btn}`}
          >
            <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" /> Reset
          </button>
          <button
            type="button"
            data-testid="wis-3d-toggle-grid"
            aria-pressed={showGrid}
            onClick={() => setShowGrid((v) => !v)}
            className={`rounded border px-1.5 py-0.5 text-[9.5px] transition ${
              showGrid ? tokens.pillActive : tokens.btn
            }`}
          >
            Grid
          </button>
          <button
            type="button"
            data-testid="wis-3d-toggle-axes"
            aria-pressed={showAxes}
            onClick={() => setShowAxes((v) => !v)}
            className={`rounded border px-1.5 py-0.5 text-[9.5px] transition ${
              showAxes ? tokens.pillActive : tokens.btn
            }`}
          >
            Axes
          </button>
          <button
            type="button"
            data-testid="wis-3d-toggle-wireframe"
            aria-pressed={wireframe}
            onClick={() => setWireframe((v) => !v)}
            className={`rounded border px-1.5 py-0.5 text-[9.5px] transition ${
              wireframe ? tokens.pillActive : tokens.btn
            }`}
          >
            Wireframe
          </button>
          <select
            data-testid="wis-3d-bg-select"
            aria-label="Preview background"
            value={bgMode}
            onChange={(e) => setBgMode(e.target.value as PreviewBackground)}
            className={`rounded border px-1 py-0.5 text-[9.5px] outline-none ${tokens.btn}`}
          >
            <option value="dark">BG: Dark</option>
            <option value="slate">BG: Slate</option>
            <option value="light">BG: Light</option>
          </select>
        </div>
      )}

      {/* Isolated WebGL Host Canvas / Loading / Error State */}
      {isLoading ? (
        <div
          key="wis-3d-loading"
          data-testid="wis-3d-loading"
          className={`flex items-center justify-between rounded border px-2.5 py-4 text-[10px] ${tokens.badgeAccent}`}
        >
          <span>Fetching and parsing 3D model safely...</span>
          {onCancelLoad && (
            <button
              type="button"
              data-testid="wis-3d-cancel-load"
              onClick={onCancelLoad}
              className={`rounded border px-1.5 py-0.5 text-[9.5px] ${tokens.btn}`}
            >
              Cancel
            </button>
          )}
        </div>
      ) : canRenderPreview && !renderError ? (
        <div
          key="wis-3d-canvas-host"
          ref={canvasHostRef}
          style={{ height: `${targetHeight}px` }}
          className="w-full overflow-hidden overscroll-contain rounded border border-zinc-700/60 bg-slate-900"
        />
      ) : (
        <div
          key="wis-3d-preview-error"
          data-testid="wis-3d-preview-error"
          className={`rounded border px-2 py-2 text-[10px] ${tokens.bannerWarning}`}
        >
          {renderError ||
            compressionUnsupportedReason ||
            statusReason ||
            '3D interactive preview unavailable for this resource.'}
        </div>
      )}

      {/* Metadata Breakdown */}
      {gltfMeta && (
        <div
          data-testid="wis-3d-metadata"
          className={`space-y-1.5 rounded border p-2 text-[9.5px] ${tokens.subtleSurface}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-1 font-mono">
            <span>
              glTF {gltfMeta.version} ({gltfMeta.format.toUpperCase()})
              {gltfMeta.glbHeader ? ` · GLB v${gltfMeta.glbHeader.version}` : ''}
            </span>
            <span className={gltfMeta.isSelfContained ? 'text-emerald-400' : 'text-amber-400'}>
              {gltfMeta.isSelfContained ? 'Self-contained' : 'External deps'}
            </span>
          </div>

          <div className={`grid grid-cols-3 gap-1 font-mono ${tokens.textMuted}`}>
            <span>Scenes: {gltfMeta.sceneCount}</span>
            <span>Nodes: {gltfMeta.nodeCount}</span>
            <span>Meshes: {gltfMeta.meshCount}</span>
            <span>Primitives: {gltfMeta.primitiveCount}</span>
            <span>Materials: {gltfMeta.materialCount}</span>
            <span>Textures: {gltfMeta.textureCount}</span>
            <span>Animations: {gltfMeta.animationCount}</span>
            <span>Skins: {gltfMeta.skinCount}</span>
            <span>Cameras: {gltfMeta.cameraCount}</span>
          </div>

          {modelDimensions && (
            <div data-testid="wis-3d-dimensions" className={`font-mono ${tokens.textMuted}`}>
              Bounding Dimensions: {modelDimensions.x} × {modelDimensions.y} × {modelDimensions.z}{' '}
              units
            </div>
          )}

          {(gltfMeta.extensionsUsed.length > 0 || gltfMeta.extensionsRequired.length > 0) && (
            <div className="font-medium text-violet-400">
              Extensions: {gltfMeta.hasDraco ? '[Draco] ' : ''}
              {gltfMeta.hasMeshopt ? '[Meshopt] ' : ''}
              {[...new Set([...gltfMeta.extensionsUsed, ...gltfMeta.extensionsRequired])].join(
                ', ',
              )}
            </div>
          )}

          {gltfMeta.externalDependencies.length > 0 && (
            <div className={`space-y-0.5 border-t pt-1 ${tokens.divider}`}>
              {gltfMeta.format === 'gltf' && (
                <div className="text-[9px] text-amber-400">
                  Note: downloading .gltf alone excludes external .bin/textures; use Package ZIP
                  when all dependencies are accessible.
                </div>
              )}
              {gltfMeta.externalDependencies.map((dep, i) => (
                <div
                  key={`${dep.uri}-${i}`}
                  className="flex items-center justify-between gap-2 font-mono"
                >
                  <span className="truncate">
                    [{dep.kind}] {dep.uri}
                  </span>
                  <span className={dep.accessible ? 'text-emerald-400' : 'text-amber-400'}>
                    {dep.accessible ? 'accessible' : (dep.error ?? 'missing')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
