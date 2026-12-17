import { isContentCommand, type ContentPingAck, type StudioStateSnapshot } from '@wis/shared-types';
import { createRoot, type Root } from 'react-dom/client';
import { createEditManager, type EditManagerPort } from '../modules/editing-engine/index.js';
import {
  createInspectionService,
  type InspectionServicePort,
} from '../modules/inspection-engine/index.js';
import { InspectionOverlay, ToolbarApp, toolbarCss } from '../modules/toolbar/index.js';
import { createToolbarBridge } from './bridge.js';
import { createShadowHost, type ShadowHostHandle } from './host.js';

interface MountedToolbar {
  readonly host: ShadowHostHandle;
  readonly root: Root;
  readonly inspection: InspectionServicePort;
  readonly editManager: EditManagerPort;
}

declare global {
  interface Window {
    __WIS_CONTENT_BOUND__?: boolean;
  }
}

let activeInstance: MountedToolbar | null = null;

function unmountToolbar(): void {
  if (!activeInstance) return;
  const current = activeInstance;
  activeInstance = null;
  current.editManager.destroy();
  current.inspection.destroy();
  current.root.unmount();
  current.host.destroy();
}

function mountToolbar(snapshot: StudioStateSnapshot): void {
  if (activeInstance) return;
  // Clean up any orphaned host left behind by a previous extension reload on the same tab
  document.getElementById('wis-shadow-host')?.remove();
  const host = createShadowHost(toolbarCss, __TEST__);
  const root = createRoot(host.mountPoint);
  const bridge = createToolbarBridge();
  const inspection = createInspectionService(document, window);
  const editManager = createEditManager(inspection.getRegistry(), () => {
    inspection.refreshGeometry();
  });

  activeInstance = { host, root, inspection, editManager };
  try {
    root.render(
      <>
        <InspectionOverlay service={inspection} />
        <ToolbarApp
          initialSnapshot={snapshot}
          bridge={bridge}
          inspection={inspection}
          editManager={editManager}
          onSetHostVisibility={(visible) => host.setVisibility(visible)}
          onRequestClose={() => unmountToolbar()}
        />
      </>,
    );
  } catch (err) {
    unmountToolbar();
    throw err;
  }
}

if (!window.__WIS_CONTENT_BOUND__) {
  window.__WIS_CONTENT_BOUND__ = true;

  chrome.runtime.onMessage.addListener((rawMessage, sender, sendResponse) => {
    if (sender.id && sender.id !== chrome.runtime.id) return false;
    if (!isContentCommand(rawMessage)) return false;

    switch (rawMessage.type) {
      case 'WIS_PING': {
        const ack: ContentPingAck = { ok: true, mounted: activeInstance !== null };
        sendResponse(ack);
        return false;
      }
      case 'WIS_OPEN_TOOLBAR': {
        mountToolbar(rawMessage.snapshot);
        sendResponse({ ok: true });
        return false;
      }
      case 'WIS_TOGGLE_TOOLBAR': {
        if (activeInstance) {
          unmountToolbar();
        } else {
          mountToolbar(rawMessage.snapshot);
        }
        sendResponse({ ok: true });
        return false;
      }
      case 'WIS_CLOSE_TOOLBAR': {
        unmountToolbar();
        sendResponse({ ok: true });
        return false;
      }
    }
  });
}
