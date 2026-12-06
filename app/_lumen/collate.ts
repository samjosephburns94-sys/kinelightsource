/**
 * Collate: the whole show and every file it uses — songs, back-wall videos, rehearsal videos and their tracking —
 * gathered into one file (a .zip, so Finder can open it too). Opening a collated file puts the media back into this
 * browser and loads the show, so a show moves to another Mac in one go.
 */
import { getMedia, putMediaAs } from './media';
import { normaliseShow } from './store';
import type { Programmer, ShowState } from './types';

export type MediaItem = { id: string; name: string; kind: 'song' | 'video' | 'rehearsal' | 'tracking' | 'photo'; piece: string };
export type CollateOptions = { songs: boolean; videos: boolean; rehearsals: boolean };

/** Every media file the show refers to (each once). */
export function showMedia(show: ShowState): MediaItem[] {
  const out = new Map<string, MediaItem>();
  for (const p of show.productions || []) for (const a of p.acts) for (const t of a.tracks) {
    if (t.audio) out.set(t.audio.mediaId, { id: t.audio.mediaId, name: t.audio.name, kind: 'song', piece: t.name });
    if (t.video) out.set(t.video.mediaId, { id: t.video.mediaId, name: t.video.name, kind: 'video', piece: t.name });
    if (t.rehearsal) out.set(t.rehearsal.mediaId, { id: t.rehearsal.mediaId, name: t.rehearsal.name, kind: 'rehearsal', piece: t.name });
    if (t.analysis) out.set(t.analysis.mediaId, { id: t.analysis.mediaId, name: `${t.name} tracking.json`, kind: 'tracking', piece: t.name });
  }
  // Looks' stage photos always travel with the show.
  for (const l of show.looks || []) if (l.photo) out.set(`lookphoto-${l.id}`, { id: `lookphoto-${l.id}`, name: `${l.name} photo.jpg`, kind: 'photo', piece: 'Looks' });
  return [...out.values()];
}

export const showName = (show: ShowState) => show.productions?.find((p) => p.id === show.activeProduction)?.name || show.shows.find((s) => s.id === show.activeShow)?.name || 'Show';
const safe = (s: string) => s.replace(/[/\\?%*:|"<>]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80) || 'file';
const stamp = () => { const d = new Date(), p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}`; };
export const collatedName = (show: ShowState) => `${safe(showName(show))} — collated ${stamp()}.zip`;

/* ---------- a small zip writer / reader (stored, no compression — media files are already compressed) ---------- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
async function crc32(blob: Blob, onBytes?: (n: number) => void): Promise<number> {
  let c = 0xffffffff;
  const step = 8 << 20;
  for (let at = 0; at < blob.size; at += step) {
    const b = new Uint8Array(await blob.slice(at, at + step).arrayBuffer());
    for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
    onBytes?.(b.length);
  }
  return (c ^ 0xffffffff) >>> 0;
}
const enc = new TextEncoder();

/** Build a zip from named blobs. Progress goes 0..1 by bytes read. */
export async function makeZip(files: { name: string; data: Blob }[], onProgress?: (f: number) => void): Promise<Blob> {
  const total = files.reduce((n, f) => n + f.data.size, 0) || 1;
  if (total > 3.9e9) throw new Error('That’s more than 4 GB of media — too big for one collated file. Leave the rehearsal videos out and try again.');
  let done = 0;
  const parts: BlobPart[] = [], central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  const d = new Date(), dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const f of files) {
    const name = new Uint8Array(enc.encode(f.name)), size = f.data.size;
    const crc = await crc32(f.data, (n) => { done += n; onProgress?.(done / total); });
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); local.setUint16(8, 0, true);
    local.setUint16(10, dosTime, true); local.setUint16(12, dosDate, true); local.setUint32(14, crc, true); local.setUint32(18, size, true); local.setUint32(22, size, true);
    local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
    parts.push(local.buffer, name, f.data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true); cen.setUint16(10, 0, true);
    cen.setUint16(12, dosTime, true); cen.setUint16(14, dosDate, true); cen.setUint32(16, crc, true); cen.setUint32(20, size, true); cen.setUint32(24, size, true);
    cen.setUint16(28, name.length, true); cen.setUint32(42, offset, true);
    const c = new Uint8Array(46 + name.length); c.set(new Uint8Array(cen.buffer), 0); c.set(name, 46); central.push(c);
    offset += 30 + name.length + size;
  }
  const cenSize = central.reduce((n, c) => n + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, cenSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

/** Read the files out of a zip made by makeZip (stored entries only). */
export async function readZip(zip: Blob): Promise<Map<string, Blob>> {
  const tail = new DataView(await zip.slice(Math.max(0, zip.size - 65558)).arrayBuffer());
  let e = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('not a zip');
  const count = tail.getUint16(e + 10, true), cenSize = tail.getUint32(e + 12, true), cenAt = tail.getUint32(e + 16, true);
  const cen = new DataView(await zip.slice(cenAt, cenAt + cenSize).arrayBuffer());
  const dec = new TextDecoder(), out = new Map<string, Blob>();
  for (let i = 0, p = 0; i < count; i++) {
    const method = cen.getUint16(p + 10, true), size = cen.getUint32(p + 20, true), nl = cen.getUint16(p + 28, true), xl = cen.getUint16(p + 30, true), cl = cen.getUint16(p + 32, true), off = cen.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cen.buffer, cen.byteOffset + p + 46, nl));
    if (method !== 0) throw new Error(`${name} is compressed — open collated files made by Kinelight`);
    const lh = new DataView(await zip.slice(off, off + 30).arrayBuffer());
    const start = off + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    out.set(name, zip.slice(start, start + size));
    p += 46 + nl + xl + cl;
  }
  return out;
}

/* ---------- collate / open ---------- */
const ext = (name: string, type?: string) => (name.match(/\.[a-z0-9]{2,5}$/i)?.[0] || (type?.includes('json') ? '.json' : type?.includes('video') ? '.mp4' : type?.includes('audio') ? '.mp3' : ''));

export type CollateResult = { blob: Blob; name: string; included: number; missing: MediaItem[]; bytes: number };

export async function collate(show: ShowState, prog: Programmer, opt: CollateOptions, onProgress?: (f: number, what: string) => void): Promise<CollateResult> {
  const want = showMedia(show).filter((m) => (m.kind === 'photo' ? true : m.kind === 'song' ? opt.songs : m.kind === 'video' ? opt.videos : opt.rehearsals));
  const files: { name: string; data: Blob }[] = [];
  const manifest: { id: string; file: string; name: string; kind: string; piece: string; type: string; bytes: number }[] = [];
  const missing: MediaItem[] = [];
  for (let i = 0; i < want.length; i++) {
    const m = want[i];
    onProgress?.(i / Math.max(1, want.length) * 0.3, `Gathering ${m.name}`);
    const blob = await getMedia(m.id).catch(() => null);
    if (!blob) { missing.push(m); continue; }
    const file = `media/${safe(m.piece)} — ${safe(m.name.replace(/\.[^.]+$/, ''))} (${m.id})${ext(m.name, blob.type)}`;
    files.push({ name: file, data: blob });
    manifest.push({ id: m.id, file, name: m.name, kind: m.kind, piece: m.piece, type: blob.type, bytes: blob.size });
  }
  const savedAt = new Date().toISOString();
  const showJson = JSON.stringify({ kinelight: 2, savedAt, show, programmer: prog }, null, 2);
  const readme = `${showName(show)}\nCollated by Kinelight on ${new Date().toLocaleString()}.\n\nOpen this file in Kinelight (Disk → Open a collated show) to load the show with all its songs and videos.\nshow.kinelight is the show on its own; media/ holds the songs, videos and tracking it uses.\n`;
  files.unshift(
    { name: 'manifest.json', data: new Blob([JSON.stringify({ kinelight: 'collated', version: 1, savedAt, show: showName(show), media: manifest }, null, 2)], { type: 'application/json' }) },
    { name: 'show.kinelight', data: new Blob([showJson], { type: 'application/json' }) },
    { name: 'README.txt', data: new Blob([readme], { type: 'text/plain' }) },
  );
  const blob = await makeZip(files, (f) => onProgress?.(0.3 + f * 0.7, 'Packing'));
  return { blob, name: collatedName(show), included: manifest.length, missing, bytes: blob.size };
}

/** Open a collated file: put its media back into this browser and return the show to load. */
export async function openCollated(file: Blob, onProgress?: (f: number) => void): Promise<{ show: ShowState; programmer?: Programmer; media: number }> {
  const entries = await readZip(file);
  const showBlob = entries.get('show.kinelight');
  if (!showBlob) throw new Error('This zip isn’t a collated Kinelight show');
  const data = JSON.parse(await showBlob.text());
  const man = entries.get('manifest.json');
  const list: { id: string; file: string; type: string }[] = man ? JSON.parse(await man.text()).media || [] : [];
  let n = 0;
  for (const m of list) {
    const b = entries.get(m.file); if (!b) continue;
    await putMediaAs(m.id, new Blob([b], { type: m.type || b.type }));
    n++; onProgress?.(n / Math.max(1, list.length));
  }
  return { show: normaliseShow(data.show || data), programmer: data.programmer?.levels ? data.programmer : undefined, media: n };
}

/* ---------- where it goes ---------- */
type DirHandle = { name: string; getFileHandle: (n: string, o: { create: boolean }) => Promise<{ createWritable: () => Promise<{ write: (b: Blob) => Promise<void>; close: () => Promise<void> }> }> };
type Picker = { showDirectoryPicker?: (o?: { mode?: string; id?: string }) => Promise<DirHandle> };

/** Can this browser write straight into a folder you choose (Chrome, Edge, the Mac app)? */
export const canPickFolder = () => typeof window !== 'undefined' && typeof (window as unknown as Picker).showDirectoryPicker === 'function';

/** Ask for a folder in the browser. Null if cancelled. */
export async function pickFolder(): Promise<DirHandle | null> {
  try { return await (window as unknown as Picker).showDirectoryPicker!({ mode: 'readwrite', id: 'kinelight-collate' }); } catch { return null; }
}
export async function writeToFolder(dir: DirHandle, name: string, blob: Blob) {
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable(); await w.write(blob); await w.close();
}
/** Save to the Downloads folder (any browser). */
export function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
