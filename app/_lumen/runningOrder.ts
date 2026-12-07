// The running order as one list — pre-show, acts, pieces, cues, the steps between them, intervals, post-show — and
// the colours of each kind of step. Used by the Shows screen, the cue sheet and the phone.
import { findTrack } from './acts';
import { lxAutoHouse, lxNextPiece, POST_SHOW } from './house';
import { stepPeaks } from './peakCache';
import type { Track } from './types';
import type { Cue, LxChange, Production, ShowState } from './types';

export type RoKind = LxChange['kind'];
/** What the running order is doing right now: the step running (or the piece that just ended) and a pending auto GO. Times are Date.now() ms. */
export type RoRun = { lxId: number | null; pieceId: number | null; at: number; len: number; nextAt: number | null; nextLen: number; /** A piece's Follow counting down after the piece has played to its end. */ ended?: boolean };
export const RO_DEFAULT: Record<RoKind, string> = { house: '#f5b82e', audio: '#38bdf8', video: '#c084fc', wait: '#94a3b8', break: '#64748b', timer: '#2dd4bf', spotify: '#1db954', fade: '#f472b6', mixer: '#fb923c' };
export const RO_NAMES: Record<RoKind, string> = { house: 'House lights', audio: 'Audio playback', video: 'Video', wait: 'Wait', break: 'Break', timer: 'Timer', spotify: 'Spotify', fade: 'Fade', mixer: 'Mixer' };
/** Does this step's Follow count from when it starts? (Its own switch — and always for a looping video, which has no end.) */
export const followsFromStart = (lx: LxChange) => lx.followEnd === false || (lx.kind === 'video' && !!lx.loop);
/** A Fade step's length (its fade time). */
export const fadeSecs = (lx: LxChange) => (lx.kind === 'fade' ? lx.fadeOf?.secs ?? 5 : lx.kind === 'mixer' ? lx.mixer?.secs ?? 3 : 0);
/** The run line a Fade step points at (`lx:<id>` / `p:<id>`), or -1. */
export function fadeTargetLine(lines: RunLine[], ref?: string) { if (!ref) return -1; const [k, v] = ref.split(':'), id = Number(v); return lines.findIndex((l) => (k === 'lx' && l.kind === 'step' && l.lx.id === id) || (k === 'p' && ((l.kind === 'cue' && l.cue.trackId === id) || (l.kind === 'piece' && l.track.id === id)))); }
/** What a Fade step fades, in words. */
export const FADE_WHAT: Record<NonNullable<LxChange['fadeOf']>['what'], string> = { sound: 'sound', video: 'picture', both: 'sound and picture', house: 'house lights' };
/**
 * The Qs a Fade step can fade, by Q number (a piece once, at its first line): everything in the running order with
 * sound — a piece, an audio / video step, Spotify — or, for a picture, everything with a video.
 */
export function fadeChoices(lines: RunLine[], show: ShowState, selfId: number, picture = false): { ref: string; label: string }[] {
  const seen = new Set<number>();
  return lines.flatMap((ln) => {
    if (ln.kind === 'step') return ln.lx.id !== selfId && (ln.lx.kind === 'video' || (!picture && (ln.lx.kind === 'audio' || ln.lx.kind === 'spotify'))) ? [{ ref: `lx:${ln.lx.id}`, label: `Q${ln.n} · ${stepLabel(show, ln.lx)}` }] : [];
    const tid = ln.kind === 'cue' ? ln.cue.trackId : ln.track.id; if (tid == null || seen.has(tid)) return [];
    seen.add(tid); const t = findTrack(show, tid); return t && (picture ? t.video : t.audio || t.video) ? [{ ref: `p:${tid}`, label: `Q${ln.n} · ${t.name}` }] : [];
  });
}
/** What each Spotify step can do, in words (the scripts themselves live in the bridge). */
export const SPOTIFY_ACTIONS: { id: import('./types').SpotifyAction; name: string; uri?: boolean; volume?: boolean; seconds?: boolean; on?: boolean }[] = [
  { id: 'playUri', name: 'Play a playlist / album / track', uri: true },
  { id: 'fadeIn', name: 'Play and fade in', uri: true, volume: true, seconds: true },
  { id: 'play', name: 'Resume' },
  { id: 'pause', name: 'Pause' },
  { id: 'fadeStop', name: 'Fade out and stop', seconds: true },
  { id: 'fade', name: 'Fade volume to', volume: true, seconds: true },
  { id: 'volume', name: 'Set volume', volume: true },
  { id: 'next', name: 'Next track' },
  { id: 'previous', name: 'Previous track' },
  { id: 'shuffle', name: 'Shuffle on / off', on: true },
  { id: 'open', name: 'Open Spotify' },
];
/** A Spotify step's length: its fade, if it has one. */
export const spotifySecs = (lx: LxChange) => (lx.spotify && (lx.spotify.action === 'fade' || lx.spotify.action === 'fadeStop' || lx.spotify.action === 'fadeIn') ? lx.spotify.seconds ?? 5 : 0);
/** A Spotify link's name from the saved playlists, or the kind of link. */
export function spotifyName(show: ShowState, uri?: string) { if (!uri) return ''; const p = show.spotifyPlaylists?.find((x) => x.uri === uri || spotifyUriOf(x.uri) === spotifyUriOf(uri)); if (p) return p.name; const k = /(playlist|album|track|artist|episode|show)/.exec(uri)?.[1]; return k ? `a ${k}` : 'a link'; }
export function spotifyUriOf(v: string) { const m = /open\.spotify\.com\/(?:intl-[a-z-]+\/)?(track|album|playlist|artist|episode|show)\/([A-Za-z0-9]+)/.exec(v || ''); return m ? `spotify:${m[1]}:${m[2]}` : (v || '').trim(); }
/** A timer's length in seconds: its set time, or (counting to a time of day) from `start` until then. */
/** How long an audio / video step plays: its file's length, or the part left by its trim (Media › Trim). */
export function lxLen(lx: LxChange): number {
  const d = lx.media?.duration || 0, a = lx.trimStart || 0, b = lx.trimEnd && lx.trimEnd > a ? Math.min(lx.trimEnd, d || lx.trimEnd) : d;
  return Math.max(0, b - a);
}

export function timerSecs(lx: LxChange, start = Date.now()): number {
  if (lx.timerUntil) { const m = /^(\d{1,2}):(\d{2})$/.exec(lx.timerUntil); if (m) { const d = new Date(start); d.setHours(Number(m[1]), Number(m[2]), 0, 0); return Math.max(0, (d.getTime() - start) / 1000); } }
  return lx.timer ?? 300;
}
/** "5:00" / "1:02:03" */
export const mmss = (sec: number) => { const s = Math.max(0, Math.round(sec)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`; };
export const roColor = (show: ShowState, k: RoKind) => show.roColors?.[k] || RO_DEFAULT[k];
/** Black or white text, whichever reads better on the colour. */
export function inkFor(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim()); if (!m) return '#111';
  const n = parseInt(m[1], 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#111' : '#fff';
}
/** CSS variables for the step colours (--ro-house, --ro-house-ink, …). */
export function roVars(show: ShowState): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of Object.keys(RO_DEFAULT) as RoKind[]) { const c = roColor(show, k); out[`--ro-${k}`] = c; out[`--ro-${k}-ink`] = inkFor(c); }
  return out;
}

/** What a step does, in words: "House → Preshow", "Audio: Walk-in music", "Wait 10 s". */
export function stepLabel(show: ShowState, lx: LxChange) {
  if (lx.kind === 'break') return `Break${lx.note ? ` — ${lx.note}` : ''}`;
  if (lx.kind === 'wait') return `Wait ${lx.wait ?? 10} s${lx.note ? ` — ${lx.note}` : ''}`;
  if (lx.kind === 'fade') { const f = lx.fadeOf; return `Fade ${FADE_WHAT[f?.what ?? 'sound']} to ${f?.to ?? 0}% over ${f?.secs ?? 5} s${f?.stop && (f?.to ?? 0) === 0 ? ', then stop' : ''}${lx.note ? ` — ${lx.note}` : ''}`; }
  if (lx.kind === 'spotify') { const sp = lx.spotify, a = SPOTIFY_ACTIONS.find((x) => x.id === sp?.action); const what = !sp ? 'choose what it does' : sp.action === 'playUri' ? `play ${spotifyName(show, sp.uri)}` : sp.action === 'fadeIn' ? `play ${sp.uri ? spotifyName(show, sp.uri) : ''} and fade in to ${sp.volume ?? 80}% over ${sp.seconds ?? 5} s` : sp.action === 'fade' ? `fade to ${sp.volume ?? 30}% over ${sp.seconds ?? 5} s` : sp.action === 'fadeStop' ? `fade out over ${sp.seconds ?? 5} s and stop` : sp.action === 'volume' ? `volume ${sp.volume ?? 80}%` : sp.action === 'shuffle' ? `shuffle ${sp.on ? 'on' : 'off'}` : (a?.name || '').toLowerCase(); return `Spotify · ${what}${lx.note ? ` — ${lx.note}` : ''}`; }
  if (lx.kind === 'mixer') { const n = Object.keys(lx.mixer?.levels || {}).length; return `Mixer · ${lx.note || (n ? `${n} fader${n === 1 ? '' : 's'}` : 'set the levels')} over ${lx.mixer?.secs ?? 3} s`; }
  if (lx.kind === 'timer') return `Timer ${lx.timerUntil ? `until ${lx.timerUntil}` : mmss(lx.timer ?? 300)}${lx.note ? ` — ${lx.note}` : ''}`;
  if (lx.kind === 'house') { const p = show.house?.presets?.find((x) => x.id === lx.preset); return `House → ${p?.name || 'no preset'}${lx.note ? ` — ${lx.note}` : ''}`; }
  const name = lx.note || lx.media?.name || 'no file chosen';
  return `${lx.kind === 'audio' ? 'Audio' : 'Video'}: ${name}${lx.kind === 'video' && lx.loop ? ' (loops)' : ''}`;
}
/** How the step starts and what comes after it: "auto with first cue", "GO · then auto 5 s". */
export function stepRun(prod: Production, show: ShowState, lx: LxChange) {
  const np = lxNextPiece(prod, lx);
  const starts = lx.kind === 'house' && lx.auto && np != null && lxAutoHouse(prod, np).some((x) => x.id === lx.id) ? 'auto with the next first cue' : 'GO';
  const extra: string[] = [];
  if (lx.kind === 'house') { const p = show.house?.presets?.find((x) => x.id === lx.preset); const f = lx.fade ?? p?.fade; if (f != null) extra.push(`${f} s fade`); }
  if ((lx.kind === 'audio' || lx.kind === 'video') && lx.media?.duration) extra.push(mmss(lxLen(lx)) + (lx.kind === 'video' && lx.loop ? ', looping' : ''));
  if (lx.kind === 'break') return 'a gap in the running order';
  if (lx.kind === 'wait') extra.push(`then the next goes by itself`);
  else if (lx.follow != null) extra.push(`follow: next ${lx.follow} s ${followsFromStart(lx) ? 'from when it starts' : lx.kind === 'house' ? 'after the fade' : 'after it ends'}`);
  return [starts, ...extra].join(' · ');
}

export type RoItem =
  | { t: 'gap'; kind: 'pre' | 'interval' | 'post'; text: string; mins?: number }
  | { t: 'act'; text: string; n: number }
  | { t: 'piece'; id: number; text: string; duration?: number }
  | { t: 'cue'; cue: Cue }
  | { t: 'step'; lx: LxChange }
  | { t: 'loose'; text: string }
  | { t: 'break'; lx: LxChange };

/** Everything in running order. */
export function roItems(prod: Production | null | undefined, cues: Cue[], withBreaks = false): RoItem[] {
  const out: RoItem[] = [];
  if (!prod) { cues.forEach((c) => out.push({ t: 'cue', cue: c })); return out; }
  const steps = (actId: number, after: number | null) => (prod.lx || []).filter((x) => x.actId === actId && x.after === after);
  const inPiece = new Set(prod.acts.flatMap((a) => a.tracks.map((t) => t.id)));
  const loose = cues.filter((c) => c.trackId == null || !inPiece.has(c.trackId));
  if (loose.length) { out.push({ t: 'loose', text: 'Not in a piece (runs first)' }); loose.forEach((c) => out.push({ t: 'cue', cue: c })); }
  prod.acts.forEach((a, ai) => {
    const pre = steps(a.id, null);
    if (ai === 0) { if (pre.length) out.push({ t: 'gap', kind: 'pre', text: 'Pre-show' }); }
    else out.push({ t: 'gap', kind: 'interval', text: prod.acts.length > 2 ? `Interval ${ai}` : 'Interval', mins: prod.intervals?.[a.id]?.mins ?? 20 });
    pre.forEach((x) => { if (x.kind !== 'break') out.push({ t: 'step', lx: x }); else if (withBreaks) out.push({ t: 'break', lx: x }); });
    out.push({ t: 'act', text: `ACT ${ai + 1} · ${a.name}`, n: ai + 1 });
    steps(a.id, 0).forEach((x) => { if (x.kind !== 'break') out.push({ t: 'step', lx: x }); else if (withBreaks) out.push({ t: 'break', lx: x }); });
    a.tracks.forEach((t, ti) => {
      out.push({ t: 'piece', id: t.id, text: `${ai + 1}.${ti + 1} ${t.name}`, duration: t.duration });
      cues.filter((c) => c.trackId === t.id).forEach((c) => out.push({ t: 'cue', cue: c }));
      steps(a.id, t.id).forEach((x) => { if (x.kind !== 'break') out.push({ t: 'step', lx: x }); else if (withBreaks) out.push({ t: 'break', lx: x }); });
    });
  });
  const post = steps(POST_SHOW, null);
  if (post.length) { out.push({ t: 'gap', kind: 'post', text: 'Post-show' }); post.forEach((x) => { if (x.kind !== 'break') out.push({ t: 'step', lx: x }); else if (withBreaks) out.push({ t: 'break', lx: x }); }); }
  return out;
}

/**
 * The running order as numbered lines — exactly what GO runs, one after the other, top to bottom: every step (house,
 * audio, video, wait) and every cue, in the order they're listed. A piece with no cues is a line of its own (it plays
 * its track). House changes set to go with a piece's first cue aren't lines: they go with that cue.
 */
export type RunLine = { n: number; kind: 'step'; lx: LxChange } | { n: number; kind: 'cue'; cue: Cue } | { n: number; kind: 'piece'; track: Track };
export function runList(prod: Production | null | undefined, cues: Cue[]): RunLine[] {
  const auto = new Set<number>();
  prod?.acts.forEach((a) => a.tracks.forEach((t) => lxAutoHouse(prod, t.id).forEach((x) => auto.add(x.id))));
  const out: RunLine[] = [];
  for (const it of roItems(prod, cues)) {
    if (it.t === 'cue') out.push({ n: out.length + 1, kind: 'cue', cue: it.cue });
    else if (it.t === 'step' && !auto.has(it.lx.id)) out.push({ n: out.length + 1, kind: 'step', lx: it.lx });
    else if (it.t === 'piece' && !cues.some((c) => c.trackId === it.id)) { const t = prod?.acts.flatMap((a) => a.tracks).find((x) => x.id === it.id); if (t && (t.audio || t.video)) out.push({ n: out.length + 1, kind: 'piece', track: t }); }
  }
  return out;
}

/**
 * The last line of a piece in the running order — its last cue, or its own line if it has no cues (-1: it has none).
 * A piece's Follow goes on to the line after this one, whichever of the piece's cues the show happens to be on.
 */
export function pieceLastLine(lines: RunLine[], trackId: number | null | undefined): number {
  if (trackId == null) return -1;
  const k0 = lines.findIndex((l) => (l.kind === 'cue' && l.cue.trackId === trackId) || (l.kind === 'piece' && l.track.id === trackId));
  if (k0 < 0) return -1;
  let k1 = k0;
  while (k1 + 1 < lines.length) { const n = lines[k1 + 1]; if (n.kind === 'cue' && n.cue.trackId === trackId) k1++; else break; }
  return k1;
}
/** The line a Follow goes on to: the one after the line that set it (`from`) — or after where the show has got to, if that's further on. */
export const followTarget = (pos: number, from: number) => Math.max(pos, from) + 1;

/** Something coming up (or running) on the tracker: when it starts (Date.now() ms), how long it lasts, what it is. */
export type ProjItem = { /** The run line it is (for the first line of a piece: that line). */ k?: number; trackId?: number; start: number; len: number; delay?: number; kind: string; label: string; color: string; up?: boolean; wave?: number[] | null; running?: boolean; /** A looping video: it keeps going round past its length. */ loop?: boolean };
/**
 * Work out the chain of things that will go by themselves from where the show is: the next automatic GO, then each
 * line after it that follows on, with when each starts and how long it lasts (a house fade, a wait, an audio file,
 * a whole piece). Stops at the first line that waits for GO.
 */
export function projectChain(show: ShowState, prod: Production | null | undefined, lines: RunLine[], pos: number, firstStart: number | null, running?: { lx: LxChange; at: number; len: number } | null): ProjItem[] {
  const out: ProjItem[] = [];
  const presetFade = (lx: LxChange) => lx.fade ?? show.house?.presets?.find((p) => p.id === lx.preset)?.fade ?? 0;
  const houseUp = (lx: LxChange) => { const pr = show.house?.presets?.find((p) => p.id === lx.preset), zones = show.house?.zones || []; if (!pr || !zones.length) return true; const to = zones.reduce((n, z) => n + (pr.levels[z.id] ?? 0), 0) / zones.length, from = zones.reduce((n, z) => n + z.level, 0) / zones.length; return to >= from; };
  const stepItem = (lx: LxChange, start: number, running = false): ProjItem => {
    const col = roColor(show, lx.kind);
    if (lx.kind === 'house') { const up = houseUp(lx); const pr = show.house?.presets?.find((p) => p.id === lx.preset); return { start, len: presetFade(lx), kind: 'house', label: `House ${up ? 'up' : 'down'} · ${pr?.name || ''}`, color: col, up, running }; }
    if (lx.kind === 'wait') return { start, len: lx.wait ?? 10, kind: 'wait', label: `Wait ${lx.wait ?? 10} s`, color: '#ef4444', running };
    if (lx.kind === 'spotify') return { start, len: spotifySecs(lx), kind: 'spotify', label: stepLabel(show, lx), color: col, running };
    if (lx.kind === 'fade') return { start, len: fadeSecs(lx), kind: 'fade', label: stepLabel(show, lx), color: col, running };
    if (lx.kind === 'mixer') return { start, len: fadeSecs(lx), kind: 'mixer', label: stepLabel(show, lx), color: col, running };
    if (lx.kind === 'timer') { const len = timerSecs(lx, start); return { start, len, kind: 'timer', label: `Timer ${lx.timerUntil ? `→ ${lx.timerUntil}` : mmss(len)}${lx.note ? ' · ' + lx.note : ''}`, color: col, running }; }
    // An audio / video file: its sound's waveform goes on the tracker, like a piece's.
    return { start, len: lxLen(lx), kind: lx.kind, label: lx.note || lx.media?.name || lx.kind, color: col, running, wave: lx.media ? stepPeaks.get(lx.media.mediaId) || null : null, ...(lx.kind === 'video' && lx.loop ? { loop: true } : {}) };
  };
  if (running) out.push(stepItem(running.lx, running.at, true));
  if (firstStart == null) return out;
  let s = firstStart, k = pos + 1;
  for (let guard = 0; guard < 8 && k < lines.length; guard++) {
    const ln = lines[k];
    let after: number | null = null;
    const prev = lines[k - 1];
    if (ln.kind === 'cue' && prev?.kind === 'cue' && prev.cue.trackId === ln.cue.trackId) {
      // The next cue in the piece that's running, chained by follows: its own delay, then its fade. The follow after
      // it counts from its start (after its delay) or from when its fade finishes, so every delay adds up in time.
      const c = ln.cue, d = c.delay || 0;
      out.push({ k, trackId: c.trackId ?? undefined, start: s, delay: d, len: c.fade || 0, kind: 'cue', label: `Q${c.number}${c.name ? ' ' + c.name : ''}${d ? ` · ${d} s delay` : ''}`, color: '#60a5fa' });
      after = c.follow == null ? null : d + (c.followStart ? 0 : c.fade || 0) + c.follow;
      k++;
    } else if (ln.kind === 'step') {
      const lx = ln.lx; out.push({ ...stepItem(lx, s), k });
      after = lx.kind === 'wait' ? lx.wait ?? 10 : lx.follow == null ? null : followsFromStart(lx) ? lx.follow : lx.kind === 'timer' ? timerSecs(lx, s) + lx.follow : lx.kind === 'spotify' ? spotifySecs(lx) + lx.follow : (lx.kind === 'fade' || lx.kind === 'mixer') ? fadeSecs(lx) + lx.follow : lx.kind === 'house' ? lx.follow + presetFade(lx) : (lx.kind === 'audio' || lx.kind === 'video') ? (lxLen(lx)) + lx.follow : lx.follow;
      k++;
    } else {
      // A piece (from its first cue, or a piece with no cues): its whole track, then its own follow when it ends.
      const tid = ln.kind === 'cue' ? ln.cue.trackId : ln.track.id;
      const t = prod?.acts.flatMap((a) => a.tracks).find((x) => x.id === tid);
      const len = t ? Math.max(0, (t.trimEnd || t.duration || 0) - (t.trimStart || 0)) : 0;
      out.push({ k, trackId: tid ?? undefined, start: s, len, kind: 'piece', label: t?.name || 'Piece', color: '#8fd14f', wave: t?.peaks || null });
      after = t?.autoNext != null ? (t.autoNextStart ? 0 : len) + t.autoNext : null;
      while (k < lines.length && lines[k].kind === 'cue' && (lines[k] as Extract<RunLine, { kind: 'cue' }>).cue.trackId === tid) k++;
      if (ln.kind === 'piece') k++;
    }
    if (after == null) break;
    s += after * 1000;
  }
  return out;
}

/**
 * The whole show as one timeline, for skipping back and forth across lines: what has run (at the times it really
 * ran), what is running, and what will follow on by itself (worked out from every follow, delay, wait, fade and
 * file length, as `projectChain`). A piece is one stretch from its first cue to the end of its track — its cues are
 * on its own timeline. Sorted by start (Date.now() ms).
 */
export function showTimeline(show: ShowState, prod: Production | null | undefined, lines: RunLine[], pos: number, ranAt: Record<number, number>, firstStart: number | null, piece: { id: number; at: number } | null): ProjItem[] {
  const out: ProjItem[] = [];
  const trackOf = (id: number | null | undefined) => (id == null ? undefined : prod?.acts.flatMap((a) => a.tracks).find((x) => x.id === id));
  const firstLine = (tid: number) => lines.findIndex((l) => (l.kind === 'cue' && l.cue.trackId === tid) || (l.kind === 'piece' && l.track.id === tid));
  const seen = new Set<number>();
  for (let j = 0; j <= pos && j < lines.length; j++) {
    const ln = lines[j];
    if (ln.kind === 'step') { if (ranAt[j] != null) out.push({ ...projectChain(show, prod, [ln], -1, ranAt[j])[0], k: j, start: ranAt[j] }); continue; }
    const tid = ln.kind === 'cue' ? ln.cue.trackId : ln.track.id;
    if (tid == null || seen.has(tid)) continue;
    const at = piece && piece.id === tid ? piece.at : ranAt[firstLine(tid)] ?? ranAt[j];
    if (at == null) continue;
    seen.add(tid);
    const t = trackOf(tid), len = t ? Math.max(0, (t.trimEnd || t.duration || 0) - (t.trimStart || 0)) : 0;
    out.push({ k: firstLine(tid), trackId: tid, start: at, len, kind: 'piece', label: t?.name || 'Piece', color: '#8fd14f', wave: t?.peaks || null });
  }
  // The piece that's playing is on the timeline even while the show's place is just before its first cue.
  if (piece && !seen.has(piece.id)) { const t = trackOf(piece.id), k = firstLine(piece.id); if (t && k >= 0) { seen.add(piece.id); out.push({ k, trackId: piece.id, start: piece.at, len: Math.max(0, (t.trimEnd || t.duration || 0) - (t.trimStart || 0)), kind: 'piece', label: t.name, color: '#8fd14f', wave: t.peaks || null }); } }
  const curTrack = (() => { const c = lines[pos]; return c ? (c.kind === 'cue' ? c.cue.trackId : c.kind === 'piece' ? c.track.id : null) : null; })();
  for (const it of projectChain(show, prod, lines, pos, firstStart)) {
    if (it.k == null || it.k <= pos) continue;
    if (it.trackId != null && (it.trackId === curTrack || seen.has(it.trackId))) continue; // inside a piece already on the timeline
    out.push(it);
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Is this piece or file still playing at `target` (Date.now() ms) on the show's timeline? Until its length runs out —
 * or, for a looping video, until the next piece or video after it takes the screen.
 */
export function playsAt(tl: ProjItem[], x: ProjItem, target: number): boolean {
  if ((x.kind !== 'piece' && x.kind !== 'audio' && x.kind !== 'video') || x.start > target) return false;
  if (target < x.start + x.len * 1000) return true;
  return !!x.loop && !tl.some((y) => y !== x && (y.kind === 'piece' || y.kind === 'video') && y.start > x.start && y.start <= target);
}
/** How far into its file something on the show's timeline is at `target`, in seconds (a looping video goes round). */
export function offsetAt(x: ProjItem, target: number): number {
  const off = Math.max(0, (target - x.start) / 1000);
  return x.loop && x.len > 0 ? off % x.len : off;
}

/** When each row of the running order goes, on the clock: what has run (when it really ran) and, from there on, the
 *  estimate — every follow, delay, wait, fade, file and track length, and interval added up; a line that waits for
 *  GO is guessed to go as soon as the one before it finishes. Keyed by row: `lx<id>` for a step, `p<id>` for a piece. */
/** A set time of day ("19:30") as a time today (Date.now() ms), or null. */
export function clockAt(hhmm: string | undefined | null, now = Date.now()): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || ''); if (!m) return null;
  const d = new Date(now); d.setHours(Number(m[1]), Number(m[2]), 0, 0); return d.getTime();
}
export function rowTimes(show: ShowState, prod: Production | null | undefined, lines: RunLine[], pos: number, ranAt: Record<number, number>, now: number, piece: { id: number; at: number } | null): { rows: Map<string, { at: number; est: boolean; len: number; fixed?: string }>; end: number | null } {
  const rows = new Map<string, { at: number; est: boolean; len: number; fixed?: string }>();
  if (!prod) return { rows, end: null };
  const presetFade = (lx: LxChange) => lx.fade ?? show.house?.presets?.find((p) => p.id === lx.preset)?.fade ?? 0;
  const trackOf = (id: number | null | undefined) => (id == null ? undefined : prod.acts.flatMap((a) => a.tracks).find((x) => x.id === id));
  const actOfTrack = (id: number) => prod.acts.findIndex((a) => a.tracks.some((t) => t.id === id));
  let cursor: number | null = null, lastAct = -2;
  for (let k = 0; k < lines.length; k++) {
    const ln = lines[k];
    let key: string, len: number, after: number, act: number, fixed: string | undefined;
    let k1 = k;
    if (ln.kind === 'step') {
      const lx = ln.lx; key = `lx${lx.id}`; fixed = lx.at;
      len = lx.kind === 'wait' ? lx.wait ?? 10 : lx.kind === 'house' ? presetFade(lx) : lx.kind === 'timer' ? -1 : lx.kind === 'spotify' ? spotifySecs(lx) : (lx.kind === 'fade' || lx.kind === 'mixer') ? fadeSecs(lx) : lxLen(lx);
      after = lx.kind === 'wait' ? lx.wait ?? 10 : lx.follow == null ? len : followsFromStart(lx) ? lx.follow : len + lx.follow;
      act = lx.actId === POST_SHOW ? prod.acts.length : prod.acts.findIndex((a) => a.id === lx.actId);
    } else {
      const tid = ln.kind === 'cue' ? ln.cue.trackId : ln.track.id; if (tid == null) continue;
      while (k1 + 1 < lines.length && lines[k1 + 1].kind === 'cue' && (lines[k1 + 1] as Extract<RunLine, { kind: 'cue' }>).cue.trackId === tid) k1++;
      const t = trackOf(tid); key = `p${tid}`; fixed = t?.at;
      len = t ? Math.max(0, (t.trimEnd || t.duration || 0) - (t.trimStart || 0)) : 0;
      after = t?.autoNext != null ? (t.autoNextStart ? t.autoNext : len + t.autoNext) : len;
      act = actOfTrack(tid);
    }
    let at: number, est: boolean;
    const ran = k <= pos ? (piece && key === `p${piece.id}` ? piece.at : ranAt[k]) : undefined;
    if (ran != null) { at = ran; est = false; }
    else {
      at = Math.max(cursor ?? now, now); est = true;
      // An interval before this act: its length too.
      if (act !== lastAct && act > 0) { const iv = prod.intervals?.[prod.acts[act]?.id]; if (iv?.mins) at += iv.mins * 60000; }
    }
    // A set time: it's planned for then (never before), and everything after it counts on from there.
    const set = est ? clockAt(fixed, now) : null; if (set != null && set > at) at = set;
    lastAct = act;
    if (len < 0 && ln.kind === 'step') { len = timerSecs(ln.lx, at); after = ln.lx.follow == null ? len : ln.lx.followEnd === false ? ln.lx.follow : len + ln.lx.follow; } // a timer: its length from when it starts
    rows.set(key, { at, est, len, fixed });
    cursor = at + after * 1000;
    k = k1;
  }
  return { rows, end: cursor };
}
