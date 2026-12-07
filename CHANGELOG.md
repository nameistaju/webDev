# Changelog

## 0.6.0 — Phase 6: Capture, Responsive Testing & Visual Comparison (2026-12-07)

- Added Phase 6 data contracts (`packages/shared-types/src/capture.ts`), runtime message routes (`CAPTURE_VISIBLE_TAB`, `WINDOW_BOUNDS_GET`/`SET`, `CAPTURE_STORAGE_*`, `COMPARISON_STORAGE_*`, `RESPONSIVE_PRESETS_*`), default responsive presets, and promoted `capture` (`P`), `responsive` (`R`), and `visual-diff` (`V`) to `ready` in `packages/shared-utils/src/registry.ts`.
- Implemented extension-origin IndexedDB local storage (`extension/src/background/capture-store.ts` with explicit quota/count limits), background `chrome.tabs.captureVisibleTab` quota-paced capture + `chrome.windows.update` bounds handling (`extension/src/background/index.ts`, `controller.ts`), and typed bridge methods (`extension/src/content/bridge.ts`).
- Built `extension/src/modules/capture-engine` (visible viewport, scroll-and-stitch with fixed/sticky bar toggle and inner scroll container fallback, DPR-aware region crop, clean host visibility hide/restore, PNG copy/download, and `fflate` ZIP export), `extension/src/modules/responsive-engine` (`@media` breakpoint analyzer, overflow/clipping/touch-target audit, static HTML/CSS simulation snapshot), and `extension/src/modules/visual-comparison-engine` (pure RGBA pixel diffing, bounding boxes, `crop-common` / `pad-max` normalization, local PNG/JPEG upload reader).
- Added `CaptureRegionOverlay.tsx`, `CapturePanel.tsx`, `ResponsivePanel.tsx`, and `VisualDiffPanel.tsx` into `ToolbarApp.tsx`, plus Vitest unit tests and Playwright Chromium E2E tests (`phase6.spec.ts`).

## 0.5.0 — Phase 5: Design System Intelligence & Documentation (2026-12-07)

- Added shared design-system extraction and provenance contracts in `packages/shared-types/src/design-system.ts` and promoted `design-system` and `design-md` to `ready` in `packages/shared-utils/src/registry.ts`.
- Implemented `extension/src/modules/design-system-engine/*`: single-pass `requestAnimationFrame`-batched DOM/stylesheet extractor (`scanDesignSystem`) with 4-tier provenance (`custom-property`, `declared-stylesheet`, `computed-style`, `inferred`), semantic & non-destructive color system (alpha + gradient separation), declared vs. computed typography hierarchy, conservative spacing/radii/borders/shadows/Flex/Grid analysis, `@media` breakpoints, visual/structural component pattern detection, 10-section **Design MD** Markdown generator, safely escaped `.css` custom-property export, and W3C DTCG `.json` export with `$extensions["com.webinspectorstudio.provenance"]`.
- Integrated `DesignSystemPanel.tsx` and `DesignMdPanel.tsx` into `ToolbarApp.tsx` sharing one cached `InspectionServicePort` snapshot, plus Vitest (`design-system.test.ts`, `toolbar.test.tsx`) and Playwright Chromium E2E (`phase5.spec.ts`) verification.

## 0.4.0 — Phase 4: Asset Intelligence Engine (2026-12-07)

- Added shared asset intelligence data contracts in `packages/shared-types/src/assets.ts` and promoted `assets` to `ready` in `packages/shared-utils/src/registry.ts`.
- Implemented modular asset scanner, classifier, URL normalizer, deduplicator, sanitizer/metadata extractor, filter/sorter, ZIP (`fflate` MIT) / JSON / CSV exporter, and **3D Asset Intelligence** (`three-d-detector.ts`, `gltf-parser.ts`, conservative `MAIN`-world `DETECT_3D_RUNTIME` probe via existing `scripting` permission, isolated Three.js@0.187.0 `ThreeDPreviewModal`, and relative-path 3D ZIP package exporter) in `extension/src/modules/inspection-engine/assets/*` & `toolbar/components/panels/*`.
- Wired scan cancellation, progress reporting, and local Blob exports through `InspectionServicePort` (`inspection-facade.ts`) and built `AssetLibraryPanel.tsx` + `ThreeDPreviewModal.tsx`.
- Added unit tests (`extension/tests/unit/asset-scanner.test.ts`, `three-d-assets.test.ts`, `toolbar.test.tsx`) and Playwright Chromium E2E tests (`extension/tests/e2e/phase4.spec.ts`, `phase4-3d.spec.ts`).

## 0.3.0 — Phase 3: Visual Editing Engine (2026-12-07)

- Added shared live-editing contracts in `packages/shared-types/src/editing.ts` and updated `edit-text` to `ready` in `packages/shared-utils/src/registry.ts`.
- Implemented `extension/src/modules/editing-engine`: `edit-validation` (unit/color/gradient/enum/XSS-token validation), `edit-session` (per-element inline baseline & text-node original tracking), `edit-history` (command-pattern undo/redo stack with 650ms interaction grouping & no-op collapsing), `text-editor` (nested text-node editing preserving child elements & blocking unsafe elements), `style-editor` (`!important` priority preservation & external site mutation protection), and `createEditManager`.
- Added `EditHistoryBar`, `EditTextPanel`, and `VisualEditorPanel` (Colors, Typography, Spacing & Dimensions, Appearance tabs + non-conflicting keyboard shortcuts) integrated via `edit-text` tool, `InspectPanel` (`Visual Edit` tab), and the toolbar `Style Editor` header toggle.
- Added unit tests (`editing.test.ts`) and Playwright Chromium E2E tests (`phase3.spec.ts`).

## 0.2.0 — Phase 2: Core Website Inspection Engine (2026-12-07)

- Added shared inspection data contracts in `packages/shared-types/src/inspection.ts`.
- Implemented reusable core services: `dom-engine` (`DomNodeRegistry`, `VisibilityManager`, selectors/XPath, open Shadow DOM + same-origin iframe traversal, `ElementSelectionService`), `css-engine` (pure TS color parser/converter, computed & declared stylesheet extraction, CSS custom properties), and `inspection-engine` (`inspect`, `colors`, `typography`, `measurement`, `dom-layers`, `layout` facades).
- Implemented Shadow DOM `InspectionOverlay` and 6 interactive Phase 2 tool panels (`Inspect` with DOM & CSS tabs, `Colors`, `Fonts`, `Measure`, `DOM Layers`, `Flex & Grid`).
- Added unit tests (`engines.test.ts`) and 12-edge-case Playwright Chromium E2E tests (`phase2.spec.ts`).

## 0.1.0 — Phase 1: Extension Foundation (2026-12-06)

- Initialized npm workspaces (`packages/shared-types`, `packages/shared-utils`, `extension/`).
- Built minimal-permission MV3 extension shell (`activeTab`, `scripting`, `storage`) with direct action-icon toggle and `Alt+Shift+I` command.
- Implemented Top-Layer Shadow DOM (`popover="manual"` + `adoptedStyleSheets`) host with modal `<dialog>` restacking and Tailwind v4 `:host` + `px` isolation.
- Built floating draggable React 19 toolbar with 14 main tools + expandable 7 additional tools, dark/light themes, minimize/restore, settings, and honest `Planned · Phase N` status cards.
- Added Vitest unit suite and Playwright Chromium unpacked-extension E2E suite.
