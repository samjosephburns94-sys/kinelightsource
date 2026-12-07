'use client';
/**
 * Recording a MIDI controller onto a piece's timeline (REC on, the track playing): every mapped control you use is
 * written on the MIDI lane where you used it, so the piece does it again the same way every time.
 *
 *  - A fader or dial: one event per move, holding the whole curve (time from its start → level 0..1). It's written
 *    when you stop moving it (0.6 s still). Recording over the same control again replaces what was there for that
 *    stretch (punch in), so a move can be redone until it's right.
 *  - A button: one event, as long as it was held (a flash lasts as long as you held it).
 *
 * While you move a control, anything already on the lane for that same control is held off, so it doesn't fight you.
 */
import type { Kinelight } from './context';
import type { MidiTarget } from './midi';
import { player } from './player';
import type { TimelineEvent } from './types';
import { simplify } from './midiCurve';
export { curveAt } from './midiCurve';

type Move = { target: MidiTarget; name: string; start: number; pts: [number, number][]; timer: number };
const moves = new Map<string, Move>();
const presses = new Map<string, { target: MidiTarget; name: string; start: number }>();
const keyOf = (t: MidiTarget) => JSON.stringify(t);
/** Controls being moved by hand right now (their recorded events wait). */
export const midiTouching = (t: unknown) => moves.has(JSON.stringify(t)) || presses.has(JSON.stringify(t));

const canRecord = () => player.recording && player.playing && !!player.track && player.track.id > 0 && !!player.actions;
const round = (n: number, d: number) => Math.round(n * d) / d;

/** Write one event, taking out what was recorded for the same control over the same stretch. */
function write(target: MidiTarget, start: number, extra: Partial<TimelineEvent>) {
  const tr = player.track, a = player.actions;
  if (!tr || !a) return;
  const k = keyOf(target), end = start + (extra.duration || 0);
  const ev: TimelineEvent = { id: Date.now() + Math.floor(Math.random() * 1000), time: round(Math.max(0, start), 100), kind: 'midi', ...extra };
  a.edit(tr.id, (list) => [...list.filter((e) => !(e.kind === 'midi' && e.midi && keyOf(e.midi.target as MidiTarget) === k && e.time <= end + 0.05 && e.time + (e.duration || 0) >= start - 0.05)), ev]);
}

function finishMove(k: string) {
  const m = moves.get(k); if (!m) return;
  window.clearTimeout(m.timer); moves.delete(k);
  if (!m.pts.length) return;
  const dur = m.pts.at(-1)![0];
  // Points that add nothing (on a straight line between their neighbours) are left out: same move, easier to edit.
  write(m.target, m.start, { duration: Math.max(0.05, dur), midi: { target: m.target, name: m.name, pts: simplify(m.pts, 0.004) } });
}

/**
 * Controls that aren't written on the MIDI lane: the show's own transport and recording (GO and cues already go on the
 * Cues lane, blackout on the Blackout lane), selection and screens, and pyro arming and firing (pyro goes on its own
 * lane, where it only fires if armed).
 */
const NOT_RECORDED = new Set(['go', 'back', 'cue', 'blackout', 'recordCue', 'updateCue', 'recordLook', 'clear', 'release', 'highlight', 'groupSelect', 'standbyUp', 'standbyDown', 'trackPlay', 'trackPause', 'trackPlayPause', 'trackStart', 'showPause', 'panic', 'lightsBack', 'panel', 'tap', 'pyroArm', 'pyroDevice', 'pyroFire']);
export const recordable = (t: { t: string }) => !NOT_RECORDED.has(t.t);

/** Called for every mapped control the operator uses (not for the timeline playing it back). */
export function captureMidi(L: Kinelight, target: MidiTarget, value: number, edge: 'press' | 'release' | null, name: (L: Kinelight, t: MidiTarget) => string) {
  if (!recordable(target)) return;
  const k = keyOf(target);
  if (edge === 'release') {
    const p = presses.get(k); if (!p) return;
    presses.delete(k);
    if (!canRecord()) return;
    write(p.target, p.start, { duration: round(Math.max(0.1, player.time - p.start), 100), midi: { target: p.target, name: p.name, press: true } });
    return;
  }
  if (!canRecord()) return;
  if (edge === 'press') { presses.set(k, { target, name: name(L, target), start: player.time }); return; }
  // A fader or dial.
  let m = moves.get(k);
  if (m && player.time < m.start + (m.pts.at(-1)?.[0] ?? 0) - 0.5) { finishMove(k); m = undefined; } // the track jumped back
  if (!m) { m = { target, name: name(L, target), start: player.time, pts: [], timer: 0 }; moves.set(k, m); }
  const dt = round(Math.max(0, player.time - m.start), 100), v = round(Math.max(0, Math.min(1, value)), 1000);
  const last = m.pts.at(-1);
  if (last && dt - last[0] < 0.03) m.pts[m.pts.length - 1] = [last[0], v]; else m.pts.push([dt, v]);
  window.clearTimeout(m.timer);
  m.timer = window.setTimeout(() => finishMove(k), 600);
}

/** REC went off or the track stopped: write whatever is still being moved or held. */
export function flushMidiRec() {
  for (const k of [...moves.keys()]) finishMove(k);
  for (const [k, p] of [...presses]) { presses.delete(k); if (player.track && player.actions) write(p.target, p.start, { duration: round(Math.max(0.1, player.time - p.start), 100), midi: { target: p.target, name: p.name, press: true } }); }
}

// REC switched off or the track stopped while a control is still moving / held: write it there and then.
if (typeof window !== 'undefined') player.subscribe(() => { if ((moves.size || presses.size) && (!player.recording || !player.playing)) flushMidiRec(); });

/** Replaying recorded MIDI: set by the MIDI hook (it has the show), used by the player. */
let replayer: ((t: MidiTarget, v: number, edge: 'press' | 'release' | null) => void) | null = null;
export const setMidiReplayer = (f: typeof replayer) => { replayer = f; };
export const replayMidi = (t: unknown, v: number, edge: 'press' | 'release' | null) => { if (!midiTouching(t)) replayer?.(t as MidiTarget, v, edge); };
