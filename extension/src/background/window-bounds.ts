import type { DisplayWorkArea, WindowBoundsInfo } from '@wis/shared-types';

const MIN_WINDOW_WIDTH = 240;
const MIN_WINDOW_HEIGHT = 240;
const MAX_WINDOW_WIDTH = 3840;
const MAX_WINDOW_HEIGHT = 2400;
const MAX_ABS_COORDINATE = 32_768;

export interface ChromeWindowLike {
  readonly id?: number;
  readonly left?: number | undefined;
  readonly top?: number | undefined;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  readonly state?: string | undefined;
}

export interface SafeWindowUpdateRequest {
  readonly width: number;
  readonly height: number;
  readonly left?: number | undefined;
  readonly top?: number | undefined;
  readonly displayWorkArea?: DisplayWorkArea | undefined;
  readonly availableWorkAreas?: readonly DisplayWorkArea[] | undefined;
}

export interface ComputedSafeWindowBounds {
  readonly width: number;
  readonly height: number;
  readonly left?: number | undefined;
  readonly top?: number | undefined;
  readonly clampedToDisplay: boolean;
  readonly note?: string | undefined;
}

function isFiniteCoord(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= MAX_ABS_COORDINATE
  );
}

function isFinitePositiveDim(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function isValidDisplayWorkArea(wa: unknown): wa is DisplayWorkArea {
  if (typeof wa !== 'object' || wa === null) return false;
  const candidate = wa as Partial<DisplayWorkArea>;
  return (
    isFiniteCoord(candidate.left) &&
    isFiniteCoord(candidate.top) &&
    isFinitePositiveDim(candidate.width) &&
    candidate.width >= MIN_WINDOW_WIDTH &&
    isFinitePositiveDim(candidate.height) &&
    candidate.height >= MIN_WINDOW_HEIGHT
  );
}

export function normalizeWindowState(state: string | undefined): WindowBoundsInfo['state'] {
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

export function computeVisibleOverlapRatio(
  bounds: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  },
  workArea: DisplayWorkArea,
): number {
  if (bounds.width <= 0 || bounds.height <= 0) return 0;
  const ix1 = Math.max(bounds.left, workArea.left);
  const iy1 = Math.max(bounds.top, workArea.top);
  const ix2 = Math.min(bounds.left + bounds.width, workArea.left + workArea.width);
  const iy2 = Math.min(bounds.top + bounds.height, workArea.top + workArea.height);
  const iw = Math.max(0, ix2 - ix1);
  const ih = Math.max(0, iy2 - iy1);
  return (iw * ih) / (bounds.width * bounds.height);
}

export function pickBestWorkArea(
  candidateLeft: number | undefined,
  candidateTop: number | undefined,
  candidateWidth: number,
  candidateHeight: number,
  workAreas: readonly DisplayWorkArea[],
): DisplayWorkArea | undefined {
  const valid = workAreas.filter(isValidDisplayWorkArea);
  if (valid.length === 0) return undefined;
  if (valid.length === 1 || !isFiniteCoord(candidateLeft) || !isFiniteCoord(candidateTop)) {
    return valid[0];
  }

  let best = valid[0]!;
  let bestScore = -Infinity;
  const targetCx = candidateLeft + candidateWidth / 2;
  const targetCy = candidateTop + candidateHeight / 2;

  for (const wa of valid) {
    const overlap = computeVisibleOverlapRatio(
      { left: candidateLeft, top: candidateTop, width: candidateWidth, height: candidateHeight },
      wa,
    );
    const waCx = wa.left + wa.width / 2;
    const waCy = wa.top + wa.height / 2;
    const distSq = (targetCx - waCx) ** 2 + (targetCy - waCy) ** 2;
    // Prefer any display with >=50% intersection, otherwise closest display center
    const score = overlap > 0 ? 1_000_000_000 * overlap - distSq * 0.001 : -distSq;
    if (score > bestScore) {
      bestScore = score;
      best = wa;
    }
  }
  return best;
}

export function computeSafeWindowUpdateBounds(
  currentWindow: ChromeWindowLike,
  request: SafeWindowUpdateRequest,
): ComputedSafeWindowBounds {
  const fallbackW = isFinitePositiveDim(currentWindow.width)
    ? Math.max(MIN_WINDOW_WIDTH, Math.min(MAX_WINDOW_WIDTH, Math.round(currentWindow.width)))
    : 800;
  const fallbackH = isFinitePositiveDim(currentWindow.height)
    ? Math.max(MIN_WINDOW_HEIGHT, Math.min(MAX_WINDOW_HEIGHT, Math.round(currentWindow.height)))
    : 600;

  const targetW = isFinitePositiveDim(request.width)
    ? Math.max(MIN_WINDOW_WIDTH, Math.min(MAX_WINDOW_WIDTH, Math.round(request.width)))
    : fallbackW;
  const targetH = isFinitePositiveDim(request.height)
    ? Math.max(MIN_WINDOW_HEIGHT, Math.min(MAX_WINDOW_HEIGHT, Math.round(request.height)))
    : fallbackH;

  const candidateLeft = isFiniteCoord(request.left)
    ? Math.round(request.left)
    : isFiniteCoord(currentWindow.left)
      ? Math.round(currentWindow.left)
      : undefined;
  const candidateTop = isFiniteCoord(request.top)
    ? Math.round(request.top)
    : isFiniteCoord(currentWindow.top)
      ? Math.round(currentWindow.top)
      : undefined;

  const combinedAreas: DisplayWorkArea[] = [];
  if (isValidDisplayWorkArea(request.displayWorkArea)) {
    combinedAreas.push(request.displayWorkArea);
  }
  if (request.availableWorkAreas) {
    for (const wa of request.availableWorkAreas) {
      if (isValidDisplayWorkArea(wa)) combinedAreas.push(wa);
    }
  }

  const workArea = pickBestWorkArea(candidateLeft, candidateTop, targetW, targetH, combinedAreas);
  if (!workArea) {
    // Without display metrics, avoid blindly keeping invalid/offscreen negative coords
    const safeLeft = isFiniteCoord(candidateLeft) ? candidateLeft : undefined;
    const safeTop = isFiniteCoord(candidateTop) ? candidateTop : undefined;
    return {
      width: targetW,
      height: targetH,
      ...(safeLeft !== undefined ? { left: safeLeft } : {}),
      ...(safeTop !== undefined ? { top: safeTop } : {}),
      clampedToDisplay: false,
    };
  }

  // Clamp requested dimensions to active display work area so >=50% visibility always holds
  const safeW = Math.max(MIN_WINDOW_WIDTH, Math.min(targetW, Math.round(workArea.width)));
  const safeH = Math.max(MIN_WINDOW_HEIGHT, Math.min(targetH, Math.round(workArea.height)));

  // Clamp origin within [workArea.left, workArea.left + workArea.width - safeW]
  const minLeft = Math.round(workArea.left);
  const minTop = Math.round(workArea.top);
  const maxLeft = Math.round(workArea.left + Math.max(0, workArea.width - safeW));
  const maxTop = Math.round(workArea.top + Math.max(0, workArea.height - safeH));

  const rawLeft = candidateLeft ?? minLeft;
  const rawTop = candidateTop ?? minTop;
  const safeLeft = Math.min(Math.max(rawLeft, minLeft), maxLeft);
  const safeTop = Math.min(Math.max(rawTop, minTop), maxTop);

  const clampedDims = safeW !== targetW || safeH !== targetH;
  const clampedPos = safeLeft !== rawLeft || safeTop !== rawTop;

  const reasons: string[] = [];
  if (clampedDims) {
    reasons.push(
      `clamped size from ${targetW}×${targetH} to ${safeW}×${safeH} to fit visible display (${workArea.width}×${workArea.height})`,
    );
  }
  if (clampedPos) {
    reasons.push(`repositioned window into visible screen space (${safeLeft}, ${safeTop})`);
  }

  return {
    width: safeW,
    height: safeH,
    left: safeLeft,
    top: safeTop,
    clampedToDisplay: clampedDims || clampedPos,
    ...(reasons.length > 0 ? { note: `Window bounds ${reasons.join(' and ')}.` } : {}),
  };
}

export interface ChromeWindowRuntimePort {
  getWindow(windowId: number): Promise<ChromeWindowLike>;
  getAllWindows?: () => Promise<readonly ChromeWindowLike[]>;
  updateWindow(
    windowId: number,
    updateInfo: {
      width?: number;
      height?: number;
      left?: number;
      top?: number;
      state?: 'normal' | 'minimized' | 'maximized' | 'fullscreen';
    },
  ): Promise<ChromeWindowLike>;
  getLastError?: () => string | undefined;
}

export async function safeSetChromeWindowBounds(
  windowId: number,
  port: ChromeWindowRuntimePort,
  request: SafeWindowUpdateRequest,
): Promise<WindowBoundsInfo> {
  let current = await port.getWindow(windowId);

  const callUpdate = async (updateInfo: Parameters<ChromeWindowRuntimePort['updateWindow']>[1]) => {
    const res = await port.updateWindow(windowId, updateInfo);
    const runtimeErr = port.getLastError?.();
    if (runtimeErr) {
      throw new Error(runtimeErr);
    }
    return res;
  };

  if (current.state === 'maximized' || current.state === 'fullscreen') {
    try {
      const normalized = await callUpdate({ state: 'normal' });
      current = normalized ?? (await port.getWindow(windowId));
    } catch {
      // Proceed cleanly with direct bounded update below
    }
  }

  // Derive fallback display work areas from any known maximized windows if caller omitted displayWorkArea
  let inferredWorkAreas: DisplayWorkArea[] = [];
  if (!isValidDisplayWorkArea(request.displayWorkArea) && port.getAllWindows) {
    try {
      const all = await port.getAllWindows();
      inferredWorkAreas = all
        .filter(
          (w) =>
            (w.state === 'maximized' || w.state === 'fullscreen') &&
            isFiniteCoord(w.left) &&
            isFiniteCoord(w.top) &&
            isFinitePositiveDim(w.width) &&
            isFinitePositiveDim(w.height),
        )
        .map((w) => ({
          left: Math.round(w.left!),
          top: Math.round(w.top!),
          width: Math.round(w.width!),
          height: Math.round(w.height!),
        }));
    } catch {
      inferredWorkAreas = [];
    }
  }

  const computed = computeSafeWindowUpdateBounds(current, {
    ...request,
    availableWorkAreas: [...(request.availableWorkAreas ?? []), ...inferredWorkAreas],
  });

  const primaryPayload: Parameters<ChromeWindowRuntimePort['updateWindow']>[1] = {
    width: computed.width,
    height: computed.height,
    ...(computed.left !== undefined ? { left: computed.left } : {}),
    ...(computed.top !== undefined ? { top: computed.top } : {}),
    state: 'normal',
  };

  let after: ChromeWindowLike | null;
  let fallbackUsed = false;

  try {
    after = await callUpdate(primaryPayload);
  } catch (primaryErr) {
    const message = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
    const isBoundsRejection = /bounds/i.test(message) || /visible screen space/i.test(message);

    if (!isBoundsRejection) {
      throw primaryErr;
    }

    // Attempt at most ONE safer fallback using current window's known visible size/origin (never repeating invalid bounds)
    const fallbackWidth = isFinitePositiveDim(current.width)
      ? Math.min(computed.width, Math.max(MIN_WINDOW_WIDTH, Math.round(current.width)))
      : MIN_WINDOW_WIDTH;
    const fallbackHeight = isFinitePositiveDim(current.height)
      ? Math.min(computed.height, Math.max(MIN_WINDOW_HEIGHT, Math.round(current.height)))
      : MIN_WINDOW_HEIGHT;
    const fallbackLeft = isValidDisplayWorkArea(request.displayWorkArea)
      ? Math.round(request.displayWorkArea.left)
      : undefined;
    const fallbackTop = isValidDisplayWorkArea(request.displayWorkArea)
      ? Math.round(request.displayWorkArea.top)
      : undefined;

    const alreadyIdentical =
      fallbackWidth === primaryPayload.width &&
      fallbackHeight === primaryPayload.height &&
      fallbackLeft === primaryPayload.left &&
      fallbackTop === primaryPayload.top;

    if (alreadyIdentical) {
      throw primaryErr;
    }

    fallbackUsed = true;
    after = await callUpdate({
      width: fallbackWidth,
      height: fallbackHeight,
      ...(fallbackLeft !== undefined ? { left: fallbackLeft } : {}),
      ...(fallbackTop !== undefined ? { top: fallbackTop } : {}),
      state: 'normal',
    });
  }

  const resolved = after ?? (await port.getWindow(windowId));
  const finalWidth = isFinitePositiveDim(resolved.width)
    ? Math.round(resolved.width)
    : computed.width;
  const finalHeight = isFinitePositiveDim(resolved.height)
    ? Math.round(resolved.height)
    : computed.height;
  const finalLeft = isFiniteCoord(resolved.left) ? Math.round(resolved.left) : computed.left;
  const finalTop = isFiniteCoord(resolved.top) ? Math.round(resolved.top) : computed.top;

  const adjustedByBrowser =
    computed.clampedToDisplay ||
    fallbackUsed ||
    Math.abs(finalWidth - request.width) > 2 ||
    Math.abs(finalHeight - request.height) > 2;

  return {
    windowId,
    ...(finalLeft !== undefined ? { left: finalLeft } : {}),
    ...(finalTop !== undefined ? { top: finalTop } : {}),
    width: finalWidth,
    height: finalHeight,
    state: normalizeWindowState(resolved.state),
    adjustedByBrowser,
    ...(adjustedByBrowser
      ? {
          note:
            computed.note ??
            `Chrome adjusted window bounds to ${finalWidth}×${finalHeight} (OS/display visible bounds constraint) when requesting ${Math.round(request.width)}×${Math.round(request.height)}.`,
        }
      : {}),
  };
}
