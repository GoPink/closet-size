// IndexedDB 저장소 (기기 안에만 저장)

import { parseBackup } from './records.js';

const DB_NAME = 'closet';
const DB_VERSION = 1;
const STORE = 'items';

let dbPromise;

function open() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const s = db.createObjectStore(STORE, { keyPath: 'id' });
        s.createIndex('category', 'category');
        s.createIndex('createdAt', 'createdAt');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    let result;
    t.oncomplete = () => resolve(result instanceof IDBRequest ? result.result : result);
    t.onabort = () => reject(t.error ?? new Error('저장 작업을 완료하지 못했습니다.'));
    try {
      result = fn(t.objectStore(STORE));
    } catch (err) {
      t.abort();
      reject(err);
    }
  });
}

export const getAll = async () => {
  const items = await tx('readonly', (s) => s.getAll());
  return items.sort((a, b) => b.createdAt - a.createdAt);
};

export const get = (id) => tx('readonly', (s) => s.get(id));

export function save(item) {
  const now = Date.now();
  const record = { ...item, id: item.id ?? crypto.randomUUID(), createdAt: item.createdAt ?? now, updatedAt: now };
  return tx('readwrite', (s) => s.put(record)).then(() => record);
}

export const remove = (id) => tx('readwrite', (s) => s.delete(id));

export async function exportJSON() {
  return JSON.stringify({ app: 'closet', version: 1, exportedAt: new Date().toISOString(), items: await getAll() });
}

/** 검증된 백업을 한 트랜잭션에 저장한다. 승인된 ID만 덮어쓴다. */
export async function importJSON(text, confirmOverwrite) {
  const items = parseBackup(text);
  const existingIds = new Set((await getAll()).map((item) => item.id));
  const overwriteIds = new Set(items.filter((item) => existingIds.has(item.id)).map((item) => item.id));
  if (overwriteIds.size && !confirmOverwrite?.(overwriteIds.size)) return null;
  await tx('readwrite', (s) => {
    for (const item of items) {
      if (overwriteIds.has(item.id)) s.put(item);
      else s.add(item);
    }
  });
  return items.length;
}

/** 브라우저가 저장 공간을 임의로 지우지 않도록 요청 */
export function requestPersist() {
  return navigator.storage?.persist?.().catch(() => false);
}
