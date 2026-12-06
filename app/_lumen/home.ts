import { fixtureRoles, standardHome } from './roles';
import type { Fixture, Profile, Role } from './types';

/**
 * A light's home is where each channel sits when no cue and nothing in the programmer has it. Control can set the home
 * of one part of a light at a time — where it points, its colour, its gobo, its beam — from the values it has now.
 * (The dimmer and the shutter are never part of it: a light at home is always out, with its shutter open.)
 *
 * It is kept in the fields the show already has: `homeValues` (the home) and `homeSet` (the channels chosen by hand,
 * so they stay when the standard home is worked out again — the same ones Fixtures in use shows as "yours").
 */
export type HomePart = 'position' | 'color' | 'gobo' | 'beam';
/** The word for each part, as it reads after "home" ("home position", "home colour"…). */
export const homePartWord: Record<HomePart, string> = { position: 'position', color: 'colour', gobo: 'gobo', beam: 'beam' };

const partOfRole: Partial<Record<Role, HomePart>> = {
  pan: 'position', panFine: 'position', tilt: 'position', tiltFine: 'position',
  red: 'color', green: 'color', blue: 'color', white: 'color', amber: 'color', uv: 'color', lime: 'color', cyan: 'color', magenta: 'color', yellow: 'color', cto: 'color', colorWheel: 'color',
  gobo: 'gobo', goboRotation: 'gobo', prism: 'gobo',
  zoom: 'beam', focus: 'beam', iris: 'beam', frost: 'beam', blade: 'beam', bladeAngle: 'beam',
};

/**
 * The channels of a light that one part of its home covers — what that tab on Control sets:
 *  - position: pan and tilt (not the movement speed or an endless spin),
 *  - colour: the colour mix, colour temperature and colour wheel,
 *  - gobo: the gobo wheels, their rotation, the prisms and an animation wheel,
 *  - beam: zoom, focus, iris, frost and the framing blades.
 * A 16-bit "fine" channel goes with the channel before it.
 */
export function homeChannels(f: Fixture, part: HomePart): number[] {
  const roles = fixtureRoles(f), out: number[] = [];
  let last: HomePart | null = null;
  roles.forEach((r, i) => {
    const name = f.channelNames[i] || '';
    let p: HomePart | null = r === 'fine' ? last : partOfRole[r] ?? null;
    // As on the tabs: a prism or animation wheel the library files under "other" is with the gobos, and a channel the
    // library calls a colour wheel but that is really a macro ("Movement Macros") isn't a colour.
    if (r === 'generic' && /prism|anim|effect wheel|fx wheel/i.test(name)) p = 'gobo';
    if (r === 'colorWheel' && !/col|cto|ctb|filter/i.test(name)) p = null;
    last = p;
    if (p === part) out.push(i);
  });
  return out;
}

const homeOf = (f: Fixture): number[] => (f.homeValues?.length === f.channels ? f.homeValues : Array<number>(f.channels).fill(0));

/** Is this part of the light at its home in `values` (its channel values)? */
export function atHome(f: Fixture, values: number[], part: HomePart): boolean {
  const home = homeOf(f);
  return homeChannels(f, part).every((i) => (values[i] ?? 0) === (home[i] ?? 0));
}

/** Has this part of the light's home been chosen by hand? */
export function ownHome(f: Fixture, part: HomePart): boolean {
  const mine = f.homeSet; if (!mine) return false;
  return homeChannels(f, part).some((i) => mine[i] != null);
}

/** The light with `values` as the home of this part. Every other channel keeps the home it had. */
export function withHome(f: Fixture, part: HomePart, values: number[]): Fixture {
  const idx = homeChannels(f, part); if (!idx.length) return f;
  const home = [...homeOf(f)], homeSet = { ...(f.homeSet || {}) };
  for (const i of idx) { const n = Math.max(0, Math.min(255, Math.round(values[i] ?? home[i] ?? 0))); home[i] = n; homeSet[i] = n; }
  return { ...f, homeValues: home, homeSet };
}

/**
 * The light with this part of its home back at Kinelight's standard (pan and tilt in the middle, white, gobo open,
 * zoom halfway…). `lib` is the library's own home for the light's mode, for the channels the standard takes from it.
 */
export function withStandardHome(f: Fixture, part: HomePart, lib?: number[]): Fixture {
  const mine = f.homeSet; if (!mine) return f;
  const idx = homeChannels(f, part).filter((i) => mine[i] != null); if (!idx.length) return f;
  const home = [...homeOf(f)], homeSet = { ...mine };
  const given = [...home]; for (const i of idx) given[i] = lib?.length === f.channels ? lib[i] ?? 0 : 0;
  const std = standardHome(fixtureRoles(f), f.ranges, given, f.channelNames);
  for (const i of idx) { home[i] = std[i]; delete homeSet[i]; }
  return { ...f, homeValues: home, homeSet: Object.keys(homeSet).length ? homeSet : undefined };
}

/** The library's own home values for a light's mode (same name and channel count), when the library has the light. */
export function libraryHome(f: Fixture, profiles: Profile[]): number[] | undefined {
  for (const p of profiles) {
    if (p.manufacturer !== f.manufacturer || p.name !== f.model) continue;
    const m = p.modes.find((x) => x.name === f.mode && (x.channelNames?.length || x.channels) === f.channels);
    if (m?.homeValues?.length === f.channels) return m.homeValues;
  }
  return undefined;
}
