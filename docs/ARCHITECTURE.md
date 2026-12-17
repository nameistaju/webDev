# System Architecture — Web Inspector Studio

## 1. Architectural Principles & Non-Negotiable Constraints

1. **Local-First & Zero Cloud:** No account, authentication, payment, telemetry, or cloud backend. All extracted data remains on the user's machine (`chrome.storage.local`, `IndexedDB`, and optional local filesystem exports via `local-companion`).
2. **Optional AI Only:** No mandatory AI key or endpoint. The **AI Slop** tool supports local heuristic design-linting offline by default, with strictly opt-in user-configured BYOK AI analysis if desired in a later phase.
3. **Strict Layer Separation:** Browser extension APIs (`chrome.*`), Shadow DOM UI (`toolbar`), pure DOM/CSS extraction engines, and Node.js Playwright services (`local-companion`) are strictly decoupled behind typed contracts.
4. **Minimal Chrome Permissions:** Never request `<all_urls>` permanently in `host_permissions`. Use `activeTab` + `scripting` + explicit user invocation, escalating to `optional_host_permissions` only with explicit user consent when cross-origin asset fetching or multi-tab workflows require it.
5. **No Fake Features:** Tools in the toolbar that belong to future phases are rendered with an explicit `planned` badge and non-destructive status popover — never mocked outputs.

---

## 2. High-Level System Topology

```mermaid
flowchart TB
  subgraph BrowserTab["Inspected Web Page (Active Tab)"]
    PageDOM["Host Page DOM & CSSOM"]
    MainProbe["MAIN World Probe (on-demand globals/tech check)"]
    subgraph IsolatedWorld["Content Script (ISOLATED World)"]
      Host["Top-Layer Shadow Host (popover=manual)"]
      ToolbarUI["toolbar (React 19 + Tailwind CSS)"]
      ContentEngines["DOM / CSS / Inspection / Measure / Visual-Edit / A11y / Responsive Engines"]
    end
  end

  subgraph ExtCore["Extension Background & Offscreen"]
    SW["extension-shell (MV3 Service Worker)"]
    Offscreen["Offscreen Document (OffscreenCanvas stitching / ZIP worker)"]
    Storage["chrome.storage.local + IndexedDB"]
  end

  subgraph LocalHost["Optional Local Companion (127.0.0.1:47832)"]
    CompanionAPI["local-companion (HTTP + WebSocket + Bearer Token)"]
    PW["Playwright Chromium + cloning-engine"]
    FS["Local Exports / ZIP / Preview Server"]
  end

  PageDOM <--> ContentEngines
  PageDOM -.-> MainProbe
  MainProbe -.-> ContentEngines
  Host --> ToolbarUI
  ToolbarUI <--> ContentEngines
  ContentEngines <-->|"Typed Runtime Messages"| SW
  SW <--> Offscreen
  SW <--> Storage
  SW <-->|"Explicit Clone / Deep Crawl Action"| CompanionAPI
  CompanionAPI --> PW --> FS
```

---

## 3. Module Boundaries (17 Independent Modules)

The codebase is organized as a modular TypeScript workspace (`packages/` or `src/modules/` + `companion/`) with strict import rules enforced by `tsconfig.json` path aliases and ESLint `no-restricted-imports`:

| Module | Environment | Responsibility | Allowed Dependencies |
| :--- | :--- | :--- | :--- |
| `shared-types` | Universal | Discriminated-union message contracts, Tool IDs, `ToolStatus` (`active` \| `planned`), settings, project snapshot schemas, error types | None (pure TS types) |
| `shared-utils` | Universal | Deterministic IDs, safe URL normalization, throttle/rAF batching, logger, invariant assertions, byte formatting | `shared-types` |
| `extension-shell` | SW / Offscreen / Popup | MV3 lifecycle (`chrome.action`, `chrome.commands`, `chrome.contextMenus`, `chrome.permissions`, `chrome.tabs`), message router, state persistence in `chrome.storage.local` / `session` | `shared-types`, `shared-utils`, `capture-engine` (SW orchestrator) |
| `toolbar` | Content Script (Shadow DOM) | Top-Layer host mount (`popover="manual"`), draggable floating dock, minimize/restore, theme toggle, shortcut handler, tool panels, toast/error boundary | `shared-types`, `shared-utils`, React, Lucide icons |
| `dom-engine` | Content Script (ISOLATED) | Element picking, CSS selector generation, DOM tree traversal, layer/z-index extraction, safe DOM mutation helpers with undo/redo command stack | `shared-types`, `shared-utils` |
| `css-engine` | Content Script / Pure | `getComputedStyle` diffing against browser defaults, CSS rule matching, `css-tree` AST parsing, `colord` color normalization & WCAG contrast, `@font-face` extraction | `shared-types`, `shared-utils`, `csstree`, `colord` |
| `inspection-engine` | Content Script | Coordinates `dom-engine` + `css-engine` for Inspect, Measure (distance/spacing/rulers), Box Model, Flex/Grid overlay geometry, and Animation (`getAnimations()`) inspection | `shared-types`, `shared-utils`, `dom-engine`, `css-engine` |
| `design-system-engine` | Content Script / Pure | Aggregates extracted colors, typography scales, spacing, radii, shadows into W3C Design Tokens (DTCG) and Design MD summaries | `shared-types`, `shared-utils`, `css-engine`, `dom-engine` |
| `asset-engine` | Content Script + SW | Discovers images, SVGs/sprites, fonts, videos, audio, CSS `url()` & 3D assets; tracks multi-DOM duplicate groups (`buildDuplicateGroups`); downloads individually or via cancellable category-organized ZIP (`fflate`); persists local collections/cached previews in IndexedDB (`asset-store.ts`) | `shared-types`, `shared-utils`, `css-engine`, `dom-engine`, `fflate` |
| `capture-engine` | Content Script + SW + Offscreen | Viewport, full-page scroll-stitching, region, and element captures using `chrome.tabs.captureVisibleTab` + `OffscreenCanvas`; visual comparison diffing | `shared-types`, `shared-utils`, `dom-engine` |
| `responsive-engine` | Content Script + SW | Breakpoint extraction from stylesheets, viewport preset simulation (embedded preview frame or `chrome.debugger` device emulation with consent), side-by-side layout checks | `shared-types`, `shared-utils`, `css-engine` |
| `visual-editing-engine` | Content Script | Edit Text (`contentEditable` with command-pattern Undo/Redo), Arrange (drag/reorder/flex-grid gap/margin visual tweaks), Swap Font (Google/local font injection) | `shared-types`, `shared-utils`, `dom-engine`, `css-engine` |
| `accessibility-engine` | Content Script (Lazy `ISOLATED`) | Lazy-injects `dist/a11y-runner.js` (`axe-core@4.14.1` MPL-2.0) on demand via `chrome.scripting.executeScript`; pairs with supplemental WCAG 2.2 contrast, image/alt, heading/landmark, form/ARIA, and keyboard/target-size audits bounded at 2,500 nodes, plus JSON/Markdown/CSV exports | `shared-types`, `shared-utils`, `dom-engine`, `css-engine`, `axe-core` (lazy Pass 3 bundle) |
| `animation-engine` | Content Script (Lazy Init) | Zero-dependency CSS `@keyframes`, active/configured transition, Web Animations API (`getAnimations()`), and `prefers-reduced-motion` inspector using `WeakRef` session handles, playback/speed controls, and CSS/JSON/Markdown exports | `shared-types`, `shared-utils`, `dom-engine` |
| `technology-detection-engine` | Content Script + MAIN probe | Original MIT-safe detector checking window globals (via `chrome.scripting.executeScript({ world: 'MAIN' })`), meta generators, DOM signatures, and script URLs | `shared-types`, `shared-utils` |
| `cloning-engine` | Pure / Content + Companion | Serializes live DOM + computed/matched CSSOM, rewrites asset paths, prepares hybrid clone payload for standalone ZIP or companion handoff | `shared-types`, `shared-utils`, `dom-engine`, `css-engine`, `asset-engine` |
| `local-companion` | Node.js Local Service | Localhost-only (`127.0.0.1`) HTTP/WS server driving Playwright Chromium for deep multi-page cloning, CORS-free asset downloading, path rewriting, preview server, and ZIP export | `shared-types`, `shared-utils`, `cloning-engine`, `export-engine`, Playwright |
| `export-engine` | Pure (Browser + Node) | Formats and packages ZIP (`fflate`), JSON, W3C Tokens, CSS variables, Markdown (`Design MD`), and PNG/WebP/SVG downloads | `shared-types`, `shared-utils`, `fflate` |

**Hard Boundary Rules:**
- `toolbar` **never** queries `document.*` of the host page directly or calls `chrome.tabs.*` / `chrome.scripting.*`; it communicates via typed controller actions and message dispatchers.
- Pure engines (`css-engine`, `design-system-engine`, `export-engine`) accept plain serializable inputs or DOM adapters so they can be unit-tested in Vitest without a live browser.
- `extension-shell` (SW) never holds durable state in module-level variables (MV3 service workers terminate after ~30s idle); all persistent state lives in `chrome.storage.local` / `chrome.storage.session` / `IndexedDB`.

---

## 4. Typed Message Contracts

All messages between `toolbar`/content scripts and `extension-shell` use a discriminated union in `shared-types`:

```typescript
export type ExtensionRequest =
  | { type: 'PING'; requestId: string }
  | { type: 'SETTINGS_GET'; requestId: string }
  | { type: 'SETTINGS_SET'; requestId: string; payload: Partial<StudioSettings> }
  | { type: 'TOOLBAR_STATE_SET'; requestId: string; payload: Partial<ToolbarUiState> }
  | { type: 'CAPTURE_VISIBLE_TAB'; requestId: string; payload: { format: 'png' | 'jpeg'; quality?: number } }
  | { type: 'PERMISSIONS_CHECK'; requestId: string; payload: { origins: string[] } }
  | { type: 'PERMISSIONS_REQUEST'; requestId: string; payload: { origins: string[] } }
  | { type: 'COMPANION_HEALTH'; requestId: string }
  | { type: 'COMPANION_CLONE_START'; requestId: string; payload: CloneJobRequest };

export type ExtensionResponse<T = unknown> =
  | { ok: true; requestId: string; data: T }
  | { ok: false; requestId: string; error: { code: ErrorCode; message: string } };
```

Background-to-content commands (e.g., action icon click, keyboard command `Alt+Shift+I`, context menu trigger) use a separate `ContentCommand` union (`TOGGLE_TOOLBAR`, `ACTIVATE_TOOL`, `DESTROY_TOOLBAR`). Every `onMessage` listener validates message shape at runtime using lightweight type guards before handling, and returns `true` for async responses.

---

## 5. Shadow DOM & Top-Layer Isolation Strategy

Injecting React + Tailwind CSS into arbitrary websites fails if host stylesheets bleed in (`* { box-sizing: ... }`, `button { ... }`) or extension styles leak out.

1. **Host Element (`<web-inspector-studio-root>`):**
   - Inline CSSOM styles with `!important`: `all: initial !important; position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; pointer-events: none !important; z-index: 2147483647 !important; background: transparent !important; border: 0 !important; margin: 0 !important; padding: 0 !important;`.
   - `el.popover = 'manual'` and `el.showPopover()` places the host in Chrome's **Top Layer** above all stacking contexts and immune to CSS `transform` / `filter` / `contain` on `<html>` or `<body>`.
   - A `MutationObserver` + `toggle` listener detects host `<dialog>` modals and temporarily re-parents the host inside the active top modal so the toolbar remains interactive when a modal makes `document.body` inert.
2. **Shadow Root (`mode: 'open'` in dev/test, configurable):**
   - Tailwind CSS v4 (or compiled CSS bundle imported via Vite `?inline`) is loaded into a constructable `CSSStyleSheet` (`sheet.replaceSync(cssText)`) and attached via `shadowRoot.adoptedStyleSheets = [sheet]`.
   - **Tailwind `:root` -> `:host` Remapping:** Because CSS `:root` resolves to `<html>` outside the Shadow DOM, our Vite/PostCSS build step rewrites `:root` variable declarations in the toolbar stylesheet to `:host`, ensuring all Tailwind theme tokens (`--color-*`, `--spacing`, `--font-*`) and `@property` fallbacks resolve inside the Shadow DOM.
   - Bundled self-hosted icon/UI fonts or system UI stack (`Inter` / `system-ui` / `JetBrains Mono`) avoid loading remote Google Fonts from inspected pages (which host CSP `font-src` would block).

---

## 6. Storage & Permission Model

### 6.1 Chrome Permissions (Minimalist MV3)
- **Required (`extension/public/manifest.json`):**
  - `activeTab`: Grants temporary script/capture access to the active tab only on explicit user action (toolbar icon click or `Alt+Shift+I` keyboard shortcut).
  - `scripting`: Injects `dist/content.js`, the on-demand `MAIN` world 3D runtime probe, and lazy `dist/a11y-runner.js` (`ISOLATED` world).
  - `storage`: Persists user settings, toolbar position, theme, and pinned state (`chrome.storage.local`).
- **Optional (`optional_host_permissions`):**
  - `http://127.0.0.1/*`: Requested only with explicit user action when enabling Local Companion (`@wis/local-companion`) multi-page cloning or high-DPR Playwright capture workflows.

### 6.2 Storage Partitioning
- `chrome.storage.local`: User preferences (`theme`, `cssUnit`, `colorFormat`, `companionPort`, `defaultExpandedMore`, responsive presets, companion config, and UI coordinates).
- `IndexedDB` inside extension origin (`web-inspector-studio-capture-db` & `web-inspector-studio-asset-db`): Local-only heavy storage with explicit quota bounds (Captures/Comparisons: `40 MB` / `24` captures / `12` comparisons; Asset Library: `30 MB` / `250` records / `25` collections).

---

## 7. Target Repository Folder Structure

```text
d:\webdev\
├── docs/                           # Phase 0 architecture, audit, roadmap, ADRs
│   ├── adr/                        # Architectural Decision Records
│   ├── OPEN_SOURCE_AUDIT.md
│   ├── ARCHITECTURE.md
│   ├── FEATURE_SPECIFICATION.md
│   ├── IMPLEMENTATION_ROADMAP.md
│   └── TECHNICAL_DECISIONS.md
├── extension/                      # Chrome Extension (MV3)
│   ├── public/
│   │   ├── manifest.json
│   │   └── icons/                  # Generated 16, 32, 48, 128 PNGs
│   ├── src/
│   │   ├── a11y/                   # On-demand isolated-world axe-core runner (Pass 3 IIFE)
│   │   ├── background/             # extension-shell service worker
│   │   ├── content/                # Content script entry + Shadow DOM host
│   │   ├── offscreen/              # Offscreen document for canvas/heavy jobs
│   │   ├── popup/                  # Lightweight fallback / permissions & companion status
│   │   └── modules/
│   │       ├── toolbar/            # React + Tailwind floating UI (dock, panels, settings)
│   │       ├── inspection-engine/
│   │       ├── dom-engine/
│   │       ├── css-engine/
│   │       ├── design-system-engine/
│   │       ├── asset-engine/
│   │       ├── capture-engine/
│   │       ├── responsive-engine/
│   │       ├── visual-editing-engine/
│   │       ├── accessibility-engine/
│   │       ├── animation-engine/
│   │       ├── technology-detection-engine/
│   │       ├── cloning-engine/
│   │       └── export-engine/
│   ├── tests/
│   │   ├── unit/                   # Vitest unit & contract tests
│   │   └── e2e/                    # Playwright unpacked extension tests
│   ├── vite.config.ts
│   ├── tsconfig.json
│   └── package.json
├── packages/                       # Shared pure TypeScript packages (workspace)
│   ├── shared-types/
│   └── shared-utils/
├── companion/                      # Phase 3+ Node.js + Playwright local companion
│   ├── src/
│   │   ├── server.ts
│   │   ├── playwright-runner.ts
│   │   ├── asset-fetcher.ts
│   │   └── zip-packager.ts
│   └── package.json
├── package.json                    # npm workspaces root + unified scripts
├── eslint.config.js
└── .prettierrc
```

---

## 8. Technical Limitations & Mitigations

| Limitation | Cause | Mitigation |
| :--- | :--- | :--- |
| **Strict Host CSP** (`script-src`, `style-src`, `font-src`) | Host pages block inline scripts, remote fonts, or `<style>` tags | Isolated world content scripts bypass page `script-src`; use constructable `CSSStyleSheet` (`adoptedStyleSheets`) and system/bundled fonts; avoid `eval()` / `new Function()`. |
| **Tailwind `:root` inside Shadow DOM** | `:root` matches `<html>`, not ShadowRoot | PostCSS transform remapping `:root` -> `:host` in Shadow DOM CSS bundle; test computed styles in Playwright E2E. |
| **MV3 Content Script ESM Chunks** | `chrome.scripting.executeScript` fails on ES `import` statements in classic content scripts | Separate Vite build pass for content script outputting a single self-contained IIFE bundle (`dist/content.js`). |
| **Cross-Origin Stylesheets (`cssRules` SecurityError)** | Accessing `sheet.cssRules` on third-party CDN stylesheets throws `SecurityError` unless `crossorigin="anonymous"` | Catch `SecurityError`, inspect computed styles via `getComputedStyle`, and fetch raw stylesheet text via background worker (with user-approved host permission) or `local-companion`. |
| **Closed Shadow DOM & Cross-Origin `<iframe>`** | `el.shadowRoot` is `null` on `mode: 'closed'`; cross-origin iframes are isolated by Site Isolation | Traverse open shadow roots recursively (`composedPath()`); explicitly report cross-origin iframe boundaries rather than failing silently. |
| **Pinned-Body SPAs in Full-Page Capture** | Sites like Notion/Gmail scroll an inner `<div>` rather than `window` | Detect primary scroll container (`scrollHeight > clientHeight`) and scroll/stitch it cleanly, restoring scroll positions on completion. |
| **Tainted `<canvas>` / `captureVisibleTab` Rate Limits** | Chrome throttles `captureVisibleTab` (~2 calls/sec quota in Chromium) | Implement adaptive pacing/backoff in `capture-engine` between scroll steps; surface progress indicator to user. |
| **Protected Chrome URLs (`chrome://`, Chrome Web Store)** | Chrome forbids scripting on internal/store pages | Detect restricted URLs in `extension-shell` before injection and show clear feedback badge/popup message. |
| **`activeTab` Expiration on Side Panel / Reload** | `activeTab` is tied to the tab's current origin/gesture | Re-inject on user command; prompt for optional host permission only when multi-navigation workflows (like Responsive reload or full-site cloning) need persistent access. |
