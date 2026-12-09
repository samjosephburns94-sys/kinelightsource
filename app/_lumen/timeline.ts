import { beatMapOf, nearestBeat, sectionAt } from './beats';
import type { TimelineEvent, Track } from './types';

/** HH:MM:SS:FF timecode. */
export function smpte(seconds: number, fps: number): string {
  const t = Math.max(0, seconds);
  const f = Math.floor((t % 1) * fps);
  const s = Math.floor(t) % 60, m = Math.floor(t / 60) % 60, h = Math.floor(t / 3600);
  return [h, m, s, f].map((n) => String(n).padStart(2, '0')).join(':');
}

export function snapTime(t: number, track: Track, mode: 'off' | 'beat' | 'bar' | 'frame'): number {
  if (mode === 'frame') return Math.round(t * track.fps) / track.fps;
  // An analysed track snaps to its real beats (they move with the music); otherwise to the one-BPM grid.
  const map = mode === 'beat' || mode === 'bar' ? beatMapOf(track) : null;
  // (Where the track has no BPM — no music, or no steady beat — there's nothing to snap to.)
  if (map) return sectionAt(map, t)?.free ? t : nearestBeat(map.beats, t, mode === 'bar' ? 4 : 1);
  if ((mode === 'beat' || mode === 'bar') && track.bpm) {
    const step = (60 / track.bpm) * (mode === 'bar' ? 4 : 1);
    const off = track.beatOffset || 0;
    return Math.max(0, off + Math.round((t - off) / step) * step);
  }
  return t;
}

/** Events between two times (from exclusive, to inclusive), in order. */
export function eventsBetween(events: TimelineEvent[], from: number, to: number) {
  return events.filter((e) => e.time > from && e.time <= to).sort((a, b) => a.time - b.time);
}

/** What the lights should be when you jump to a time: the latest cue, look and blackout state before it. Pyro is never chased. */
export function chaseState(events: TimelineEvent[], t: number) {
  const before = events.filter((e) => e.time <= t).sort((a, b) => a.time - b.time);
  const last = (k: TimelineEvent['kind']) => [...before].reverse().find((e) => e.kind === k);
  const cue = last('cue'), look = last('look'), bo = last('blackout');
  const lightEvent = [cue, look].filter(Boolean).sort((a, b) => a!.time - b!.time).at(-1) || null;
  return { light: lightEvent, blackout: bo ? !!bo.on : false };
}

/** A small overview of the waveform for drawing. */
export function peaksOf(buffer: AudioBuffer, buckets = 3000): number[] {
  const data = buffer.getChannelData(0);
  const size = Math.max(1, Math.floor(data.length / buckets));
  const out: number[] = [];
  for (let i = 0; i < buckets; i++) {
    let m = 0;
    for (let j = i * size; j < Math.min(data.length, (i + 1) * size); j += 4) m = Math.max(m, Math.abs(data[j]));
    out.push(Math.round(m * 100) / 100);
  }
  return out;
}

/**
 * Estimate tempo and where the first beat falls: bass-energy onsets, then autocorrelation
 * over 70–180 BPM, then the phase that lines a beat grid up with the strongest onsets.
 */
export async function detectTempo(buffer: AudioBuffer): Promise<{ bpm: number; offset: number } | null> {
  const seconds = Math.min(buffer.duration, 90);
  const rate = 11025;
  const ctx = new OfflineAudioContext(1, Math.ceil(seconds * rate), rate);
  const src = ctx.createBufferSource(); src.buffer = buffer;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 160;
  src.connect(lp); lp.connect(ctx.destination); src.start(0);
  const low = (await ctx.startRendering()).getChannelData(0);
  const hop = 110; // 10 ms frames
  const env: number[] = [];
  for (let i = 0; i + hop < low.length; i += hop) { let e = 0; for (let j = i; j < i + hop; j++) e += low[j] * low[j]; env.push(e); }
  const onset = env.map((e, i) => Math.max(0, e - (env[i - 1] ?? e)));
  const fpsEnv = rate / hop;
  let best = { bpm: 0, score: 0 };
  for (let bpm = 70; bpm <= 180; bpm += 0.5) {
    const lag = (60 / bpm) * fpsEnv;
    let score = 0;
    for (let i = 0; i + lag * 2 < onset.length; i++) score += onset[i] * (onset[Math.round(i + lag)] + 0.5 * onset[Math.round(i + lag * 2)]);
    if (score > best.score) best = { bpm, score };
  }
  if (!best.bpm) return null;
  const period = (60 / best.bpm) * fpsEnv;
  let phase = { at: 0, score: -1 };
  for (let p = 0; p < period; p++) {
    let s = 0;
    for (let k = p; k < onset.length; k += period) s += onset[Math.round(k)] || 0;
    if (s > phase.score) phase = { at: p, score: s };
  }
  return { bpm: best.bpm, offset: phase.at / fpsEnv };
}

/** The timeline's rows as this show has them: in its order (rows it doesn't name keep their place at the end), and whether each is shown. */
export function rowsOf(show: { timelineRows?: { order?: TimelineEvent['kind'][]; hidden?: TimelineEvent['kind'][] } }) {
  const order = show.timelineRows?.order || [], hidden = new Set(show.timelineRows?.hidden || []);
  const pos = (k: TimelineEvent['kind']) => { const i = order.indexOf(k); return i < 0 ? order.length + laneInfo.findIndex((l) => l.kind === k) : i; };
  return [...laneInfo].sort((a, b) => pos(a.kind) - pos(b.kind)).map((l) => ({ ...l, shown: !hidden.has(l.kind) }));
}

export const laneInfo: { kind: TimelineEvent['kind']; label: string; hint: string }[] = [
  { kind: 'cue', label: 'Cues', hint: 'Run a cue from the cue list' },
  { kind: 'sound', label: 'Sound', hint: 'Fade this piece’s own sound — its track, or its video’s sound — to a level: under a speech, out at the end… Set the level when you click it. Drag its end to give it a length and it comes back after' },
  { kind: 'spotify', label: 'Spotify', hint: 'Spotify on this Mac at this moment: play a playlist, fade in or out, pause, set the volume… Choose what, then add; click it to change the playlist, volume or fade' },
  { kind: 'house', label: 'House lights', hint: 'Take the house lights to one of your house presets at this moment — choose the preset, then add (or right-click the lane). Click one to give it its own fade' },
  { kind: 'videoMap', label: 'Video map', hint: 'Fade the video mapping (how much of the video\'s colour goes on the lights) to a level — set the level with the slider, then add. Drag its end to give it a length and it fades back after' },
  { kind: 'videoWall', label: 'Video wall', hint: 'Fade the video wall\'s opacity to a level — set the level with the slider, then add. Drag its end to give it a length and it fades back after' },
  { kind: 'fxStop', label: 'Effects', hint: 'Pause, stop, slow down or speed up the running effects — choose which, then add' },
  { kind: 'blackout', label: 'Blackout', hint: 'Blackout on or off' },
  { kind: 'follow', label: 'Tracking', hint: 'Which lights follow which dancers (or groups) from here on — recorded with REC when you put lights on someone' },
  { kind: 'midi', label: 'MIDI', hint: 'Your MIDI controller, Stream Deck or APC, recorded: turn on REC, play the track and use the faders and buttons — each move lands here and plays back the same way every time. Click one to edit its curve; record over it to redo it' },
  { kind: 'pyro', label: 'Pyro & SFX', hint: 'Choose a unit or a group, add it, then click it to choose which channels fire and for how long. Pyro only fires if armed at that moment' },
];
