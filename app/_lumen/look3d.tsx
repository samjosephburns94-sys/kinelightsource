'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useLumen } from './context';
import { Engine } from './engine';
import { deleteMedia, hasLocal, mediaUrl, putMediaAs } from './media';
import { player } from './player';
import StageView from './StageView';
import type { Look } from './types';

/**
 * A 3D picture of every look, always from the same angle (straight on from the front, the whole rig in view), saved with the show's media as
 * `look3d-<id>-<fingerprint of its lights>`. It is made when a look is recorded or updated (and for older looks from
 * the Looks page), in a hidden 3D view of its own — never the one on screen — and not while a piece is playing.
 * Nothing is added to the show file: a look whose lights change simply has no picture under its new fingerprint
 * until the new one is made.
 */
export const LOOK3D_VIEW = 'front' as const;
const W = 800, H = 320, SETTLE_MS = 1400;
const mediaId = (l: Look) => `look3d-${l.id}-${lookSig(l)}`;

/** A short fingerprint of a look's lights, to tell when its picture is out of date. */
export function lookSig(l: Look): string {
  const s = JSON.stringify([l.levels || {}, l.vdim || {}, l.aims || {}]);
  let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

const queue = { ids: [] as number[], v: 0, subs: new Set<() => void>() };
const bump = () => { queue.v++; queue.subs.forEach((f) => f()); };
const subscribe = (f: () => void) => { queue.subs.add(f); return () => { queue.subs.delete(f); }; };
/** Ask for 3D pictures of these looks (made one after another). */
export function request3d(ids: number[]) { for (const id of ids) if (!queue.ids.includes(id)) queue.ids.push(id); bump(); }
export const pending3d = () => queue.ids.length;
export function useLook3dQueue() { return useSyncExternalStore(subscribe, () => queue.v, () => 0); }
/** Which of these looks have no 3D picture for their lights as they are now. */
export async function missing3d(looks: Look[]): Promise<number[]> { const out: number[] = []; for (const l of looks) if (l.levels && !(await hasLocal(mediaId(l)))) out.push(l.id); return out; }
const made = new Map<number, string>();

/** The look's 3D picture as an address for an <img>, or null. */
export function useLook3d(look: Look): string | null {
  const v = useLook3dQueue();
  const [got, setGot] = useState<{ key: string; url: string | null } | null>(null);
  const id = look.levels ? mediaId(look) : '', key = `${id}|${v}`;
  useEffect(() => {
    if (!id) return;
    let live = true;
    hasLocal(id).then(async (has) => { const url = has ? await mediaUrl(id) : null; if (live) setGot({ key, url }); }).catch(() => {});
    return () => { live = false; };
  }, [id, key]);
  return id && got?.key === key ? got.url : null;
}

/**
 * Makes the pictures: mounted once in the app. Watches for looks recorded or updated (a new look, or one whose lights
 * changed) and works through the queue, one hidden render at a time.
 */
export function Look3dMaker() {
  const L = useLumen();
  useLook3dQueue();
  const seen = useRef<Map<number, string> | null>(null);
  // New and changed looks (not the ones already there when the app opened: those are made from the Looks page).
  useEffect(() => {
    const now = new Map(L.show.looks.map((l) => [l.id, lookSig(l)]));
    // (Many at once is a show being opened, or Undo across several: those are made from the Looks page.)
    if (seen.current) { const want = L.show.looks.filter((l) => l.levels && seen.current!.get(l.id) !== now.get(l.id)).map((l) => l.id); if (want.length && want.length <= 2) request3d(want); }
    seen.current = now;
  }, [L.show.looks]);
  // Not while a piece plays: the picture can wait, the show can't (looked at again every 3 s).
  const [tick, setTick] = useState(0);
  const playing = player.playing;
  useEffect(() => { if (!playing || !queue.ids.length) return; const t = setTimeout(() => setTick((x) => x + 1), 3000); return () => clearTimeout(t); }, [playing, tick]);
  // Looks deleted while waiting are dropped from the queue.
  useEffect(() => { const ids = new Set(L.show.looks.filter((l) => l.levels).map((l) => l.id)); const keep = queue.ids.filter((x) => ids.has(x)); if (keep.length !== queue.ids.length) { queue.ids = keep; bump(); } }, [L.show.looks]);
  const look = playing ? null : L.show.looks.find((l) => l.id === queue.ids[0] && l.levels) || null;
  if (!look) return null;
  return <Snap key={look.id} look={look} done={() => { queue.ids = queue.ids.filter((x) => x !== look.id); bump(); }} />;
}

/** One look in a hidden 3D view of its own, photographed once it has settled. */
function Snap({ look, done }: { look: Look; done: () => void }) {
  const L = useLumen();
  const box = useRef<HTMLDivElement>(null);
  const [engine] = useState(() => {
    const e = new Engine();
    // The look as it is: full masters, no blackout, no effects running.
    e.show = { ...L.show, grandMaster: 1, groups: L.show.groups.map((g) => ({ ...g, master: 1 })) };
    e.prog = { levels: { ...(look.levels || {}) }, vdim: { ...(look.vdim || {}) } };
    e.effects = []; e.blackout = false;
    return e;
  });
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      const c = box.current?.querySelector('canvas');
      if (!c) { done(); return; }
      const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.85));
      if (!live) return;
      if (!blob) { done(); return; }
      try {
        const id = mediaId(look); await putMediaAs(id, blob);
        // The picture this look had before (made earlier in this session) goes.
        const was = made.get(look.id); if (was && was !== id) void deleteMedia(was).catch(() => {});
        made.set(look.id, id); done();
      } catch { done(); }
    }, SETTLE_MS);
    return () => { live = false; clearTimeout(t); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return createPortal(
    <div ref={box} className="look3d-snap" aria-hidden="true">
      <StageView show={engine.show!} engine={engine} selection={[]} view="3d" fixedView={LOOK3D_VIEW} editable={false} onSelect={() => {}} />
    </div>,
    document.body,
  );
}
export const LOOK3D_SIZE = { W, H };
