# Implementation Roadmap & Phase 1 Plan

## 1. Coding Standards

- **Language:** TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`).
- **Styling & UI:** React 19 + Tailwind CSS + Lucide icons, isolated inside Top-Layer Shadow DOM (`adoptedStyleSheets`).
- **Linting & Formatting:** ESLint 9 flat config (`typescript-eslint`, `react-hooks`, module boundary `no-restricted-imports`) + Prettier.
- **Async Discipline:** `async/await` everywhere; explicit error boundaries and typed `Result`/`ExtensionResponse` envelopes; zero swallowed errors.
- **DOM Safety:** All injected page overlays use `requestAnimationFrame` batching and clean teardown (`destroy()`) on toolbar close or re-injection.
- **Documentation & Logs:** Maintain `README.md`, `CHANGELOG.md` / dev log, and update `docs/adr/` when architectural decisions evolve.

---

## 2. Testing Strategy

1. **Static Gates (every commit/phase):**
   - `npm run typecheck` (`tsc --noEmit` across all workspaces)
   - `npm run lint` (`eslint .`)
   - `npm run format:check` (`prettier --check .`)
2. **Unit & Contract Tests (`Vitest`):**
   - Message schema guards (`shared-types`), settings defaults & validation, geometry/box-model math, CSS/color normalization (`colord`), W3C token serialization, and state reducers.
   - Mock `chrome.*` APIs only at the thin `extension-shell` adapter boundary; test pure engine logic directly without mocks.
3. **Extension Integration & Real-Browser E2E (`Playwright`):**
   - Launch Chromium with `--load-extension=<dist>` (unpacked MV3 extension) against real test fixtures and live test targets covering:
     1. **Static HTML site** (baseline DOM, minimal CSS, strict CSP check)
     2. **React SPA** (hydrated dynamic DOM, route transitions, Shadow DOM coexistence)
     3. **Complex CSS site** (CSS transforms on `<html>`/`<body>`, high `z-index` headers, `<dialog>` modals, CSS Grid/Flexbox, CSS custom properties)
     4. **Responsive site** (narrow mobile viewport `375x812` vs desktop `1440x900` toolbar clamping & layout adaptation)
4. **Manual Unpacked Verification:**
   - Verify loading `extension/dist` via `chrome://extensions` -> Developer Mode -> **Load unpacked** with zero manifest errors or service worker warnings.

---

## 3. Multi-Phase Implementation Order

| Phase | Scope | Key Modules | Exit Criteria |
| :---: | :--- | :--- | :--- |
| **Phase 0** | Research, Open-Source Audit, Architecture, Roadmap, ADRs | `docs/*` | All 5 docs reviewed; Phase 1 plan & ADRs approved. |
| **Phase 1** | **Extension Foundation**: MV3 shell, Vite + React + TS + Tailwind build, Top-Layer Shadow DOM floating toolbar (all 21 tools shown; Phase 2+ clearly marked `Planned`), drag/minimize/close/theme/shortcuts/settings, SW <-> Content messaging, permissions, unit + Playwright unpacked E2E tests | `shared-types`, `shared-utils`, `extension-shell`, `toolbar` | `typecheck`, `lint`, `build`, `vitest`, Playwright E2E on static HTML + React + complex CSS + responsive targets pass; loads cleanly in `chrome://extensions`. |
| **Phase 2** | **Core Inspection Suite**: Inspect (`dom-engine` + `css-engine`), Measure + Rulers, Flex & Grid Visualizer, Colors + Eyedropper/WCAG contrast, Fonts inspector | `dom-engine`, `css-engine`, `inspection-engine` | Accurate hover/pin/computed CSS diffing, Flex/Grid overlay, color/font extraction verified across SPA & complex CSS sites. |
| **Phase 3** | **Design Extraction, Capture & Tech Stack**: Design System Extractor (W3C DTCG), Design MD export, Assets discovery + ZIP export (`fflate`), Capture (viewport, full-page scroll-stitch, element, region), Tech Stack (`MAIN` probe + signatures), Edit Text (with Undo/Redo) | `design-system-engine`, `asset-engine`, `capture-engine`, `technology-detection-engine`, `visual-editing-engine` (text), `export-engine` | Full-page stitching verified on inner-scroller SPAs; Design MD & asset ZIP verified; `Edit Text` undo/redo verified. |
| **Phase 4** | **Cloning, Local Companion & Visual Layout Editing**: `local-companion` (Node.js + Playwright + `fflate`), `cloning-engine` (in-browser quick clone + companion deep clone + preview), Responsive tester, Arrange, Swap Font, DOM Layers | `cloning-engine`, `local-companion`, `responsive-engine`, `visual-editing-engine` (arrange/font) | Cloned site renders offline via local preview server with rewritten assets & export report; `IndexedDB` local project history live. |
| **Phase 5** | **Advanced Analysis & Polish**: Accessibility Checker (`axe-core` lazy-load + tab order), Visual Comparison (diff heatmap), Animation Inspector, Advanced Asset Library, AI Slop (local heuristics + optional BYOK) | `accessibility-engine`, `capture-engine` (diff), `inspection-engine` (animations), `asset-engine` (library) | Full 21/21 tools implemented, tested E2E, and documented. |

---

## 4. Detailed Phase 1 Implementation Plan (For Review)

### 4.1 Workspace & Tooling Setup
1. Initialize root npm workspace (`package.json`) with `packages/shared-types`, `packages/shared-utils`, and `extension/`.
2. Configure TypeScript (`tsconfig.base.json`, `extension/tsconfig.json`), ESLint 9 flat config (`eslint.config.js`), Prettier (`.prettierrc`), and Vitest (`vitest.config.ts`).
3. Create deterministic PNG icon generator script (`extension/scripts/generate-icons.mjs`) producing real `16x16`, `32x32`, `48x48`, `128x128` icons (satisfying MV3 rule: never reference non-existent icon files).

### 4.2 Manifest V3 & Vite Dual-Build Configuration
1. `extension/public/manifest.json`:
   - `manifest_version: 3`, `minimum_chrome_version: "120"`
   - `permissions`: `["activeTab", "scripting", "storage"]`
   - `optional_host_permissions`: `["<all_urls>"]`
   - `action`: `{}` (plus `default_popup: "src/popup/index.html"` or direct `onClicked` toggle — wait: let's confirm in review whether action icon click toggles the toolbar directly with a right-click context menu / popup settings option, since `chrome.action.onClicked` only fires when `default_popup` is NOT set!)
   - `background`: `{ "service_worker": "background.js", "type": "module" }`
   - `commands`: `{ "toggle-toolbar": { "suggested_key": { "default": "Alt+Shift+I", "mac": "Alt+Shift+I" }, "description": "Toggle Web Inspector Studio toolbar" } }`
2. `extension/vite.config.ts` (plus content build script or Vite multi-pass):
   - Pass 1: Builds `background.js` (ESM) + `popup/index.html` + static assets into `extension/dist/`.
   - Pass 2: Builds `content.js` as a self-contained **IIFE** (`inlineDynamicImports: true`) with Tailwind CSS processed via PostCSS (`:root` -> `:host` rewrite) and imported via `?inline` for constructable `CSSStyleSheet`.

### 4.3 `packages/shared-types` & `packages/shared-utils`
1. Define canonical `TOOL_REGISTRY` containing all **21 tools** (`id`, `label`, `category`, `phase`, `status: 'planned' | 'ready'`, `description`, `shortcut`).
2. Define `StudioSettings`, `ToolbarUiState`, `ExtensionRequest`, `ExtensionResponse`, `ContentCommand`, and runtime type-guard validators.
3. Implement `clampPosition()`, `isRestrictedUrl()`, and safe error-normalization helpers.

### 4.4 `extension-shell` (`extension/src/background/`)
1. Listen to `chrome.action.onClicked` and `chrome.commands.onCommand` (`toggle-toolbar`).
2. Guard restricted URLs (`chrome://`, `edge://`, `chrome.google.com/webstore`, `chromewebstore.google.com`, `about:`) and show clear badge/notification feedback instead of failing silently.
3. Inject `content.js` via `chrome.scripting.executeScript` on demand (idempotent toggle: send `PING`; if already injected, send `TOGGLE_TOOLBAR`, else inject then activate).
4. Handle `SETTINGS_GET`, `SETTINGS_SET`, `TOOLBAR_STATE_SET`, `PERMISSIONS_CHECK`, `PERMISSIONS_REQUEST` (keeping `chrome.permissions.request()` synchronous before any `await` in the listener if triggered from UI gesture) using `chrome.storage.local` (no global mutable state).

### 4.5 `toolbar` (`extension/src/content/` & `extension/src/modules/toolbar/`)
1. **Shadow DOM Host (`host.ts`):** Custom element `<web-inspector-studio-host>` with inline `!important` full-viewport overlay reset, `popover="manual"` + `showPopover()`, closed/open ShadowRoot (`__TEST__ ? 'open' : 'closed'`), modal `<dialog>` restacking observer, and `adoptedStyleSheets`.
2. **Floating Toolbar UI (`ToolbarApp.tsx`):**
   - Dark, minimal, crisp studio dock inspired by professional inspection toolbars: compact icon + label tool buttons arranged cleanly across the 21 tools, categorized or collapsible drawer for the extended tools, plus top header bar (drag handle, theme toggle, settings button, minimize button, close button).
   - **Draggable (`useDrag` hook):** Pointer-events drag with `window` resize clamping so toolbar never goes off-screen.
   - **Minimize / Restore:** Collapses to compact floating studio pill; restores cleanly to previous position.
   - **Responsive behavior:** Adapts grid columns / max-width cleanly at narrow viewport widths (`< 768px`, `< 480px`).
   - **Settings panel:** Theme (`dark` / `light`), CSS unit (`px` / `rem`), color format (`hex` / `rgb` / `hsl` / `oklch`), reset position, permission status indicator.
   - **Planned Tool State:** Clicking any of the 21 tools highlights it as selected and displays a clean, honest **"Planned — Phase N"** inspector card stating what the tool will do when implemented — zero fake outputs.

### 4.6 Phase 1 Verification Suite
1. **Unit Tests (`Vitest`):** Tool registry completeness (exactly 14 original + 7 additional = 21 tools), settings schema & defaults, position clamping math, URL restriction checks, message validator tests.
2. **Playwright E2E (`extension/tests/e2e/`):**
   - Build extension (`npm run build:test`).
   - Launch persistent Chromium context with `--load-extension`.
   - Test across 4 local/live fixture archetypes:
     1. Static HTML page (injection, toggle, drag, minimize/restore, theme switch, close/cleanup)
     2. React SPA page (verify Shadow DOM isolation: host page styles unaffected, toolbar styles unaffected by React app CSS)
     3. Complex CSS page (`html { transform: scale(1) }`, `z-index: 999999` sticky header, open `<dialog>` modal — verify Top-Layer toolbar stays above and clickable)
     4. Responsive page (`375x812` mobile viewport — verify toolbar clamps inside viewport and remains usable)
3. Run full quality gates: `typecheck`, `lint`, `format:check`, `test`, `build`, `e2e`.

---

## 5. Delivered Milestones Summary (Phases 2–6)

- **Phase 2 (Inspection Engine):** `Inspect`, `Colors`, `Fonts`, `Measure`, `DOM Layers`, `Flex & Grid` + Shadow DOM & same-origin iframe inspection overlays.
- **Phase 3 (Visual Editing):** `Edit Text` inline text-node editor + `Visual Edit` panel with typed validation and undo/redo history stack.
- **Phase 4 (Asset Intelligence):** 9-category asset extractor (`Assets`), `MAIN`-world conservative 3D runtime probe, isolated Three.js glTF/GLB previewer, CSV/JSON/ZIP + 3D dependency ZIP exports.
- **Phase 5 (Design System Intelligence):** Single-pass rAF-batched `Design System` token extractor (4-tier provenance) and 10-section `Design MD` documentation + `.css`/`.json`/`.md` exports.
- **Phase 6 (Capture, Responsive & Visual Comparison):** `Capture` (visible, full-page scroll-stitch, region crop, extension-origin IndexedDB library, ZIP export), `Responsive` (editable presets, simulated viewport preview frame vs real `chrome.windows.update` resizing, `@media` breakpoints & layout audit), and `Visual Diff` (side-by-side, overlay, pixel diff, split wipe, dimension normalization, diff PNG export & saved comparisons).
- **Phase 7 (Website Cloning & Reconstruction Engine):** `Clone Page` (`K`) + optional `@wis/local-companion` (`127.0.0.1:47832` authenticated service with Playwright multi-page crawler, SSRF/DNS-rebinding & path-traversal defenses, bounded asset collector, React+TS+Vite reconstructor, visual fidelity validator, cancellation/retry, ZIP export, and standalone in-browser fallback).
- **Phase 7.2 (Responsive Studio & Clone Page Workspace Redesign):** Multi-device simultaneous Responsive Studio (`Side-by-Side`/`Grid`/`Free` pan, undo/redo, expanded confirmed/heuristic audits, two-size comparison, 10 built-in presets) and upgraded Clone Page studio (URL validation/normalization, include/exclude crawl filters, side-by-side HTML/CSS syntax previews, live viewport-resizable preview, and `.html` + `.zip` downloads).
- **Phase 8 (Accessibility Checker & WCAG 2.2 Audit Engine):** Lazy isolated-world `axe-core@4.14.1` (`MPL-2.0`) runner (`dist/a11y-runner.js`) + supplemental contrast/images/headings/landmarks/forms/ARIA/keyboard/target-size WCAG 2.2 A/AA engine (`accessibility-engine/`), multi-section `A11yPanel` (`Overview`, `Violations`, `Contrast`, `Keyboard`, `Images`, `Forms`, `Headings & Landmarks`, `ARIA`, `Needs Review`, interactive Manual Review Checklist), Highlight/Scroll/Inspect integration, transparent automated score + non-certification disclaimer, and JSON/Markdown/CSV exports.
- **Phase 9 (Animation Inspector & Motion Analysis Engine):** Zero-dependency `animation-engine/` + `AnimationPanel` (`Overview`, `Animations`, `Transitions`, `Timeline`, `Element Details`, `CSS Export`) discovering CSS `@keyframes`, active vs. configured transitions, Web Animations API handles, `prefers-reduced-motion` coverage, interactive `0.25×`–`4×` speed & playback controls, Highlight/Inspect/Visual Editor integration, and `.css`/`.json`/`.md` exports.
- **Phase 10 (Advanced Asset Library & Collections Workspace):** Consolidates and extends Phase 4 `inspection-engine/assets/` and `AssetLibraryPanel` (`asset-library`, shortcut `B`) with multi-selector & hash duplicate grouping, inline/external + downloadable/failed filters, IndexedDB collections (`asset-store.ts` with `url-reference` vs. `cached-preview` honesty and `30 MB` quota controls), image/SVG zoom previews, `Inspect`/`Design System` handoffs, and cancellable category-organized ZIP exports.
