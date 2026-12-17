# Changelog

## 1.3.0 — Phase 13: All 21 Tools Completed + Local-First `design-md` Integration & Colab Qwen3-VL Provider (Uncommitted / Pending Review)

- **Completed All 4 Remaining Planned Tools (`21/21 Ready` in `packages/shared-utils/src/registry.ts`):**
  - **Arrange (`O`, `arrange-engine/`, `ArrangePanel.tsx`):** Inspects selected element + parent Flexbox/Grid/Positioning layout relationships, flags conflicting rules, previews changes reversibly, and applies validated CSS edits through `EditManagerPort` with full Undo/Redo.
  - **Swap Font (`W`, `swap-font-engine/`, `SwapFontPanel.tsx`):** Detects computed & declared page fonts + system font stacks, checks actual availability via `document.fonts` without claiming unconfirmed fonts loaded, previews reversibly across Selected/Headings/Body scopes, and applies `font-family` via `EditManagerPort` while preserving weight/size/line-height/letter-spacing.
  - **AI Slop Detector (`Q`, `ai-slop-engine/`, `AiSlopPanel.tsx`):** Runs deterministic offline design-quality heuristics separating objective usability issues from subjective aesthetic patterns with evidence, inspect handoff, false-positive dismissal, and optional AI critique.
  - **Tech Stack Detector (`X`, `tech-stack-engine/`, `TechStackPanel.tsx`):** Conservative, non-invasive detection of frameworks, styling systems, animation/icon libraries, CMS, analytics/hosting clues, and 3D canvases distinguishing `confirmed`, `probable`, and `unknown`.
- **Local-First `Josephbadigar/design-md` Integration (`design-md-references.ts`, `companion/src/design-md-adapter.ts`, `DesignMdPanel.tsx`, `intelligence-assembler.ts`):**
  - Added bundled offline catalog + optional single-file GitHub raw fetcher + local disk cache (`<approvedRootDir>/design-md-cache/`), reference matching with similarity/difference explanations, `DesignMdPanel` `Refs` tab (preview/compare, exclude/include, regenerate enhanced `DESIGN.md`), `reference-matches.json`, and CC BY 4.0 `ATTRIBUTION.md`.
  - Added 3 private stdio MCP tools (`search_design_references`, `get_design_reference`, `get_enhanced_design_md`) alongside `get_ai_interpretation` (**14 total MCP tools**).
- **Optional Google Colab Qwen3-VL Provider (`colab-provider.ts`, `secret-store.ts`, `model-router.ts`, `SettingsView.tsx`):** Added Windows DPAPI/local OS secret-backed `colab-qwen-vl` provider routed strictly via local companion with HTTPS validation, single-flight inference lock, and screenshot consent enforcement.

## 1.2.0 — Website Intelligence Package, Modular AI Router, Antigravity Private MCP & UX Overhaul (Uncommitted / Pending Review)

- **Website Intelligence Engine (`extension/src/modules/intelligence-engine/`, `packages/shared-types/src/intelligence.ts`, `inspection-facade.ts`):**
  - Implemented `assembleWebsiteIntelligencePackage`, `buildEffectRecreationBrief`, `packageWebsiteIntelligenceFiles`, and `downloadWebsiteIntelligenceZip` synthesizing DOM, Design System (`DESIGN.md` + W3C tokens), Motion (`motion.json` + interaction triggers), Technology cues, Responsive/A11y audits, and screenshot references into `website-intelligence.zip` with explicit missing-data & limitation reporting.
  - Added **Recreate Effect** quick-brief generation & clipboard prompt export inside `InspectPanel` and `AnimationPanel`.
- **Modular Hybrid + Balanced AI Router & Private Stdio MCP Server (`companion/src/model-router.ts`, `intelligence-store.ts`, `mcp-server.ts`, `server.ts`):**
  - Added path-traversal-proof snapshot store (`<approvedRootDir>/intelligence/`, `MAX_RETAINED_SNAPSHOTS = 15`), OS-env-only provider routing (`offline-deterministic`, `gemini` defaulting to `gemini-2.5-flash`, `openai-compatible` restricted to HTTPS/loopback) with explicit screenshot transmission opt-in and 25s request timeouts.
  - Built zero-dependency JSON-RPC 2.0 stdio MCP server (`companion/dist/mcp-server.js`) exposing 10 tools (`get_current_page`, `get_design_system`, `get_motion_report`, `get_effect_details`, `generate_recreation_prompt`, `get_visual_evidence`, `get_asset_manifest`, `get_element_inspection`, `get_responsive_report`, `export_project_context`) without weakening Chrome MV3 permissions or companion loopback security.
- **UI/UX Overhaul (`CommandPalette.tsx`, `ToastStack.tsx`, `SettingsView.tsx`, `ToolbarApp.tsx`, `ColorsPanel.tsx`):**
  - Added `Ctrl/Cmd+K` **Command Palette** (`wis-command-palette-btn`) launching tools and quick actions, unified non-blocking **ToastStack**, 4-tab Settings hub (`General`, `Tools`, `AI & MCP`, `Storage`), per-tool dock visibility toggling (`hiddenTools`), and `ColorsPanel` default format sync (`settings.colorFormat`).
- **Verification:** Added `extension/tests/unit/phase12-intelligence-mcp-ux.test.tsx`, `companion/tests/mcp-and-router.test.ts`, and `extension/tests/e2e/phase12-mcp-ux.spec.ts`.

## 1.1.0 — Phase 11: Product Completion, Cross-Tool Integration & Release Readiness (Uncommitted / Pending Review)

- **Cross-Tool Lifecycle & Handoff Unification (`ToolbarApp.tsx`, `DomLayersPanel.tsx`, `storage.ts`, `SettingsView.tsx`):**
  - Unified all cross-tool `Inspect` handoffs (`Design System`, `Asset Library`, `Flex & Grid`, `Accessibility`, `Animations`, `Responsive`, and `DOM Layers` selected-node inspect action) plus header `Style Editor` switching through `activateToolWorkflow('inspect')` so prior tool sessions (browser window resizes, ongoing scans, overlays, animation timelines) tear down cleanly without leaking state.
  - Preserved shared `assetsData` scan sessions when toggling between `Assets` (`A`) and `Asset Library` (`B`), initialized `asset-library` collections + scan when persisted as initial active tool, and ensured closing the toolbar (`X` / unmount) aborts active `a11y` audits and restores any modified Chrome window bounds.
  - Synchronized `SettingsView` (`companionPort`) with `ClonePage` (`companionConfig.port`) in `extension/src/background/storage.ts`, fixed Visual Diff local upload auto-comparison (`updateDiffState`), added error banner dismissal (`X`), and hardened `CapturePanel` clipboard error handling and timer cleanup.
- **Light-Theme Contrast & UI Accessibility Polish (`MeasurePanel`, `ColorsPanel`, `TypographyPanel`, `EditTextPanel`, `DomLayersPanel`, `FlexGridPanel`, `InspectPanel`, `VisualEditorPanel`):**
  - Replaced hardcoded dark-only `violet-300` / `amber-300` / `hover:bg-zinc-800/60` classes across Phase 2–3 panels with `tokens.pillActive`, `tokens.badgeAccent`, `tokens.bannerWarning`, and theme-aware hover surfaces + `focusRing`.
- **Verification & Documentation:**
  - Added cross-tool integration suites `extension/tests/unit/phase11-integration.test.tsx` and `extension/tests/e2e/phase11-integration.spec.ts`.
  - Synchronized `docs/ARCHITECTURE.md` permissions section with `extension/public/manifest.json` and updated `README.md` with complete 21-tool release matrix, troubleshooting, release steps, and manual Chrome checklist.

## 1.0.0 — Phase 10: Advanced Asset Library & Collections Workspace (Uncommitted / Pending Review)

- **Consolidated Extension of Phase 4 Engine (`inspection-engine/assets/`, `packages/shared-types/src/assets.ts`):**
  - Extended existing `AssetDeduplicator` (`additionalUsageRefs`, `buildDuplicateGroups` across `multi-dom-reference`, `exact-url`, `normalized-url`, and `content-hash` without merging solely on filename), `asset-scanner.ts` (discovery method, usage confidence, and same-document `<svg><use href="#id">` sprite extraction), `asset-filters.ts` (`originScope` inline/external, `statusScope` downloadable/failed, selector search), and `asset-exporter.ts` (`ZipExportOptions`: bounded 4-worker concurrency, `AbortSignal` cancellation, live progress callbacks, category subfolder organization, and binary-free JSON exports including collection/duplicate metadata).
- **IndexedDB Collections & Storage Persistence (`extension/src/background/asset-store.ts`, `controller.ts`, `index.ts`, `bridge.ts`):**
  - Added extension-origin IndexedDB database `web-inspector-studio-asset-db` (`ASSET_LIBRARY_*` typed message routes) with `30 MB` / `250` saved record / `25` collection limits, explicit distinction between `'url-reference'`, `'cached-preview'`, and `'downloaded-local'`, and non-destructive `Clear Cached Preview Bytes`.
- **Advanced Asset Library Workspace (`AssetLibraryPanel.tsx`, `AssetDetailDrawer.tsx`, `ToolbarApp.tsx`, `registry.ts`):**
  - Promoted `asset-library` (`Asset Library`, shortcut `B`) to `ready` sharing the unified `AssetLibraryPanel` (`1040×650`) across `Browser`, `Duplicates`, `Collections`, and `Storage` tabs, added `Invert`, `Select Category`, `Cancel ZIP`, image/SVG preview zoom (`Fit`, `0.5×`, `1×`, `2×`), `Copy Meta`, `Inspect Element`, and `Design Tokens` handoffs, and verified all 21 tools in `TOOL_REGISTRY`.
- **Verification & Documentation:** Added `extension/tests/unit/asset-library.test.tsx`, `extension/tests/e2e/phase10.spec.ts`, updated `shared-utils.test.ts`, added `ADR-008`, and updated documentation.

## 0.9.0 — Phase 9: Animation Inspector & Motion Analysis Engine (Uncommitted / Pending Review)

- **Animation Discovery & Motion Engine (`extension/src/modules/animation-engine/`, `packages/shared-types/src/animations.ts`):**
  - Implemented zero-dependency motion discovery across CSS `@keyframes` animations (including multi-layer comma splitting with nested `cubic-bezier(...)`/`steps(...)` support and nested `@media` `@keyframes`), configured vs. active runtime `CSSTransition` instances, Web Animations API (`document.getAnimations()` / `ShadowRoot.getAnimations()`, including unattached targets), and conservative inferred framework cues (`confirmed: false`).
  - Added `WeakRef`-backed runtime animation session handle storage (`createAnimationEngine`), timeline sampling (`sampleTimelines`), single-instance (`play`, `pause`, `reverse`, `cancel`, `restart`, `set-rate`, `seek`) and explicit page-wide (`0.25×`–`4×` speed & Pause/Resume All) controls with detached-element safety and cleanup on tool switch/destroy.
  - Implemented `@media (prefers-reduced-motion)` analysis distinguishing confirmed missing rules vs. manual-review selectors and actionable recommendations, alongside valid non-fabricated `.css`, `.json`, and `.md` exports.
- **Animation Inspector Workspace (`AnimationPanel.tsx`, `ToolbarApp.tsx`, `inspection-facade.ts`, `registry.ts`):**
  - Promoted `animations` (`Animations` / `Motion`, shortcut `N`) to `ready` in `packages/shared-utils/src/registry.ts` and built `AnimationPanel` with 6 sections (`Overview`, `Animations`, `Transitions`, `Timeline`, `Element Details`, `CSS Export`), filters (`All`, `CSS Animations`, `Transitions`, `WAAPI`, `Running`, `Paused`, `Infinite`), search/sort/group controls, on-demand rAF timeline playheads (cancelled cleanly on unmount/tab switch), Keyframe Inspector, Highlight/Scroll/Inspect/Open in Visual Editor handoffs, and dark/light parity.
- **Verification & Documentation:** Added `extension/tests/unit/animation-engine.test.tsx`, `extension/tests/e2e/phase9.spec.ts`, updated `shared-utils.test.ts`, added `ADR-007`, and updated project documentation.

## 0.8.0 — Phase 8: Accessibility Checker & WCAG 2.2 Audit Engine (Uncommitted / Pending Review)

- **Lazy Isolated-World `axe-core@4.14.1` Integration (`MPL-2.0`):**
  - Added user-approved `axe-core@4.14.1` (`extension/package.json`) built via a standalone Pass 3 IIFE bundle (`extension/src/a11y/a11y-runner.ts` -> `extension/dist/a11y-runner.js`) so `dist/content.js` does not include `axe-core`.
  - Wired `A11Y_ENGINE_LOAD` message route (`packages/shared-types/src/messages.ts`, `background/controller.ts`, `background/index.ts`, `content/bridge.ts`) using `chrome.scripting.executeScript` in Chrome's `ISOLATED` content script world only when **Run Audit** is invoked, keeping `extension/public/manifest.json` permissions unchanged.
- **Accessibility Engine & WCAG 2.2 Supplemental Auditor (`extension/src/modules/accessibility-engine/`):**
  - Implemented `a11y-scanner.ts`, `contrast-analyzer.ts`, `supplemental-auditor.ts`, `wcag-catalog.ts`, and `a11y-exporter.ts` covering `axe-core` WCAG 2.0/2.1/2.2 A/AA + optional best-practice rules plus supplemental checks (composited alpha contrast & gradient/image `Needs Review`, images/SVG alt text, heading hierarchy/landmarks, forms & error associations, ARIA validation/broken refs/duplicate IDs/`aria-hidden` focusables, positive `tabindex`, focus-indicator suppression, dialog focus checks, WCAG 2.2 `24x24px` target-size advisory, document `lang`/`title`/ambiguous links).
  - Enforced `<web-inspector-studio-host>` exclusion, zero host DOM mutation, `2,500`-node `scanAccessibleDom` bounds, macrotask yielding, `AbortSignal` cancellation, honest non-certification disclaimer, and JSON / Markdown / RFC-4180 formula-safe CSV exports.
- **Accessibility Checker Studio UI (`A11yPanel.tsx`, `ToolbarApp.tsx`, `inspection-facade.ts`, `registry.ts`):**
  - Promoted `a11y` (`Accessibility`, shortcut `Y`) to `ready` in `packages/shared-utils/src/registry.ts` and built the multi-tab `A11yPanel` (`Overview`, `Violations`, `Contrast`, `Keyboard`, `Images`, `Forms`, `Headings & Landmarks`, `ARIA`, `Needs Review`), filter pills, search, expandable findings with Highlight / Scroll / Inspect handoff, Copy Selector / Copy Fix, Mark Reviewed state, 8-item Manual Review Checklist, and dark/light parity.
- **Verification & Documentation:** Added `extension/tests/unit/accessibility-engine.test.tsx`, `extension/tests/e2e/phase8.spec.ts`, updated `shared-utils.test.ts` and `toolbar.test.tsx`, added `ADR-006`, and updated documentation.

## 0.7.2 — Phase 7.2: Responsive Studio & Clone Page Workspace Redesign (Uncommitted / Pending Review)

- **Responsive Studio Workspace (`ResponsivePanel.tsx`, `responsive-engine/`):**
  - Expanded built-in presets to cover **Mobile** (`320×568`, `375×812`, `390×844`, `430×932`), **Tablet** (`768×1024`, `1024×768`), **Laptop** (`1280×800`, `1366×768`), **Desktop** (`1440×900`, `1920×1080`), plus custom viewports.
  - Added multi-device simultaneous viewport studio with workspace action bar (`Reload`, `Undo`/`Redo`, `+ Add device`, `Clear all`, `Side-by-Side`/`Grid`/`Free` pan arrangements, `Zoom -/+`, `Fit`, `Rotate`, `Reset`, `Screenshot`, and `More`), inline device rename/resize/duplicate/reorder/remove cards (capped at 8 active devices), and safe browser window restore on exit when real-tab bounds were modified.
  - Expanded `runResponsiveLayoutAudit` (`oversized-image`, `fixed-width-layout`, `text-overflow`, `flex-wrap-issue`, `grid-overflow`, `fixed-sticky-overlap` alongside overflow/out-of-bounds/clipping/touch targets) with explicit `confirmed` vs `heuristic` certainty badges, CSS fix suggestions, `@media` breakpoint summaries, and interactive `compareResponsiveAudits` two-size comparison wired to Visual Diff.
- **Clone Page Workspace (`ClonePagePanel.tsx`, `companion/src/crawler.ts`, `server.ts`, `CodeHighlightView.tsx`):**
  - Upgraded **Setup** with live target URL normalization & validation, same-origin toggle, wildcard `includePatterns`/`excludePatterns` filtering enforced in companion discovery & crawl, asset-collection toggle, and clear Companion Setup / CLI Troubleshooting guidance.
  - Upgraded **Progress** with visual multi-stage pipeline indicators, remaining/completed/asset counters, elapsed timer, pipeline diagnostics, `Skip Page`, and `Cancel Job`.
  - Upgraded **Results** with top `Download .html` + `Download ZIP` + settings actions, zero-dependency syntax-highlighted **HTML preview** & **CSS preview** side-by-side panels with individual `Copy all` controls, live scrollable + viewport-resizable (`Desktop`/`Tablet`/`Mobile`) reconstructed preview frame, React+TS+Vite source explorer, and dedicated `Pages`, `Assets`, `Warnings`, and `Report` tabs.

## 0.7.0 — Phase 7: Website Cloning & Reconstruction Engine (Uncommitted / Pending Review)

- Added Phase 7 cloning data contracts (`packages/shared-types/src/cloning.ts`), runtime message routes (`COMPANION_*`, `CLONE_*`), shared pure **React + TypeScript + Vite** project reconstructor (`packages/shared-utils/src/project-reconstructor.ts`), `optional_host_permissions: ["http://127.0.0.1/*"]` in `extension/public/manifest.json`, and promoted `clone-page` (`K`) to `ready` in `packages/shared-utils/src/registry.ts`.
- Implemented optional Node.js **Local Companion** (`companion/`, `@wis/local-companion`): per-install bearer auth (`~/.web-inspector-studio/companion-config.json`), strict `127.0.0.1` binding, `Origin` & `256 KB` payload enforcement, SSRF & DNS-rebinding guards across URL validation, DNS resolution, Playwright route interception, and asset fetches, path-traversal-proof output writer, multi-page Playwright crawler with page discovery preview, lazy-scroll IR extractor, concurrent bounded asset collector, visual fidelity validator (with 1 bounded CSS alignment pass), cancellation/skip/retry recovery, and `fflate` ZIP packager.
- Added extension standalone current-page fallback (`extension/src/modules/cloning-engine/`), background companion client & permission bridge (`extension/src/background/companion-client.ts`, `controller.ts`, `index.ts`, `storage.ts`, `bridge.ts`), and `ClonePagePanel.tsx` (`Setup` / `Progress` / `Results` + Code & Fidelity inspector) wired into `ToolbarApp.tsx`.
- Added security, crawler, reconstruction, ZIP, UI, and Playwright E2E tests (`companion/tests/companion.test.ts`, `extension/tests/unit/toolbar.test.tsx`, `extension/tests/e2e/phase7.spec.ts`), updated docs, and added Phase 7 Security ADR.

## 0.6.2 — Phase 6.2: Capture Quality & Engine Optimization (Uncommitted / Pending Review)

- Eliminated silent uniform downscaling on tall/HiDPI pages (`oversizeHandling: 'strict'` default captures 1:1 native physical resolution within safe canvas bounds and surfaces an explicit **Capture Scaled Alternative** button when a page exceeds single-canvas limits instead of shrinking width silently).
- Upgraded streaming scroll-and-stitch (`extension/src/modules/capture-engine/scroll-stitcher.ts`, `capture-coordinator.ts`): draws each slice incrementally into one destination canvas (avoiding holding N decoded canvases in memory), uses `48px` tile overlap with actual fractional scroll readback, prevents `imageSmoothingEnabled` blur at 1:1 scale, classifies top fixed headers (slice 0) vs. bottom fixed footers (final slice) cleanly with `transition: none !important` restored on completion/abort, and adds bounded image/font readiness waiting (`waitForVisibleImagesAndFonts`).
- Upgraded `image-codec.ts` and `CapturePanel.tsx`: lossless PNG default (bypassing canvas re-decode/re-encode on visible PNG captures), white-background composited JPEG encoding with conditional JPEG quality slider, accurate PNG IHDR / JPEG SOF dimension parsing, `.png`/`.jpg` matching in single downloads & `fflate` ZIP archives, honest completeness/backend/DPR/size metadata, explicit IndexedDB `QuotaExceededError` guidance, Visual Diff pixel-budget guarding (`pixel-diff.ts`), and optional high-DPR Playwright Chromium capture (`POST /capture` in `companion/src/capture.ts`).
- Added comprehensive Phase 6.2 Vitest unit/companion tests (`extension/tests/unit/phase6-2-capture-quality.test.ts`, `companion/tests/companion.test.ts`, `extension/tests/unit/toolbar.test.tsx`) and Playwright E2E suite (`extension/tests/e2e/phase6-2.spec.ts`).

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
