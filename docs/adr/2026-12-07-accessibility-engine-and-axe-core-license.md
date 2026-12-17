# ADR-006: Phase 8 Accessibility Checker, WCAG 2.2 Audit Engine & axe-core License Strategy

- **Date:** 2026-12-07
- **Status:** Accepted (User Approved Dependency & Architectural Design)
- **Context:**
  Phase 8 delivers a local-first WCAG 2.2 A/AA Accessibility Checker & Audit Engine inside Web Inspector Studio without regressing `content.js` startup footprint, leaking internals into host page `MAIN` world, or claiming automated legal WCAG certification.

- **Decisions:**
  1. **User-Approved `axe-core@4.14.1` (`MPL-2.0`) with Lazy Isolated-World Injection:**
     - `axe-core@4.14.1` (`dequelabs`, MPL-2.0, zero transitive dependencies) is added strictly in `extension/package.json` and compiled by Pass 3 of `extension/scripts/build.mjs` into a standalone IIFE bundle `dist/a11y-runner.js`.
     - `dist/a11y-runner.js` is never bundled into `dist/content.js` and is loaded on demand only when the user opens the Accessibility panel and clicks **Run Audit** (or **Rescan**) via `A11Y_ENGINE_LOAD` -> `chrome.scripting.executeScript({ target: { tabId }, files: ['a11y-runner.js'] })`.
     - It executes in Chrome's default `ISOLATED` content script world using existing `activeTab` + `scripting` permissions (no `manifest.json` permission changes), exposing `globalThis.__wisAxeRunner` exclusively to the extension's content script while excluding `<web-inspector-studio-host>` from scans.
  2. **MPL-2.0 License Compliance & Notice Preservation:**
     - `axe-core` is consumed as an unmodified third-party library under MPL-2.0 (`node_modules/axe-core/LICENSE`). Notice and engine attribution (`axe-core v4.14.1`, MPL-2.0) are preserved in `docs/OPEN_SOURCE_AUDIT.md`, `README.md`, this ADR, and runtime audit metadata (`report.engineName`, `report.engineVersion`).
  3. **Hybrid Supplemental WCAG 2.2 Engine (`accessibility-engine`):**
     - `contrast-analyzer.ts` reuses `css-engine` color parsing and `dom-engine` traversal/selector services to evaluate WCAG 2.1/2.2 contrast ratios (4.5:1 normal text, 3:1 large text >= 18pt or >= 14pt bold), composites semi-transparent background layers, preserves disabled/hidden exemptions (`disabled`, `aria-disabled="true"`), and downgrades gradient or image-backed elements to `needs-review` rather than guessing pixel luminance.
     - `supplemental-auditor.ts` audits images/SVGs/alt text, heading hierarchy (`h1`-`h6`) and landmarks, form labels and `aria-describedby` error associations, ARIA attributes/broken references/duplicate IDs/`aria-hidden` focusability conflicts, keyboard focusability/positive `tabindex`/`outline: none` focus-visibility risks/dialog focus indicators/24x24px minimum target-size advisory (WCAG 2.2 SC 2.5.8), and document `lang`/`title`/ambiguous links.
     - Both `accessibility-engine` traversal and contrast scanning enforce the `2,500`-node `scanAccessibleDom` cap and yield macrotasks with `AbortSignal` cancellation support.
  4. **Honest Non-Certification Disclaimer, Transparent Scoring & Exports:**
     - UI banners and JSON/Markdown/CSV exports explicitly clarify that automated scanning covers only deterministic/heuristic WCAG checks and cannot certify full WCAG 2.2 compliance.
     - An interactive **Manual Review Checklist** (8 human-verified items) persists per-panel review state into Markdown and RFC-4180 formula-safe CSV exports.

- **Consequences:**
  - **(+)** Startup cost on pages that do not run accessibility audits remains unaffected by `axe-core` (`dist/a11y-runner.js` loads only on explicit **Run Audit**); strict Chrome MV3 `ISOLATED` world isolation prevents host CSP interference or `MAIN`-world pollution; clear Highlight / Scroll / Inspect handoff connects findings back to Phase 2 Inspect.
  - **(-)** Sites blocking isolated execution or exceeding 2,500 DOM nodes surface explicit partial/limitation notices; if `axe-core` fails to load (e.g., restricted context), supplemental checks still run with an honest limitation banner.
