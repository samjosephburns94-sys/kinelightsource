import { useEffect, useState, useSyncExternalStore } from 'react';
import { deleteMedia, mediaUrl, putMediaAs } from './media';
import { tracker } from './tracking';

/**
 * A photo of the stage for a look, taken from the tracking camera when the look is recorded.
 * The picture lives with the show's media (beside the audio and video, and in its backup folder); the look itself
 * is marked `photo` in the show, so it travels with the show.
 */
const mediaId = (lookId: number) => `lookphoto-${lookId}`;
const store = { v: 0, subs: new Set<() => void>() };
function changed() { store.v++; store.subs.forEach((f) => f()); }
const subscribe = (f: () => void) => { store.subs.add(f); return () => { store.subs.delete(f); }; };

/** Is the tracking camera on and showing a picture? */
export const cameraReady = () => !!tracker.running && !!tracker.video && tracker.video.videoWidth > 0;

/** Take the photo now. False if the camera isn't on. */
export async function takeLookPhoto(lookId: number): Promise<boolean> {
  const v = tracker.video;
  if (!cameraReady() || !v) return false;
  const w = 480, h = Math.max(1, Math.round((w * v.videoHeight) / v.videoWidth));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d')!.drawImage(v, 0, 0, w, h);
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.82));
  if (!blob) return false;
  await putMediaAs(mediaId(lookId), blob);
  changed();
  return true;
}
/** Take it once the lights have got there: after the fade, plus half a second for the camera to settle. */
export function takeLookPhotoSoon(lookId: number, fadeSeconds: number, taken: () => void) {
  if (!cameraReady()) return;
  setTimeout(() => { void takeLookPhoto(lookId).then((ok) => { if (ok) taken(); }); }, Math.max(0, fadeSeconds) * 1000 + 500);
}
export async function removeLookPhoto(lookId: number) { await deleteMedia(mediaId(lookId)); changed(); }

/** The look's photo as an address for an <img>, or null when it has none. */
export function useLookPhoto(lookId: number, has: boolean): string | null {
  const v = useSyncExternalStore(subscribe, () => store.v, () => 0);
  const [got, setGot] = useState<{ key: string; url: string | null } | null>(null);
  const key = `${lookId}|${v}`;
  useEffect(() => {
    if (!has) return;
    let live = true;
    mediaUrl(mediaId(lookId)).then((url) => { if (live) setGot({ key, url }); });
    return () => { live = false; };
  }, [lookId, has, key]);
  return has && got?.key === key ? got.url : null;
}
