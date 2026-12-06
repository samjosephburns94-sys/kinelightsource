'use client';
/**
 * Media › Analyse track: listen to a whole file once — make its detailed waveform and find every beat — and keep the
 * result with the show. A piece whose track has been analysed follows its real beats from then on.
 */
import { storeLevel } from './trackLevel';
import { useSyncExternalStore } from 'react';
import { mapTracks } from './acts';
import { analyseBeats, keepLocked, type BeatMap } from './beats';
import type { Kinelight } from './context';
import { getMedia } from './media';
import { peaksOf } from './timeline';
import { makeWaveform } from './waveform';

const busy = new Set<string>(), listeners = new Set<() => void>();
let version = 0;
const emit = () => { version++; listeners.forEach((l) => l()); };
/** Whether a file is being analysed right now. */
export function useAnalysing(mediaId: string | undefined | null): boolean {
  useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => version, () => 0);
  return !!mediaId && busy.has(mediaId);
}

/** Every piece that plays this file follows the map: its BPM and first beat are set from it too (for anything that still reads them). */
export function storeBeatMap(L: Kinelight, mediaId: string, found: BeatMap | null, peaks?: number[], fresh = false) {
  L.setShow((s) => {
    const beatMaps = { ...(s.beatMaps || {}) };
    // A new analysis keeps the stretches changed by hand (counts, taps, marks) and where bar 1 is.
    const map = found && fresh ? keepLocked(found, s.beatMaps?.[mediaId]) : found;
    if (map) beatMaps[mediaId] = map; else delete beatMaps[mediaId];
    const next = mapTracks(s, (t) => {
      if ((t.audio?.mediaId || t.video?.mediaId) !== mediaId) return t;
      return { ...t, ...(peaks && !t.peaks?.length ? { peaks } : {}), ...(map ? { bpm: map.bpm, beatOffset: map.beats[0] ?? 0 } : {}) };
    });
    return { ...next, beatMaps: Object.keys(beatMaps).length ? beatMaps : undefined };
  });
}

export type AnalyseResult = { ok: true; map: BeatMap } | { ok: false; why: 'missing' | 'unreadable' | 'nobeat' | 'busy' };
/** Make the waveform and the beat map of a file. */
export async function analyseTrack(L: Kinelight, mediaId: string): Promise<AnalyseResult> {
  if (busy.has(mediaId)) return { ok: false, why: 'busy' };
  busy.add(mediaId); emit();
  try {
    const blob = await getMedia(mediaId); if (!blob) return { ok: false, why: 'missing' };
    let buf: AudioBuffer;
    const ctx = new AudioContext();
    try { buf = await ctx.decodeAudioData(await blob.arrayBuffer()); } catch { return { ok: false, why: 'unreadable' }; } finally { void ctx.close(); }
    await makeWaveform(mediaId, buf);
    storeLevel(mediaId, buf);
    // Mono, and thinned to about 11 kHz on the way (all the beat finder needs), so a half-hour track stays small.
    const dec = Math.max(1, Math.floor(buf.sampleRate / 11025)), n = Math.floor(buf.length / dec), nc = buf.numberOfChannels;
    const chans = Array.from({ length: nc }, (_, c) => buf.getChannelData(c));
    const pcm = new Float32Array(n);
    for (let i = 0; i < n; i++) { let v = 0; const o = i * dec; for (let c = 0; c < nc; c++) { const ch = chans[c]; for (let k = 0; k < dec; k++) v += ch[o + k]; } pcm[i] = v / (nc * dec); }
    const peaks = peaksOf(buf);
    const map = await analyseBeats(pcm, buf.sampleRate / dec);
    storeBeatMap(L, mediaId, map, peaks, true);
    return map ? { ok: true, map } : { ok: false, why: 'nobeat' };
  } catch { return { ok: false, why: 'unreadable' }; }
  finally { busy.delete(mediaId); emit(); }
}
