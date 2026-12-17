import type {
  EditHistoryStatus,
  EditableElementSnapshot,
  ElementInspection,
  ValidationResult,
} from '@wis/shared-types';
import {
  BookOpen,
  ChevronRight,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { generateSectionRecreationPrompt } from '../../../design-system-engine/index.js';
import {
  detectElementVocabulary,
  translatePlainEnglishToPrompt,
} from '../../../semantic-vocabulary/index.js';
import { getStudioTokens } from '../../styles/tokens.js';
import { copyText } from '../../utils/clipboard.js';
import { EditHistoryBar } from './EditHistoryBar.js';
import { VisualEditorPanel } from './VisualEditorPanel.js';

export type InspectTab = 'overview' | 'computed' | 'declared' | 'edit';

interface InspectPanelProps {
  readonly inspection: ElementInspection | null;
  readonly editableSnapshot: EditableElementSnapshot | null;
  readonly historyStatus: EditHistoryStatus;
  readonly activeTab: InspectTab;
  readonly isPicking: boolean;
  readonly isDark: boolean;
  readonly onTabChange: (tab: InspectTab) => void;
  readonly onTogglePicker: () => void;
  readonly onSelectNode: (nodeId: string) => void;
  readonly onToggleHide: (nodeId: string) => void;
  readonly onRestoreHidden: () => void;
  readonly onApplyStyle: (
    property: string,
    rawValue: string,
    groupKey?: string,
  ) => ValidationResult;
  readonly onResetStyleProperty: (property: string) => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onResetElement: () => void;
  readonly onResetPage: () => void;
  readonly onGenerateEffectBrief?: () => void;
}

export function InspectPanel({
  inspection,
  editableSnapshot,
  historyStatus,
  activeTab,
  isPicking,
  isDark,
  onTabChange,
  onTogglePicker,
  onSelectNode,
  onToggleHide,
  onRestoreHidden,
  onApplyStyle,
  onResetStyleProperty,
  onUndo,
  onRedo,
  onResetElement,
  onResetPage,
  onGenerateEffectBrief,
}: InspectPanelProps) {
  const [cssFilter, setCssFilter] = useState('');
  const [intentQuery, setIntentQuery] = useState('');
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const detectedTerms = useMemo(
    () => (inspection ? detectElementVocabulary(inspection) : []),
    [inspection],
  );

  const intentTranslation = useMemo(() => {
    if (!inspection || !intentQuery.trim()) return null;
    return translatePlainEnglishToPrompt(intentQuery, {
      selector: inspection.selector,
      measuredSize: `${Math.round(inspection.rect.width)}×${Math.round(inspection.rect.height)}px`,
    });
  }, [inspection, intentQuery]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const tokens = getStudioTokens(isDark);
  const muted = tokens.textMuted;
  const btn = tokens.btn;

  const notifyCopy = async (label: string, value: string) => {
    const ok = await copyText(value, panelRef.current?.getRootNode());
    if (ok) {
      setCopiedLabel(label);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopiedLabel(null), 1500);
    }
  };

  return (
    <div
      ref={panelRef}
      data-testid="wis-panel-inspect"
      className="flex min-h-0 flex-1 flex-col gap-2 text-[11px]"
    >
      {/* Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="wis-inspect-pick-btn"
            onClick={onTogglePicker}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium transition ${
              isPicking ? tokens.pillActive : btn
            }`}
          >
            <Crosshair className="h-3 w-3" aria-hidden="true" />
            {isPicking ? 'Picking (Esc to stop)' : 'Pick Element'}
          </button>

          {inspection && (
            <button
              type="button"
              data-testid="wis-inspect-hide-btn"
              onClick={() => onToggleHide(inspection.nodeId)}
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] ${btn}`}
            >
              {inspection.isHidden ? (
                <>
                  <Eye className="h-3 w-3" aria-hidden="true" /> Show
                </>
              ) : (
                <>
                  <EyeOff className="h-3 w-3" aria-hidden="true" /> Hide
                </>
              )}
            </button>
          )}

          <button
            type="button"
            data-testid="wis-inspect-restore-btn"
            onClick={onRestoreHidden}
            title="Restore all hidden elements"
            className={`inline-flex items-center gap-1 rounded border px-1.5 py-1 text-[10px] ${btn}`}
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
          </button>

          {inspection && onGenerateEffectBrief && (
            <button
              type="button"
              data-testid="wis-inspect-recreate-effect"
              onClick={onGenerateEffectBrief}
              title="Generate Antigravity Recreate Effect Brief & Prompt"
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[10px] font-medium ${tokens.btnPrimary}`}
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              <span>Recreate Effect</span>
            </button>
          )}
        </div>

        {copiedLabel && (
          <span data-testid="wis-copied-badge" className="text-[10px] font-medium text-emerald-400">
            Copied {copiedLabel}
          </span>
        )}
      </div>

      {!inspection ? (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          {activeTab === 'edit' && (
            <EditHistoryBar
              status={historyStatus}
              isDark={isDark}
              selectedNodeId={null}
              selectedElementModifiedCount={0}
              onUndo={onUndo}
              onRedo={onRedo}
              onResetElement={onResetElement}
              onResetPage={onResetPage}
            />
          )}
          <p className={`text-[11px] ${muted}`}>
            {activeTab === 'edit'
              ? 'Hover any page element and click to edit its colors, typography, spacing, border, shadow, and opacity.'
              : 'Hover any page element and click to inspect its DOM hierarchy, box model, computed CSS, and matched stylesheet rules.'}{' '}
            Press <kbd className="font-mono">Esc</kbd> to exit picker.
          </p>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          {/* Breadcrumbs */}
          <div
            data-testid="wis-inspect-breadcrumbs"
            className="flex flex-wrap items-center gap-0.5 font-mono text-[10px]"
          >
            {inspection.breadcrumbs.map((crumb, idx) => (
              <span key={crumb.nodeId} className="inline-flex items-center">
                {idx > 0 && <ChevronRight className="h-2.5 w-2.5 opacity-50" aria-hidden="true" />}
                <button
                  type="button"
                  onClick={() => onSelectNode(crumb.nodeId)}
                  className={`rounded px-1 py-0.5 hover:bg-violet-500/20 ${
                    crumb.nodeId === inspection.nodeId ? 'font-semibold text-violet-400' : muted
                  }`}
                >
                  {crumb.label}
                </button>
              </span>
            ))}
          </div>

          {/* Summary & Copy Controls */}
          <div className="flex flex-wrap items-center justify-between gap-1 border-y border-zinc-700/40 py-1.5">
            <div className="min-w-0 font-mono text-[10px]">
              <span className="font-semibold text-violet-400">&lt;{inspection.tagName}&gt;</span>
              {inspection.elementId && (
                <span className="ml-1 text-amber-400">#{inspection.elementId}</span>
              )}
              {inspection.classes.length > 0 && (
                <span className={`ml-1 ${muted}`}>.{inspection.classes.slice(0, 3).join('.')}</span>
              )}
              <span className={`ml-2 ${muted}`}>
                {Math.round(inspection.rect.width)}×{Math.round(inspection.rect.height)}px
              </span>
            </div>

            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                data-testid="wis-inspect-recreate-section"
                onClick={() =>
                  void notifyCopy(
                    'Section Prompt',
                    generateSectionRecreationPrompt(
                      inspection,
                      typeof document !== 'undefined' ? document : undefined,
                    ),
                  )
                }
                title="Copy a focused AI prompt to recreate just this selected section"
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[9.5px] font-semibold ${tokens.btnPrimary}`}
              >
                <Sparkles className="h-2.5 w-2.5" aria-hidden="true" /> Recreate Section
              </button>
              <button
                type="button"
                data-testid="wis-copy-selector"
                onClick={() => void notifyCopy('selector', inspection.selector)}
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] ${btn}`}
              >
                <Copy className="h-2.5 w-2.5" aria-hidden="true" /> Selector
              </button>
              <button
                type="button"
                data-testid="wis-copy-xpath"
                onClick={() => void notifyCopy('XPath', inspection.xpath)}
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] ${btn}`}
              >
                <Copy className="h-2.5 w-2.5" aria-hidden="true" /> XPath
              </button>
              <button
                type="button"
                data-testid="wis-copy-html"
                onClick={() => void notifyCopy('outerHTML', inspection.outerHTML)}
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] ${btn}`}
              >
                <Copy className="h-2.5 w-2.5" aria-hidden="true" /> HTML
              </button>
              <button
                type="button"
                data-testid="wis-copy-computed"
                onClick={() =>
                  void notifyCopy(
                    'Computed CSS',
                    Object.entries({
                      ...inspection.css.layout,
                      ...inspection.css.box,
                      ...inspection.css.visual,
                      ...inspection.css.flexGrid,
                      ...inspection.css.motion,
                    })
                      .map(([k, v]) => `${k}: ${v};`)
                      .join('\n'),
                  )
                }
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] ${btn}`}
              >
                <Copy className="h-2.5 w-2.5" aria-hidden="true" /> CSS
              </button>
            </div>
          </div>

          {/* Sub-tabs */}
          <div className="flex flex-wrap gap-1">
            {(
              [
                ['overview', 'DOM & Box'],
                ['computed', 'Computed CSS'],
                ['declared', `Declared (${inspection.css.declaredRules.length})`],
                [
                  'edit',
                  editableSnapshot && editableSnapshot.modifiedStyleCount > 0
                    ? `Visual Edit (${editableSnapshot.modifiedStyleCount})`
                    : 'Visual Edit',
                ],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                data-testid={`wis-inspect-tab-${id}`}
                onClick={() => onTabChange(id)}
                className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                  activeTab === id ? tokens.pillActive : btn
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Tab Content */}
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
            {inspection.limitations.length > 0 && (
              <div
                data-testid="wis-inspect-limitations"
                className={`rounded border px-2 py-1 text-[10px] ${tokens.bannerWarning}`}
              >
                {inspection.limitations.join(' ')}
              </div>
            )}

            {activeTab === 'overview' && (
              <div className="space-y-2">
                {/* Box Model summary */}
                <div className="rounded border border-zinc-700/50 p-2 font-mono text-[10px]">
                  <div className="mb-1 flex justify-between">
                    <span className={muted}>Box Model ({inspection.boxModel.boxSizing})</span>
                    <span>
                      {Math.round(inspection.boxModel.content.width)}×
                      {Math.round(inspection.boxModel.content.height)} content
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1 text-[9.5px]">
                    <div>
                      margin: {inspection.boxModel.margin.top}/{inspection.boxModel.margin.right}/
                      {inspection.boxModel.margin.bottom}/{inspection.boxModel.margin.left}
                    </div>
                    <div>
                      border: {inspection.boxModel.border.top}/{inspection.boxModel.border.right}/
                      {inspection.boxModel.border.bottom}/{inspection.boxModel.border.left}
                    </div>
                    <div>
                      padding: {inspection.boxModel.padding.top}/{inspection.boxModel.padding.right}
                      /{inspection.boxModel.padding.bottom}/{inspection.boxModel.padding.left}
                    </div>
                  </div>
                </div>

                {/* Detected UI Vocabulary Pills (Click to copy precision prompt) */}
                {detectedTerms.length > 0 && (
                  <div
                    data-testid="wis-inspect-vocab"
                    className={`space-y-1.5 rounded-lg border p-2 ${
                      isDark ? 'border-white/10 bg-zinc-900/50' : 'border-zinc-200 bg-zinc-50'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="inline-flex items-center gap-1 font-semibold">
                        <BookOpen className="h-3 w-3 text-violet-400" aria-hidden="true" />
                        UI Vocabulary
                      </span>
                      <span className={muted}>Click pill to copy prompt</span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {detectedTerms.map((item) => (
                        <button
                          key={item.entry.id}
                          type="button"
                          data-testid={`wis-vocab-pill-${item.entry.id}`}
                          title={`${item.entry.definition}\nEvidence: ${item.evidence}\nClick to copy AI prompt`}
                          onClick={() => void notifyCopy(item.entry.term, item.prompt)}
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9.5px] font-medium transition ${
                            item.severity === 'hint'
                              ? 'border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                              : isDark
                                ? 'border-violet-500/35 bg-violet-500/15 text-violet-200 hover:bg-violet-500/25'
                                : 'border-violet-300 bg-violet-50 text-violet-700 hover:bg-violet-100'
                          }`}
                        >
                          <span>{item.entry.term}</span>
                          <Copy className="h-2.5 w-2.5 opacity-70" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Plain-English to Pro Prompt Translator */}
                <div
                  data-testid="wis-inspect-prompt-translator"
                  className={`space-y-1.5 rounded-lg border p-2 ${
                    isDark ? 'border-white/10 bg-zinc-900/40' : 'border-zinc-200 bg-zinc-50'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <Sparkles className="h-3 w-3 text-violet-400" aria-hidden="true" />
                      Prompt Translator
                    </span>
                    <span className={muted}>Plain English → UI Term</span>
                  </div>
                  <input
                    type="text"
                    data-testid="wis-inspect-intent-input"
                    value={intentQuery}
                    onChange={(e) => setIntentQuery(e.target.value)}
                    placeholder='e.g. "easier to click", "make it glow", "less flat"'
                    className={`w-full rounded-md border px-2 py-1 text-[10.5px] outline-none ${tokens.input}`}
                  />
                  {intentTranslation && (
                    <div className="space-y-1.5 pt-0.5">
                      {intentTranslation.matches.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {intentTranslation.matches.slice(0, 3).map((m) => (
                            <span
                              key={m.entry.id}
                              className={`rounded-full px-1.5 py-0.5 text-[9px] font-medium ${tokens.badgeAccent}`}
                            >
                              {m.entry.term}
                            </span>
                          ))}
                        </div>
                      )}
                      <div
                        data-testid="wis-inspect-translated-prompt"
                        className={`rounded border p-1.5 font-mono text-[9.5px] leading-relaxed ${tokens.cardSurface}`}
                      >
                        {intentTranslation.proPrompt}
                      </div>
                      <button
                        type="button"
                        data-testid="wis-inspect-copy-translated"
                        onClick={() => void notifyCopy('Pro Prompt', intentTranslation.proPrompt)}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[9.5px] font-semibold ${tokens.btnPrimary}`}
                      >
                        <Copy className="h-2.5 w-2.5" aria-hidden="true" /> Copy Pro Prompt
                      </button>
                    </div>
                  )}
                </div>

                {/* Parent & Children navigation */}
                <div className="space-y-1">
                  {inspection.parent && (
                    <div className="flex items-center gap-1 text-[10px]">
                      <span className={muted}>Parent:</span>
                      <button
                        type="button"
                        onClick={() => onSelectNode(inspection.parent!.nodeId)}
                        className="rounded border border-zinc-700/60 px-1.5 py-0.5 font-mono hover:border-violet-500"
                      >
                        {inspection.parent.label}
                      </button>
                    </div>
                  )}
                  {inspection.children.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 text-[10px]">
                      <span className={muted}>Children ({inspection.children.length}):</span>
                      {inspection.children.slice(0, 12).map((child) => (
                        <button
                          key={child.nodeId}
                          type="button"
                          onClick={() => onSelectNode(child.nodeId)}
                          className="rounded border border-zinc-700/60 px-1.5 py-0.5 font-mono hover:border-violet-500"
                        >
                          {child.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <pre className="max-h-24 overflow-auto rounded border border-zinc-700/50 p-1.5 font-mono text-[9.5px] whitespace-pre-wrap break-all">
                  {inspection.outerHTMLPreview}
                </pre>
              </div>
            )}

            {activeTab === 'computed' && (
              <div className="space-y-1.5">
                <input
                  type="text"
                  value={cssFilter}
                  onChange={(e) => setCssFilter(e.target.value)}
                  placeholder="Filter CSS property..."
                  className={`w-full rounded border px-2 py-1 text-[10px] outline-none ${
                    isDark
                      ? 'border-zinc-700 bg-zinc-950 text-zinc-100'
                      : 'border-zinc-300 bg-white text-zinc-900'
                  }`}
                />
                {(
                  [
                    ['Layout & Positioning', inspection.css.layout],
                    ['Dimensions, Margin, Padding & Border', inspection.css.box],
                    ['Background, Shadow, Opacity & Transform', inspection.css.visual],
                    ['Flexbox & Grid', inspection.css.flexGrid],
                    ['Transition & Animation', inspection.css.motion],
                  ] as const
                ).map(([groupTitle, map]) => {
                  const entries = Object.entries(map).filter(([k, v]) => {
                    const q = cssFilter.trim().toLowerCase();
                    return !q || k.includes(q) || v.toLowerCase().includes(q);
                  });
                  if (entries.length === 0) return null;
                  return (
                    <div key={groupTitle} className="rounded border border-zinc-700/40 p-1.5">
                      <div className="mb-1 text-[9.5px] font-semibold uppercase tracking-wide text-violet-400">
                        {groupTitle}
                      </div>
                      <div className="space-y-0.5 font-mono text-[10px]">
                        {entries.map(([prop, val]) => (
                          <div key={prop} className="flex items-center justify-between gap-2">
                            <span className={muted}>{prop}</span>
                            <button
                              type="button"
                              title="Copy CSS declaration"
                              onClick={() => void notifyCopy(prop, `${prop}: ${val};`)}
                              className="truncate text-right hover:text-violet-400"
                            >
                              {val}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {activeTab === 'declared' && (
              <div className="space-y-1.5">
                {inspection.css.declaredRules.length === 0 ? (
                  <p className={muted}>No accessible declared rules matched this element.</p>
                ) : (
                  inspection.css.declaredRules.map((rule, idx) => (
                    <div
                      key={`${rule.selector}-${idx}`}
                      className="rounded border border-zinc-700/40 p-1.5"
                    >
                      <div className="mb-1 flex items-center justify-between gap-2 text-[9.5px]">
                        <span className="font-mono font-semibold text-violet-400">
                          {rule.selector}
                        </span>
                        <span className={muted}>
                          {rule.origin === 'inline' ? 'inline' : rule.source}
                        </span>
                      </div>
                      <div className="space-y-0.5 font-mono text-[10px]">
                        {Object.entries(rule.declarations).map(([prop, val]) => (
                          <div key={prop} className="flex justify-between gap-2">
                            <span className={muted}>{prop}:</span>
                            <button
                              type="button"
                              onClick={() => void notifyCopy(prop, `${prop}: ${val};`)}
                              className="truncate hover:text-violet-400"
                            >
                              {val};
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
            {activeTab === 'edit' && editableSnapshot && (
              <VisualEditorPanel
                key={editableSnapshot.nodeId}
                snapshot={editableSnapshot}
                historyStatus={historyStatus}
                isDark={isDark}
                onApplyStyle={onApplyStyle}
                onResetProperty={onResetStyleProperty}
                onUndo={onUndo}
                onRedo={onRedo}
                onResetElement={onResetElement}
                onResetPage={onResetPage}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
