import type { DiagnosticLogEntry, OfflineMutation } from '../shared/types.ts';

const DB_NAME = 'printshop_pos_offline_v1';
const DB_VERSION = 1;
const SNAPSHOT_META_PREFIX = '__meta__::';

export type OfflineDbAvailability = 'ready' | 'unavailable';

export interface OfflineDbHealthSnapshot {
  availability: OfflineDbAvailability;
  dbName: string;
  hasCachedSnapshot: boolean;
  snapshotSavedAt: string | null;
  outboxCount: number;
  pendingCount: number;
  conflictCount: number;
  diagnosticsCount: number;
  checkedAt: string;
  errorMessage?: string;
}

const dbChangeListeners = new Set<() => void>();

export function subscribeOfflineDbChanges(listener: () => void): () => void {
  dbChangeListeners.add(listener);
  return () => {
    dbChangeListeners.delete(listener);
  };
}

function emitOfflineDbChange() {
  for (const listener of dbChangeListeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) {
        db.createObjectStore('kv');
      }
      if (!db.objectStoreNames.contains('outbox')) {
        db.createObjectStore('outbox', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('diagnostics')) {
        db.createObjectStore('diagnostics', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

export async function saveOfflineSnapshot<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openDb();
    const savedAt = new Date().toISOString();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      const store = tx.objectStore('kv');
      store.put(value, key);
      if (!key.startsWith(SNAPSHOT_META_PREFIX)) {
        store.put({ savedAt }, `${SNAPSHOT_META_PREFIX}${key}`);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    emitOfflineDbChange();
  } catch {
    // Graceful degradation when private browsing blocks IndexedDB
  }
}

export async function loadOfflineSnapshot<T>(key: string): Promise<T | null> {
  try {
    const db = await openDb();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction('kv', 'readonly');
      const req = tx.objectStore('kv').get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function removeOfflineSnapshot(key: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      const store = tx.objectStore('kv');
      store.delete(key);
      if (!key.startsWith(SNAPSHOT_META_PREFIX)) {
        store.delete(`${SNAPSHOT_META_PREFIX}${key}`);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    emitOfflineDbChange();
  } catch {
    // Graceful degradation when IndexedDB is unavailable
  }
}

export async function enqueueOfflineMutation(mutation: OfflineMutation): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('outbox', 'readwrite');
    tx.objectStore('outbox').put(mutation);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  emitOfflineDbChange();
}

export async function getOutboxMutations(): Promise<OfflineMutation[]> {
  try {
    const db = await openDb();
    return await new Promise<OfflineMutation[]>((resolve, reject) => {
      const tx = db.transaction('outbox', 'readonly');
      const req = tx.objectStore('outbox').getAll();
      req.onsuccess = () => resolve((req.result as OfflineMutation[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function removeOutboxMutation(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('outbox', 'readwrite');
    tx.objectStore('outbox').delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  emitOfflineDbChange();
}

export async function updateOutboxMutation(mutation: OfflineMutation): Promise<void> {
  await enqueueOfflineMutation(mutation);
}

export async function appendDiagnosticLog(entry: Omit<DiagnosticLogEntry, 'id' | 'timestamp'>): Promise<void> {
  try {
    const db = await openDb();
    const record: DiagnosticLogEntry = {
      id: `diag_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      ...entry,
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('diagnostics', 'readwrite');
      tx.objectStore('diagnostics').put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    emitOfflineDbChange();
  } catch {
    // Ignore storage quota errors
  }
}

export async function getDiagnosticLogs(): Promise<DiagnosticLogEntry[]> {
  try {
    const db = await openDb();
    const all = await new Promise<DiagnosticLogEntry[]>((resolve, reject) => {
      const tx = db.transaction('diagnostics', 'readonly');
      const req = tx.objectStore('diagnostics').getAll();
      req.onsuccess = () => resolve((req.result as DiagnosticLogEntry[]) || []);
      req.onerror = () => reject(req.error);
    });
    return all.sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, 100);
  } catch {
    return [];
  }
}

export async function getOfflineDbStatus(): Promise<OfflineDbHealthSnapshot> {
  const checkedAt = new Date().toISOString();
  if (typeof indexedDB === 'undefined') {
    return {
      availability: 'unavailable',
      dbName: DB_NAME,
      hasCachedSnapshot: false,
      snapshotSavedAt: null,
      outboxCount: 0,
      pendingCount: 0,
      conflictCount: 0,
      diagnosticsCount: 0,
      checkedAt,
    };
  }

  try {
    const db = await openDb();

    const [bootstrapSnapshot, bootstrapMeta, outboxItems, diagnosticsItems] = await Promise.all([
      new Promise<unknown>((resolve, reject) => {
        const tx = db.transaction('kv', 'readonly');
        const req = tx.objectStore('kv').get('bootstrap');
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => reject(req.error);
      }),
      new Promise<{ savedAt?: string } | null>((resolve, reject) => {
        const tx = db.transaction('kv', 'readonly');
        const req = tx.objectStore('kv').get(`${SNAPSHOT_META_PREFIX}bootstrap`);
        req.onsuccess = () => resolve((req.result as { savedAt?: string }) ?? null);
        req.onerror = () => reject(req.error);
      }),
      new Promise<OfflineMutation[]>((resolve, reject) => {
        const tx = db.transaction('outbox', 'readonly');
        const req = tx.objectStore('outbox').getAll();
        req.onsuccess = () => resolve((req.result as OfflineMutation[]) || []);
        req.onerror = () => reject(req.error);
      }),
      new Promise<DiagnosticLogEntry[]>((resolve, reject) => {
        const tx = db.transaction('diagnostics', 'readonly');
        const req = tx.objectStore('diagnostics').getAll();
        req.onsuccess = () => resolve((req.result as DiagnosticLogEntry[]) || []);
        req.onerror = () => reject(req.error);
      }),
    ]);

    const snapshotServerTime =
      bootstrapSnapshot &&
      typeof bootstrapSnapshot === 'object' &&
      'serverTime' in bootstrapSnapshot &&
      typeof (bootstrapSnapshot as { serverTime?: unknown }).serverTime === 'string'
        ? (bootstrapSnapshot as { serverTime: string }).serverTime
        : null;

    const pendingCount = outboxItems.filter(
      (m) => m.status === 'pending' || m.status === 'syncing',
    ).length;
    const conflictCount = outboxItems.filter(
      (m) => m.status === 'conflict' || m.status === 'failed',
    ).length;

    return {
      availability: 'ready',
      dbName: DB_NAME,
      hasCachedSnapshot: Boolean(bootstrapSnapshot),
      snapshotSavedAt: bootstrapMeta?.savedAt ?? snapshotServerTime,
      outboxCount: outboxItems.length,
      pendingCount,
      conflictCount,
      diagnosticsCount: diagnosticsItems.length,
      checkedAt,
    };
  } catch (err) {
    return {
      availability: 'unavailable',
      dbName: DB_NAME,
      hasCachedSnapshot: false,
      snapshotSavedAt: null,
      outboxCount: 0,
      pendingCount: 0,
      conflictCount: 0,
      diagnosticsCount: 0,
      checkedAt,
      errorMessage: err instanceof Error ? err.message : 'Unable to access IndexedDB',
    };
  }
}
