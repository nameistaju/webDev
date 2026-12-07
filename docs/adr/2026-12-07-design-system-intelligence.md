# ADR-003: Phase 5 Design System Intelligence, Provenance & W3C DTCG Exports

- **Date:** 2026-12-07
- **Status:** Accepted (Confirmed via pre-implementation review)
- **Context:**
  Phase 5 delivers local-first Design System extraction (`design-system`) and structured Markdown documentation (`design-md`) directly inside the existing Shadow DOM workspace without adding remote APIs, permissions, or redundant DOM scans.
- **Decision:**
  1. **Single-Pass Batched Extractor + Cached Facade State:** Reuse `scanAccessibleDom` (2,500-node cap, excluding `<web-inspector-studio-host>`) and `DomNodeRegistry` in `design-system-engine`, collecting colors, typography, spacing, borders/shadows, layout patterns, component candidates, `@font-face` declarations, CSS custom properties, and `@media` breakpoints in one stylesheet + element sweep yielded every ~160 nodes via `requestAnimationFrame`. Cache the completed `DesignSystemSnapshot` on `InspectionServicePort` so `Design System` and `Design MD` share one extraction until explicit Rescan.
  2. **Four-Tier Explicit Provenance:** Every extracted value distinguishes `custom-property`, `declared-stylesheet`, `computed-style`, and `inferred` (`confirmed: false` for semantic color roles, spacing scale assessments, and component similarity groupings).
  3. **W3C DTCG JSON + Validated CSS/Markdown Exports:** Export `.json` using W3C DTCG (`$schema`, `$value`, `$type`, `$extensions["com.webinspectorstudio.provenance"]`), `.css` with comment/declaration injection stripping separating confirmed `:root` custom properties from observed suggestions, and `.md` covering all 10 required sections with escaped Markdown table cells.
- **Consequences:**
  - (+) Zero external dependencies added (`0` new npm packages); zero host DOM mutations; shared inspection facade avoids re-scanning on tool switch.
  - (-) Cross-origin stylesheets blocked by CORS (`SecurityError`), closed Shadow DOM, cross-origin iframes, and pages exceeding 2,500 elements remain partially bounded and are explicitly reported under `limitations`.
