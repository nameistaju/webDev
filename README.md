# Web Inspector Studio

Local-first Manifest V3 Chrome extension for website inspection, design extraction, visual editing, and cloning.

## Phase 6 Status (Capture, Responsive Testing & Visual Comparison)

- **Ready in Phases 1–6:** MV3 service worker shell (`activeTab`, `scripting`, `storage`), direct extension icon toggle (`Alt+Shift+I`), Top-Layer Shadow DOM floating toolbar, reusable inspection engine (`Inspect`, `Colors`, `Fonts`, `Measure`, `DOM Layers`, `Flex & Grid`), live visual editing engine (`Edit Text` + `Visual Edit` panel), Asset Intelligence (`Assets` tool), Design System Intelligence (`Design System` + `Design MD`), and **Capture / Responsive Testing / Visual Comparison** (`Capture`, `Responsive`, `Visual Diff`).
- **Planned Remaining:** `Arrange`, `Swap Font`, `Tech Stack`, `Clone Page` + `local-companion`, `Accessibility`, `Animations`, `Asset Library`, `AI Slop`.

### Capture, Responsive & Visual Comparison Coverage & Restrictions

- **Capture Engine:** Supports visible viewport (`visible`), full-page scroll-and-stitch (`full-page` with optional suppression of fixed/sticky elements after slice 0 and primary nested scroller fallback), and drag-marquee region crop (`region`), with clean UI hiding during grabs, cancellation support, PNG download/clipboard copy, extension-origin IndexedDB persistence (`24` captures / `40 MB` cap), rename/delete, and multi-capture ZIP (`fflate`) export. Multi-slice captures pace calls (`~520ms` min interval + retry backoff) for Chrome `captureVisibleTab` quotas and downscale cleanly within `4096×16384` / `42M px` canvas safety bounds.
- **Responsive Testing:** Distinguishes explicitly between **Simulated Preview Frame** (non-executing static HTML/CSS `srcdoc` snapshot sized to editable mobile/tablet/laptop/desktop presets, single or side-by-side) and **Resize Browser Window** (real `chrome.windows.update` resizing with restore-window action and transparent reporting when Chrome/OS enforces minimum window widths), plus `@media` breakpoint extraction and horizontal overflow / clipped-text / touch-target audits wired to `Inspect`.
- **Visual Comparison (`Visual Diff`):** Compares Studio captures, IndexedDB library entries, or uploaded PNG/JPEG images in **Side-by-Side**, **Overlay**, **Pixel Diff** (with bounding-box overlays, tolerance slider, changed-pixel metrics, and Diff PNG download), and **Split Wipe** views, handling size mismatches explicitly via `crop-common` or `pad-max` normalization.

### Asset Intelligence Engine Coverage & Restrictions

- **Supported Categories (9):** Raster images (`png`, `jpg`, `jpeg`, `webp`, `avif`, `gif`, `bmp` including `srcset` & lazy-loaded images), inline/external SVGs (`viewBox`, title, aria label, sanitized XML preview without `innerHTML`), Icons (favicons, `<svg>` icons, identifiable icon-font elements), Fonts (`@font-face` + `document.fonts` load status), Video & Audio (`<video>`/`<audio>`/`<source>` + poster/duration), CSS `background-image` URLs (separating linear/radial/conic gradients), downloadable files (`pdf`, `docx`, `xlsx`, `zip`, etc. without misclassifying HTML navigation links), and **3D Assets** (Priority 1 `.glb`/`.gltf`, Priority 2 `.obj`/`.fbx`/`.stl`/`.usdz`/`.3ds`, associated `.bin`/`.ktx`/`.ktx2`/environment/decoder resources, plus conservative Three.js, React Three Fiber, Babylon.js, PlayCanvas, WebGL, and WebGPU detection via read-only `MAIN`-world probe + `PerformanceResourceTiming`).
- **Extraction & Browser Security Limitations:** Cross-origin stylesheets blocked by CORS (`SecurityError`) are recorded honestly under limitations rather than guessed; computed `font-family` names without accessible `@font-face` sources never fabricate file URLs; byte sizes are populated only from `data:` decoding, sanitized inline SVG byte length, parsed GLB/glTF headers/fetches, or `PerformanceResourceTiming` when non-zero; closed Shadow DOM and cross-origin iframes remain inaccessible to content scripts. WebGL/WebGPU scenes generating procedural geometry or proprietary binary chunks without standalone model files report framework evidence cleanly without claiming scene recovery or reading GPU buffers. Required `KHR_draco_mesh_compression` / `EXT_meshopt_compression` models parse glTF metadata cleanly and report preview as unsupported without bundling external WASM decoders.
- **Export Limitations:** Individual downloads, JSON metadata exports, RFC-4180 CSV exports (with formula-injection escaping), multi-asset ZIP packaging (`fflate`), and relative-path-preserving `.gltf`/`.glb` 3D dependency ZIP packages run locally inside the browser without a proxy server or `downloads` / `<all_urls>` permissions. Cross-origin assets without permissive CORS headers (`Access-Control-Allow-Origin`), incomplete external glTF `.bin`/texture dependencies, or icon-font glyphs without file URLs report clear diagnostics rather than partial/broken exports.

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

## Manual Chrome Verification (`Load unpacked`)

1. Build the production extension:
   ```bash
   npm run build
   ```
2. Verify `D:\webdev\extension\dist\manifest.json` declares `"manifest_version": 3`, `"permissions": ["activeTab", "scripting", "storage"]`, no `"host_permissions"`, and no `"default_popup"`, and that `background.js`, `content.js`, and `icons/icon-{16,32,48,128}.png` exist in `D:\webdev\extension\dist\`.
3. Open `chrome://extensions` in Google Chrome and enable **Developer mode** (top right).
4. Click **Load unpacked** and select `D:\webdev\extension\dist`.
5. Confirm **Web Inspector Studio v0.1.0** loads with zero errors or service worker warnings.
6. Test interactively on a normal webpage (`https://example.com` or local fixture):
   - Click the extension toolbar icon (and test `Alt+Shift+I`) to toggle the floating dock open/closed.
   - Verify the 14 main tools, expand **More Tools (7)**, click any tool to verify the honest `Planned · Phase N` card, drag the dock around, minimize/restore, switch dark/light themes, toggle **Expand extra tools by default** in Settings, close via `X`, and reopen.
   - Click the extension icon on `chrome://extensions` and verify the amber `!` badge appears gracefully without injecting into restricted pages.

## Architecture & Governance Docs

- [OPEN_SOURCE_AUDIT.md](docs/OPEN_SOURCE_AUDIT.md)
- [ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [FEATURE_SPECIFICATION.md](docs/FEATURE_SPECIFICATION.md)
- [IMPLEMENTATION_ROADMAP.md](docs/IMPLEMENTATION_ROADMAP.md)
- [TECHNICAL_DECISIONS.md](docs/TECHNICAL_DECISIONS.md)
