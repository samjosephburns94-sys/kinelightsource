import type { ShowState } from './types';

/** One point in the show's history: the show as it was after a change, what the change was, and when. */
export type HistoryEntry = { show: ShowState; label: string; at: number };

const n = (a: unknown[] | undefined) => (a || []).length;
const plural = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`;
/** House lights compared without the zone levels (moving a house fader isn't something to undo). */
const houseKey = (s: ShowState) => (s.house ? JSON.stringify({ ...s.house, zones: s.house.zones.map((z) => ({ ...z, level: 0 })) }) : '');
const events = (s: ShowState) => (s.productions || []).reduce((k, p) => k + p.acts.reduce((m, a) => m + a.tracks.reduce((x, t) => x + t.events.length, 0), 0), 0);

/** Changes that aren't worth an undo step on their own: the tempo following the beat, house levels. */
export function meaningful(a: ShowState, b: ShowState): boolean {
  if (a === b) return false;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof ShowState>) {
    if (a[k] === b[k] || k === 'tempo') continue;
    if (k === 'house') { if (houseKey(a) !== houseKey(b)) return true; continue; }
    // The Video map amount and Video wall opacity are live levels (faders, timeline fades) — not edits to undo.
    if (k === 'videoMap' || k === 'videoWall') { const strip = (x: ShowState) => JSON.stringify(k === 'videoMap' ? { ...x.videoMap, amount: 0 } : { ...x.videoWall, brightness: 0 }); if (strip(a) !== strip(b)) return true; continue; }
    return true;
  }
  return false;
}

/** A few words for what changed between two versions of the show. */
export function describeChange(a: ShowState, b: ShowState): string {
  const out: string[] = [];
  const count = (key: 'fixtures' | 'looks' | 'groups' | 'cues' | 'palettes', one: string, edit: string) => {
    if (a[key] === b[key]) return;
    const d = n(b[key] as unknown[]) - n(a[key] as unknown[]);
    if (d > 0) out.push(`Added ${plural(d, one)}`);
    else if (d < 0) out.push(`Deleted ${plural(-d, one)}`);
    else out.push(edit);
  };
  if (a.fixtures !== b.fixtures) {
    const d = b.fixtures.length - a.fixtures.length;
    if (d) out.push(d > 0 ? `Patched ${plural(d, 'fixture')}` : `Removed ${plural(-d, 'fixture')}`);
    else {
      const moved = b.fixtures.some((f, i) => a.fixtures[i] && JSON.stringify(f.position) !== JSON.stringify(a.fixtures[i].position));
      const sfx = b.fixtures.some((f, i) => a.fixtures[i] && f.kind === 'sfx' && f.sfx !== a.fixtures[i].sfx);
      out.push(moved ? 'Moved lights on the stage' : sfx ? 'Pyro & SFX settings' : 'Edited fixtures');
    }
  }
  count('cues', 'cue', 'Edited cues');
  count('looks', 'look', 'Edited looks');
  count('groups', 'group', 'Edited groups');
  count('palettes', 'preset', 'Edited presets');
  if (a.productions !== b.productions) {
    const d = events(b) - events(a);
    out.push(d > 0 ? `Added ${plural(d, 'timeline event')}` : d < 0 ? `Removed ${plural(-d, 'timeline event')}` : 'Edited the show / timeline');
  }
  if (houseKey(a) !== houseKey(b)) {
    const ha = a.house, hb = b.house;
    if (n(hb?.channels) !== n(ha?.channels)) out.push(n(hb?.channels) > n(ha?.channels) ? `Added ${plural(n(hb?.channels) - n(ha?.channels), 'house channel')}` : `Removed ${plural(n(ha?.channels) - n(hb?.channels), 'house channel')}`);
    else if (n(hb?.zones) !== n(ha?.zones)) { const d = n(hb?.zones) - n(ha?.zones); out.push(d > 0 ? `Added ${plural(d, 'house zone')}` : `Deleted ${plural(-d, 'house zone')}`); }
    else if (hb?.presets !== ha?.presets) out.push('House presets');
    else out.push('House lights');
  }
  if (a.stage !== b.stage || a.trusses !== b.trusses || a.curtains !== b.curtains || a.videoWall !== b.videoWall) out.push('Stage & rig');
  if (a.universes !== b.universes) out.push('Universes');
  if (a.tracking !== b.tracking) out.push('Tracking');
  if (a.grandMaster !== b.grandMaster) out.push('Grand master');
  if (a.customProfiles !== b.customProfiles) out.push('Fixture profiles');
  if (a.activeProduction !== b.activeProduction || a.activeShow !== b.activeShow) out.push('Switched show');
  if (a.haze !== b.haze || a.ambient !== b.ambient) out.push('Stage view');
  if (!out.length) return 'Change';
  return out.length > 2 ? `${out.slice(0, 2).join(', ')} +${out.length - 2}` : out.join(', ');
}

/** "just now", "3 min ago", "14:05". */
export function ago(at: number, now = Date.now()): string {
  const s = Math.round((now - at) / 1000);
  if (s < 10) return 'just now';
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
