import { useEffect, useState } from 'react';
import { tracker } from './tracking';
import type { Person, TrackedGroup } from './tracking';
import type { FollowSpot, ShowState, TrackingSetup } from './types';

/**
 * Where each clicked calibration point is on stage: the four corners (as set — the stage deck, or tape marks), then,
 * for a finer fit, front centre, back centre, stage-right middle, stage-left middle and centre stage (worked out
 * from the corners).
 */
export function calibrationStage(t: TrackingSetup): [number, number][] {
  const [a, b, c, d] = t.stage;
  const mid = (p: [number, number], q: [number, number]): [number, number] => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  return [a, b, c, d, mid(a, b), mid(c, d), mid(a, d), mid(b, c), mid(mid(a, b), mid(c, d))].slice(0, Math.max(4, t.img?.length || 4));
}
export const calibrationNames = ['Downstage right corner (SR, front-left in the picture)', 'Downstage left corner (SL, front-right in the picture)', 'Upstage left corner (SL, back-right in the picture)', 'Upstage right corner (SR, back-left in the picture)', 'Front centre (middle of the front edge)', 'Back centre (middle of the back edge)', 'Stage-right middle (middle of the left-hand edge in the picture)', 'Stage-left middle (middle of the right-hand edge in the picture)', 'Centre stage'];

/**
 * Calibration corners that are just the stage's corners (not typed-in tape marks): a rectangle centred across,
 * from the front edge back. When the stage's size changes these must follow — otherwise every tracked position
 * (and every follow light) is squeezed or stretched by the difference.
 */
export function stageCornersStale(show: ShowState): TrackingSetup['stage'] | null {
  const t = show.tracking; if (!t || t.stageCustom) return null;
  const s = t.stage; if (!s || s.length !== 4) return null;
  const a = Math.abs(s[1][0]), d = -s[2][1];
  const isRect = s[0][0] === -a && s[0][1] === 0 && s[1][1] === 0 && s[2][0] === a && s[3][0] === -a && s[3][1] === -d;
  if (!isRect) return null;
  const { width: W, depth: D } = show.stage;
  if (Math.abs(a * 2 - W) < 1e-6 && Math.abs(d - D) < 1e-6) return null;
  return [[-W / 2, 0], [W / 2, 0], [W / 2, -D], [-W / 2, -D]];
}

export const defaultTracking = (show: ShowState): TrackingSetup => {
  const { width: W, depth: D } = show.stage;
  // Corners in the order they're clicked: downstage right, downstage left, upstage left, upstage right
  // (stage right = the left of the camera picture when it faces the stage).
  return { img: null, stage: [[-W / 2, 0], [W / 2, 0], [W / 2, -D], [-W / 2, -D]], spots: [], aimHeight: 1.4 };
};

/**
 * Where each follow-spot fixture should point, from the people the camera can see.
 * auto: the spot's lights are shared out across everyone, left to right · person: one person by number ·
 * centre: the middle of everyone on stage. Someone who disappears is held where they were last seen.
 */
export function followTargets(show: ShowState, people: Person[], last: Map<number, { x: number; y: number; z: number }>, groups: TrackedGroup[] = []) {
  const t = show.tracking;
  const out = new Map<number, { x: number; y: number; z: number }>();
  if (!t) return out;
  const onStage = people.filter((p) => p.x != null && p.z != null).sort((a, b) => a.x! - b.x!);
  for (const spot of t.spots) {
    if (!spot.enabled) continue;
    const fx = spot.fixtureIds.map((id) => show.fixtures.find((f) => f.id === id)).filter((f) => f?.position).sort((a, b) => a!.position!.x - b!.position!.x);
    fx.forEach((f, i) => {
      let p: Person | undefined;
      // Always the feet: where someone stands is the one point that's sure (hands and heads swing about).
      const part = 'feet' as const;
      const grp = spot.mode === 'group' ? groups.find((g) => g.id === spot.groupId) : undefined;
      const inGroup = grp ? onStage.filter((q) => grp.members.includes(q.id)) : [];
      if (spot.mode === 'person') p = onStage.find((q) => q.id === spot.personId);
      else if (spot.mode === 'auto' && onStage.length) p = onStage[Math.min(onStage.length - 1, Math.floor((i * onStage.length) / Math.max(1, fx.length)))];
      else if (grp && spot.spread !== false && fx.length > 1 && inGroup.length) p = inGroup[Math.min(inGroup.length - 1, Math.floor((i * inGroup.length) / fx.length))];
      // Hidden, but their place in the formation is clear: stay on that place.
      const ghost = spot.mode === 'person' && !p ? tracker.ghosts.find((g) => g.id === spot.personId) : undefined;
      let target = p ? p.stage[part] || null : null;
      if (grp && !p) target = grp.stage[part] || (grp.stage.body ? { ...grp.stage.body, y: 0.1 } : null);
      if (ghost) target = { x: ghost.x, y: 0.1, z: ghost.z };
      if (spot.mode === 'centre' && onStage.length) {
        const pts = onStage.map((q) => q.stage[part]).filter(Boolean) as { x: number; y: number; z: number }[];
        if (pts.length) target = { x: pts.reduce((s, q) => s + q.x, 0) / pts.length, y: pts.reduce((s, q) => s + q.y, 0) / pts.length, z: pts.reduce((s, q) => s + q.z, 0) / pts.length };
      }
      const held = target || last.get(f!.id);
      if (held) out.set(f!.id, held);
    });
  }
  return out;
}

/**
 * The quick way: put these lights on a person (or everyone) — used from Control. The lights leave any other
 * follow spot they were in; an existing spot with exactly these lights is reused.
 */
export function followWith(t: TrackingSetup, fixtureIds: number[], target: { mode: FollowSpot['mode']; personId?: number | null; groupId?: number | null; part?: FollowSpot['part'] }, groupName = ''): TrackingSetup {
  const key = [...fixtureIds].sort((a, b) => a - b).join(',');
  const same = t.spots.find((s) => [...s.fixtureIds].sort((a, b) => a - b).join(',') === key);
  const spots = t.spots
    .map((s) => (s === same ? s : { ...s, fixtureIds: s.fixtureIds.filter((id) => !fixtureIds.includes(id)) }))
    .filter((s) => s.fixtureIds.length);
  const label = target.mode === 'person' ? `Follow #${target.personId}` : target.mode === 'auto' ? 'Follow everyone' : target.mode === 'group' ? `Follow ${groupName || 'group'}` : 'Follow the middle';
  if (same) return { ...t, spots: spots.map((s) => (s.id === same.id ? { ...s, ...target, enabled: true, name: label } : s)) };
  return { ...t, spots: [...spots, { id: Date.now(), name: label, fixtureIds, enabled: true, ...target, part: 'feet' }] };
}

/** Stop these lights following anyone. */
export function stopFollowing(t: TrackingSetup, fixtureIds: number[]): TrackingSetup {
  return { ...t, spots: t.spots.map((s) => ({ ...s, fixtureIds: s.fixtureIds.filter((id) => !fixtureIds.includes(id)) })).filter((s) => s.fixtureIds.length) };
}


/** Re-renders only when who is being tracked changes (not on every frame). */
export function usePeopleIds() {
  const key = () => `${tracker.running ? 1 : 0}|${tracker.people.map((p) => p.id).join(',')}`;
  const [k, setK] = useState(key);
  useEffect(() => tracker.subscribe(() => setK((old) => { const n = key(); return n === old ? old : n; })), []);
  const [run, ids] = k.split('|');
  return { running: run === '1', ids: ids ? ids.split(',').map(Number) : [] };
}

/** Re-renders only when the tracked groups change (added, renamed, removed). */
export function useTrackedGroups() {
  const key = () => JSON.stringify(tracker.groups.map((g) => [g.id, g.name, g.color]));
  const [k, setK] = useState(key);
  useEffect(() => tracker.subscribe(() => setK((old) => { const n = key(); return n === old ? old : n; })), []);
  return JSON.parse(k) as [number, string, string][];
}

/** Which people the follow spots need body detail for (read every frame). */
export function followedPeople(show: ShowState) {
  const ids = new Set<number>();
  for (const s of show.tracking?.spots || []) {
    if (!s.enabled) continue;
    if (s.mode === 'person' && s.personId != null) ids.add(s.personId);
    if (s.mode === 'group') tracker.groups.find((g) => g.id === s.groupId)?.members.forEach((m) => ids.add(m));
  }
  return ids;
}

/** A short description of who's being followed: "4 lights → #3 head · 2 → Group A" (or "No tracking"). */
export function followSummary(spots: FollowSpot[] | undefined, groupName: (id: number) => string = (id) => `group ${id}`) {
  const on = (spots || []).filter((s) => s.enabled && s.fixtureIds.length);
  if (!on.length) return 'No tracking';
  const part = (s: FollowSpot) => (s.part && s.part !== 'body' ? ` ${({ head: 'head', leftHand: 'L hand', rightHand: 'R hand', feet: 'feet' } as Record<string, string>)[s.part]}` : '');
  return on.map((s, i) => {
    const who = s.mode === 'person' ? `#${s.personId}` : s.mode === 'group' ? groupName(s.groupId ?? 0) : s.mode === 'auto' ? 'everyone' : 'middle';
    return `${s.fixtureIds.length}${i === 0 ? (s.fixtureIds.length === 1 ? ' light' : ' lights') : ''} → ${who}${part(s)}`;
  }).join(' · ');
}
