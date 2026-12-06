# Technical Decisions & Architecture Decision Records (ADRs)

**Status:** Proposed (Pending Phase 0 Review)  
**Date:** 2026-12-06

---

## ADR-001: React + TypeScript + Vite Dual-Pass Build for MV3 Extension

- **Context:** The brief mandates React, TypeScript, Vite, and Tailwind CSS for a Manifest V3 Chrome extension whose primary UI is an injected floating toolbar on arbitrary websites.
- **Options Considered:**
  1. Single Vite build using `@crxjs/vite-plugin` with default ESM content-script loader.
  2. Dual-pass Vite build: Pass 1 builds ESM `background.js` and extension HTML pages (`popup`, `offscreen`); Pass 2 bundles `content.js` as a self-contained IIFE with inline CSS string (`?inline`) for Shadow DOM `adoptedStyleSheets`.
- **Decision Outcome:** **Option 2 (Dual-pass Vite build)**.
- **Consequences:**
  - (+) Content script injected via `chrome.scripting.executeScript` has zero chunk-loading failures or `web_accessible_resources` ESM shims across strict-CSP sites.
  - (+) Deterministic `dist/` output ready for `chrome://extensions` **Load unpacked**.
  - (-) Slightly slower build than single-pass HMR, mitigated by fast Vite/Rollup rebuilds (`~1-2s`).

---

## ADR-002: Top-Layer Shadow DOM Host (`popover="manual"`) + Tailwind `:host` Remapping

- **Context:** Injected toolbars routinely break on complex sites due to CSS cascade collisions, `z-index` wars, CSS `transform`/`filter` on `<html>` breaking `position: fixed`, or page `<dialog>` modals making the page inert.
- **Options Considered:**
  1. Inject an `<iframe>` pointing to an extension HTML page.
  2. Inject a custom element with Shadow DOM (`adoptedStyleSheets`) and `popover="manual"` (`showPopover()`).
- **Decision Outcome:** **Option 2 (Top-Layer Shadow DOM host)**.
- **Consequences:**
  - (+) Sits in the browser's Top Layer above all page `z-index` values, immune to transforms on `<html>`, and avoids `<iframe>` resizing/transparency quirks when rendering full-screen overlays (rulers, measure lines, element highlights) in Phase 2+.
  - (+) `adoptedStyleSheets` keeps Tailwind CSS scoped to the Shadow DOM and bypasses page `style-src` CSP blocks.
  - (-) Requires remapping Tailwind CSS `:root` variable selectors to `:host` during CSS bundling, plus a `MutationObserver` to re-parent into active modal `<dialog>` elements.

---

## ADR-003: Minimal Permission Model (`activeTab` + `scripting` vs `<all_urls>`)

- **Context:** Broad `<all_urls>` host permissions expose users to unnecessary risk and fail Chrome Web Store minimal-permission best practices.
- **Options Considered:**
  1. Declare `host_permissions: ["<all_urls>"]` and inject content scripts on every page load.
  2. Declare `permissions: ["activeTab", "scripting", "storage"]` with `optional_host_permissions: ["<all_urls>"]`, injecting only when the user clicks the extension icon or presses the shortcut.
- **Decision Outcome:** **Option 2 (`activeTab` + `scripting` on-demand)**.
- **Consequences:**
  - (+) Zero overhead on sites the user is not inspecting; strong privacy posture.
  - (+) Extension action click (`chrome.action.onClicked`) directly toggles the toolbar on the active tab (note: requires omitting `default_popup` or exposing settings inside the toolbar + right-click context menu).
  - (-) On-demand `chrome.scripting` access resets if the user navigates/reloads unless `optional_host_permissions` is granted; mitigated by clear UX and optional permission prompt only when needed.

---

## ADR-004: Local-First Companion Service (`127.0.0.1` + Playwright, No Stealth Plugins)

- **Context:** Full website cloning (multi-page crawl, CORS-free CSS/font/asset fetching, path rewriting, local preview server) and heavy responsive testing exceed browser content-script capabilities.
- **Options Considered:**
  1. Attempt all cloning inside the Chrome extension (`UI-Replica` / `SingleFile` approach).
  2. Hybrid model: fast single-page serialization inside the extension + optional Node.js Playwright `local-companion` on `127.0.0.1:47832` authenticated via a per-install local bearer token.
- **Decision Outcome:** **Option 2 (Hybrid Extension + Local Companion without stealth/evasion plugins)**.
- **Consequences:**
  - (+) Avoids CORS failures on external stylesheets/fonts and enables multi-page Playwright capture + local preview server.
  - (+) Strictly local (`127.0.0.1`), authenticated with a local random token and strict `Origin` validation to prevent malicious websites from calling the companion API.
  - (-) Requires Node.js + Playwright Chromium installed locally for deep cloning (Phase 4).

---

## ADR-005: Open-Source Licensing & Dependency Policy

- **Context:** Phase 0 audited 4 candidate repos and 7 domain ecosystems. Several prominent tools carry copyleft licenses (`SingleFile`: AGPL-3.0, `webappanalyzer`: GPL-3.0) or lack a license (`UI-Replica`: missing `LICENSE` file).
- **Decision Outcome:**
  - **Reject** `Yash-Marathe/UI-Replica` (no `LICENSE` file).
  - **Do not copy code or signature files** from `gildas-lormeau/SingleFile` (AGPL-3.0) or `enthec/webappanalyzer` (GPL-3.0).
  - **Reuse permissive MIT packages** selectively by phase: `lucide-react` (ISC/MIT) in Phase 1; `colord`, `csstree`, `fflate`, `cheerio`, `playwright` in Phases 2–4; `axe-core` (**MPL-2.0**, unmodified lazy-loaded dependency) in Phase 5.
- **Consequences:** Clean, defensible licensing across every module; zero unexpected copyleft contamination or native binary surprises.

---

## ADR-006: Toolbar Trigger UX — Direct Toggle via `chrome.action.onClicked` vs Popup

- **Context:** In MV3, `chrome.action.onClicked` does **not** fire if `action.default_popup` is configured in `manifest.json`.
- **Options Considered:**
  1. Direct toggle on extension icon click (`onClicked` -> inject & open floating toolbar immediately), with settings inside the floating toolbar and a right-click context menu ("Open Web Inspector Studio" / "Extension Options").
  2. Toolbar icon opens a small popup first with an "Activate Toolbar" button.
- **Decision Outcome:** **Option 1 (Direct toggle on icon click)** — matching `vanisov/lidar`'s zero-friction UX (pending user confirmation during Phase 0 review).
- **Consequences:**
  - (+) One click immediately opens/closes the floating studio toolbar on the active tab and grants `activeTab` permission.
  - (-) Clicking the icon on a restricted `chrome://` page cannot open a popup; instead, we show a clear badge (`!`) and open a lightweight status notification or fallback tab explaining why internal browser pages cannot be inspected.
