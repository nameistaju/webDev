# Changelog

## 0.1.0 — Phase 1: Extension Foundation (2026-12-06)

- Initialized npm workspaces (`packages/shared-types`, `packages/shared-utils`, `extension/`).
- Built minimal-permission MV3 extension shell (`activeTab`, `scripting`, `storage`) with direct action-icon toggle and `Alt+Shift+I` command.
- Implemented Top-Layer Shadow DOM (`popover="manual"` + `adoptedStyleSheets`) host with modal `<dialog>` restacking and Tailwind v4 `:host` + `px` isolation.
- Built floating draggable React 19 toolbar with 14 main tools + expandable 7 additional tools, dark/light themes, minimize/restore, settings, and honest `Planned · Phase N` status cards.
- Added Vitest unit suite and Playwright Chromium unpacked-extension E2E suite.
