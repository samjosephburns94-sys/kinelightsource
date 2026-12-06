import { aimAt, defaultAim, ringFacing, trussLocal, trussPoint } from './geometry';
import { normaliseProduction } from './acts';
import { groupsCovered } from './looks';
import { detectSfx, isPureFog, sfxConfig, sfxTemplates, withFog } from './sfx';
import { caps, demoteSecondary, detectRole, fixtureRoles, isPulseOpen, secondaryPart, shutterOpen, HOME_V, homeValuesFor, inferLayout, isBlankLayout, kindFor, upgradeRole, modeChannelNames, rolesFor, standardHome } from './roles';
import type { ChanRange, Effect, Fixture, Group, Look, Profile, Programmer, Role, ShowState, Truss, Universe, Vec3 } from './types';

export const STORAGE_KEY = 'lumen-show-v2';
/** Bump when range labels change, so patched fixtures pick up the new ones. */
export const RANGES_V = 5;
export const LEGACY_KEY = 'lumen-state';
export const PROGRAMMER_KEY = 'lumen-programmer-v2';

export const groupColors = ['#a3e635', '#38bdf8', '#f472b6', '#fbbf24', '#a78bfa', '#34d399', '#fb7185', '#60a5fa', '#f97316', '#2dd4bf'];
export const kindColors: Record<string, string> = { mover: '#a78bfa', wash: '#38bdf8', par: '#a3e635', bar: '#fbbf24', strobe: '#f472b6', dimmer: '#fdba74', sfx: '#f97316', other: '#94a3b8' };

function template(name: string, channels: string[], categories: string[]): Profile {
  const roles: Record<string, Role> = {};
  channels.forEach((c) => (roles[c] = detectRole(c)));
  return { manufacturer: 'Generic', manufacturerKey: 'lumen-generic', fixtureKey: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, shortName: name, categories, source: 'Lumen', roles, modes: [{ name: `${channels.length}ch`, shortName: `${channels.length}ch`, channels: channels.length, channelNames: channels, homeValues: homeValuesFor(rolesFor(channels)) }], channels };
}

export const builtInProfiles: Profile[] = [
  template('Dimmer', ['Dimmer'], ['Dimmer']),
  template('RGB Par', ['Red', 'Green', 'Blue'], ['Color Changer']),
  template('RGBW Par', ['Dimmer', 'Red', 'Green', 'Blue', 'White', 'Strobe'], ['Color Changer']),
  template('RGBAW+UV Par', ['Dimmer', 'Red', 'Green', 'Blue', 'Amber', 'White', 'UV', 'Strobe'], ['Color Changer']),
  { ...template('Moving Head Wash', ['Pan', 'Pan fine', 'Tilt', 'Tilt fine', 'P/T speed', 'Dimmer', 'Strobe', 'Red', 'Green', 'Blue', 'White', 'Zoom'], ['Moving Head', 'Color Changer']), physical: { panMax: 540, tiltMax: 270, beam: [8, 45] } },
  { ...template('Moving Head Spot', ['Pan', 'Pan fine', 'Tilt', 'Tilt fine', 'P/T speed', 'Dimmer', 'Shutter', 'Colour wheel', 'Gobo', 'Gobo rotation', 'Prism', 'Focus', 'Zoom', 'Frost'], ['Moving Head']), physical: { panMax: 540, tiltMax: 270, beam: [4, 28] } },
  { ...template('Moving Head Beam', ['Pan', 'Pan fine', 'Tilt', 'Tilt fine', 'P/T speed', 'Dimmer', 'Shutter', 'Cyan', 'Magenta', 'Yellow', 'Gobo', 'Prism', 'Focus', 'Frost'], ['Moving Head']), physical: { panMax: 540, tiltMax: 270, beam: [2.5, 4] } },
  template('LED Batten', ['Dimmer', 'Red', 'Green', 'Blue', 'White', 'Strobe'], ['Color Changer']),
  { ...template('LED Strobe', ['Dimmer', 'Strobe', 'Red', 'Green', 'Blue'], ['Strobe']), physical: { beam: [40, 40] } },
  { ...template('Blinder', ['Dimmer', 'Strobe'], ['Blinder']), physical: { beam: [45, 45] } },
  // Pyro & SFX starters go last.
  ...sfxTemplates.map((t) => template(t.name, t.channels, t.categories)),
];

/**
 * A channel's labelled ranges without the catch-all ones some personalities carry ("Raw DMX", 0–255), which would
 * otherwise match every value before the real setting (the gobo, the spin) does.
 */
export function cleanRanges(r: Record<number, ChanRange[]> | undefined): Record<number, ChanRange[]> | undefined {
  if (!r) return r;
  const out: Record<number, ChanRange[]> = {};
  for (const [k, list] of Object.entries(r)) {
    const kept = (list || []).filter((x) => !(/^raw\s*dmx|^dmx\s*value|^value$/i.test(x.l.trim()) || (x.t === 'other' && x.d[0] <= 0 && x.d[1] >= 255 && list.length > 1)))
      // "Open Pulse" is a strobe effect, not open: filed under open, the shutter would be parked on it and the light would pulse.
      .map((x) => (x.t === 'open' && isPulseOpen(x) && /shutter|strob|puls/i.test(x.l + ' ' + list.map((y) => y.t).join(' ')) ? { ...x, t: 'strobe' as const } : x));
    if (kept.length) out[Number(k)] = kept;
  }
  return out;
}

/**
 * Corrections for particular lights. Ayrton Diablo-S / TC: the library numbers the rotating gobos from 2 (slot 1 is
 * Open); Ayrton calls them R1–R7.
 */
export function fixKnownRanges<T extends Fixture>(f: T): T {
  if (f.manufacturer === 'Ayrton' && /^Diablo/i.test(f.model) && f.ranges) {
    const i = f.channelNames.indexOf('Gobo Wheel'), r = f.ranges[i];
    if (r && !r.some((x) => /^Gobo 1\b/.test(x.l)) && r.some((x) => /^Gobo \d+/.test(x.l)))
      return { ...f, ranges: { ...f.ranges, [i]: r.map((x) => ({ ...x, l: x.l.replace(/^Gobo (\d+)/, (_m, n) => `R${Number(n) - 1}`) })) } };
  }
  return f;
}

/**
 * Wheel labels on the wrong channels (e.g. a 36-channel mode's labels laid over the 56-channel mode): gobo slots on the
 * Cyan channel, shutter modes on Dimmer fine. Such ranges are thrown away and read again from the library.
 */
export function rangesMisaligned(f: Fixture): boolean {
  if (!f.ranges) return false;
  const roles = fixtureRoles(f);
  return Object.entries(f.ranges).some(([k, rs]) => {
    const r = roles[Number(k)];
    return ['cyan', 'magenta', 'yellow', 'intensityFine', 'fine', 'panFine', 'tiltFine', 'red', 'green', 'blue'].includes(r) && (rs || []).some((x) => x.t === 'slot' || x.t === 'shake' || x.t === 'prism' || x.t === 'rotate');
  });
}

export function fixtureFromProfile(profile: Profile, modeIndex: number, partial: Partial<Fixture> & { id: number; fid: number; universe: number; address: number; name: string }): Fixture {
  const mode = profile.modes[modeIndex] || profile.modes[0];
  const listed = modeChannelNames(profile, mode);
  // A library mode with no channel names: work the layout out from the mode's name ("RGBWL (16 cell)") if it adds up.
  const channelNames = isBlankLayout(listed) ? inferLayout(mode.name, listed.length) || listed : listed;
  const roles = rolesFor(channelNames, profile.roles);
  const kind = kindFor(profile.categories, roles, profile.name, profile.manufacturer);
  const beam = profile.physical?.beam ? [profile.physical.beam[0], profile.physical.beam[1]] as [number, number] : kind === 'mover' ? [6, 30] as [number, number] : kind === 'bar' ? [30, 30] as [number, number] : [25, 25] as [number, number];
  const ranges: Record<number, ChanRange[]> = {};
  channelNames.forEach((n, i) => { const r = profile.ranges?.[n]; if (r) ranges[i] = r; });
  Object.assign(ranges, cleanRanges(ranges));
  for (const k of Object.keys(ranges)) if (!cleanRanges(ranges)![Number(k)]) delete ranges[Number(k)];
  const base: Fixture = {
    model: profile.name, manufacturer: profile.manufacturer, mode: mode.name, channels: channelNames.length, channelNames,
    // Pyro & SFX keep the library's values (nothing fires at home); every light gets Kinelight's standard home.
    homeValues: kind === 'sfx' ? homeValuesFor(roles, mode.homeValues) : standardHome(roles, ranges, homeValuesFor(roles, mode.homeValues), channelNames), homeV: HOME_V, roles, kind, color: kindColors[kind], ranges, rangesV: RANGES_V,
    panRange: profile.physical?.panMax || 540, tiltRange: profile.physical?.tiltMax || 270, beam, ...(profile.physical?.weight ? { weight: profile.physical.weight } : {}), hang: 'down', yaw: 0, position: null, trussId: null,
    ...partial,
  };
  if (kind === 'sfx') return { ...base, sfx: sfxConfig(base, profile.categories), position: base.position ?? null };
  base.ranges = fixKnownRanges(base).ranges;
  // A smoke machine that only has fog channels goes to Pyro & SFX; one with LEDs too (a Vesuvio) stays a light with its fog channel in Pyro & SFX.
  if (isPureFog(channelNames) && !roles.includes('pan')) { const moved: Fixture = { ...base, kind: 'sfx', color: kindColors.sfx }; return { ...moved, sfx: sfxConfig(moved, profile.categories) }; }
  return withFog(base);
}

/**
 * The demo rig: an outdoor festival main stage — a 20 × 14 m deck under a roof, a 16 × 7.5 m LED wall hung from
 * the upstage truss, spots, washes and beams on four trusses and two side fingers, floor beams and strobes along
 * the wall, lip bars, audience blinders and a line of CO2, sparks and flames. Four universes, with looks to try.
 */
function demoShow(): ShowState {
  const H = 11;
  const trusses: Truss[] = [
    { id: 'front', name: 'Front', x: 0, z: -0.7, y: 10.8, length: 20 },
    { id: 'mid1', name: 'Mid 1', x: 0, z: -4.6, y: 10.6, length: 18 },
    { id: 'mid2', name: 'Mid 2', x: 0, z: -8.8, y: 10.6, length: 18 },
    { id: 'back', name: 'Back (LED)', x: 0, z: -13.2, y: 10.2, length: 20 },
    { id: 'fsr', name: 'SR finger', x: -9.6, z: -6.6, y: 9.6, length: 11, angle: 90 },
    { id: 'fsl', name: 'SL finger', x: 9.6, z: -6.6, y: 9.6, length: 11, angle: 90 },
  ];
  const T = Object.fromEntries(trusses.map((t) => [t.id, t])) as Record<string, Truss>;
  const byName = (n: string) => builtInProfiles.find((p) => p.name === n)!;
  const spot = byName('Moving Head Spot'), wash = byName('Moving Head Wash'), beam = byName('Moving Head Beam');
  const batten = byName('LED Batten'), strobe = byName('LED Strobe'), blinder = byName('Blinder');
  const P = (n: string) => byName(n);
  type At = { x: number; y: number; z: number };
  /** `count` evenly spread points along a bar (over `frac` of its length). */
  const along = (t: Truss, count: number, frac = 0.88): At[] => Array.from({ length: count }, (_, i) => {
    const s = count < 2 ? 0 : (i / (count - 1) - 0.5) * t.length * frac;
    const p = trussPoint(t, s);
    return { x: +p.x.toFixed(2), y: t.y, z: +p.z.toFixed(2) };
  });
  const row = (count: number, half: number, z: number, y = 0.15): At[] => Array.from({ length: count }, (_, i) => ({ x: +(count < 2 ? 0 : (i / (count - 1) - 0.5) * 2 * half).toFixed(2), y, z }));
  const fixtures: Fixture[] = [];
  let id = 1, universe = 0, address = 1;
  const patchFrom = (u: number) => { universe = u; address = 1; };
  const put = (profile: Profile, fid: number, name: string, at: At[], extra: Partial<Fixture> = {}, trussId: string | null = null) => {
    at.forEach((p, i) => {
      const ch = profile.modes[0].channels;
      if (address + ch - 1 > 512) { universe++; address = 1; }
      const f = fixtureFromProfile(profile, 0, { id: id++, fid: fid + i, universe, address, name: `${name} ${i + 1}`, position: { ...p }, trussId, ...extra });
      address += f.channels; fixtures.push(f);
    });
  };
  const odd = <X,>(a: X[]) => a.filter((_, i) => i % 2 === 1), even = <X,>(a: X[]) => a.filter((_, i) => i % 2 === 0);

  // Universe 1 — spots and washes.
  patchFrom(0);
  const front = along(T.front, 15, 0.9);
  put(spot, 101, 'Front Spot', even(front), {}, 'front');
  const mid2 = along(T.mid2, 15, 0.9);
  put(wash, 201, 'Mid Wash', even(mid2), {}, 'mid2');
  put(wash, 211, 'SR Wash', along(T.fsr, 5, 0.8), { yaw: 90 }, 'fsr');
  put(wash, 221, 'SL Wash', along(T.fsl, 5, 0.8), { yaw: -90 }, 'fsl');
  // Universe 2 — beams: Mid 1, above the wall, and a floor row in front of it.
  patchFrom(1);
  put(beam, 301, 'Mid Beam', along(T.mid1, 10, 0.9), {}, 'mid1');
  put(beam, 321, 'Back Beam', along(T.back, 10, 0.86), {}, 'back');
  put(beam, 341, 'Floor Beam', row(10, 8.2, -12.2), { hang: 'up' });
  // Universe 3 — LED: lip bars, strobes and audience blinders.
  patchFrom(2);
  put(batten, 401, 'Lip Bar', row(8, 8.6, -0.35, 0.08), { hang: 'up' });
  put(strobe, 501, 'Mid Strobe', odd(mid2), {}, 'mid2');
  put(strobe, 511, 'Wall Strobe', row(8, 7.6, -12.9, 0.1), { hang: 'up' });
  put(blinder, 601, 'Blinder', odd(front), { yaw: 180 }, 'front');
  // Universe 4 — pyro and special effects, on a universe of their own.
  patchFrom(3);
  put(P('CO2 Jet'), 901, 'CO2', [-8.6, -3.4, 3.4, 8.6].map((x) => ({ x, y: 0, z: -1.0 })));
  put(P('Cold Spark Machine'), 911, 'Sparks', [-7.2, -5.6, -1.4, 1.4, 5.6, 7.2].map((x) => ({ x, y: 0, z: -0.9 })));
  put(P('Flame Projector'), 921, 'Flame', [[-9.4, -1.1], [9.4, -1.1], [-9.4, -12.7], [9.4, -12.7]].map(([x, z]) => ({ x, y: 0, z })));
  put(P('Confetti Launcher'), 931, 'Confetti', [-4.6, 4.6].map((x) => ({ x, y: 0, z: -0.6 })));
  put(P('Hazer'), 941, 'Hazer', [-9.4, 9.4].map((x) => ({ x, y: 0, z: -13.8 })));

  const fids = (from: number, to: number) => fixtures.filter((f) => f.fid >= from && f.fid < to).map((f) => f.id);
  const g = (gid: number, name: string, ids: number[]) => ({ id: gid, name, color: groupColors[(gid - 1) % groupColors.length], fixtureIds: ids, master: 1 });
  const show: ShowState = {
    version: 2, fixtures,
    universes: ['Spots & washes', 'Beams', 'LED & strobes', 'Pyro & SFX'].map((name, i) => ({ id: i, name, output: i, enabled: true })),
    groups: [
      g(1, 'Front Spots', fids(101, 200)), g(2, 'Washes', fids(201, 300)), g(3, 'Side Washes', fids(211, 230)),
      g(4, 'Mid Beams', fids(301, 320)), g(5, 'Back Beams', fids(321, 340)), g(6, 'Floor Beams', fids(341, 360)),
      g(7, 'All Beams', fids(301, 400)), g(8, 'Lip Bars', fids(401, 500)), g(9, 'Strobes', fids(501, 600)),
      g(10, 'Blinders', fids(601, 700)), g(11, 'All Movers', fids(101, 400)),
    ],
    looks: [], shows: [{ id: 1, name: 'Festival Main Stage' }], activeShow: 1,
    stage: { width: 20, depth: 14, height: H, outdoor: true }, trusses, customProfiles: [], grandMaster: 1, haze: 0.8, ambient: 0.4,
    videoWall: { width: 16, height: 7.5, bottom: 1.4, trussId: 'back', x: 0, z: -13.35, mode: 'visuals', brightness: 0.9 },
    tempo: { bpm: 128, anchor: 0 },
  };
  // Blinders face the crowd; everything else that doesn't move points at the stage.
  show.fixtures = show.fixtures.map((f) => (f.kind === 'mover' ? f : { ...f, aim: f.name.startsWith('Blinder') ? { x: (f.position?.x || 0) * 1.4, y: 0, z: 16 } : defaultAim(f, show) }));
  show.looks = demoLooks(show);
  return show;
}

/** A handful of ready-made looks for the demo stage, so there's something to fire straight away. */
function demoLooks(show: ShowState): Look[] {
  const byGroup = (name: string) => show.groups.find((x) => x.name === name)?.fixtureIds || [];
  const fx = (id: number) => show.fixtures.find((f) => f.id === id)!;
  const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
  type Set1 = { level?: number; color?: string; at?: (f: Fixture, i: number, n: number) => Vec3 | null };
  /** Raw values for one fixture: its home values, then intensity, colour and where it points. */
  const values = (f: Fixture, s: Set1, i: number, n: number) => {
    const v = [...(f.homeValues || Array(f.channels).fill(0))];
    const c = caps(f);
    for (const k of c.intensity) v[k] = Math.round((s.level ?? 1) * 255);
    if (s.color) {
      const [r, gg, b] = hex(s.color);
      const set = (role: Role, val: number) => (c.color[role] || []).forEach((k) => (v[k] = val));
      if (c.hasRGB) { set('red', r); set('green', gg); set('blue', b); set('white', 0); set('amber', 0); }
      else { set('cyan', 255 - r); set('magenta', 255 - gg); set('yellow', 255 - b); }
    }
    const target = s.at?.(f, i, n);
    if (target && c.hasPosition && f.position) {
      const pt = aimAt(f, f.position, target);
      if (pt) {
        const P16 = Math.round(pt.pan * 65535), T16 = Math.round(pt.tilt * 65535);
        v[c.pan] = P16 >> 8; v[c.tilt] = T16 >> 8;
        if (c.panFine >= 0) v[c.panFine] = P16 & 255;
        if (c.tiltFine >= 0) v[c.tiltFine] = T16 & 255;
      }
    }
    return v;
  };
  let lookId = 1, fxId = 1;
  const look = (name: string, color: string, fade: number, parts: [string, Set1][], effects: (Omit<Effect, 'id' | 'fixtureIds'> & { group: string })[] = []): Look => {
    const levels: Record<number, number[]> = {};
    for (const [group, s] of parts) {
      const ids = byGroup(group);
      ids.forEach((fid, i) => { levels[fid] = values(fx(fid), s, i, ids.length); });
    }
    const fxs: Effect[] = effects.map(({ group, ...e }) => ({ ...e, id: fxId++, fixtureIds: byGroup(group) }));
    return { id: lookId++, showId: 1, name, color, fade, levels, vdim: {}, aims: {}, effects: fxs, fixtureIds: Object.keys(levels).map(Number) };
  };
  const off: Set1 = { level: 0 };
  // Where to point: a fan into the night over the crowd, straight up, a tight spot on the vocalist, and so on.
  const fanSky = (spread: number, height: number, dist: number) => (f: Fixture, i: number, n: number): Vec3 => ({ x: (n < 2 ? 0 : (i / (n - 1) - 0.5)) * spread, y: height, z: dist });
  const centre = (): Vec3 => ({ x: 0, y: 0, z: -4 });
  const spreadStage = (f: Fixture, i: number, n: number): Vec3 => ({ x: (n < 2 ? 0 : (i / (n - 1) - 0.5)) * 14, y: 0, z: -6 });
  const upFan = (f: Fixture, i: number): Vec3 => ({ x: (f.position?.x || 0) * 2.2 + (i % 2 ? 2 : -2), y: 60, z: (f.position?.z || 0) + 14 });
  const all = (s: Set1): [string, Set1][] => [['Front Spots', s], ['Washes', s], ['All Beams', s], ['Lip Bars', s], ['Strobes', off], ['Blinders', off]];
  return [
    look('Walk-in', '#2563eb', 3, [
      ['Front Spots', off], ['Washes', { level: 0.45, color: '#1d4ed8', at: spreadStage }], ['All Beams', off],
      ['Lip Bars', { level: 0.35, color: '#1e3a8a' }], ['Strobes', off], ['Blinders', off],
    ]),
    look('Big blue', '#0ea5e9', 1, [
      ['Front Spots', { level: 0.9, at: centre }], ['Washes', { color: '#0284c7', at: spreadStage }],
      ['Mid Beams', { color: '#22d3ee', at: upFan }], ['Back Beams', { color: '#0ea5e9', at: upFan }], ['Floor Beams', { color: '#38bdf8', at: upFan }],
      ['Lip Bars', { color: '#0369a1' }], ['Strobes', off], ['Blinders', off],
    ]),
    look('Magenta fan', '#d946ef', 0.6, [
      ['Front Spots', off], ['Washes', { color: '#c026d3', at: spreadStage }],
      ['Mid Beams', { color: '#e879f9', at: fanSky(70, 26, 70) }], ['Back Beams', { color: '#d946ef', at: fanSky(90, 34, 70) }], ['Floor Beams', { color: '#f0abfc', at: fanSky(60, 30, 50) }],
      ['Lip Bars', { color: '#a21caf' }], ['Strobes', off], ['Blinders', off],
    ], [{ group: 'All Beams', type: 'tiltSweep', speed: 0.25, size: 0.25, spread: 1, wings: 2, beats: 8 }]),
    look('Amber ballyhoo', '#f59e0b', 0.4, [
      ['Front Spots', { at: centre }], ['Washes', { color: '#f59e0b', at: spreadStage }],
      ['All Beams', { color: '#fbbf24', at: upFan }], ['Lip Bars', { color: '#d97706' }], ['Strobes', off], ['Blinders', off],
    ], [
      { group: 'Front Spots', type: 'ballyhoo', speed: 0.3, size: 0.6, spread: 1, beats: 8 },
      { group: 'All Beams', type: 'circle', speed: 0.4, size: 0.35, spread: 1, wings: 2, beats: 4 },
    ]),
    look('Red chase', '#ef4444', 0, [
      ['Front Spots', off], ['Washes', { color: '#dc2626', at: spreadStage }],
      ['All Beams', { color: '#ef4444', at: fanSky(80, 30, 60) }], ['Lip Bars', { color: '#b91c1c' }], ['Strobes', off], ['Blinders', off],
    ], [
      { group: 'Washes', type: 'chase', speed: 1, size: 1, spread: 1, beats: 2 },
      { group: 'Lip Bars', type: 'chase', speed: 1, size: 1, spread: 1, wings: 2, beats: 1 },
      { group: 'All Beams', type: 'panSweep', speed: 0.3, size: 0.3, spread: 1, wings: 2, beats: 8 },
    ]),
    look('Rainbow', '#a855f7', 0.5, all({ color: '#ffffff', at: upFan }), [
      { group: 'All Beams', type: 'rainbow', speed: 0.2, size: 1, spread: 1, beats: 16 },
      { group: 'Washes', type: 'rainbow', speed: 0.2, size: 1, spread: 1, beats: 16 },
      { group: 'Lip Bars', type: 'rainbow', speed: 0.2, size: 1, spread: 1, beats: 16 },
      { group: 'All Beams', type: 'figure8', speed: 0.3, size: 0.3, spread: 0.5, wings: 2, beats: 8 },
    ]),
    look('Strobe hit', '#f8fafc', 0, [
      ['Front Spots', { at: centre }], ['Washes', { color: '#ffffff', at: spreadStage }], ['All Beams', { color: '#ffffff', at: upFan }],
      ['Lip Bars', { color: '#ffffff' }], ['Strobes', { color: '#ffffff' }], ['Blinders', { level: 1 }],
    ], [
      { group: 'Strobes', type: 'strobe', speed: 8, size: 1, spread: 0 },
      { group: 'Lip Bars', type: 'strobe', speed: 6, size: 1, spread: 0.3 },
    ]),
    look('Blinders', '#fde68a', 0, [['Blinders', { level: 1 }]]),
    look('Blackout', '#111111', 1, all(off)),
  ];
}

export function emptyShow(): ShowState {
  return { version: 2, fixtures: [], universes: [{ id: 0, name: 'Universe 1', output: 0, enabled: true }], groups: [], looks: [], shows: [{ id: 1, name: 'New show' }], activeShow: 1, stage: { width: 12, depth: 8, height: 6 }, trusses: [{ id: 'truss-1', name: 'Front', x: 0, z: -1, y: 6, length: 10 }], customProfiles: [], grandMaster: 1, haze: 0.5 };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function migrateLegacy(old: any, legacyCustom: Profile[]): ShowState {
  const stage = old.stageSize || { width: 12, depth: 8, height: 6 };
  const bars: string[] = old.stageBars || ['Back', 'Mid', 'Front', 'Apron'];
  const trusses: Truss[] = bars.map((name, i) => ({ id: `bar-${i}`, name, x: 0, y: stage.height, length: stage.width, z: -stage.depth * (1 - (bars.length < 2 ? 1 : i / (bars.length - 1))) }));
  const placements: Record<number, { bar: string; x: number }> = old.stagePlacements || {};
  const fixtures: Fixture[] = (old.fixtures || []).map((f: any, i: number) => {
    const names: string[] = Array.from({ length: f.channels }, (_, k) => f.channelNames?.[k] || `Channel ${k + 1}`);
    const roles = rolesFor(names);
    const kind = kindFor([], roles, f.model || '', f.manufacturer || '');
    const place = placements[f.id];
    const truss = place ? trusses[bars.indexOf(place.bar)] : null;
    return {
      ...f, fid: f.fid || i + 1, channelNames: names, roles, kind, color: kindColors[kind], homeValues: homeValuesFor(roles, f.homeValues),
      panRange: 540, tiltRange: 270, beam: kind === 'mover' ? [6, 30] : [25, 25], hang: 'down', yaw: 0,
      position: truss ? { x: (place.x / 100 - 0.5) * stage.width, y: truss.y, z: truss.z } : null, trussId: truss?.id || null, refresh: true,
    } as Fixture;
  });
  const universes: Universe[] = (old.universes || [{ id: 0, name: 'Universe 1' }]).map((u: any) => ({ id: u.id, name: u.name, output: u.output ?? u.id, enabled: u.enabled ?? true }));
  const groups: Group[] = (old.groups || []).map((g: any, i: number) => ({ id: g.id, name: g.name, fixtureIds: g.fixtureIds || [], color: g.color || groupColors[i % groupColors.length], master: g.master ?? 1 }));
  const looks: Look[] = (old.looks || []).map((l: any) => ({ fade: 0, ...l }));
  return { version: 2, fixtures, universes, groups, looks, shows: old.shows || [{ id: 1, name: 'Show' }], activeShow: old.activeShow || 1, stage, trusses, customProfiles: legacyCustom, grandMaster: 1, haze: 0.5 };
}

export function normaliseShow(s: any): ShowState {
  const base = emptyShow();
  const show: ShowState = { ...base, ...s, version: 2 };
  show.universes = (show.universes || base.universes).map((u: any) => ({ output: u.id, enabled: true, ...u }));
  show.groups = (show.groups || []).map((g: any, i: number) => ({ color: groupColors[i % groupColors.length], master: 1, ...g }));
  show.fixtures = (show.fixtures || []).map((f: any, i: number) => {
    const fx: Fixture = { fid: i + 1, ...f };
    // Ranges saved with the old "Slot undefined" shake labels are re-read from the library.
    if (fx.ranges && JSON.stringify(fx.ranges).includes('undefined')) delete fx.ranges;
    if (fx.ranges) fx.ranges = cleanRanges(fx.ranges);
    // Labels sitting on the wrong channels: read them again from the library (the light's own mode).
    if (fx.kind !== 'sfx' && rangesMisaligned(fx)) { delete fx.ranges; delete fx.rangesV; }
    // Lights patched with a blank layout get one worked out from their mode's name, when it adds up (an RGBWL bar).
    if (fx.kind !== 'sfx' && fx.channelNames && isBlankLayout(fx.channelNames)) {
      const names = inferLayout(fx.mode, fx.channels);
      if (names) {
        const roles = rolesFor(names), kind = kindFor([], roles, fx.model, fx.manufacturer);
        Object.assign(fx, { channelNames: names, roles, kind: /bar|batten|strip|pixel/i.test(`${fx.model} ${fx.mode}`) ? 'bar' : kind, homeValues: standardHome(roles), homeV: HOME_V, ranges: {} });
        fx.color = kindColors[fx.kind] || fx.color;
      }
    }
    // Lights patched before the standard home (pan/tilt 50%, dimmer out, open white…) are re-homed.
    if (fx.kind !== 'sfx' && fx.homeV !== HOME_V && fx.channels && fx.channelNames) {
      // Pan / tilt spin and framing blade channels were read as something else before: they're their own roles now.
      // A flower effect or pixel ring beside the main light no longer follows intensity, the shutter and colour.
      if (fx.roles?.length) fx.roles = demoteSecondary(fx.channelNames, fx.roles.map((r, k) => upgradeRole(fx.channelNames[k] || '', r)));
      fx.homeValues = withHomeSet(fx, standardHome(fixtureRoles(fx), fx.ranges, fx.homeValues, fx.channelNames)); fx.homeV = HOME_V;
    }
    // Switch packs, MagicFX and the haze/fog makers moved into Pyro & SFX.
    // Lights with a smoke / haze output built in (a Chauvet Vesuvio) keep their LEDs and put the fog channel in Pyro & SFX.
    if (fx.kind !== 'sfx' && !fx.sfx && !isPureFog(fx.channelNames || [])) { const h = withFog(fx); if (h !== fx) return h; }
    if (fx.kind !== 'sfx' && !fx.sfx && (detectSfx(`${fx.model} ${fx.name}`, fx.manufacturer || '') || isPureFog(fx.channelNames || [])) && !fx.roles?.includes('pan')) {
      const moved: Fixture = { ...fx, kind: 'sfx', color: kindColors.sfx };
      return { ...moved, sfx: sfxConfig(moved) };
    }
    return fx;
  });
  show.customProfiles = (show.customProfiles || []).map((p: Profile) => ({ ...p, modes: p.modes.map((m) => {
    const names = m.channelNames?.length ? m.channelNames : null;
    const fixed = names && isBlankLayout(names) ? inferLayout(m.name, names.length) : null;
    return fixed ? { ...m, channelNames: fixed } : m;
  }) }));
  // Looks from before stage / group looks: one holding every light is a stage look, anything else a group look.
  show.looks = (show.looks || []).map((l: Look) => {
    if (l.scope) return l;
    const ids = l.levels ? Object.keys(l.levels).map(Number) : l.fixtureIds || [];
    const lights = show.fixtures.filter((f) => f.kind !== 'sfx');
    if (lights.every((f) => ids.includes(f.id))) return { ...l, scope: 'stage' as const };
    return { ...l, scope: 'groups' as const, ...groupsCovered(show, ids) };
  });
  show.productions = (show.productions || []).map(normaliseProduction);
  if (!show.shutterV) fixShutterLevels(show, show);
  if ((show.shutterV ?? 0) < 2) fixPulseShutters(show, show);
  show.shutterV = 2;
  return show;
}

/** Is there a show saved in this browser (at this address)? */
/** The show read from the browser's database at start-up (see showDb.ts) — used before localStorage. */
let dbShow: string | null = null;
/**
 * Read the show from the browser's database. The first time (nothing there yet), take the newest backup from the
 * Kinelight folder instead of the old localStorage copy: when localStorage filled up it stopped saving, but the
 * folder backup kept going. Resolves 'backup' when the show came from there.
 */
export async function primeShowFromDb(bridgeBase?: string): Promise<'db' | 'backup' | null> {
  try { const { readShowJson } = await import('./showDb'); dbShow = await readShowJson(); } catch { dbShow = null; }
  if (dbShow) return 'db';
  if (bridgeBase != null) {
    try {
      const b = await fetch(`${bridgeBase}/backup`).then((r) => (r.ok ? r.json() as Promise<{ show?: unknown }> : null));
      if (b?.show) { dbShow = JSON.stringify(b.show); return 'backup'; }
    } catch { /* bridge not running: use localStorage */ }
  }
  return null;
}

/**
 * Save the show: to the browser's database (no 5 MB limit), then free the old localStorage copy. Falls back to
 * localStorage if the database isn't available. Resolves false when neither could save it.
 */
export async function saveShowJson(json: string): Promise<boolean> {
  try {
    const { writeShowJson } = await import('./showDb');
    await writeShowJson(json);
    dbShow = json;
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
    return true;
  } catch {
    try { localStorage.setItem(STORAGE_KEY, json); return true; } catch { return false; }
  }
}

export function hasSavedShow() { if (dbShow) return true; try { return !!(localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_KEY)); } catch { return false; } }

export function loadShow(): ShowState {
  try {
    const saved = dbShow || localStorage.getItem(STORAGE_KEY);
    if (saved) return normaliseShow(JSON.parse(saved));
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy) {
      let custom: Profile[] = [];
      try { custom = JSON.parse(localStorage.getItem('lumen-custom-fixtures') || '[]'); } catch { /* ignore */ }
      return migrateLegacy(JSON.parse(legacy), custom);
    }
  } catch { /* fall through to demo */ }
  return demoShow();
}
export { demoShow };

/** Home values with the ones chosen by hand (Fixtures in use → Home) put back over them. */
export function withHomeSet(f: Pick<Fixture, 'homeSet'>, home: number[]): number[] {
  if (!f.homeSet) return home;
  const out = [...home];
  for (const [k, v] of Object.entries(f.homeSet)) { const i = Number(k); if (i >= 0 && i < out.length) out[i] = v; }
  return out;
}

/**
 * Shutters that were put on "Open Pulse": an earlier fix moved every recorded "open" shutter value to the top of the
 * last range the library files under open — on a Robe Spiider that range is Open Pulse (128–143), so the lights pulsed.
 * Every recorded value sitting exactly on the top of such a range goes to the plain Open value. And the shutter of a
 * flower effect / pixel ring beside the main light, which used to follow the main shutter, is closed wherever it was
 * recorded open (it's a channel of its own now, off at home). Walks anything holding per-light `levels`; changes
 * `target` in place.
 */
export function fixPulseShutters(show: Pick<ShowState, 'fixtures'>, target: unknown): number {
  type Fix = { i: number; from: (v: number) => boolean; to: number };
  const fix = new Map<number, Fix[]>();
  for (const f of show.fixtures) {
    if (f.kind === 'sfx') continue;
    const roles = fixtureRoles(f), list: Fix[] = [];
    f.channelNames.forEach((name, i) => {
      const rs = f.ranges?.[i]; if (!rs?.length) return;
      const pulse = rs.filter((r) => /open/i.test(r.l) && isPulseOpen(r) && (r.t === 'open' || r.t === 'strobe'));
      if (secondaryPart(name || '') === 'shutter' && roles[i] === 'generic') {
        const closed = rs.find((r) => r.t === 'closed'), to = closed ? Math.round((closed.d[0] + closed.d[1]) / 2) : 0;
        const opens = [...rs.filter((r) => r.t === 'open'), ...pulse];
        if (opens.length) list.push({ i, from: (v) => opens.some((r) => v >= r.d[0] && v <= r.d[1]), to });
      } else if (roles[i] === 'strobe' && pulse.length) {
        const to = shutterOpen(rs); if (to == null) return;
        const tops = new Set(pulse.map((r) => r.d[1]));
        list.push({ i, from: (v) => tops.has(v), to });
      }
    });
    if (list.length) fix.set(f.id, list);
  }
  if (!fix.size) return 0;
  let n = 0;
  const seen = new Set<unknown>();
  const walk = (o: unknown) => {
    if (!o || typeof o !== 'object' || seen.has(o)) return;
    seen.add(o);
    if (Array.isArray(o)) { o.forEach(walk); return; }
    const rec = o as Record<string, unknown>;
    const lv = rec.levels;
    if (lv && typeof lv === 'object' && !Array.isArray(lv)) {
      for (const [id, vals] of Object.entries(lv as Record<string, unknown>)) {
        const list = fix.get(Number(id));
        if (!list || !Array.isArray(vals)) continue;
        for (const { i, from, to } of list) { const v = vals[i]; if (typeof v === 'number' && v !== to && from(v)) { vals[i] = to; n++; } }
      }
    }
    for (const [k, v] of Object.entries(rec)) if (k !== 'fixtures') walk(v);
  };
  walk(target);
  return n;
}

/**
 * A shutter sent one of its low "open" values (an Ayrton at 16) can strobe on lights whose firmware doesn't agree with
 * the library. Every recorded value in a low open range becomes the top open value (255), which is open on all of them.
 * Walks cues, looks, shows and their saved versions (anything holding per-light `levels`). Changes `target` in place.
 */
export function fixShutterLevels(show: Pick<ShowState, 'fixtures'>, target: unknown): number {
  const fix = new Map<number, { i: number; open: number; low: ChanRange[] }[]>();
  for (const f of show.fixtures) {
    const roles = fixtureRoles(f), list: { i: number; open: number; low: ChanRange[] }[] = [];
    roles.forEach((r, i) => {
      if (r !== 'strobe') return;
      const rs = f.ranges?.[i], open = shutterOpen(rs);
      if (open == null) return;
      const low = (rs || []).filter((x) => x.t === 'open' && x.d[1] < open && x.d[1] > 0);
      if (low.length) list.push({ i, open, low });
    });
    if (list.length) fix.set(f.id, list);
  }
  if (!fix.size) return 0;
  let n = 0;
  const seen = new Set<unknown>();
  const walk = (o: unknown) => {
    if (!o || typeof o !== 'object' || seen.has(o)) return;
    seen.add(o);
    if (Array.isArray(o)) { o.forEach(walk); return; }
    const rec = o as Record<string, unknown>;
    const lv = rec.levels;
    if (lv && typeof lv === 'object' && !Array.isArray(lv)) {
      for (const [id, vals] of Object.entries(lv as Record<string, unknown>)) {
        const list = fix.get(Number(id));
        if (!list || !Array.isArray(vals)) continue;
        for (const { i, open, low } of list) { const v = vals[i]; if (typeof v === 'number' && low.some((r) => v >= r.d[0] && v <= r.d[1])) { vals[i] = open; n++; } }
      }
    }
    for (const [k, v] of Object.entries(rec)) if (k !== 'fixtures') walk(v);
  };
  walk(target);
  return n;
}

export function loadProgrammer(): Programmer {
  try { const p = JSON.parse(localStorage.getItem(PROGRAMMER_KEY) || ''); if (p && p.levels) return { levels: p.levels, vdim: p.vdim || {} }; } catch { /* empty */ }
  return { levels: {}, vdim: {} };
}

/* ---------- patch helpers ---------- */

export function nextFreeAddress(show: ShowState, universe: number, size: number, ignore: number[] = []): number | null {
  const used = show.fixtures.filter((f) => f.universe === universe && !ignore.includes(f.id)).map((f) => [f.address, f.address + f.channels - 1]).sort((a, b) => a[0] - b[0]);
  let candidate = 1;
  for (const [start, end] of used) { if (candidate + size - 1 < start) break; candidate = Math.max(candidate, end + 1); }
  return candidate + size - 1 <= 512 ? candidate : null;
}

export function nextFid(show: ShowState, base?: number): number {
  const taken = new Set(show.fixtures.map((f) => f.fid));
  let fid = base ?? Math.max(0, ...show.fixtures.map((f) => f.fid)) + 1;
  while (taken.has(fid)) fid++;
  return fid;
}

export function conflicts(show: ShowState): Set<number> {
  const bad = new Set<number>();
  const byU = new Map<number, Fixture[]>();
  for (const f of show.fixtures) { if (!byU.has(f.universe)) byU.set(f.universe, []); byU.get(f.universe)!.push(f); }
  for (const list of byU.values()) {
    const sorted = [...list].sort((a, b) => a.address - b.address);
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i];
      if (a.address < 1 || a.address + a.channels - 1 > 512) bad.add(a.id);
      for (let j = i + 1; j < sorted.length && sorted[j].address <= a.address + a.channels - 1; j++) { bad.add(a.id); bad.add(sorted[j].id); }
    }
  }
  return bad;
}

export type PatchOptions = { quantity: number; universe: number; address: number; namePrefix?: string; fidStart?: number; groupId?: number | 'new' | null; trussId?: string | null; layout?: BarLayout };

export function patchProfile(show: ShowState, profile: Profile, modeIndex: number, o: PatchOptions): { show: ShowState; added: Fixture[] } | { error: string } {
  const mode = profile.modes[modeIndex] || profile.modes[0];
  if (!mode) return { error: 'This profile has no modes' };
  const size = mode.channelNames?.length || mode.channels;
  const total = size * o.quantity;
  if (o.address < 1 || o.address + total - 1 > 512) return { error: `Needs ${total} channels from ${o.address} — that runs past 512` };
  const clash = show.fixtures.some((f) => f.universe === o.universe && o.address <= f.address + f.channels - 1 && o.address + total - 1 >= f.address);
  if (clash) return { error: 'That address range overlaps a fixture already patched' };
  const baseId = Date.now();
  let fid = o.fidStart ?? nextFid(show);
  const taken = new Set(show.fixtures.map((f) => f.fid));
  const truss = o.trussId ? show.trusses.find((t) => t.id === o.trussId) : null;
  const prefix = o.namePrefix?.trim() || profile.shortName || profile.name;
  const added: Fixture[] = [];
  for (let i = 0; i < o.quantity; i++) {
    while (taken.has(fid)) fid++;
    taken.add(fid);
    const x = truss ? (o.quantity < 2 ? truss.x : truss.x + (i / (o.quantity - 1) - 0.5) * truss.length * 0.85) : 0;
    const f = fixtureFromProfile(profile, modeIndex, { id: baseId + i, fid, universe: o.universe, address: o.address + i * size, name: `${prefix} ${i + 1}`, position: truss ? { x, y: truss.y, z: truss.z } : null, trussId: truss?.id || null, yaw: truss && truss.z > 0 ? 180 : 0 });
    added.push(f);
    fid++;
  }
  let groups = show.groups;
  if (o.groupId === 'new') groups = [...groups, { id: baseId + 9999, name: prefix, color: groupColors[groups.length % groupColors.length], fixtureIds: added.map((f) => f.id), master: 1 }];
  else if (typeof o.groupId === 'number') groups = groups.map((g) => (g.id === o.groupId ? { ...g, fixtureIds: [...g.fixtureIds, ...added.map((f) => f.id)] } : g));
  let next: ShowState = { ...show, fixtures: [...show.fixtures, ...added], groups };
  if (truss) next = arrangeOnTruss(next, truss.id, added.map((f) => f.id), o.layout || 'alternate').show;
  return { show: next, added };
}

export type BarLayout = 'alternate' | 'together';

/**
 * Hang fixtures on a truss and space everything on it evenly, end to end.
 * 'alternate' interleaves different fixture types (wash, spot, wash, spot…), spreading the
 * rarer type evenly between the commoner one; 'together' keeps each type in its own block.
 */
export function arrangeOnTruss(show: ShowState, trussId: string, addIds: number[], layout: BarLayout = 'alternate'): { show: ShowState; count: number } {
  const t = show.trusses.find((x) => x.id === trussId);
  if (!t) return { show, count: 0 };
  const along = (f: Fixture) => trussLocal(t, f.position!.x, f.position!.z).s;
  const existing = show.fixtures.filter((f) => f.trussId === t.id && f.position && !addIds.includes(f.id)).sort((a, b) => along(a) - along(b));
  const adding = addIds.map((id) => show.fixtures.find((f) => f.id === id)).filter(Boolean) as Fixture[];
  const all = [...existing, ...adding.sort((a, b) => a.fid - b.fid)];
  const typeKey = (f: Fixture) => `${f.manufacturer}|${f.model}|${f.mode}`;
  const types: string[] = [];
  for (const f of all) if (!types.includes(typeKey(f))) types.push(typeKey(f));
  let ordered: Fixture[];
  if (types.length < 2 || layout === 'together') ordered = types.flatMap((k) => all.filter((f) => typeKey(f) === k));
  else {
    const slots = types.flatMap((k, ti) => { const list = all.filter((f) => typeKey(f) === k); return list.map((f, i) => ({ f, at: (i + 0.5) / list.length, ti })); });
    ordered = slots.sort((a, b) => a.at - b.at || a.ti - b.ti).map((x) => x.f);
  }
  const n = ordered.length;
  const pos = new Map(ordered.map((f, i) => [f.id, trussPoint(t, -t.length / 2 + ((i + 0.5) * t.length) / n)]));
  // Lights face the stage: FOH bars (over the audience) turn them round; an angled bar turns them with it.
  // A bar that is part of a ring (a circular truss): its lights face out of the ring.
  const ring = ringFacing(show.trusses).get(t.id);
  const facing = ring ?? (t.z > 0 ? 180 : 0) + (t.angle || 0);
  let next: ShowState = { ...show, fixtures: show.fixtures.map((f) => { const p = pos.get(f.id); return p ? { ...f, position: { x: p.x, y: t.y, z: p.z }, trussId: t.id, hang: 'down', yaw: f.trussId === t.id && f.yaw != null ? f.yaw : facing } : f; }) };
  next = { ...next, fixtures: next.fixtures.map((f) => (pos.has(f.id) && f.kind !== 'mover' ? { ...f, aim: defaultAim(f, next) } : f)) };
  return { show: next, count: n };
}

/** Re-read channel lists for migrated fixtures from the (now per-mode) library. */
export function refreshFromLibrary(show: ShowState, profiles: Profile[]): { show: ShowState; count: number } {
  let count = 0;
  const fixtures = show.fixtures.map((f) => {
    if (!f.refresh && f.ranges && f.rangesV === RANGES_V) return f;
    // Several libraries can have the same light: use the one with this light's mode (same name and channel count).
    const same = profiles.filter((p) => p.manufacturer === f.manufacturer && p.name === f.model);
    const profile = same.find((p) => p.modes.some((m) => m.name === f.mode && (m.channelNames?.length || m.channels) === f.channels)) || same[0];
    if (!f.refresh) {
      // Fixtures patched before ranges existed pick up their wheel/gobo/prism labels from the library.
      const ranges: Record<number, ChanRange[]> = {};
      // (Ranges typed in from a manual stay when the library has none for that channel.)
      f.channelNames.forEach((n, i) => { const r = profile?.ranges?.[n] || f.ranges?.[i]; if (r) ranges[i] = r; });
      const cleaned = cleanRanges(ranges) || {}; for (const k of Object.keys(ranges)) delete ranges[Number(k)]; Object.assign(ranges, cleaned);
      if (f.kind === 'sfx') return { ...f, ranges, rangesV: RANGES_V };
      Object.assign(ranges, fixKnownRanges({ ...f, ranges }).ranges);
      // With the ranges in, home every channel again: spin, rotation and "no function" channels go to their do-nothing value,
      // anything without one to the library's own home.
      const mode = profile?.modes.find((m) => m.name === f.mode && (m.channelNames?.length || m.channels) === f.channels);
      const roles = demoteSecondary(f.channelNames, fixtureRoles(f).map((r, k) => upgradeRole(f.channelNames[k] || '', r)));
      const lib = mode?.homeValues?.length === f.channels ? mode.homeValues : f.homeValues;
      return { ...f, roles, ranges, rangesV: RANGES_V, homeValues: withHomeSet(f, standardHome(roles, ranges, lib, f.channelNames)), homeV: HOME_V };
    }
    const modeIndex = profile ? profile.modes.findIndex((m) => m.name === f.mode && (m.channelNames?.length || m.channels) === f.channels) : -1;
    if (!profile || modeIndex < 0) return { ...f, refresh: undefined, rangesV: RANGES_V };
    const fresh = fixtureFromProfile(profile, modeIndex, { id: f.id, fid: f.fid, universe: f.universe, address: f.address, name: f.name });
    count++;
    return { ...f, ranges: fixKnownRanges({ ...f, ranges: fresh.ranges }).ranges, channelNames: fresh.channelNames, roles: fresh.roles, homeValues: fresh.homeValues, homeV: fresh.homeV, kind: fresh.kind, color: fresh.color, beam: fresh.beam, panRange: fresh.panRange, tiltRange: fresh.tiltRange, refresh: undefined, rangesV: RANGES_V };
  });
  return { show: { ...show, fixtures }, count };
}

/** Parse quick-patch text like "8 x rgbw par @ 2.1" or "4 mac aura 2/101". */
export function parseQuickPatch(text: string): { quantity: number; search: string; universe?: number; address?: number } | null {
  const t = text.trim();
  if (!t) return null;
  const m = t.match(/^(?:(\d+)\s*(?:x|\*|×)?\s+)?(.+?)(?:\s*(?:@|at)?\s+(?:u)?(\d+)\s*[./:]\s*(\d+))?\s*$/i);
  if (!m) return null;
  return { quantity: m[1] ? Math.max(1, Math.min(200, Number(m[1]))) : 1, search: m[2].trim(), universe: m[3] ? Number(m[3]) - 1 : undefined, address: m[4] ? Number(m[4]) : undefined };
}

export function searchProfiles(profiles: Profile[], query: string, brand = 'All brands', limit = 120): Profile[] {
  const q = query.trim().toLowerCase();
  const terms = q.split(/\s+/).filter(Boolean);
  return profiles
    .filter((p) => (brand === 'All brands' || p.manufacturer === brand) && terms.every((term) => `${p.manufacturer} ${p.name} ${p.shortName} ${p.categories.join(' ')}`.toLowerCase().includes(term)))
    .sort((a, b) => {
      const score = (p: Profile) => (p.source === 'Custom' ? -1 : 0) + (p.name.toLowerCase() === q ? 0 : p.name.toLowerCase().startsWith(q) ? 1 : p.manufacturer.toLowerCase().startsWith(terms[0] || '') ? 2 : 3);
      return score(a) - score(b) || a.manufacturer.localeCompare(b.manufacturer) || a.name.localeCompare(b.name);
    })
    .slice(0, limit);
}
