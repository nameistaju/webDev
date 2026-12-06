import type { ElementDimensions, ToolbarPosition, ViewportSize } from '@wis/shared-types';
import { clampToolbarPosition, getDefaultToolbarPosition } from '@wis/shared-utils';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';

interface UseDragOptions {
  readonly initialPosition: ToolbarPosition | null;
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

const FALLBACK_SIZE: ElementDimensions = { width: 508, height: 168 };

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

export function useDrag({ initialPosition, onCommitPosition }: UseDragOptions) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState<ViewportSize>(() => getViewport());
  const [containerSize, setContainerSize] = useState<ElementDimensions>(FALLBACK_SIZE);
  const [storedPosition, setStoredPosition] = useState<ToolbarPosition | null>(
    () => initialPosition,
  );
  const dragStateRef = useRef<ActiveDrag | null>(null);

  const measureSize = useCallback((): ElementDimensions => {
    const rect = containerRef.current?.getBoundingClientRect();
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
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setContainerSize({ width: rect.width, height: rect.height });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const rawPos = storedPosition ?? initialPosition;
  const position: ToolbarPosition | null = rawPos
    ? clampToolbarPosition(rawPos, containerSize, viewport)
    : null;

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, input, select, a')) return;

      const size = measureSize();
      const vp = getViewport();
      const current = rawPos
        ? clampToolbarPosition(rawPos, size, vp)
        : getDefaultToolbarPosition(size, vp);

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
    [measureSize, rawPos],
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
      void onCommitPosition(finalPos);
    },
    [onCommitPosition],
  );

  const resetPosition = useCallback(() => {
    const size = measureSize();
    const centered = getDefaultToolbarPosition(size, getViewport());
    setStoredPosition(centered);
    return centered;
  }, [measureSize]);

  return {
    containerRef,
    position,
    dragHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerUpOrCancel,
      onPointerCancel: onPointerUpOrCancel,
    },
    resetPosition,
  };
}
