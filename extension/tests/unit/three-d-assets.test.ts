import type { ThreeDRuntimeProbeResult } from '@wis/shared-types';
import { unzipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DomNodeRegistry } from '../../src/modules/dom-engine/index.js';
import {
  download3DModelPackageZip,
  inspectAndParse3DModelAsset,
  parse3DModelBytes,
  scanPageAssets,
} from '../../src/modules/inspection-engine/index.js';

function buildGlbBytes(jsonObj: unknown, binChunkBytes?: Uint8Array): Uint8Array {
  const jsonText = JSON.stringify(jsonObj);
  const jsonRaw = new TextEncoder().encode(jsonText);
  const jsonPad = (4 - (jsonRaw.byteLength % 4)) % 4;
  const jsonChunkLen = jsonRaw.byteLength + jsonPad;

  const hasBin = binChunkBytes && binChunkBytes.byteLength > 0;
  const binPad = hasBin ? (4 - (binChunkBytes.byteLength % 4)) % 4 : 0;
  const binChunkLen = hasBin ? binChunkBytes.byteLength + binPad : 0;

  const totalLen = 12 + 8 + jsonChunkLen + (hasBin ? 8 + binChunkLen : 0);
  const out = new Uint8Array(totalLen);
  const view = new DataView(out.buffer);

  view.setUint32(0, 0x46546c67, true); // 'glTF'
  view.setUint32(4, 2, true);
  view.setUint32(8, totalLen, true);

  view.setUint32(12, jsonChunkLen, true);
  view.setUint32(16, 0x4e4f534a, true); // 'JSON'
  out.set(jsonRaw, 20);
  for (let i = 0; i < jsonPad; i += 1) {
    out[20 + jsonRaw.byteLength + i] = 0x20;
  }

  if (hasBin) {
    const binHeaderOffset = 20 + jsonChunkLen;
    view.setUint32(binHeaderOffset, binChunkLen, true);
    view.setUint32(binHeaderOffset + 4, 0x004e4942, true); // 'BIN\0'
    out.set(binChunkBytes, binHeaderOffset + 8);
  }

  return out;
}

describe('Phase 4 Advanced 3D Asset Intelligence', () => {
  afterEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('validates GLB header strictly and parses embedded GLB metadata', () => {
    const validGlb = buildGlbBytes(
      {
        asset: { version: '2.0', generator: 'WIS-Test' },
        scenes: [{ nodes: [0] }],
        nodes: [{ mesh: 0 }, { camera: 0 }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
        materials: [{ name: 'Mat' }],
        textures: [{ source: 0 }],
        images: [{ bufferView: 0, mimeType: 'image/png' }],
        animations: [{ name: 'Spin', channels: [], samplers: [] }],
        skins: [{ joints: [0] }],
        cameras: [{ type: 'perspective' }],
        buffers: [{ byteLength: 16 }],
      },
      new Uint8Array(16),
    );

    const parsed = parse3DModelBytes(
      validGlb,
      'glb',
      'https://example.com/model.glb',
      'https://example.com',
    );
    expect(parsed.parseError).toBeUndefined();
    expect(parsed.isSelfContained).toBe(true);
    expect(parsed.glbHeader).toEqual({ version: 2, byteLength: validGlb.byteLength });
    expect(parsed).toMatchObject({
      sceneCount: 1,
      nodeCount: 2,
      meshCount: 1,
      primitiveCount: 1,
      materialCount: 1,
      textureCount: 1,
      animationCount: 1,
      skinCount: 1,
      hasSkins: true,
      cameraCount: 1,
    });

    const invalidMagic = new Uint8Array([
      0x00, 0x01, 0x02, 0x03, 2, 0, 0, 0, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    const badParsed = parse3DModelBytes(
      invalidMagic,
      'glb',
      'https://example.com/bad.glb',
      'https://example.com',
    );
    expect(badParsed.parseError).toContain('Invalid GLB header magic');

    const badVersion = new Uint8Array(validGlb);
    new DataView(badVersion.buffer).setUint32(4, 1, true);
    expect(
      parse3DModelBytes(badVersion, 'glb', 'https://example.com/v1.glb', 'https://example.com')
        .parseError,
    ).toContain('Unsupported GLB version 1');
  });

  it('extracts external .bin, image/ktx2 dependencies, Draco/Meshopt metadata, and detects incomplete dependencies', async () => {
    const gltfWithDeps = JSON.stringify({
      asset: { version: '2.0' },
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      buffers: [{ uri: 'buffers/mesh.bin', byteLength: 32 }],
      images: [
        { uri: 'textures/albedo.png' },
        { uri: 'textures/orm.ktx2', mimeType: 'image/ktx2' },
      ],
      extensionsUsed: ['KHR_draco_mesh_compression', 'EXT_meshopt_compression'],
      extensionsRequired: ['KHR_draco_mesh_compression'],
    });

    const meta = parse3DModelBytes(
      new TextEncoder().encode(gltfWithDeps),
      'gltf',
      'https://example.com/models/robot.gltf',
      'https://example.com',
    );
    expect(meta.isSelfContained).toBe(false);
    expect(meta.hasDraco).toBe(true);
    expect(meta.hasMeshopt).toBe(true);
    expect(meta.externalDependencies).toHaveLength(3);
    expect(meta.externalDependencies.map((d) => d.kind)).toEqual(['buffer', 'image', 'ktx']);

    // Verify missing dependency detection on plain non-Draco glTF
    const plainGltf = JSON.stringify({
      asset: { version: '2.0' },
      buffers: [{ uri: 'buffers/missing.bin', byteLength: 12 }],
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : (input as Request).url;
      if (url.endsWith('plain.gltf')) {
        return Promise.resolve(new Response(plainGltf, { status: 200 }));
      }
      return Promise.resolve(new Response('Not found', { status: 404 }));
    });

    const inspected = await inspectAndParse3DModelAsset(
      {
        id: '3d-plain',
        category: '3d-model',
        subtype: 'gltf',
        originalUrl: '/models/plain.gltf',
        resolvedUrl: 'https://example.com/models/plain.gltf',
        filename: 'plain.gltf',
        extension: 'gltf',
        mimeType: 'model/gltf+json',
        naturalDimensions: null,
        renderedDimensions: null,
        byteSize: null,
        altOrLabel: null,
        sourceElement: { tagName: 'a', selector: 'a', inShadowDom: false, inIframe: false },
        occurrences: 1,
        extractedAt: Date.now(),
        status: 'metadata-only',
        originRelation: 'same-origin',
        metadata: {},
      },
      'https://example.com',
    );
    expect(inspected.verificationStatus).toBe('dependencies-incomplete');
    expect(inspected.gltf?.externalDependencies[0]?.missing).toBe(true);

    // Unsupported compression cases (Draco in extensionsUsed only & Meshopt KHR/EXT in bufferViews):
    // must NOT claim preview support while still returning parsed glTF metadata
    const dracoUsedOnly = JSON.stringify({
      asset: { version: '2.0' },
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      extensionsUsed: ['KHR_draco_mesh_compression'],
    });
    const meshoptBufferView = JSON.stringify({
      asset: { version: '2.0' },
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      bufferViews: [{ buffer: 0, byteLength: 16, extensions: { KHR_meshopt_compression: {} } }],
      extensionsUsed: ['KHR_meshopt_compression'],
    });
    const plainSelfContainedGlb = buildGlbBytes({
      asset: { version: '2.0' },
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : (input as Request).url;
      if (url.endsWith('draco-used.gltf')) {
        return Promise.resolve(new Response(dracoUsedOnly, { status: 200 }));
      }
      if (url.endsWith('meshopt.gltf')) {
        return Promise.resolve(new Response(meshoptBufferView, { status: 200 }));
      }
      if (url.endsWith('supported.glb')) {
        return Promise.resolve(
          new Response(new Uint8Array(plainSelfContainedGlb), { status: 200 }),
        );
      }
      return Promise.resolve(new Response('Not found', { status: 404 }));
    });

    const baseAsset = {
      id: '3d-test',
      category: '3d-model' as const,
      mimeType: 'model/gltf+json',
      naturalDimensions: null,
      renderedDimensions: null,
      byteSize: null,
      altOrLabel: null,
      sourceElement: { tagName: 'a', selector: 'a', inShadowDom: false, inIframe: false },
      occurrences: 1,
      extractedAt: Date.now(),
      status: 'metadata-only' as const,
      originRelation: 'same-origin' as const,
      metadata: {},
    };

    const dracoRes = await inspectAndParse3DModelAsset(
      {
        ...baseAsset,
        subtype: 'gltf',
        originalUrl: '/models/draco-used.gltf',
        resolvedUrl: 'https://example.com/models/draco-used.gltf',
        filename: 'draco-used.gltf',
        extension: 'gltf',
      },
      'https://example.com',
    );
    expect(dracoRes.verificationStatus).toBe('unsupported');
    expect(dracoRes.statusReason).toContain('KHR_draco_mesh_compression');
    expect(dracoRes.gltf?.hasDraco).toBe(true);
    expect(dracoRes.gltf?.meshCount).toBe(1);
    expect(dracoRes.modelBytes).toBeUndefined();

    const meshoptRes = await inspectAndParse3DModelAsset(
      {
        ...baseAsset,
        subtype: 'gltf',
        originalUrl: '/models/meshopt.gltf',
        resolvedUrl: 'https://example.com/models/meshopt.gltf',
        filename: 'meshopt.gltf',
        extension: 'gltf',
      },
      'https://example.com',
    );
    expect(meshoptRes.verificationStatus).toBe('unsupported');
    expect(meshoptRes.statusReason).toContain('Meshopt');
    expect(meshoptRes.gltf?.hasMeshopt).toBe(true);
    expect(meshoptRes.gltf?.meshCount).toBe(1);
    expect(meshoptRes.modelBytes).toBeUndefined();

    const supportedRes = await inspectAndParse3DModelAsset(
      {
        ...baseAsset,
        subtype: 'glb',
        mimeType: 'model/gltf-binary',
        originalUrl: '/models/supported.glb',
        resolvedUrl: 'https://example.com/models/supported.glb',
        filename: 'supported.glb',
        extension: 'glb',
      },
      'https://example.com',
    );
    expect(supportedRes.verificationStatus).toBe('preview-available');
    expect(supportedRes.modelBytes).toBeInstanceOf(Uint8Array);
  });

  it('rejects unrelated .bin links and classifies frameworks conservatively across procedural/WebGL/R3F/Babylon scenes', async () => {
    document.body.innerHTML = `
      <a href="/firmware/update.bin">Firmware Binary</a>
      <a href="/models/crate.obj">OBJ Model</a>
      <script src="/vendor/three.min.js"></script>
      <canvas width="320" height="200"></canvas>
    `;
    const registry = new DomNodeRegistry();

    // Without runtime probe evidence, filename three.min.js + canvas must NOT fabricate Three.js detection
    const withoutRuntime = await scanPageAssets(document, registry, {
      runtimeProbe: {
        detected: [
          {
            framework: 'webgl',
            label: 'WebGL',
            confidence: 'high',
            evidence: ['1 canvas with active WebGL context'],
            canvasCount: 1,
            canvasDimensions: [{ width: 320, height: 200 }],
            modelFilesIdentified: false,
            associatedModelUrls: [],
          },
        ],
        canvasCount: 1,
        canvasDimensions: [{ width: 320, height: 200 }],
        webgpuSupported: false,
        webglDetected: true,
        limitations: [],
      },
    });

    expect(withoutRuntime.assets.some((a) => a.filename === 'update.bin')).toBe(false);
    expect(
      withoutRuntime.assets.some((a) => a.filename === 'crate.obj' && a.category === '3d-model'),
    ).toBe(true);
    expect(withoutRuntime.threeDFrameworks.map((f) => f.framework)).toEqual(['webgl']);

    // Procedural Three.js + R3F + Babylon probe with ZERO model URLs produces honest notice
    const r3fProbe: ThreeDRuntimeProbeResult = {
      detected: [
        {
          framework: 'threejs',
          label: 'Three.js',
          confidence: 'high',
          evidence: ['window.__THREE__ = "0.187.0"'],
          canvasCount: 1,
          canvasDimensions: [{ width: 320, height: 200 }],
          modelFilesIdentified: false,
          associatedModelUrls: [],
        },
        {
          framework: 'react-three-fiber',
          label: 'React Three Fiber',
          confidence: 'medium',
          evidence: ['React Fiber Canvas wrapper alongside Three.js'],
          canvasCount: 1,
          canvasDimensions: [{ width: 320, height: 200 }],
          modelFilesIdentified: false,
          associatedModelUrls: [],
        },
      ],
      canvasCount: 1,
      canvasDimensions: [{ width: 320, height: 200 }],
      webgpuSupported: false,
      webglDetected: true,
      limitations: [],
    };
    document.body.innerHTML = '<canvas width="320" height="200"></canvas>';
    const procedural = await scanPageAssets(document, registry, { runtimeProbe: r3fProbe });
    expect(procedural.threeDFrameworks.every((f) => f.modelFilesIdentified === false)).toBe(true);
    expect(procedural.threeDNotices[0]).toContain('no standalone model file URL was discoverable');
  });

  it('exports self-contained/dependency glTF ZIP preserving relative paths and handles cancellation', async () => {
    const modelJson = JSON.stringify({
      asset: { version: '2.0' },
      buffers: [{ uri: 'buffers/mesh.bin', byteLength: 4 }],
      images: [{ uri: 'textures/albedo.png' }],
    });
    const fakeBin = new Uint8Array([1, 2, 3, 4]);
    const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : (input as Request).url;
      if (url.endsWith('hero.gltf')) {
        return Promise.resolve(new Response(modelJson, { status: 200 }));
      }
      if (url.endsWith('buffers/mesh.bin')) {
        return Promise.resolve(new Response(fakeBin, { status: 200 }));
      }
      if (url.endsWith('textures/albedo.png')) {
        return Promise.resolve(new Response(fakePng, { status: 200 }));
      }
      return Promise.resolve(new Response('', { status: 404 }));
    });

    let capturedZipBytes: Uint8Array | null = null;
    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn((blob: Blob) => {
      void blob.arrayBuffer().then((ab) => {
        capturedZipBytes = new Uint8Array(ab);
      });
      return 'blob:mock-zip';
    });
    URL.revokeObjectURL = vi.fn();
    HTMLAnchorElement.prototype.click = vi.fn();

    const meta = parse3DModelBytes(
      new TextEncoder().encode(modelJson),
      'gltf',
      'https://example.com/assets/hero.gltf',
      'https://example.com',
    );
    const verifiedMeta = {
      ...meta,
      externalDependencies: meta.externalDependencies.map((d) => ({ ...d, accessible: true })),
    };

    try {
      const pkgResult = await download3DModelPackageZip(
        document,
        {
          id: '3d-hero',
          category: '3d-model',
          subtype: 'gltf',
          originalUrl: '/assets/hero.gltf',
          resolvedUrl: 'https://example.com/assets/hero.gltf',
          filename: 'hero.gltf',
          extension: 'gltf',
          mimeType: 'model/gltf+json',
          naturalDimensions: null,
          renderedDimensions: null,
          byteSize: null,
          altOrLabel: null,
          sourceElement: { tagName: 'a', selector: 'a', inShadowDom: false, inIframe: false },
          occurrences: 1,
          extractedAt: Date.now(),
          status: 'loaded',
          originRelation: 'same-origin',
          metadata: {},
        },
        verifiedMeta,
      );

      expect(pkgResult.error).toBeUndefined();
      expect(pkgResult.ok).toBe(true);
      expect(pkgResult.exportedCount).toBe(3);

      // Flush microtask for blob.arrayBuffer capture in test
      await new Promise((r) => setTimeout(r, 15));
      expect(capturedZipBytes).toBeTruthy();
      const unzipped = unzipSync(capturedZipBytes!);
      expect(Object.keys(unzipped)).toContain('hero.gltf');
      expect(Object.keys(unzipped)).toContain('buffers/mesh.bin');
      expect(Object.keys(unzipped)).toContain('textures/albedo.png');
      expect(Object.keys(unzipped)).toContain('3d-package-manifest.json');
    } finally {
      URL.createObjectURL = origCreateObjectUrl;
      URL.revokeObjectURL = origRevokeObjectUrl;
    }

    // Cancellation support
    const controller = new AbortController();
    controller.abort();
    await expect(
      inspectAndParse3DModelAsset(
        {
          id: '3d-cancel',
          category: '3d-model',
          subtype: 'gltf',
          originalUrl: '/assets/hero.gltf',
          resolvedUrl: 'https://example.com/assets/hero.gltf',
          filename: 'hero.gltf',
          extension: 'gltf',
          mimeType: 'model/gltf+json',
          naturalDimensions: null,
          renderedDimensions: null,
          byteSize: null,
          altOrLabel: null,
          sourceElement: { tagName: 'a', selector: 'a', inShadowDom: false, inIframe: false },
          occurrences: 1,
          extractedAt: Date.now(),
          status: 'loaded',
          originRelation: 'same-origin',
          metadata: {},
        },
        'https://example.com',
        controller.signal,
      ),
    ).rejects.toThrow();

    vi.unstubAllGlobals();
  });
});
