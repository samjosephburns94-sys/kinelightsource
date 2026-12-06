'use client';
/**
 * A detailed waveform for the timeline: for every slice of the track, the lowest and highest sample and the loudness
 * (RMS), up to 1,000 slices a second, so it stays sharp however far you zoom in.
 *
 * It's made once — automatically when a track is uploaded, or with "Make waveform" on Media — and saved alongside the
 * media (as `wave-<file id>`, backed up with the media files). After that it's only ever loaded, never worked out again.
 * Pieces without one show the small saved overview until it's made.
 */
import { useSyncExternalStore } from 'react';
import { getMedia, hasLocal, putMediaAs } from './media';

export type Wave = { rate: number; min: Float32Array; max: Float32Array; rms: Float32Array; peak: number };
type Status = 'none' | 'loading' | 'making' | 'ready';

const cache = new Map<string, Wave>();
const status = new Map<string, Status>();
const listeners = new Set<() => void>();
const emit = () => { version++; listeners.forEach((l) => l()); };
let version = 0;
export const waveKey = (mediaId: string) => `wave-${mediaId}`;

/** Work out the waveform from decoded audio. */
export function buildWave(buf: AudioBuffer): Wave {
  const chans = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
  const len = buf.length, sr = buf.sampleRate, nc = chans.length;
  // Up to 1,000 slices a second, fewer for very long files (at most ~900k slices).
  const rate = Math.max(50, Math.min(1000, Math.floor(900000 / Math.max(1, buf.duration))));
  const n = Math.ceil(buf.duration * rate), per = sr / rate;
  const min = new Float32Array(n), max = new Float32Array(n), rms = new Float32Array(n);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * per), b = Math.min(len, Math.floor((i + 1) * per));
    let lo = 0, hi = 0, sq = 0;
    for (let s = a; s < b; s++) {
      let v = 0;
      for (let c = 0; c < nc; c++) v += chans[c][s];
      v /= nc;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
      sq += v * v;
    }
    min[i] = lo; max[i] = hi; rms[i] = b > a ? Math.sqrt(sq / (b - a)) : 0;
    if (hi > peak) peak = hi;
    if (-lo > peak) peak = -lo;
  }
  return { rate, min, max, rms, peak: peak || 1 };
}

// Saved compactly: a small header, then each slice as three bytes (low, high, loudness) scaled to the loudest point.
function encode(w: Wave): Blob {
  const n = w.min.length, head = new Float32Array([1, w.rate, w.peak, n]);
  const body = new Int8Array(n * 3), k = 127 / w.peak;
  for (let i = 0; i < n; i++) { body[i * 3] = Math.round(w.min[i] * k); body[i * 3 + 1] = Math.round(w.max[i] * k); body[i * 3 + 2] = Math.round(w.rms[i] * k); }
  return new Blob([head, body], { type: 'application/x-kinelight-wave' });
}
async function decode(b: Blob): Promise<Wave | null> {
  const ab = await b.arrayBuffer(); if (ab.byteLength < 16) return null;
  const [ver, rate, peak, n] = new Float32Array(ab, 0, 4);
  if (ver !== 1 || ab.byteLength < 16 + n * 3) return null;
  const body = new Int8Array(ab, 16, n * 3), k = peak / 127;
  const min = new Float32Array(n), max = new Float32Array(n), rms = new Float32Array(n);
  for (let i = 0; i < n; i++) { min[i] = body[i * 3] * k; max[i] = body[i * 3 + 1] * k; rms[i] = body[i * 3 + 2] * k; }
  return { rate, min, max, rms, peak };
}

/**
 * Make (or remake) a file's waveform and save it. Pass the decoded audio if it's already to hand (an upload), so the
 * file isn't decoded twice. Returns false if the file has no sound that can be read.
 */
export async function makeWaveform(mediaId: string, buf?: AudioBuffer | null): Promise<boolean> {
  if (status.get(mediaId) === 'making') return false;
  const was = status.get(mediaId);
  status.set(mediaId, 'making'); emit();
  try {
    let audio = buf;
    if (!audio) {
      const blob = await getMedia(mediaId); if (!blob) throw new Error('missing');
      const ctx = new AudioContext();
      try { audio = await ctx.decodeAudioData(await blob.arrayBuffer()); } finally { void ctx.close(); }
    }
    const w = buildWave(audio);
    await putMediaAs(waveKey(mediaId), encode(w));
    cache.set(mediaId, w); status.set(mediaId, 'ready'); emit();
    return true;
  } catch {
    status.set(mediaId, was === 'ready' ? 'ready' : 'none'); emit();
    return false;
  }
}

/** Load a saved waveform (never works one out). */
async function load(mediaId: string) {
  status.set(mediaId, 'loading');
  try {
    // Only ask for it if it's here or might be in the backup folder; a missing one just means it hasn't been made.
    const blob = (await hasLocal(waveKey(mediaId))) ? await getMedia(waveKey(mediaId)) : await getMedia(waveKey(mediaId)).catch(() => null);
    const w = blob ? await decode(blob) : null;
    if (w) { cache.set(mediaId, w); status.set(mediaId, 'ready'); } else status.set(mediaId, 'none');
  } catch { status.set(mediaId, 'none'); }
  emit();
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const touch = (mediaId: string | undefined | null) => { if (mediaId && !status.has(mediaId)) { status.set(mediaId, 'loading'); queueMicrotask(() => void load(mediaId)); } };

/** A file's saved waveform (null until it's loaded, or if it hasn't been made yet). */
export function useWave(mediaId: string | undefined | null): Wave | null {
  touch(mediaId);
  useSyncExternalStore(subscribe, () => version, () => 0);
  return mediaId ? cache.get(mediaId) ?? null : null;
}
/** Whether a file's waveform has been made: 'ready', 'none' (not yet), 'loading' or 'making'. */
export function useWaveStatus(mediaId: string | undefined | null): Status {
  touch(mediaId);
  useSyncExternalStore(subscribe, () => version, () => 0);
  return mediaId ? status.get(mediaId) ?? 'loading' : 'none';
}

/** The saved waveform of a file for drawing loops outside React (starts loading it the first time it's asked for). */
export function waveNow(mediaId: string | undefined | null): Wave | null { touch(mediaId); return mediaId ? cache.get(mediaId) ?? null : null; }

/**
 * Draw a saved waveform across pixel columns x0..x1 (in steps), with `timeAt(x)` giving the track time at a column:
 * each column's lowest-to-highest sample in a soft shade, its loudness solid inside. Scaled so the loudest point fills
 * `amp` either side of `mid`. `alphaAt(t)` can fade parts (what's already played, say).
 */
export function drawWave(g: CanvasRenderingContext2D, w: Wave, x0: number, x1: number, step: number, timeAt: (x: number) => number, mid: number, amp: number, colour: string, alphaAt?: (t: number) => number) {
  const k = 0.96 / w.peak, n = w.min.length, base = g.globalAlpha;
  g.fillStyle = colour;
  for (let x = x0; x < x1; x += step) {
    const ta = timeAt(x), tb = timeAt(x + step);
    if (tb < 0) continue;
    const a = Math.max(0, Math.floor(ta * w.rate)); if (a >= n) break;
    const b = Math.max(a + 1, Math.min(n, Math.floor(tb * w.rate)));
    let lo = 0, hi = 0, r = 0;
    for (let i = a; i < b; i++) { if (w.min[i] < lo) lo = w.min[i]; if (w.max[i] > hi) hi = w.max[i]; if (w.rms[i] > r) r = w.rms[i]; }
    const al = (alphaAt ? alphaAt(ta) : 1) * base;
    const y1 = mid - hi * k * amp, y2 = mid - lo * k * amp, rr = Math.min(r, hi, -lo) * k * amp;
    g.globalAlpha = al * 0.5; g.fillRect(x, y1, step, Math.max(1, y2 - y1));
    if (rr > 0.5) { g.globalAlpha = al; g.fillRect(x, mid - rr, step, rr * 2); }
  }
  g.globalAlpha = base;
}

/** The waveform as N bars (0..1 — the loudest point is 1), for small strips drawn as shapes. */
export function waveBars(w: Wave, n: number): number[] {
  const len = w.min.length, k = 1 / w.peak;
  return Array.from({ length: n }, (_, i) => {
    const a = Math.floor((i / n) * len), b = Math.max(a + 1, Math.floor(((i + 1) / n) * len));
    let m = 0; for (let j = a; j < b && j < len; j++) m = Math.max(m, -w.min[j], w.max[j]);
    return Math.min(1, m * k);
  });
}
