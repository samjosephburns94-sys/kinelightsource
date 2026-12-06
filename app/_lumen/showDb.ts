/**
 * The show is kept in the browser's database (IndexedDB), not localStorage: localStorage only allows about 5 MB per
 * address, and a show with a few hundred cues (each with its earlier versions) and looks outgrows that.
 * (The showcontrol folder backup through the bridge carries on as before.)
 */
const DB = 'kinelight', STORE = 'kv', KEY = 'show';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export async function readShowJson(): Promise<string | null> {
  const db = await open();
  try {
    return await new Promise<string | null>((resolve, reject) => {
      const q = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
      q.onsuccess = () => resolve(typeof q.result === 'string' ? q.result : null);
      q.onerror = () => reject(q.error);
    });
  } finally { db.close(); }
}

export async function writeShowJson(json: string): Promise<void> {
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const t = db.transaction(STORE, 'readwrite');
      t.objectStore(STORE).put(json, KEY);
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally { db.close(); }
}
