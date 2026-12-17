# ADR-008: Phase 10 Advanced Asset Library, Collections Persistence & Engine Consolidation

- **Date:** 2026-12-10
- **Status:** Accepted
- **Context:**
  Phase 10 delivers Tool #21 (`asset-library`, shortcut `B`) — an Advanced Asset Library & Collections Management Workspace. Phase 4 had already built `asset-scanner`, `asset-deduplicator`, `asset-filters`, `asset-exporter`, `gltf-parser`, `AssetLibraryPanel`, `AssetDetailDrawer`, and lazy `ThreeDPreviewModal`. Creating a duplicate scanner, download engine, ZIP packer, or 3D viewer would bloat the extension bundle and fragment behavior between `Assets` (`A`) and `Asset Library` (`B`).

- **Decisions:**
  1. **Consolidate Instead of Duplicate:**
     - Both `Assets` (`A`, compact `780×470` frame) and `Asset Library` (`B`, expanded `1040×650` workspace) mount the single unified [`AssetLibraryPanel.tsx`](../../extension/src/modules/toolbar/components/panels/AssetLibraryPanel.tsx) backed by one shared `assetsData` scan cache and the single Phase 4 `inspection-engine/assets/` subsystem (`scanPageAssets`, `AssetDeduplicator`, `filterAndSortAssets`, `downloadSelectedAssetsZip`, `ThreeDPreviewModal`).
  2. **IndexedDB Collections & Explicit Reference vs. Offline Cache Distinction:**
     - Added [`extension/src/background/asset-store.ts`](../../extension/src/background/asset-store.ts) using IndexedDB (`web-inspector-studio-asset-db`, `30 MB` / `250` records / `25` collections cap, never storing binary previews in `chrome.storage.local`).
     - Every stored asset carries `storageOriginType: 'url-reference' | 'cached-preview' | 'downloaded-local'` and `hasOfflineBytes` so online source URL references are never misrepresented as permanently cached offline files. Clearing cache strips local IndexedDB preview bytes without altering live website resources or collection links.
  3. **Upgraded Provenance, Duplicate Grouping & Cancellable Categorized ZIP:**
     - Extended `AssetDeduplicator` (`buildDuplicateGroups`) to retain all DOM usage selectors (`additionalUsageRefs`), group normalized URL variants and content hashes without merging distinct paths solely on filename, and extended `downloadSelectedAssetsZip` with bounded concurrency (`4`), `AbortSignal` cancellation, progress callbacks, and optional category folder layout (`images/`, `svgs/`, `icons/`, `fonts/`, `videos/`, `audio/`, `backgrounds/`, `3d-models/`, `documents/`).

- **Consequences:**
  - **(+)** Zero added npm dependencies; zero duplicate engines; `manifest.json` minimal permissions preserved; Phase 4 & 4.1 tests continue passing untouched; clean separation between local extension storage and host DOM.
  - **(-)** Large remote HTTP assets cannot be cached as offline IndexedDB blobs automatically without CORS compliance (`hasOfflineBytes: false`, saved honestly as `url-reference`).
