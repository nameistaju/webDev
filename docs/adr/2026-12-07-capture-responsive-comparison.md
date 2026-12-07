# ADR-004: Phase 6 Capture, Responsive Testing & Visual Comparison

- **Date:** 2026-12-07
- **Status:** Accepted
- **Context:**
  Phase 6 promotes `capture` (`P`), `responsive` (`R`), and `visual-diff` (`V`) inside Web Inspector Studio without expanding Manifest V3 permissions (`activeTab`, `scripting`, `storage`) or adding new npm dependencies.
- **Decision:**
  1. **Background `captureVisibleTab` & IndexedDB Extension-Origin Storage:** Run `chrome.tabs.captureVisibleTab` with ~520ms minimum inter-capture pacing and quota retry backoff in `extension/src/background/index.ts`, avoiding host CSP exposure and Chrome `MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND` throttling. Persist full screenshots, thumbnails, and saved visual comparisons inside extension-origin IndexedDB (`web-inspector-studio-capture-db` in `capture-store.ts`, bounded to 24 captures / 12 comparisons / 40 MB) rather than host-origin IndexedDB or `chrome.storage.local`.
  2. **Content-Script Scroll-and-Stitch + Shadow Host Visibility Toggle:** Execute slice scrolling and DPR-aware 2D `<canvas>` stitching (`SAFE_CAPTURE_MAX_WIDTH` 4096, `SAFE_CAPTURE_MAX_HEIGHT` 16384, `SAFE_CAPTURE_MAX_PIXELS` 42M) inside `capture-engine`, toggling the Shadow DOM host (`visibility: hidden !important`) cleanly before frame grabs, suppressing fixed/sticky headers after slice 0 when enabled, and restoring scroll positions, `scrollBehavior`, and element inline styles inside `finally` blocks on completion, abort, or error.
  3. **Honest Responsive Testing Separation (`simulated-frame` vs `real-tab`):** Provide a static `<script>`-stripped HTML/CSS simulation preview frame (`sandbox="allow-same-origin"` `srcDoc`) with single & side-by-side preset frames alongside real browser window resizing (`chrome.windows.update`), reporting OS/Chrome minimum window constraints transparently instead of claiming hardware device or UA emulation.
  4. **Pure Pixel Diff Engine & Dual Normalization Strategies:** Compute RGBA pixel differences (`computePixelDiffBuffers`), coarse `32×32` region bounding boxes, and explicit `crop-common` vs `pad-max` dimension normalization inside `visual-comparison-engine` with interactive Side-by-Side, Opacity Overlay, Pixel Diff, and Split Wipe modes plus zoom/pan controls.
- **Consequences:**
  - (+) Zero new runtime dependencies, zero manifest permission expansion (`activeTab`, `scripting`, `storage`), and strict isolation of captured binary data inside extension-origin IndexedDB.
  - (-) Chrome window resizing via `chrome.windows.update` cannot narrow below OS/browser minimum window widths (~400–500px on desktop), and simulated iframe previews do not execute host JavaScript; both restrictions are explicitly surfaced in the UI and audit metadata.
