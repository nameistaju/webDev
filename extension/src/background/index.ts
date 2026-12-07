import type {
  ContentCommand,
  ContentPingAck,
  ThreeDFrameworkDetection,
  ThreeDRuntimeProbeResult,
} from '@wis/shared-types';
import {
  handleExtensionMessage,
  toggleToolbarOnTab,
  type BackgroundAdapter,
  type TabInfo,
} from './controller.js';

const DEFAULT_ACTION_TITLE = 'Toggle Web Inspector Studio';

function probeHostMainWorld3D(): ThreeDRuntimeProbeResult {
  const detections: ThreeDFrameworkDetection[] = [];
  const limitations: string[] = [];
  const canvases = Array.from(document.querySelectorAll('canvas'));
  const canvasDimensions: { width: number; height: number }[] = [];

  let webglDetected = false;
  let hasR3FCanvasMarker = false;

  for (const canvas of canvases) {
    const rect = canvas.getBoundingClientRect();
    const w = Math.round(rect.width || canvas.width || 0);
    const h = Math.round(rect.height || canvas.height || 0);
    if (w > 0 || h > 0) {
      canvasDimensions.push({ width: w, height: h });
    }

    const keys = Object.keys(canvas);
    for (const key of keys) {
      if (key.startsWith('__reactFiber$') || key.startsWith('__reactInternalInstance$')) {
        type FiberLike = {
          readonly return?: FiberLike;
          readonly type?: { readonly displayName?: string; readonly name?: string };
        };
        let current = (canvas as unknown as Record<string, unknown>)[key] as FiberLike | undefined;
        let hops = 0;
        while (current && hops < 12) {
          const name = current.type?.displayName || current.type?.name || '';
          if (name === 'Canvas' || name === 'FiberProvider' || name.includes('Three')) {
            hasR3FCanvasMarker = true;
            break;
          }
          current = current.return;
          hops += 1;
        }
      }
    }

    try {
      // Check active WebGL context without destroying or reading GPU buffers
      const gl2 = canvas.getContext('webgl2');
      const gl1 = gl2 ? null : canvas.getContext('webgl');
      if (gl2 || gl1) {
        webglDetected = true;
      }
    } catch {
      // Context probe failed safely
    }
  }

  const win = window as unknown as {
    __THREE__?: string;
    THREE?: { REVISION?: string };
    BABYLON?: { Engine?: { Instances?: unknown[]; Version?: string } };
    pc?: { Application?: { getApplication?: () => unknown }; version?: string };
  };
  const nav = navigator as Navigator & { gpu?: unknown };
  const webgpuSupported = Boolean(nav && typeof nav.gpu === 'object' && nav.gpu !== null);

  if (win.__THREE__ || win.THREE?.REVISION) {
    const rev = win.__THREE__ || win.THREE?.REVISION || 'unknown';
    detections.push({
      framework: 'threejs',
      label: 'Three.js',
      confidence: 'high',
      evidence: [
        win.__THREE__ ? `window.__THREE__ = "${rev}"` : `window.THREE.REVISION = "${rev}"`,
      ],
      canvasCount: canvases.length,
      canvasDimensions,
      modelFilesIdentified: false,
      associatedModelUrls: [],
    });
  }

  if (hasR3FCanvasMarker && (win.__THREE__ || win.THREE?.REVISION)) {
    detections.push({
      framework: 'react-three-fiber',
      label: 'React Three Fiber',
      confidence: 'medium',
      evidence: ['React Fiber Canvas wrapper owner alongside Three.js runtime'],
      canvasCount: canvases.length,
      canvasDimensions,
      modelFilesIdentified: false,
      associatedModelUrls: [],
    });
  }

  if (win.BABYLON?.Engine) {
    const instanceCount = Array.isArray(win.BABYLON.Engine.Instances)
      ? win.BABYLON.Engine.Instances.length
      : 0;
    detections.push({
      framework: 'babylonjs',
      label: 'Babylon.js',
      confidence: 'high',
      evidence: [
        `window.BABYLON.Engine detected${instanceCount > 0 ? ` (${instanceCount} instance(s))` : ''}`,
      ],
      canvasCount: canvases.length,
      canvasDimensions,
      modelFilesIdentified: false,
      associatedModelUrls: [],
    });
  }

  if (win.pc?.Application) {
    detections.push({
      framework: 'playcanvas',
      label: 'PlayCanvas',
      confidence: 'high',
      evidence: ['window.pc.Application runtime detected'],
      canvasCount: canvases.length,
      canvasDimensions,
      modelFilesIdentified: false,
      associatedModelUrls: [],
    });
  }

  if (webglDetected) {
    detections.push({
      framework: 'webgl',
      label: 'WebGL',
      confidence: 'high',
      evidence: [`${canvases.length} canvas element(s) with active WebGL context`],
      canvasCount: canvases.length,
      canvasDimensions,
      modelFilesIdentified: false,
      associatedModelUrls: [],
    });
  }

  if (webgpuSupported && canvases.length > 0) {
    detections.push({
      framework: 'webgpu',
      label: 'WebGPU',
      confidence: 'low',
      evidence: ['navigator.gpu available alongside canvas element(s)'],
      canvasCount: canvases.length,
      canvasDimensions,
      modelFilesIdentified: false,
      associatedModelUrls: [],
    });
  }

  return {
    detected: detections,
    canvasCount: canvases.length,
    canvasDimensions,
    webgpuSupported,
    webglDetected,
    limitations,
  };
}

const chromeAdapter: BackgroundAdapter = {
  storage: {
    get: (keys) => chrome.storage.local.get(keys),
    set: (items) => chrome.storage.local.set(items),
  },
  async queryActiveTab(): Promise<TabInfo | undefined> {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0];
    return tab ? { id: tab.id, url: tab.url } : undefined;
  },
  async sendTabCommand(tabId: number, command: ContentCommand): Promise<ContentPingAck | void> {
    return chrome.tabs.sendMessage<ContentCommand, ContentPingAck | void>(tabId, command);
  },
  async injectContentScript(tabId: number): Promise<void> {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js'],
    });
  },
  async setTabWarningBadge(tabId: number, title: string): Promise<void> {
    await chrome.action.setBadgeText({ tabId, text: '!' });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: '#d97706' });
    await chrome.action.setTitle({ tabId, title });
  },
  async clearTabBadge(tabId: number): Promise<void> {
    await chrome.action.setBadgeText({ tabId, text: '' });
    await chrome.action.setTitle({ tabId, title: DEFAULT_ACTION_TITLE });
  },
  async probe3DRuntime(tabId: number): Promise<ThreeDRuntimeProbeResult | null> {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: probeHostMainWorld3D,
    });
    return results[0]?.result ?? null;
  },
};

chrome.action.onClicked.addListener((tab) => {
  void toggleToolbarOnTab(chromeAdapter, { id: tab.id, url: tab.url });
});

chrome.commands.onCommand.addListener((command) => {
  if (command !== 'toggle-toolbar') return;
  void (async () => {
    const activeTab = await chromeAdapter.queryActiveTab();
    await toggleToolbarOnTab(chromeAdapter, activeTab);
  })();
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') {
    void chromeAdapter.clearTabBadge(tabId);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id && sender.id !== chrome.runtime.id) return false;
  void (async () => {
    const response = await handleExtensionMessage(chromeAdapter, message, sender.tab?.id);
    sendResponse(response);
  })();
  return true;
});

if (__TEST__) {
  (
    globalThis as typeof globalThis & {
      __wisTestToggleActiveTab?: (targetUrl?: string) => Promise<unknown>;
    }
  ).__wisTestToggleActiveTab = async (targetUrl?: string) => {
    const activeTab = targetUrl
      ? (await chrome.tabs.query({})).find((t) => t.url === targetUrl)
      : await chromeAdapter.queryActiveTab();
    return toggleToolbarOnTab(chromeAdapter, activeTab);
  };
}
