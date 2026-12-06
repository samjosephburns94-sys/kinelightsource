/**
 * Cue numbers. Numbers count within a piece, are whole numbers, and are never shared: a new cue that goes in between
 * two others takes the next number and the cues after it move up one. GO runs a piece's cues by number, so numbers
 * are only ever handed out in a way that keeps the cues in the order they already run in.
 */
import { activeProduction, orderedCues } from './acts';
import { runList } from './runningOrder';
import type { Cue, ShowState } from './types';

/** A piece's cues in the order GO runs them (cues sharing a number keep the order they were made in). */
export function pieceCues(cues: Cue[], showId: number, trackId: number | null): Cue[] {
  return cues.filter((c) => c.showId === showId && (c.trackId ?? null) === trackId).sort((a, b) => a.number - b.number);
}

/**
 * Numbers for `count` new cues going in straight after cue `afterId` (null = before the piece's first cue,
 * undefined = at the end), and the new numbers of the cues after them that have to move up to make room.
 */
export function insertNumbers(cues: Cue[], showId: number, trackId: number | null, afterId: number | null | undefined, count = 1): { numbers: number[]; bumps: Map<number, number> } {
  const list = pieceCues(cues, showId, trackId);
  let at = afterId === undefined ? list.length : afterId === null ? 0 : list.findIndex((c) => c.id === afterId) + 1;
  if (afterId != null && at === 0) at = list.length;
  let last = at > 0 ? Math.max(0, Math.floor(list[at - 1].number)) : 0;
  const numbers = Array.from({ length: count }, () => ++last);
  const bumps = new Map<number, number>();
  for (let i = at; i < list.length; i++) { if (list[i].number > last) break; last += 1; bumps.set(list[i].id, last); }
  return { numbers, bumps };
}

/** A cue typed onto number `n`: it takes that number, and a cue already there (and any after it, as far as needed) moves up. */
export function moveToNumber(cues: Cue[], cue: Cue, n: number): Map<number, number> {
  const to = new Map<number, number>([[cue.id, n]]);
  const list = pieceCues(cues, cue.showId, cue.trackId ?? null).filter((c) => c.id !== cue.id);
  let last = n;
  for (const c of list) { if (c.number < n) continue; if (c.number > last) break; last += 1; to.set(c.id, last); }
  return to;
}

export const withNumbers = (cues: Cue[], to: Map<number, number>): Cue[] => (to.size ? cues.map((c) => (to.has(c.id) && to.get(c.id) !== c.number ? { ...c, number: to.get(c.id)! } : c)) : cues);

/** How many cues share a number with another cue in their piece, or have a point number. */
export function clashCount(show: ShowState, trackId?: number | null): number {
  return renumberPlan(show, 'clashes', trackId).length;
}

export type RenumberMode = 'lines' | 'pieces' | 'clashes';
export type RenumberChange = { id: number; trackId: number | null; from: number; to: number; name: string };

/**
 * What a renumber would change, in running order. The order the cues run in never changes: every mode hands out
 * numbers that go up through each piece in the order its cues already run.
 * - 'lines': each cue gets the number of its line in the running order.
 * - 'pieces': 1, 2, 3… in each piece.
 * - 'clashes': only cues that share a number (or have a point number) move, to the next whole number; cues after
 *   them move up only when they have to.
 * `trackId` limits it to one piece (null = the cues not in a piece); leave it out for the whole show.
 */
export function renumberPlan(show: ShowState, mode: RenumberMode, trackId?: number | null): RenumberChange[] {
  const ordered = orderedCues(show);
  const lineOf = new Map<number, number>();
  if (mode === 'lines') for (const l of runList(activeProduction(show), ordered)) if (l.kind === 'cue') lineOf.set(l.cue.id, l.n);
  const last = new Map<number | null, number>();
  const out: RenumberChange[] = [];
  for (const c of ordered) {
    const piece = c.trackId ?? null, prev = last.get(piece) ?? 0;
    let to: number;
    if (mode === 'lines') to = lineOf.get(c.id) ?? prev + 1;
    else if (mode === 'pieces') to = prev + 1;
    else to = Number.isInteger(c.number) && c.number > prev ? c.number : Math.floor(prev) + 1;
    last.set(piece, to);
    if (trackId !== undefined && piece !== trackId) continue;
    if (to !== c.number) out.push({ id: c.id, trackId: piece, from: c.number, to, name: c.name });
  }
  return out;
}

export function applyRenumber(show: ShowState, plan: RenumberChange[]): ShowState {
  return { ...show, cues: withNumbers(show.cues || [], new Map(plan.map((p) => [p.id, p.to]))) };
}
