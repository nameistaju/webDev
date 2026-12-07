import type {
  ExtractedAsset,
  GltfParsedMetadata,
  ThreeDDependencyRef,
  ThreeDVerificationStatus,
} from '@wis/shared-types';
import { isUnsafeAssetUrl, resolveAssetUrl } from './asset-normalizer.js';

const GLTF_MAGIC = 0x46546c67; // 'glTF' little-endian
const GLTF_JSON_CHUNK = 0x4e4f534a; // 'JSON' little-endian
const DRACO_EXTENSION = 'KHR_draco_mesh_compression';
const MESHOPT_EXTENSIONS = ['EXT_meshopt_compression', 'KHR_meshopt_compression'] as const;

export const GLTF_DECODER_AVAILABILITY = {
  draco: false,
  meshopt: false,
} as const;

export function getUnsupportedCompressionReasons(
  meta: Pick<GltfParsedMetadata, 'hasDraco' | 'hasMeshopt'>,
): string[] {
  const unsupported: string[] = [];
  if (meta.hasDraco && !GLTF_DECODER_AVAILABILITY.draco) {
    unsupported.push(`Draco (${DRACO_EXTENSION})`);
  }
  if (meta.hasMeshopt && !GLTF_DECODER_AVAILABILITY.meshopt) {
    unsupported.push('Meshopt (EXT_meshopt_compression / KHR_meshopt_compression)');
  }
  return unsupported;
}

interface RawGltfBuffer {
  readonly uri?: unknown;
  readonly byteLength?: unknown;
}

interface RawGltfBufferView {
  readonly extensions?: unknown;
}

interface RawGltfImage {
  readonly uri?: unknown;
  readonly mimeType?: unknown;
  readonly bufferView?: unknown;
}

interface RawGltfPrimitive {
  readonly extensions?: unknown;
}

interface RawGltfMesh {
  readonly primitives?: readonly RawGltfPrimitive[];
}

interface RawGltfJson {
  readonly asset?: { readonly version?: unknown; readonly generator?: unknown };
  readonly scenes?: readonly unknown[];
  readonly nodes?: readonly unknown[];
  readonly meshes?: readonly RawGltfMesh[];
  readonly materials?: readonly unknown[];
  readonly textures?: readonly unknown[];
  readonly animations?: readonly unknown[];
  readonly skins?: readonly unknown[];
  readonly cameras?: readonly unknown[];
  readonly buffers?: readonly RawGltfBuffer[];
  readonly bufferViews?: readonly RawGltfBufferView[];
  readonly images?: readonly RawGltfImage[];
  readonly extensionsUsed?: readonly unknown[];
  readonly extensionsRequired?: readonly unknown[];
}

function isReadonlyArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

export interface GlbBinaryParseOutcome {
  readonly ok: boolean;
  readonly jsonText?: string;
  readonly glbHeader?: { readonly version: number; readonly byteLength: number };
  readonly error?: string;
}

export function parseGlbBinaryHeaderAndJson(bytes: Uint8Array): GlbBinaryParseOutcome {
  if (bytes.byteLength < 20) {
    return {
      ok: false,
      error: `Invalid GLB file: expected at least 20 header bytes, got ${bytes.byteLength}.`,
    };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== GLTF_MAGIC) {
    return {
      ok: false,
      error: 'Invalid GLB header magic (expected "glTF" 0x46546C67).',
    };
  }

  const version = view.getUint32(4, true);
  if (version !== 2) {
    return {
      ok: false,
      error: `Unsupported GLB version ${version} (only glTF 2.0 is supported).`,
    };
  }

  const declaredLength = view.getUint32(8, true);
  if (declaredLength < 20 || declaredLength > bytes.byteLength) {
    return {
      ok: false,
      error: `Corrupt or truncated GLB payload (header length ${declaredLength}, available ${bytes.byteLength} bytes).`,
    };
  }

  const chunk0Length = view.getUint32(12, true);
  const chunk0Type = view.getUint32(16, true);
  if (chunk0Type !== GLTF_JSON_CHUNK) {
    return {
      ok: false,
      error: 'Invalid GLB chunk 0: expected JSON chunk (0x4E4F534A).',
    };
  }

  const jsonEnd = 20 + chunk0Length;
  if (jsonEnd > declaredLength) {
    return {
      ok: false,
      error: 'Corrupt GLB JSON chunk length exceeds file bounds.',
    };
  }

  const jsonBytes = bytes.subarray(20, jsonEnd);
  const jsonText = new TextDecoder('utf-8', { fatal: false }).decode(jsonBytes);
  return {
    ok: true,
    jsonText,
    glbHeader: { version, byteLength: declaredLength },
  };
}

export function parseGltfJsonMetadata(
  jsonText: string,
  format: 'glb' | 'gltf',
  modelBaseUrl: string,
  pageOrigin: string,
  glbHeader?: { readonly version: number; readonly byteLength: number },
): GltfParsedMetadata {
  let raw: RawGltfJson;
  try {
    raw = JSON.parse(jsonText) as RawGltfJson;
    if (!raw || typeof raw !== 'object') {
      throw new Error('Root JSON value is not an object.');
    }
  } catch (err) {
    return {
      format,
      version: '2.0',
      sceneCount: 0,
      nodeCount: 0,
      meshCount: 0,
      primitiveCount: 0,
      materialCount: 0,
      textureCount: 0,
      animationCount: 0,
      skinCount: 0,
      hasSkins: false,
      cameraCount: 0,
      extensionsUsed: [],
      extensionsRequired: [],
      hasDraco: false,
      hasMeshopt: false,
      isSelfContained: false,
      externalDependencies: [],
      ...(glbHeader ? { glbHeader } : {}),
      parseError: err instanceof Error ? `Invalid glTF JSON: ${err.message}` : 'Invalid glTF JSON',
    };
  }

  const meshes: readonly RawGltfMesh[] = isReadonlyArray(raw.meshes) ? raw.meshes : [];
  let primitiveCount = 0;
  for (const m of meshes) {
    if (isReadonlyArray(m.primitives)) {
      primitiveCount += m.primitives.length;
    }
  }

  const extensionsUsed = isReadonlyArray(raw.extensionsUsed)
    ? raw.extensionsUsed.filter((x): x is string => typeof x === 'string')
    : [];
  const extensionsRequired = isReadonlyArray(raw.extensionsRequired)
    ? raw.extensionsRequired.filter((x): x is string => typeof x === 'string')
    : [];

  const hasExtensionKey = (obj: unknown, name: string): boolean =>
    Boolean(obj && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, name));

  const bufferViews: readonly RawGltfBufferView[] = isReadonlyArray(raw.bufferViews)
    ? raw.bufferViews
    : [];

  const hasPrimitiveExtension = (name: string): boolean =>
    meshes.some(
      (mesh) =>
        isReadonlyArray(mesh.primitives) &&
        mesh.primitives.some((prim) => hasExtensionKey(prim?.extensions, name)),
    );

  const hasBufferViewExtension = (name: string): boolean =>
    bufferViews.some((bv) => hasExtensionKey(bv?.extensions, name));

  const hasDraco =
    extensionsUsed.includes(DRACO_EXTENSION) ||
    extensionsRequired.includes(DRACO_EXTENSION) ||
    hasPrimitiveExtension(DRACO_EXTENSION);
  const hasMeshopt = MESHOPT_EXTENSIONS.some(
    (ext) =>
      extensionsUsed.includes(ext) ||
      extensionsRequired.includes(ext) ||
      hasPrimitiveExtension(ext) ||
      hasBufferViewExtension(ext),
  );

  const externalDependencies: ThreeDDependencyRef[] = [];
  const seenDeps = new Set<string>();

  const buffers: readonly RawGltfBuffer[] = isReadonlyArray(raw.buffers) ? raw.buffers : [];
  for (const buf of buffers) {
    if (typeof buf.uri === 'string' && buf.uri.trim()) {
      const uri = buf.uri.trim();
      if (isUnsafeAssetUrl(uri)) {
        return {
          format,
          version: '2.0',
          sceneCount: 0,
          nodeCount: 0,
          meshCount: 0,
          primitiveCount: 0,
          materialCount: 0,
          textureCount: 0,
          animationCount: 0,
          skinCount: 0,
          hasSkins: false,
          cameraCount: 0,
          extensionsUsed: [],
          extensionsRequired: [],
          hasDraco: false,
          hasMeshopt: false,
          isSelfContained: false,
          externalDependencies: [],
          ...(glbHeader ? { glbHeader } : {}),
          parseError: 'Unsafe buffer URI scheme rejected inside glTF manifest.',
        };
      }
      if (/^data:/i.test(uri)) {
        continue;
      }
      const resolved = resolveAssetUrl(uri, modelBaseUrl, pageOrigin);
      const key = `buffer::${uri}`;
      if (!seenDeps.has(key)) {
        seenDeps.add(key);
        externalDependencies.push({
          kind: 'buffer',
          uri,
          resolvedUrl: resolved?.resolvedUrl ?? null,
          ...(typeof buf.byteLength === 'number' ? { byteLength: buf.byteLength } : {}),
        });
      }
    }
  }

  const images: readonly RawGltfImage[] = isReadonlyArray(raw.images) ? raw.images : [];
  for (const img of images) {
    if (typeof img.uri === 'string' && img.uri.trim()) {
      const uri = img.uri.trim();
      if (isUnsafeAssetUrl(uri)) {
        return {
          format,
          version: '2.0',
          sceneCount: 0,
          nodeCount: 0,
          meshCount: 0,
          primitiveCount: 0,
          materialCount: 0,
          textureCount: 0,
          animationCount: 0,
          skinCount: 0,
          hasSkins: false,
          cameraCount: 0,
          extensionsUsed: [],
          extensionsRequired: [],
          hasDraco: false,
          hasMeshopt: false,
          isSelfContained: false,
          externalDependencies: [],
          ...(glbHeader ? { glbHeader } : {}),
          parseError: 'Unsafe image URI scheme rejected inside glTF manifest.',
        };
      }
      if (/^data:/i.test(uri)) {
        continue;
      }
      const resolved = resolveAssetUrl(uri, modelBaseUrl, pageOrigin);
      const isKtx =
        uri.toLowerCase().includes('.ktx') ||
        (typeof img.mimeType === 'string' && img.mimeType.toLowerCase().includes('ktx'));
      const kind = isKtx ? 'ktx' : 'image';
      const key = `${kind}::${uri}`;
      if (!seenDeps.has(key)) {
        seenDeps.add(key);
        externalDependencies.push({
          kind,
          uri,
          resolvedUrl: resolved?.resolvedUrl ?? null,
        });
      }
    }
  }

  const version = typeof raw.asset?.version === 'string' ? raw.asset.version : '2.0';
  const generator = typeof raw.asset?.generator === 'string' ? raw.asset.generator : undefined;
  const skinCount = isReadonlyArray(raw.skins) ? raw.skins.length : 0;

  return {
    format,
    ...(generator ? { generator } : {}),
    version,
    sceneCount: Array.isArray(raw.scenes) ? raw.scenes.length : 0,
    nodeCount: Array.isArray(raw.nodes) ? raw.nodes.length : 0,
    meshCount: meshes.length,
    primitiveCount,
    materialCount: Array.isArray(raw.materials) ? raw.materials.length : 0,
    textureCount: Array.isArray(raw.textures) ? raw.textures.length : 0,
    animationCount: Array.isArray(raw.animations) ? raw.animations.length : 0,
    skinCount,
    hasSkins: skinCount > 0,
    cameraCount: Array.isArray(raw.cameras) ? raw.cameras.length : 0,
    extensionsUsed,
    extensionsRequired,
    hasDraco,
    hasMeshopt,
    isSelfContained: externalDependencies.length === 0,
    externalDependencies,
    ...(glbHeader ? { glbHeader } : {}),
  };
}

export function parse3DModelBytes(
  bytes: Uint8Array,
  format: 'glb' | 'gltf',
  modelBaseUrl: string,
  pageOrigin: string,
): GltfParsedMetadata {
  if (format === 'glb') {
    const glb = parseGlbBinaryHeaderAndJson(bytes);
    if (!glb.ok || !glb.jsonText) {
      return {
        format: 'glb',
        version: '2.0',
        sceneCount: 0,
        nodeCount: 0,
        meshCount: 0,
        primitiveCount: 0,
        materialCount: 0,
        textureCount: 0,
        animationCount: 0,
        skinCount: 0,
        hasSkins: false,
        cameraCount: 0,
        extensionsUsed: [],
        extensionsRequired: [],
        hasDraco: false,
        hasMeshopt: false,
        isSelfContained: false,
        externalDependencies: [],
        parseError: glb.error ?? 'Invalid GLB binary.',
      };
    }
    return parseGltfJsonMetadata(glb.jsonText, 'glb', modelBaseUrl, pageOrigin, glb.glbHeader);
  }

  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  return parseGltfJsonMetadata(text, 'gltf', modelBaseUrl, pageOrigin);
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('3D inspection aborted', 'AbortError');
  }
}

async function probeDependencyAccessibility(
  dep: ThreeDDependencyRef,
  signal?: AbortSignal,
): Promise<ThreeDDependencyRef> {
  throwIfAborted(signal);
  if (!dep.resolvedUrl) {
    return { ...dep, accessible: false, missing: true, error: 'Invalid or unsafe dependency URL.' };
  }
  if (dep.resolvedUrl.startsWith('data:')) {
    return { ...dep, accessible: true, missing: false };
  }

  try {
    let resp = await fetch(dep.resolvedUrl, {
      method: 'HEAD',
      mode: 'cors',
      credentials: 'same-origin',
      ...(signal ? { signal } : {}),
    });
    if (resp.status === 405 || resp.status === 501) {
      resp = await fetch(dep.resolvedUrl, {
        method: 'GET',
        mode: 'cors',
        credentials: 'same-origin',
        ...(signal ? { signal } : {}),
      });
    }
    if (!resp.ok) {
      return { ...dep, accessible: false, missing: true, error: `HTTP ${resp.status}` };
    }
    const contentType = resp.headers.get('content-type')?.toLowerCase() ?? '';
    if (contentType.includes('text/html')) {
      return { ...dep, accessible: false, missing: true, error: 'Returned HTML instead of asset' };
    }
    const len = Number.parseInt(resp.headers.get('content-length') ?? '', 10);
    return {
      ...dep,
      accessible: true,
      missing: false,
      ...(dep.byteLength === undefined && Number.isFinite(len) && len > 0
        ? { byteLength: len }
        : {}),
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      ...dep,
      accessible: false,
      missing: true,
      error: 'Blocked by CORS or network error',
    };
  }
}

export interface Inspect3DModelResult {
  readonly verificationStatus: ThreeDVerificationStatus;
  readonly statusReason: string;
  readonly byteSize: number | null;
  readonly gltf?: GltfParsedMetadata;
  readonly modelBytes?: Uint8Array;
}

export async function inspectAndParse3DModelAsset(
  asset: ExtractedAsset,
  pageOrigin: string,
  signal?: AbortSignal,
): Promise<Inspect3DModelResult> {
  throwIfAborted(signal);
  if (asset.subtype !== 'glb' && asset.subtype !== 'gltf') {
    return {
      verificationStatus: 'unsupported',
      statusReason: `${asset.extension?.toUpperCase() ?? '3D'} parsing & preview are not supported in-browser (glTF/GLB supported). Individual file download remains available if accessible.`,
      byteSize: asset.byteSize,
    };
  }

  let response: Response;
  try {
    response = await fetch(asset.resolvedUrl, {
      mode: 'cors',
      credentials: 'same-origin',
      ...(signal ? { signal } : {}),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      verificationStatus: 'unsupported',
      statusReason:
        asset.originRelation === 'cross-origin'
          ? 'Model fetch blocked by cross-origin (CORS) policy.'
          : 'Failed to fetch model file.',
      byteSize: asset.byteSize,
    };
  }

  if (!response.ok) {
    return {
      verificationStatus: 'unsupported',
      statusReason: `HTTP ${response.status} while fetching model.`,
      byteSize: asset.byteSize,
    };
  }

  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
  if (contentType.includes('text/html') || contentType.includes('application/xhtml')) {
    return {
      verificationStatus: 'unsupported',
      statusReason: 'URL returned an HTML document rather than a binary/glTF model.',
      byteSize: asset.byteSize,
    };
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  const parsed = parse3DModelBytes(bytes, asset.subtype, asset.resolvedUrl, pageOrigin);

  if (parsed.parseError) {
    return {
      verificationStatus: 'unsupported',
      statusReason: parsed.parseError,
      byteSize: bytes.byteLength,
      gltf: parsed,
    };
  }

  const verifiedDeps: ThreeDDependencyRef[] = [];
  for (const dep of parsed.externalDependencies) {
    verifiedDeps.push(await probeDependencyAccessibility(dep, signal));
  }

  const updatedMeta: GltfParsedMetadata = {
    ...parsed,
    externalDependencies: verifiedDeps,
    isSelfContained: verifiedDeps.length === 0,
  };

  const unsupportedCompression = getUnsupportedCompressionReasons(updatedMeta);
  if (unsupportedCompression.length > 0) {
    return {
      verificationStatus: 'unsupported',
      statusReason: `Metadata parsed, but 3D preview is unsupported because the required ${unsupportedCompression.join(' and ')} decoder is unavailable (external Draco/Meshopt WASM decoders are not bundled).`,
      byteSize: bytes.byteLength,
      gltf: updatedMeta,
    };
  }

  const missingDeps = verifiedDeps.filter((d) => !d.accessible);
  if (missingDeps.length > 0) {
    return {
      verificationStatus: 'dependencies-incomplete',
      statusReason: `${missingDeps.length} referenced dependency file(s) missing or blocked by CORS (${missingDeps.map((d) => d.uri).join(', ')}).`,
      byteSize: bytes.byteLength,
      gltf: updatedMeta,
      modelBytes: bytes,
    };
  }

  return {
    verificationStatus: 'preview-available',
    statusReason: updatedMeta.isSelfContained
      ? 'Self-contained glTF/GLB parsed and verified ready for isolated 3D preview.'
      : `Parsed with ${verifiedDeps.length} accessible external dependency file(s).`,
    byteSize: bytes.byteLength,
    gltf: updatedMeta,
    modelBytes: bytes,
  };
}
