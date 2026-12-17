# Feature Specification — Web Inspector Studio

Every tool listed below maps to a dedicated engine module and a clearly defined user-facing behavior. Tools not yet implemented in an active phase **must** display an explicit `Planned` badge and non-functional state rather than fake data.

---

## 1. Global Toolbar & Shell Capabilities (Phase 1 Scope)

| Capability | Behavior | Storage / Persistence |
| :--- | :--- | :--- |
| **Floating Draggable Toolbar** | Injected into active tab inside Top-Layer Shadow DOM (`popover="manual"`). Smooth pointer drag handle (`pointerdown`/`pointermove`/`pointerup` with viewport clamping so it never drags off-screen). | Position `(x, y)` saved per-origin or globally in `chrome.storage.local`. |
| **Minimize & Restore** | Collapses the full tool grid into a compact pill badge showing app mark + active tool indicator; click or shortcut restores full toolbar. | `minimized` boolean in `chrome.storage.local`. |
| **Close / Dismiss** | Unmounts overlays, clears active DOM event listeners/highlights, and removes host cleanly (or hides until next `Alt+Shift+I` / icon click). | `chrome.storage.session` active tab state. |
| **Dark & Light Themes** | Dark minimal studio theme by default (matching crisp high-contrast dark slate dock); toggleable to light theme via settings/header button. | `theme: 'dark' | 'light'` in `chrome.storage.local`. |
| **Responsive Toolbar Behavior** | Adapts cleanly to narrow viewports (`< 768px`): horizontal scrollable or compact multi-row wrap, clamped within `window.innerWidth` / `window.innerHeight` on resize. | Dynamic viewport observer (`ResizeObserver` + `window.resize`). |
| **Keyboard Shortcuts** | Extension command (`Alt+Shift+I` / `Cmd+Shift+I`) toggles toolbar; in-page shortcuts (`Esc` closes/cancels active tool, `1-9` / tool keys switch active tool when focused/active). | Configured in `manifest.json` `commands` + local shortcut map. |
| **Tool Settings** | Slide-out or inline settings popover: theme, CSS unit (`px` / `rem`), color format (`hex` / `rgb` / `hsl` / `oklch`), local companion port (`47832`), reset dock position. | `chrome.storage.local`. |
| **Undo / Redo Stack** | Command-pattern history stack (`execute()`, `undo()`, `redo()`) for all mutating tools (`Edit Text`, `Arrange`, `Swap Font`). Exposed via toolbar controls & `Ctrl/Cmd+Z` when editing. | In-memory per-tab session stack (Phase 2+). |
| **Local Project History** | Stores snapshots, design extractions, and clone manifests in `IndexedDB` (`web-inspector-studio-db`) with search, delete, and export actions. | `IndexedDB` (Phase 3+). |

---

## 2. Original Toolbar Tools (1–14)

| # | Tool ID | Label | Core Functionality & Outputs | Target Phase |
| :---: | :--- | :--- | :--- | :--- |
| 1 | `inspect` | **Inspect** | Hover highlight overlay, click-to-pin element, tag/class/id breadcrumbs, live box model (`margin`/`border`/`padding`/`content`), computed CSS properties (diffed vs browser defaults), matched rules, copy CSS / Tailwind-hint / selector. | **Phase 2** |
| 2 | `clone-page` | **Clone Page** | Hybrid cloning workspace: **Standalone Quick Clone** (single-page `.html` + React+TS+Vite `.zip`) and **Local Companion Crawl** (Playwright multi-page crawl with URL normalization, include/exclude filters, bounded asset bundling, fidelity diff, side-by-side HTML/CSS syntax previews, viewport-resizable preview, and `.html`/`.zip` exports). | **Phase 7.2** |
| 3 | `design-md` | **Design MD** | Generates structured Markdown design specification of the page (color tokens, typography hierarchy, spacing scale, component patterns, layout breakpoints) ready for clipboard or `.md` file download. | **Phase 3** |
| 4 | `assets` | **Assets** | Discovers `<img>`, `<picture>`, `<svg>`, CSS `background-image`, `@font-face`, `<video>`, favicons; previews dimensions/file size/format; single-file download or bulk ZIP (`fflate`). | **Phase 3** |
| 5 | `colors` | **Colors** | Extracts full page color palette grouped by frequency and role (background, text, border, accent), detects CSS custom properties, includes live eyedropper/swatch picker, WCAG contrast check, export JSON/CSS/Tailwind. | **Phase 2** |
| 6 | `fonts` | **Fonts** | Inspects active `font-family` stacks, `@font-face` declarations, loaded weights/styles, computed size/line-height/letter-spacing type scale, and identifies unused or missing webfont fallbacks. | **Phase 2** |
| 7 | `measure` | **Measure** | Distance guides between pinned element and hovered target (`Alt`-hover), viewport edge-to-edge spread lines, element padding/margin/gap overlay, optional horizontal/vertical pixel & rem rulers. | **Phase 2** |
| 8 | `edit-text` | **Edit Text** | Click any text-bearing element to edit inline (`contentEditable`), toggle typography overrides, track dirty nodes, with full Undo/Redo and "Restore Original" reset. | **Phase 3** |
| 9 | `capture` | **Capture** | Viewport PNG/WebP, Full-Page scroll-and-stitch capture (handling pinned inner scrollers & hiding sticky headers), Element bounding-box capture, and custom Region crop; copy to clipboard or download. | **Phase 3** |
| 10 | `responsive` | **Responsive** | Multi-device studio with Mobile/Tablet/Laptop/Desktop/Custom presets, simultaneous frames (Side-by-Side, Grid, Free pan), zoom/fit, undo/redo, real browser window resize/restore (`chrome.windows.update`), `@media` breakpoint analysis, confirmed vs heuristic layout audits, and two-size visual comparison. | **Phase 7.2** |
| 11 | `arrange` | **Arrange** | Visual layout editor: adjust `margin`, `padding`, `gap`, `flex-direction`, `justify-content`, `align-items`, `grid-template-columns`, or reorder sibling DOM nodes with Undo/Redo and CSS diff export. | **Phase 4** |
| 12 | `swap-font` | **Swap Font** | Temporarily swap page heading/body/element `font-family` using local system fonts or user-selected webfont CSS (`@font-face` / local `.woff2` upload), preview live, and export CSS snippet with Undo/Redo. | **Phase 4** |
| 13 | `ai-slop` | **AI Slop** | **100% Local Heuristic Analyzer by default** (checks overused template gradients, generic font pairings, poor contrast, inconsistent spacing/radii, excessive badge clutter, broken hierarchy) + strictly optional BYOK AI prompt export/endpoint if user configures one. | **Phase 5** |
| 14 | `tech-stack` | **Tech Stack** | Original MIT-safe detector identifying frameworks (React, Next.js, Vue, Nuxt, Svelte, Angular, Astro, Tailwind, Bootstrap), bundlers, analytics, and meta generators using `MAIN`-world probe + DOM/script signatures. | **Phase 3** |

---

## 3. Additional Toolbar Tools (15–21)

| # | Tool ID | Label | Core Functionality & Outputs | Target Phase |
| :---: | :--- | :--- | :--- | :--- |
| 15 | `flex-grid` | **Flex & Grid** | Dedicated Flexbox and CSS Grid visualizer: highlights grid tracks, line numbers, named areas, flex wrapping, main/cross axis directions, and row/column gaps directly on the page. | **Phase 2** |
| 16 | `a11y` | **Accessibility** | Lazy-loads `axe-core@4.14.1` (`MPL-2.0`) in an isolated-world bundle (`dist/a11y-runner.js`) paired with supplemental WCAG 2.2 A/AA contrast, heading/landmark, form/ARIA, and keyboard/target-size audits, Highlight/Scroll/Inspect handoff, Manual Review Checklist, and JSON/Markdown/CSV exports. | **Phase 8 (Delivered)** |
| 17 | `design-system` | **Design System** | Full W3C Design Tokens (DTCG JSON) & CSS custom-properties extractor: colors, typography tokens, spacing scale, border radii, elevation/shadows, z-index layers, and component token diffs. | **Phase 3** |
| 18 | `visual-diff` | **Visual Diff** | Side-by-side / overlay / slider pixel comparison between two saved captures (or a reference screenshot uploaded by the user vs live page) with pixel-mismatch heatmap via `OffscreenCanvas`. | **Phase 5** |
| 19 | `dom-layers` | **DOM Layers** | Interactive searchable DOM tree & stacking-context/z-index inspector: jump to node, toggle visibility (`visibility: hidden`), inspect `position`/`z-index`/`isolation`, and highlight stacking context roots. | **Phase 4** |
| 20 | `animations` | **Animations** | Discovers CSS animations (`@keyframes` incl. nested `@media`), active vs. configured CSS transitions, Web Animations API timelines, `prefers-reduced-motion` rules, interactive playback/speed (`0.25×`–`4×`) & scrubbing, Highlight/Inspect/Visual Editor handoff, and `.css`/`.json`/`.md` exports. | **Phase 9 (Delivered)** |
| 21 | `asset-library` | **Asset Library** | Unified creative asset workspace extending Phase 4 (`Browser`, `Duplicates`, `Collections`, `Storage`): categorized Grid/List browsing, origin/status filters, multi-selector duplicate grouping, IndexedDB collections with reference-vs-cached-byte clarity, zoomable previews, `Inspect`/`Design System` handoffs, and cancellable category-organized ZIP/JSON/CSV exports. | **Phase 10 (Delivered)** |

---

## 4. Phase 1 Toolbar Presentation Rule

In **Phase 1**, the floating toolbar renders **all 21 tools** grouped cleanly (e.g., Core Inspection / Design & Assets / Editing & Capture / Advanced) so the full studio layout and ergonomics are established immediately:
- Clicking any planned tool selects it and shows a clean **"Planned — Scheduled for Phase X"** status panel explaining its exact planned capability and target phase.
- **Delivered through Phase 10 (17 Tools Ready):** `Inspect`, `Colors`, `Fonts`, `Measure`, `DOM Layers`, `Flex & Grid`, `Edit Text` + `Visual Edit`, `Assets` (+ 3D Intelligence), `Design System`, `Design MD`, `Capture`, `Responsive`, `Visual Diff`, `Clone Page`, `Accessibility`, `Animations`, and `Asset Library`. Remaining planned tools: `Arrange`, `Swap Font`, `AI Slop`, `Tech Stack`.
- No fake metrics, placeholder screenshots, or simulated scan results may ever be displayed.
