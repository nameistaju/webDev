import type { HoverHighlightState, LayoutContainerInfo, RectBox } from '@wis/shared-types';
import { useEffect, useState } from 'react';
import type { InspectionServicePort, OverlayState } from '../../inspection-engine/index.js';

interface InspectionOverlayProps {
  readonly service: InspectionServicePort;
}

function BoxHighlight({
  highlight,
  variant,
}: {
  readonly highlight: HoverHighlightState;
  readonly variant: 'hover' | 'selected';
}) {
  if (!highlight.rect || highlight.rect.width <= 0 || highlight.rect.height <= 0) {
    return null;
  }
  const { rect, boxModel, label, inShadowDom, inIframe } = highlight;
  const isSelected = variant === 'selected';
  const borderColor = isSelected ? '#a855f7' : '#38bdf8';
  const fillBg = isSelected ? 'rgba(168, 85, 247, 0.08)' : 'rgba(56, 189, 248, 0.08)';

  const badgeTop = rect.y > 24 ? rect.y - 22 : rect.y + rect.height + 4;
  const badgeLeft = Math.max(4, Math.min(rect.x, window.innerWidth - 260));

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1, pointerEvents: 'none' }}>
      {/* Margin overlay */}
      {boxModel &&
        (boxModel.margin.top > 0 ||
          boxModel.margin.right > 0 ||
          boxModel.margin.bottom > 0 ||
          boxModel.margin.left > 0) && (
          <div
            style={{
              position: 'fixed',
              left: `${rect.x - boxModel.margin.left}px`,
              top: `${rect.y - boxModel.margin.top}px`,
              width: `${rect.width + boxModel.margin.left + boxModel.margin.right}px`,
              height: `${rect.height + boxModel.margin.top + boxModel.margin.bottom}px`,
              borderTop: `${boxModel.margin.top}px solid rgba(251, 146, 60, 0.22)`,
              borderRight: `${boxModel.margin.right}px solid rgba(251, 146, 60, 0.22)`,
              borderBottom: `${boxModel.margin.bottom}px solid rgba(251, 146, 60, 0.22)`,
              borderLeft: `${boxModel.margin.left}px solid rgba(251, 146, 60, 0.22)`,
              pointerEvents: 'none',
            }}
          />
        )}

      {/* Element box + padding */}
      <div
        data-testid={`wis-overlay-${variant}`}
        style={{
          position: 'fixed',
          left: `${rect.x}px`,
          top: `${rect.y}px`,
          width: `${rect.width}px`,
          height: `${rect.height}px`,
          backgroundColor: fillBg,
          outline: `2px ${isSelected ? 'solid' : 'dashed'} ${borderColor}`,
          outlineOffset: '-1px',
          pointerEvents: 'none',
          boxSizing: 'border-box',
          borderTop: boxModel ? `${boxModel.padding.top}px solid rgba(52, 211, 153, 0.2)` : '0',
          borderRight: boxModel ? `${boxModel.padding.right}px solid rgba(52, 211, 153, 0.2)` : '0',
          borderBottom: boxModel
            ? `${boxModel.padding.bottom}px solid rgba(52, 211, 153, 0.2)`
            : '0',
          borderLeft: boxModel ? `${boxModel.padding.left}px solid rgba(52, 211, 153, 0.2)` : '0',
        }}
      />

      {/* Dimension & selector pill */}
      <div
        style={{
          position: 'fixed',
          left: `${badgeLeft}px`,
          top: `${badgeTop}px`,
          backgroundColor: isSelected ? '#581c87' : '#0f172a',
          color: '#f8fafc',
          border: `1px solid ${borderColor}`,
          borderRadius: '5px',
          padding: '2px 6px',
          fontSize: '10px',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          whiteSpace: 'nowrap',
          maxWidth: '256px',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          pointerEvents: 'none',
        }}
      >
        {label} · {Math.round(rect.width)}×{Math.round(rect.height)}
        {inShadowDom ? ' [shadow]' : ''}
        {inIframe ? ' [iframe]' : ''}
      </div>
    </div>
  );
}

function LayoutContainerOverlay({ container }: { readonly container: LayoutContainerInfo }) {
  const isGrid = container.kind === 'grid';
  const stroke = isGrid ? '#a855f7' : '#06b6d4';
  const fill = isGrid ? 'rgba(168, 85, 247, 0.08)' : 'rgba(6, 182, 212, 0.08)';
  const { rect } = container;

  return (
    <div
      data-testid="wis-overlay-layout"
      style={{ position: 'fixed', inset: 0, pointerEvents: 'none' }}
    >
      <div
        style={{
          position: 'fixed',
          left: `${rect.x}px`,
          top: `${rect.y}px`,
          width: `${rect.width}px`,
          height: `${rect.height}px`,
          border: `2px dashed ${stroke}`,
          backgroundColor: fill,
          pointerEvents: 'none',
        }}
      />
      {container.childRects.map((child: RectBox, idx: number) => (
        <div
          key={`${container.nodeId}-c-${idx}`}
          style={{
            position: 'fixed',
            left: `${child.x}px`,
            top: `${child.y}px`,
            width: `${child.width}px`,
            height: `${child.height}px`,
            border: `1px dotted ${stroke}`,
            pointerEvents: 'none',
          }}
        />
      ))}
      <div
        style={{
          position: 'fixed',
          left: `${Math.max(4, rect.x)}px`,
          top: `${rect.y > 22 ? rect.y - 20 : rect.y + 4}px`,
          backgroundColor: isGrid ? '#6b21a8' : '#155e75',
          color: '#ffffff',
          borderRadius: '4px',
          padding: '1px 6px',
          fontSize: '10px',
          fontFamily: 'ui-monospace, monospace',
          pointerEvents: 'none',
        }}
      >
        {container.kind.toUpperCase()} · {container.direction} · gap {container.rowGap}/
        {container.columnGap}
      </div>
    </div>
  );
}

export function InspectionOverlay({ service }: InspectionOverlayProps) {
  const [overlay, setOverlay] = useState<OverlayState>({
    hover: null,
    selected: null,
    measurement: null,
    activeLayoutContainer: null,
    allLayoutContainers: [],
  });

  useEffect(() => {
    return service.subscribeOverlay(setOverlay);
  }, [service]);

  const { hover, selected, measurement, activeLayoutContainer, allLayoutContainers } = overlay;

  const measurePrimary = measurement?.primary;
  const measureTarget = measurement?.target;
  const dist = measurement?.distance;

  return (
    <div
      data-testid="wis-inspection-overlay"
      style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 1 }}
    >
      {allLayoutContainers.map((c) => (
        <LayoutContainerOverlay key={c.nodeId} container={c} />
      ))}
      {activeLayoutContainer && <LayoutContainerOverlay container={activeLayoutContainer} />}

      {selected && <BoxHighlight highlight={selected} variant="selected" />}
      {hover && hover.nodeId !== selected?.nodeId && (
        <BoxHighlight highlight={hover} variant="hover" />
      )}

      {measurePrimary && (
        <div
          data-testid="wis-overlay-measure-primary"
          style={{
            position: 'fixed',
            left: `${measurePrimary.rect.x}px`,
            top: `${measurePrimary.rect.y}px`,
            width: `${measurePrimary.rect.width}px`,
            height: `${measurePrimary.rect.height}px`,
            border: '2px solid #8b5cf6',
            backgroundColor: 'rgba(139, 92, 246, 0.1)',
            pointerEvents: 'none',
          }}
        />
      )}

      {measureTarget && (
        <div
          data-testid="wis-overlay-measure-target"
          style={{
            position: 'fixed',
            left: `${measureTarget.rect.x}px`,
            top: `${measureTarget.rect.y}px`,
            width: `${measureTarget.rect.width}px`,
            height: `${measureTarget.rect.height}px`,
            border: '2px dashed #06b6d4',
            backgroundColor: 'rgba(6, 182, 212, 0.1)',
            pointerEvents: 'none',
          }}
        />
      )}

      {measurePrimary && measureTarget && dist && (
        <svg
          width="100%"
          height="100%"
          style={{ position: 'fixed', inset: 0, pointerEvents: 'none' }}
        >
          <line
            x1={measurePrimary.rect.x + measurePrimary.rect.width / 2}
            y1={measurePrimary.rect.y + measurePrimary.rect.height / 2}
            x2={measureTarget.rect.x + measureTarget.rect.width / 2}
            y2={measureTarget.rect.y + measureTarget.rect.height / 2}
            stroke="#f43f5e"
            strokeWidth="1.5"
            strokeDasharray="4 3"
          />
        </svg>
      )}
    </div>
  );
}
