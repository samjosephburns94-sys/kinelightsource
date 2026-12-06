// Audio and video files for timecoded shows live in the browser's IndexedDB — they're far too big for localStorage.
// Each is also copied to the bridge (showcontrol/backups/media), so a song or video is never only in one browser:
// if the browser doesn't have it (a different address or browser), it's fetched back from there.
const DB = 'lumen-media', STORE = 'files';
const bridge = () => `http://${typeof window !== 'undefined' ? window.location.hostname || '127.0.0.1' : '127.0.0.1'}:8787`;
/** Copy a file to the backup folder (quietly does nothing if the bridge isn't running). */
export async function backupMedia(id: string, file: Blob) {
  try { await fetch(`${bridge()}/media/${encodeURIComponent(id)}`, { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file }); } catch { /* bridge not running */ }
}
/** Make sure each of these files is in the backup folder too (for files added before backups existed). */
export async function backupAllMedia(ids: string[]) {
  for (const id of ids) {
    try {
      const head = await fetch(`${bridge()}/media/${encodeURIComponent(id)}`, { method: 'HEAD' });
      if (head.ok) continue;
      const blob = await getLocal(id);
      if (blob) await backupMedia(id, blob);
    } catch { return; }
  }
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function putMedia(file: Blob): Promise<string> {
  const id = `m${Date.now()}${Math.floor(Math.random() * 1e6)}`;
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(file, id);
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
  });
  void backupMedia(id, file);
  return id;
}

/** Store a file under a known id (opening a collated show puts its media back with the ids the show uses). */
export async function putMediaAs(id: string, file: Blob): Promise<void> {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(file, id);
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
  });
  urls.delete(id);
  void backupMedia(id, file);
}

/** Is this file stored in this browser (without reading it)? */
export async function hasLocal(id: string): Promise<boolean> {
  try {
    const db = await open();
    return await new Promise((resolve) => { const req = db.transaction(STORE).objectStore(STORE).getKey(id); req.onsuccess = () => resolve(req.result !== undefined); req.onerror = () => resolve(false); });
  } catch { return false; }
}
/** A stored file's size in bytes (0 if it isn't in this browser). */
export async function localSize(id: string): Promise<number> { const b = await getLocal(id).catch(() => null); return b?.size || 0; }

async function getLocal(id: string): Promise<Blob | null> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).get(id);
    req.onsuccess = () => resolve((req.result as Blob) || null);
    req.onerror = () => reject(req.error);
  });
}

/** A stored file — from this browser, or failing that from the backup folder (then kept in this browser too). */
export async function getMedia(id: string): Promise<Blob | null> {
  const local = await getLocal(id).catch(() => null);
  if (local) return local;
  try {
    const r = await fetch(`${bridge()}/media/${encodeURIComponent(id)}`);
    if (!r.ok) return null;
    const blob = await r.blob();
    const db = await open();
    await new Promise<void>((resolve) => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(blob, id); tx.oncomplete = () => resolve(); tx.onerror = () => resolve(); });
    return blob;
  } catch { return null; }
}

export async function deleteMedia(id: string) {
  const db = await open();
  db.transaction(STORE, 'readwrite').objectStore(STORE).delete(id);
  urls.delete(id);
}

const urls = new Map<string, string>();
/** Files being fetched right now. */
const fetching = new Map<string, Promise<string | null>>();
/**
 * An object URL for a stored file (cached for the session). Asked for again while it is still being fetched, it is
 * the one fetch that answers: the player, the screen output, the 3D wall and the video mapping all want a piece's
 * video at the same moment, and each used to fetch it separately — for a big video that isn't in this browser yet,
 * several copies of a download of gigabytes at once.
 */
export function mediaUrl(id: string): Promise<string | null> {
  const have = urls.get(id);
  if (have) return Promise.resolve(have);
  const going = fetching.get(id);
  if (going) return going;
  const p = (async () => {
    try {
      const blob = await getMedia(id);
      if (!blob) return null;
      const url = URL.createObjectURL(blob);
      urls.set(id, url);
      return url;
    } finally { fetching.delete(id); }
  })();
  fetching.set(id, p);
  return p;
}
/** Get these files ready ahead of time (what the running order will need next), so they start at once when their line runs. */
export function warmMedia(ids: (string | null | undefined)[]) { for (const id of ids) if (id && !urls.has(id) && !warmed.has(id)) { warmed.add(id); void mediaUrl(id).catch(() => null); } }
/** Files already asked for ahead of time this session (one that isn't anywhere is not asked for over and over). */
const warmed = new Set<string>();

/** How long a media file plays for. */
export function mediaDuration(file: Blob, kind: 'audio' | 'video'): Promise<number> {
  return new Promise((resolve) => {
    const el = document.createElement(kind);
    el.preload = 'metadata';
    el.onloadedmetadata = () => { resolve(Number.isFinite(el.duration) ? el.duration : 0); URL.revokeObjectURL(el.src); };
    el.onerror = () => resolve(0);
    el.src = URL.createObjectURL(file);
  });
}
