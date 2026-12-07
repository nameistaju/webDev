# ADR-007: Phase 4 Asset Intelligence Engine & Client-Side Exports

- **Date:** 2026-12-07
- **Author:** Web Inspector Studio Engineering
- **Status:** Proposed (Pending Phase 4 Review)

## Context & Problem Statement

Phase 4 adds multi-category webpage asset discovery (`raster-image`, `svg`, `icon`, `font`, `video`, `audio`, `background-image`, `document`) and export capabilities (individual download, JSON, CSV, ZIP) while preserving minimal MV3 permissions (`activeTab`, `scripting`, `storage`), main-thread responsiveness, and strict untrusted-DOM safety.

## Considered Options

1. **Broad host permissions + `chrome.downloads` background fetcher**: Add `<all_urls>` and `downloads` permissions to proxy all cross-origin assets through the service worker. Rejected because it weakens privacy boundaries and violates Phase 1 architectural commitments.
2. **In-page Content-Script Batched Scanner (`fflate` MIT ZIP + Three.js Isolated Preview + Read-Only `MAIN` Probe)**: Place the reusable extraction, pure TS GLB/glTF parser, and export core inside `extension/src/modules/inspection-engine/assets/` (extending `InspectionServicePort`), yield via `requestAnimationFrame` with `AbortSignal`, sanitize inline SVGs with `XMLSerializer` + safe `data:image/svg+xml` previews (zero `innerHTML`), inspect `PerformanceResourceTiming` + on-demand `chrome.scripting.executeScript({ world: 'MAIN' })` for conservative 3D framework detection (Three.js, R3F, Babylon.js, PlayCanvas, WebGL, WebGPU) without adding `webRequest` or monkeypatching host `fetch`/`XHR`, render glTF/GLB previews in an isolated Shadow DOM `three@0.187.0` canvas (omitting external WASM Draco/Meshopt decoders while parsing extension metadata honestly), package ZIP exports with `fflate@0.8.3` preserving relative paths, and trigger downloads locally via `Blob` + `<a download>`.

## Decision Outcome

Selected **Option 2**. It reuses existing open Shadow DOM and same-origin iframe traversal (`scanAccessibleDom`), keeps UI separated from host DOM access, requires zero additional Chrome permissions (`activeTab`, `scripting`, `storage`), and adds only `fflate` (MIT) and `three` (MIT).

## Positive & Negative Consequences

- (+) Zero manifest permission expansion; no proxy server; deterministic unit testing under Vitest + JSDOM and real Chromium E2E coverage.
- (-) Cross-origin assets whose servers omit CORS headers cannot be fetched into a browser-side ZIP archive; these items are surfaced clearly with per-item diagnostics and direct HTTP(S) `Open` links.
