import type {
  SwapFontAvailabilityStatus,
  SwapFontCandidate,
  SwapFontDetectionResult,
  SwapFontTargetScope,
  ValidationResult,
} from '@wis/shared-types';
import { isExtensionOwnElement, type DomNodeRegistry } from '../dom-engine/index.js';
import type { EditManagerPort } from '../editing-engine/index.js';

const SYSTEM_FONT_CANDIDATES: ReadonlyArray<{
  readonly family: string;
  readonly cssValue: string;
  readonly weights: readonly string[];
}> = [
  {
    family: 'System UI (Sans)',
    cssValue: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    weights: ['400', '500', '600', '700'],
  },
  {
    family: 'Segoe UI',
    cssValue: '"Segoe UI", system-ui, sans-serif',
    weights: ['400', '600', '700'],
  },
  {
    family: 'Inter / Clean Sans Fallback',
    cssValue: '"Inter", system-ui, -apple-system, sans-serif',
    weights: ['400', '500', '600', '700'],
  },
  {
    family: 'Georgia (Editorial Serif)',
    cssValue: 'Georgia, Cambria, "Times New Roman", serif',
    weights: ['400', '700'],
  },
  {
    family: 'Times New Roman',
    cssValue: '"Times New Roman", Times, serif',
    weights: ['400', '700'],
  },
  {
    family: 'Consolas / UI Monospace',
    cssValue: 'ui-monospace, Consolas, "Cascadia Code", monospace',
    weights: ['400', '600'],
  },
  {
    family: 'Arial / Helvetica',
    cssValue: 'Arial, Helvetica, sans-serif',
    weights: ['400', '700'],
  },
];

function stripQuotes(name: string): string {
  return name.trim().replace(/^["']+|["']+$/g, '');
}

export function checkFontAvailability(
  doc: Document,
  primaryFamily: string,
  source: 'page-font' | 'system-font' | 'custom-input',
): { readonly status: SwapFontAvailabilityStatus; readonly note: string } {
  const clean = stripQuotes(primaryFamily.split(',')[0] ?? primaryFamily);
  if (!clean) {
    return { status: 'unavailable', note: 'Empty font family name.' };
  }

  const genericFamilies = new Set([
    'serif',
    'sans-serif',
    'monospace',
    'cursive',
    'fantasy',
    'system-ui',
    'ui-sans-serif',
    'ui-serif',
    'ui-monospace',
  ]);
  if (genericFamilies.has(clean.toLowerCase())) {
    return { status: 'system-available', note: 'Built-in browser generic font family.' };
  }

  // Check FontFaceSet when available in browser
  const fontSet = doc.fonts;
  if (fontSet) {
    let matchedFaceStatus: string | null = null;
    try {
      fontSet.forEach((face) => {
        if (stripQuotes(face.family).toLowerCase() === clean.toLowerCase()) {
          if (face.status === 'loaded') matchedFaceStatus = 'loaded';
          else if (!matchedFaceStatus) matchedFaceStatus = face.status;
        }
      });
    } catch {
      // jsdom or restricted FontFaceSet
    }
    if (matchedFaceStatus === 'loaded') {
      return { status: 'loaded', note: 'Confirmed loaded in document.fonts.' };
    }
    if (typeof fontSet.check === 'function') {
      try {
        const checked = fontSet.check(`16px "${clean}"`);
        if (checked) {
          return {
            status: source === 'page-font' ? 'loaded' : 'system-available',
            note:
              source === 'page-font'
                ? 'Verified available via document.fonts.check().'
                : 'Available locally via browser font check.',
          };
        }
        return {
          status: source === 'page-font' ? 'declared-unconfirmed' : 'unavailable',
          note:
            source === 'page-font'
              ? 'Declared in page CSS, but not currently loaded in document.fonts.'
              : 'Font is not installed or not loaded on this page; browser will fall back.',
        };
      } catch {
        // Fall through
      }
    }
  }

  if (source === 'system-font') {
    return {
      status: 'system-available',
      note: 'Standard OS system stack (availability depends on host OS fonts).',
    };
  }
  return {
    status: source === 'page-font' ? 'declared-unconfirmed' : 'unavailable',
    note: 'Font loading could not be confirmed by document.fonts in this environment.',
  };
}

export function detectSwapFontCandidates(
  doc: Document,
  win: Window,
  selectedNodeId: string | null,
  registry: DomNodeRegistry,
): SwapFontDetectionResult {
  const limitations: string[] = [];
  const selectedEl = selectedNodeId ? registry.getElement(selectedNodeId) : null;
  const selectedFontFamily =
    selectedEl && selectedEl.isConnected
      ? win.getComputedStyle(selectedEl).fontFamily || null
      : null;

  const headingEl = doc.querySelector('h1, h2, h3');
  const headingFontFamily =
    headingEl && !isExtensionOwnElement(headingEl)
      ? win.getComputedStyle(headingEl).fontFamily || null
      : null;

  const bodyFontFamily = doc.body ? win.getComputedStyle(doc.body).fontFamily || null : null;

  const seenFamilies = new Set<string>();
  const candidates: SwapFontCandidate[] = [];

  // 1. Discover @font-face & document.fonts page fonts
  const addPageFont = (rawFamily: string, weight = '400') => {
    const clean = stripQuotes(rawFamily.split(',')[0] ?? rawFamily);
    const key = clean.toLowerCase();
    if (!clean || seenFamilies.has(key)) return;
    seenFamilies.add(key);
    const check = checkFontAvailability(doc, clean, 'page-font');
    candidates.push({
      id: `page:${key}`,
      family: clean,
      cssValue: `"${clean}", sans-serif`,
      source: 'page-font',
      availability: check.status,
      availabilityNote: check.note,
      sampleWeights: [weight],
    });
  };

  if (doc.fonts) {
    try {
      doc.fonts.forEach((face) => {
        if (face.family) addPageFont(face.family, face.weight || '400');
      });
    } catch {
      limitations.push('document.fonts enumeration was restricted.');
    }
  }

  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules)) {
        if (rule instanceof CSSFontFaceRule) {
          const fam = rule.style.getPropertyValue('font-family');
          const wt = rule.style.getPropertyValue('font-weight') || '400';
          if (fam) addPageFont(fam, wt);
        }
      }
    } catch {
      limitations.push(
        'One or more cross-origin stylesheets could not be read for @font-face rules.',
      );
    }
  }

  if (selectedFontFamily) addPageFont(selectedFontFamily);
  if (headingFontFamily) addPageFont(headingFontFamily);
  if (bodyFontFamily) addPageFont(bodyFontFamily);

  // 2. Append standard system font stacks
  for (const sys of SYSTEM_FONT_CANDIDATES) {
    const key = sys.family.toLowerCase();
    if (seenFamilies.has(key)) continue;
    seenFamilies.add(key);
    const check = checkFontAvailability(doc, sys.cssValue, 'system-font');
    candidates.push({
      id: `sys:${key}`,
      family: sys.family,
      cssValue: sys.cssValue,
      source: 'system-font',
      availability: check.status,
      availabilityNote: check.note,
      sampleWeights: sys.weights,
    });
  }

  return {
    selectedFontFamily,
    headingFontFamily,
    bodyFontFamily,
    candidates,
    limitations: Array.from(new Set(limitations)),
  };
}

export function resolveSwapFontTargets(
  doc: Document,
  scope: SwapFontTargetScope,
  selectedNodeId: string | null,
  registry: DomNodeRegistry,
): readonly string[] {
  if (scope === 'selected') {
    if (!selectedNodeId) return [];
    const el = registry.getElement(selectedNodeId);
    return el && el.isConnected && !isExtensionOwnElement(el) ? [selectedNodeId] : [];
  }
  if (scope === 'body') {
    if (!doc.body) return [];
    return [registry.getOrAssignId(doc.body)];
  }
  const headings = Array.from(doc.querySelectorAll('h1, h2, h3, h4, h5, h6'))
    .filter((el) => !isExtensionOwnElement(el))
    .slice(0, 60);
  return headings.map((el) => registry.getOrAssignId(el));
}

export function createSwapFontPreviewController(registry: DomNodeRegistry) {
  let activeOriginals: Array<{
    readonly el: HTMLElement;
    readonly value: string;
    readonly priority: string;
  }> = [];

  const clearPreview = (): void => {
    for (const item of activeOriginals) {
      if (item.el.isConnected) {
        if (item.value) {
          item.el.style.setProperty('font-family', item.value, item.priority);
        } else {
          item.el.style.removeProperty('font-family');
        }
      }
    }
    activeOriginals = [];
  };

  const previewFont = (nodeIds: readonly string[], cssFontFamily: string): number => {
    clearPreview();
    let count = 0;
    for (const id of nodeIds) {
      const el = registry.getElement(id);
      if (!el || !el.isConnected || !(el instanceof HTMLElement) || isExtensionOwnElement(el)) {
        continue;
      }
      activeOriginals.push({
        el,
        value: el.style.getPropertyValue('font-family'),
        priority: el.style.getPropertyPriority('font-family'),
      });
      el.style.setProperty('font-family', cssFontFamily);
      count += 1;
    }
    return count;
  };

  const applyFont = (
    nodeIds: readonly string[],
    cssFontFamily: string,
    editManager: EditManagerPort,
  ): { readonly ok: boolean; readonly appliedCount: number; readonly error?: string } => {
    clearPreview();
    if (nodeIds.length === 0) {
      return { ok: false, appliedCount: 0, error: 'No target elements available for this scope.' };
    }
    let appliedCount = 0;
    const groupKey = `swap-font:${Date.now()}`;
    for (const id of nodeIds) {
      const res: ValidationResult = editManager.setStyleProperty(
        id,
        'font-family',
        cssFontFamily,
        groupKey,
      );
      if (!res.ok) {
        return { ok: false, appliedCount, error: res.error };
      }
      appliedCount += 1;
    }
    return { ok: true, appliedCount };
  };

  return {
    previewFont,
    clearPreview,
    applyFont,
    hasActivePreview: () => activeOriginals.length > 0,
  };
}
