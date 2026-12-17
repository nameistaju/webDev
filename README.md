<p align="center">
  <img src="docs/assets/logo.png" alt="Web Inspector Studio Logo" width="112" height="112" />
</p>

<h1 align="center">Web Inspector Studio</h1>

<p align="center">
  Local-first Manifest V3 Chrome extension for website inspection, Stitch-compatible <code>DESIGN.md</code> extraction, visual editing, responsive testing, motion analysis, and AI reconstruction.
</p>

## Current Release Summary (21 / 21 Tools Ready)

- **Main Toolbar (14 Ready):** `Inspect` (`I`), `Clone Page` (`K`), `Design MD` (`D`), `Assets` (`A`), `Colors` (`C`), `Fonts` (`F`), `Measure` (`M`), `Edit Text` (`T`), `Capture` (`P`), `Responsive` (`R`), `Arrange`, `Swap Font`, `AI Slop`, `Tech Stack` (`X`).
- **More Tools (7 Ready):** `Flex & Grid` (`G`), `Accessibility` (`Y`), `Design System` (`S`), `Visual Diff` (`V`), `DOM Layers` (`L`), `Animations` (`N`), `Asset Library` (`B`).
- **Key Highlights:**
  - **Stitch-Compatible `DESIGN.md` + Rebuild Prompts:** YAML token frontmatter (`{colors.*}` cross-references), tonal color naming, primary/ghost button variants, single-section **Recreate Section** prompt, and explicit `Do's and Don'ts`.
  - **Semantic Vocabulary & Prompt Translator:** Hover/select UI term pills (e.g., _Hit Area / Touch Target_, _Glassmorphism_, _Inner Rim Highlight_), plain-English → pro prompt translator, and searchable `Ctrl+K` UI glossary.
  - **Motion & `:hover` State Deltas:** Single-pass CSSOM extraction of `:hover`/`:focus-visible` rules, inline SVG `cubic-bezier` curves, scroll-driven cues, GPU layout-thrash warnings, and 1-click **Copy Motion Spec**.
  - **Panel-Free Direct Editing:** Inline `Edit Text` and drag-to-move `Arrange` with arrow-key nudging (`Shift` = 8px), right-click reversible hide, and `Ctrl+Z`/`Ctrl+Y` undo/redo.
  - **Colors (`HEX | RGB | HSL | OKLCH`) & Live Font Specimens:** Color-area distribution strip, 2-column swatches, WCAG contrast quick-check, and live custom specimen previews.
  - **Responsive Studio & Full-Tab Popout:** Realistic hardware bezels (iPhone, iPad, MacBook), CSSOM-preserving dark-mode snapshots, and a zero-permission full-tab extension view (`responsive.html`) immune to host-page CSP.
  - **Optional Local Companion & Private MCP:** Loopback-only (`127.0.0.1`), Windows DPAPI-encrypted API key storage (Google Gemini 2.5 Flash + optional Colab Qwen3-VL / OpenAI-compatible router), and stdio MCP server for Antigravity.
- **Minimal Permissions (`extension/public/manifest.json`):** `permissions: ["activeTab", "scripting", "storage"]` and user-consented `optional_host_permissions: ["http://127.0.0.1/*"]` (no permanent `<all_urls>`, no `webRequest`, no background page scraping).

---

## Earlier Phase Notes

## Phase 10 Status (Advanced Asset Library & Collections Workspace)

- **Ready in Phases 1–10 (17 Tools):** `Inspect` (`I`), `Clone Page` (`K`), `Design MD` (`D`), `Assets` (`A`), `Colors` (`C`), `Fonts` (`F`), `Measure` (`M`), `Edit Text` (`T`), `Capture` (`P`), `Responsive` (`R`), `Flex & Grid` (`G`), `Accessibility` (`Y`), `Design System` (`S`), `Visual Diff` (`V`), `DOM Layers` (`L`), `Animations` (`N`), and **Advanced Asset Library** (`Asset Library`, `B`).
- **Planned Remaining (4 Tools):** `Arrange`, `Swap Font`, `Tech Stack`, `AI Slop` (honestly shown as planned workspace cards).

### Advanced Asset Library Reuse, Persistence & Limitations

- **Single Unified Engine:** Extends Phase 4's existing `asset-scanner`, `asset-deduplicator`, `asset-filters`, `asset-exporter`, and lazy Three.js previewer rather than adding duplicate scanners or ZIP packers (see [ADR-008](docs/adr/2026-12-10-advanced-asset-library-collections.md)).
- **IndexedDB Collections & Storage:** Persists collections and optional inline/data preview caches in extension IndexedDB (`web-inspector-studio-asset-db`, `30 MB` / `250` records / `25` collections limit), explicitly distinguishing remote URL references from cached offline preview bytes. Clearing cache never touches external sites or local user files outside extension storage.

## Phase 9 Status (Animation Inspector & Motion Analysis Engine)

- **Ready in Phases 1–9:** MV3 service worker shell (`activeTab`, `scripting`, `storage`, plus user-consented `optional_host_permissions: ["http://127.0.0.1/*"]`), Top-Layer Shadow DOM floating toolbar, Core Inspection (Phase 2), Visual Editing (Phase 3), Asset Intelligence & 3D (Phase 4), Design System & Design MD (Phase 5), Capture / Responsive / Visual Diff (Phase 6), Clone Page & Local Companion (Phase 7), Accessibility Checker (Phase 8), and **Animation Inspector** (`Animations`, `N`).
- **Planned Remaining:** `Arrange`, `Swap Font`, `Tech Stack`, `Asset Library`, `AI Slop`.

### Animation Engine Coverage & Limitations

- **Supported Discovery:** Inspects runtime `CSSAnimation`, runtime `CSSTransition` (clearly separated from configured idle CSS `transition-*` declarations), Web Animations API (`document.getAnimations()` including unattached targets), multi-layer animations per element, and `@keyframes` rules (including nested `@media` blocks) within the existing `2,500`-node `scanAccessibleDom` cap.
- **Playback, Keyframes & Reduced Motion:** Supports interactive Play/Pause/Reverse/Restart/Cancel, `0.25×`–`4×` speed presets, live `requestAnimationFrame` timeline scrubbing only while viewing the Timeline tab, keyframe property inspection, `prefers-reduced-motion` rule auditing, Highlight/Scroll/Inspect/Visual Editor handoff, and `.css`/`.json`/`.md` exports. Cross-origin stylesheets throwing `SecurityError` and JS `rAF` loops outside CSS/WAAPI are reported as explicit limitations without fabrication (see [ADR-007](docs/adr/2026-12-10-animation-inspector-motion-analysis.md)).

## Phase 8 Status (Accessibility Checker & WCAG 2.2 Audit Engine)

- **Ready in Phases 1–8:** MV3 service worker shell (`activeTab`, `scripting`, `storage`, plus user-consented `optional_host_permissions: ["http://127.0.0.1/*"]`), Top-Layer Shadow DOM floating toolbar, Core Inspection (Phase 2), Visual Editing (Phase 3), Asset Intelligence & 3D (Phase 4), Design System & Design MD (Phase 5), Capture / Responsive / Visual Diff (Phase 6), Clone Page & Local Companion (Phase 7), and **Accessibility Checker** (`Accessibility`, `Y`, lazy `axe-core@4.14.1` MPL-2.0 + supplemental WCAG 2.2 A/AA audits).
- **Planned Remaining:** `Arrange`, `Swap Font`, `Tech Stack`, `Animations`, `Asset Library`, `AI Slop`.

### Accessibility Engine Coverage & License Disclosure

- **Lazy Isolated-World Execution:** Opens without loading `axe-core` upfront; clicking **Run Audit** dynamically injects `dist/a11y-runner.js` into Chrome's `ISOLATED` content script world using existing `activeTab` + `scripting` permissions (never exposed to host page `MAIN` world, never bundled in `dist/content.js`).
- **Scope & Honest Non-Certification:** Evaluates automated WCAG 2.0/2.1/2.2 Level A/AA checks (`axe-core` + custom contrast, heading/landmark, form/ARIA, and keyboard/focus/target-size audits bounded at `2,500` nodes). Automated tools cannot determine contextual `alt` accuracy, reading comprehension, full keyboard/screen-reader workflows, or legal compliance — all findings clearly distinguish confirmed violations from `Needs Review` items and include an interactive Manual Review Checklist.
- **Third-Party Attribution:** Integrates unmodified `axe-core@4.14.1` licensed under **MPL-2.0** (`dequelabs`); see [ADR-006](docs/adr/2026-12-07-accessibility-engine-and-axe-core-license.md) and [OPEN_SOURCE_AUDIT.md](docs/OPEN_SOURCE_AUDIT.md).

## Phase 7 Status (Website Cloning & Reconstruction Engine)

- **Ready in Phases 1–7:** MV3 service worker shell (`activeTab`, `scripting`, `storage`, plus user-consented `optional_host_permissions: ["http://127.0.0.1/*"]`), Top-Layer Shadow DOM floating toolbar, Core Inspection (Phase 2), Visual Editing (Phase 3), Asset Intelligence & 3D (Phase 4), Design System & Design MD (Phase 5), Capture / Responsive / Visual Diff (Phase 6), and **Clone Page & Local Companion** (`Clone Page`, `K`).
- **Planned Remaining:** `Arrange`, `Swap Font`, `Tech Stack`, `Accessibility`, `Animations`, `Asset Library`, `AI Slop`.

### Local Companion Setup & Troubleshooting (`@wis/local-companion`)

Web Inspector Studio works standalone in the browser for single-page React+Vite reconstruction, or pairs with the optional local Node companion (`companion/`) for multi-page Playwright discovery, local binary asset collection, and visual fidelity comparison:

```bash
npm run build:companion
npm --workspace=companion run start
```

1. Copy the 64-character bearer token printed by the companion terminal (persisted at `~/.web-inspector-studio/companion-config.json`).
2. In the browser extension, open **Clone Page** (`K`) -> **Companion**, paste the token, click **Grant 127.0.0.1 Host Access** if prompted, and click **Save & Test**.
3. **Security Defaults:** Binds strictly to `127.0.0.1:47832`, validates `chrome-extension://*` origins, rejects private/loopback/metadata network destinations by default (opt-in required for local dev servers), and writes projects strictly inside `~/.web-inspector-studio/exports`.
4. **Generated Project Usage:** Unzip or open the exported folder (`cd <output-dir> && npm install && npm run dev` or `npm run build`). All cloned sites are visual/structural approximations—backend APIs, login flows, DRM/CORS-blocked assets, and original proprietary scripts are never bypassed or recovered.
5. **Troubleshooting:** If `Check` fails, verify the companion process is listening on `127.0.0.1:47832`, ensure Playwright Chromium is installed (`npx playwright install chromium`), check that `http://127.0.0.1/*` optional permission is granted, and verify the exact token matches `~/.web-inspector-studio/companion-config.json`.

## Phase 6 Status (Capture, Responsive Testing & Visual Comparison)

- **Ready in Phases 1–6:** MV3 service worker shell (`activeTab`, `scripting`, `storage`), direct extension icon toggle (`Alt+Shift+I`), Top-Layer Shadow DOM floating toolbar, reusable inspection engine (`Inspect`, `Colors`, `Fonts`, `Measure`, `DOM Layers`, `Flex & Grid`), live visual editing engine (`Edit Text` + `Visual Edit` panel), Asset Intelligence (`Assets` tool), Design System Intelligence (`Design System` + `Design MD`), and **Capture / Responsive Testing / Visual Comparison** (`Capture`, `Responsive`, `Visual Diff`).
- **Planned Remaining:** `Arrange`, `Swap Font`, `Tech Stack`, `Clone Page` + `local-companion`, `Accessibility`, `Animations`, `Asset Library`, `AI Slop`.

### Capture, Responsive & Visual Comparison Coverage & Restrictions

- **Capture Engine:** Supports visible viewport (`visible`), full-page scroll-and-stitch (`full-page` with optional suppression of fixed/sticky elements after slice 0 and primary nested scroller fallback), and drag-marquee region crop (`region`), with clean UI hiding during grabs, cancellation support, PNG download/clipboard copy, extension-origin IndexedDB persistence (`24` captures / `40 MB` cap), rename/delete, and multi-capture ZIP (`fflate`) export. Multi-slice captures pace calls (`~520ms` min interval + retry backoff) for Chrome `captureVisibleTab` quotas and downscale cleanly within `4096×16384` / `42M px` canvas safety bounds.
- **Responsive Testing:** Distinguishes explicitly between **Simulated Preview Frame** (non-executing static HTML/CSS `srcdoc` multi-device studio across Mobile, Tablet, Laptop, Desktop & custom sizes with Side-by-Side/Grid/Free pan arrangements, undo/redo, zoom/fit, and up to 8 simultaneous cards) and **Resize Browser Window** (real `chrome.windows.update` resizing with automatic restore on exit and transparent reporting when Chrome/OS enforces minimum window widths), plus expanded layout issue auditing (`confirmed` vs `heuristic`, suggested fixes, `@media` breakpoints, and two-size comparison wired to `Inspect` and `Visual Diff`).
- **Clone Page Studio:** Provides live URL validation/normalization, page discovery with `include`/`exclude` route patterns, optional Local Companion multi-page Playwright crawling alongside in-browser Standalone Quick Clone fallback, side-by-side syntax-highlighted HTML & CSS source previews (`Copy all`), single-file `.html` + React+TypeScript+Vite `.zip` exports, and viewport-resizable reconstructed previews.
- **Visual Comparison (`Visual Diff`):** Compares Studio captures, IndexedDB library entries, or uploaded PNG/JPEG images in **Side-by-Side**, **Overlay**, **Pixel Diff** (with bounding-box overlays, tolerance slider, changed-pixel metrics, and Diff PNG download), and **Split Wipe** views, handling size mismatches explicitly via `crop-common` or `pad-max` normalization.

### Asset Intelligence Engine Coverage & Restrictions

- **Supported Categories (9):** Raster images (`png`, `jpg`, `jpeg`, `webp`, `avif`, `gif`, `bmp` including `srcset` & lazy-loaded images), inline/external SVGs (`viewBox`, title, aria label, sanitized XML preview without `innerHTML`), Icons (favicons, `<svg>` icons, identifiable icon-font elements), Fonts (`@font-face` + `document.fonts` load status), Video & Audio (`<video>`/`<audio>`/`<source>` + poster/duration), CSS `background-image` URLs (separating linear/radial/conic gradients), downloadable files (`pdf`, `docx`, `xlsx`, `zip`, etc. without misclassifying HTML navigation links), and **3D Assets** (Priority 1 `.glb`/`.gltf`, Priority 2 `.obj`/`.fbx`/`.stl`/`.usdz`/`.3ds`, associated `.bin`/`.ktx`/`.ktx2`/environment/decoder resources, plus conservative Three.js, React Three Fiber, Babylon.js, PlayCanvas, WebGL, and WebGPU detection via read-only `MAIN`-world probe + `PerformanceResourceTiming`).
- **Extraction & Browser Security Limitations:** Cross-origin stylesheets blocked by CORS (`SecurityError`) are recorded honestly under limitations rather than guessed; computed `font-family` names without accessible `@font-face` sources never fabricate file URLs; byte sizes are populated only from `data:` decoding, sanitized inline SVG byte length, parsed GLB/glTF headers/fetches, or `PerformanceResourceTiming` when non-zero; closed Shadow DOM and cross-origin iframes remain inaccessible to content scripts. WebGL/WebGPU scenes generating procedural geometry or proprietary binary chunks without standalone model files report framework evidence cleanly without claiming scene recovery or reading GPU buffers. Required `KHR_draco_mesh_compression` / `EXT_meshopt_compression` models parse glTF metadata cleanly and report preview as unsupported without bundling external WASM decoders.
- **Export Limitations:** Individual downloads, JSON metadata exports, RFC-4180 CSV exports (with formula-injection escaping), multi-asset ZIP packaging (`fflate`), `website-intelligence.zip` reconstruction archives, and relative-path-preserving `.gltf`/`.glb` 3D dependency ZIP packages run locally inside the browser without a proxy server or `downloads` / `<all_urls>` permissions. Cross-origin assets without permissive CORS headers (`Access-Control-Allow-Origin`), incomplete external glTF `.bin`/texture dependencies, or icon-font glyphs without file URLs report clear diagnostics rather than partial/broken exports.

## Website Intelligence, Hybrid AI Router & Antigravity Private MCP

- **Structured Website Intelligence Package (`website-intelligence.zip`):** Exported directly from **Settings → AI & MCP**, **Command Palette (`Ctrl/Cmd+K`)**, or **Clone Page**, containing enhanced `DESIGN.md` (strict evidence priority: Observed → Inferred → Reference-derived → Unknown), W3C `design-tokens.json`, `motion.json`, `interactions.json`, `responsive.json`, `assets.json`, `technology-report.json`, `accessibility-report.json`, `reference-matches.json`, `ATTRIBUTION.md` (CC BY 4.0 credit when `Josephbadigar/design-md` references are included), `recreation-prompt.md`, `screenshots/`, and `evidence/`.
- **Modular Hybrid + Balanced AI Router (Optional):** Runs in `offline-deterministic` fallback mode with zero API keys configured. Supports optional **Google Colab Qwen3-VL** (`colab-qwen-vl`, on-demand temporary GPU worker for screenshot visual interpretation configured in **Settings → AI & MCP** with HTTPS tunnel URL + bearer token saved in local companion OS secret storage via Windows DPAPI, never Chrome storage), `GEMINI_API_KEY` (balanced default `gemini-2.5-flash` for reasoning/synthesis), or `WIS_AI_BASE_URL` + `WIS_AI_API_KEY` (HTTPS or `127.0.0.1` only). Screenshot pixels always require explicit opt-in inside **Settings → AI & MCP**.
- **Private Stdio MCP Server for Antigravity (`companion/dist/mcp-server.js`):** Build with `npm run build:companion`, then add to your local Antigravity MCP config (`~/.gemini/antigravity/mcp_config.json` or `mcp.json`):
  ```json
  {
    "mcpServers": {
      "web-inspector-studio": {
        "command": "node",
        "args": ["D:/webdev/companion/dist/mcp-server.js"]
      }
    }
  }
  ```
  Exposes 14 read/export tools (`get_current_page`, `get_design_system`, `get_motion_report`, `get_effect_details`, `generate_recreation_prompt`, `get_visual_evidence`, `get_asset_manifest`, `get_element_inspection`, `get_responsive_report`, `export_project_context`, `get_ai_interpretation`, `search_design_references`, `get_design_reference`, `get_enhanced_design_md`) backed by snapshots published from the extension to your approved companion directory (`intelligence/`).

## Development Commands

```bash
npm install
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build       # outputs production unpacked extension to D:\webdev\extension\dist
npm run e2e         # builds --test and runs Playwright Chromium extension E2E
npm audit
```

## Manual Chrome Verification (`Load unpacked`) & Release Checklist

1. Build clean production artifacts:
   ```bash
   npm run build
   npm run build:companion   # optional: only if using @wis/local-companion
   ```
2. Verify `D:\webdev\extension\dist\manifest.json` declares `"manifest_version": 3`, `"permissions": ["activeTab", "scripting", "storage"]`, `"optional_host_permissions": ["http://127.0.0.1/*"]`, no permanent `"host_permissions"`, and no `"default_popup"`, with `background.js`, `content.js`, `a11y-runner.js`, and `icons/icon-{16,32,48,128}.png` present.
3. Open `chrome://extensions` in Google Chrome, enable **Developer mode**, and **Load unpacked** selecting `D:\webdev\extension\dist` (use the reload icon after subsequent builds).
4. Verify restricted-URL protection on `chrome://extensions`: clicking the extension icon shows the amber `!` badge without injecting scripts.
5. Verify interactively across a standard HTML page and a hydrated React SPA:
   - Toggle toolbar (`Alt+Shift+I` & action icon), test drag, keyboard arrows on drag handle, minimize/restore pill, dark/light themes, and persistent settings (`companionPort`, `cssUnit`, `colorFormat`, `defaultExpandedMore`).
   - Open all `17` ready tools + confirm the `4` planned tools show honest `Planned · Phase N` cards; check single-key shortcuts (`I`, `K`, `D`, `A`, `C`, `F`, `M`, `T`, `P`, `R`, `G`, `Y`, `S`, `V`, `L`, `N`, `B`, `Escape`).
   - **Inspect & Edit:** `Inspect` -> `Visual Edit` / `Edit Text` -> `Undo`/`Redo` -> `Reset Page`; verify `DOM Layers` select -> `Inspect` handoff.
   - **Assets & Library:** Run `Assets` / `Asset Library`, create a collection, save assets, toggle preview cache vs URL reference, inspect any `.glb`/`.gltf` model, and export/cancel category-organized ZIP.
   - **Design System & MD:** Run `Design System` extraction, inspect components, open `Design MD`, export `.css` / `.json` / `.md`.
   - **Capture, Responsive & Visual Diff:** Capture viewport/full-page/region PNG & JPEG, test Simulated Preview vs Resize Browser Window (verifying window bounds restore cleanly on exit), and compare two captures or uploaded screenshots in `Visual Diff`.
   - **Accessibility & Animations:** Run `Accessibility` (`a11y-runner.js` lazy injection), highlight/inspect a finding, run `Animations`, scrub timeline / test speed controls, and inspect a target element.
   - **Clone Page & Companion:** Verify Standalone Quick Clone `.html`/`.zip`, then start `@wis/local-companion`, grant `127.0.0.1` permission, authenticate with `~/.web-inspector-studio/companion-config.json` token, crawl a test target, and export project ZIP.
   - Close via `X` and confirm the host webpage DOM, inline edits, scrollbars, and browser window bounds are cleanly restored.

### Release Troubleshooting & Known Limitations

- **Window bounds clamped / not resized to narrow width:** OS/Chrome enforces minimum window widths (`~400–500px` on desktop profiles); use Simulated Preview Frame for narrow `320px–390px` layouts.
- **Cross-origin stylesheets / assets:** Stylesheets without `Access-Control-Allow-Origin` throw `SecurityError` on `cssRules`; assets blocked by CORS report partial export diagnostics rather than silently failing or bypassing CORS.
- **Compressed 3D assets:** `KHR_draco_mesh_compression` and `EXT_meshopt_compression` glTF/GLB files parse metadata cleanly and report preview as unsupported without bundling external WASM decoders.
- **Companion offline / permission declined:** All tools remain functional without the local companion; multi-page Playwright crawling requires explicit companion startup (`127.0.0.1`) + bearer token + optional `http://127.0.0.1/*` host grant.

## Architecture & Governance Docs

- [OPEN_SOURCE_AUDIT.md](docs/OPEN_SOURCE_AUDIT.md)
- [ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [FEATURE_SPECIFICATION.md](docs/FEATURE_SPECIFICATION.md)
- [IMPLEMENTATION_ROADMAP.md](docs/IMPLEMENTATION_ROADMAP.md)
- [TECHNICAL_DECISIONS.md](docs/TECHNICAL_DECISIONS.md)
