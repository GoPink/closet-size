// IndexedDB 저장소 (기기 안에만 저장)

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
    const result = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(result?.result ?? result);
    t.onerror = () => reject(t.error);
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

/** 백업 파일을 불러온다. 같은 id는 덮어쓴다. 불러온 개수를 반환. */
export async function importJSON(text) {
  const data = JSON.parse(text);
  const items = Array.isArray(data) ? data : data.items;
  if (!Array.isArray(items)) throw new Error('백업 파일 형식이 아닙니다.');
  await tx('readwrite', (s) => items.forEach((it) => it.id && s.put(it)));
  return items.length;
}

/** 브라우저가 저장 공간을 임의로 지우지 않도록 요청 */
export function requestPersist() {
  return navigator.storage?.persist?.().catch(() => false);
}
