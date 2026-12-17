import type {
  CaptureImageFormat,
  ContentCommand,
  ContentPingAck,
  DisplayWorkArea,
  ThreeDFrameworkDetection,
  ThreeDRuntimeProbeResult,
  WindowBoundsInfo,
} from '@wis/shared-types';
import { createIndexedDbAssetStore } from './asset-store.js';
import { createIndexedDbCaptureStore } from './capture-store.js';
import { createCompanionHttpClient } from './companion-client.js';
import {
  handleExtensionMessage,
  toggleToolbarOnTab,
  type BackgroundAdapter,
  type TabInfo,
} from './controller.js';
import { normalizeWindowState, safeSetChromeWindowBounds } from './window-bounds.js';

const DEFAULT_ACTION_TITLE = 'Toggle Web Inspector Studio';
const MIN_CAPTURE_INTERVAL_MS = 520;
const captureStore = createIndexedDbCaptureStore();
const assetStore = createIndexedDbAssetStore();
const companionClient = createCompanionHttpClient();
let lastCaptureTimestamp = 0;
let latestResponsiveTabSnapshot: { url: string; title: string; html: string } | null = null;

function isMissingTabError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return /no tab with id|tab was closed|cannot find a tab|invalid tab id/i.test(msg);
}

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
  assetStore,
  companionClient,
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
    try {
      await chrome.action.setBadgeText({ tabId, text: '!' });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: '#d97706' });
      await chrome.action.setTitle({ tabId, title });
    } catch (error) {
      if (!isMissingTabError(error)) throw error;
    }
  },
  async clearTabBadge(tabId: number): Promise<void> {
    try {
      await chrome.action.setBadgeText({ tabId, text: '' });
      await chrome.action.setTitle({ tabId, title: DEFAULT_ACTION_TITLE });
    } catch (error) {
      if (!isMissingTabError(error)) throw error;
    }
  },
  async probe3DRuntime(tabId: number): Promise<ThreeDRuntimeProbeResult | null> {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: probeHostMainWorld3D,
    });
    return results[0]?.result ?? null;
  },
  async loadA11yEngine(
    tabId: number,
  ): Promise<{ readonly loaded: boolean; readonly note?: string }> {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['a11y-runner.js'],
    });
    return { loaded: true };
  },
  captureVisibleTab: captureVisibleTabWithBackoff,
  async getWindowBounds(tabId: number | undefined): Promise<WindowBoundsInfo> {
    const windowId = await resolveWindowIdForTab(tabId);
    const win = await chrome.windows.get(windowId);
    return {
      windowId,
      ...(typeof win.left === 'number' && Number.isFinite(win.left) ? { left: win.left } : {}),
      ...(typeof win.top === 'number' && Number.isFinite(win.top) ? { top: win.top } : {}),
      width: win.width ?? 1280,
      height: win.height ?? 800,
      state: normalizeWindowState(win.state),
    };
  },
  async setWindowBounds(
    tabId: number | undefined,
    width: number,
    height: number,
    options?: {
      readonly left?: number;
      readonly top?: number;
      readonly displayWorkArea?: DisplayWorkArea;
    },
  ): Promise<WindowBoundsInfo> {
    const windowId = await resolveWindowIdForTab(tabId);
    return safeSetChromeWindowBounds(
      windowId,
      {
        getWindow: (id) => chrome.windows.get(id),
        getAllWindows: () => chrome.windows.getAll(),
        updateWindow: async (id, updateInfo) => {
          const result = await Promise.race([
            chrome.windows.update(id, updateInfo),
            sleep(2000).then(() => null),
          ]);
          return result ?? chrome.windows.get(id);
        },
        getLastError: () => chrome.runtime.lastError?.message,
      },
      {
        width,
        height,
        ...(options?.left !== undefined ? { left: options.left } : {}),
        ...(options?.top !== undefined ? { top: options.top } : {}),
        ...(options?.displayWorkArea ? { displayWorkArea: options.displayWorkArea } : {}),
      },
    );
  },
  async checkCompanionPermission(): Promise<boolean> {
    if (!chrome.permissions?.contains) return false;
    return chrome.permissions.contains({ origins: ['http://127.0.0.1/*'] });
  },
  async requestCompanionPermission(): Promise<boolean> {
    if (!chrome.permissions?.request) return false;
    return chrome.permissions.request({ origins: ['http://127.0.0.1/*'] });
  },
};

chrome.action.onClicked.addListener((tab) => {
  void toggleToolbarOnTab(chromeAdapter, { id: tab.id, url: tab.url }).catch(() => undefined);
});

chrome.commands.onCommand.addListener((command) => {
  if (command !== 'toggle-toolbar') return;
  void (async () => {
    const activeTab = await chromeAdapter.queryActiveTab();
    await toggleToolbarOnTab(chromeAdapter, activeTab);
  })().catch(() => undefined);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') {
    void chromeAdapter.clearTabBadge(tabId).catch(() => undefined);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id && sender.id !== chrome.runtime.id) return false;
  if (
    typeof message === 'object' &&
    message !== null &&
    'type' in message &&
    (message as { type?: unknown }).type === 'WIS_OPEN_RESPONSIVE_TAB'
  ) {
    const payload = message as { url?: unknown; title?: unknown; html?: unknown };
    const html = typeof payload.html === 'string' ? payload.html.slice(0, 8 * 1024 * 1024) : '';
    latestResponsiveTabSnapshot = {
      url: typeof payload.url === 'string' ? payload.url : '',
      title: typeof payload.title === 'string' ? payload.title : '',
      html,
    };
    void chrome.tabs
      .create({ url: chrome.runtime.getURL('responsive.html') })
      .then(() => sendResponse({ ok: true }))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to open Responsive Studio tab',
        }),
      );
    return true;
  }
  if (
    typeof message === 'object' &&
    message !== null &&
    'type' in message &&
    (message as { type?: unknown }).type === 'WIS_GET_RESPONSIVE_SNAPSHOT'
  ) {
    sendResponse({ ok: true, snapshot: latestResponsiveTabSnapshot });
    return false;
  }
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
