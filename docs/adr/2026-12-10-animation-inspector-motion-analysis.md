# ADR-007: Phase 9 Animation Inspector & Motion Analysis Architecture

- **Date:** 2026-12-10
- **Status:** Accepted
- **Context:**
  Phase 9 delivers an Animation Inspector & Motion Analysis Engine capable of discovering CSS `@keyframes` animations, active vs. configured CSS transitions, Web Animations API (`document.getAnimations()`) instances, `prefers-reduced-motion` compliance rules, live timeline scrubbing/playback controls, and CSS/JSON/Markdown exports without mutating host animations or installing heavy external dependencies.

- **Decisions:**
  1. **Zero-Dependency Native Browser Motion Engine (`animation-engine`):**
     - Reuses `dom-engine` (`scanAccessibleDom` 2,500-node cap, `DomNodeRegistry`, `buildCssSelector`, `isExtensionOwnElement`) and native CSSOM / WAAPI interfaces (`CSSKeyframesRule`, `CSSMediaRule`, `document.getAnimations()`, `ShadowRoot.getAnimations()`).
     - Lazily instantiates `AnimationEngineController` inside `InspectionServicePort` (`getAnimationEngine()`) only when the user opens **Animations** (`N`) and clicks **Scan Animations**. No persistent timers, observers, or `requestAnimationFrame` loops run outside explicit timeline viewing, and session handles use `WeakRef<Animation>` + `WeakRef<Element>` cleared on tool switch or unload.
  2. **Explicit Separation of Configured vs. Runtime Transitions & Inferred Cues:**
     - Configured `transition-*` CSS declarations (filtering out browser default `all 0s`) are classified distinctly (`css-transition-configured`, `playState: 'configured'`, read-only) from active `CSSTransition` runtime objects (`css-transition-runtime`).
     - Optional DOM/WAAPI library signatures (Framer Motion, GSAP, Lottie, Motion One) are labeled `confirmed: false` inferred cues rather than claiming framework timeline recovery.
  3. **Honest Stylesheet Access & Playback Control Scope:**
     - Cross-origin stylesheets throwing `SecurityError` are surfaced cleanly in `inaccessibleStylesheets` and `keyframeLimitation` instead of fabricating `@keyframes` steps or reduced-motion rules.
     - Single-instance playback actions (`play`, `pause`, `reverse`, `cancel`, `restart`, `playbackRate`, `currentTime` scrub) and workspace-wide speed/pause controls (`0.25x`–`4x`) report exact control scope (`single-instance`, `element-shared`, `document-wide`, or `read-only-configured`).

- **Consequences:**
  - **(+)** Zero added third-party dependencies (`0` npm changes; `npm audit` stays at 0 vulnerabilities); `manifest.json` minimal permissions unchanged; zero host DOM mutations; safe memory cleanup via `WeakRef`.
  - **(-)** Pure JS `requestAnimationFrame` loops that do not touch WAAPI/CSS and `@keyframes` inside unreadable cross-origin stylesheets remain outside direct scrubber control and are explicitly documented as limitations.
