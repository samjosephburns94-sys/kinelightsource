import type { Act, Cue, Production, ShowState, Track } from './types';

// Shows → acts → songs → cues. A song is a Track: it always has its own cues and can also have
// audio / video and a timeline. Cues not filed under a song run first.

/** Shows saved before acts existed kept their tracks on the show; put them in an "Act 1". */
export function normaliseProduction(p: Production): Production {
  if (p.acts) return p.tracks ? { ...p, tracks: undefined } : p;
  return { id: p.id, name: p.name, acts: [{ id: p.id + 1, name: 'Act 1', tracks: p.tracks || [] }] };
}

export function activeProduction(show: ShowState): Production | null {
  const list = show.productions || [];
  return list.find((p) => p.id === show.activeProduction) || list[0] || null;
}

export function allTracks(show: ShowState): Track[] {
  return (show.productions || []).flatMap((p) => p.acts.flatMap((a) => a.tracks));
}

export function findTrack(show: ShowState, id: number | null | undefined): Track | null {
  if (id == null) return null;
  return allTracks(show).find((t) => t.id === id) || null;
}

/** Where a song sits: its act and running position in the active show. */
export function songIndex(show: ShowState): Map<number, { act: Act; actIndex: number; songIndex: number; position: number }> {
  const map = new Map<number, { act: Act; actIndex: number; songIndex: number; position: number }>();
  const p = activeProduction(show);
  let position = 0;
  p?.acts.forEach((act, actIndex) => act.tracks.forEach((t, songIndex) => map.set(t.id, { act, actIndex, songIndex, position: position++ })));
  return map;
}

/**
 * Cues in the order GO runs them: loose cues first, then act by act, song by song, by cue number.
 * Cues filed under a song from another show are left out.
 */
export function orderedCues(show: ShowState): Cue[] {
  const idx = songIndex(show);
  const known = new Set(allTracks(show).map((t) => t.id));
  const mine = (show.cues || []).filter((c) => c.showId === show.activeShow);
  const rank = (c: Cue) => (c.trackId != null && idx.has(c.trackId) ? idx.get(c.trackId)!.position : -1);
  return mine
    .filter((c) => c.trackId == null || !known.has(c.trackId) || idx.has(c.trackId))
    .sort((a, b) => rank(a) - rank(b) || a.number - b.number);
}

export function mapTracks(show: ShowState, fn: (t: Track) => Track): ShowState {
  return { ...show, productions: (show.productions || []).map((p) => ({ ...p, acts: p.acts.map((a) => ({ ...a, tracks: a.tracks.map(fn) })) })) };
}

export function mapProduction(show: ShowState, id: number, fn: (p: Production) => Production): ShowState {
  return { ...show, productions: (show.productions || []).map((p) => (p.id === id ? fn(p) : p)) };
}

export function newSong(name: string): Track {
  return { id: Date.now() + Math.floor(Math.random() * 1000), name, audio: null, video: null, fps: 25, duration: 0, events: [], useTempo: true, autoplay: true };
}

export function cueLabel(c: Cue | undefined | null, show: ShowState): string {
  if (!c) return '—';
  const song = findTrack(show, c.trackId);
  return `${song ? song.name + ' · ' : ''}Q${c.number}${c.name ? ' ' + c.name : ''}`;
}

/**
 * Keep the running order consistent after pieces are moved, renamed, re-ordered or deleted, so GO always knows what
 * comes next:
 * - a cue belongs to the piece whose timeline it sits on (copying events or re-using a piece can leave a cue filed
 *   under the piece it was first recorded in, e.g. a song that used to open Act 1);
 * - a step after a piece belongs to that piece's act (it follows the piece when the piece moves to another act);
 * - a step after a piece that no longer exists moves to the gap before its act, so it's never lost or hidden.
 * Returns the repaired show, or null when nothing needed changing.
 */
export function repairRunningOrder(show: ShowState): ShowState | null {
  let changed = false;
  // Cues: the piece whose timeline they're on (only when exactly one piece has them).
  const onTrack = new Map<number, Set<number>>();
  for (const t of allTracks(show)) for (const e of t.events || []) if (e.kind === 'cue' && e.ref != null) { const set = onTrack.get(e.ref) || new Set<number>(); set.add(t.id); onTrack.set(e.ref, set); }
  const cues = (show.cues || []).map((c) => {
    const where = onTrack.get(c.id); if (!where || where.size !== 1) return c;
    const tid = [...where][0]; if (c.trackId === tid) return c;
    changed = true; return { ...c, trackId: tid };
  });
  const productions = (show.productions || []).map((p) => {
    if (!p.lx?.length) return p;
    const actOf = new Map<number, number>(); p.acts.forEach((a) => a.tracks.forEach((t) => actOf.set(t.id, a.id)));
    const acts = new Set(p.acts.map((a) => a.id));
    let pc = false;
    const lx = p.lx.map((x) => {
      if (x.after != null && x.after !== 0) {
        const a = actOf.get(x.after);
        if (a != null && a !== x.actId) { pc = true; return { ...x, actId: a }; }
        if (a == null) { pc = true; return { ...x, after: null, actId: acts.has(x.actId) ? x.actId : p.acts[0]?.id ?? x.actId }; }
      } else if (x.actId !== -1 && !acts.has(x.actId) && p.acts.length) { pc = true; return { ...x, actId: p.acts[0].id }; }
      return x;
    });
    if (!pc) return p; changed = true; return { ...p, lx };
  });
  return changed ? { ...show, cues, productions } : null;
}