# ADR-002: Independent Tool Workspace Architecture & Asset Library UX

- Status: Accepted (Confirmed via pre-implementation `grill-me` design interview)
- Date: 2026-12-07
- Context:
  Through Phase 4, Web Inspector Studio rendered tool panels inline inside the draggable 548px toolbar (`[data-testid="wis-toolbar"]`). For rich workflows—especially the Asset Library, 3D viewer, Visual Style Editor, and DOM Inspector—expanding the toolbar in-place pushes chrome across page content and constrains viewport ergonomics across desktop (`1280×720`, `1366×768`, `1920×1080`) and narrow viewports (`375×812`).
- Decision:
  1. **Detached Sibling Workspace (`ToolWorkspace`)**: Keep the signature compact `2×7` main + collapsible `More Tools (7)` floating toolbar as the persistent dock (`[data-testid="wis-toolbar"]`), and mount active tools and Studio Settings inside a detached, draggable, resizable, minimizable/maximizable sibling `ToolWorkspace` (`[data-testid="wis-workspace"]`) inside the same Shadow DOM Top Layer. Persist `workspacePosition`, `workspaceSize`, `workspaceMinimized`, and `workspaceMaximized` in `chrome.storage.local` via `ToolbarUiState`, and compute smart placement (`computeSmartWorkspacePosition`) above or beside the toolbar automatically.
  2. **Scoped Keyboard Shortcuts & Hierarchical `Escape`**: Bare single-key tool shortcuts (`I`, `A`, `C`, `F`, `M`, `T`, `L`, `G`, `/`) fire only when focus resides inside the Studio Shadow DOM UI (never stealing single keys from host sites), paired with global `Alt+Shift+<Key>` triggers and ordered `Escape` dismissal (fullscreen 3D modal -> asset detail drawer -> active picker -> Settings -> active workspace).
  3. **Integrated Slide-In Asset Detail Drawer & Embedded 3D Viewer**: Selecting any card in Asset Library opens a slide-in right-hand `AssetDetailDrawer` (full-pane on narrow viewports) displaying metadata, URL/copy/download actions, and dependencies, automatically loading the interactive `ThreeDPreviewModal` inline for `.glb`/`.gltf` assets with an optional expand toggle.
- Alternatives considered:
  - Converting the primary toolbar into a single wide horizontal bottom bar (rejected: dilutes the established Web Inspector Studio identity and increases wrapping/clipping risk on 768px/mobile screens).
  - Global bare-key capture or centered stacked modal dialogs for asset details (rejected: breaks host site text/hotkey ergonomics and creates awkward modal-on-modal stacking).
- Consequences:
  - Clear separation between tool launcher dock and active inspection/asset studio.
  - All existing tool panels inherit unified charcoal + purple design tokens (`tokens.ts`), flex-scroll sizing inside `ToolWorkspace`, and keyboard/hover/focus-visible parity.
  - Requires keeping existing `wis-*` `data-testid` hooks intact across detached sibling containers so Phase 1–4 functional guarantees remain testable and unbroken.
- Revisit when: Phase 5 introduces multi-panel split docking or multi-page clone previews requiring multi-pane workspace orchestration.
