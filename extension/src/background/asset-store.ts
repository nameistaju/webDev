import type {
  AssetCollection,
  AssetLibraryStorageQuotaInfo,
  AssetLibraryStorageState,
  StoredAssetRecord,
} from '@wis/shared-types';

const DB_NAME = 'web-inspector-studio-asset-db';
const DB_VERSION = 1;
const COLLECTIONS_STORE = 'collections';
const ASSETS_STORE = 'savedAssets';

export const ASSET_LIBRARY_MAX_BYTES = 30 * 1024 * 1024;
export const ASSET_LIBRARY_MAX_RECORDS = 250;
export const ASSET_LIBRARY_MAX_COLLECTIONS = 25;

export interface AssetStorePort {
  list(): Promise<AssetLibraryStorageState>;
  createCollection(name: string): Promise<AssetLibraryStorageState>;
  renameCollection(id: string, name: string): Promise<AssetLibraryStorageState>;
  deleteCollection(id: string): Promise<AssetLibraryStorageState>;
  addToCollection(
    collectionId: string,
    records: readonly StoredAssetRecord[],
  ): Promise<AssetLibraryStorageState>;
  removeFromCollection(collectionId: string, assetId: string): Promise<AssetLibraryStorageState>;
  deleteAssetRecord(assetId: string): Promise<AssetLibraryStorageState>;
  clearPreviewCache(): Promise<AssetLibraryStorageState>;
}

function estimateRecordBytes(record: StoredAssetRecord): number {
  const payloadLen = record.cachedDataUrl ? record.cachedDataUrl.length : 0;
  return Math.max(record.byteSize, payloadLen, 256);
}

function computeQuota(
  collections: readonly AssetCollection[],
  savedAssets: readonly StoredAssetRecord[],
): AssetLibraryStorageQuotaInfo {
  const cachedPreviewCount = savedAssets.filter(
    (item) => item.storageOriginType === 'cached-preview' || item.hasOfflineBytes,
  ).length;
  const totalBytes = savedAssets.reduce((sum, item) => sum + estimateRecordBytes(item), 0);
  return {
    collectionCount: collections.length,
    savedAssetCount: savedAssets.length,
    cachedPreviewCount,
    totalBytes,
    maxBytes: ASSET_LIBRARY_MAX_BYTES,
  };
}

function sortState(
  collections: readonly AssetCollection[],
  savedAssets: readonly StoredAssetRecord[],
): AssetLibraryStorageState {
  const sortedCollections = [...collections].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const sortedAssets = [...savedAssets].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  return {
    collections: sortedCollections,
    savedAssets: sortedAssets,
    quota: computeQuota(sortedCollections, sortedAssets),
  };
}

function idbRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function idbTransactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export function createInMemoryAssetStore(): AssetStorePort {
  const collections = new Map<string, AssetCollection>();
  const savedAssets = new Map<string, StoredAssetRecord>();

  const listState = (): AssetLibraryStorageState =>
    sortState(Array.from(collections.values()), Array.from(savedAssets.values()));

  return {
    list() {
      return Promise.resolve(listState());
    },
    createCollection(rawName) {
      const name = rawName.trim() || 'Untitled Collection';
      if (collections.size >= ASSET_LIBRARY_MAX_COLLECTIONS) {
        return Promise.reject(
          new Error(
            `Collection limit reached (${ASSET_LIBRARY_MAX_COLLECTIONS} collections). Delete an old collection first.`,
          ),
        );
      }
      const now = new Date().toISOString();
      const id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `col-${crypto.randomUUID()}`
          : `col-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      collections.set(id, { id, name, createdAt: now, updatedAt: now, assetIds: [] });
      return Promise.resolve(listState());
    },
    renameCollection(id, rawName) {
      const existing = collections.get(id);
      if (existing) {
        collections.set(id, {
          ...existing,
          name: rawName.trim() || existing.name,
          updatedAt: new Date().toISOString(),
        });
      }
      return Promise.resolve(listState());
    },
    deleteCollection(id) {
      collections.delete(id);
      return Promise.resolve(listState());
    },
    addToCollection(collectionId, records) {
      const col = collections.get(collectionId);
      if (!col) {
        return Promise.reject(new Error(`Collection "${collectionId}" was not found.`));
      }

      const nextRecords = new Map(savedAssets);
      for (const rec of records) {
        nextRecords.set(rec.id, rec);
      }
      if (nextRecords.size > ASSET_LIBRARY_MAX_RECORDS) {
        return Promise.reject(
          new Error(
            `Saved asset limit reached (${ASSET_LIBRARY_MAX_RECORDS} assets). Clear old assets or preview cache first.`,
          ),
        );
      }
      const nextBytes = Array.from(nextRecords.values()).reduce(
        (sum, r) => sum + estimateRecordBytes(r),
        0,
      );
      if (nextBytes > ASSET_LIBRARY_MAX_BYTES) {
        return Promise.reject(
          new Error(
            `IndexedDB storage budget exceeded (${Math.round(nextBytes / (1024 * 1024))} MB > ${Math.round(ASSET_LIBRARY_MAX_BYTES / (1024 * 1024))} MB limit).`,
          ),
        );
      }

      for (const [k, v] of nextRecords.entries()) {
        savedAssets.set(k, v);
      }
      const idSet = new Set(col.assetIds);
      for (const rec of records) {
        idSet.add(rec.id);
      }
      collections.set(collectionId, {
        ...col,
        assetIds: Array.from(idSet),
        updatedAt: new Date().toISOString(),
      });
      return Promise.resolve(listState());
    },
    removeFromCollection(collectionId, assetId) {
      const col = collections.get(collectionId);
      if (col) {
        collections.set(collectionId, {
          ...col,
          assetIds: col.assetIds.filter((id) => id !== assetId),
          updatedAt: new Date().toISOString(),
        });
      }
      return Promise.resolve(listState());
    },
    deleteAssetRecord(assetId) {
      savedAssets.delete(assetId);
      for (const [colId, col] of collections.entries()) {
        if (col.assetIds.includes(assetId)) {
          collections.set(colId, {
            ...col,
            assetIds: col.assetIds.filter((id) => id !== assetId),
            updatedAt: new Date().toISOString(),
          });
        }
      }
      return Promise.resolve(listState());
    },
    clearPreviewCache() {
      for (const [id, rec] of savedAssets.entries()) {
        if (rec.cachedDataUrl || rec.storageOriginType === 'cached-preview') {
          const { cachedDataUrl: _omitted, ...rest } = rec;
          void _omitted;
          savedAssets.set(id, {
            ...rest,
            storageOriginType: 'url-reference',
            hasOfflineBytes: false,
            byteSize: 0,
          });
        }
      }
      return Promise.resolve(listState());
    },
  };
}

export function createIndexedDbAssetStore(): AssetStorePort {
  if (typeof indexedDB === 'undefined') {
    return createInMemoryAssetStore();
  }

  let dbPromise: Promise<IDBDatabase> | null = null;
  const openDb = (): Promise<IDBDatabase> => {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(COLLECTIONS_STORE)) {
          db.createObjectStore(COLLECTIONS_STORE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(ASSETS_STORE)) {
          db.createObjectStore(ASSETS_STORE, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        dbPromise = null;
        reject(request.error ?? new Error('Unable to open Asset Library IndexedDB'));
      };
    });
    return dbPromise;
  };

  const readAllState = async (): Promise<AssetLibraryStorageState> => {
    const db = await openDb();
    const tx = db.transaction([COLLECTIONS_STORE, ASSETS_STORE], 'readonly');
    const cols = await idbRequest(
      tx.objectStore(COLLECTIONS_STORE).getAll() as IDBRequest<AssetCollection[]>,
    );
    const assets = await idbRequest(
      tx.objectStore(ASSETS_STORE).getAll() as IDBRequest<StoredAssetRecord[]>,
    );
    await idbTransactionDone(tx);
    return sortState(cols, assets);
  };

  return {
    list: readAllState,
    async createCollection(rawName) {
      const state = await readAllState();
      if (state.collections.length >= ASSET_LIBRARY_MAX_COLLECTIONS) {
        throw new Error(
          `Collection limit reached (${ASSET_LIBRARY_MAX_COLLECTIONS} collections). Delete an old collection first.`,
        );
      }
      const now = new Date().toISOString();
      const id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `col-${crypto.randomUUID()}`
          : `col-${Date.now().toString(36)}`;
      const entry: AssetCollection = {
        id,
        name: rawName.trim() || 'Untitled Collection',
        createdAt: now,
        updatedAt: now,
        assetIds: [],
      };
      const db = await openDb();
      const tx = db.transaction([COLLECTIONS_STORE], 'readwrite');
      tx.objectStore(COLLECTIONS_STORE).put(entry);
      await idbTransactionDone(tx);
      return readAllState();
    },
    async renameCollection(id, rawName) {
      const db = await openDb();
      const tx = db.transaction([COLLECTIONS_STORE], 'readwrite');
      const store = tx.objectStore(COLLECTIONS_STORE);
      const existing = await idbRequest(store.get(id) as IDBRequest<AssetCollection | undefined>);
      if (existing) {
        store.put({
          ...existing,
          name: rawName.trim() || existing.name,
          updatedAt: new Date().toISOString(),
        });
      }
      await idbTransactionDone(tx);
      return readAllState();
    },
    async deleteCollection(id) {
      const db = await openDb();
      const tx = db.transaction([COLLECTIONS_STORE], 'readwrite');
      tx.objectStore(COLLECTIONS_STORE).delete(id);
      await idbTransactionDone(tx);
      return readAllState();
    },
    async addToCollection(collectionId, records) {
      const state = await readAllState();
      const existingCol = state.collections.find((c) => c.id === collectionId);
      if (!existingCol) {
        throw new Error(`Collection "${collectionId}" was not found.`);
      }
      const mergedMap = new Map(state.savedAssets.map((r) => [r.id, r]));
      for (const rec of records) {
        mergedMap.set(rec.id, rec);
      }
      if (mergedMap.size > ASSET_LIBRARY_MAX_RECORDS) {
        throw new Error(
          `Saved asset limit reached (${ASSET_LIBRARY_MAX_RECORDS} assets). Clear old records or preview cache first.`,
        );
      }
      const totalBytes = Array.from(mergedMap.values()).reduce(
        (sum, r) => sum + estimateRecordBytes(r),
        0,
      );
      if (totalBytes > ASSET_LIBRARY_MAX_BYTES) {
        throw new Error(
          `Asset Library storage budget exceeded (${Math.round(totalBytes / (1024 * 1024))} MB > ${Math.round(ASSET_LIBRARY_MAX_BYTES / (1024 * 1024))} MB limit).`,
        );
      }

      const idSet = new Set(existingCol.assetIds);
      for (const rec of records) {
        idSet.add(rec.id);
      }
      const db = await openDb();
      const tx = db.transaction([COLLECTIONS_STORE, ASSETS_STORE], 'readwrite');
      const assetStore = tx.objectStore(ASSETS_STORE);
      for (const rec of records) {
        assetStore.put(rec);
      }
      tx.objectStore(COLLECTIONS_STORE).put({
        ...existingCol,
        assetIds: Array.from(idSet),
        updatedAt: new Date().toISOString(),
      });
      await idbTransactionDone(tx);
      return readAllState();
    },
    async removeFromCollection(collectionId, assetId) {
      const db = await openDb();
      const tx = db.transaction([COLLECTIONS_STORE], 'readwrite');
      const store = tx.objectStore(COLLECTIONS_STORE);
      const col = await idbRequest(
        store.get(collectionId) as IDBRequest<AssetCollection | undefined>,
      );
      if (col) {
        store.put({
          ...col,
          assetIds: col.assetIds.filter((id) => id !== assetId),
          updatedAt: new Date().toISOString(),
        });
      }
      await idbTransactionDone(tx);
      return readAllState();
    },
    async deleteAssetRecord(assetId) {
      const db = await openDb();
      const tx = db.transaction([COLLECTIONS_STORE, ASSETS_STORE], 'readwrite');
      tx.objectStore(ASSETS_STORE).delete(assetId);
      const colStore = tx.objectStore(COLLECTIONS_STORE);
      const cols = await idbRequest(colStore.getAll() as IDBRequest<AssetCollection[]>);
      for (const col of cols) {
        if (col.assetIds.includes(assetId)) {
          colStore.put({
            ...col,
            assetIds: col.assetIds.filter((id) => id !== assetId),
            updatedAt: new Date().toISOString(),
          });
        }
      }
      await idbTransactionDone(tx);
      return readAllState();
    },
    async clearPreviewCache() {
      const db = await openDb();
      const tx = db.transaction([ASSETS_STORE], 'readwrite');
      const store = tx.objectStore(ASSETS_STORE);
      const all = await idbRequest(store.getAll() as IDBRequest<StoredAssetRecord[]>);
      for (const rec of all) {
        if (rec.cachedDataUrl || rec.storageOriginType === 'cached-preview') {
          const { cachedDataUrl: _omitted, ...rest } = rec;
          void _omitted;
          store.put({
            ...rest,
            storageOriginType: 'url-reference',
            hasOfflineBytes: false,
            byteSize: 0,
          });
        }
      }
      await idbTransactionDone(tx);
      return readAllState();
    },
  };
}
