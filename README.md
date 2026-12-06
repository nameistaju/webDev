# Web Inspector Studio

Local-first Manifest V3 Chrome extension for website inspection, design extraction, visual editing, and cloning.

## Phase 3 Status (Visual Editing Engine — v0.3.0)

- **Ready in Phase 1–3:** MV3 service worker shell (`activeTab`, `scripting`, `storage`), direct extension icon toggle (`Alt+Shift+I`), Top-Layer Shadow DOM floating toolbar, reusable inspection engine (`Inspect`, `Colors`, `Fonts`, `Measure`, `DOM Layers`, `Flex & Grid`), and live visual editing engine (`Edit Text` + `Visual Edit` panel with Colors, Typography, Spacing & Dimensions, Appearance, `!important` preservation, and command-pattern Undo/Redo/Reset).
- **Planned (Phases 4–5):** `Arrange`, `Swap Font`, `Design MD`, `Design System`, `Assets`, `Capture`, `Tech Stack`, `Clone Page` + `local-companion`, `Responsive`, `Accessibility`, `Visual Diff`, `Animations`, `Asset Library`, `AI Slop`.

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
