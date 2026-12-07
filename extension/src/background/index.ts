import type {
  CaptureImageFormat,
  ContentCommand,
  ContentPingAck,
  ThreeDFrameworkDetection,
  ThreeDRuntimeProbeResult,
  WindowBoundsInfo,
} from '@wis/shared-types';
import { createIndexedDbCaptureStore } from './capture-store.js';
import {
  handleExtensionMessage,
  toggleToolbarOnTab,
  type BackgroundAdapter,
  type TabInfo,
} from './controller.js';

const DEFAULT_ACTION_TITLE = 'Toggle Web Inspector Studio';
const MIN_CAPTURE_INTERVAL_MS = 520;
const captureStore = createIndexedDbCaptureStore();
let lastCaptureTimestamp = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function resolveWindowIdForTab(tabId: number | undefined): Promise<number> {
  if (typeof tabId === 'number') {
    const tab = await chrome.tabs.get(tabId);
    if (typeof tab.windowId === 'number') {
      return tab.windowId;
    }
  }
  const win = await chrome.windows.getCurrent();
  if (typeof win.id !== 'number') {
    throw new Error('Unable to resolve active browser window');
  }
  return win.id;
}

async function captureVisibleTabWithBackoff(
  tabId: number | undefined,
  format: CaptureImageFormat,
  quality?: number,
): Promise<string> {
  const windowId = await resolveWindowIdForTab(tabId);
  const options: Parameters<typeof chrome.tabs.captureVisibleTab>[1] =
    format === 'jpeg'
      ? { format: 'jpeg', quality: typeof quality === 'number' ? quality : 92 }
      : { format: 'png' };

  const sinceLast = Date.now() - lastCaptureTimestamp;
  if (sinceLast < MIN_CAPTURE_INTERVAL_MS) {
    await sleep(MIN_CAPTURE_INTERVAL_MS - sinceLast);
  }

  let attempt = 0;
  while (attempt < 3) {
    try {
      const dataUrl = await chrome.tabs.captureVisibleTab(windowId, options);
      lastCaptureTimestamp = Date.now();
      return dataUrl;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('activeTab')) {
        throw new Error(
          'Tab capture permission expired or was not granted by clicking the toolbar icon. Click the Web Inspector Studio icon on this tab and try again.',
          { cause: error },
        );
      }
      const isQuotaError =
        msg.includes('MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND') ||
        msg.toLowerCase().includes('quota');
      if (!isQuotaError || attempt === 2) {
        throw error;
      }
      attempt += 1;
      await sleep(620);
    }
  }
  throw new Error('Visible tab capture failed after quota retries');
}

function normalizeWindowState(state: string | undefined): WindowBoundsInfo['state'] {
  switch (state) {
    case 'minimized':
    case 'maximized':
    case 'fullscreen':
    case 'locked-fullscreen':
      return state;
    default:
      return 'normal';
  }
}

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
  captureStore,
  async queryActiveTab(): Promise<TabInfo | undefined> {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0];
    return tab ? { id: tab.id, url: tab.url, windowId: tab.windowId } : undefined;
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
  captureVisibleTab: captureVisibleTabWithBackoff,
  async getWindowBounds(tabId: number | undefined): Promise<WindowBoundsInfo> {
    const windowId = await resolveWindowIdForTab(tabId);
    const win = await chrome.windows.get(windowId);
    return {
      windowId,
      width: win.width ?? 1280,
      height: win.height ?? 800,
      state: normalizeWindowState(win.state),
    };
  },
  async setWindowBounds(
    tabId: number | undefined,
    width: number,
    height: number,
  ): Promise<WindowBoundsInfo> {
    const windowId = await resolveWindowIdForTab(tabId);
    const current = await chrome.windows.get(windowId);
    const updateWithTimeout = async (
      updateInfo: Parameters<typeof chrome.windows.update>[1],
    ): Promise<chrome.windows.Window | null> =>
      Promise.race([chrome.windows.update(windowId, updateInfo), sleep(2000).then(() => null)]);

    if (current.state === 'maximized' || current.state === 'fullscreen') {
      await updateWithTimeout({ state: 'normal' });
    }
    const updated = await updateWithTimeout({
      width,
      height,
      state: 'normal',
    });
    const after = updated ?? (await chrome.windows.get(windowId));
    const finalWidth = after.width ?? width;
    const finalHeight = after.height ?? height;
    const adjustedByBrowser =
      Math.abs(finalWidth - width) > 2 || Math.abs(finalHeight - height) > 2;
    return {
      windowId,
      width: finalWidth,
      height: finalHeight,
      state: normalizeWindowState(after.state),
      adjustedByBrowser,
      ...(adjustedByBrowser
        ? {
            note: `Chrome adjusted window bounds to ${finalWidth}×${finalHeight} (OS/browser minimum window size or display constraint) when requesting ${width}×${height}.`,
          }
        : {}),
    };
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
