import type { ElementDimensions, ToolbarPosition, ViewportSize } from '@wis/shared-types';
import { clampToolbarPosition, getDefaultToolbarPosition } from '@wis/shared-utils';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';

interface UseDragOptions {
  readonly initialPosition: ToolbarPosition | null;
  readonly fallbackSize?: ElementDimensions;
  readonly label?: string;
  readonly onResolveDefaultPosition?: (
    size: ElementDimensions,
    viewport: ViewportSize,
  ) => ToolbarPosition;
  readonly onCommitPosition: (position: ToolbarPosition) => Promise<void>;
}

interface ActiveDrag {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly originX: number;
  readonly originY: number;
  readonly size: ElementDimensions;
}

const DEFAULT_FALLBACK_SIZE: ElementDimensions = { width: 548, height: 184 };
const KEYBOARD_STEP_PX = 16;

function getViewport(): ViewportSize {
  return {
    width: window.innerWidth,
    height: window.innerHeight,
  };
}

function computeDraggedPosition(
  active: ActiveDrag,
  clientX: number,
  clientY: number,
): ToolbarPosition {
  return clampToolbarPosition(
    {
      x: active.originX + (clientX - active.startX),
      y: active.originY + (clientY - active.startY),
    },
    active.size,
    getViewport(),
  );
}

export function useDrag({
  initialPosition,
  fallbackSize = DEFAULT_FALLBACK_SIZE,
  label = 'Panel',
  onResolveDefaultPosition,
  onCommitPosition,
}: UseDragOptions) {
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const containerElRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState<ViewportSize>(() => getViewport());
  const [containerSize, setContainerSize] = useState<ElementDimensions>(fallbackSize);
  const [storedPosition, setStoredPosition] = useState<ToolbarPosition | null>(
    () => initialPosition,
  );
  const [announcement, setAnnouncement] = useState('');
  const dragStateRef = useRef<ActiveDrag | null>(null);

  const containerRef = useCallback((el: HTMLDivElement | null) => {
    containerElRef.current = el;
    setContainerEl(el);
  }, []);

  const measureSize = useCallback((): ElementDimensions => {
    const rect = containerElRef.current?.getBoundingClientRect();
    return rect && rect.width > 0 && rect.height > 0
      ? { width: rect.width, height: rect.height }
      : containerSize;
  }, [containerSize]);

  useEffect(() => {
    const onResize = () => {
      setViewport(getViewport());
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!containerEl || typeof ResizeObserver === 'undefined') return undefined;
    const syncRect = () => {
      const rect = containerEl.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setContainerSize({ width: rect.width, height: rect.height });
      }
    };
    syncRect();
    const observer = new ResizeObserver(syncRect);
    observer.observe(containerEl);
    return () => observer.disconnect();
  }, [containerEl]);

  const resolveDefault = useCallback(
    (size: ElementDimensions, vp: ViewportSize) =>
      onResolveDefaultPosition
        ? onResolveDefaultPosition(size, vp)
        : getDefaultToolbarPosition(size, vp),
    [onResolveDefaultPosition],
  );

  const rawPos = storedPosition ?? initialPosition;
  const position: ToolbarPosition | null = rawPos
    ? clampToolbarPosition(rawPos, containerSize, viewport)
    : null;

  const lockPosition = useCallback((pos: ToolbarPosition) => {
    setStoredPosition(pos);
  }, []);

  const clearPosition = useCallback(() => {
    setStoredPosition(null);
    setAnnouncement(`${label} position reset`);
  }, [label]);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      const control = target?.closest('button, input, select, textarea, a');
      if (control && control !== e.currentTarget && !control.hasAttribute('data-drag-handle')) {
        return;
      }

      const size = measureSize();
      const vp = getViewport();
      const current = rawPos ? clampToolbarPosition(rawPos, size, vp) : resolveDefault(size, vp);

      dragStateRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originX: current.x,
        originY: current.y,
        size,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    [measureSize, rawPos, resolveDefault],
  );

  const onPointerMove = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const active = dragStateRef.current;
    if (!active || active.pointerId !== e.pointerId) return;
    setStoredPosition(computeDraggedPosition(active, e.clientX, e.clientY));
  }, []);

  const onPointerUpOrCancel = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const active = dragStateRef.current;
      if (!active || active.pointerId !== e.pointerId) return;
      dragStateRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }

      const finalPos = computeDraggedPosition(active, e.clientX, e.clientY);
      setStoredPosition(finalPos);
      setAnnouncement(`${label} repositioned`);
      void onCommitPosition(finalPos);
    },
    [label, onCommitPosition],
  );

  const onHandleKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLElement>) => {
      let dx = 0;
      let dy = 0;
      let dirLabel: string;
      switch (e.key) {
        case 'ArrowLeft':
          dx = -KEYBOARD_STEP_PX;
          dirLabel = 'left';
          break;
        case 'ArrowRight':
          dx = KEYBOARD_STEP_PX;
          dirLabel = 'right';
          break;
        case 'ArrowUp':
          dy = -KEYBOARD_STEP_PX;
          dirLabel = 'up';
          break;
        case 'ArrowDown':
          dy = KEYBOARD_STEP_PX;
          dirLabel = 'down';
          break;
        default:
          return;
      }
      e.preventDefault();
      e.stopPropagation();
      const size = measureSize();
      const vp = getViewport();
      const current = rawPos ? clampToolbarPosition(rawPos, size, vp) : resolveDefault(size, vp);
      const next = clampToolbarPosition({ x: current.x + dx, y: current.y + dy }, size, vp);
      setStoredPosition(next);
      setAnnouncement(`${label} moved ${dirLabel}`);
      void onCommitPosition(next);
    },
    [label, measureSize, onCommitPosition, rawPos, resolveDefault],
  );

  const resetPosition = useCallback(() => {
    const size = measureSize();
    const centered = resolveDefault(size, getViewport());
    setStoredPosition(centered);
    setAnnouncement(`${label} position reset`);
    return centered;
  }, [label, measureSize, resolveDefault]);

  return {
    containerRef,
    containerSize,
    viewport,
    position,
    announcement,
    dragHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerUpOrCancel,
      onPointerCancel: onPointerUpOrCancel,
    },
    onHandleKeyDown,
    lockPosition,
    clearPosition,
    resetPosition,
  };
}
