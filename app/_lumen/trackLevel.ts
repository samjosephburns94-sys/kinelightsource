import { getMedia } from './media';

/**
 * Levelling tracks ("normalise"): how loud each audio file is, measured once, and the gain that brings it to the
 * same loudness as the others without ever clipping. Saved in the show by media file; the files themselves are never
 * changed.
 */
/**
 * `on`: this track is levelled (Media › Normalise). `trim`: its own level in the show, in dB — the slider on every
 * sound in Shows and Media: 0 is the file as it is (or as levelling leaves it), minus is quieter, plus is louder.
 */
export type TrackLevel = { peak: number; rmsDb: number; on?: boolean; trim?: number };
/** Every track is brought to about this loudness (dB, average of the parts that aren't near-silent). */
export const TARGET_DB = -18;
/** The most a quiet track is turned up (dB), so a nearly silent file isn't blown up into hiss. */
export const MAX_BOOST_DB = 12;

/** The show's levels, and how to save one (both set from the page, so the sound output can read and write them). */
export const levelStore: { all: Record<string, TrackLevel>; save: ((mediaId: string, patch: Partial<TrackLevel>) => void) | null } = { all: {}, save: null };
/** What is kept about a file nobody has measured yet. */
export const UNMEASURED: TrackLevel = { peak: 0, rmsDb: -100 };
/** Levels being dragged right now, by file: heard at once, saved in the show when the slider is let go. */
const liveTrim = new Map<string, number>();
export function setLiveTrim(mediaId: string, trim: number | null) { if (trim == null) liveTrim.delete(mediaId); else liveTrim.set(mediaId, trim); }
export const trackLevel = (mediaId: string): TrackLevel | undefined => {
  const l = levelStore.all[mediaId], t = liveTrim.get(mediaId);
  return t == null ? l : { ...(l ?? UNMEASURED), trim: t };
};
/** How far the level slider goes each way (dB), and its steps. */
export const TRIM_MAX_DB = 12, TRIM_STEP_DB = 0.5;
function store(mediaId: string, l: { peak: number; rmsDb: number }) { levelStore.all = { ...levelStore.all, [mediaId]: { ...levelStore.all[mediaId], ...l } }; levelStore.save?.(mediaId, l); }

/** Measure a decoded track: its highest peak, and its average loudness over the 0.4 s blocks that aren't near-silent. */
export function measureLevel(buf: AudioBuffer): { peak: number; rmsDb: number } {
  const nc = buf.numberOfChannels, chans = Array.from({ length: nc }, (_, c) => buf.getChannelData(c));
  const block = Math.max(1, Math.round(buf.sampleRate * 0.4));
  let peak = 0; const blocks: number[] = [];
  for (let o = 0; o < buf.length; o += block) {
    const end = Math.min(buf.length, o + block); let sum = 0;
    for (let c = 0; c < nc; c++) { const ch = chans[c]; for (let i = o; i < end; i++) { const x = ch[i]; sum += x * x; const a = x < 0 ? -x : x; if (a > peak) peak = a; } }
    blocks.push(sum / ((end - o) * nc));
  }
  // Two gates, as loudness meters do: drop near-silence, then drop anything 10 dB under what's left.
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const loud = blocks.filter((b) => b > 1e-6);
  const m1 = mean(loud), kept = loud.filter((b) => b > m1 * 0.1), ms = mean(kept.length ? kept : loud);
  return { peak, rmsDb: ms > 0 ? 10 * Math.log10(ms) : -100 };
}
export function storeLevel(mediaId: string, buf: AudioBuffer) { const l = measureLevel(buf); store(mediaId, l); return l; }

/** The file whose sound a piece or a running-order line plays: its song — or, with no song, its video's own sound. */
export const soundFileOf = (t: { audio?: { mediaId: string } | null; video?: { mediaId: string } | null } | null | undefined): string | undefined => t?.audio?.mediaId || t?.video?.mediaId || undefined;
/** Has this track been measured (its peak and loudness are known)? */
export const isMeasured = (l: TrackLevel | undefined): l is TrackLevel => !!l && l.peak > 0 && l.rmsDb >= -80;
/** The most this track can be turned up before its loudest moment would clip (dB) — null until it has been measured. */
export const cleanDb = (l: TrackLevel | undefined): number | null => (isMeasured(l) ? 20 * Math.log10(0.98 / l.peak) : null);
/** What levelling (Normalise) does to this track, in dB: up or down to the target, never past the point where its peak would clip. 0 when it is off, or not measured yet. */
export function autoDb(l: TrackLevel | undefined): number {
  if (!l?.on || !isMeasured(l)) return 0;
  return Math.min(MAX_BOOST_DB, TARGET_DB - l.rmsDb, cleanDb(l)!);
}
/** The track's whole level in the show, in dB: levelling (if it is on) plus its own slider. */
export const levelDb = (l: TrackLevel | undefined): number => (l ? autoDb(l) + (l.trim || 0) : 0);
/** The gain a track plays at (1 = the file as it is). */
export function levelGain(l: TrackLevel | undefined): number {
  const db = levelDb(l);
  return db === 0 ? 1 : Math.max(0.05, Math.pow(10, db / 20));
}
/**
 * Turned up further than the file can go cleanly? Only the slider can do that (levelling never does). Such a track
 * plays through the limiter, which holds its loudest moments just under full instead of letting them distort.
 * (A track that hasn't been measured counts: nobody knows yet how much room it has.)
 */
export function pastClean(l: TrackLevel | undefined): boolean {
  const db = levelDb(l); if (!(db > 0)) return false;
  const c = cleanDb(l);
  return c == null || db > c + 0.01;
}
export const gainDb = (g: number) => 20 * Math.log10(Math.max(1e-6, g));

const measuring = new Map<string, Promise<TrackLevel | undefined>>();
/** The track's level, measuring it now (in the background) if it hasn't been yet. */
export function ensureLevel(mediaId: string): Promise<TrackLevel | undefined> {
  const have = trackLevel(mediaId); if (have && have.peak > 0) return Promise.resolve(have);
  let p = measuring.get(mediaId);
  if (!p) {
    p = (async () => {
      const blob = await getMedia(mediaId); if (!blob) return undefined;
      const ctx = new AudioContext();
      try { storeLevel(mediaId, await ctx.decodeAudioData(await blob.arrayBuffer())); return trackLevel(mediaId); } catch { return undefined; } finally { void ctx.close(); measuring.delete(mediaId); }
    })();
    measuring.set(mediaId, p);
  }
  return p;
}
