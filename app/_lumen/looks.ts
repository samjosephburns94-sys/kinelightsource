import type { Effect, Look, PaletteRefs, Programmer, ShowState, Vec3 } from './types';
import { caps } from './roles';
import { vdimOf } from './engine';

/** Everything a look needs to bring the chosen fixtures back exactly as they are now. */
export function captureLook(show: ShowState, prog: Programmer, effects: Effect[], ids: number[]): Pick<Look, 'levels' | 'vdim' | 'aims' | 'effects' | 'fixtureIds' | 'refs'> {
  const levels: Record<number, number[]> = {}, vdim: Record<number, number> = {}, aims: Record<number, Vec3> = {};
  const keep = new Set<number>();
  for (const id of ids) {
    const f = show.fixtures.find((x) => x.id === id);
    if (!f) continue;
    keep.add(id);
    levels[id] = [...(prog.levels[id] || f.homeValues || Array(f.channels).fill(0))];
    if (!caps(f).intensity.length) vdim[id] = vdimOf(f, prog);
    if (!caps(f).hasPosition && f.aim) aims[id] = { ...f.aim };
  }
  const fx = effects
    .map((e) => ({ ...e, fixtureIds: e.fixtureIds.filter((id) => keep.has(id)) }))
    .filter((e) => e.fixtureIds.length);
  const refs: PaletteRefs = {};
  for (const id of keep) if (prog.refs?.[id]) refs[id] = { ...prog.refs[id] };
  return { levels, vdim, aims, effects: fx, fixtureIds: [...keep], refs };
}

/** Effects after firing a look: the look's own effects replace any running on its fixtures. */
export function effectsAfter(running: Effect[], look: Pick<Look, 'levels' | 'effects'>): Effect[] {
  if (!look.levels) return running;
  const ids = new Set(Object.keys(look.levels).map(Number));
  const others = running
    .map((e) => ({ ...e, fixtureIds: e.fixtureIds.filter((id) => !ids.has(id)) }))
    .filter((e) => e.fixtureIds.length);
  return [...others, ...(look.effects || []).map((e, i) => ({ ...e, id: Date.now() + i }))];
}

/** The groups a set of lights covers: every light of the group in it (followed), or only some (shown, not followed). */
export function groupsCovered(show: ShowState, ids: number[]): { groupIds: number[]; partialGroupIds: number[] } {
  const set = new Set(ids), groupIds: number[] = [], partialGroupIds: number[] = [];
  for (const g of show.groups) {
    const members = g.fixtureIds.filter((id) => show.fixtures.some((f) => f.id === id && f.kind !== 'sfx'));
    const n = members.filter((id) => set.has(id)).length;
    if (!n) continue;
    if (n === members.length) groupIds.push(g.id); else partialGroupIds.push(g.id);
  }
  return { groupIds, partialGroupIds };
}

/** Is this a group look (only some lights) rather than a stage look? Older looks are judged by what they hold. */
export function isGroupLook(show: ShowState, l: Look): boolean {
  if (l.scope) return l.scope === 'groups';
  const lights = show.fixtures.filter((f) => f.kind !== 'sfx');
  const ids = new Set(l.levels ? Object.keys(l.levels).map(Number) : l.fixtureIds);
  return !lights.every((f) => ids.has(f.id));
}

/**
 * A group look as it plays now: lights added to its groups since it was recorded take the values of a recorded light
 * of the same type (same model and channels), and join its effects.
 */
export function lookToPlay(show: ShowState, l: Look): Look {
  if (!isGroupLook(show, l) || !l.levels || !l.groupIds?.length) return l;
  const levels = { ...l.levels }, vdim = { ...(l.vdim || {}) }, recorded = Object.keys(l.levels).map(Number);
  const added: [number, number][] = [];
  for (const g of show.groups) {
    if (!l.groupIds.includes(g.id)) continue;
    for (const id of g.fixtureIds) {
      if (levels[id]) continue;
      const f = show.fixtures.find((x) => x.id === id); if (!f || f.kind === 'sfx') continue;
      const twinId = recorded.find((r) => { const t = show.fixtures.find((x) => x.id === r); return t && t.model === f.model && t.channels === f.channels; })
        ?? recorded.find((r) => show.fixtures.find((x) => x.id === r)?.channels === f.channels);
      if (twinId == null) continue;
      levels[id] = [...l.levels[twinId]];
      if (l.vdim?.[twinId] != null) vdim[id] = l.vdim[twinId];
      added.push([id, twinId]);
    }
  }
  if (!added.length) return l;
  const effects = (l.effects || []).map((e) => ({ ...e, fixtureIds: [...e.fixtureIds, ...added.filter(([, t]) => e.fixtureIds.includes(t)).map(([id]) => id)] }));
  return { ...l, levels, vdim, effects, fixtureIds: [...l.fixtureIds, ...added.map(([id]) => id)] };
}
