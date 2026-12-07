import type { ExtractedAsset, GltfParsedMetadata } from '@wis/shared-types';
import type * as ThreeTypes from 'three';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { disposeSpies, mockConfig } = vi.hoisted(() => ({
  disposeSpies: {
    rendererDispose: vi.fn(),
    controlsDispose: vi.fn(),
    gridDispose: vi.fn(),
    axesDispose: vi.fn(),
    geometryDispose: vi.fn(),
    materialDispose: vi.fn(),
    textureDispose: vi.fn(),
    canvasRemoveListener: vi.fn(),
  },
  mockConfig: {
    throwWebGl: false,
    failLoaderWith: null as string | null,
  },
}));

vi.mock('three', async () => {
  const actual = await vi.importActual<typeof ThreeTypes>('three');
  class MockWebGLRenderer {
    domElement = document.createElement('canvas');
    setPixelRatio = vi.fn();
    setSize = vi.fn();
    render = vi.fn();
    dispose = disposeSpies.rendererDispose;
    constructor() {
      if (mockConfig.throwWebGl) {
        throw new Error('Error creating WebGL context.');
      }
      const origRemove = this.domElement.removeEventListener.bind(this.domElement);
      this.domElement.removeEventListener = ((
        type: string,
        listener: EventListenerOrEventListenerObject,
        options?: boolean | EventListenerOptions,
      ) => {
        if (type === 'webglcontextlost') {
          disposeSpies.canvasRemoveListener(type);
        }
        origRemove(type, listener, options);
      }) as typeof this.domElement.removeEventListener;
    }
  }
  class MockGridHelper extends actual.GridHelper {
    override dispose = disposeSpies.gridDispose;
  }
  class MockAxesHelper extends actual.AxesHelper {
    override dispose = disposeSpies.axesDispose;
  }
  return {
    ...actual,
    WebGLRenderer: MockWebGLRenderer,
    GridHelper: MockGridHelper,
    AxesHelper: MockAxesHelper,
  };
});

vi.mock('three/examples/jsm/controls/OrbitControls.js', () => {
  return {
    OrbitControls: class MockOrbitControls {
      enableDamping = true;
      dampingFactor = 0.08;
      target = { copy: vi.fn() };
      update = vi.fn();
      dispose = disposeSpies.controlsDispose;
    },
  };
});

vi.mock('three/examples/jsm/loaders/GLTFLoader.js', async () => {
  const actualThree = await vi.importActual<typeof ThreeTypes>('three');
  return {
    GLTFLoader: class MockGLTFLoader {
      parse(
        _buf: ArrayBuffer,
        _path: string,
        onLoad: (gltf: { scene: ThreeTypes.Group }) => void,
        onError?: (err: unknown) => void,
      ) {
        if (mockConfig.failLoaderWith) {
          onError?.(new Error(mockConfig.failLoaderWith));
          return;
        }
        const group = new actualThree.Group();
        const geo = new actualThree.BoxGeometry(1, 1, 1);
        geo.dispose = disposeSpies.geometryDispose;
        const tex = new actualThree.Texture();
        tex.dispose = disposeSpies.textureDispose;
        const mat = new actualThree.MeshStandardMaterial({ map: tex });
        mat.dispose = disposeSpies.materialDispose;
        const mesh = new actualThree.Mesh(geo, mat);
        group.add(mesh);
        onLoad({ scene: group });
      }
    },
  };
});

import { ThreeDPreviewModal } from '../../src/modules/toolbar/components/panels/ThreeDPreviewModal.js';

describe('ThreeDPreviewModal resource disposal and cleanup', () => {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;

  afterEach(() => {
    mockConfig.throwWebGl = false;
    mockConfig.failLoaderWith = null;
    if (root) {
      act(() => root!.unmount());
      root = null;
    }
    host?.remove();
    host = null;
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it('disposes renderer, OrbitControls, helpers, geometries, materials, textures and cancels rAF on unmount', () => {
    let rafHandle = 0;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => {
      rafHandle += 1;
      return rafHandle;
    });
    const cancelRafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);

    const asset: ExtractedAsset = {
      id: '3d-test',
      category: '3d-model',
      subtype: 'glb',
      originalUrl: 'https://example.com/cube.glb',
      resolvedUrl: 'https://example.com/cube.glb',
      filename: 'cube.glb',
      extension: 'glb',
      mimeType: 'model/gltf-binary',
      naturalDimensions: null,
      renderedDimensions: null,
      byteSize: 128,
      altOrLabel: null,
      sourceElement: { tagName: 'a', selector: 'a', inShadowDom: false, inIframe: false },
      occurrences: 1,
      extractedAt: Date.now(),
      status: 'loaded',
      originRelation: 'same-origin',
      metadata: {},
    };

    const gltfMeta: GltfParsedMetadata = {
      format: 'glb',
      version: '2.0',
      sceneCount: 1,
      nodeCount: 1,
      meshCount: 1,
      primitiveCount: 1,
      materialCount: 1,
      textureCount: 1,
      animationCount: 0,
      skinCount: 0,
      hasSkins: false,
      cameraCount: 0,
      extensionsUsed: [],
      extensionsRequired: [],
      hasDraco: false,
      hasMeshopt: false,
      isSelfContained: true,
      externalDependencies: [],
    };

    act(() => {
      root!.render(
        <ThreeDPreviewModal
          asset={asset}
          gltfMeta={gltfMeta}
          verificationStatus="preview-available"
          modelBytes={new Uint8Array([1, 2, 3, 4])}
          isLoading={false}
          isDark={true}
          onClose={() => {}}
        />,
      );
    });

    expect(host.querySelector('[data-testid="wis-3d-canvas"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="wis-3d-dimensions"]')?.textContent).toContain(
      '1 × 1 × 1',
    );

    act(() => {
      root!.unmount();
    });
    root = null;

    expect(cancelRafSpy).toHaveBeenCalled();
    expect(disposeSpies.rendererDispose).toHaveBeenCalledTimes(1);
    expect(disposeSpies.controlsDispose).toHaveBeenCalledTimes(1);
    expect(disposeSpies.gridDispose).toHaveBeenCalledTimes(1);
    expect(disposeSpies.axesDispose).toHaveBeenCalledTimes(1);
    expect(disposeSpies.geometryDispose).toHaveBeenCalledTimes(1);
    expect(disposeSpies.materialDispose).toHaveBeenCalledTimes(1);
    expect(disposeSpies.textureDispose).toHaveBeenCalledTimes(1);
    expect(disposeSpies.canvasRemoveListener).toHaveBeenCalledWith('webglcontextlost');
  });

  it('handles missing WebGL, unsupported Draco/Meshopt compression, invalid GLB errors, and recovery when switching models', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);

    const makeAsset = (name: string): ExtractedAsset => ({
      id: `3d-${name}`,
      category: '3d-model',
      subtype: 'glb',
      originalUrl: `https://example.com/${name}`,
      resolvedUrl: `https://example.com/${name}`,
      filename: name,
      extension: 'glb',
      mimeType: 'model/gltf-binary',
      naturalDimensions: null,
      renderedDimensions: null,
      byteSize: 64,
      altOrLabel: null,
      sourceElement: { tagName: 'a', selector: 'a', inShadowDom: false, inIframe: false },
      occurrences: 1,
      extractedAt: Date.now(),
      status: 'loaded',
      originRelation: 'same-origin',
      metadata: {},
    });

    const baseMeta: GltfParsedMetadata = {
      format: 'glb',
      version: '2.0',
      sceneCount: 1,
      nodeCount: 1,
      meshCount: 1,
      primitiveCount: 1,
      materialCount: 1,
      textureCount: 0,
      animationCount: 0,
      skinCount: 0,
      hasSkins: false,
      cameraCount: 0,
      extensionsUsed: [],
      extensionsRequired: [],
      hasDraco: false,
      hasMeshopt: false,
      isSelfContained: true,
      externalDependencies: [],
    };

    // 1. Missing WebGL fails gracefully without crashing and still displays metadata
    mockConfig.throwWebGl = true;
    await act(async () => {
      root!.render(
        <ThreeDPreviewModal
          asset={makeAsset('no-webgl.glb')}
          gltfMeta={baseMeta}
          verificationStatus="preview-available"
          modelBytes={new Uint8Array([1, 2, 3])}
          isLoading={false}
          isDark={true}
          onClose={() => {}}
        />,
      );
      await Promise.resolve();
    });
    expect(host.querySelector('[data-testid="wis-3d-preview-error"]')?.textContent).toContain(
      'WebGL preview unavailable',
    );
    expect(host.querySelector('[data-testid="wis-3d-metadata"]')?.textContent).toContain(
      'Meshes: 1',
    );

    // 2. Switching to a valid supported asset recovers cleanly without stale renderError
    mockConfig.throwWebGl = false;
    act(() => {
      root!.render(
        <ThreeDPreviewModal
          asset={makeAsset('good.glb')}
          gltfMeta={baseMeta}
          verificationStatus="preview-available"
          modelBytes={new Uint8Array([4, 5, 6])}
          isLoading={false}
          isDark={true}
          onClose={() => {}}
        />,
      );
    });
    expect(host.querySelector('[data-testid="wis-3d-canvas"]')).toBeTruthy();

    // 3. Draco/Meshopt compressed model refuses preview with clear unsupported message while keeping metadata
    act(() => {
      root!.render(
        <ThreeDPreviewModal
          asset={makeAsset('draco.glb')}
          gltfMeta={{
            ...baseMeta,
            hasDraco: true,
            extensionsUsed: ['KHR_draco_mesh_compression'],
          }}
          verificationStatus="preview-available"
          modelBytes={new Uint8Array([7, 8, 9])}
          isLoading={false}
          isDark={true}
          onClose={() => {}}
        />,
      );
    });
    expect(host.querySelector('[data-testid="wis-3d-preview-error"]')?.textContent).toContain(
      'KHR_draco_mesh_compression',
    );
    expect(host.querySelector('[data-testid="wis-3d-metadata"]')?.textContent).toContain('[Draco]');

    // 4. Invalid GLB decode failure inside GLTFLoader is surfaced cleanly without crash
    mockConfig.failLoaderWith = 'Unexpected end of glTF JSON';
    act(() => {
      root!.render(
        <ThreeDPreviewModal
          asset={makeAsset('corrupt.glb')}
          gltfMeta={baseMeta}
          verificationStatus="preview-available"
          modelBytes={new Uint8Array([9, 9, 9])}
          isLoading={false}
          isDark={true}
          onClose={() => {}}
        />,
      );
    });
    expect(host.querySelector('[data-testid="wis-3d-preview-error"]')?.textContent).toContain(
      'Unexpected end of glTF JSON',
    );
  });
});
