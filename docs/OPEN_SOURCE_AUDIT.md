# Open-Source Audit — Web Inspector Studio

**Audit Date:** 2026-12-06  
**Scope:** Evaluation of four candidate repositories specified in the engineering brief plus open-source alternatives across all seven core inspection/cloning domains.  
**Verification Standard:** Repository existence, directory layout, `LICENSE` files, `package.json` manifests, `manifest.json` files, and commit histories were queried directly via the GitHub REST API and raw repository files. No license or maintenance status was assumed from search snippets.

---

## 1. Executive Summary & Licensing Matrix

| Target / Domain | Repository | Verified `LICENSE` File | Latest Push (UTC) | Decision |
| :--- | :--- | :--- | :--- | :--- |
| Candidate 1 (Inspector) | `vanisov/lidar` | **MIT** | 2026-11-10 | **Adapt patterns** (Top-layer Shadow DOM host, core geometry/layout math, Vitest + Playwright extension test structure) |
| Candidate 2 (Cloner) | `Nightteye/uncage` | **MIT** | 2026-11-10 | **Adapt architecture** (Staged Playwright clone pipeline, export report; drop stealth plugins and heavy native deps) |
| Candidate 3 (Capture) | `pghqdev/OpenScreenShot` | **MIT** | 2026-10-25 | **Adapt patterns** (`activeTab` + `scripting` + `captureVisibleTab` scroll/element capture & offscreen stitching) |
| Candidate 4 (Cloner) | `Yash-Marathe/UI-Replica` | **NONE** (`readme.md` claims MIT, no `LICENSE` file exists) | 2024-10-18 | **Reject** (No legal license grant; unmaintained; naive CORS-failing HTML/CSS scraper) |
| Alt: Single-File Archiver | `gildas-lormeau/SingleFile` | **AGPL-3.0** | 2026-12-05 | **Do not copy code** (AGPL-3.0 copyleft); study serialization edge cases only |
| Alt: Tech Detection | `enthec/webappanalyzer` | **GPL-3.0** | 2026-12-01 | **Do not copy code/signatures** (GPL-3.0 copyleft); implement independent MIT signature engine |
| Alt: Accessibility | `dequelabs/axe-core` | **MPL-2.0** | 2026-12-05 | **Reuse as npm dependency** (Unmodified library usage allowed under MPL-2.0; lazy-load on demand) |
| Alt: Design Tokens | `dembrandt/dembrandt` | **MIT** | 2026-12-06 | **Adapt heuristics** (W3C DTCG token grouping & computed-style extraction patterns) |
| Alt: CSS AST & Analysis | `csstree/csstree` | **MIT** | 2026-09-16 | **Reuse as npm dependency** (CSS parsing, AST traversal, `@font-face` / `url()` rewriting) |
| Alt: CSS Metrics | `projectwallace/css-analyzer` | **MIT** | 2026-12-06 | **Reuse / Adapt** (Stylesheet complexity, color/font/token aggregation metrics) |
| Alt: DOM Screenshot | `qq15725/modern-screenshot` | **MIT** | 2026-04-16 | **Reuse optionally** as fallback for offscreen node capture when `captureVisibleTab` cannot isolate |
| Alt: Color Utilities | `omgovich/colord` | **MIT** | 2026-12-05 | **Reuse as npm dependency** (Color parsing, HEX/RGB/HSL/OKLCH conversion, WCAG contrast) |
| Alt: ZIP Packaging | `101arrowz/fflate` | **MIT** | 2026-05-16 | **Reuse as npm dependency** (Browser + Node compatible, tiny footprint; preferred over `Stuk/jszip` `NOASSERTION` dual-license) |
| Alt: CSS Inspector Ref | `aymenhmaidiwastaken/Css-Sniffer` | **MIT** | 2026-03-09 | **Reference only** (Small 14-star repo; verify/build our own strongly typed CSS engine) |

---

## 2. Candidate Repository Deep Audits

### 2.1 `vanisov/lidar` — Precision CSS & Layout Inspector

- **Existence & Activity:** Public repository (`https://github.com/vanisov/lidar`), TypeScript, created 2026-10-06, last pushed 2026-11-10 (`v1.1.0`). Active CI/CD, changelog, unit tests (`vitest`), and E2E Playwright extension tests.
- **License:** Verified `LICENSE` file in root: **MIT License** (`Copyright (c) 2026 Vlad Anisov`).
- **Source Structure:**
  - `src/background.ts`, `src/blocked.ts`, `src/content/index.ts`, `src/content/mount.tsx`
  - `src/content/core/`: `boxes.ts`, `breakpoints.ts`, `clipboard.ts`, `color.ts`, `describe.ts`, `fonts.ts`, `geometry.ts`, `host.ts`, `inspect.ts`, `keys.ts`, `layout.ts`, `overlay.ts`, `paint.ts`, `platform.ts`, `rulers.ts`, `screenshot.ts`, `settings.ts`, `snapshot.ts`, `spread.ts`, `store.ts`
  - `src/content/ui/`: Preact components (`dock/`, `panel/`, `settings/`)
  - `static/manifest.json`, `build.mjs` (esbuild), `test/unit/`, `test/e2e/`
- **Dependencies & Security Concerns:**
  - Runtime dependencies: `@preact/signals`, `preact` (minimal, zero external network calls).
  - Dev dependencies: `@playwright/test`, `@types/chrome`, `@types/node`, `esbuild`, `typescript`, `vitest`.
  - Security/Privacy posture: Strong (`PRIVACY.md` states zero analytics, zero network requests, no `<all_urls>` host permissions; uses `activeTab` + `scripting`).
- **Useful Reusable Modules / Patterns:**
  - `src/content/core/host.ts`: Creates a `<lidar-root>` host with inline `!important` reset CSS (`all:initial`, `position:fixed`, `inset:0`, `pointer-events:none`), attaches a Shadow DOM, and calls `el.showPopover()` (`popover="manual"`) to place the UI in Chrome's **Top Layer**, immune to page `z-index` and `transform` on `<html>`. Includes a `MutationObserver` + `toggle` listener to re-enter the Top Layer when page `<dialog>` modals open.
  - Pure geometry/measurement modules (`boxes.ts`, `geometry.ts`, `rulers.ts`, `spread.ts`, `layout.ts`) and Vitest + Playwright extension fixture pattern.
- **Limitations & Integration Complexity:**
  - Built on **Preact + Signals + esbuild**, whereas our project mandates **React + TypeScript + Vite + Tailwind CSS**. Direct UI component reuse is not appropriate.
  - Covers only Inspect, Measure, Rulers, Flex/Grid overlay, Color Picker, and basic Viewport Screenshot. Lacks cloning, Design MD, Asset Library, Edit Text, Swap Font, Tech Stack, Accessibility, Animation Inspector, Visual Comparison, and Local Companion integration.
- **Decision:** **Adapt patterns (do not fork).** Re-implement cleanly in our React + Vite + Tailwind architecture while adapting the Top-Layer Shadow DOM mounting pattern (`popover="manual"` + dialog restacking) and unit/E2E Playwright test harness design.

---

### 2.2 `Nightteye/uncage` — Local Playwright Website Cloner

- **Existence & Activity:** Public repository (`https://github.com/Nightteye/uncage`), TypeScript, 57 stars, created 2026-08-24, last pushed 2026-11-10 (`v1.1.0`). Includes Dependabot and CodeQL workflows.
- **License:** Verified `LICENSE` file in root: **MIT License** (`Copyright (c) 2026 Uncage Contributors`).
- **Source Structure:**
  - `bin/uncage.js`, `src/index.ts`, `src/pipeline.ts`
  - `src/extractor.ts`, `src/optimizer.ts`, `src/parser.ts`, `src/assembler.ts`, `src/output-cleanup.ts`
  - `src/formats/`: `html.ts`, `react-js.ts`, `react-ts.ts` (note: README states React TSX/JSX cloner was paused indefinitely in favor of clean static HTML/CSS/JS)
  - `src/crawl-policy.ts`, `src/export-report.ts`, `src/plugins.ts`, `src/server.ts`, `src/wizard.ts`
- **Dependencies & Security Concerns:**
  - Runtime dependencies: `@inquirer/prompts`, `archiver`, `cheerio`, `commander`, `cssnano`, `playwright`, `playwright-extra`, `postcss`, `puppeteer-extra-plugin-stealth`, `purgecss`, `sharp`, `tsx`.
  - **Security & Policy Concerns:**
    1. Bundles `playwright-extra` + `puppeteer-extra-plugin-stealth` (anti-bot/anti-detection evasion). Our Non-Negotiable Rules and security posture avoid anti-bot/stealth bypass tooling; standard `playwright` Chromium is sufficient and clean for cloning authorized/user-inspected sites.
    2. `sharp` introduces native C++/libvips binary installation friction across platforms (especially Windows).
    3. `src/pipeline.ts` executes target-site JS in Playwright; local companion service must isolate output directories against path traversal and restrict CORS/origin to the extension + localhost.
- **Useful Reusable Modules / Patterns:**
  - Staged pipeline design (`extract` -> `optimize` -> `compile` -> `assemble`) with progress event streaming.
  - `export-report.ts` pattern: tracking captured pages, downloaded assets, missing references, and unresolved external URLs.
  - `crawl-policy.ts`: honoring `robots.txt` and depth/rate limits.
- **Limitations & Integration Complexity:**
  - Standalone CLI/Web UI (`localhost:8787`), no Chrome extension bridge, no live active-tab DOM snapshot handoff (meaning authenticated or already-interacted client state in the user's open Chrome tab cannot be captured by a fresh headless Playwright navigation alone).
- **Decision:** **Adapt architecture; independently implement `cloning-engine` & `local-companion`.** Use official `playwright` (without stealth plugins), `postcss`/`csstree`, `cheerio`, and `fflate` for ZIP streaming, and support **hybrid cloning**: capturing live DOM/computed state from the extension *plus* Playwright/companion resource fetching & path rewriting.

---

### 2.3 `pghqdev/OpenScreenShot` — Privacy-First MV3 Screenshot Extension

- **Existence & Activity:** Public repository (`https://github.com/pghqdev/OpenScreenShot`), TypeScript, 97 stars, created 2026-07-04, last pushed 2026-10-25 (`v2.5.2`). Active CI, browser smoke tests including `axe-core`, Prettier/ESLint, Chrome + Firefox releases.
- **License:** Verified `LICENSE` file in root: **MIT License** (`Copyright (c) 2026 OpenScreenShot @PGHQdev`).
- **Source Structure:**
  - `manifest.json` (MV3, `minimum_chrome_version: 116`)
  - `src/background/`: `index.ts`, `capture-progress.ts`, `recording.ts`
  - `src/content/`: `capture-overlay.ts`, `element-select.ts`, `region-select.ts`, `scroll-capture.ts`, `clipboard.ts`
  - `src/offscreen/`: `engine.ts`, `index.html`, `mime.ts`
  - `src/editor/`: full annotation/crop/PDF/export editor; `src/popup/`, `src/control/`, `src/recorder/`
- **Dependencies & Security Concerns:**
  - Runtime: `preact`.
  - Dev: `@crxjs/vite-plugin`, `axe-core`, `fake-indexeddb`, `vite`, `vitest`, `eslint`, `prettier`, `sharp`, `typescript`.
  - Security/Privacy posture: Excellent. Manifest uses `activeTab`, `scripting`, `storage`, `unlimitedStorage`, `offscreen` with empty `host_permissions` and `optional_host_permissions: ["<all_urls>"]`.
- **Useful Reusable Modules / Patterns:**
  - `src/content/scroll-capture.ts` + `src/background/index.ts` orchestration:
    - Self-contained injectable functions for `chrome.scripting.executeScript({ func })`.
    - Detecting inner scroll containers (`data-oss-scroller`) when `<body>` is pinned (Gmail/Notion/SPAs).
    - Expanding inner scrollable boxes (`data-oss-expanded`) and restoring them after capture.
    - Hiding fixed/sticky elements during scroll-stitching tiles so headers don't repeat down full-page captures.
    - Respecting Chromium canvas size limits (`MAX_CANVAS_HEIGHT_PX`, `MAX_CAPTURE_PARTS`) and delegating heavy canvas stitching to an MV3 `offscreen` document.
- **Limitations & Integration Complexity:**
  - Built with Preact and standalone popup/editor pages rather than an integrated floating React Shadow DOM studio toolbar.
- **Decision:** **Adapt capture architecture & edge-case handling.** Implement `capture-engine` in TypeScript using `chrome.tabs.captureVisibleTab` + `OffscreenCanvas` (via MV3 offscreen document) and adopt the scroll-container detection, sticky-element suppression, and tile-stitching algorithms.

---

### 2.4 `Yash-Marathe/UI-Replica` — Single-File Cloning Extension

- **Existence & Activity:** Public repository (`https://github.com/Yash-Marathe/UI-Replica`), JavaScript, 10 stars, created 2024-09-23, last pushed 2024-10-18. Total of 5 commits in a single day; includes a prebuilt `UI Replica.zip` committed in repo root.
- **License:** **UNLICENSED / INVALID CLAIM.** `readme.md` claims "This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details", **but no `LICENSE` file exists in the repository** and GitHub API returns `license: null`.
- **Source Structure:** 7 files in `src/` (`manifest.json`, `background.js` [empty], `content.js`, `popup.html`, `popup.js`, `styles.css`, `icon.png`).
- **Dependencies & Security Concerns:**
  - Manifest declares `host_permissions: ["<all_urls>"]` unnecessarily alongside `activeTab`.
  - `src/content.js` injects external CSS directly into `<style>` tags without sanitization and performs raw regex URL replacement.
- **Limitations:**
  - Cannot fetch cross-origin stylesheets (calls `fetch()` from page context without background proxy, hitting CORS failures).
  - Only processes `<link rel="stylesheet">` and `<img>` elements; ignores `@font-face`, `@import`, CSS `background-image`, `srcset`, `<picture>`, `<svg><use>`, `<video>`, Shadow DOM, and canvas.
  - Strips all `<script>` tags indiscriminately and creates a single inline HTML file rather than a structured project/ZIP.
- **Decision:** **Reject completely.** Missing `LICENSE` file prohibits reuse, codebase is unmaintained, and the implementation is too naive for production use.

---

## 3. Domain-by-Domain Open-Source Alternatives Evaluation

### 3.1 Website Cloning
- **`gildas-lormeau/SingleFile`** (23,094 stars, active 2026-12-05, **AGPL-3.0**): Gold standard for in-browser serialization (`@import`, srcset, shadow DOM, fonts, blob/canvas snapshots). **Cannot reuse or copy code** because AGPL-3.0 is strong network copyleft.
- **Decision:** Independently implement `cloning-engine` (in-browser DOM/CSSOM serializer) + `local-companion` (Node.js + **Playwright** MIT/Apache-2.0 + **Cheerio** MIT + **css-tree** MIT + **fflate** MIT) using clean staged resource fetching and path rewriting.

### 3.2 DOM Inspection & CSS Extraction
- **`csstree/csstree`** (2,133 stars, pushed 2026-09-16, **MIT**): Fast, spec-compliant CSS parser/walker/generator. Ideal for parsing stylesheets, extracting `@font-face` rules, resolving `url(...)` references, and computing token usage without fragile regexes.
- **`projectwallace/css-analyzer`** (369 stars, pushed 2026-12-06, **MIT**): Clean TypeScript analyzer for stylesheet stats, selectors, colors, font sizes, and specificity.
- **`aymenhmaidiwastaken/Css-Sniffer`** (14 stars, pushed 2026-03-09, **MIT**): Lightweight reference for hover CSS extraction and export formatting, though too small/early-stage to depend on directly.
- **Decision:** Independently implement `dom-engine` and `css-engine` using browser native APIs (`getComputedStyle`, `document.styleSheets`, `CSSStyleRule`, `getAnimations()`) augmented by **`css-tree`** (MIT) for stylesheet AST parsing/rewriting.

### 3.3 Technology Detection
- **`enthec/webappanalyzer`** (622 stars, pushed 2026-12-01, **GPL-3.0**): Community fork of Wappalyzer signatures after Wappalyzer went proprietary. **Licensed GPL-3.0** — embedding its JSON signature database or driver code would subject our extension to GPL-3.0 copyleft requirements.
- **Decision:** **Independently implement** `technology-detection-engine` with an original, typed signature matcher (checking DOM globals via `MAIN`-world isolated probe, meta tags, script/stylesheet URLs, HTML attributes, and response headers when available) under our own codebase without copying GPL-3.0 rule files.

### 3.4 Screenshot Capture
- **Native Chrome MV3 Capture (`chrome.tabs.captureVisibleTab` + `OffscreenCanvas` / `chrome.offscreen`)**: Zero-dependency, pixel-accurate rendering (handles WebGL, `<video>`, cross-origin iframes, custom fonts, and `backdrop-filter` accurately unlike DOM-to-SVG libraries).
- **`qq15725/modern-screenshot`** (2,100 stars, pushed 2026-04-16, **MIT**): Useful as an optional secondary fallback when isolating a specific DOM node whose background overlaps siblings, though `captureVisibleTab` + bounding-rect cropping avoids CORS/font-tainting bugs.
- **Decision:** Primary capture via native `chrome.tabs.captureVisibleTab` + `OffscreenCanvas` cropping/stitching (adapting OpenScreenShot's scroll/sticky-element handling); evaluate `modern-screenshot` (MIT) only if isolated-node transparent-background export is added later.

### 3.5 Accessibility Analysis
- **`dequelabs/axe-core`** (7,984 stars, pushed 2026-12-05, **MPL-2.0**): Industry-standard WCAG 2.1/2.2 rule engine. MPL-2.0 permits linking/bundling the unmodified library inside our extension (any modifications to `axe-core` files themselves would remain MPL-2.0, which we do not need to modify).
- **Decision:** **Reuse `axe-core`** as an unmodified dependency in `accessibility-engine`, **lazy-injected** via `chrome.scripting.executeScript` only when the user opens the Accessibility tool (keeping the base toolbar content script lean). Combine with **`colord`** (`a11y` plugin, MIT) for live contrast inspection in the Inspect/Colors tools.

### 3.6 Design Token Extraction & Color Science
- **`dembrandt/dembrandt`** (4,164 stars, pushed 2026-12-06, **MIT**): Demonstrates strong heuristics for clustering semantic vs raw color palettes, typography scales, border radii, shadows, and exporting W3C Design Tokens (DTCG) + Markdown summaries.
- **`omgovich/colord`** (1,910 stars, pushed 2026-12-05, **MIT**): Zero-dependency, 2KB color conversion (`hex`, `rgb`, `hsl`, `lch`, `lab`) and WCAG contrast calculation (`colord/plugins/a11y`).
- **Decision:** **Reuse `colord`** (MIT) in `css-engine` / `design-system-engine`; **adapt extraction heuristics** from `dembrandt` (MIT) for W3C Design Tokens, CSS variables, and Design MD generation.

### 3.7 Archive / ZIP Export
- **`101arrowz/fflate`** (3,123 stars, pushed 2026-05-16, **MIT**) vs **`Stuk/jszip`** (10,407 stars, `NOASSERTION` dual MIT/GPLv3).
- **Decision:** **Reuse `fflate`** (MIT) across both the extension (`export-engine`, `asset-engine`) and `local-companion` for fast, streaming, zero-dependency ZIP creation.
