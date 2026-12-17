import type {
  CaptureStorageLimits,
  CaptureStorageListResult,
  CaptureStorageQuotaInfo,
  StoredCaptureRecord,
  StoredCaptureSummary,
  StoredComparisonRecord,
} from '@wis/shared-types';
import { DEFAULT_CAPTURE_STORAGE_LIMITS } from '@wis/shared-utils';

const DB_NAME = 'web-inspector-studio-capture-db';
const DB_VERSION = 1;
const CAPTURES_STORE = 'captures';
const COMPARISONS_STORE = 'comparisons';

export interface CaptureStorePort {
  list(): Promise<CaptureStorageListResult>;
  getCapture(id: string): Promise<StoredCaptureRecord | null>;
  saveCapture(record: StoredCaptureRecord): Promise<{
    readonly saved: StoredCaptureSummary;
    readonly quota: CaptureStorageQuotaInfo;
  }>;
  renameCapture(
    id: string,
    label: string,
  ): Promise<{ readonly updated: StoredCaptureSummary | null }>;
  deleteCapture(id: string): Promise<{
    readonly deleted: boolean;
    readonly quota: CaptureStorageQuotaInfo;
  }>;
  saveComparison(record: StoredComparisonRecord): Promise<{
    readonly saved: StoredComparisonRecord;
    readonly quota: CaptureStorageQuotaInfo;
  }>;
  deleteComparison(id: string): Promise<{
    readonly deleted: boolean;
    readonly quota: CaptureStorageQuotaInfo;
  }>;
}

function toSummary(record: StoredCaptureRecord): StoredCaptureSummary {
  return {
    metadata: record.metadata,
    thumbnailDataUrl: record.thumbnailDataUrl || record.dataUrl,
  };
}

function estimateRecordBytes(record: StoredCaptureRecord): number {
  return Math.max(record.metadata.byteSize, record.dataUrl.length + record.thumbnailDataUrl.length);
}

function estimateComparisonBytes(record: StoredComparisonRecord): number {
  return Math.max(record.byteSize, record.diffDataUrl.length);
}

function computeQuota(
  captures: readonly StoredCaptureRecord[],
  comparisons: readonly StoredComparisonRecord[],
  limits: CaptureStorageLimits,
): CaptureStorageQuotaInfo {
  const captureBytes = captures.reduce((sum, item) => sum + estimateRecordBytes(item), 0);
  const comparisonBytes = comparisons.reduce((sum, item) => sum + estimateComparisonBytes(item), 0);
  return {
    captureCount: captures.length,
    comparisonCount: comparisons.length,
    totalBytes: captureBytes + comparisonBytes,
    limits,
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

export function createInMemoryCaptureStore(
  limits: CaptureStorageLimits = DEFAULT_CAPTURE_STORAGE_LIMITS,
): CaptureStorePort {
  const captures = new Map<string, StoredCaptureRecord>();
  const comparisons = new Map<string, StoredComparisonRecord>();

  const snapshot = (): CaptureStorageListResult => {
    const captureRecords = Array.from(captures.values()).sort((a, b) =>
      b.metadata.createdAt.localeCompare(a.metadata.createdAt),
    );
    const comparisonRecords = Array.from(comparisons.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    return {
      captures: captureRecords.map(toSummary),
      comparisons: comparisonRecords,
      quota: computeQuota(captureRecords, comparisonRecords, limits),
    };
  };

  return {
    list: () => Promise.resolve(snapshot()),
    getCapture: (id) => Promise.resolve(captures.get(id) ?? null),
    saveCapture(record) {
      const existing = captures.get(record.metadata.id);
      const otherCaptures = Array.from(captures.values()).filter(
        (item) => item.metadata.id !== record.metadata.id,
      );
      if (!existing && otherCaptures.length >= limits.maxCaptures) {
        return Promise.reject(
          new Error(`Capture limit reached (${limits.maxCaptures}). Delete older captures first.`),
        );
      }
      const nextQuota = computeQuota(
        [...otherCaptures, record],
        Array.from(comparisons.values()),
        limits,
      );
      if (nextQuota.totalBytes > limits.maxTotalBytes) {
        return Promise.reject(
          new Error('Local IndexedDB capture budget exceeded. Delete older captures first.'),
        );
      }
      captures.set(record.metadata.id, record);
      return Promise.resolve({
        saved: toSummary(record),
        quota: snapshot().quota,
      });
    },
    renameCapture(id, label) {
      const existing = captures.get(id);
      if (!existing) return Promise.resolve({ updated: null });
      const cleanLabel = label.trim().slice(0, 80) || existing.metadata.label;
      const updated: StoredCaptureRecord = {
        ...existing,
        metadata: {
          ...existing.metadata,
          label: cleanLabel,
        },
      };
      captures.set(id, updated);
      return Promise.resolve({ updated: toSummary(updated) });
    },
    deleteCapture(id) {
      const deleted = captures.delete(id);
      return Promise.resolve({ deleted, quota: snapshot().quota });
    },
    saveComparison(record) {
      const existing = comparisons.get(record.id);
      const otherComparisons = Array.from(comparisons.values()).filter(
        (item) => item.id !== record.id,
      );
      if (!existing && otherComparisons.length >= limits.maxComparisons) {
        return Promise.reject(
          new Error(
            `Comparison history limit reached (${limits.maxComparisons}). Delete older comparisons first.`,
          ),
        );
      }
      const nextQuota = computeQuota(
        Array.from(captures.values()),
        [...otherComparisons, record],
        limits,
      );
      if (nextQuota.totalBytes > limits.maxTotalBytes) {
        return Promise.reject(
          new Error('Local IndexedDB comparison budget exceeded. Free space before saving.'),
        );
      }
      comparisons.set(record.id, record);
      return Promise.resolve({
        saved: record,
        quota: snapshot().quota,
      });
    },
    deleteComparison(id) {
      const deleted = comparisons.delete(id);
      return Promise.resolve({ deleted, quota: snapshot().quota });
    },
  };
}

export function createIndexedDbCaptureStore(
  idb: IDBFactory = indexedDB,
  limits: CaptureStorageLimits = DEFAULT_CAPTURE_STORAGE_LIMITS,
): CaptureStorePort {
  let dbPromise: Promise<IDBDatabase> | null = null;

  const openDb = (): Promise<IDBDatabase> => {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = idb.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(CAPTURES_STORE)) {
          db.createObjectStore(CAPTURES_STORE, { keyPath: 'metadata.id' });
        }
        if (!db.objectStoreNames.contains(COMPARISONS_STORE)) {
          db.createObjectStore(COMPARISONS_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        reject(req.error ?? new Error('Unable to open IndexedDB capture storage'));
      };
    });
    return dbPromise;
  };

  const readAll = async (): Promise<{
    readonly captureRecords: StoredCaptureRecord[];
    readonly comparisonRecords: StoredComparisonRecord[];
  }> => {
    const db = await openDb();
    const tx = db.transaction([CAPTURES_STORE, COMPARISONS_STORE], 'readonly');
    const capturesStore = tx.objectStore(CAPTURES_STORE);
    const comparisonsStore = tx.objectStore(COMPARISONS_STORE);
    const [captureRecords, comparisonRecords] = await Promise.all([
      idbRequest<StoredCaptureRecord[]>(
        capturesStore.getAll() as IDBRequest<StoredCaptureRecord[]>,
      ),
      idbRequest<StoredComparisonRecord[]>(
        comparisonsStore.getAll() as IDBRequest<StoredComparisonRecord[]>,
      ),
    ]);
    await idbTransactionDone(tx);
    captureRecords.sort((a, b) => b.metadata.createdAt.localeCompare(a.metadata.createdAt));
    comparisonRecords.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { captureRecords, comparisonRecords };
  };

  return {
    async list() {
      const { captureRecords, comparisonRecords } = await readAll();
      return {
        captures: captureRecords.map(toSummary),
        comparisons: comparisonRecords,
        quota: computeQuota(captureRecords, comparisonRecords, limits),
      };
    },
    async getCapture(id) {
      const db = await openDb();
      const tx = db.transaction(CAPTURES_STORE, 'readonly');
      const record = await idbRequest<StoredCaptureRecord | undefined>(
        tx.objectStore(CAPTURES_STORE).get(id) as IDBRequest<StoredCaptureRecord | undefined>,
      );
      await idbTransactionDone(tx);
      return record ?? null;
    },
    async saveCapture(record) {
      const { captureRecords, comparisonRecords } = await readAll();
      const existing = captureRecords.some((item) => item.metadata.id === record.metadata.id);
      const others = captureRecords.filter((item) => item.metadata.id !== record.metadata.id);
      if (!existing && others.length >= limits.maxCaptures) {
        throw new Error(
          `Capture limit reached (${limits.maxCaptures}). Delete older captures before saving more.`,
        );
      }
      const nextCaptures = [record, ...others];
      const nextQuota = computeQuota(nextCaptures, comparisonRecords, limits);
      if (nextQuota.totalBytes > limits.maxTotalBytes) {
        throw new Error(
          `Local capture budget exceeded (${Math.round(limits.maxTotalBytes / (1024 * 1024))} MB max). Delete older captures or comparisons first.`,
        );
      }

      const db = await openDb();
      const tx = db.transaction(CAPTURES_STORE, 'readwrite');
      try {
        await idbRequest(tx.objectStore(CAPTURES_STORE).put(record));
        await idbTransactionDone(tx);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'QuotaExceededError') {
          throw new Error(
            'Browser IndexedDB storage quota exceeded. Export existing captures as ZIP or delete older items, or capture as JPEG.',
            { cause: err },
          );
        }
        throw err;
      }
      return {
        saved: toSummary(record),
        quota: nextQuota,
      };
    },
    async renameCapture(id, label) {
      const db = await openDb();
      const tx = db.transaction(CAPTURES_STORE, 'readwrite');
      const store = tx.objectStore(CAPTURES_STORE);
      const existing = await idbRequest<StoredCaptureRecord | undefined>(
        store.get(id) as IDBRequest<StoredCaptureRecord | undefined>,
      );
      if (!existing) {
        await idbTransactionDone(tx);
        return { updated: null };
      }
      const cleanLabel = label.trim().slice(0, 80) || existing.metadata.label;
      const updated: StoredCaptureRecord = {
        ...existing,
        metadata: {
          ...existing.metadata,
          label: cleanLabel,
        },
      };
      await idbRequest(store.put(updated));
      await idbTransactionDone(tx);
      return { updated: toSummary(updated) };
    },
    async deleteCapture(id) {
      const db = await openDb();
      const tx = db.transaction(CAPTURES_STORE, 'readwrite');
      const store = tx.objectStore(CAPTURES_STORE);
      const existing = await idbRequest<StoredCaptureRecord | undefined>(
        store.get(id) as IDBRequest<StoredCaptureRecord | undefined>,
      );
      if (existing) {
        await idbRequest(store.delete(id));
      }
      await idbTransactionDone(tx);
      const { captureRecords, comparisonRecords } = await readAll();
      return {
        deleted: Boolean(existing),
        quota: computeQuota(captureRecords, comparisonRecords, limits),
      };
    },
    async saveComparison(record) {
      const { captureRecords, comparisonRecords } = await readAll();
      const existing = comparisonRecords.some((item) => item.id === record.id);
      const others = comparisonRecords.filter((item) => item.id !== record.id);
      if (!existing && others.length >= limits.maxComparisons) {
        throw new Error(
          `Comparison history limit reached (${limits.maxComparisons}). Delete older comparisons first.`,
        );
      }
      const nextComparisons = [record, ...others];
      const nextQuota = computeQuota(captureRecords, nextComparisons, limits);
      if (nextQuota.totalBytes > limits.maxTotalBytes) {
        throw new Error(
          `Local storage budget exceeded (${Math.round(limits.maxTotalBytes / (1024 * 1024))} MB max). Delete older items first.`,
        );
      }

      const db = await openDb();
      const tx = db.transaction(COMPARISONS_STORE, 'readwrite');
      await idbRequest(tx.objectStore(COMPARISONS_STORE).put(record));
      await idbTransactionDone(tx);
      return {
        saved: record,
        quota: nextQuota,
      };
    },
    async deleteComparison(id) {
      const db = await openDb();
      const tx = db.transaction(COMPARISONS_STORE, 'readwrite');
      const store = tx.objectStore(COMPARISONS_STORE);
      const existing = await idbRequest<StoredComparisonRecord | undefined>(
        store.get(id) as IDBRequest<StoredComparisonRecord | undefined>,
      );
      if (existing) {
        await idbRequest(store.delete(id));
      }
      await idbTransactionDone(tx);
      const { captureRecords, comparisonRecords } = await readAll();
      return {
        deleted: Boolean(existing),
        quota: computeQuota(captureRecords, comparisonRecords, limits),
      };
    },
  };
}
