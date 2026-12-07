export interface ShadowHostHandle {
  readonly element: HTMLElement;
  readonly shadowRoot: ShadowRoot;
  readonly mountPoint: HTMLDivElement;
  setVisibility(visible: boolean): void;
  destroy(): void;
}

const HOST_TAG = 'web-inspector-studio-host';

const HOST_RESET_CSS = [
  'all:initial',
  'display:block',
  'position:fixed',
  'inset:0',
  'width:100vw',
  'height:100vh',
  'max-width:none',
  'max-height:none',
  'margin:0',
  'padding:0',
  'border:0',
  'background:transparent',
  'overflow:visible',
  'z-index:2147483647',
  'pointer-events:none',
]
  .map((decl) => `${decl} !important`)
  .join(';');

export function createShadowHost(cssText: string, openForTesting: boolean): ShadowHostHandle {
  const element = document.createElement(HOST_TAG);
  element.style.cssText = HOST_RESET_CSS;
  element.popover = 'manual';

  const shadowRoot = element.attachShadow({ mode: openForTesting ? 'open' : 'closed' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(cssText);
  shadowRoot.adoptedStyleSheets = [sheet];

  const mountPoint = document.createElement('div');
  mountPoint.style.cssText = 'position:fixed;inset:0;pointer-events:none;';
  shadowRoot.appendChild(mountPoint);

  let inDialog = false;

  const restackIntoTopLayer = () => {
    const openModals = document.querySelectorAll('dialog:modal');
    const targetParent = openModals[openModals.length - 1] ?? document.documentElement;
    inDialog = targetParent !== document.documentElement;

    if (element.matches(':popover-open')) {
      element.hidePopover();
    }
    if (element.parentNode !== targetParent) {
      targetParent.appendChild(element);
    }
    element.showPopover();
  };

  restackIntoTopLayer();

  const onToggle = (event: Event) => {
    if (event.target !== element && (event as ToggleEvent).newState === 'open') {
      restackIntoTopLayer();
    }
  };

  const observer = new MutationObserver((records) => {
    const dialogChanged = records.some(
      (record) => record.type === 'attributes' && record.target instanceof HTMLDialogElement,
    );
    if ((inDialog && !element.isConnected) || dialogChanged) {
      restackIntoTopLayer();
    }
  });

  observer.observe(document, {
    subtree: true,
    childList: true,
    attributeFilter: ['open'],
  });
  document.addEventListener('toggle', onToggle, true);

  return {
    element,
    shadowRoot,
    mountPoint,
    setVisibility(visible: boolean) {
      if (visible) {
        element.style.setProperty('visibility', 'visible', 'important');
        element.style.setProperty('opacity', '1', 'important');
      } else {
        element.style.setProperty('visibility', 'hidden', 'important');
        element.style.setProperty('opacity', '0', 'important');
      }
    },
    destroy() {
      observer.disconnect();
      document.removeEventListener('toggle', onToggle, true);
      if (element.matches(':popover-open')) {
        element.hidePopover();
      }
      element.remove();
    },
  };
}
