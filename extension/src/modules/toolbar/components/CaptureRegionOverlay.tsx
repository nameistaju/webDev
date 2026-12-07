import type { CaptureRegionRect } from '@wis/shared-types';
import { useCallback, useEffect, useState, type PointerEvent as ReactPointerEvent } from 'react';

interface CaptureRegionOverlayProps {
  readonly isDark: boolean;
  readonly onSelectRegion: (rect: CaptureRegionRect) => void;
  readonly onCancel: () => void;
}

export function CaptureRegionOverlay({
  isDark,
  onSelectRegion,
  onCancel,
}: CaptureRegionOverlayProps) {
  const [startPoint, setStartPoint] = useState<{ x: number; y: number } | null>(null);
  const [currentPoint, setCurrentPoint] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onCancel]);

  const computeRect = useCallback((): CaptureRegionRect | null => {
    if (!startPoint || !currentPoint) return null;
    const x = Math.round(Math.min(startPoint.x, currentPoint.x));
    const y = Math.round(Math.min(startPoint.y, currentPoint.y));
    const width = Math.round(Math.abs(currentPoint.x - startPoint.x));
    const height = Math.round(Math.abs(currentPoint.y - startPoint.y));
    return { x, y, width, height };
  }, [currentPoint, startPoint]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const pt = { x: event.clientX, y: event.clientY };
    setStartPoint(pt);
    setCurrentPoint(pt);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!startPoint) return;
    setCurrentPoint({ x: event.clientX, y: event.clientY });
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!startPoint) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const finalRect = computeRect();
    setStartPoint(null);
    setCurrentPoint(null);
    if (finalRect && finalRect.width >= 12 && finalRect.height >= 12) {
      onSelectRegion(finalRect);
    }
  };

  const rect = computeRect();

  return (
    <div
      data-testid="wis-capture-region-overlay"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      className="pointer-events-auto fixed inset-0 z-50 cursor-crosshair bg-black/35 select-none"
    >
      <div
        className={`pointer-events-auto fixed top-4 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-lg border px-3 py-1.5 text-xs shadow-xl ${
          isDark
            ? 'border-zinc-700 bg-zinc-950/95 text-zinc-100'
            : 'border-zinc-300 bg-white/95 text-zinc-900'
        }`}
      >
        <span className="font-medium">Drag to select capture region</span>
        <span className="font-mono text-[11px] text-violet-400">
          {rect ? `${rect.width} × ${rect.height} px` : 'Min 12 × 12 px'}
        </span>
        <button
          type="button"
          data-testid="wis-capture-region-cancel"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onCancel();
          }}
          className="rounded border border-zinc-600/60 px-2 py-0.5 text-[11px] font-medium hover:bg-zinc-800/40"
        >
          Cancel (Esc)
        </button>
      </div>

      {rect && rect.width > 0 && rect.height > 0 && (
        <div
          data-testid="wis-capture-region-box"
          style={{
            left: `${rect.x}px`,
            top: `${rect.y}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
          }}
          className="pointer-events-none fixed border-2 border-violet-400 bg-violet-500/12 shadow-[0_0_0_9999px_rgba(0,0,0,0.28)]"
        />
      )}
    </div>
  );
}
