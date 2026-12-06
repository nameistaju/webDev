export async function copyText(text: string, shadowRootOrParent?: Node | null): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below when Clipboard API is blocked by permissions/focus
  }

  // Only fall back inside our own ShadowRoot / mount parent — never mutate the host website's DOM.
  const hostParent =
    shadowRootOrParent instanceof ShadowRoot
      ? shadowRootOrParent
      : shadowRootOrParent instanceof HTMLElement
        ? shadowRootOrParent
        : null;
  if (!hostParent) {
    return false;
  }

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    area.style.pointerEvents = 'none';
    hostParent.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}
