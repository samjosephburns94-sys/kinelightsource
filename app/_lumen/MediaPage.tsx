'use client';
import { autoDb, ensureLevel, gainDb, MAX_BOOST_DB, TARGET_DB, type TrackLevel } from './trackLevel';
import { LevelCtl } from './LevelCtl';
import VideoInfo from './VideoInfo';
import { Volume2, AlertTriangle, AudioLines, Scissors, Film, FolderSearch, Music, Pause, Play, Plus, RefreshCw, Search, Trash2, Upload, Video, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { activeProduction, mapTracks } from './acts';
import { POST_SHOW } from './house';
import { useLumen, type Kinelight } from './context';
import { diskFolder, diskManifest, mediaLayout, revealInFinder, trashMedia, type ManifestEntry } from './diskStore';
import { getMedia, hasLocal, localSize, mediaDuration, mediaUrl, putMedia } from './media';
import { detectTempo, peaksOf } from './timeline';
import { drawWave as drawSavedWave, makeWaveform, useWave, useWaveStatus, waveBars } from './waveform';
import { blankBeats, compareTaps, isBarStart, markSpan, recount, recountToTaps, scaleBeats, setBarOne, tapsAsBeats, type BeatMap } from './beats';
import { outputs } from './outputs';
import { askForPiece } from './showsOpen';
import { analyseTrack, storeBeatMap, useAnalysing } from './beatMaps';
import { licence } from './licence';
import type { FxLayer, LibraryMedia, MediaRef, ShowState, Track } from './types';
import { Button, Modal, PageHead } from './ui';
import { FxEditor, FxHost } from './VideoFxPanel';

export type Slot = 'audio' | 'video' | 'rehearsal';
type Kind = 'song' | 'video' | 'rehearsal' | 'new' | 'step';
/** One file in the show: on a piece (its song, back-wall video or rehearsal video) or new on the Media tab. */
export type MediaItem = {
  key: string; id: string; ref: MediaRef; kind: Kind; isVideo: boolean;
  track?: Track; slot?: Slot; act?: string; num?: string; addedAt?: string;
  /** A running-order audio / video step: its id, its name and where it sits (Pre-show, after a piece…). */
  lxId?: number; stepName?: string;
};
type Status = { inFolder: boolean; rel?: string; bytes: number; local: boolean };

const slotKind: Record<Slot, Kind> = { audio: 'song', video: 'video', rehearsal: 'rehearsal' };
const kindLabel: Record<Kind, string> = { song: 'Song', video: 'Back-wall video', rehearsal: 'Rehearsal video', new: 'New', step: 'Running order' };
const isVideoRef = (r: MediaRef) => (r.type || '').startsWith('video') || /\.(mp4|mov|m4v|webm|mkv)$/i.test(r.name);
const fmtDur = (s: number) => (s > 0 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '—');
const fmtSize = (b: number) => (!b ? '—' : b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);

/** Every file in the show's running order, plus the new ones. */
export function mediaItems(show: ShowState): MediaItem[] {
  const out: MediaItem[] = [];
  const prod = activeProduction(show);
  for (const m of show.mediaLibrary || []) out.push({ key: 'new-' + m.mediaId, id: m.mediaId, ref: m, kind: 'new', isVideo: isVideoRef(m), addedAt: m.addedAt });
  prod?.acts.forEach((a, ai) => a.tracks.forEach((t, ti) => {
    for (const slot of ['audio', 'video', 'rehearsal'] as Slot[]) {
      const ref = t[slot]; if (!ref) continue;
      out.push({ key: `${t.id}-${slot}`, id: ref.mediaId, ref, kind: slotKind[slot], isVideo: slot !== 'audio' || isVideoRef(ref), track: t, slot, act: /^act\s*\d+$/i.test(a.name.trim()) ? a.name : `Act ${ai + 1} · ${a.name}`, num: String(ti + 1).padStart(2, '0') });
    }
  }));
  // Audio and video steps in the running order (walk-in music, an interval track, a video between pieces…).
  for (const lx of prod?.lx || []) {
    if ((lx.kind !== 'audio' && lx.kind !== 'video') || !lx.media) continue;
    const ai = prod!.acts.findIndex((a) => a.id === lx.actId);
    const piece = lx.after != null ? prod!.acts.flatMap((a) => a.tracks).find((t) => t.id === lx.after) : null;
    const where = lx.actId === POST_SHOW ? 'Post-show' : piece ? `After ${piece.name}` : ai <= 0 ? 'Pre-show' : `Interval before ${prod!.acts[ai].name}`;
    out.push({ key: `lx-${lx.id}`, id: lx.media.mediaId, ref: lx.media, kind: 'step', isVideo: lx.kind === 'video' || isVideoRef(lx.media), act: where, lxId: lx.id, stepName: lx.note || lx.media.name.replace(/\.[^.]+$/, '') });
  }
  return out;
}

/**
 * Give a file to a piece's slot. A song is listened to for its waveform and tempo. If it came from New it leaves New
 * (the show folder moves it into the piece's folder by itself).
 */
export async function assignMedia(L: Kinelight, trackId: number, slot: Slot, ref: MediaRef, blob?: Blob | null) {
  const clean: MediaRef = { mediaId: ref.mediaId, name: ref.name, duration: ref.duration, type: ref.type };
  L.setShow((s) => ({
    ...mapTracks(s, (t) => (t.id !== trackId ? t : slot === 'audio' ? { ...t, audio: clean, duration: clean.duration || t.duration } : slot === 'video' ? { ...t, video: clean, videoOffset: 0, duration: t.duration || clean.duration } : { ...t, rehearsal: clean, duration: t.duration || clean.duration })),
    mediaLibrary: (s.mediaLibrary || []).filter((m) => m.mediaId !== ref.mediaId),
  }));
  if (slot === 'video') { void makeWaveform(ref.mediaId); return; }
  if (slot !== 'audio') return;
  try {
    const b = blob || await getMedia(ref.mediaId); if (!b) return;
    const ctx = new AudioContext();
    const buf = await ctx.decodeAudioData(await b.arrayBuffer());
    ctx.close();
    const tempo = await detectTempo(buf);
    void makeWaveform(ref.mediaId, buf);
    L.setShow((s) => mapTracks(s, (t) => (t.id === trackId ? { ...t, peaks: peaksOf(buf), bpm: tempo ? Math.round(tempo.bpm * 10) / 10 : t.bpm ?? null, beatOffset: tempo ? Math.round(tempo.offset * 1000) / 1000 : t.beatOffset || 0 } : t)));
    if (tempo) L.notify(`${ref.name}: about ${Math.round(tempo.bpm)} BPM`);
  } catch { /* not decodable: the song still plays */ }
}

/** Add files to New (Media tab → Add media). */
async function addToLibrary(L: Kinelight, files: File[]) {
  const added: LibraryMedia[] = [];
  for (const f of files) {
    const mediaId = await putMedia(f);
    const duration = await mediaDuration(f, f.type.startsWith('video') ? 'video' : 'audio');
    void makeWaveform(mediaId);
    added.push({ mediaId, name: f.name, duration, type: f.type, addedAt: new Date().toISOString() });
  }
  if (added.length) L.setShow((s) => ({ ...s, mediaLibrary: [...(s.mediaLibrary || []), ...added] }));
  return added;
}

/** Where each file is: in the show folder (and its size), in this browser, or missing. */
function useStatuses(show: ShowState, items: MediaItem[]) {
  const [map, setMap] = useState<Record<string, Status>>({});
  const [deleted, setDeleted] = useState(0);
  const [folder, setFolder] = useState<boolean | null>(null);
  const layoutKey = JSON.stringify(mediaLayout(show).map((l) => l.id + l.rel));
  const load = useCallback(async () => {
    let man: Record<string, ManifestEntry> = {};
    try { const f = await diskFolder(); setFolder(!!f.path && f.exists); if (f.path && f.exists) { const m = await diskManifest(); man = m.files; setDeleted(m.deleted); } } catch { setFolder(null); }
    const next: Record<string, Status> = {};
    for (const it of items) {
      if (next[it.id]) continue;
      const e = man[it.id], local = await hasLocal(it.id);
      next[it.id] = { inFolder: !!e && !e.gone, rel: e?.rel, bytes: e && !e.gone ? e.bytes : local ? await localSize(it.id) : 0, local };
    }
    setMap(next);
  }, [items]);
  // Again a few seconds after anything moves, once the show folder has caught up.
  useEffect(() => { const t = setTimeout(() => { void load(); }, 2500); return () => clearTimeout(t); }, [layoutKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(() => { void load(); }, 0); return () => clearTimeout(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return { map, deleted, folder, reload: load };
}

/** Waveform previews of files that aren't on a piece yet (so have no analysis): worked out once, one file at a time. */
const peakCache = new Map<string, number[] | null>();
let peakQueue: Promise<unknown> = Promise.resolve();
function usePeaks(item: MediaItem): number[] | undefined {
  const known = item.track?.peaks;
  const [, bump] = useState(0);
  useEffect(() => {
    if (known?.length || item.isVideo || peakCache.has(item.id)) return;
    let live = true;
    peakCache.set(item.id, null);
    peakQueue = peakQueue.then(async () => {
      try {
        const b = await getMedia(item.id); if (!b) return;
        const ctx = new AudioContext();
        const buf = await ctx.decodeAudioData(await b.arrayBuffer());
        void ctx.close();
        peakCache.set(item.id, peaksOf(buf));
      } catch { /* can't be decoded: keep the plain strip */ }
      if (live) bump((n) => n + 1);
    });
    return () => { live = false; };
  }, [item.id, item.isVideo, known]);
  return known?.length ? known : peakCache.get(item.id) || undefined;
}
/** Make (or remake) a file's detailed waveform for the timeline, and save it so it's never worked out again. */
function WaveButton({ id, name }: { id: string; name: string }) {
  const L = useLumen();
  const st = useWaveStatus(id);
  return <Button variant="outline" disabled={st === 'making' || st === 'loading'} title={st === 'ready' ? 'The waveform is saved — make it again from the file' : 'Work out the detailed waveform for the timeline once, and save it'}
    onClick={async () => { const ok = await makeWaveform(id); L.notify(ok ? `Waveform made and saved for ${name}` : `Couldn't read the sound in ${name}`); }}>
    <AudioLines size={14} />{st === 'making' ? 'Making waveform…' : st === 'ready' ? 'Remake waveform' : 'Make waveform'}</Button>;
}
/** The track's real waveform as its preview. */
function ItemWave({ item, color }: { item: MediaItem; color: string }) {
  // The saved waveform (the same one as the timeline) when there is one.
  const hw = useWave(item.isVideo ? null : item.id);
  const peaks = usePeaks(hw ? { ...item, isVideo: true } : item);
  return <Wave peaks={hw ? waveBars(hw, 600) : peaks} color={color} />;
}

/** A small waveform from the song's analysis. */
function Wave({ peaks, color }: { peaks?: number[]; color: string }) {
  const bars = useMemo(() => {
    const n = 96;
    if (!peaks?.length) return Array.from({ length: n }, () => 0.12);
    return Array.from({ length: n }, (_, i) => { const a = Math.floor((i / n) * peaks.length), b = Math.max(a + 1, Math.floor(((i + 1) / n) * peaks.length)); let m = 0; for (let k = a; k < b; k++) m = Math.max(m, peaks[k] || 0); return m; });
  }, [peaks]);
  return <div className="mw-wave" aria-hidden="true">{bars.map((h, i) => <i key={i} style={{ height: `${Math.max(8, h * 100)}%`, background: color }} />)}</div>;
}

/** A frame from the video for its card. */
function VideoThumb({ id }: { id: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { let live = true; void mediaUrl(id).then((u) => { if (live) setSrc(u); }); return () => { live = false; }; }, [id]);
  return src ? <video className="mw-video" src={`${src}#t=1`} muted playsInline preload="metadata" /> : <div className="mw-video" />;
}

/**
 * Plays a file right where it is: a video plays in its picture, a song plays over its waveform with a progress bar.
 * Click again to stop.
 */
/** Where the next inline play starts (0..1): set when the waveform is clicked before it's playing. */
let nextFrom = 0;
function InlinePlay({ item, onEnd, big }: { item: MediaItem; onEnd: () => void; big?: boolean }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [pos, setPos] = useState(0);
  const [t, setT] = useState(0);
  const el = useRef<HTMLAudioElement>(null);
  const vid = useRef<HTMLVideoElement>(null);
  const peaks = usePeaks(item);
  const [from] = useState(() => { const f = nextFrom; nextFrom = 0; return f; });
  useEffect(() => { let live = true; void mediaUrl(item.id).then((u) => { if (!live) return; if (u) setSrc(u); else setFailed(true); }); return () => { live = false; }; }, [item.id]);
  if (failed) return <div className="mw-inline-msg">Not in this browser — add it again</div>;
  if (!src) return <div className="mw-inline-msg">Loading…</div>;
  // No player controls: click the picture to pause / carry on, click the waveform to jump there.
  if (item.isVideo) return <video ref={vid} className={'mw-video' + (big ? ' big' : '')} src={src} autoPlay playsInline onEnded={onEnd} onClick={(e) => { e.stopPropagation(); const v = e.currentTarget; if (v.paused) void v.play(); else v.pause(); }} />;
  const seek = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const a = el.current; if (!a || !a.duration) return;
    const r = e.currentTarget.getBoundingClientRect();
    a.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * a.duration;
    if (a.paused) void a.play();
  };
  return <div className="mw-inline-song" onClick={seek} title="Click anywhere on the waveform to jump there">
    <Wave peaks={peaks} color="color-mix(in srgb, var(--lime) 35%, transparent)" />
    <div className="mw-inline-progress" style={{ clipPath: `inset(0 ${(1 - pos) * 100}% 0 0)` }}><Wave peaks={peaks} color="var(--lime)" /></div>
    <i className="mw-inline-head" style={{ left: `${pos * 100}%` }} />
    <span className="mw-inline-time">{fmtDur(t) === '—' ? '0:00' : fmtDur(t)} / {fmtDur(item.ref.duration)}</span>
    <audio ref={el} src={src} autoPlay onLoadedMetadata={(e) => { if (from > 0 && e.currentTarget.duration) e.currentTarget.currentTime = from * e.currentTarget.duration; }} onEnded={onEnd} onTimeUpdate={(e) => { const a = e.currentTarget; setT(a.currentTime); setPos(a.duration ? a.currentTime / a.duration : 0); }} />
  </div>;
}

/** Draw a waveform (min / max per pixel) of samples [from, to) seconds on a canvas, with the trim marks. */
function drawWave(c: HTMLCanvasElement | null, data: Float32Array | null, rate: number, from: number, to: number, a: number, b: number, t: number, focus: 'a' | 'b' | null) {
  if (!c) return;
  const dpr = window.devicePixelRatio || 1, w = Math.max(1, Math.round(c.clientWidth * dpr)), h = Math.max(1, Math.round(c.clientHeight * dpr));
  if (c.width !== w) c.width = w; if (c.height !== h) c.height = h;
  const g = c.getContext('2d')!; g.clearRect(0, 0, w, h);
  g.fillStyle = '#11140f'; g.fillRect(0, 0, w, h);
  const X = (s: number) => ((s - from) / (to - from)) * w;
  if (data) {
    const mid = h / 2, span = to - from;
    for (let x = 0; x < w; x++) {
      const s0 = Math.max(0, Math.floor((from + (x / w) * span) * rate)), s1 = Math.min(data.length, Math.max(s0 + 1, Math.floor((from + ((x + 1) / w) * span) * rate)));
      let lo = 0, hi = 0; const step = Math.max(1, Math.floor((s1 - s0) / 400));
      for (let i = s0; i < s1; i += step) { const v = data[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
      const time = from + (x / w) * span, inside = time >= a && time <= b;
      g.fillStyle = inside ? '#8fd14f' : '#8fd14f55';
      g.fillRect(x, mid - hi * mid * 0.95, 1, Math.max(1, (hi - lo) * mid * 0.95));
    }
  }
  g.fillStyle = '#000a'; g.fillRect(0, 0, Math.max(0, X(a)), h); g.fillRect(Math.min(w, X(b)), 0, w, h);
  for (const [v, k] of [[a, 'a'], [b, 'b']] as const) { const x = X(v); if (x < -2 || x > w + 2) continue; g.fillStyle = focus === k ? '#ffffff' : '#8fd14f'; g.fillRect(x - dpr, 0, 2 * dpr, h); }
  if (t >= from && t <= to) { g.fillStyle = '#f5b82e'; g.fillRect(X(t) - dpr / 2, 0, dpr, h); }
  // Seconds ruler in the close-up.
  if (to - from < 30) { g.fillStyle = '#ffffff55'; g.font = `${10 * dpr}px ui-monospace, monospace`; const st = to - from > 10 ? 1 : to - from > 3 ? 0.5 : 0.1; for (let s = Math.ceil(from / st) * st; s < to; s += st) { const x = X(s); g.fillRect(x, h - 6 * dpr, 1, 6 * dpr); if (Math.abs((s / (st * 5)) - Math.round(s / (st * 5))) < 1e-6) g.fillText(s.toFixed(st < 1 ? 1 : 0), x + 2, h - 8 * dpr); } }
}

/**
 * Trim a piece — its song, back-wall video and rehearsal video together — or an audio / video step in the running
 * order (walk-in music, an interval track), which starts and stops where it's trimmed whenever the step runs. The whole track is shown at the top; pick
 * Start or End and the close-up below zooms in on that point so it can be set exactly (drag, click, or ← → to nudge;
 * scroll to zoom). The piece then starts and stops there; its timeline keeps the file's own times with the trimmed
 * parts greyed out.
 */
export function TrimDialog({ item, onClose }: { item: MediaItem; onClose: () => void }) {
  const L = useLumen();
  const track = item.track;
  /** A running-order audio / video step (no piece): its own trim. */
  const step = !track && item.lxId != null ? activeProduction(L.show)?.lx?.find((x) => x.id === item.lxId) : undefined;
  const ref = track ? track.audio || track.video || track.rehearsal || item.ref : item.ref;
  const isVideo = track ? !track.audio : item.isVideo;
  const dur = Math.max(0.1, ref.duration || track?.duration || 0);
  const was = { start: (track ? track.trimStart : step?.trimStart) || 0, end: (track ? track.trimEnd : step?.trimEnd) || 0 };
  const name = track ? track.name : item.stepName || item.ref.name;
  const [a, setA] = useState(was.start);
  const [b, setB] = useState(was.end > 0 ? Math.min(dur, was.end) : dur);
  const [focus, setFocus] = useState<'a' | 'b'>('a');
  const [win, setWin] = useState(6); // seconds shown in the close-up
  const [src, setSrc] = useState<string | null>(null);
  const [t, setT] = useState(-1);
  const [pcm, setPcm] = useState<{ data: Float32Array; rate: number } | null>(null);
  const [err, setErr] = useState('');
  const el = useRef<HTMLMediaElement | null>(null);
  const over = useRef<HTMLCanvasElement>(null), close = useRef<HTMLCanvasElement>(null);
  useEffect(() => { let live = true; void mediaUrl(ref.mediaId).then((u) => { if (live) setSrc(u); }); return () => { live = false; el.current?.pause(); }; }, [ref.mediaId]);
  // The full-quality audio, decoded once for the drawings.
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const blob = await getMedia(ref.mediaId); if (!blob) throw Error('missing');
        const ctx = new AudioContext(); const buf = await ctx.decodeAudioData(await blob.arrayBuffer()); void ctx.close();
        const ch = buf.getChannelData(0);
        let data = ch;
        if (buf.numberOfChannels > 1) { const r = buf.getChannelData(1); data = new Float32Array(ch.length); for (let i = 0; i < ch.length; i++) data[i] = (ch[i] + r[i]) / 2; }
        if (live) setPcm({ data, rate: buf.sampleRate });
      } catch { if (live) setErr('Couldn’t read the audio of this file — the handles still work.'); }
    })();
    return () => { live = false; };
  }, [ref.mediaId]);
  const at = focus === 'a' ? a : b;
  const from = Math.max(0, Math.min(dur - win, at - win / 2)), to = Math.min(dur, from + win);
  useEffect(() => {
    const draw = () => { drawWave(over.current, pcm?.data || null, pcm?.rate || 1, 0, dur, a, b, t, focus); drawWave(close.current, pcm?.data || null, pcm?.rate || 1, from, to, a, b, t, focus); };
    draw(); window.addEventListener('resize', draw); return () => window.removeEventListener('resize', draw);
  }, [pcm, a, b, t, focus, from, to, dur]);
  const setPoint = (k: 'a' | 'b', v: number) => { if (k === 'a') setA(Math.max(0, Math.min(v, b - 0.1))); else setB(Math.min(dur, Math.max(v, a + 0.1))); };
  const fmt = (x: number) => `${Math.floor(x / 60)}:${(x % 60).toFixed(2).padStart(5, '0')}`;
  const parse = (v: string) => { const m = /^(\d+):(\d+(?:\.\d+)?)$/.exec(v.trim()); return m ? Number(m[1]) * 60 + Number(m[2]) : Number(v); };
  const timeAt = (e: { clientX: number }, c: HTMLCanvasElement, f: number, tt: number) => { const r = c.getBoundingClientRect(); return f + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (tt - f); };
  /** Overview: grab near a mark to drag it (and zoom on it); click elsewhere to listen from there. */
  const downOver = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = e.currentTarget, x = timeAt(e, c, 0, dur), near = (dur / c.clientWidth) * 10;
    const k = Math.abs(x - a) < near ? 'a' : Math.abs(x - b) < near ? 'b' : null;
    if (!k) { listen(x); return; }
    setFocus(k); c.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => setPoint(k, timeAt(m, c, 0, dur));
    const up = () => { c.removeEventListener('pointermove', move); c.removeEventListener('pointerup', up); };
    c.addEventListener('pointermove', move); c.addEventListener('pointerup', up);
  };
  /** Close-up: click or drag sets the chosen mark exactly. */
  const downClose = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = e.currentTarget, f = from, tt = to; c.setPointerCapture(e.pointerId);
    setPoint(focus, timeAt(e, c, f, tt));
    const move = (m: PointerEvent) => setPoint(focus, timeAt(m, c, f, tt));
    const up = () => { c.removeEventListener('pointermove', move); c.removeEventListener('pointerup', up); };
    c.addEventListener('pointermove', move); c.addEventListener('pointerup', up);
  };
  const listen = (x: number) => { const m = el.current; if (!m) return; m.currentTime = x; void m.play(); };
  const save = (clear?: boolean) => {
    const trim = clear ? { trimStart: undefined, trimEnd: undefined } : { trimStart: a > 0.01 ? Math.round(a * 1000) / 1000 : undefined, trimEnd: b < dur - 0.01 ? Math.round(b * 1000) / 1000 : undefined };
    if (track) L.setShow((s) => mapTracks(s, (x) => (x.id !== track.id ? x : { ...x, ...trim })));
    else if (item.lxId != null) { const id = item.lxId; L.setShow((s) => ({ ...s, productions: (s.productions || []).map((p) => (p.lx?.some((x) => x.id === id) ? { ...p, lx: p.lx.map((x) => (x.id === id ? { ...x, ...trim } : x)) } : p)) })); }
    L.notify(clear ? `${name}: trim removed` : `${name} now plays ${fmt(a)} – ${fmt(b)}`);
    onClose();
  };
  const slots = track ? [track.audio && 'song', track.video && 'back-wall video', track.rehearsal && 'rehearsal video'].filter(Boolean).join(', ') : '';
  return (
    <Modal title={`Trim ${name}`} eyebrow="MEDIA" onClose={onClose} wide>
      <div className="trim" tabIndex={-1} onKeyDown={(e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); const d = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 0.1 : 0.01); setPoint(focus, at + d); }}>
        <p className="muted-note">{track ? `Trims the whole piece${slots ? ` (${slots})` : ''}.` : 'Trims this running-order step: it starts and stops here every time the step runs.'} Pick <b>Start</b> or <b>End</b> and the close-up zooms in on it: drag or click there to set it exactly, ← → nudge 10 ms (⇧ 100 ms), scroll to zoom. The timeline keeps its times — the trimmed parts are greyed out and don’t play.</p>
        <canvas ref={over} className="trim-over" onPointerDown={downOver} />
        <div className="trim-pick">
          <button className={focus === 'a' ? 'on' : ''} onClick={() => setFocus('a')}>Start <b>{fmt(a)}</b></button>
          <span className="trim-len">Plays {fmt(Math.max(0, b - a))} of {fmt(dur)}{!pcm && !err ? ' · reading the audio…' : ''}</span>
          <button className={focus === 'b' ? 'on' : ''} onClick={() => setFocus('b')}>End <b>{fmt(b)}</b></button>
        </div>
        <canvas ref={close} className="trim-close" onPointerDown={downClose} onWheel={(e) => setWin((w) => Math.max(0.5, Math.min(Math.min(60, dur), w * (e.deltaY > 0 ? 1.25 : 0.8))))} title="Click or drag to set the mark · scroll to zoom" />
        {err && <p className="muted-note">{err}</p>}
        <div className="trim-row">
          <label>{focus === 'a' ? 'Start' : 'End'}<input key={focus + at.toFixed(3)} defaultValue={fmt(at)} onBlur={(e) => { const v = parse(e.target.value); if (Number.isFinite(v)) setPoint(focus, v); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} /></label>
          <span className="trim-zoom">Close-up {win < 1 ? `${Math.round(win * 1000)} ms` : `${win.toFixed(win < 10 ? 1 : 0)} s`}</span>
          <Button size="sm" variant="outline" onClick={() => listen(focus === 'a' ? a : Math.max(a, b - 5))}><Play size={12} />{focus === 'a' ? 'From the start' : 'The last 5 s'}</Button>
          <Button size="sm" variant="ghost" onClick={() => el.current?.pause()}>Stop</Button>
        </div>
        {src && (isVideo
          ? <video ref={(v) => { el.current = v; }} src={src} className="trim-video" playsInline onTimeUpdate={(e) => { const x = e.currentTarget.currentTime; setT(x); if (x >= b) e.currentTarget.pause(); }} />
          : <audio ref={(v) => { el.current = v; }} src={src} onTimeUpdate={(e) => { const x = e.currentTarget.currentTime; setT(x); if (x >= b) e.currentTarget.pause(); }} />)}
        <div className="button-row trim-actions">
          {(was.start > 0 || was.end > 0) && <Button variant="ghost" onClick={() => save(true)}>Remove trim</Button>}
          <Button onClick={() => save()}>Save trim</Button>
        </div>
      </div>
    </Modal>
  );
}

const mmss = (x: number) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`;
const mmssT = (x: number) => `${Math.floor(x / 60)}:${(x % 60).toFixed(1).padStart(4, '0')}`;
const bpmText = (b: number) => (Math.abs(b - Math.round(b)) < 0.05 ? String(Math.round(b)) : b.toFixed(1));
type View = { a: number; b: number };

/**
 * The track's timeline: its waveform with the tempo sections laid over it — each stretch that holds one tempo is a
 * block from its start to its stop with its BPM along the top; stretches with no BPM are dark. Scroll over it to zoom
 * in (around the mouse), scroll sideways or hold Shift to move along; zoomed in, every beat is a line (bar lines
 * brighter) and your taps are the orange marks. Click to play from there; double-click to see the whole track again.
 */
function BeatPreview({ item, map, t, view, setView, taps, sel, onSeek }: { item: MediaItem; map: BeatMap | null; t: number; view: View; setView: (v: View) => void; taps: number[]; sel: number | null; onSeek: (sec: number) => void }) {
  const hw = useWave(item.id);
  const peaks = usePeaks(hw ? { ...item, isVideo: true } : item);
  const ref = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState(0);
  const dur = Math.max(0.1, map?.duration || item.ref.duration || 0);
  const live = useRef({ view, dur, setView }); useEffect(() => { live.current = { view, dur, setView }; });
  useEffect(() => { const f = () => setSize((n) => n + 1); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  // The wheel zooms (a little per notch) around the mouse; sideways scrolling, or Shift, moves along.
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const { view: v, dur: d, setView: set } = live.current, span = v.b - v.a, r = c.getBoundingClientRect();
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) { const dx = ((Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / r.width) * span, a = Math.max(0, Math.min(d - span, v.a + dx)); set({ a, b: a + span }); return; }
      const at = v.a + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * span;
      const next = Math.max(Math.min(4, d), Math.min(d, span * Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.0035)));
      const a = Math.max(0, Math.min(d - next, at - ((at - v.a) / span) * next)); set({ a, b: a + next });
    };
    c.addEventListener('wheel', wheel, { passive: false });
    return () => c.removeEventListener('wheel', wheel);
  }, []);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const dpr = window.devicePixelRatio || 1, W = Math.max(1, Math.round(c.clientWidth * dpr)), H = Math.max(1, Math.round(c.clientHeight * dpr));
    if (c.width !== W) c.width = W; if (c.height !== H) c.height = H;
    const g = c.getContext('2d')!; g.clearRect(0, 0, W, H);
    g.fillStyle = '#11140f'; g.fillRect(0, 0, W, H);
    const span = Math.max(0.001, view.b - view.a), top = Math.round(24 * dpr), X = (sec: number) => ((sec - view.a) / span) * W;
    // Tempo sections: a block each, its BPM in the strip along the top.
    if (map) {
      g.font = `700 ${11 * dpr}px ui-monospace, Menlo, monospace`; g.textBaseline = 'middle';
      map.sections.forEach((sc, k) => {
        if (sc.to < view.a || sc.from > view.b) return;
        const x0 = Math.round(X(sc.from)), x1 = Math.round(X(sc.to)), w = Math.max(1, x1 - x0);
        g.fillStyle = sc.noMusic ? '#00000066' : sc.free ? '#ffffff0a' : k % 2 ? '#8fd14f14' : '#8fd14f24'; g.fillRect(x0, top, w, H - top);
        g.fillStyle = sc.noMusic ? '#ffffff0d' : sc.free ? '#ffffff1c' : '#8fd14f55'; g.fillRect(x0, 0, w, top - dpr);
        if (k === sel) { g.strokeStyle = '#f5b82e'; g.lineWidth = 2 * dpr; g.strokeRect(x0 + dpr, dpr, w - 2 * dpr, H - 2 * dpr); }
        g.fillStyle = '#0b0d0c'; g.fillRect(x0, 0, Math.max(1, Math.round(dpr)), H);
        const label = sc.noMusic ? '—' : sc.free ? 'free' : bpmText(sc.bpm), tw = g.measureText(label).width, lx = Math.max(x0, 0) + 5 * dpr;
        if (tw + 8 * dpr < x1 - Math.max(x0, 0)) { g.fillStyle = sc.free ? '#ffffff99' : '#eaffd6'; g.fillText(label, lx, top / 2); }
      });
    }
    const mid = top + (H - top) / 2, amp = (H - top) / 2 - 3 * dpr;
    if (hw) drawSavedWave(g, hw, 0, W, 1, (x) => view.a + (x / W) * span, mid, amp, '#8fd14f');
    else if (peaks?.length) { g.fillStyle = '#8fd14f'; for (let x = 0; x < W; x++) { const v = peaks[Math.floor(((view.a + (x / W) * span) / dur) * peaks.length)] || 0, y = Math.max(0.5, Math.min(1, v) * amp); g.fillRect(x, mid - y, 1, y * 2); } }
    // Zoomed in: a line on every beat that counts (the first of each bar brighter).
    if (map && map.beats.length > 1) {
      const b = map.beats, blank = blankBeats(map);
      let i = 0, hi = b.length; while (i < hi) { const m = (i + hi) >> 1; if (b[m] < view.a) i = m + 1; else hi = m; }
      const gapPx = i + 1 < b.length ? ((b[i + 1] - b[i]) / span) * W : W;
      if (gapPx >= 5 * dpr) for (; i < b.length && b[i] <= view.b; i++) {
        if (blank[i]) continue;
        const bar = isBarStart(map, i);
        g.fillStyle = bar ? '#ffffffcc' : '#ffffff55'; g.fillRect(Math.round(X(b[i])), top, Math.max(1, Math.round(bar ? 1.5 * dpr : dpr)), H - top);
      }
    }
    // Your taps.
    g.fillStyle = '#ff8a3d';
    for (const tp of taps) { if (tp < view.a || tp > view.b) continue; const x = X(tp); g.beginPath(); g.moveTo(x - 4 * dpr, H); g.lineTo(x + 4 * dpr, H); g.lineTo(x, H - 9 * dpr); g.closePath(); g.fill(); g.fillRect(x - dpr / 2, top, dpr, H - top); }
    if (t >= view.a && t <= view.b) { g.fillStyle = '#f5b82e'; g.fillRect(Math.round(X(t) - dpr), 0, Math.max(2, Math.round(2 * dpr)), H); }
  }, [hw, peaks, map, t, dur, size, view, taps, sel]);
  return <canvas ref={ref} className="mp-wave" title="Scroll to zoom · Shift-scroll (or scroll sideways) to move along · click to play from there · double-click for the whole track"
    onDoubleClick={() => setView({ a: 0, b: dur })}
    onPointerDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); onSeek(view.a + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (view.b - view.a)); }} />;
}

const LEVELS: [string, number, string][] = [['½×', 0.5, 'Half as many beats'], ['¾×', 0.75, 'Three beats for every four (music felt in threes counted too fast)'], ['⅔×', 2 / 3, 'Two beats for every three'], ['1⅓×', 4 / 3, 'Four beats for every three (music felt in threes counted too slow)'], ['1½×', 1.5, 'Three beats for every two'], ['2×', 2, 'Twice as many beats']];

/**
 * A file, opened from its card: play it, and Analyse track — which makes its detailed waveform and finds every beat
 * in the whole track. Musical numbers change tempo as they go, so the result is shown as sections: each stretch that
 * holds one tempo, from its start to its stop, with its BPM. A piece that plays the file follows those beats.
 *
 * Checking and fixing: Click ticks on every beat, mixed into the same sound path as the track so it's exact. Tap along
 * (T) taps the beat yourself and shows how far the analysis is from your taps — and can count a stretch your way or
 * use your taps outright. Pick a section to count it at another level, mark it as having a beat or none, or set bar 1.
 */
function MediaPopup({ item, st, trimmed, onClose, onTrim, onReplace, onGive, onRemove, onOpenInShows }: { item: MediaItem; st?: Status; trimmed?: boolean; onClose: () => void; onTrim: () => void; onReplace: () => void; onGive: () => void; onRemove: () => void; onOpenInShows: () => void }) {
  const L = useLumen();
  const map = L.show.beatMaps?.[item.id] || null;
  const analysing = useAnalysing(item.id);
  const dur = Math.max(0.1, map?.duration || item.ref.duration || 0);
  const [src, setSrc] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const [click, setClick] = useState(false);
  const [tapping, setTapping] = useState(false);
  const [taps, setTaps] = useState<number[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [view, setView] = useState<View>({ a: 0, b: dur });
  const [exactState, setExactState] = useState<'off' | 'loading' | 'ready' | 'failed'>('off');
  const el = useRef<HTMLMediaElement | null>(null);
  const vidRef = useRef<HTMLVideoElement | null>(null);
  const [fxDraft, setFxDraft] = useState<FxLayer[]>([]);
  /** Exact playback: the track as samples in the same audio clock as the click, so the two can't slip against each other. */
  const exact = useRef<{ ctx: AudioContext; buf: AudioBuffer; node: AudioBufferSourceNode | null; startedAt: number; offset: number } | null>(null);
  const nextBeat = useRef(0), clickCtx = useRef<AudioContext | null>(null);
  const live = useRef({ map, click, tapping }); useEffect(() => { live.current = { map, click, tapping }; });
  useEffect(() => { let on = true; void mediaUrl(item.id).then((u) => { if (on) setSrc(u); }); return () => { on = false; }; }, [item.id]);
  useEffect(() => () => { el.current?.pause(); try { exact.current?.node?.stop(); } catch { /* not started */ } void exact.current?.ctx.close(); exact.current = null; void clickCtx.current?.close(); clickCtx.current = null; }, []);
  // The whole track is shown again whenever its length becomes known or changes.
  const [seenDur, setSeenDur] = useState(dur);
  if (seenDur !== dur) { setSeenDur(dur); setView({ a: 0, b: dur }); }

  const posNow = () => { const x = exact.current; return x ? (x.node ? x.offset + Math.max(0, x.ctx.currentTime - x.startedAt) : x.offset) : el.current?.currentTime ?? 0; };
  const startExact = (from: number) => {
    const x = exact.current; if (!x) return;
    try { x.node?.stop(); } catch { /* not started */ }
    const node = x.ctx.createBufferSource(); node.buffer = x.buf; node.connect(x.ctx.destination);
    const pos = Math.max(0, Math.min(x.buf.duration - 0.05, from));
    x.startedAt = x.ctx.currentTime + 0.06; x.offset = pos; x.node = node; nextBeat.current = 0;
    node.onended = () => { if (exact.current?.node === node) { exact.current.offset = Math.min(exact.current.buf.duration, posNow()); exact.current.node = null; setPlaying(false); } };
    void x.ctx.resume(); node.start(x.startedAt, pos); setPlaying(true);
  };
  const pause = () => { const x = exact.current; if (x) { if (x.node) { const p = posNow(); const n = x.node; x.node = null; x.offset = p; try { n.stop(); } catch { /* not started */ } } setPlaying(false); } else el.current?.pause(); };
  const playFrom = (sec: number) => { setT(sec); nextBeat.current = 0; if (exact.current) startExact(sec); else { const m = el.current; if (!m) return; m.currentTime = sec; void m.play(); } };
  const toggle = () => { if (playing) pause(); else playFrom(posNow() >= dur - 0.1 ? 0 : posNow()); };
  /** Click and Tap along need exact playback: the file is read in once (a long track takes a few seconds). */
  const needExact = async () => {
    if (exact.current || exactState === 'loading') return;
    setExactState('loading');
    try {
      const blob = await getMedia(item.id); if (!blob) throw new Error('missing');
      const ctx = new AudioContext() as AudioContext & { setSinkId?: (id: string) => Promise<void> };
      try { if (ctx.setSinkId && outputs.sound.sinkId) await ctx.setSinkId(outputs.sound.sinkId); } catch { /* the default output */ }
      const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
      const was = el.current && !el.current.paused, pos = el.current?.currentTime ?? 0;
      el.current?.pause();
      exact.current = { ctx, buf, node: null, startedAt: 0, offset: pos };
      setExactState('ready');
      if (was) startExact(pos);
    } catch { setExactState('failed'); L.notify('Couldn’t read this file for exact playback — the click may sit a few hundredths of a second off'); }
  };

  // While it plays: move the playhead, keep it in view when zoomed in, and (with Click on) tick on every beat.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = (ctx: AudioContext, at: number, bar: boolean) => { const o = ctx.createOscillator(), gn = ctx.createGain(); o.frequency.value = bar ? 1760 : 1175; gn.gain.setValueAtTime(0.0001, at); gn.gain.exponentialRampToValueAtTime(0.4, at + 0.002); gn.gain.exponentialRampToValueAtTime(0.0001, at + 0.05); o.connect(gn); gn.connect(ctx.destination); o.start(at); o.stop(at + 0.06); };
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const now = posNow(); setT(now);
      setView((v) => { const span = v.b - v.a; if (span >= dur - 0.01 || (now >= v.a && now <= v.b - span * 0.08)) return v; const a = Math.max(0, Math.min(dur - span, now - span * 0.1)); return { a, b: a + span }; });
      const m = live.current.map, b = m?.beats;
      if (!live.current.click || !m || !b?.length) return;
      const x = exact.current;
      if (!x?.node && (!el.current || el.current.paused)) return;
      const ctx = x ? x.ctx : clickCtx.current || (clickCtx.current = new AudioContext()), blank = blankBeats(m);
      let i = nextBeat.current;
      if (i >= b.length || b[i] < now - 0.03 || (i > 0 && b[i - 1] > now + 0.2)) { let lo = 0, hi = b.length; while (lo < hi) { const md = (lo + hi) >> 1; if (b[md] < now) lo = md + 1; else hi = md; } i = lo; }
      // Exact: each tick is put at its own moment on the track's clock. Otherwise: as near as the two clocks allow.
      while (i < b.length && b[i] < now + 0.15) { if (!blank[i]) tick(ctx, x ? x.startedAt + (b[i] - x.offset) : ctx.currentTime + Math.max(0, b[i] - now), isBarStart(m, i)); i++; }
      nextBeat.current = i;
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, dur]);

  /** A tap: the moment in the track that was coming out of the speakers when the key went down. */
  const tap = () => {
    const x = exact.current; if (!x?.node) return;
    const ts = x.ctx.getOutputTimestamp?.();
    const heard = ts && ts.performanceTime ? (ts.contextTime ?? 0) + (performance.now() - ts.performanceTime) / 1000 : x.ctx.currentTime - (x.ctx.outputLatency || x.ctx.baseLatency || 0);
    const at = x.offset + (heard - x.startedAt);
    if (at > 0 && at < dur) setTaps((list) => [...list, Math.round(at * 1000) / 1000]);
  };
  // Keys: Space plays / pauses; T taps while Tap along is on.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const tg = e.target as HTMLElement | null; if (tg && tg.closest('input, textarea, select')) return;
      if (e.key === ' ' || e.code === 'Space') { e.preventDefault(); toggle(); }
      else if ((e.key === 't' || e.key === 'T') && live.current.tapping && !e.repeat) { e.preventDefault(); tap(); }
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  });

  const save = (next: BeatMap | null, say?: string) => { storeBeatMap(L, item.id, next); if (say) L.notify(say); };
  const analyse = async () => {
    if (!licence.can('beats')) { L.notify('Analyse track is part of Kinelight Pro'); return; }
    const r = await analyseTrack(L, item.id);
    if (r.ok) { const n = r.map.sections.filter((x) => !x.free).length; L.notify(`${item.ref.name}: ${r.map.beats.length.toLocaleString()} beats — ${n === 1 ? `one tempo, ${bpmText(r.map.bpm)} BPM` : `${n} tempo sections`}`); setSel(null); }
    else L.notify(r.why === 'missing' ? `${item.ref.name} isn't in this browser or the show folder` : r.why === 'nobeat' ? `The waveform is made, but no steady beat was found in ${item.ref.name}` : r.why === 'busy' ? 'Already analysing this file' : `Couldn't read the sound in ${item.ref.name}`);
  };
  const steady = map ? map.sections.filter((x) => !x.free) : [];
  const chosen = map && sel != null ? map.sections[sel] : null;
  const tapInfo = map ? compareTaps(map.beats, taps) : null;
  const media = { onPlay: () => setPlaying(true), onPause: () => setPlaying(false), onEnded: () => setPlaying(false) };
  const title = item.kind === 'step' ? item.stepName || item.ref.name : item.track ? `${item.num} · ${item.track.name}` : item.ref.name;
  const zoomed = view.b - view.a < dur - 0.01;
  return (
    <Modal title={title} eyebrow={kindLabel[item.kind].toUpperCase()} onClose={onClose} wide className="media-pop">
      <div className="mp">
        {item.isVideo && <VideoInfo mediaId={item.id} />}
        <div className="mp-bar">
          <button className="mp-play" onClick={toggle} disabled={!src} aria-label={playing ? 'Pause' : 'Play'} title="Play / pause (Space)">{playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}</button>
          <span className="mp-time">{mmss(t)}<small> / {mmss(dur)}</small></span>
          <span className="mp-file" title={item.ref.name}>{item.ref.name}</span>
          {zoomed && <button className="link-btn" onClick={() => setView({ a: 0, b: dur })} title="See the whole track again (or double-click the timeline)">Whole track</button>}
          {map && <label className="check" title="A tick on every beat of the analysis while it plays (a higher tick on the first of each bar), mixed into the same sound path as the track so it is exact"><input type="checkbox" checked={click} onChange={(e) => { setClick(e.target.checked); if (e.target.checked) void needExact(); }} />Click</label>}
          {map && <label className="check" title="Tap the beat yourself (T) while it plays: shows how far the analysis is from your taps, and lets you count a stretch your way"><input type="checkbox" checked={tapping} onChange={(e) => { setTapping(e.target.checked); if (e.target.checked) void needExact(); else setTaps([]); }} />Tap along</label>}
          {item.isVideo ? <LevelCtl mediaId={item.id} /> : <NormaliseControl mediaId={item.id} />}
          <Button onClick={analyse} disabled={analysing} variant={map ? 'outline' : 'default'} title="Listen to the whole track once: make its detailed waveform and find every beat, start to finish. Stretches you changed by hand are kept."><AudioLines size={14} />{analysing ? 'Analysing…' : map ? 'Analyse again' : 'Analyse track'}</Button>
        </div>
        {item.isVideo && src ? <div className="fx-wrap mp-video-wrap"><video ref={(v) => { el.current = v; vidRef.current = v; }} src={src} className="mp-video" playsInline {...media} onClick={toggle} /><FxHost video={vidRef} layers={fxDraft} /></div> : src ? <audio ref={(v) => { el.current = v; }} src={src} {...media} /> : null}
        {item.isVideo && item.slot !== 'rehearsal' && <FxEditor mediaId={item.id} trackId={item.kind === 'step' && item.lxId ? -item.lxId : item.track && item.slot === 'video' ? item.track.id : null} place={item.kind === 'step' ? 'this step' : item.track ? 'this piece' : undefined} preview={setFxDraft} />}
        {(click || tapping) && exactState !== 'ready' && <p className="muted-note mp-none">{exactState === 'failed' ? 'Exact playback isn’t available for this file: the click plays as near as it can.' : 'Reading the file for exact playback (a long track takes a few seconds)…'}</p>}
        <BeatPreview item={item} map={map} t={t} view={view} setView={setView} taps={taps} sel={sel} onSeek={playFrom} />
        {tapping && map && <div className="mp-tap">
          <button className="mp-tap-pad" onPointerDown={(e) => { e.preventDefault(); tap(); }} disabled={exactState !== 'ready' || !playing} title="Tap the beat (or press T)">TAP<small>or press T</small></button>
          <div className="mp-tap-info">
            {!taps.length ? <span>{exactState !== 'ready' ? 'Getting ready…' : playing ? 'Tap the beat as you hear it — a dozen taps or more.' : 'Press play, then tap the beat as you hear it.'}</span>
              : !tapInfo ? <span><b>{taps.length}</b> tap{taps.length === 1 ? '' : 's'} — keep going (six or more).</span>
              : <>
                <span><b>{tapInfo.n}</b> taps over {mmssT(taps[0])}–{mmssT(taps[taps.length - 1])} · {tapInfo.factor === 1 ? <b className="ok">the same count as the analysis</b> : tapInfo.factor ? <b className="warn">you tap {tapInfo.factor > 1 ? `${LEVELS.find((x) => Math.abs(x[1] - tapInfo.factor!) < 0.01)?.[0]} as fast` : `${LEVELS.find((x) => Math.abs(x[1] - tapInfo.factor!) < 0.01)?.[0]} the speed`} — the analysis is counting this stretch at another level</b> : <b className="warn">your taps and the analysis don’t line up here ({tapInfo.perBeat.toFixed(2)} taps per beat)</b>}</span>
                {tapInfo.factor === 1 && <span>Your taps land <b>{Math.abs(Math.round(tapInfo.offset * 1000))} ms {tapInfo.offset < 0 ? 'before' : 'after'}</b> the beats, give or take {Math.round(tapInfo.spread * 1000)} ms.{Math.abs(tapInfo.offset) < 0.06 ? ' That’s on the beat — people tap 20–50 ms ahead.' : ' That’s more than a finger’s worth: this stretch is early or late.'}</span>}
              </>}
            <span className="mp-tap-btns">
              {tapInfo && tapInfo.factor && tapInfo.factor !== 1 && <Button size="sm" onClick={() => { save(recountToTaps(map, taps, tapInfo.factor!), 'That stretch is now counted the way you tapped it — and kept if you analyse again'); setTaps([]); }}>Count this stretch my way</Button>}
              {taps.length >= 8 && <Button size="sm" variant="outline" title="Replace the beats over the stretch you tapped with your taps (smoothed)" onClick={() => { save(tapsAsBeats(map, taps), 'Your taps are now the beats for that stretch — and kept if you analyse again'); setTaps([]); }}>Use my taps as the beats</Button>}
              {taps.length > 0 && <Button size="sm" variant="ghost" onClick={() => setTaps([])}>Clear taps</Button>}
            </span>
          </div>
        </div>}
        {map ? <>
          <div className="mp-sum">
            <span><b>{steady.length}</b> tempo section{steady.length === 1 ? '' : 's'}{(() => { const nm = map.sections.filter((x) => x.noMusic).length, nb = map.sections.length - steady.length - nm; return `${nm ? ` · ${nm} with no music` : ''}${nb ? ` · ${nb} with no steady beat` : ''}`; })()} · {map.beats.length.toLocaleString()} beats · mostly <b>{bpmText(map.bpm)} BPM</b></span>
            <span className="mp-sum-tools">
              <button className="link-btn" onClick={() => save(setBarOne(map, t), `Bar 1 now starts on the beat at ${mmssT(t)}`)} title="The beat nearest the playhead becomes the first beat of a bar (the brighter lines, the higher click)">Bar 1 at the playhead</button>
              <button className="link-btn" onClick={() => save(scaleBeats(map, 'half'))} title="Count the whole file at half the speed (every other beat)">All ½×</button>
              <button className="link-btn" onClick={() => save(scaleBeats(map, 'double'))} title="Count the whole file at double the speed (a beat added between each pair)">All 2×</button>
              <button className="link-btn" onClick={() => { save(null, 'Analysis removed — pieces using this file go back to their one BPM'); setSel(null); }}>Remove analysis</button>
            </span>
          </div>
          {chosen && <div className="mp-fix">
            <b>{mmss(chosen.from)}–{mmss(chosen.to)}</b>
            <span>{chosen.noMusic ? 'No music' : chosen.free ? 'No steady beat' : `${bpmText(chosen.bpm)} BPM`}</span>
            <span className="mp-fix-label">Count it at</span>
            {LEVELS.map(([label, f, hint]) => <button key={label} className="mp-chip" title={`${hint} — ${bpmText(chosen.bpm * f)} BPM`} onClick={() => save(recount(map, chosen.from, chosen.to, f), `${mmss(chosen.from)}–${mmss(chosen.to)} is now counted at ${label} (about ${bpmText(chosen.bpm * f)} BPM) — and kept if you analyse again`)}>{label}</button>)}
            <span className="mp-spacer" />
            {chosen.free ? <button className="mp-chip" title="Treat this stretch as having a beat: the show tempo follows the beats found in it" onClick={() => save(markSpan(map, chosen.from, chosen.to, 'beat'), 'Marked as having a beat')}>There is a beat here</button>
              : <button className="mp-chip" title="No BPM for this stretch: the show tempo stays where it was until the next section" onClick={() => save(markSpan(map, chosen.from, chosen.to, 'none'), 'Marked as no BPM')}>No BPM here</button>}
            {chosen.yours && <button className="mp-chip" title="Forget what you changed here: the next Analyse again works this stretch out afresh" onClick={() => save(markSpan(map, chosen.from, chosen.to, null), 'Your changes to this stretch are forgotten — press Analyse again to work it out afresh')}>Undo my changes</button>}
            <button className="mp-chip" onClick={() => { setView({ a: Math.max(0, chosen.from - 2), b: Math.min(dur, Math.max(chosen.to + 2, chosen.from + 6)) }); }} title="Zoom the timeline to this section">Zoom to it</button>
          </div>}
          <div className="mp-sections" role="list" aria-label="Tempo sections">
            <div className="mp-sec mp-sec-head"><span /><span>Start</span><span>Stop</span><span>BPM</span><span>Length</span><span /></div>
            {map.sections.map((sc, k) => (
              <div key={k} role="listitem" className={'mp-sec' + (sc.free ? ' free' : '') + (sc.noMusic ? ' nomusic' : '') + (k === sel ? ' sel' : '') + (t >= sc.from && t < sc.to && (playing || t > 0) ? ' now' : '')} onClick={() => setSel(k === sel ? null : k)} title="Click to pick this section — count it at another level, mark it, zoom to it">
                <button className="mp-sec-play" onClick={(e) => { e.stopPropagation(); playFrom(sc.from); }} title="Play from here" aria-label={`Play from ${mmss(sc.from)}`}><Play size={11} fill="currentColor" /></button><span className="mono">{mmss(sc.from)}</span><span className="mono">{mmss(sc.to)}</span>
                <b>{sc.noMusic ? '—' : sc.free ? 'No steady beat' : bpmText(sc.bpm)}</b><span>{mmss(sc.to - sc.from)}{sc.noMusic ? ' · no music (voice only or silence)' : sc.free ? '' : ` · ${sc.beats} beats`}</span>
                <span className="mp-tags">{sc.yours && <em className="yours" title="Changed by you — kept when you analyse again">yours</em>}{!sc.free && (sc.grid ? <em title="A machine-steady stretch: its beats are on a dead-even grid">even</em> : !sc.yours && <em className="dim" title="The tempo moves in this stretch: the beats follow the music one by one">following</em>)}</span>
              </div>
            ))}
          </div>
          <p className="muted-note">Each block is a stretch of the track that holds one tempo. Where there&rsquo;s no music — a voice on its own, speech, silence — the BPM is blank (—), and so is a stretch with no steady beat: the show tempo stays where it was until the music comes back. A piece that plays this file follows these beats, and the BPM sent to the effects is the average over four beats. To check a stretch, turn on <b>Click</b> and play it; if it sounds wrong, turn on <b>Tap along</b> and tap the beat — it says whether the count or the timing is off. Pick a section in the list to count it at another level.</p>
        </> : <p className="muted-note mp-none">{analysing ? 'Listening to the whole track — making the waveform and finding every beat…' : 'Not analysed yet. Analyse track makes the detailed waveform and finds every beat in the whole track, then shows each stretch that holds one tempo with its start, stop and BPM.'}</p>}
        <dl className="mw-dl mp-dl">
          <dt>Length</dt><dd>{fmtDur(item.ref.duration)}</dd>
          <dt>Size</dt><dd>{fmtSize(st?.bytes || 0)}</dd>
          <dt>Where</dt><dd><Badge st={st} /></dd>
          {st?.rel ? <><dt>Folder</dt><dd className="mp-path">{st.rel.split('/').join(' / ')}</dd></> : null}
        </dl>
        <div className="mp-actions">
          {item.kind === 'step' || item.track ? <Button variant="outline" onClick={onOpenInShows}>Open in Shows</Button> : <Button variant="outline" onClick={onGive}>Give to a piece…</Button>}
          {(item.track || item.kind === 'step') && <Button variant="outline" onClick={onTrim}><Scissors size={14} />Trim{trimmed ? ' ✓' : ''}</Button>}
          {item.track && <Button variant="outline" onClick={onReplace}><Upload size={14} />Replace…</Button>}
          {st?.rel && <Button variant="outline" onClick={() => revealInFinder(st.rel)}><FolderSearch size={14} />Show in Finder</Button>}
          <span className="mp-spacer" />
          <Button variant="danger" onClick={onRemove}><Trash2 size={14} />Remove</Button>
        </div>
      </div>
    </Modal>
  );
}

function Badge({ st }: { st?: Status }) {
  if (!st) return <span className="mw-badge">…</span>;
  if (st.inFolder) return <span className="mw-badge ok">In folder</span>;
  if (st.local) return <span className="mw-badge warn">Not in folder yet</span>;
  return <span className="mw-badge bad">Missing</span>;
}

/** Choose a file (Shows → a slot → Choose): search everything in the show, new files first. */
export function MediaPicker({ slot, forTrack, title, extra, onPick, onClose }: { slot: Slot; forTrack?: Track; title?: string; extra?: React.ReactNode; onPick: (item: MediaItem) => void; onClose: () => void }) {
  const L = useLumen();
  const items = useMemo(() => mediaItems(L.show).filter((i) => !forTrack || i.key !== `${forTrack.id}-${slot}`), [L.show, forTrack, slot]);
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  /** Unused = files in New (not on any piece yet); Used = files already on other pieces. */
  const [which, setWhich] = useState<'unused' | 'used'>('unused');
  const [playing, setPlaying] = useState<MediaItem | null>(null);
  const wantVideo = slot !== 'audio';
  const list = items
    .filter((i) => (which === 'unused' ? i.kind === 'new' : i.kind !== 'new'))
    .filter((i) => all || i.isVideo === wantVideo)
    .filter((i) => !q.trim() || `${i.ref.name} ${i.track?.name || ''} ${i.act || ''} ${kindLabel[i.kind]}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => (a.kind === 'new' ? 0 : 1) - (b.kind === 'new' ? 0 : 1));
  return (
    <Modal title={title || `Choose the ${slot === 'audio' ? 'song' : slot === 'video' ? 'back-wall video' : 'rehearsal video'} for ${forTrack?.name || 'this piece'}`} eyebrow="MEDIA" onClose={onClose} wide>
      <div className="mw-picker">
        <div className="mw-picker-bar">
          <label className="mw-search"><Search size={15} /><span className="sr-only">Search media</span><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by file, piece or act…" /></label>
          <div className="segmented" role="group" aria-label="Which files">
            <button className={which === 'unused' ? 'active' : ''} onClick={() => setWhich('unused')}>Unused <span className="mw-count">{items.filter((i) => i.kind === 'new').length}</span></button>
            <button className={which === 'used' ? 'active' : ''} onClick={() => setWhich('used')}>Used <span className="mw-count">{items.filter((i) => i.kind !== 'new').length}</span></button>
          </div>
          <label className="check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Show {wantVideo ? 'songs' : 'videos'} too</label>
          {extra}
        </div>
        {!list.length ? <p className="muted-note">{q.trim() ? 'Nothing matches.' : which === 'unused' ? 'Nothing unused — files you add on the Media tab (Media / New) show here. Switch to Used to pick one already on another piece, or use Upload.' : 'No files on other pieces yet.'}</p>
          : <div className="mw-picker-list">{list.map((i) => (
            <div key={i.key} className="mw-pick">
              <span className="mw-pick-icon">{i.isVideo ? <Film size={18} /> : <Music size={18} />}</span>
              <span className="mw-pick-text"><b>{i.ref.name}</b><small>{i.kind === 'new' ? 'New' : i.kind === 'step' ? `Running order · ${i.act} · ${i.stepName}` : `${kindLabel[i.kind]} · ${i.act} · ${i.num} ${i.track?.name}`} · {fmtDur(i.ref.duration)}</small></span>
              <button className="link-btn" onClick={() => setPlaying(playing?.key === i.key ? null : i)}>{playing?.key === i.key ? <><X size={12} />Stop</> : <><Play size={12} />{i.isVideo ? 'Watch' : 'Play'}</>}</button>
              <Button size="sm" onClick={() => onPick(i)}>Choose</Button>
              {playing?.key === i.key && <div className="mw-pick-play"><InlinePlay item={i} onEnd={() => setPlaying(null)} /></div>}
            </div>
          ))}</div>}
        {which === 'used' && list.length > 0 && <p className="muted-note">Choosing a file that’s already on another piece uses the same file for both.</p>}
      </div>
    </Modal>
  );
}

type Filter = 'all' | 'song' | 'video' | 'rehearsal' | 'step' | 'new' | 'problems';

export default function MediaPage() {
  const L = useLumen();
  const { show } = L;
  const items = useMemo(() => mediaItems(show), [show]);
  const { map, deleted, folder, reload } = useStatuses(show, items);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  /** The one file playing on its card (or in the side panel). */
  const [inline, setInline] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  // Click a file anywhere to play it; click anywhere else (another part of the page, the background) and it stops.
  useEffect(() => {
    if (!inline) return;
    const down = (e: PointerEvent) => { const el = e.target as HTMLElement; if (el.closest(`[data-play="${inline}"]`) || el.closest('.mw-side-preview.live') || el.closest('.mw-side-btns')) return; setInline(null); };
    window.addEventListener('pointerdown', down, true);
    return () => window.removeEventListener('pointerdown', down, true);
  }, [inline]);
  const [giving, setGiving] = useState<MediaItem | null>(null);
  const [trimming, setTrimming] = useState<MediaItem | null>(null);
  /** The file opened in its pop-up (click a card). */
  const [open, setOpen] = useState<string | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const replaceIn = useRef<HTMLInputElement>(null);
  const replacing = useRef<MediaItem | null>(null);
  const prod = activeProduction(show);

  const problem = (i: MediaItem) => { const st = map[i.id]; return !!st && !st.inFolder; };
  const match = (i: MediaItem) => (filter === 'all' || (filter === 'problems' ? problem(i) : i.kind === filter))
    && (!q.trim() || `${i.ref.name} ${i.track?.name || ''} ${i.act || ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  const shown = items.filter(match);
  const counts: Record<Filter, number> = { all: items.length, song: items.filter((i) => i.kind === 'song').length, video: items.filter((i) => i.kind === 'video').length, rehearsal: items.filter((i) => i.kind === 'rehearsal').length, step: items.filter((i) => i.kind === 'step').length, new: items.filter((i) => i.kind === 'new').length, problems: items.filter(problem).length };
  const totalBytes = [...new Set(items.map((i) => i.id))].reduce((n, id) => n + (map[id]?.bytes || 0), 0);
  const missing = items.filter((i) => map[i.id] && !map[i.id].inFolder && !map[i.id].local).length;
  const selected = items.find((i) => i.key === sel) || null;
  const opened = items.find((i) => i.key === open) || null;
  /** Click a card: it opens (nothing plays). Only its picture / waveform at the top plays it. */
  const openItem = (i: MediaItem) => { setSel(i.key); setInline(null); setOpen(i.key); };

  const add = async (files: File[]) => {
    if (!files.length) return;
    setBusy(`Adding ${files.length} file${files.length > 1 ? 's' : ''}…`);
    try { const a = await addToLibrary(L, files); L.notify(`${a.length} file${a.length > 1 ? 's' : ''} added to New${folder ? ' — copying into Media / New' : ''}`); setFilter('all'); }
    catch { L.notify('Could not add those files'); }
    finally { setBusy(''); }
  };
  const remove = async (i: MediaItem) => {
    if (i.kind === 'new') {
      if (!window.confirm(`Remove ${i.ref.name}? It moves to Deleted media in the show folder.`)) return;
      L.setShow((s) => ({ ...s, mediaLibrary: (s.mediaLibrary || []).filter((m) => m.mediaId !== i.id) }));
      await trashMedia(i.id).catch(() => {});
    } else if (i.kind === 'step' && i.lxId != null) {
      if (!window.confirm(`Take ${i.ref.name} off the running order step “${i.stepName}”? The file moves to Deleted media in the show folder.`)) return;
      const id = i.lxId;
      L.setShow((s) => { const prod = activeProduction(s); return prod ? { ...s, productions: (s.productions || []).map((p) => (p.id === prod.id ? { ...p, lx: (p.lx || []).map((x) => (x.id === id ? { ...x, media: null } : x)) } : p)) } : s; });
    } else if (i.track && i.slot) {
      if (!window.confirm(`Take ${i.ref.name} off ${i.track.name}? The file moves to Deleted media in the show folder.`)) return;
      const slot = i.slot, tid = i.track.id;
      L.setShow((s) => mapTracks(s, (t) => (t.id === tid ? { ...t, [slot]: null } : t)));
    }
    setSel(null); L.notify(`${i.ref.name} moved to Deleted media`); setTimeout(() => { void reload(); }, 2500);
  };
  const replace = async (file?: File) => {
    const i = replacing.current; replacing.current = null;
    if (!file || !i?.track || !i.slot) return;
    setBusy(`Storing ${file.name}…`);
    try {
      const mediaId = await putMedia(file);
      const duration = await mediaDuration(file, i.slot === 'audio' && !file.type.startsWith('video') ? 'audio' : 'video');
      await assignMedia(L, i.track.id, i.slot, { mediaId, name: file.name, duration, type: file.type }, file);
      L.notify(`${file.name} is now the ${kindLabel[i.kind].toLowerCase()} for ${i.track.name}`);
    } finally { setBusy(''); }
  };
  /** Trimmed: a piece's trim, or a running-order step's own. */
  const isTrimmed = (i: MediaItem) => { if (i.track) return !!(i.track.trimStart || i.track.trimEnd); const x = i.lxId != null ? prod?.lx?.find((l) => l.id === i.lxId) : undefined; return !!(x?.trimStart || x?.trimEnd); };
  const openInShows = (i: MediaItem) => { if (i.track) { askForPiece(i.track.id); L.cues.setSong(i.track.id); L.go('cues'); } };

  const itemMenu = (e: React.MouseEvent, i: MediaItem) => L.openMenu(e, i.ref.name, [
    { label: 'Open…', run: () => openItem(i) },
    { label: inline === i.key ? 'Stop' : i.isVideo ? 'Watch' : 'Play', run: () => { setSel(i.key); setInline(inline === i.key ? null : i.key); } },
    { label: show.beatMaps?.[i.id] ? 'Analyse track again' : 'Analyse track', run: async () => { if (!licence.can('beats')) { L.notify('Analyse track is part of Kinelight Pro'); return; } const r = await analyseTrack(L, i.id); L.notify(r.ok ? `${i.ref.name}: ${r.map.beats.length.toLocaleString()} beats in ${r.map.sections.filter((x) => !x.free).length} tempo section(s) — open it to see them` : r.why === 'nobeat' ? `No steady beat found in ${i.ref.name}` : `Couldn't analyse ${i.ref.name}`); } },
    ...(i.track ? [{ label: 'Open the piece in Shows', run: () => openInShows(i) }, { label: 'Trim…', run: () => setTrimming(i) }, { label: 'Make waveform', run: async () => { const ok = await makeWaveform(i.id); L.notify(ok ? `Waveform made and saved for ${i.ref.name}` : `Couldn't read the sound in ${i.ref.name}`); } }, { label: 'Replace…', run: () => { replacing.current = i; replaceIn.current?.click(); } }]
      : i.kind === 'step' ? [{ label: 'Open the running order in Shows', run: () => { L.cues.setSong(null); L.go('cues'); } }, { label: 'Trim…', run: () => setTrimming(i) }, { label: 'Make waveform', run: async () => { const ok = await makeWaveform(i.id); L.notify(ok ? `Waveform made and saved for ${i.stepName}` : `Couldn't read the sound in ${i.ref.name}`); } }]
      : [{ label: 'Give to a piece…', run: () => setGiving(i) }]),
    ...(map[i.id]?.rel ? [{ label: 'Show in Finder', run: () => revealInFinder(map[i.id]?.rel) }] : []),
    'sep',
    { label: 'Remove (to Deleted media)', danger: true, run: () => { void remove(i); } },
  ]);
  const card = (i: MediaItem) => {
    const st = map[i.id], on = sel === i.key;
    return (
      <div key={i.key} className={'mw-slot' + (on ? ' on' : '') + (inline === i.key ? ' playing' : '')} data-play={i.key} onContextMenu={(e) => itemMenu(e, i)} onClick={() => openItem(i)}>
        {inline === i.key ? <div className="mw-thumb live" onClick={(e) => e.stopPropagation()}><InlinePlay item={i} onEnd={() => setInline(null)} /><button className="mw-stop" onClick={() => setInline(null)} aria-label="Stop"><X size={12} /></button></div>
          : <button className="mw-thumb" title={`${i.isVideo ? 'Watch' : 'Play'} — click the rest of the card to open it`} onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); nextFrom = i.isVideo ? 0 : Math.max(0, Math.min(0.98, (e.clientX - r.left) / r.width)); setInline(i.key); setSel(i.key); }} aria-label={`${i.isVideo ? 'Watch' : 'Play'} ${i.ref.name}`}>
          {i.isVideo ? <VideoThumb id={i.id} /> : <ItemWave item={i} color="color-mix(in srgb, var(--lime) 70%, transparent)" />}
          <span className="mw-play"><Play size={13} fill="currentColor" /></span>
          <span className="mw-dur">{fmtDur(i.ref.duration)}</span>
        </button>}
        <button className="mw-slot-text" title="Open — details, Analyse track and tempo sections" onClick={(e) => { e.stopPropagation(); openItem(i); }}>
          <span className="mw-slot-head"><small>{kindLabel[i.kind].toUpperCase()}</small><Badge st={st} /></span>
          <b>{i.ref.name}</b>
          <small>{fmtSize(st?.bytes || 0)}{(() => { const bm = show.beatMaps?.[i.id]; if (bm) { const n = bm.sections.filter((x) => !x.free).length; return n > 1 ? ` · ${n} tempo sections` : ` · ${bpmText(bm.bpm)} BPM`; } return i.kind === 'song' && i.track?.bpm ? ` · ${i.track.bpm} BPM` : ''; })()}{i.kind === 'rehearsal' && i.track?.analysis ? ' · tracked' : ''}</small>
        </button>
      </div>
    );
  };
  const empty = (t: Track, slot: Slot) => (
    <div key={`${t.id}-${slot}-empty`} className="mw-slot empty" onContextMenu={(e) => L.openMenu(e, `${t.name} · ${slot === 'audio' ? 'song' : slot === 'video' ? 'back-wall video' : 'rehearsal video'}`, [
      { label: 'Upload a file…', run: () => { replacing.current = { key: '', id: '', ref: { mediaId: '', name: '', duration: 0, type: '' }, kind: slotKind[slot], isVideo: slot !== 'audio', track: t, slot }; replaceIn.current?.click(); } },
      { label: 'Open the piece in Shows', run: () => { askForPiece(t.id); L.cues.setSong(t.id); L.go('cues'); } },
    ])}>
      <button onClick={() => { replacing.current = { key: '', id: '', ref: { mediaId: '', name: '', duration: 0, type: '' }, kind: slotKind[slot], isVideo: slot !== 'audio', track: t, slot }; replaceIn.current?.click(); }}>
        <Plus size={18} /><span>Add {slot === 'audio' ? 'song' : slot === 'video' ? 'back-wall video' : 'rehearsal video'}</span>
      </button>
    </div>
  );

  const newItems = shown.filter((i) => i.kind === 'new');
  const pieceShown = (t: Track) => (['audio', 'video', 'rehearsal'] as Slot[]).some((s) => shown.some((i) => i.key === `${t.id}-${s}`)) || (filter === 'all' && !q.trim());

  return (
    <div className="page media-page" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); void add([...e.dataTransfer.files].filter((f) => /^(audio|video)\//.test(f.type))); }}>
      <input ref={fileIn} hidden type="file" multiple accept="audio/*,video/*" onChange={(e) => { void add([...(e.target.files || [])]); e.target.value = ''; }} />
      <input ref={replaceIn} hidden type="file" accept="audio/*,video/*" onChange={(e) => { void replace(e.target.files?.[0]); e.target.value = ''; }} />
      <PageHead eyebrow="MEDIA" title="Media" text="Every song, back-wall video and rehearsal video in the show, by act and piece. Add media puts new files in Media / New — give them to a piece from here or from Shows.">
        <div className="mw-stats">
          <span><b>{new Set(items.map((i) => i.id)).size}</b><small>files</small></span>
          <span><b>{fmtSize(totalBytes)}</b><small>{folder ? 'in the show folder' : 'in this browser'}</small></span>
          <span className={missing ? 'warn' : ''}><b>{missing}</b><small>missing</small></span>
          <span className="dim"><b>{deleted}</b><small>in Deleted media</small></span>
        </div>
        {folder && <Button variant="outline" onClick={() => revealInFinder('Media')}><FolderSearch size={15} />Show in Finder</Button>}
        <Button onClick={() => fileIn.current?.click()} disabled={!!busy}><Plus size={15} />Add media</Button>
      </PageHead>

      {folder === false && <div className="safety-note"><AlertTriangle size={16} /><span>No show folder chosen — media is only in this browser. Choose one on the <button className="link-btn" onClick={() => L.go('disk')}>Disk</button> tab to keep every file in Media, sorted by show, act and piece.</span></div>}
      {busy && <p className="muted-note">{busy}</p>}

      <div className="mw-bar">
        <label className="mw-search"><Search size={15} /><span className="sr-only">Search media</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search songs, pieces, files…" /></label>
        <div className="segmented" role="group" aria-label="Show">
          {([['all', 'All'], ['new', 'New'], ['song', 'Songs'], ['video', 'Back-wall videos'], ['rehearsal', 'Rehearsal videos'], ['step', 'Running order'], ['problems', 'Needs attention']] as [Filter, string][]).map(([k, label]) => (
            <button key={k} className={filter === k ? 'active' : ''} onClick={() => setFilter(k)}>{label} <span className="mw-count">{counts[k]}</span></button>
          ))}
        </div>
        <button className="icon-btn" onClick={() => { void reload(); }} title="Check again" aria-label="Check again"><RefreshCw size={14} /></button>
      </div>

      <div className="mw-layout">
        <aside className="mw-order" aria-label="Running order">
          <small className="mw-label">RUNNING ORDER</small>
          {(show.mediaLibrary || []).length > 0 && <button className={'mw-order-item' + (filter === 'new' ? ' on' : '')} onClick={() => setFilter(filter === 'new' ? 'all' : 'new')}><Upload size={13} /><span>New</span><em>{counts.new}</em></button>}
          {prod?.acts.map((a, ai) => (
            <div key={a.id} className="mw-order-act">
              <div className="mw-order-head"><span>{/^act\s*\d+$/i.test(a.name.trim()) ? a.name : `Act ${ai + 1} · ${a.name}`}</span><em>{a.tracks.length}</em></div>
              {a.tracks.map((t, ti) => {
                const its = items.filter((i) => i.track?.id === t.id);
                const dot = its.some((i) => map[i.id] && !map[i.id].inFolder && !map[i.id].local) ? 'bad' : its.some(problem) ? 'warn' : its.length ? 'ok' : '';
                return <button key={t.id} className="mw-order-item" onClick={() => { setSel(its[0]?.key || null); document.getElementById(`mw-piece-${t.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }}>
                  <span className="mono">{String(ti + 1).padStart(2, '0')}</span><span className="mw-order-name">{t.name}</span><i className={'mw-dot ' + dot} />
                </button>;
              })}
            </div>
          ))}
          {counts.step > 0 && <button className={'mw-order-item' + (filter === 'step' ? ' on' : '')} onClick={() => { setFilter('all'); document.getElementById('mw-steps')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}><Music size={13} /><span>Running order audio &amp; video</span><em>{counts.step}</em></button>}
          {folder && <button className="mw-order-item mw-deleted" onClick={() => revealInFinder('Deleted media')}><Trash2 size={13} /><span>Deleted media</span><em>{deleted}</em></button>}
        </aside>

        <section className="mw-main" aria-label="Media">
          {newItems.length > 0 && <div className="mw-act">
            <div className="mw-act-head"><h2>New</h2><span className="mono">Media / New</span></div>
            <div className="mw-new-grid">{newItems.map((i) => <div key={i.key} className="mw-new">
              {card(i)}
              <div className="mw-new-actions"><Button size="sm" variant="outline" onClick={() => setGiving(i)}>Give to a piece…</Button></div>
            </div>)}</div>
          </div>}
          {(() => { const steps = shown.filter((i) => i.kind === 'step'); return steps.length > 0 && <div className="mw-act" id="mw-steps">
            <div className="mw-act-head"><h2>Running order audio &amp; video</h2><span className="mono">Steps between pieces</span></div>
            <div className="mw-new-grid">{steps.map((i) => <div key={i.key} className="mw-new mw-step">
              <div className="mw-step-name"><b>{i.stepName}</b><small>{i.isVideo ? 'Video' : 'Audio'} · {i.act}</small>
                <button className={'mw-trim-btn' + (isTrimmed(i) ? ' done' : '')} onClick={() => setTrimming(i)} title="Trim where this file starts and stops playing"><Scissors size={13} />{isTrimmed(i) ? 'Trimmed' : 'Trim'}</button></div>
              {card(i)}
            </div>)}</div>
          </div>; })()}
          {prod?.acts.map((a, ai) => {
            const tracks = a.tracks.filter(pieceShown);
            if (!tracks.length) return null;
            const actName = /^act\s*\d+$/i.test(a.name.trim()) ? a.name : `Act ${ai + 1} · ${a.name}`;
            return <div key={a.id} className="mw-act">
              <div className="mw-act-head"><h2>{actName}</h2><span className="mono">Media / {prod.name} / {actName.replace(' · ', ' - ')}</span></div>
              {tracks.map((t) => {
                const ti = a.tracks.indexOf(t);
                const meta = [t.duration ? fmtDur(t.duration) : '', t.bpm ? `${t.bpm} BPM` : '', `${L.cues.list.filter((c) => c.trackId === t.id).length} cues`].filter(Boolean).join(' · ');
                const active = items.some((i) => i.track?.id === t.id && i.key === sel);
                // Trimmed pieces are green, ones with a track still to trim are red.
                const hasMedia = !!(t.audio || t.video || t.rehearsal), trimmed = !!(t.trimStart || t.trimEnd);
                const trimItem = items.find((i) => i.track?.id === t.id && (i.slot === 'audio' || i.slot === 'video' || i.slot === 'rehearsal'));
                return <article key={t.id} id={`mw-piece-${t.id}`} className={'mw-piece' + (active ? ' on' : '') + (hasMedia ? (trimmed ? ' trimmed' : ' untrimmed') : '')}>
                  <div className="mw-piece-head"><span className="mw-num">{String(ti + 1).padStart(2, '0')}</span><span><b>{t.name}</b><small>{meta}{trimmed ? ` · plays ${fmtDur(Math.max(0, (t.trimEnd || t.duration || 0) - (t.trimStart || 0)))}` : ''}</small></span>
                    {trimItem && <button className={'mw-trim-btn' + (trimmed ? ' done' : '')} onClick={() => setTrimming(trimItem)} title="Trim the piece — song, back-wall video and rehearsal video"><Scissors size={13} />{trimmed ? 'Trimmed' : 'Trim'}</button>}
                    <button className="link-btn" onClick={() => { askForPiece(t.id); L.cues.setSong(t.id); L.go('cues'); }}>Open in Shows</button></div>
                  <div className="mw-slots">{(['audio', 'video', 'rehearsal'] as Slot[]).map((slot) => { const it = items.find((i) => i.key === `${t.id}-${slot}`); return it ? (match(it) || filter === 'all' ? card(it) : <div key={it.key} className="mw-slot dim">{card(it)}</div>) : empty(t, slot); })}</div>
                </article>;
              })}
            </div>;
          })}
          {!items.length && <div className="mw-empty"><Video size={22} /><b>No media yet</b><span>Press Add media (or drop files here) — they go into New. Songs and videos added on Shows show up here too.</span><Button onClick={() => fileIn.current?.click()}><Plus size={14} />Add media</Button></div>}
        </section>

        <aside className="mw-side" aria-label="Selected">
          {selected ? <>
            <small className="mw-label">SELECTED</small>
            <div className="mw-side-title"><b>{selected.kind === 'step' ? selected.stepName : selected.track ? `${selected.num} · ${selected.track.name}` : selected.ref.name}</b><small>{selected.kind === 'step' ? `Running order ${selected.isVideo ? 'video' : 'audio'} · ${selected.act}` : selected.track ? `${kindLabel[selected.kind]} · ${selected.act}` : 'New — not on a piece yet'}</small></div>
            {inline === 'side-' + selected.key ? <div className="mw-side-preview live"><InlinePlay item={selected} big onEnd={() => setInline(null)} /><button className="mw-stop" onClick={() => setInline(null)} aria-label="Stop"><X size={12} /></button></div>
              : <button className="mw-side-preview" onClick={() => setInline('side-' + selected.key)}>
              {selected.isVideo ? <VideoThumb id={selected.id} /> : <ItemWave item={selected} color="var(--lime)" />}
              <span className="mw-play big"><Play size={18} fill="currentColor" /></span>
            </button>}
            <dl className="mw-dl">
              <dt>File</dt><dd>{selected.ref.name}</dd>
              <dt>Length</dt><dd>{fmtDur(selected.ref.duration)}</dd>
              {selected.track?.bpm && selected.kind === 'song' ? <><dt>Tempo</dt><dd>{selected.track.bpm} BPM</dd></> : null}
              <dt>Size</dt><dd>{fmtSize(map[selected.id]?.bytes || 0)}</dd>
              <dt>Where</dt><dd><Badge st={map[selected.id]} /></dd>
            </dl>
            {map[selected.id]?.rel && <div className="mw-path">{(map[selected.id]?.rel || '').split('/').join(' / ')}</div>}
            <div className="mw-side-btns">
              <Button onClick={() => setInline(inline === 'side-' + selected.key ? null : 'side-' + selected.key)}><Play size={14} />{inline === 'side-' + selected.key ? 'Stop' : selected.isVideo ? 'Watch' : 'Play'}</Button>
              {selected.kind === 'step' ? <Button variant="outline" onClick={() => { L.cues.setSong(null); L.go('cues'); }}>Open in Shows</Button> : selected.track ? <Button variant="outline" onClick={() => openInShows(selected)}>Open in Shows</Button> : <Button variant="outline" onClick={() => setGiving(selected)}>Give to a piece…</Button>}
              <Button variant="outline" onClick={() => openItem(selected)} title="Open it: Analyse track, and its tempo sections"><AudioLines size={14} />Open &amp; analyse…</Button>
              <WaveButton id={selected.id} name={selected.ref.name} />
              {(selected.track || selected.kind === 'step') && <Button variant="outline" onClick={() => setTrimming(selected)} title={selected.track ? 'Trim the whole piece — song, back-wall video and rehearsal video' : 'Trim this running-order step: where it starts and stops playing'}><Scissors size={14} />Trim{isTrimmed(selected) ? ' ✓' : ''}</Button>}
              {selected.track && <Button variant="outline" onClick={() => { replacing.current = selected; replaceIn.current?.click(); }}><Upload size={14} />Replace…</Button>}
              {map[selected.id]?.rel && <Button variant="outline" onClick={() => revealInFinder(map[selected.id]?.rel)}><FolderSearch size={14} />Show in Finder</Button>}
            </div>
            <Button variant="danger" onClick={() => { void remove(selected); }}><Trash2 size={14} />Remove — moves to Deleted media</Button>
          </> : <div className="mw-side-empty"><Music size={20} /><span>Click a file to see where it is and what you can do with it.</span></div>}
        </aside>
      </div>

      {opened && !giving && !trimming && <MediaPopup item={opened} st={map[opened.id]} trimmed={isTrimmed(opened)} onClose={() => setOpen(null)}
        onTrim={() => setTrimming(opened)} onGive={() => setGiving(opened)} onReplace={() => { replacing.current = opened; replaceIn.current?.click(); }}
        onRemove={() => { setOpen(null); void remove(opened); }} onOpenInShows={() => { setOpen(null); if (opened.kind === 'step') { L.cues.setSong(null); L.go('cues'); } else openInShows(opened); }} />}
      {giving && <GiveToPiece item={giving} onClose={() => setGiving(null)} />}
      {trimming && <TrimDialog item={trimming} onClose={() => setTrimming(null)} />}
    </div>
  );
}

/** A new file → a piece's song, back-wall video or rehearsal video. */
function GiveToPiece({ item, onClose }: { item: MediaItem; onClose: () => void }) {
  const L = useLumen();
  const prod = activeProduction(L.show);
  const pieces = prod?.acts.flatMap((a, ai) => a.tracks.map((t, ti) => ({ t, label: `${a.name} · ${String(ti + 1).padStart(2, '0')} ${t.name}`, ai }))) || [];
  const [pid, setPid] = useState<number | ''>(pieces[0]?.t.id ?? '');
  const [slot, setSlot] = useState<Slot>(item.isVideo ? 'video' : 'audio');
  const target = pieces.find((p) => p.t.id === pid)?.t;
  const taken = target?.[slot];
  const go = async () => {
    if (!target) return;
    await assignMedia(L, target.id, slot, item.ref);
    L.notify(`${item.ref.name} is now the ${slot === 'audio' ? 'song' : slot === 'video' ? 'back-wall video' : 'rehearsal video'} for ${target.name}`);
    onClose();
  };
  return (
    <Modal title={`Give ${item.ref.name} to a piece`} eyebrow="MEDIA" onClose={onClose}>
      <div className="venue-dialog">
        {!pieces.length ? <p className="muted-note">No pieces yet — add one on Shows first.</p> : <>
          <label className="venue-name">Piece<select value={pid} onChange={(e) => setPid(Number(e.target.value))}>{pieces.map((p) => <option key={p.t.id} value={p.t.id}>{p.label}</option>)}</select></label>
          <div className="segmented" role="group" aria-label="As">
            {(['audio', 'video', 'rehearsal'] as Slot[]).map((s) => <button key={s} className={slot === s ? 'active' : ''} onClick={() => setSlot(s)}>{s === 'audio' ? 'Song' : s === 'video' ? 'Back-wall video' : 'Rehearsal video'}</button>)}
          </div>
          {taken && <p className="warn-text">{target?.name} already has {taken.name} — it’s replaced (and its file moves to Deleted media).</p>}
          <p className="muted-note">The file moves from Media / New into the piece’s folder by itself.</p>
          <div className="button-row"><Button onClick={go} disabled={!target}>Give to {target?.name || 'piece'}</Button><Button variant="ghost" onClick={onClose}><X size={14} />Cancel</Button></div>
        </>}
      </div>
    </Modal>
  );
}

/**
 * Media › Normalise, for one track: on = it plays in the show at the same loudness as every other normalised track
 * (measured once, never clipping; the file isn't changed). Off = it plays exactly as it is. Beside it, the track's own
 * level slider — the same one it has in Shows — which works either way.
 */
function NormaliseControl({ mediaId }: { mediaId: string }) {
  const L = useLumen();
  const lv = L.show.trackLevels?.[mediaId];
  const [busy, setBusy] = useState(false);
  const save = (patch: Partial<TrackLevel>) => L.setShow((s) => ({ ...s, trackLevels: { ...(s.trackLevels || {}), [mediaId]: { peak: 0, rmsDb: -100, ...(s.trackLevels?.[mediaId] || {}), ...patch } } }));
  // The loaded track picks the change up straight away.
  useEffect(() => { outputs.refreshLevel(); }, [lv?.on, lv?.trim, lv?.rmsDb, lv?.peak]);
  const measured = !!lv && lv.peak > 0;
  const toggle = async () => {
    if (lv?.on) { save({ on: false }); return; }
    save({ on: true });
    if (!measured) { setBusy(true); const got = await ensureLevel(mediaId); setBusy(false); if (!got) L.notify('This track couldn\'t be measured'); }
  };
  // What levelling alone does to it, and whether that is less than it asked for because the track's peak is in the way.
  const g = measured ? autoDb(lv) : 0, held = measured && !!lv!.on && Math.min(MAX_BOOST_DB, TARGET_DB - lv!.rmsDb) - g > 0.3;
  return (
    <span className={'mp-norm' + (lv?.on ? ' on' : '')}>
      <Button onClick={toggle} disabled={busy} variant={lv?.on ? 'default' : 'outline'} title={lv?.on ? 'Normalise is on for this track: it plays in the show at the common loudness. Click to play it as it is again.' : 'Bring this track to the same loudness as the other normalised tracks when it plays in the show. The file isn\'t changed.'}><Volume2 size={14} />{busy ? 'Measuring…' : lv?.on ? 'Normalised' : 'Normalise'}</Button>
      {lv?.on && measured && <small title={`Measured ${lv!.rmsDb.toFixed(1)} dB average, peak ${gainDb(lv!.peak).toFixed(1)} dB`}>{g >= 0 ? '+' : '−'}{Math.abs(g).toFixed(1)} dB{held ? ' (held back so it doesn\'t clip)' : ''}</small>}
      <LevelCtl mediaId={mediaId} />
    </span>
  );
}
